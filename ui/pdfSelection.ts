import type {PDFPageProxy,TextLayer} from 'pdfjs-dist'

type Content=Awaited<ReturnType<PDFPageProxy['getTextContent']>>
type Item=Extract<Content['items'][number],{str:string}>
type Run={item:Item;x:number;end:number;y:number;h:number;text:string;index:number}
type Row={y:number;runs:Run[]}
type Side='left'|'right'|'full'|'edge'
type Line={side:Side;runs:Run[]}
type Tag={side:Side;line:number}
const tags=new WeakMap<Content,{labels:Tag[];gap:number}>()

// Use the unrotated PDF coordinate system, just as PDF.js does for its spans.
// Reorder only the text overlay. The page canvas and its glyphs are untouched.
function linesOf(runs:Run[],em:number){
  const rows:Row[]=[]
  runs.sort((a,b)=>a.y-b.y||a.x-b.x)
  for(const run of runs){
    const prev=rows.at(-1)
    if(!prev||run.y-prev.y>em*.43)rows.push({y:run.y,runs:[run]})
    else prev.runs.push(run)
  }
  for(const row of rows)row.runs.sort((a,b)=>a.x-b.x||a.index-b.index)
  return rows
}

// A line number is part of a vertical series, outside the flow of the line.
// Never use a textual rule that removes arbitrary numbers from a passage.
function numberTracks(rows:Row[],width:number,em:number){
  const candidates:Run[]=[]
  for(const row of rows){
    const words=row.runs.filter(run=>run.text)
    for(let i=0;i<words.length;i++){
      const run=words[i],mid=(run.x+run.end)/2
      if(!/^\d{1,5}$/.test(run.text)||run.h>em*1.08)continue
      const margin=mid<width*.20||mid>width*.80
      const gutter=Math.abs(mid-width*.5)<width*.085&&run.h<em*.9
      if(!margin&&!gutter)continue
      const prev=words[i-1],next=words[i+1]
      const close=em*.48
      // Keep attached glyphs even on a page with unusually narrow margins.
      if(prev&&Math.abs(prev.y-run.y)<em*.2&&run.x-prev.end<close||
        next&&Math.abs(next.y-run.y)<em*.2&&next.x-run.end<close)continue
      // Numbers at the outer edge can be vertically offset by half a line.
      // A neighbour on a different baseline must not break a valid series.
      if(mid>=width*.085&&mid<=width*.915){
        if(prev&&run.x-prev.end<close||next&&next.x-run.end<close)continue
        if(margin&&(mid<width*.5?!!prev:!!next))continue
      }
      candidates.push(run)
    }
  }
  const excluded=new Set<Run>()
  const center=(r:Run)=>(r.x+r.end)/2
  candidates.sort((a,b)=>center(a)-center(b))
  for(let i=0;i<candidates.length;){
    const start=i++
    while(i<candidates.length&&center(candidates[i])-center(candidates[start])<=.56*em)i++
    if(i-start<3)continue
    const group=candidates.slice(start,i).sort((a,b)=>a.y-b.y)
    const x=center(group[0]),outer=x<width*.085||x>width*.915
    let consecutive=0
    for(let j=1;j<group.length;j++){
      const a=group[j-1],b=group[j],gap=b.y-a.y
      if(+b.text===+a.text+1&&gap>em*.5&&gap<em*3)consecutive++
    }
    if(consecutive<2||consecutive<(group.length-1)*.5)continue
    const small=group.filter(r=>r.h<em*.9).length>=group.length*.75
    if(!small&&!outer)continue
    if(group.every(r=>/^(19|20)\d\d$/.test(r.text)))continue
    for(const run of group)excluded.add(run)
  }
  return excluded
}

