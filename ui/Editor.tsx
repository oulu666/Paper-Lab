import {useLayoutEffect,useRef,useState} from 'react'
import {EditorView,highlightActiveLine,highlightActiveLineGutter,lineNumbers,keymap,drawSelection,highlightSpecialChars,Decoration,type ViewUpdate} from '@codemirror/view'
import {EditorState,StateField,StateEffect,Compartment,type Extension} from '@codemirror/state'
import {history,historyKeymap,defaultKeymap,indentWithTab} from '@codemirror/commands'
import {searchKeymap,openSearchPanel,search,highlightSelectionMatches,gotoLine,searchPanelOpen} from '@codemirror/search'
import {bracketMatching,StreamLanguage,HighlightStyle,syntaxHighlighting} from '@codemirror/language'
import {stex} from '@codemirror/legacy-modes/mode/stex'
import {tags} from '@lezer/highlight'
import {Languages,LocateFixed,Search,Save,MessageSquarePlus,WrapText,Check} from 'lucide-react'
import type {Focus,Selection} from './types'
import {label} from './types'
import {language,t,type Language} from './locale'
import {LiveFormula} from './MathText'
import './editor.css'

const mark=StateEffect.define<{from:number;to:number;red:boolean}|null>()
const focusField=StateField.define({
  create(){return Decoration.none},
  update(value,tr){
    if(tr.docChanged)value=Decoration.none
    for(const e of tr.effects)if(e.is(mark)){
      const x=e.value
      value=x&&x.from<x.to?Decoration.set([Decoration.mark({class:x.red?'cm-target-red':'cm-target-blue'}).range(x.from,x.to)]):Decoration.none
    }
    return value
  },
  provide:f=>EditorView.decorations.from(f)
})
const tex=StreamLanguage.define(stex)
const color=HighlightStyle.define([
  {tag:[tags.keyword,tags.special(tags.variableName),tags.tagName,tags.standard(tags.variableName)],color:'var(--syntax-keyword,#9b377c)'},
  {tag:[tags.atom,tags.string,tags.labelName,tags.link],color:'var(--syntax-string,#1c7494)'},
  {tag:[tags.number,tags.bool,tags.bracket,tags.punctuation],color:'var(--syntax-bracket,#996020)'},
  {tag:[tags.comment],color:'var(--syntax-comment,#8996a9)',fontStyle:'italic'},
  {tag:[tags.className,tags.typeName,tags.macroName,tags.heading],color:'var(--syntax-heading,#2553c4)',fontWeight:'550'},
  {tag:[tags.operator,tags.meta],color:'var(--syntax-meta,#654aad)'}
])
const zhPhrases=EditorState.phrases.of({
  'Find':'查找','Replace':'替换','next':'下一个','previous':'上一个','replace':'替换','replace all':'全部替换',
  'match case':'匹配大小写','regexp':'正则','by word':'整词','close':'关闭','all':'全部','Go to line':'跳转到行','go':'跳转',
  'current match':'当前匹配','on line':'所在行','replaced match on line $':'已替换第 $ 行的匹配项','replaced $ matches':'已替换 $ 处'
})
interface Props{
  file:string;text:string;dirty:boolean;focus:Focus|null;fontSize:number;wrap:boolean;visible:boolean;
  onChange:(file:string,text:string)=>void;onLine:(n:number,c:number)=>void;onSelect:(s:Selection)=>void;
  onTranslate?:(s:Selection)=>void;
  onLocate:(n:number)=>void;save:()=>void;toggleWrap:()=>void
}
type Info={lines:number;selected:number;preview:string}
type Place={line:number;column:number;length:number;scroll:StateEffect<unknown>}
type Draft={state:EditorState;text:string}
const wrapping=new Compartment()
const wrap=(enabled:boolean)=>enabled?EditorView.lineWrapping:[]
const numbers={zh:new Intl.NumberFormat('zh-CN'),en:new Intl.NumberFormat('en')}

