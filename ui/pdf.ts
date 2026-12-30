import {GlobalWorkerOptions,getDocument,type PDFPageProxy,type PDFDocumentProxy} from 'pdfjs-dist'
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import {normalized,appendHighlight} from '../core/sync.mjs'
import {t} from './locale'
import {readingOrder} from './pdfSelection'
import type {Rect,Point} from './types'
GlobalWorkerOptions.workerSrc=workerUrl

export function openPdf(bytes:Uint8Array){
  const folder=(p:string)=>new URL('pdf/'+p+'/',document.baseURI).href
  return getDocument({
    data:new Uint8Array(bytes),cMapUrl:folder('cmaps'),cMapPacked:true,standardFontDataUrl:folder('standard_fonts'),wasmUrl:folder('wasm'),iccUrl:folder('iccs'),enableXfa:false,stopAtErrors:false
  })
}
export async function readReference(file:File){
  if(file.size>35*1024**2)throw Error(t('参照文献应小于 35 MB。','Choose a reference up to 35 MB.'))
  if(!/\.pdf$/i.test(file.name))return (await file.text()).slice(0,70000)
  const task=openPdf(new Uint8Array(await file.arrayBuffer()))
  try {
    const pdf=await task.promise
    const text=(await extractPages(pdf,70000)).join('\n')
    if(!text.trim())throw Error(t('这份 PDF 没有可读取的文字，请换成带文字层的文献或提供摘录。','No readable text in this PDF. Use a PDF with a text layer or provide an excerpt.'))
    return text.slice(0,70000)
  }finally{await task.destroy()}
}

// Share in-flight extraction between the searchable text and the selectable layer.
// Keep only a few recent pages of expensive glyph metrics.
type PageContent=ReturnType<PDFPageProxy['getTextContent']>
const recentText=new WeakMap<PDFDocumentProxy,Map<number,PageContent>>()
export function pageText(doc:PDFDocumentProxy,page:PDFPageProxy){
  let recent=recentText.get(doc)
  if(!recent){recent=new Map();recentText.set(doc,recent)}
  const n=page.pageNumber,cache=recent
  let pending=cache.get(n)
  if(pending)cache.delete(n)
  else{
    pending=page.getTextContent().then(content=>readingOrder(page,content))
    void pending.catch(()=>{if(cache.get(n)===pending)cache.delete(n)})
  }
  cache.set(n,pending)
  if(cache.size>12)cache.delete(cache.keys().next().value!)
  return pending
}
interface Extraction{
  signal:AbortSignal
  progress:(pages:string[],failed:number)=>void
}
export async function extractPages(doc:PDFDocumentProxy,max=800000,options?:Extraction){
  const pages:string[]=[]
  let len=0,failed=0,last=0
  for(let n=1;n<=doc.numPages&&len<max;n++){
    options?.signal.throwIfAborted()
    let text=''
    try{
      const page=await doc.getPage(n)
      options?.signal.throwIfAborted()
      const content=options?await pageText(doc,page):await page.getTextContent()
      for(const item of content.items){
        if('str' in item)text+=item.str+(item.hasEOL?'\n':'')
      }
    }catch(e){
      // A missing text layer must not hide the rendered PDF or later pages.
      if(!options)throw e
      options.signal.throwIfAborted()
      failed++
    }
    options?.signal.throwIfAborted()
    pages.push(text)
    len+=text.length
    if(options&&(n===1||n===doc.numPages||performance.now()-last>=150)){
      options.progress(pages,failed)
      last=performance.now()
    }
  }
  while(pages.length<doc.numPages)pages.push('')
  return pages
}

export async function captureCrop(page:PDFPageProxy,box:Rect,signal?:AbortSignal){
  signal?.throwIfAborted()
  const vp=page.getViewport({scale:1})
  const x=Math.max(0,box.x),y=Math.max(0,box.y)
  const w=Math.min(vp.width,box.x+box.w)-x,h=Math.min(vp.height,box.y+box.h)-y
  if(!(w>0&&h>0))throw Error(t('选区为空。','The selection is empty.'))
  const scale=Math.min(3.6,2100/w,1750/h)
  const canvas=document.createElement('canvas')
  canvas.width=Math.max(1,Math.min(2100,Math.ceil(w*scale)))
  canvas.height=Math.max(1,Math.min(1750,Math.ceil(h*scale)))
  const render=page.render({canvas,viewport:page.getViewport({scale}),transform:[1,0,0,1,-x*scale,-y*scale]})
  const cancel=()=>render.cancel()
  signal?.addEventListener('abort',cancel,{once:true})
  try{
    await render.promise
    signal?.throwIfAborted()
    return canvas.toDataURL('image/png')
  }finally{
    signal?.removeEventListener('abort',cancel)
    canvas.width=canvas.height=0
  }
}
export function textAt(layer:HTMLElement,x:number,y:number){
  for(const el of document.elementsFromPoint(x,y)){
    if(el.matches('span:not(.markedContent)')&&layer.contains(el))return el.textContent||''
  }
  return ''
}