// Look for a persistent vertical gap flanked by text on overlapping lines.
// A centred title or an isolated table cell is insufficient evidence.
function findGutter(rows:Row[],width:number,em:number){
  let best=0,score=0
  const step=Math.max(width/180,em*.23)
  for(let x=width*.5-step*8;x<=width*.5+step*8;x+=step){
    let left=0,right=0,both=0,crossing=0
    let l0=Infinity,r0=Infinity,l1=-Infinity,r1=-Infinity
    for(const row of rows){
      let a=0,b=0,cross=false
      for(const r of row.runs){
        if(!r.text)continue
        if(r.end<=x-em*.36)a+=r.text.length
        else if(r.x>=x+em*.36)b+=r.text.length
        else{cross=true;break}
      }
      if(cross){crossing++;continue}
      if(a>=4){left++;l0=Math.min(l0,row.y);l1=row.y}
      if(b>=4){right++;r0=Math.min(r0,row.y);r1=row.y}
      if(a>=4&&b>=4)both++
    }
    const support=Math.min(left,right)
    if(support<2||Math.min(l1,r1)-Math.max(l0,r0)<em*.6||crossing>support+1)continue
    const s=support*3+both*2-crossing*1.5-Math.abs(x-width*.5)/step*.18
    if(s>score){best=x;score=s}
  }
  return best
}
function layout(rows:Row[],gutter:number,height:number,em:number){
  const head:Line[]=[],left:Line[]=[],right:Line[]=[],tail:Line[]=[]
  const leftRuns:Run[]=[],rightRuns:Run[]=[]
  const add=(group:Line[],side:Side,runs:Run[])=>{
    const first=runs.findIndex(r=>r.text)
    if(first===-1)return
    const last=runs.findLastIndex(r=>r.text)
    group.push({side,runs:runs.slice(first,last+1)})
  }
  for(let i=0;i<rows.length;i++){
    const {runs,y}=rows[i]
    const isolatedTop=y<height*.115&&i===0&&rows[i+1]?.y-y>em*1.7
    const isolatedBottom=y>height*.9&&i===rows.length-1&&y-rows[i-1]?.y>em*1.7
    const across=gutter&&runs.some(r=>r.text&&r.x<gutter-em*.4&&r.end>gutter+em*.4)
    if(isolatedTop||isolatedBottom||across){
      const edge=isolatedBottom&&runs.every(r=>!r.text||/^\d{1,5}$/.test(r.text))||
        isolatedTop&&y<height*.085&&runs.every(r=>!r.text||r.h<=em*1.03)
      add(isolatedBottom||across&&y>height*.5?tail:head,edge?'edge':'full',runs)
    }else if(!gutter)add(left,'full',runs)
    else{
      for(const r of runs)((r.x+r.end)*.5<gutter?leftRuns:rightRuns).push(r)
    }
  }
  // Rebuild lines per column. A staggered opposite baseline can otherwise
  // detach an exponent from its base even when their positions are close.
  for(const row of linesOf(leftRuns,em))add(left,'left',row.runs)
  for(const row of linesOf(rightRuns,em))add(right,'right',row.runs)
  return [...head,...left,...right,...tail]
}

export function readingOrder(page:Pick<PDFPageProxy,'view'>,content:Content):Content{
  const [x0,y0,x1,y1]=page.view,width=x1-x0,height=y1-y0
  if(!(width>0&&height>0)||content.items.length<4)return content
  const runs:Run[]=[],sizes=new Map<number,number>()
  let letters=0
  for(let index=0;index<content.items.length;index++){
    const item=content.items[index]
    if(!('str' in item))return content
    if(!item.str)continue
    const [a,b,c,d,tx,ty]=item.transform
    const x=tx-x0,y=y1-ty,h=Math.hypot(c,d),text=item.str.trim()
    if(!Number.isFinite(x+y+h+item.width)||!h||item.dir==='rtl'||item.dir==='ttb')return content
    if(Math.abs(b)<Math.abs(a)*.2&&text&&/\p{L}/u.test(text)){
      const pt=Math.round(h*2)/2
      sizes.set(pt,(sizes.get(pt)||0)+text.length)
      letters+=text.length
    }
    runs.push({item,x,end:x+item.width,y,h,text,index})
  }
  if(!letters)return content
  let em=0,weight=0
  for(const [size,count] of Array.from(sizes).sort((a,b)=>a[0]-b[0])){
    weight+=count
    if(weight>=letters/2){em=size;break}
  }
  if(!em)return content
  const rows=linesOf(runs,em),numbers=numberTracks(rows,width,em)
  const body=linesOf(runs.filter(r=>!numbers.has(r)),em).filter(row=>row.runs.some(r=>r.text))
  const gutter=findGutter(body,width,em)
  if(!gutter&&!numbers.size)return content
  const ordered=layout(body,gutter,height,em)
  const items:Item[]=[],labels:Tag[]=[]
  for(let line=0;line<ordered.length;line++){
    const {side,runs}=ordered[line]
    for(let i=0;i<runs.length;i++){
      const {item}=runs[i]
      const hasEOL=i===runs.length-1&&line<ordered.length-1
      items.push(item.hasEOL===hasEOL?item:{...item,hasEOL})
      labels.push({side,line})
    }
  }
  const result={...content,items}
  tags.set(result,{labels,gap:gutter/width})
  return result
}