//桌面端统一使用LF 只拼接本次改动
function changedText(previous:string,update:ViewUpdate){
  if(update.startState.doc.length!==previous.length)return update.state.doc.toString()
  let text='',cursor=0
  update.changes.iterChanges((from,to,_a,_b,insert)=>{
    text+=previous.slice(cursor,from)+insert.toString()
    cursor=to
  })
  return text+previous.slice(cursor)
}

//每次打开项目独立创建 不跨项目复用文稿
class SourceEditor{
  view:EditorView|null=null
  private props!:Props
  private file=''
  private text=''
  private lang:Language=language()
  private invalidated=false
  private focusId?:number
  private locating?:number
  private pendingScroll?:Place['scroll']
  private lastPosition={line:0,column:0}
  private places=new Map<string,Place>()
  private recent=new Map<string,Draft>()
  constructor(private host:HTMLDivElement,private report:(info:Info)=>void){}

  private extensions():Extension[]{
    return [
      lineNumbers(),history({minDepth:this.text.length>1000000?30:75}),drawSelection(),highlightActiveLine(),highlightActiveLineGutter(),highlightSpecialChars(),
      EditorView.contentAttributes.of({'aria-label':t('LaTeX 源码','LaTeX source'),spellcheck:'false'}),
      search({top:true}),highlightSelectionMatches(),bracketMatching(),focusField,wrapping.of(wrap(this.props.wrap)),
      /\.(tex|ltx|bib|sty|cls|tikz)$/i.test(this.file)?[tex,syntaxHighlighting(color)]:[],
      keymap.of([
        {key:'Mod-Enter',run:()=>this.locate()},
        {key:'Ctrl-Shift-t',run:()=>this.choose('translate')},
        {key:'Mod-g',run:v=>!searchPanelOpen(v.state)&&gotoLine(v)},
        ...defaultKeymap,...historyKeymap,...searchKeymap,indentWithTab
      ]),
      this.lang==='zh'?zhPhrases:[],
      EditorView.updateListener.of(update=>{
        if(update.view!==this.view)return
        if(!this.props.visible||this.props.file!==this.file){
          if(update.docChanged)this.invalidated=true
          return
        }
        if(update.docChanged){
          this.pendingScroll=this.pendingScroll?.map(update.changes)
          this.text=changedText(this.text,update)
          this.props.onChange(this.file,this.text)
        }
        if(update.selectionSet||update.docChanged)this.describe(update.state)
      }),
      EditorView.domEventHandlers({dblclick:(event,v)=>{
        if(!event.ctrlKey&&!event.altKey)return false
        const pos=v.posAtCoords({x:event.clientX,y:event.clientY})
        return pos!=null&&this.locate(pos)
      }})
    ]
  }
  private describe(state:EditorState){
    const r=state.selection.main,line=state.doc.lineAt(r.head),selected=r.to-r.from
    this.report({lines:state.doc.lines,selected,preview:selected&&selected<=8000?state.sliceDoc(r.from,r.to):''})
    const column=r.head-line.from+1
    if(this.lastPosition.line!==line.number||this.lastPosition.column!==column){
      this.lastPosition={line:line.number,column}
      this.props.onLine(line.number,column)
    }
  }
  private remember(view:EditorView){
    const {state}=view,head=state.selection.main.head,line=state.doc.lineAt(head)
    this.places.set(this.file,{line:line.number,column:head-line.from,length:state.doc.length,scroll:this.pendingScroll??view.scrollSnapshot()})
    if(this.invalidated)return
    this.recent.set(this.file,{state,text:this.text})
    //仅保留最近8份文稿的撤销栈 其余文件只记位置
    let size=0
    for(const draft of this.recent.values())size+=draft.text.length
    for(const [file,draft] of this.recent){
      if(this.recent.size<=8&&size<=6*1024*1024)break
      size-=draft.text.length
      this.recent.delete(file)
    }
  }
  private measure(){
    //首帧测量前快速切走时保留原滚动目标
    this.view?.requestMeasure({key:this,read:view=>{
      if(this.view===view&&this.props.visible)this.pendingScroll=undefined
    }})
  }
  private open(){
    const {file,text}=this.props
    const old=this.view,sameFile=this.file===file
    if(old){
      this.remember(old)
      this.view=null
      old.destroy()
    }
    const place=this.places.get(file),draft=this.recent.get(file)
    this.recent.delete(file)
    this.file=file
    this.text=text
    this.lang=language()
    this.invalidated=false
    this.locating=undefined
    const extensions=this.extensions()
    let state:EditorState,scrollTo:Place['scroll']|undefined
    if(draft?.text===text){
      const configure=StateEffect.reconfigure.of(extensions)
      state=draft.state.update({effects:sameFile?configure:[configure,mark.of(null)]}).state
      scrollTo=place?.scroll
    }else{
      //合入或重新载入后重建历史 避免撤销覆盖外部更改
      state=EditorState.create({doc:text,extensions})
      if(place){
        const line=state.doc.line(Math.min(place.line,state.doc.lines))
        const anchor=Math.min(line.from+place.column,line.to)
        state=state.update({selection:{anchor}}).state
        scrollTo=!draft&&state.doc.length===place.length?place.scroll:EditorView.scrollIntoView(anchor,{y:'center'})
      }
    }
    this.view=new EditorView({state,parent:this.host,scrollTo})
    this.pendingScroll=scrollTo
    if(scrollTo)this.measure()
    this.describe(state)
  }
  sync(props:Props,pane:HTMLElement){
    const previous=this.props
    this.props=props
    if(this.file===props.file&&this.text!==props.text)this.invalidated=true
    if(!props.visible){
      //隐藏前记录可见行 避免分栏宽度变化后按旧像素位置恢复
      if(previous?.visible&&this.view)this.pendingScroll??=this.view.scrollSnapshot()
      pane.hidden=true
      if(this.recent.get(props.file)?.text!==props.text)this.recent.delete(props.file)
      return
    }
    if(pane.hidden)pane.hidden=false
    if(!this.view||this.invalidated||this.file!==props.file||this.lang!==language())this.open()
    else{
      if(!previous.visible||previous.wrap!==props.wrap){
        const configure=wrapping.reconfigure(wrap(props.wrap))
        this.view.dispatch({effects:!previous.visible&&this.pendingScroll?[configure,this.pendingScroll]:configure})
      }
      if(!previous.visible||previous.fontSize!==props.fontSize)this.measure()
    }
    const view=this.view,f=props.focus
    if(!view||this.focusId===f?.id)return
    this.focusId=f?.id
    //由源码发起的PDF定位只移动预览 保留当前选区
    const echo=this.locating!==undefined&&f?.type==='sync'&&f.line===this.locating&&!f.needle
    this.locating=undefined
    if(!f||f.file!==this.file||echo){
      if(view.state.field(focusField).size)view.dispatch({effects:mark.of(null)})
      return
    }
    const line=view.state.doc.line(Math.max(1,Math.min(Math.trunc(f.line)||1,view.state.doc.lines)))
    const index=f.needle?line.text.indexOf(f.needle):-1
    const from=line.from+Math.max(0,index),to=index<0?line.to:from+(f.needle?.length||0)
    const effects:StateEffect<unknown>[]=[mark.of({from,to,red:f.type==='review'})]
    if(f.scroll!==false){
      this.pendingScroll=EditorView.scrollIntoView(from,{y:'center'})
      effects.push(this.pendingScroll)
      this.measure()
    }
    view.dispatch({selection:f.scroll===false?undefined:{anchor:from},effects})
  }
  locate(pos?:number){
    const state=this.view?.state
    if(!state)return false
    this.locating=state.doc.lineAt(pos??state.selection.main.head).number
    this.props.onLocate(this.locating)
    return true
  }
  choose(action:'revise'|'translate'){
    const state=this.view?.state
    const callback=action==='translate'?this.props.onTranslate:this.props.onSelect
    if(!state||!callback||!this.props.visible||this.invalidated||this.file!==this.props.file)return false
    const r=state.selection.main
    if(action==='translate'&&(r.empty||state.selection.ranges.length!==1))return false
    const start=state.doc.lineAt(r.from)
    const end=state.doc.lineAt(r.empty?r.to:r.to-1)
    callback({kind:'source',file:this.file,line:start.number,toLine:end.number,from:r.empty?start.from:r.from,text:r.empty?start.text:state.sliceDoc(r.from,r.to)})
    return true
  }
  destroy(){
    this.view?.destroy()
    this.view=null
    this.recent.clear()
    this.places.clear()
  }
}

