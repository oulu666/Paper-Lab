import React,{createContext,memo,useContext,useDeferredValue,useEffect,useId,useLayoutEffect,useMemo,useRef,useState,useSyncExternalStore} from 'react'
import {Braces,Check,Copy,Minus,Plus,Sigma,X} from 'lucide-react'
import katex from 'katex'
import {readingParts,hasNotation} from '../core/readable.mjs'
import {projectMacros} from '../core/notation.mjs'
import {language,t,watchPreferences,type Language} from './locale'
import type {Build,Files} from './types'

type Formula={source:string;tex:string;block:boolean}
type Part=Formula&{kind:string;text:string;children?:Part[]}
type View={
  defs:ReturnType<typeof projectMacros>
  numbers?:Build['notation']
  language:Language
  render:typeof markup
  sourceMode:boolean
  toggle:()=>void
  inspect?:(formula:Formula)=>void
}
const Reading=createContext<View>({defs:new Map(),language:'zh',render:markup,sourceMode:false,toggle:()=>{}})

function markup(tex:string,displayMode:boolean){
  if(!tex||tex.length>18000)return null
  try{
    // Content remains local. Only KaTeX-generated, untrusted-mode markup is inserted.
    const html=katex.renderToString(tex,{
      displayMode,strict:'ignore',output:'htmlAndMathml',trust:false,
      throwOnError:true,maxExpand:240,maxSize:32,globalGroup:false
    })
    if(html.length>580000||/class="katex-error"|<(?:a|img|script|iframe|object|style)\b/i.test(html))return null
    return html
  }catch{return null}
}
// One bounded cache per open project. The key is the expanded expression,
// never the original macro or reference, and display style has its own entry.
function createRenderer():typeof markup{
  const cache=new Map<string,string|null>()
  let chars=0
  return (tex,display)=>{
    if(!tex||tex.length>18000)return null
    const key=(display?'D':'I')+tex
    const hit=cache.get(key)
    if(hit!==undefined){
      cache.delete(key)
      cache.set(key,hit)
      return hit
    }
    const html=markup(tex,display)
    chars+=key.length+(html?.length||0)
    cache.set(key,html)
    while(cache.size>256||chars>1500000){
      const first=cache.keys().next().value!
      chars-=first.length+(cache.get(first)?.length||0)
      cache.delete(first)
    }
    return html
  }
}
function sameMacros(a:View['defs'],b:View['defs']){
  if(a.size!==b.size)return false
  for(const [name,def] of a){
    const other=b.get(name)
    if(!other||other.n!==def.n||other.optional!==def.optional||other.body!==def.body)return false
  }
  return true
}
function useMacros(files:Files,entry:string){
  const [defs,setDefs]=useState(()=>projectMacros(files,entry))
  const scanned=useRef({files,entry})
  useLayoutEffect(()=>{
    if(scanned.current.files===files&&scanned.current.entry===entry)return
    const scan=()=>{
      const next=projectMacros(files,entry)
      scanned.current={files,entry}
      setDefs(prev=>sameMacros(prev,next)?prev:next)
    }
    // File edits arrive on every keystroke. An entry point change is immediate.
    if(scanned.current.entry!==entry)return scan()
    const timer=window.setTimeout(scan,140)
    return ()=>window.clearTimeout(timer)
  },[files,entry])
  return defs
}

// Keep intrinsic, unzoomed widths measurable. Read all widths before writing
// zoom so an entire review list needs only one layout pass per frame.
type Fit={inner:HTMLSpanElement;outer:HTMLElement;minimum:number;fixed?:number}
const targets=new WeakMap<Element,Fit>(),pending=new Set<Fit>()
let observer:ResizeObserver|undefined,frame=0
function queueFit(item:Fit){
  pending.add(item)
  if(frame)return
  frame=requestAnimationFrame(()=>{
    frame=0
    const sizes=Array.from(pending,({inner,outer,minimum,fixed})=>{
      const css=getComputedStyle(outer)
      const room=outer.clientWidth-parseFloat(css.paddingLeft)-parseFloat(css.paddingRight)
      const width=Math.max(inner.offsetWidth,inner.scrollWidth)
      const scale=fixed??(width>room?Math.max(minimum,Math.floor((room-2)*1000/width)/1000):1)
      return {inner,outer,room,width,scale}
    })
    pending.clear()
    for(const {inner,outer,room,width,scale} of sizes){
      if(room<=0||!width)continue
      if(Number(inner.style.zoom||1)!==scale)inner.style.zoom=String(scale)
      outer.classList.toggle('pl-wide',width*scale>room+2)
    }
  })
}
function FittedHtml({html,minimum,fixed,contentRef}:{html:string;minimum:number;fixed?:number;contentRef?:React.RefObject<HTMLSpanElement|null>}){
  const ownRef=useRef<HTMLSpanElement>(null),ref=contentRef||ownRef
  useLayoutEffect(()=>{
    const inner=ref.current,outer=inner?.parentElement
    if(!inner||!outer)return
    const item={inner,outer,minimum,fixed}
    observer??=new ResizeObserver(entries=>{
      for(const entry of entries){
        const target=targets.get(entry.target)
        if(target)queueFit(target)
      }
    })
    // Font loading and column resizing can change either width.
    for(const node of [inner,outer]){
      targets.set(node,item)
      observer.observe(node)
    }
    queueFit(item)
    return ()=>{
      pending.delete(item)
      for(const node of [inner,outer]){
        targets.delete(node)
        observer?.unobserve(node)
      }
    }
  },[html,minimum,fixed,ref])
  return <span ref={ref} className="pl-formula-content" dangerouslySetInnerHTML={{__html:html}}/>
}