export function tagReadingOrder(content:Content,tl:TextLayer,layer:HTMLElement){
  const order=tags.get(content)
  if(!order)return
  const {labels,gap}=order
  layer.dataset.pdfGutter=String(gap)
  const spans=tl.textDivs
  for(let i=0;i<spans.length;i++){
    spans[i].dataset.pdfColumn=labels[i].side
    spans[i].dataset.pdfLine=String(labels[i].line)
  }
}

// Chromium resolves a caret in a column gap to a DOM neighbour, sometimes
// several hundred words away. Resolve that gap against the visible line boxes.
type Cell={node:Text;x:number;end:number;top:number;bottom:number}
type VisualLine={cells:Cell[];side:Side;top:number;bottom:number}
type Geometry={width:number;height:number;gutter:number;lines:VisualLine[]}
type Hit={node:Text;offset:number;side:Side;direct:boolean}
const geometryCache=new WeakMap<HTMLElement,Geometry>()
const gestures=new WeakMap<HTMLElement,AbortController>()

function geometry(layer:HTMLElement,rect:DOMRect){
  const cached=geometryCache.get(layer)
  if(cached&&cached.width===rect.width&&cached.height===rect.height)return cached
  const lines:VisualLine[]=[]
  let last=''
  for(const span of layer.querySelectorAll<HTMLElement>('span[data-pdf-line]')){
    const side=span.dataset.pdfColumn as Side,line=span.dataset.pdfLine!
    const node=span.firstChild
    if(side==='edge'||!(node instanceof Text)||!node.length)continue
    const r=span.getBoundingClientRect()
    if(!r.width||!r.height)continue
    const cell={node,x:r.left-rect.left,end:r.right-rect.left,top:r.top-rect.top,bottom:r.bottom-rect.top}
    if(last!==line){
      last=line
      lines.push({cells:[],side,top:cell.top,bottom:cell.bottom})
    }
    const row=lines[lines.length-1]
    row.top=Math.min(row.top,cell.top)
    row.bottom=Math.max(row.bottom,cell.bottom)
    row.cells.push(cell)
  }
  const result={lines,gutter:Number(layer.dataset.pdfGutter)*rect.width,width:rect.width,height:rect.height}
  geometryCache.set(layer,result)
  return result
}
const segmenter=new Intl.Segmenter(undefined,{granularity:'grapheme'})
function caret(cell:Cell,x:number,rect:DOMRect){
  const {node}=cell
  if(x<=cell.x)return 0
  if(x>=cell.end)return node.length
  const pos=document.caretPositionFromPoint(rect.left+x,rect.top+(cell.top+cell.bottom)*.5)
  if(pos?.offsetNode===node)return pos.offset
  // Overlapping formula glyphs can cover the expected hit target.
  const segments=Array.from(segmenter.segment(node.data))
  const range=document.createRange()
  let lo=0,hi=segments.length
  while(lo<hi){
    const mid=(lo+hi)>>>1,{index,segment}=segments[mid]
    range.setStart(node,index);range.setEnd(node,index+segment.length)
    const r=range.getBoundingClientRect()
    if(rect.left+x<r.left+r.width*.5)hi=mid
    else lo=mid+1
  }
  return segments[lo]?.index??node.length
}
function hit(layer:HTMLElement,clientX:number,clientY:number,preferred?:Side,starting=false):Hit|undefined{
  if(layer.dataset.pdfGutter===undefined||Number(layer.dataset.mainRotation))return
  const rect=layer.getBoundingClientRect(),view=geometry(layer,rect)
  const x=clientX-rect.left,y=clientY-rect.top
  let best:VisualLine|undefined,head:VisualLine|undefined,tail:VisualLine|undefined,score=Infinity
  const side=preferred||(view.gutter?(x<view.gutter?'left':'right'):'full')
  for(const line of view.lines){
    if(line.side!==side&&line.side!=='full')continue
    if(!head||line.top<head.top)head=line
    if(!tail||line.bottom>tail.bottom)tail=line
    const dy=Math.max(line.top-y,0,y-line.bottom)
    const value=dy*2+Math.abs(y-(line.top+line.bottom)*.5)
    if(value<score){score=value;best=line}
  }
  if(!best)return
  const h=best.bottom-best.top
  if(starting&&(y<best.top-h*3||y>best.bottom+h*3))return
  if(best===head&&y<best.top-h*.35)return {node:best.cells[0].node,offset:0,side:best.side,direct:false}
  if(best===tail&&y>best.bottom+h*.35){
    const node=best.cells.at(-1)!.node
    return {node,offset:node.length,side:best.side,direct:false}
  }
  let word=best.cells[0],distance=Infinity
  for(const cell of best.cells){
    const dx=Math.max(cell.x-x,0,x-cell.end)
    const dy=Math.max(cell.top-y,0,y-cell.bottom)
    if(dx+dy*.2<distance){word=cell;distance=dx+dy*.2}
  }
  const offset=caret(word,x,rect)
  return {node:word.node,offset,side:best.side,direct:distance<.1}
}