export default function Editor(props:Props){
  const pane=useRef<HTMLElement>(null),host=useRef<HTMLDivElement>(null),editor=useRef<SourceEditor|null>(null)
  const [info,setInfo]=useState<Info>({lines:1,selected:0,preview:''})
  useLayoutEffect(()=>{
    const instance=new SourceEditor(host.current!,next=>setInfo(old=>
      old.lines===next.lines&&old.selected===next.selected&&old.preview===next.preview?old:next))
    editor.current=instance
    return ()=>{editor.current=null;instance.destroy()}
  },[])
  useLayoutEffect(()=>editor.current?.sync(props,pane.current!))
  const locate=t('定位到 PDF','Locate in PDF'),find=t('查找与替换','Find and replace'),save=t('保存源码','Save source')
  const go=t('跳转到行','Go to line'),toggle=t('自动换行','Wrap lines')
  const canTranslate=!!props.onTranslate&&info.selected>0
  const count=info.selected||props.text.length
  const number=numbers[language()].format
  const formatted=number(count)
  const chars=t((info.selected?'已选 ':'')+formatted+' 字符',formatted+(info.selected?' selected':count===1?' char':' chars'))
  return <section className="editor pane" ref={pane} aria-label={t('源码编辑器','Source editor')}>
    <div className="toolbar editorbar">
      <strong className="ellip" title={props.file}>{label(props.file)}{props.dirty&&<b className="dirtydot" aria-label={t('未保存','Unsaved')}>●</b>}</strong>
      <button className="source-locate" title={locate+' · Ctrl + Enter'} aria-label={locate} aria-keyshortcuts="Control+Enter" onClick={()=>editor.current?.locate()}><LocateFixed/><span>{t('定位','Locate')}</span></button>
      <div className="flex"/>
      <button className="icon" title={find+' · Ctrl + F'} aria-label={find} aria-keyshortcuts="Control+F" onClick={()=>{const v=editor.current?.view;if(v)openSearchPanel(v)}}><Search/></button>
      <button className={'icon '+(props.wrap?'on':'')} title={toggle} aria-label={toggle} aria-pressed={props.wrap} onClick={props.toggleWrap}><WrapText/></button>
      <button title={save+' · Ctrl + S'} aria-label={save} aria-keyshortcuts="Control+S" onClick={props.save} className="icon">{props.dirty?<Save/>:<Check/>}</button>
    </div>
    <div ref={host} className="cm-host" style={{fontSize:props.fontSize}}/>
    {props.visible&&<LiveFormula text={info.preview} caption={t('选区排版预览','Selection preview')}/>}
    <div className={'editor-foot'+(canTranslate?' has-translation':'')}>
      <button className="source-lines" title={go+' · Ctrl + G'} aria-label={go} aria-keyshortcuts="Control+G" onClick={()=>{const v=editor.current?.view;if(v)gotoLine(v)}}>
        {number(info.lines)}{t(' 行',info.lines===1?' line':' lines')}
      </button>
      <span className="source-count ellip" title={chars+' · '+t('源码按 UTF-16 计，含空格和换行','Source counted in UTF-16 units, including spaces and line breaks')}>{chars}</span>
      <span className="source-hint">Ctrl + Enter {t('定位至 PDF','to locate in PDF')}</span>
      {canTranslate&&<button type="button" className="source-translate" title={t('翻译选区','Translate selection')+' · Ctrl + Shift + T'}
        aria-keyshortcuts="Control+Shift+T" onMouseDown={e=>e.preventDefault()} onClick={()=>editor.current?.choose('translate')}>
        <Languages aria-hidden="true"/>{t('翻译','Translate')}
      </button>}
      <button className="blue" onClick={()=>editor.current?.choose('revise')}><MessageSquarePlus/>{info.selected?t('选区修订','Revise selection'):t('修订当前行','Revise line')}</button>
    </div>
  </section>
}
