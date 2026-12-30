import {memo,useCallback,useEffect,useRef,useState,useMemo,useLayoutEffect} from 'react'
import type {PointerEvent as PointerEvt,MouseEvent as MouseEvt,CSSProperties,RefObject} from 'react'
import {TextLayer,type PDFDocumentProxy,type PDFPageProxy} from 'pdfjs-dist'
import {ChevronLeft,ChevronRight,Scan,RefreshCw,Maximize,ZoomIn,ZoomOut,Search,X,ChevronUp,ChevronDown,MessageSquarePlus,Languages,Info,FileWarning,LoaderCircle} from 'lucide-react'
import {openPdf,captureCrop,extractPages,pageText,pdfHit,clearTextLayer,textAt} from './pdf'
import {tagReadingOrder,beginReadingDrag,forgetReadingOrder} from './pdfSelection'
import {searchPdf} from '../core/search.mjs'
import {manuscriptScope} from '../core/dataScope.mjs'
import {translationLimit} from '../core/translation.mjs'
import {forwardSync,reverseSync,findSourceText,normalized} from '../core/sync.mjs'
import type {Project,Focus,Point,Rect,Selection,Build,Files,Source,Job} from './types'
import {activeJob,errText} from './types'
import {t} from './locale'
import './reader.css'

interface Props{
  build:Build|null;compiling:boolean;files:Files;project:Project;focus:Focus|null;stale:boolean;
  onCompile:()=>void;onJump:(s:Source)=>void;onSelect:(s:Selection)=>void;closeMark:()=>void;
  onTranslate?:(s:Selection)=>void
  onText:(pages:string[])=>void;onLog:()=>void;onPage?:(p:number)=>void;error:(e:unknown)=>void
}
type Size={w:number;h:number}
type Viewport=Size&{dpi:number}
type Zoom='width'|'page'|'fixed'
type SearchHit={term:string;occ:number;visit:number}
interface PageProps{
  doc:PDFDocumentProxy;n:number;scale:number;size:Size;top:number;left:number;dpi:number;urgent:boolean;
  boxMode:boolean;canTranslate:boolean;focus:Focus|null;anchor?:Point;jobs?:Job[];pageLabel:string
  onMeasure:(n:number,size:Size)=>void;onBoxDone:()=>void;search?:SearchHit
  latest:RefObject<Props>;pending:RefObject<string|null>
}
const bounds=(box:Rect,s:number,margin=0):CSSProperties=>({left:box.x*s-margin,top:box.y*s-margin,width:box.w*s+2*margin,height:box.h*s+2*margin})
const clamp=(v:number,l:number,h:number)=>Math.max(l,Math.min(h,v))
const regionOf=(page:number,a:{x:number;y:number},b:{x:number;y:number}):Rect=>({
  page,x:Math.min(a.x,b.x),y:Math.min(a.y,b.y),w:Math.abs(a.x-b.x),h:Math.abs(a.y-b.y)
})

type Manuscript={entry:string;sync?:Point[];files:Files;points:Point[];lines:Record<string,string[]>}
const manuscripts=new WeakMap<Files,Manuscript>()
function manuscript({files,project,build}:Props){
  const entry=project.entry,sync=build?.sync
  const cached=manuscripts.get(files)
  if(cached&&cached.entry===entry&&cached.sync===sync)return cached
  const {sources}=manuscriptScope(files,entry)
  const active:Files=Object.fromEntries(sources)
  const lines:Record<string,string[]>=Object.create(null)
  for(const file in active)lines[file]=active[file].split('\n')
  const points=(sync||[]).filter(p=>lines[p.file]?.[p.line-1]?.trim())
  const result={entry,sync,files:active,lines,points}
  manuscripts.set(files,result)
  return result
}
const documentKey=({project,build}:Props)=>build?.bytes?JSON.stringify([project.id,project.session,build.stamp,build.fingerprint]):''
function sameDocument(a:Props|null,b:Props){
  return !!a?.build&&!!b.build&&!a.stale&&!b.stale&&!b.compiling&&a.files===b.files&&
    a.project.entry===b.project.entry&&documentKey(a)===documentKey(b)
}
const noLocation=()=>t('无法定位到当前稿件的源码，请在源码中选取。','Could not locate this in the active manuscript. Select it in the source editor.')
const expired=()=>t('PDF 选区已失效，请重新编译并选择。','The PDF selection has expired. Recompile and select again.')
function readerInactive(node:HTMLElement|null){
  return !node||!!node.closest('.reading-area.source,[hidden],[inert]')||!!document.querySelector('dialog[open]')
}

function textSource(current:Props,n:number,text:string,x:number,y:number){
  const key=normalized(text)
  if(!key)return
  const {points,files,lines}=manuscript(current)
  const hint=reverseSync(points,n,x,y)
  const src=findSourceText(files,text,hint) as Source|undefined
  if(!src)return
  const near=lines[src.file].slice(src.line-1,src.line+4)
  const at=normalized(near.join('\n')).indexOf(key)
  if(at>=0&&at<normalized(near[0]||'').length)return src
}