export function beginReadingDrag(layer:HTMLElement,event:PointerEvent){
  if(event.pointerType!=='mouse'||event.ctrlKey||event.altKey||event.metaKey)return
  const area=layer.closest<HTMLElement>('.pdf-scroll'),selection=window.getSelection()
  const {pointerId,clientX:x0,clientY:y0}=event
  const first=hit(layer,x0,y0,undefined,true)
  if(!area||!selection||!first)return
  gestures.get(layer)?.abort()
  const controller=new AbortController(),{signal}=controller
  gestures.set(layer,controller)
  const initial=layer.getBoundingClientRect()
  const gap=Number(layer.dataset.pdfGutter)*initial.width
  const uncertain=!first.direct&&gap&&Math.abs(x0-initial.left-gap)<initial.width*.045
  let x=x0,y=y0,moved=false,frame=0
  const update=()=>{
    if(!first.node.isConnected){controller.abort();return}
    const rect=area.getBoundingClientRect()
    const px=Math.max(rect.left+1,Math.min(x,rect.left+area.clientWidth-1))
    const py=Math.max(rect.top+1,Math.min(y,rect.top+area.clientHeight-1))
    const sheet=document.elementFromPoint(px,py)?.closest('.sheet')
    const current=sheet&&area.contains(sheet)?sheet.querySelector<HTMLElement>('.textLayer'):null
    const dest=current||layer
    let anchor=first
    const lock=dest===layer&&!uncertain&&first.side!=='full'?first.side:undefined
    let focus=hit(dest,px,py,lock)
    if(!focus&&dest!==layer){
      const pos=document.caretPositionFromPoint(px,py)
      if(pos?.offsetNode instanceof Text&&dest.contains(pos.offsetNode)){
        focus={node:pos.offsetNode,offset:pos.offset,side:'full',direct:true}
      }
    }
    if(!focus)return
    if(dest===layer&&uncertain&&focus.side!==first.side&&focus.side!=='full'){
      anchor=hit(layer,x0,y0,focus.side)??first
    }
    selection.setBaseAndExtent(anchor.node,anchor.offset,focus.node,focus.offset)
    if(frame||signal.aborted)return
    const delta=y<rect.top?Math.max(-30,y-rect.top):y>rect.top+area.clientHeight?Math.min(30,y-rect.top-area.clientHeight):0
    if(delta)frame=requestAnimationFrame(()=>{
      frame=0
      const top=area.scrollTop
      area.scrollTop+=delta
      if(area.scrollTop!==top)update()
    })
  }
  const move=(e:PointerEvent)=>{
    if(e.pointerId!==pointerId)return
    x=e.clientX;y=e.clientY
    if(!moved&&Math.abs(x-x0)+Math.abs(y-y0)<2)return
    moved=true
    update()
  }
  const done=(e:PointerEvent)=>{
    if(e.pointerId!==pointerId)return
    if(e.type==='pointerup')move(e)
    controller.abort()
  }
  const listen={capture:true,signal}
  document.addEventListener('pointermove',move,listen)
  document.addEventListener('pointerup',done,listen)
  document.addEventListener('pointercancel',done,listen)
  document.addEventListener('keydown',e=>{
    if(e.key==='Escape'){controller.abort();selection.removeAllRanges()}
  },listen)
  window.addEventListener('blur',()=>controller.abort(),listen)
  signal.addEventListener('abort',()=>{
    cancelAnimationFrame(frame)
    gestures.delete(layer)
  },{once:true})
  // Keep the native Selection so highlighter, accessibility and copy agree.
  event.preventDefault()
  area.focus({preventScroll:true})
}

export function forgetReadingOrder(layer:HTMLElement){
  gestures.get(layer)?.abort()
  geometryCache.delete(layer)
  delete layer.dataset.pdfGutter
}
