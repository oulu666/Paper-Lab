import {useEffect,useId,useLayoutEffect,useMemo,useRef,useState} from 'react'
import {BookMarked,BookOpen,Check,CheckCheck,ChevronDown,ChevronRight,ClipboardCheck,CodeXml,Columns2,Command,Download,Ellipsis,FileCode2,FilePlus2,FileSpreadsheet,FileText,FileWarning,Files,Folder,FolderOpen,FolderPlus,GitBranch,HelpCircle,History,House,Image,List,ListChecks,LoaderCircle,NotebookPen,PanelLeftClose,PanelLeftOpen,RefreshCw,RotateCcw,Save,Search,SearchCheck,Settings2,ShieldCheck,Users,X} from 'lucide-react'
import {useStudio} from './shared'
import {Languages} from 'lucide-react'
import {t} from './locale'
import {MathText} from './MathText'
import {activeJob,label,type Mode,type Panel,type Focus,type Build} from './types'
import {outline} from '../core/inspection.mjs'
import {searchFiles} from '../core/search.mjs'
import Editor from './Editor'
import PdfReader from './PdfReader'
import {CompileLog,Health,Review} from './Review'
import {Revision,Proof} from './Tasks'
import './shell-extra.css'

const modes:[Mode,string,typeof X][]=[['pdf','PDF',FileText],['split','PDF + LaTeX',Columns2],['source','LaTeX',CodeXml]]
const clamp=(n:number,min:number,max:number)=>Math.max(min,Math.min(n,max))