const FormulaBox=memo(function FormulaBox({source,tex,block,inspect,render}:Formula&Pick<View,'inspect'|'render'|'language'>){
  const html=render(tex,block)
  if(!html)return <code className="pl-literal pl-unparsed" title={t('这个片段保留原始写法','Could not typeset this expression. Showing the original source.')}>{source}</code>
  const content=block?<FittedHtml html={html} minimum={.82}/>:<span className="pl-formula-content" dangerouslySetInnerHTML={{__html:html}}/>
  const cls='pl-formula'+(block?' pl-display':'')
  if(!inspect)return <span className={cls} title={source}>{content}</span>
  return <button type="button" className={cls} onClick={e=>{e.stopPropagation();inspect({source,tex,block})}}
    data-hint={block?t('横向滚动或点击放大','Scroll horizontally or click to enlarge'):undefined}
    title={t('放大查看 · ','Enlarge · ')+source} aria-label={t('放大公式 ','Enlarge formula ')+tex}>{content}</button>
})
function FormulaDialog({formula,close}:{formula:Formula;close:()=>void}){
  const el=useRef<HTMLDialogElement>(null),raw=useRef<HTMLTextAreaElement>(null)
  const {render}=useContext(Reading)
  const [copyState,setCopyState]=useState<'idle'|'copied'|'selected'>('idle')
  const html=useMemo(()=>render(formula.tex,true)||render(formula.tex,false),[render,formula.tex])
  const [zoom,setZoom]=useState<number|undefined>()
  const contentRef=useRef<HTMLSpanElement>(null)
  const step=(by:number)=>setZoom(z=>Math.max(.65,Math.min(2.4,+((z??Number(contentRef.current?.style.zoom||1))+by).toFixed(2))))
  useEffect(()=>{const d=el.current;d?.showModal();return ()=>d?.close()},[])
  async function copy(){
    try{await navigator.clipboard.writeText(formula.source);setCopyState('copied')}
    catch{raw.current?.focus();raw.current?.select();setCopyState('selected')}
  }
  return <dialog ref={el} aria-label={t('公式放大','Enlarged formula')} className="pl-formula-dialog" onCancel={close} onClick={e=>{if(e.target===el.current){const r=el.current!.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)close()}}}>
    <div className="row pl-dialog-bar"><Sigma/><h2>{t('公式','Formula')}</h2><div className="flex"/>
      <div className="row pl-size" role="group" aria-label={t('公式缩放','Formula zoom')}>
        <button aria-label={t('缩小公式','Zoom out')} disabled={zoom===.65} onClick={()=>step(-.15)}><Minus/></button>
        <button title={t('根据窗口自动调整显示大小','Fit the formula to the window')} aria-pressed={zoom===undefined} onClick={()=>setZoom(undefined)}>{zoom===undefined?t('适应宽度','Fit width'):Math.round(zoom*100)+t('% · 还原','% · Reset')}</button>
        <button aria-label={t('放大公式','Zoom in')} disabled={zoom===2.4} onClick={()=>step(.15)}><Plus/></button>
      </div>
      <button className="icon" aria-label={t('关闭公式','Close formula')} onClick={close}><X/></button></div>
    <div className="pl-large-math">{html?<FittedHtml html={html} contentRef={contentRef} minimum={.70} fixed={zoom}/>:<code>{formula.source}</code>}</div>
    <div className="row pl-dialog-source"><strong>{t('LaTeX 原文','LaTeX source')}</strong><div className="flex"/><button className="blue" aria-live="polite" onClick={()=>void copy()}>{copyState==='copied'?<Check/>:<Copy/>}{copyState==='copied'?t('已复制','Copied'):copyState==='selected'?t('已选中，请按 Ctrl+C','Selected. Press Ctrl+C'):t('复制源码','Copy source')}</button></div>
    <textarea ref={raw} readOnly aria-label={t('公式源码','Formula source')} rows={3} value={formula.source} onFocus={e=>e.currentTarget.select()}/>
  </dialog>
}
export function MathProvider({files,entry,numbers,children}:{files:Files;entry:string;numbers?:Build['notation'];children:React.ReactNode}){
  const [sourceMode,setMode]=useState(false),[formula,inspect]=useState<Formula|null>(null)
  const lang=useSyncExternalStore(watchPreferences,language,language)
  const defs=useMacros(files,entry)
  const render=useMemo(createRenderer,[entry])
  const context=useMemo<View>(()=>({sourceMode,toggle:()=>setMode(s=>!s),defs,numbers,inspect,language:lang,render}),[sourceMode,defs,numbers,lang,render])
  return <Reading.Provider value={context}>{children}{formula&&<FormulaDialog formula={formula} close={()=>inspect(null)}/>}</Reading.Provider>
}
export function FormulaToggle(){
  const {sourceMode,toggle}=useContext(Reading)
  return <button className={'pl-mode'+(sourceMode?' raw':'')} onClick={toggle}
    title={sourceMode?t('恢复公式、符号和引用排版','Show formatted formulas, symbols and references'):t('查看原始 LaTeX 和模型原文','Show the original LaTeX and model output')}
    aria-label={t('查看原始 LaTeX','Show original LaTeX')} aria-pressed={sourceMode}>
    {sourceMode?<Sigma/>:<Braces/>}{sourceMode?t('看排版','Preview'):t('看源码','Source')}</button>
}
function ReferenceNote({part,compact}:{part:Part;compact:boolean}){
  const id=useId()
  const literal=!part.source.startsWith('\\')&&part.source.includes('??')
  const target=!literal&&/\{([^{}]+)\}\s*$/.exec(part.source)?.[1]
  const hint=literal?t('这段文字保留了未解析的占位符。','The text contains an unresolved placeholder.')
    :t('当前编译结果中没有与此引用唯一对应的编号。','The current build has no unique number for this reference.')
  if(compact)return <span className="pl-missing" title={hint+' '+part.source}>{part.text}</span>
  return <>
    <button type="button" className="pl-missing" popoverTarget={id} title={hint+t(' 点击了解原因。',' Click for details.')}>{part.text}</button>
    <span id={id} popover="auto" role="note" className="pl-ref-note">
      <span className="row"><strong>{t('为什么没有编号？','Why is the number missing?')}</strong><span className="flex"/><button type="button" className="icon" aria-label={t('关闭引用说明','Close reference details')} popoverTarget={id} popoverTargetAction="hide"><X/></button></span>
      <code>{part.source}</code>
      {literal?<span>{t('这段文字只包含问号，没有给出对应的编号。若它来自旧的审阅记录，重新编译不会改写这条记录。请以当前 PDF 和原文中的引用为准。','The text has question marks in place of a number. Recompiling leaves older review notes unchanged. Check the current PDF and source for the reference.')}</span>:
        <span>{hint}{t('请核对',' Check that ')}{target&&!target.includes(',')?<code>{'\\label{'+target+'}'}</code>:t('同名标签','the matching label')}{t('是否存在、名称是否完全一致、所在文件是否参与编译。修改源码后可按 Ctrl+B 重新编译。',' exists, matches the key exactly and is in a file included in the build. After editing, press Ctrl+B to recompile.')}</span>}
    </span>
  </>
}
function renderPieces(parts:Part[],compact:boolean,view:View):React.ReactNode{
  return parts.map((p,key)=>{
    if(p.kind==='plain')return p.text
    if(p.kind==='math')return <FormulaBox key={key} source={p.source} tex={p.tex} block={p.block&&!compact}
      language={view.language} render={view.render} inspect={compact?undefined:view.inspect}/>
    if(p.kind==='literal')return <code className="pl-literal" key={key}>{p.text}</code>
    if(p.kind==='missing')return <ReferenceNote key={key} part={p} compact={compact}/>
    if(p.kind==='identifier'||p.kind==='ref')return <span key={key} className={'pl-'+p.kind} title={p.source}>{p.text}</span>
    return <span className={'pl-'+p.kind} key={key}>{renderPieces(p.children||[],compact,view)}</span>
  })
}
export const MathText=memo(function MathText({text,compact=false,preview=false}:{text?:string;compact?:boolean;preview?:boolean}){
  const view=useContext(Reading)
  const raw=String(text??'')
  const useRaw=view.sourceMode&&!preview
  const parts=useMemo(()=>{
    if(!raw||useRaw)return []
    try{return readingParts(raw,view) as unknown as Part[]}catch{return []}
  },[raw,useRaw,view])
  if(!raw)return null
  if(!parts.length||useRaw)return <span className="pl-original">{raw}</span>
  return <span className={'pl-reading'+(compact?' pl-compact':'')}>{renderPieces(parts,compact,view)}</span>
})
export function LiveFormula({text,caption}:{text:string;caption?:string}){
  const lang=useSyncExternalStore(watchPreferences,language,language)
  const preview=useDeferredValue(text)
  if(!text||text.length>18000||!preview||preview.length>18000||!hasNotation(preview))return null
  return <div className="pl-preview" aria-busy={preview!==text}><small lang={lang}>{caption??t('排版预览','Typeset preview')}</small><div><MathText text={preview} preview/></div></div>
}