interface Run{node:Text;start:number;end:number}
interface LayerIndex{text:string;runs:Run[];starts:Uint32Array;ends:Uint32Array}
const indexes=new WeakMap<HTMLElement,LayerIndex>()
export function clearTextLayer(layer:HTMLElement){
  indexes.delete(layer)
  layer.replaceChildren()
}
const graphemes=new Intl.Segmenter(undefined,{granularity:'grapheme'})
function indexLayer(layer:HTMLElement):LayerIndex{
  const cached=indexes.get(layer)
  if(cached)return cached
  const runs:Run[]=[]
  const walker=document.createTreeWalker(layer,NodeFilter.SHOW_TEXT|NodeFilter.SHOW_ELEMENT)
  let source=''
  while(walker.nextNode()){
    const node=walker.currentNode
    if(node.nodeType===Node.TEXT_NODE){
      const start=source.length
      source+=(node as Text).data
      runs.push({node:node as Text,start,end:source.length})
    }else if(node.nodeName==='BR')source+='\n'
  }
  // Match the exact normalization used by core/search, including NFKC and
  // context-dependent lowercasing. A glyph can span several UTF-16 offsets.
  const text=normalized(source)
  const starts=new Uint32Array(text.length),ends=new Uint32Array(text.length)
  let at=0
  if(source===source.normalize('NFKC')&&!source.includes('\\')&&!/\p{M}/u.test(source)){
    const letters=/[\p{L}\p{N}%]/gu
    let m
    while((m=letters.exec(source))){
      const end=letters.lastIndex
      for(let i=m.index;i<end;i++){starts[at]=m.index;ends[at++]=end}
    }
  }
  if(at!==text.length){
    at=0
    let skip=0
    const command=/\\\p{L}+\*?/uy
    for(const {segment,index} of graphemes.segment(source)){
      if(index<skip)continue
      if(segment==='\\'){
        command.lastIndex=index
        const match=command.exec(source)
        if(match&&!normalized(match[0])){skip=command.lastIndex;continue}
      }
      const length=normalized(segment).length
      for(let j=0;j<length;j++){starts[at]=index;ends[at++]=index+segment.length}
    }
  }
  const record={text,runs,starts,ends}
  indexes.set(layer,record)
  return record
}
function runAt(runs:Run[],offset:number){
  let lo=0,hi=runs.length
  while(lo<hi){
    const mid=(lo+hi)>>>1
    if(runs[mid].end<=offset)lo=mid+1
    else hi=mid
  }
  return runs[lo]
}
export function pdfHit(layer:HTMLElement,needle:string,anchor:Point|undefined,scale:number,occurrence?:number):Rect[]{
  const target=normalized(needle)
  if(!target)return []
  const {runs,text,starts,ends}=indexLayer(layer)
  const parent=layer.getBoundingClientRect(),range=document.createRange()
  const page=anchor?.page||Number(layer.closest<HTMLElement>('[data-page]')?.dataset.page)||1
  let best:Rect[]=[],distance=Infinity,count=0
  for(let pos=text.indexOf(target);pos!==-1;pos=text.indexOf(target,pos+target.length)){
    if(occurrence!=null&&count++!==occurrence)continue
    const from=starts[pos],to=ends[pos+target.length-1]
    const start=runAt(runs,from),end=runAt(runs,to-1)
    if(!start||!end||from<start.start||to<=end.start)continue
    range.setStart(start.node,from-start.start)
    range.setEnd(end.node,to-end.start)
    const rects:Rect[]=[]
    for(const r of range.getClientRects()){
      if(!r.width||!r.height)continue
      const x=(r.left-parent.left)/scale,y=(r.top-parent.top)/scale,w=r.width/scale,h=r.height/scale
      appendHighlight(rects,{page,x,y,w,h})
    }
    if(!rects.length)continue
    const f=rects[0]
    const dist=anchor?Math.abs(f.y-anchor.y)*2+Math.max(0,anchor.x-f.x,f.x-anchor.x-anchor.w):0
    if(dist<distance){distance=dist;best=rects}
    if(occurrence!=null||dist<.1)break
  }
  return best
}