function Dropdown({project=false,name,title,trigger,children}:{
 project?:boolean;name:string;title?:string;trigger:React.ReactNode;children:React.ReactNode
}){
 const id=useId(),host=useRef<HTMLDivElement>(null),button=useRef<HTMLButtonElement>(null)
 const [open,setOpen]=useState(false)
 const entries=()=>Array.from(host.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')??[])
 const last=useRef(false)
 function close(){
   setOpen(false)
   button.current?.focus({preventScroll:true})
 }
 useLayoutEffect(()=>{
   if(!open)return
   entries().at(last.current?-1:0)?.focus()
   const outside=(e:Event)=>{if(!host.current?.contains(e.target as Node))setOpen(false)}
   document.addEventListener('pointerdown',outside)
   document.addEventListener('focusin',outside)
   return ()=>{document.removeEventListener('pointerdown',outside);document.removeEventListener('focusin',outside)}
 },[open])
 function keyDown(e:React.KeyboardEvent){
   if(e.nativeEvent.isComposing||e.altKey)return
   if(e.metaKey||e.ctrlKey||e.key==='F1'){
     if(open&&(e.key==='F1'||e.key.length===1))close()
     return
   }
   if(open&&e.key==='Tab'){close();return}
   if(open&&e.key==='Escape'){e.preventDefault();e.stopPropagation();close();return}
   if(!['ArrowUp','ArrowDown'].includes(e.key)&&!(open&&['Home','End'].includes(e.key)))return
   e.preventDefault()
   if(!open){last.current=e.key==='ArrowUp';setOpen(true);return}
   const items=entries(),i=items.indexOf(e.target as HTMLButtonElement)
   const next=e.key==='Home'?0:e.key==='End'?items.length-1:i+(e.key==='ArrowUp'?-1:1)
   items[(next+items.length)%items.length]?.focus()
 }
 return <div className={'drop-host'+(project?' project-switch':'')} ref={host} onKeyDown={keyDown}>
   <button ref={button} type="button" className={(project?'project-button':'icon more')+(open?' on':'')}
     aria-label={name} title={title||name} aria-haspopup="menu" aria-expanded={open} aria-controls={open?id:undefined}
     onClick={()=>{last.current=false;setOpen(!open)}}>{trigger}</button>
   {open&&<div role="menu" id={id} aria-label={name} className={'drop '+(project?'project-menu':'more-menu')}
     onClick={e=>{if((e.target as Element).closest('[role="menuitem"]'))close()}}>{children}</div>}
 </div>
}

function item(Icon:typeof X,text:string,fn:()=>void,key=''){
 return <button type="button" role="menuitem" tabIndex={-1} onClick={fn}
   aria-keyshortcuts={key?key.replace('Ctrl','Control').replaceAll(' ',''):undefined}>
   <Icon aria-hidden="true"/>{text}{key&&<kbd>{key}</kbd>}
 </button>
}

function Topbar({mode,setMode,left,setLeft}:{mode:Mode;setMode:(m:Mode)=>void;left:boolean;setLeft:(b:boolean)=>void}){
 const {project,panel,setPanel,openModal,run,compile,save,exportPdf,dirty,setGuide,showHome,showCommands,showTranslation}=useStudio()
 const pending=useMemo(()=>project.items.filter(i=>i.status==='pending').length,[project.items])
 const tasks=useMemo(()=>project.jobs.filter(activeJob),[project.jobs])
 const tabs:[Panel,string,typeof X][]=[['revision',t('修订','Revise'),GitBranch],['proof',t('校对','Proofread'),SearchCheck],['review',t('审阅','Review'),ListChecks]]
 const recent=project.recent.filter(p=>p.id!==project.id)
 const home=t('开始页','Start page')
 const toggleLeft=left?t('收起侧栏','Hide sidebar'):t('展开侧栏','Show sidebar')
 const switcher=t('切换项目','Switch project')+' · '+project.name
 const editState=Object.keys(dirty).length?t(' · 未保存',' · Unsaved'):''
 const entry=(project.demo?t('示例项目 · ','Example · '):'')+project.entry+editState
 const projectActions=<>
   {item(House,home,showHome)}
   {item(FolderOpen,t('打开文件夹','Open folder'),()=>void run('open'),'Ctrl + O')}
   {item(FileCode2,t('打开主文件','Open main file'),()=>void run('openFile'))}
   {item(FolderPlus,t('新建项目','New project'),()=>openModal('project'),'Ctrl + N')}
 </>
 return <header className="topbar">
   <div className="project-group">
    <button className="brand" title={'Paper Lab · '+home} aria-label={'Paper Lab · '+home} onClick={showHome}>
      <img alt="" src="./mark.svg"/><strong><img className="wordmark" src="./wordmark.svg" alt="Paper Lab"/></strong>
    </button>
    <span className="divider"/>
    <button title={toggleLeft} aria-label={toggleLeft} aria-expanded={left} aria-controls={left?'studio-sidebar':undefined}
      className="icon left-toggle" onClick={()=>setLeft(!left)}>{left?<PanelLeftClose/>:<PanelLeftOpen/>}</button>
    <Dropdown project name={switcher+' · '+entry} title={switcher+'\n'+project.root+'\n'+entry} trigger={<>
      <span className="project-name"><strong className="ellip">{project.name}</strong><span className="ellip">{entry}</span></span><ChevronDown/>
    </>}>
      <small>{t('当前项目','Current project')}</small>
      <div className="project-entry current" title={project.root} aria-current="true">
        <FolderOpen/><span><strong className="ellip">{project.name}</strong><span className="ellip project-path-label" dir="rtl"><bdi dir="ltr">{project.root}</bdi></span></span><Check/>
      </div>
      {item(Settings2,t('更改主文件与项目设置','Main file and project settings'),()=>openModal('settings'),'Ctrl + ,')}
      {item(Files,t('在资源管理器中显示','Show in File Explorer'),()=>void run('reveal'))}
      <hr/>{projectActions}
      {item(BookOpen,t('打开新的示例副本','Open a new example copy'),()=>void run('demo'))}
      {recent.length>0&&<><hr/><small>{t('最近项目','Recent projects')}</small>
        {recent.map(r=><button role="menuitem" tabIndex={-1} className="project-entry" title={r.root} key={r.id}
          onClick={()=>void run('recent',{id:r.id})}><Folder/>
          <span><strong className="ellip">{r.name}</strong><span className="ellip project-path-label" dir="rtl"><bdi dir="ltr">{r.root}</bdi></span></span>
          <ChevronRight/>
        </button>)}
      </>}
    </Dropdown>
   </div>
   <div className="modes segments" role="group" aria-label={t('视图','View')}>
    {modes.map(([key,title,Icon],i)=><button key={key} aria-pressed={mode===key} aria-label={title}
      className={key===mode?'active':''} title={title+' · Ctrl + '+(i+1)} aria-keyshortcuts={'Control+'+(i+1)}
      onClick={()=>setMode(key)}><Icon/><span>{title}</span></button>)}
   </div>
   <div className="right-tabs">
    {tabs.map(([key,text,Icon])=>{
      const count=key==='review'?pending:tasks.filter(task=>task.type===key).length
      const detail=!count?'':key==='review'?t(' · '+count+' 条待审',' · '+count+' pending'):t(' · '+count+' 项任务进行中',' · '+count+' active')
      return <button key={key} className={panel===key?'on':''} aria-expanded={panel===key}
        aria-controls={panel===key?'studio-inspector':undefined} aria-label={text+detail} title={text+detail}
        onClick={()=>setPanel(panel===key?null:key)}>
        <Icon/><span>{text}</span>{count>0&&(key==='review'?<b>{count>99?'99+':count}</b>:<i/>)}
      </button>
    })}
    <span className="divider"/>
    <Dropdown name={t('更多操作','More actions')} trigger={<Ellipsis/>}>
      {item(Command,t('命令菜单','Command palette'),showCommands,'Ctrl + K')}
      {item(Languages,t('翻译记录','Translation history'),()=>showTranslation())}
      {projectActions}<hr/>
      {item(Save,t('保存全部源码','Save all source files'),()=>void save(),'Ctrl + S')}
      {item(RefreshCw,t('重新编译','Recompile'),compile,'Ctrl + B')}
      {item(RotateCcw,t('从磁盘重新载入','Reload from disk'),()=>void run('reload'))}
      <hr/>
      {item(ClipboardCheck,t('文稿体检与导出','Checks and export'),()=>setPanel('health'))}
      {item(Download,t('导出 PDF','Export PDF'),exportPdf,'Ctrl + Shift + E')}
      {item(Users,t('顶会专家库','Review perspectives'),()=>openModal('experts'))}
      {item(NotebookPen,t('项目术语表','Project glossary'),()=>{setGuide('glossary');openModal('guide')})}
      {item(History,t('查看源文件备份','Show source backups'),()=>void run('reveal',{backups:true}))}
      <hr/>
      {item(Settings2,t('项目设置','Project settings'),()=>openModal('settings'),'Ctrl + ,')}
      {item(HelpCircle,t('使用帮助与快捷键','Help & shortcuts'),()=>openModal('help'),'F1')}
    </Dropdown>
   </div>
 </header>
}

type SidebarTab='outline'|'files'
const hitLimit=120
function Sidebar({mode,focus}:{mode:Mode;focus:Focus|null}){
 const {project,files,dirty,editFile,currentFile,openModal,jump,run}=useStudio()
 const [tab,setTab]=useState<SidebarTab>(mode==='source'?'files':'outline')
 const [searching,setSearching]=useState(false),[q,setQ]=useState(''),[cursor,setCursor]=useState(0)
 const searchButton=useRef<HTMLButtonElement>(null)
 const nodes=useMemo(()=>tab==='outline'&&!searching?outline(files,project.entry):[],[files,project.entry,tab,searching])
 const all=useMemo(()=>Object.keys(files).sort((a,b)=>a===project.entry?-1:b===project.entry?1:a.localeCompare(b)),[files,project.entry])
 const assets=useMemo(()=>project.assets.map(a=>a.name),[project.assets])
 const [collapsed,toggle]=useState<string[]>([])
 const groups=useMemo(()=>{
   const map=new Map<string,string[]>()
   for(const name of [...all,...assets]){
     const folder=name.slice(0,Math.max(0,name.lastIndexOf('/')))
     if(!map.has(folder))map.set(folder,[])
     map.get(folder)!.push(name)
   }
   return Array.from(map).sort(([a],[b])=>a.localeCompare(b))
 },[all,assets])
 useEffect(()=>{if(mode==='source')setTab('files')},[mode])
 useEffect(()=>{
   if(!focus)return
   const i=nodes.findLastIndex(x=>x.file===focus.file&&x.line<=focus.line)
   if(i>=0)setCursor(i)
 },[focus,nodes])
 const matches=useMemo(()=>searchFiles(files,all,q,hitLimit+1) as {file:string;line:number;text:string}[],[q,files,all])
 const resultCount=matches.length>hitLimit?t('显示前 '+hitLimit+' 行','Showing the first '+hitLimit+' lines'):
   t('找到 '+matches.length+' 行',matches.length+(matches.length===1?' matching line':' matching lines'))
 function selectTab(value:SidebarTab){
   setTab(value);setQ('');setSearching(false)
 }
 function endSearch(){
   selectTab(tab)
   searchButton.current?.focus()
 }
 const search=t('搜索项目','Search project'),closeSearch=t('关闭搜索','Close search')
 const newFile=t('新建文件','New file'),settings=t('项目设置','Project settings')
 let sec=0,sub=0
 return <aside className="sidebar" id="studio-sidebar" aria-label={t('项目导航','Project navigation')}>
   <div className="side-head">
    <button className={!searching&&tab==='outline'?'active':''} aria-pressed={!searching&&tab==='outline'} onClick={()=>selectTab('outline')}><List/>{t('大纲','Outline')}</button>
    <button className={!searching&&tab==='files'?'active':''} aria-pressed={!searching&&tab==='files'} onClick={()=>selectTab('files')}><Files/>{t('文件','Files')}</button>
    <span className="flex"/><button ref={searchButton} className={'icon'+(searching?' active':'')} title={search} aria-label={search} aria-pressed={searching}
      onClick={()=>searching?endSearch():setSearching(true)}><Search/></button>
   </div>
   <div className="side-scroll" key={searching?'search':tab}>
   {searching?<div role="search" aria-label={search} onKeyDown={e=>{
     if(e.key==='Escape'&&!e.nativeEvent.isComposing){e.preventDefault();e.stopPropagation();endSearch()}
   }}>
     <div className="side-search"><Search/><input aria-label={t('搜索所有源码','Search all source files')} placeholder={search}
       autoComplete="off" spellCheck={false} autoFocus value={q} onChange={e=>setQ(e.target.value)} onKeyDown={e=>{
         if(e.key==='Enter'&&!e.nativeEvent.isComposing&&matches.length){
           e.preventDefault();jump({file:matches[0].file,line:matches[0].line,needle:q})
         }
       }}/><button title={closeSearch} aria-label={closeSearch} onClick={endSearch}><X/></button>
     </div>
     <small role="status">{q.trim()?resultCount:t('输入关键词搜索项目中的所有源码。','Type to search all source files.')}</small>
     {matches.slice(0,hitLimit).map(m=><button className="hit" key={m.file+':'+m.line} title={m.file+' · '+m.line}
       onClick={()=>jump({file:m.file,line:m.line,needle:q})}>
       <strong><bdi className="ellip" dir="rtl"><bdi dir="ltr">{m.file}</bdi></bdi> · {m.line}</strong>
       <span className="ellip"><MathText text={m.text} compact/></span>
     </button>)}
   </div>:tab==='outline'?<>
     <div className="side-label">{t('文稿章节','Sections')}</div>
     {nodes.map((n,i)=>{
       const unnumbered=['Abstract','References','摘要','参考文献'].includes(n.title)||/^A[.\s]/.test(n.title)
       const num=unnumbered?'':n.level===0?(sub=0,String(++sec)):sec+'.'+(++sub)
       return <button key={n.file+i} title={n.title} aria-current={cursor===i?'location':undefined}
         onClick={()=>{setCursor(i);jump({...n,needle:n.title},mode==='source'?'source':'pdf')}}
         className={'outline-node '+(cursor===i?'chosen ':'')+'depth'+n.level}>
         {num?<span className="secnum">{num}</span>:<BookMarked/>}<span className="ellip"><MathText text={n.displayTitle||n.title} compact/></span>
       </button>
     })}
     {!nodes.length&&<p className="tip">{t('在源码中加入 \\section{章节标题} 或 \\chapter{章节标题} 即可生成大纲。','Add \\section{Title} or \\chapter{Title} in your source to build an outline.')}</p>}
   </>:<>
     <div className="side-label files-label">{t('项目文件','Project files')}
       <button title={newFile} aria-label={newFile} className="icon" onClick={()=>openModal('file')}><FilePlus2/></button>
     </div>
     {groups.map(([f,names])=><div key={f}>
       {f&&<button className="folder-row" title={f} aria-expanded={!collapsed.includes(f)}
         onClick={()=>toggle(collapsed.includes(f)?collapsed.filter(v=>v!==f):[...collapsed,f])}>
         {collapsed.includes(f)?<ChevronRight/>:<ChevronDown/>}<Folder/><span className="ellip">{f}</span>
       </button>}
       {!collapsed.includes(f)&&names.map(a=>{
         const source=Object.hasOwn(files,a)
         const Icon=/\.bib$/i.test(a)?BookOpen:/\.(csv|tsv)$/i.test(a)?FileSpreadsheet:/\.(tex|sty|cls)$/i.test(a)?FileCode2:source?FileText:Image
         const title=source?a:a+' · '+t('打开项目文件夹查看附件','Open project folder to view attachment')
         return <button key={a} className={'file-row '+(a===currentFile?'chosen ':'')+(f?'nested':'')}
           aria-current={a===currentFile||undefined} onClick={()=>source?editFile(a):void run('reveal')} title={title}>
           <Icon/><span className="ellip">{label(a)}</span>
           {a===project.entry&&<small>{t('主','Main')}</small>}
           {Object.hasOwn(dirty,a)&&<i className="dirtydot" role="img" aria-label={t('未保存','Unsaved')}>●</i>}
         </button>
       })}
     </div>)}
   </>}
   </div>
   <div className="side-foot">
    <button onClick={()=>void run('open')} title={t('打开项目文件夹','Open project folder')+' · Ctrl + O'}><FolderOpen/>{t('打开项目','Open project')}</button>
    <button title={settings} aria-label={settings} className="icon" onClick={()=>openModal('settings')}><Settings2/></button>
   </div>
 </aside>
}

interface SplitterProps{
 right?:boolean;stacked?:boolean;value:number;min:number;max:number;reset:number;change:(value:number)=>void
}
function Splitter({right=false,stacked=false,value,min,max,reset,change}:SplitterProps){
 const drag=useRef<{id:number;start:number;initial:number;scale:number}|null>(null)
 const label=right?t('右侧面板宽度','Side panel width'):stacked?t('PDF 高度','PDF height'):t('PDF 宽度','PDF width')
 const help=t('方向键调整，按 Enter 或双击恢复默认大小。','Use the arrow keys to resize. Press Enter or double-click to reset.')
 const update=(n:number)=>change(clamp(Math.round(n),min,max))
 function keyDown(e:React.KeyboardEvent){
   if(e.altKey||e.ctrlKey||e.metaKey)return
   const delta=(right?-10:1)*(e.shiftKey?5:1)
   if(e.key===(stacked?'ArrowDown':'ArrowRight'))update(value+delta)
   else if(e.key===(stacked?'ArrowUp':'ArrowLeft'))update(value-delta)
   else if(e.key==='Home')update(min)
   else if(e.key==='End')update(max)
   else if(e.key==='Enter')update(reset)
   else return
   e.preventDefault()
 }
 return <div className={'resize '+(right?'right':'middle')} tabIndex={0} role="separator"
   aria-label={label} aria-description={help} title={label+' · '+help}
   aria-orientation={stacked?'horizontal':'vertical'} aria-controls={right?'studio-inspector':'studio-reading'}
   aria-valuemin={min} aria-valuemax={max} aria-valuenow={value} aria-valuetext={value+(right?t(' 像素',' pixels'):'%')}
   onDoubleClick={()=>update(reset)} onKeyDown={keyDown}
   onPointerDown={e=>{
     const box=e.currentTarget.parentElement?.getBoundingClientRect()
     if(!box||e.button!==0||!e.isPrimary)return
     e.currentTarget.setPointerCapture(e.pointerId)
     drag.current={id:e.pointerId,start:stacked?e.clientY:e.clientX,initial:value,scale:right?-1:100/(stacked?box.height:box.width)}
   }}
   onPointerMove={e=>{
     const d=drag.current
     if(d&&d.id===e.pointerId)update(d.initial+((stacked?e.clientY:e.clientX)-d.start)*d.scale)
   }}
   onLostPointerCapture={()=>{drag.current=null}}/>
}

interface ShellProps{
 mode:Mode;setMode:(m:Mode)=>void;focus:Focus|null;clearFocus:()=>void;goodBuild:Build|null
 changeSource:(f:string,v:string)=>void;onText:(pages:string[])=>void;draftStatus?:'pending'|'saved'|'failed'
}
function StatusBar({mode,draftStatus,line,col}:{mode:Mode;draftStatus:ShellProps['draftStatus'];line:number;col:number}){
 const {project,compiling,build,settings,setPanel,dirty,save,openModal,showCommands}=useStudio()
 const changed=Object.keys(dirty).length>0
 const status=!changed?t('源码已保存','Source saved'):
   draftStatus==='saved'?t('草稿已备份','Draft backed up'):
   draftStatus==='failed'?t('草稿备份失败','Draft backup failed'):
   draftStatus==='pending'?t('正在备份草稿','Backing up draft'):t('源码未保存','Unsaved source')
 const saveTitle=changed?t('源文件尚未更新。按 Ctrl + S 保存全部源码。','Source files have unsaved changes. Press Ctrl + S to save them.'):
   t('保存全部源码 · Ctrl + S','Save all source files · Ctrl + S')
 const buildStatus=compiling?t('本地编译中','Compiling locally'):!build?t('尚未编译','No build yet'):
   build.stale?t('等待编译','Build out of date'):build.ok?t('编译成功','Build succeeded'):t('编译失败','Build failed')
 const log=t('打开编译日志','Open build log')
 const commands=t('命令菜单','Command palette'),help=project.demo?t('快速上手','Get started'):t('使用帮助','Help'),health=t('文稿体检','Preflight checks')
 return <footer className="statusbar">
   <button onClick={()=>setPanel('log')} className={'build-status '+(compiling?'blue':build?.ok&&!build.stale?'good':'warning')}
     title={log} aria-label={buildStatus+' · '+log}>
     {compiling?<LoaderCircle className="spin"/>:build?.ok&&!build.stale?<CheckCheck/>:<FileWarning/>}<span>{buildStatus}</span>
   </button>
   <span className="stat-engine">{settings.engine==='tectonic'?'Tectonic':settings.engine}{!!build?.duration&&!compiling?' · '+(build.cached?t('缓存','Cached'):(build.duration/1000).toFixed(2)+' s'):''}</span>
   <span className="divider"/>
   <button className="source-save" data-draft={changed?draftStatus:undefined} title={saveTitle} aria-label={status+' · '+saveTitle}
     aria-keyshortcuts="Control+s" onClick={()=>void save()}>
     <Save/><span role="status" aria-atomic="true">{status}</span>
     {changed&&<span className="source-save-cue">{t('保存源码','Save source')} <kbd>Ctrl + S</kbd></span>}
   </button>
   <span className="flex"/>
   <span className="foot-help">{mode==='pdf'?t('双击定位源码 · Shift + 拖动框选','Double-click for source · Shift-drag to select'):
     t('行 '+line+'，列 '+col,'Ln '+line+', Col '+col)+' · UTF-8'}</span>
   <span className="divider"/>
   <button className="preflight" title={health} aria-label={health} onClick={()=>setPanel('health')}><ShieldCheck/><span>{health}</span></button>
   <button className="shell-commands" title={commands+' · Ctrl + K'} aria-label={commands} aria-keyshortcuts="Control+k" onClick={showCommands}>
     <Search/><span>{commands}</span><kbd>Ctrl + K</kbd>
   </button>
   <button title={help+' · F1'} aria-label={help} aria-keyshortcuts="F1" className={project.demo?'shell-guide':'icon'} onClick={()=>openModal('help')}>
     <HelpCircle/>{project.demo&&<><span>{help}</span><kbd>F1</kbd></>}
   </button>
 </footer>
}

export function Shell({mode,setMode,focus,clearFocus,goodBuild,changeSource,onText,draftStatus}:ShellProps){
 const {files,project,currentFile,dirty,panel,setPanel,build,compiling,settings,jump,report,compile,save,startRevision,showTranslation,configure}=useStudio()
 const [left,setLeft]=useState(window.innerWidth>=1370)
 const [{width,height},setSize]=useState({width:window.innerWidth,height:window.innerHeight})
 const defaultAside=width>=1500?410:378
 const [aside,setAside]=useState(defaultAside)
 const [pos,setPos]=useState({line:1,col:1})
 const [percent,setPercent]=useState(50)
 const exclusive=width<=900||mode==='split'&&width<1500
 const visibleLeft=left&&!(panel&&exclusive)
 const room=width-(visibleLeft?214:0)
 const maxSide=Math.min(620,Math.floor(width*.46),Math.max(300,room-336))
 const minSide=Math.min(345,maxSide)
 const side=panel?clamp(aside,minSide,maxSide):0
 const available=room-side-(panel?1:0)
 const stacked=mode==='split'&&available<770
 //上下分栏至少留154px 左右分栏至少留322px
 const minPercent=clamp(Math.ceil(100*(stacked?154:322)/Math.max(1,stacked?height-96:available)),26,45)
 const split=clamp(percent,minPercent,100-minPercent)
 useEffect(()=>{
   const resize=()=>setSize({width:window.innerWidth,height:window.innerHeight})
   window.addEventListener('resize',resize)
   return ()=>window.removeEventListener('resize',resize)
 },[])
 const showLeft=(v:boolean)=>{if(v&&panel&&exclusive)setPanel(null);setLeft(v)}
 const panelTitle=panel==='revision'?t('修订','Revise'):panel==='proof'?t('校对','Proofread'):
   panel==='review'?t('审阅','Review'):panel==='health'?t('文稿体检与导出','Checks and export'):t('编译日志','Build log')
 return <div className="app">
   <Topbar mode={mode} setMode={setMode} left={visibleLeft} setLeft={showLeft}/>
   <main className="workspace">
     {visibleLeft&&<Sidebar mode={mode} focus={focus}/>}
     <div className={'reading-area '+(stacked?'stacked ':'')+mode} id="studio-reading" style={{'--split':split+'%'} as React.CSSProperties}>
       <PdfReader build={goodBuild} project={project} files={files} focus={focus} compiling={compiling} stale={!!build?.stale||build?.ok===false}
         onCompile={compile} onLog={()=>setPanel('log')} onText={onText} closeMark={clearFocus} error={report}
         onJump={s=>jump(s,'both')} onSelect={s=>startRevision(s)} onTranslate={showTranslation}/>
       {mode==='split'&&<Splitter stacked={stacked} value={split} min={minPercent} max={100-minPercent} reset={50} change={setPercent}/>}
       {Object.hasOwn(files,currentFile)&&<Editor visible={mode!=='pdf'} file={currentFile} text={files[currentFile]} focus={focus} dirty={Object.hasOwn(dirty,currentFile)}
         wrap={settings.wrap} fontSize={settings.fontSize} onChange={changeSource} onLine={(line,col)=>setPos({line,col})}
         onSelect={s=>startRevision(s)} onTranslate={showTranslation} save={()=>void save()} onLocate={line=>jump({file:currentFile,line},'pdf')}
         toggleWrap={()=>void configure({...settings,wrap:!settings.wrap}).catch(report)}/>}
     </div>
     {panel&&<><Splitter right value={side} min={minSide} max={maxSide} reset={defaultAside} change={setAside}/>
       <aside className="inspector" id="studio-inspector" aria-label={panelTitle} style={{width:side}}>
        {panel==='revision'?<Revision/>:panel==='proof'?<Proof/>:panel==='review'?<Review/>:panel==='health'?<Health/>:<CompileLog/>}
       </aside></>}
   </main>
   <StatusBar mode={mode} draftStatus={draftStatus} line={pos.line} col={pos.col}/>
 </div>
}