// For cross-page selections use only complete, consecutive PDF text layers.
// The local rectangle anchors the menu on the page where the drag ended.
function crossPageFragment(layer:HTMLElement,range:Range,text:string){
  const pages=layer.closest('.pdf-pages')
  if(!pages)return
  const layers=Array.from(pages.querySelectorAll<HTMLElement>('.sheet > .textLayer'))
  const from=layers.findIndex(el=>el.contains(range.startContainer))
  const to=layers.findIndex(el=>el.contains(range.endContainer))
  if(from<0||to<=from||(layer!==layers[from]&&layer!==layers[to]))return
  const first=Number(layers[from].parentElement?.dataset.page)
  let local:Range|undefined,selected=''
  for(let i=from;i<=to;i++){
    const el=layers[i]
    if(el.dataset.ready!=='true'||Number(el.parentElement?.dataset.page)!==first+i-from)return
    const part=document.createRange()
    part.selectNodeContents(el)
    const body=el.querySelectorAll('span:not([data-pdf-column="edge"])')
    if(!body.length)return
    part.setStartBefore(body[0])
    part.setEndAfter(body[body.length-1])
    if(i===from)part.setStart(range.startContainer,range.startOffset)
    if(i===to)part.setEnd(range.endContainer,range.endOffset)
    if(el===layer)local=part
    selected+=part.toString()
  }
  if(selected.replace(/\s/g,'')===text.replace(/\s/g,''))return local
}

// Only dimension changes rebuild this table. Scrolling needs no page DOM reads.
function pageLayout(count:number,size:Size,sizes:Record<number,Size>,viewport:Viewport,mode:Zoom,factor:number){
  const gap=viewport.w<=535?14:20
  const room=viewport.w-(viewport.w>720?64:32)
  const tops=new Float64Array(count+2),scales=new Float64Array(count+1)
  let width=viewport.w
  tops[1]=gap
  for(let n=1;n<=count;n++){
    const {w,h}=sizes[n]||size
    const scale=mode==='fixed'?factor:clamp(Math.min(room/w,mode==='page'?(viewport.h-gap*2)/h:Infinity),.04,4)
    scales[n]=scale
    tops[n+1]=tops[n]+h*scale+gap
    width=Math.max(width,w*scale+28)
  }
  const pageAt=(y:number)=>{
    let lo=1,hi=count
    while(lo<hi){
      const mid=(lo+hi)>>>1
      if(tops[mid+1]-gap<=y)lo=mid+1
      else hi=mid
    }
    return lo
  }
  const dimensions=(n:number)=>{
    const s=sizes[n]||size,scale=scales[n]
    return {size:s,scale,top:tops[n],left:(width-s.w*scale)/2}
  }
  return {width,height:tops[count+1]-gap+32,pageAt,dimensions,count}
}

function freeCanvas(canvas:Element|null){
  if(canvas instanceof HTMLCanvasElement)canvas.width=canvas.height=0
}
const Sheet=memo(function Sheet({doc,n,scale,size,top,left,dpi,urgent,boxMode,canTranslate,focus,anchor,search,jobs,pageLabel,onMeasure,onBoxDone,latest,pending}:PageProps){
  const root=useRef<HTMLDivElement>(null),paint=useRef<HTMLDivElement>(null),layer=useRef<HTMLDivElement>(null)
  const quick=useRef<HTMLDivElement>(null)
  const [started,setStarted]=useState(urgent),[page,setPage]=useState<PDFPageProxy|null>(null)
  const [painted,setPainted]=useState(false),[textReady,setTextReady]=useState(false)
  const [failed,setFailed]=useState(false),[textFailed,setTextFailed]=useState(false),[retry,setRetry]=useState(0)
  const [hits,setHits]=useState<Rect[]>([]),[box,setBox]=useState<Rect|null>(null)
  const [target,setTarget]=useState<Selection|null>(null)
  const [menuFirst,setMenuFirst]=useState(false)
  const snapshot=useRef<Props|null>(null)
  const [cropping,setCropping]=useState(false)
  const drag=useRef<{x:number;y:number;pointerId:number}|null>(null)
  const cropTask=useRef<AbortController|null>(null)
  const width=size.w*scale,height=size.h*scale
  useEffect(()=>{
    if(started)return
    if(urgent){setStarted(true);return}
    // Avoid rendering the prefetch margin during short-lived scroll positions.
    const timer=window.setTimeout(()=>setStarted(true),110)
    return ()=>window.clearTimeout(timer)
  },[started,urgent])
  useEffect(()=>{
    if(!started)return
    let gone=false
    setFailed(false)
    void doc.getPage(n).then(p=>{
      if(gone)return
      const vp=p.getViewport({scale:1})
      onMeasure(n,{w:vp.width,h:vp.height})
      setPage(p)
    }).catch(()=>{if(!gone)setFailed(true)})
    return ()=>{gone=true}
  },[doc,n,started,onMeasure,retry])
  useEffect(()=>{
    const holder=paint.current!
    return ()=>{
      freeCanvas(holder.firstElementChild)
      holder.replaceChildren()
      page?.cleanup()
    }
  },[page])
  useEffect(()=>{
    const holder=paint.current
    if(!page||!holder)return
    let gone=false,render:ReturnType<PDFPageProxy['render']>|undefined
    async function draw(p:PDFPageProxy,container:HTMLElement){
      const next=document.createElement('canvas')
      try{
        const vp=p.getViewport({scale})
        const density=Math.min(Math.max(dpi,1.5),3,Math.sqrt(12500000/(vp.width*vp.height)),8192/Math.max(vp.width,vp.height))
        next.width=Math.max(1,Math.ceil(vp.width*density))
        next.height=Math.max(1,Math.ceil(vp.height*density))
        render=p.render({canvas:next,viewport:vp,transform:[next.width/vp.width,0,0,next.height/vp.height,0,0]})
        await render.promise
        if(gone)return
        const old=container.firstElementChild
        container.replaceChildren(next)
        freeCanvas(old)
        setPainted(true)
        setFailed(false)
      }catch{
        if(!gone)setFailed(true)
      }finally{
        render=undefined
        if(!next.parentNode)freeCanvas(next)
      }
    }
    // Stretch the last frame during a resize and replace it atomically.
    const timer=holder.firstElementChild?window.setTimeout(()=>void draw(page,holder),100):undefined
    if(timer===undefined)void draw(page,holder)
    return ()=>{gone=true;window.clearTimeout(timer);render?.cancel()}
  },[page,scale,dpi,retry])
  useEffect(()=>{
    const txt=layer.current
    if(!page||!txt)return
    let gone=false,tl:TextLayer|undefined
    setTextReady(false)
    setTextFailed(false)
    void pageText(doc,page).then(async content=>{
      if(gone)return
      // PDF.js 6 positions runs by percentage and scales them with CSS.
      tl=new TextLayer({textContentSource:content,container:txt,viewport:page.getViewport({scale:1})})
      await tl.render()
      if(!gone){tagReadingOrder(content,tl,txt);setTextReady(true)}
    }).catch(()=>{if(!gone)setTextFailed(true)})
    return ()=>{gone=true;tl?.cancel();forgetReadingOrder(txt);clearTextLayer(txt)}
  },[doc,page,retry])

  const dismiss=useCallback(()=>{
    cropTask.current?.abort()
    cropTask.current=null
    snapshot.current=null
    setCropping(false);setTarget(null);setBox(null);setMenuFirst(false)
    const sel=window.getSelection()
    if(sel&&(layer.current?.contains(sel.anchorNode)||layer.current?.contains(sel.focusNode)))sel.removeAllRanges()
  },[])
  useLayoutEffect(()=>()=>cropTask.current?.abort(),[])
  useEffect(()=>{dismiss()},[focus?.id,search?.visit,dismiss])
  const selecting=!!(target||box)
  useEffect(()=>{
    if(!selecting)return
    const down=(e:PointerEvent)=>{if(!root.current?.contains(e.target as Node))dismiss()}
    const keyDown=(e:KeyboardEvent)=>{
      if(e.defaultPrevented||e.isComposing||readerInactive(root.current))return
      if(e.key==='Escape'){cancelDrag();dismiss();return}
      if(!canTranslate||target?.kind!=='text'||!e.ctrlKey||!e.shiftKey||e.altKey||e.metaKey||e.key.toLowerCase()!=='t')return
      if(e.target instanceof Element&&e.target!==document.body&&
        (!root.current?.closest('.pdf')?.contains(e.target)||e.target.closest('input,textarea,[contenteditable="true"]')))return
      if(window.getSelection()?.toString()!==target.text)return
      e.preventDefault()
      translate()
    }
    document.addEventListener('pointerdown',down,true)
    document.addEventListener('keydown',keyDown)
    return ()=>{document.removeEventListener('pointerdown',down,true);document.removeEventListener('keydown',keyDown)}
  },[selecting,dismiss,target,canTranslate])
  useLayoutEffect(()=>{
    const sheet=root.current,menu=quick.current,area=sheet?.closest<HTMLElement>('.pdf-scroll'),rect=target?.box
    if(!sheet||!menu||!area||!rect)return
    const place=()=>{
      const frame=area.getBoundingClientRect(),page=sheet.getBoundingClientRect()
      const x=frame.left-page.left,y=frame.top-page.top
      const l=Math.max(0,x),r=Math.min(page.width,x+area.clientWidth)
      const t=Math.max(0,y),b=Math.min(page.height,y+area.clientHeight)
      const x0=rect.x*scale,x1=(rect.x+rect.w)*scale,y0=rect.y*scale,y1=(rect.y+rect.h)*scale
      const visible=x0<r&&x1>l&&y0<b&&y1>t
      menu.hidden=!visible
      if(!visible)return
      const room=r-l-10
      menu.dataset.size=room<185?'icons':room<260?'compact':'full'
      menu.style.maxWidth=Math.max(0,room)+'px'
      const w=menu.offsetWidth,h=menu.offsetHeight
      const below=y1+6,above=y0-h-6
      const preferred=below+h<=b-5||above<t+5?below:above
      menu.style.left=clamp((x0+x1-w)/2,l+5,r-w-5)+'px'
      menu.style.top=clamp(preferred,t+5,b-h-5)+'px'
    }
    place()
    const observer=new ResizeObserver(place)
    observer.observe(area)
    area.addEventListener('scroll',place,{passive:true})
    return ()=>{observer.disconnect();area.removeEventListener('scroll',place)}
  },[target,scale,top,left,pageLabel,canTranslate])
  useEffect(()=>{
    const el=root.current,txt=layer.current
    if(!el||!txt)return
    let rs:Rect[]=[]
    if(search&&textReady)rs=pdfHit(txt,search.term,undefined,scale,search.occ)
    else if(focus&&anchor){
      if(focus.needle&&textReady)rs=pdfHit(txt,focus.needle,anchor,scale)
      if(!rs.length)rs=[anchor]
    }
    setHits(old=>old.length||rs.length?rs:old)
    const visit=search?'search:'+search.visit:'anchor:'+focus?.id
    // Consume each navigation once, even if the page is subsequently remounted.
    if(!rs.length||pending.current!==visit||(!textReady&&!textFailed&&focus?.needle))return
    pending.current=null
    const first=rs[0],scroller=el.closest<HTMLElement>('.pdf-scroll')!
    const y=top+first.y*scale,x=left+first.x*scale
    if(y<scroller.scrollTop+(search?54:25)||y+first.h*scale>scroller.scrollTop+scroller.clientHeight-45){
      scroller.scrollTop=Math.max(0,y-.29*scroller.clientHeight)
    }
    if(x<scroller.scrollLeft||x+first.w*scale>scroller.scrollLeft+scroller.clientWidth){
      scroller.scrollLeft=Math.max(0,x+first.w*scale/2-scroller.clientWidth/2)
    }
  },[textReady,textFailed,scale,top,left,focus,anchor,search,pending])
  function point(e:{clientX:number;clientY:number}){
    const r=root.current!.getBoundingClientRect()
    return {x:clamp((e.clientX-r.left)/scale,0,size.w),y:clamp((e.clientY-r.top)/scale,0,size.h)}
  }
  function start(e:PointerEvt<HTMLDivElement>){
    if(!page||e.button!==0||drag.current||(e.target as HTMLElement).closest('button,.quick'))return
    dismiss()
    if(!boxMode&&!e.shiftKey){
      if(layer.current)beginReadingDrag(layer.current,e.nativeEvent)
      return
    }
    window.getSelection()?.removeAllRanges()
    e.preventDefault()
    const p=point(e)
    drag.current={...p,pointerId:e.pointerId}
    e.currentTarget.setPointerCapture(e.pointerId)
    setBox({...p,w:0,h:0,page:n})
  }
  function dragging(e:PointerEvt<HTMLDivElement>){
    const a=drag.current
    if(!a||a.pointerId!==e.pointerId)return
    setBox(regionOf(n,a,point(e)))
  }
  function cancelDrag(){
    const a=drag.current,el=root.current
    if(!a)return
    drag.current=null
    if(el?.hasPointerCapture(a.pointerId))el.releasePointerCapture(a.pointerId)
    setBox(null)
  }
  function release(e:PointerEvt<HTMLDivElement>){
    if(e.button!==0||(e.target as HTMLElement).closest('button,.quick'))return
    const current=latest.current
    if(drag.current){
      if(drag.current.pointerId!==e.pointerId)return
      const region=regionOf(n,drag.current,point(e))
      cancelDrag()
      if(region.w<3||region.h<3)return
      if(current.stale){current.error(expired());onBoxDone();return}
      const {points,lines}=manuscript(current)
      const inside=points.filter(p=>p.page===n&&p.x<region.x+region.w&&p.x+p.w>region.x&&p.y<region.y+region.h&&p.y+p.h>region.y)
      const center=reverseSync(inside,n,region.x+region.w/2,region.y+region.h/2)
      if(!center){current.error(noLocation());onBoxDone();return}
      let min=Infinity,max=-Infinity
      if(center.kind!=='image'){
        for(const p of inside){
          if(p.file!==center.file||Math.abs(p.line-center.line)>=55||(p.n<=1&&p.kind!=='image'))continue
          min=Math.min(min,p.line);max=Math.max(max,p.line)
        }
      }
      const file=center.file,line=Number.isFinite(min)?min:center.line
      const toLine=center.kind==='image'?Math.min(line+2,lines[file].length):Number.isFinite(max)?max:line
      snapshot.current=current
      setBox(region);setTarget({file,line,toLine,box:region,kind:'box'});onBoxDone()
      return
    }
    const sel=window.getSelection(),txt=layer.current
    if(!sel||sel.isCollapsed||sel.rangeCount!==1||!txt||!txt.contains(sel.focusNode))return
    const text=sel.toString()
    if(!text.trim())return
    if(current.stale){current.error(expired());return}
    if(text.length>translationLimit){
      current.error(t('一次最多选择 '+translationLimit+' 个字符，请缩短选区后重试。','Select up to '+translationLimit.toLocaleString('en-US')+' characters at a time. Shorten the selection and try again.'))
      return
    }
    const selected=sel.getRangeAt(0),single=txt.contains(sel.anchorNode)
    const range=single?selected:current.onTranslate&&crossPageFragment(txt,selected,text)
    if(!range){
      current.error(t('无法完整读取跨页选区，请逐页选择文字。','Could not read the entire selection. Select text on one page at a time.'))
      return
    }
    const rect=range.getBoundingClientRect(),first=range.getClientRects()[0]||rect
    const {x,y}=point({clientX:first.left+3,clientY:first.top+first.height/2})
    const src=single?textSource(current,n,text,x,y):undefined
    if(!src&&!current.onTranslate){current.error(noLocation());return}
    const start=point({clientX:rect.left,clientY:rect.top}),end=point({clientX:rect.right,clientY:rect.bottom})
    snapshot.current=current
    // A new block inside a reverse cross-page range adds a newline in Chromium.
    setMenuFirst(!single&&txt.contains(selected.startContainer))
    setTarget({kind:'text',file:src?.file||'',line:src?.line||1,text,box:regionOf(n,start,end)})
  }
  function double(e:MouseEvt<HTMLDivElement>){
    if(boxMode||e.shiftKey||!layer.current||(e.target as HTMLElement).closest('button'))return
    const {error,onJump}=latest.current
    const {files,points}=manuscript(latest.current)
    const p=point(e),hint=reverseSync(points,n,p.x,p.y)
    const text=textAt(layer.current,e.clientX,e.clientY)
    const found=findSourceText(files,text,hint) as Source|undefined
    const exact=hint?.kind==='image'||(hint&&(!found||Math.abs(found.line-hint.line)>3||found.file!==hint.file))?hint:found
    if(!exact){error(noLocation());return}
    dismiss()
    onJump({file:exact.file,line:exact.line,needle:text})
  }
  function translate(){
    const current=latest.current
    if(!current.onTranslate||target?.kind!=='text'||!target.text||!target.box||cropTask.current||readerInactive(root.current))return
    if(!sameDocument(snapshot.current,current)||!current.build?.fingerprint){dismiss();current.error(expired());return}
    current.onTranslate({...target,fingerprint:current.build.fingerprint})
    dismiss()
  }
  async function send(){
    if(!target?.box||!target.file||!page||cropTask.current)return
    if(!sameDocument(snapshot.current,latest.current)){dismiss();latest.current.error(expired());return}
    const controller=new AbortController()
    cropTask.current=controller
    setCropping(true)
    try{
      const raw=target.box
      const crop={...raw,x:raw.x-3,y:raw.y-3,w:raw.w+6,h:raw.h+6}
      const imageData=await captureCrop(page,crop,controller.signal)
      if(controller.signal.aborted)return
      if(!sameDocument(snapshot.current,latest.current)){dismiss();latest.current.error(expired());return}
      const revision=target.kind==='text'?{...target,text:target.text?.trim()}:target
      latest.current.onSelect({...revision,imageData,fingerprint:latest.current.build!.fingerprint})
      dismiss()
    }catch(e){if(!controller.signal.aborted)latest.current.error(e)}
    finally{
      if(cropTask.current===controller){cropTask.current=null;setCropping(false)}
    }
  }
  const first=hits[0],markColor=search?'find':focus?.type==='review'?'red':'blue'
  const textStyle={'--scale-factor':scale,'--total-scale-factor':scale*(page?.userUnit||1)} as CSSProperties
  const menu=target?.box&&<div className="quick" ref={quick} role="group" aria-label={t('选区操作','Selection actions')} onMouseDown={e=>e.preventDefault()}>
    {canTranslate&&target.kind==='text'&&<button className="translate" disabled={cropping} onClick={translate} aria-keyshortcuts="Control+Shift+T"
      aria-label={t('翻译','Translate')} title={t('翻译选中文字','Translate selected text')+' · Ctrl + Shift + T'}><Languages/><span>{t('翻译','Translate')}</span></button>}
    {target.file&&<button className="primary" disabled={cropping} title={t('发给 AI','Send to AI')} aria-label={t('发给 AI','Send to AI')}
      onClick={()=>void send()}>{cropping?<LoaderCircle className="spin"/>:<MessageSquarePlus/>}<span>{t('发给 AI','Send to AI')}</span></button>}
    <button className="icon" title={t('取消选区','Cancel selection')} aria-label={t('取消选区','Cancel selection')} onClick={dismiss}><X/></button>
  </div>
  return <div ref={root} data-page={n} role="group" aria-label={pageLabel} style={{width,height,top,left}} className={'sheet '+(boxMode||box&&drag.current?'select-mode':'')}
    onDoubleClick={double} onPointerDownCapture={start} onPointerMove={dragging} onPointerUp={release}
    onPointerCancel={cancelDrag} onLostPointerCapture={cancelDrag}>
    {menuFirst&&menu}
    <div className="page-paint" ref={paint} aria-hidden="true"/><div className="textLayer" ref={layer} style={textStyle} data-ready={textReady}/>
    {urgent&&!painted&&!failed&&<div className="page-loading" role="status" aria-label={t('页面加载中','Loading page')}><LoaderCircle className="spin"/></div>}
    {(failed||textFailed)&&<button className="page-retry" onClick={()=>setRetry(x=>x+1)}><RefreshCw/>{failed?t('页面加载失败，重试','Page failed to load. Retry'):t('文本层加载失败，重试','Text layer failed to load. Retry')}</button>}
    {!target&&!box&&hits.map((r,i)=><div className={'paper-mark '+markColor} key={i} style={bounds(r,scale,2)}/>)}
    {!target&&!box&&first&&focus&&focus.type!=='search'&&!search&&<button className={'margin-label '+markColor} onClick={()=>latest.current.closeMark()}
      title={t('清除定位','Clear highlight')} style={{top:Math.max(1,first.y*scale-3),[first.x+first.w/2<size.w/2?'left':'right']:4}}>L{focus.line}<X size={11}/></button>}
    {jobs?.map(j=><div key={j.id} className="job-box" style={bounds(j.selection!.box!,scale)}><b>#{j.num}</b></div>)}
    {box&&<div className="crop" style={bounds(box,scale)}/>}
    {!menuFirst&&menu}
  </div>
})


type TextProgress={doc:PDFDocumentProxy;pages:string[];count:number;failed:number}
type Match={page:number;occ:number}
const searchLimit=1200
const emptyMatches:Match[]=[]
function usePdfResults(progress:TextProgress|null,query:string){
  const pages=progress?.pages,count=progress?.count||0
  const chunks=useMemo(()=>new Map<number,string[]>(),[pages])
  const cursor=useMemo(()=>({offset:0,matches:[] as Match[]}),[pages,query])
  const [found,setFound]=useState<{pages:string[];query:string;matches:Match[];complete:boolean}|null>(null)
  useEffect(()=>{
    if(!pages||!query.trim()){setFound(null);return}
    let frame=0
    const {matches}=cursor
    function scan(source:string[]){
      const until=performance.now()+6
      // Stable chunk identities keep core/search's page cache across keystrokes.
      while(cursor.offset<count&&matches.length<=searchLimit){
        const offset=cursor.offset,end=Math.min(offset+32,count)
        let chunk=chunks.get(offset)
        if(!chunk||chunk.length!==end-offset){
          chunk=source.slice(offset,end)
          chunks.set(offset,chunk)
        }
        for(const item of searchPdf(chunk,query,searchLimit+1-matches.length)){
          matches.push({page:item.page+offset,occ:item.occ})
        }
        cursor.offset=end
        if(performance.now()>=until)break
      }
      const complete=cursor.offset>=count||matches.length>searchLimit
      if(complete||matches.length)setFound({pages:source,query,matches:matches.slice(),complete})
      if(!complete)frame=requestAnimationFrame(()=>scan(source))
    }
    scan(pages)
    return ()=>cancelAnimationFrame(frame)
  },[pages,count,chunks,query,cursor])
  const valid=found?.pages===pages&&found?.query===query
  return {results:valid?found.matches:emptyMatches,busy:!!query.trim()&&(!valid||!found.complete)}
}

const initialSize={w:612,h:792}
const initialRange={from:1,to:1,first:1,last:1}
export default function PdfReader(props:Props){
  const {build,compiling,files,project,focus,stale,onCompile,onLog}=props
  const latest=useRef(props)
  useLayoutEffect(()=>{latest.current=props})
  const host=useRef<HTMLDivElement>(null),searchBox=useRef<HTMLInputElement>(null)
  const key=documentKey(props)
  const [opened,setOpened]=useState<{key:string;entry:string;doc:PDFDocumentProxy;size:Size}|null>(null)
  const active=opened?.key===key&&opened.entry===project.entry?opened:null
  const doc=active?.doc,size=active?.size||initialSize
  const [viewport,setViewport]=useState<Viewport>({w:0,h:0,dpi:1})
  const [hidden,setHidden]=useState(true)
  const [sizes,setSizes]=useState<Record<number,Size>>({})
  const [mode,setMode]=useState<Zoom>('width'),[factor,setFactor]=useState(1)
  const [page,setPage]=useState(1),[pageValue,setPageValue]=useState('1')
  const [selecting,setSelecting]=useState(false),[failure,setFailure]=useState<{key:string;message:string}|null>(null)
  const bad=failure?.key===key?failure.message:''
  const [find,setFind]=useState(false),[term,setTerm]=useState(''),[index,setIndex]=useState(0)
  const [progress,setProgress]=useState<TextProgress|null>(null)
  const [visible,setVisible]=useState(initialRange)
  const [searchVisit,visitSearch]=useState(0)
  const pending=useRef<string|null>(null),focusId=useRef(-1)
  const reading=useRef({n:1,ratio:0,horizontal:.5,top:true})
  const pinned=useRef<{n:number;y:number}|null>(null)
  const prevPage=useRef(1),range=useRef(initialRange)
  const layout=useMemo(()=>pageLayout(doc?.numPages||1,size,sizes,viewport,mode,factor),[doc,size,sizes,viewport,mode,factor])
  const percent=Math.round(layout.dimensions(Math.min(page,layout.count)).scale*75)
  const onMeasure=useCallback((n:number,actual:Size)=>{
    setSizes(prev=>{
      const old=prev[n]||size
      return Math.abs(old.w-actual.w)<.01&&Math.abs(old.h-actual.h)<.01?prev:{...prev,[n]:actual}
    })
  },[size])
  const onBoxDone=useCallback(()=>setSelecting(false),[])
  const jobs=useMemo(()=>{
    const map=new Map<number,Job[]>()
    for(const job of project.jobs){
      if(job.type==='translation'||!activeJob(job))continue
      const box=job.selection?.box
      if(!box?.page||![box.x,box.y,box.w,box.h].every(Number.isFinite))continue
      const n=box.page
      if(job.selection?.fingerprint&&job.selection.fingerprint!==build?.fingerprint)continue
      let group=map.get(n)
      if(!group){group=[];map.set(n,group)}
      group.push(job)
    }
    return map
  },[project.jobs,build?.fingerprint])

  useLayoutEffect(()=>{
    const node=host.current!
    let resolution:MediaQueryList|undefined
    function measure(){
      const w=node.clientWidth,h=node.clientHeight,dpi=window.devicePixelRatio||1
      setHidden(!w||!h)
      if(w&&h)setViewport(prev=>prev.w===w&&prev.h===h&&prev.dpi===dpi?prev:{w,h,dpi})
    }
    function monitor(){
      resolution?.removeEventListener('change',monitor)
      resolution=window.matchMedia('(resolution: '+window.devicePixelRatio+'dppx)')
      resolution.addEventListener('change',monitor)
      measure()
    }
    const observer=new ResizeObserver(measure)
    observer.observe(node)
    monitor()
    return ()=>{observer.disconnect();resolution?.removeEventListener('change',monitor)}
  },[])

  useEffect(()=>{
    const bytes=build?.bytes
    pending.current=null
    pinned.current=null
    setOpened(null);setProgress(null);setSizes({});setIndex(0);setFailure(null);setSelecting(false)
    if(!bytes)return
    const controller=new AbortController()
    const {signal}=controller
    let task:ReturnType<typeof openPdf>|undefined
    void (async()=>{
      task=openPdf(bytes)
      const d=await task.promise
      signal.throwIfAborted()
      const first=await d.getPage(1)
      signal.throwIfAborted()
      const vp=first.getViewport({scale:1})
      setOpened({key,entry:project.entry,doc:d,size:{w:vp.width,h:vp.height}})
      const result=await extractPages(d,Infinity,{signal,progress:(pages,failed)=>{
        setProgress({doc:d,pages,count:pages.length,failed})
      }})
      const current=latest.current
      if(!signal.aborted&&documentKey(current)===key&&current.project.entry===project.entry)current.onText(result)
    })().catch(e=>{if(!signal.aborted)setFailure({key,message:errText(e)})})
    return ()=>{
      controller.abort()
      void task?.destroy().catch(()=>{})
    }
  },[key])

  function track(){
    const h=host.current
    if(hidden||!h||!doc||!viewport.h||!viewport.w)return
    const y=h.scrollTop,line=y+viewport.h*.38
    if(pinned.current&&Math.abs(y-pinned.current.y)>.5)pinned.current=null
    const n=pinned.current?.n??(y<4?1:y+viewport.h>=layout.height-1?layout.count:layout.pageAt(line))
    const d=layout.dimensions(n)
    reading.current={n,ratio:clamp((line-d.top)/(d.size.h*d.scale),0,1),
      horizontal:clamp((h.scrollLeft+viewport.w*.5-d.left)/(d.size.w*d.scale),0,1),top:n===1&&y<4}
    const first=layout.pageAt(y),last=layout.pageAt(y+viewport.h-1)
    const margin=Math.min(700,viewport.h*.8)
    const from=Math.max(first-1,layout.pageAt(y-margin)),to=Math.min(last+1,layout.pageAt(y+viewport.h+margin))
    const prev=range.current
    if(prev.from!==from||prev.to!==to||prev.first!==first||prev.last!==last){
      range.current={from,to,first,last}
      setVisible(range.current)
    }
    if(n!==prevPage.current){
      prevPage.current=n;setPage(n);setPageValue(String(n));latest.current.onPage?.(n)
    }
  }
  useLayoutEffect(()=>{
    const h=host.current,point=reading.current
    if(hidden||!h||!doc||!viewport.h||!viewport.w)return
    const d=layout.dimensions(Math.min(point.n,doc.numPages))
    h.scrollTop=point.top?0:Math.max(0,d.top+point.ratio*d.size.h*d.scale-viewport.h*.38)
    h.scrollLeft=Math.max(0,d.left+point.horizontal*d.size.w*d.scale-viewport.w*.5)
    if(pinned.current)pinned.current={n:Math.min(point.n,doc.numPages),y:h.scrollTop}
    track()
  },[layout,doc,hidden])
  function jump(n:number){
    const h=host.current
    if(!doc||!h)return
    const p=clamp(n,1,doc.numPages)
    const d=layout.dimensions(p)
    h.scrollTop=Math.max(0,d.top-Math.max(15,viewport.h*.38-d.size.h*d.scale*.5))
    // At low zoom several pages may share the same clamped scroll position.
    pinned.current={n:p,y:h.scrollTop}
    track()
    setPageValue(String(prevPage.current))
  }
  function goTo(n:number){
    pending.current=null
    jump(n)
  }
  const anchor=useMemo(()=>{
    if(!focus||!doc||!build?.sync)return
    const {points,lines}=manuscript(props)
    if(!lines[focus.file])return
    return forwardSync(points,focus.file,focus.line,focus.image||/\\includegraphics/.test(lines[focus.file][focus.line-1]||'')) as Point|undefined
  },[focus,doc,build?.sync,files,project.entry])
  const text=progress&&progress.doc===doc?progress:null
  const {results,busy}=usePdfResults(text,find?term:'')
  const count=Math.min(results.length,searchLimit),result=find?results[index]:undefined
  const search=useMemo(()=>result?{term,occ:result.occ,visit:searchVisit}:undefined,[result?.occ,result?.page,term,searchVisit])
  useLayoutEffect(()=>{
    if(hidden||!doc||!result||!search)return
    pending.current='search:'+search.visit
    if(result.page!==prevPage.current)jump(result.page)
  },[doc,search,hidden])
  useLayoutEffect(()=>{
    if(hidden||!doc||!anchor||!focus||focus.id===focusId.current)return
    focusId.current=focus.id
    if(focus.scroll!==false){
      pending.current='anchor:'+focus.id
      setFind(false)
      if(anchor.page!==prevPage.current)jump(anchor.page)
    }
  },[focus,anchor,doc,hidden])
  useEffect(()=>{
    function copy(e:ClipboardEvent){
      const area=host.current,selected=window.getSelection()
      if(!area||e.defaultPrevented||!e.clipboardData||readerInactive(area)||!selected||selected.isCollapsed)return
      if(e.target instanceof Element&&e.target.closest('input,textarea,[contenteditable="true"]'))return
      const layer=selected.focusNode?.parentElement?.closest<HTMLElement>('.textLayer')
      if(!layer||!area.contains(layer)||!area.contains(selected.anchorNode))return
      const text=selected.toString()
      if(!text)return
      if(!layer.contains(selected.anchorNode)&&!crossPageFragment(layer,selected.getRangeAt(0),text))return
      e.clipboardData.setData('text/plain',text)
      e.preventDefault()
    }
    document.addEventListener('copy',copy)
    return ()=>document.removeEventListener('copy',copy)
  },[])
  useEffect(()=>{
    const keyDown=(e:KeyboardEvent)=>{
      const shortcut=(e.ctrlKey||e.metaKey)&&!e.altKey&&!e.shiftKey&&e.key.toLowerCase()==='f'
      if((!shortcut&&e.key!=='Escape')||e.defaultPrevented||e.isComposing||readerInactive(host.current))return
      const target=e.target as HTMLElement|null
      if(target?.closest?.('dialog,.modal'))return
      if(shortcut&&(target===searchBox.current||!target?.closest?.('.editor,textarea,input,[contenteditable="true"]'))){
        e.preventDefault()
        setSelecting(false);setFind(true)
        searchBox.current?.select()
      }
      if(e.key==='Escape'){pending.current=null;setFind(false);setSelecting(false)}
    }
    document.addEventListener('keydown',keyDown)
    return ()=>document.removeEventListener('keydown',keyDown)
  },[])
  function zoom(delta:number){
    setFactor(clamp((Math.round(percent/10)*10+delta)/75,.4,4));setMode('fixed')
  }
  function nextFind(step:number){
    if(!count)return
    visitSearch(v=>v+1)
    setIndex(i=>(i+step+count)%count)
  }
  const working=!!doc&&(busy||text?.count!==doc.numPages)
  const matchText=(count?index+1:0)+' / '+count+(results.length>searchLimit?'+':'')
  const fitTitle=mode==='page'?t('适合页宽','Fit width'):t('适合整页','Fit page')
  const prevTitle=t('上一页','Previous page'),nextTitle=t('下一页','Next page')
  const compilingNow=compiling||!!key&&opened?.key!==key&&!bad
  return <section className="pdf pane" aria-label={t('PDF 阅读器','PDF reader')}>
    <div className="toolbar pdfbar">
      <div className="tools">
        <button className="icon" title={fitTitle} aria-label={fitTitle} onClick={()=>setMode(mode==='page'?'width':'page')}><Maximize/></button>
        <button className="icon" title={prevTitle} aria-label={prevTitle} disabled={!doc||page<=1} onClick={()=>goTo(page-1)}><ChevronLeft/></button>
        <div className="pagecount"><input aria-label={t('页码','Page number')} inputMode="numeric" disabled={!doc} value={pageValue}
          style={{width:Math.max(29,11+8*String(layout.count).length)}} onFocus={e=>e.target.select()} onChange={e=>setPageValue(e.target.value.replace(/\D/g,''))}
          onBlur={()=>{if(pageValue!==String(page))goTo(Number(pageValue)||page)}} onKeyDown={e=>{if(e.key==='Enter')e.currentTarget.blur()}}/> / {doc?.numPages||'–'}</div>
        <button className="icon" title={nextTitle} aria-label={nextTitle} disabled={!doc||page>=layout.count} onClick={()=>goTo(page+1)}><ChevronRight/></button>
      </div>
      <div className="tools main-tools">
        <button title={t('框选文字或图表 · Shift + 拖动','Select text or a figure · Shift + drag')} disabled={!doc} aria-pressed={selecting}
          className={selecting?'on':''} onClick={()=>{setFind(false);setSelecting(!selecting)}}><Scan/><span>{t('框选','Select')}</span></button>
        <button title={t('重新编译 · Ctrl + B','Recompile · Ctrl + B')} onClick={onCompile} disabled={compiling}><RefreshCw className={compiling?'spin':''}/><span>{compiling?t('编译中','Compiling'):stale?t('更新 PDF','Update PDF'):t('重新编译','Recompile')}</span></button>
      </div>
      <div className="tools">
        <button className={'icon '+(find?'on':'')} title={t('查找 PDF · Ctrl + F','Find in PDF · Ctrl + F')} aria-expanded={find} onClick={()=>{setSelecting(false);setFind(!find)}}><Search/></button>
        <span className="divider"/>
        <button className="icon" title={t('缩小','Zoom out')} onClick={()=>zoom(-10)} disabled={percent<=30}><ZoomOut/></button>
        <button className="zoom" title={t('恢复适合页宽','Fit to width')} onClick={()=>setMode('width')}>{percent}%</button>
        <button className="icon" title={t('放大','Zoom in')} onClick={()=>zoom(10)} disabled={percent>=300}><ZoomIn/></button>
      </div>
    </div>
    {find&&<div className="findbar" role="search">
      <Search/><input ref={searchBox} autoFocus aria-label={t('在 PDF 中查找','Find in PDF')} placeholder={t('在 PDF 中查找','Find in PDF')} value={term}
        onChange={e=>{setIndex(0);visitSearch(v=>v+1);setTerm(e.target.value)}}
        onKeyDown={e=>{if(e.key==='Enter'&&!e.nativeEvent.isComposing)nextFind(e.shiftKey?-1:1)}}/>
      <small role="status">{matchText}</small>
      {working&&<span role="status" title={t('正在检索 PDF','Searching PDF')}><LoaderCircle className="spin"/></span>}
      {!!text?.failed&&<span role="status" title={t('有 '+text.failed+' 页无法提取文字','Text unavailable on '+text.failed+' page(s)')}><FileWarning/></span>}
      <button className="icon" title={t('上一处','Previous match')} disabled={!count} onClick={()=>nextFind(-1)}><ChevronUp/></button>
      <button className="icon" title={t('下一处','Next match')} disabled={!count} onClick={()=>nextFind(1)}><ChevronDown/></button>
      <button className="icon" title={t('关闭查找','Close search')} onClick={()=>setFind(false)}><X/></button>
    </div>}
    {stale&&doc&&!compiling&&!find&&!selecting&&<button onClick={onLog} className="stale-info"><Info/>{t('当前显示上一次成功编译的版本','Showing the last successful build')}</button>}
    {selecting&&<div className="box-hint"><Scan/>{t('在页面上拖动框选 · Esc 取消','Drag on the page · Esc to cancel')}</div>}
    <div className="pdf-scroll" style={{overflowX:layout.width<=viewport.w?'hidden':'auto'}}
      ref={host} onScroll={track} onWheel={()=>{pending.current=null}} onPointerDown={()=>{pending.current=null}}
      tabIndex={0} aria-label={t('文档页面','Document pages')}>
      {bad||!doc?<div className="empty full">{bad||!compilingNow?<><FileWarning/>
        <b>{bad?t('PDF 加载失败','Could not load the PDF'):t('还没有可显示的 PDF','No PDF to display yet')}</b>
        <p>{bad||t('请检查编译设置和日志。','Check the build settings and log.')}</p>
        <button className="outline-btn" onClick={onLog}>{t('查看编译日志','View build log')}</button></>:
        <><LoaderCircle className="spin"/><b>{compiling?t('正在本机编译','Compiling locally'):t('正在加载 PDF','Loading PDF')}</b><p>{project.entry}</p></>}</div>:
      <div className="pages pdf-pages" style={{width:layout.width,height:layout.height}}>
        {!hidden&&Array.from({length:Math.max(0,Math.min(visible.to,doc.numPages)-visible.from+1)},(_,i)=>{
          const n=visible.from+i,located=anchor?.page===n&&!(find&&term)
          return <Sheet key={key+'/'+n} n={n} doc={doc} {...layout.dimensions(n)} dpi={viewport.dpi} pageLabel={t('第 '+n+' 页','Page '+n)}
            urgent={n>=visible.first&&n<=visible.last} jobs={jobs.get(n)} latest={latest} pending={pending}
            onMeasure={onMeasure} onBoxDone={onBoxDone} boxMode={selecting} canTranslate={!!props.onTranslate}
            focus={located?focus:null} anchor={located?anchor:undefined} search={result?.page===n?search:undefined}/>
        })}
      </div>}
    </div>
  </section>
}
