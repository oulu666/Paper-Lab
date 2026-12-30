import {useEffect,useMemo,useRef,useState} from 'react'
import {ArrowDown,ArrowUp,BookOpen,Check,ChevronRight,Command,CornerDownLeft,Download,FileCode,FilePlus2,FolderOpen,History,Home,Languages,Monitor,Moon,RefreshCw,Save,Search,Settings2,ShieldCheck,Sun,X} from 'lucide-react'
import {useStudio} from './shared'
import {language,setLanguage,setTheme,t,theme} from './locale'
import type {Mode,Recovery} from './types'
import './overlays.css'

type CommandItem={icon:typeof X;label:string;act:()=>void;key?:string;terms?:string}
export function Commands({close,setMode}:{close:()=>void;setMode:(m:Mode)=>void}){
 const ctx=useStudio(),dlg=useRef<HTMLDialogElement>(null),input=useRef<HTMLInputElement>(null)
 const [q,setQ]=useState(''),[index,setIndex]=useState(0)
 useEffect(()=>{const d=dlg.current;d?.showModal();input.current?.focus();return ()=>d?.close()},[])
 useEffect(()=>{dlg.current?.querySelector('[aria-selected=true]')?.scrollIntoView({block:'nearest'})},[index,q])
 const actions:CommandItem[]=[
  {icon:Home,label:t('返回开始页','Start page'),act:ctx.showHome},
  {icon:FolderOpen,label:t('打开项目文件夹','Open project folder'),key:'Ctrl O',act:()=>ctx.run('open')},
  {icon:FileCode,label:t('打开 LaTeX 主文档','Open a .tex file'),act:()=>ctx.run('openFile')},
  {icon:FilePlus2,label:t('新建论文项目','New manuscript'),key:'Ctrl N',act:()=>ctx.openModal('project')},
  {icon:Languages,label:t('翻译记录','Translation history'),act:()=>ctx.showTranslation(),terms:'translation 选区翻译 段落翻译'},
  {icon:Save,label:t('保存全部修改','Save all changes'),key:'Ctrl S',act:()=>void ctx.save()},
  {icon:RefreshCw,label:t('重新编译 PDF','Recompile PDF'),key:'Ctrl B',act:ctx.compile},
  {icon:Download,label:t('导出 PDF','Export PDF'),key:'Ctrl Shift E',act:ctx.exportPdf},
  {icon:FileCode,label:t('显示 PDF 和源码','Show PDF and source'),key:'Ctrl 2',act:()=>setMode('split')},
  {icon:ShieldCheck,label:t('文稿体检与导出','Check before export'),act:()=>ctx.setPanel('health')},
  {icon:History,label:t('查看源文件备份','Show source backups'),act:()=>ctx.run('reveal',{backups:true})},
  {icon:Settings2,label:t('项目设置','Project settings'),key:'Ctrl ,',act:()=>ctx.openModal('settings')},
  {icon:Command,label:t('模型与隐私设置','Model and privacy settings'),act:()=>ctx.openModal('models')},
  {icon:Languages,label:t('切换到 English','切换到简体中文'),terms:'中文 English language 语言',act:()=>setLanguage(language()==='zh'?'en':'zh')},
  ...(['light','dark','system'] as const).map((key,i)=>({icon:[Sun,Moon,Monitor][i],label:t(['浅色主题','深色主题','跟随系统主题'][i],['Light theme','Dark theme','System theme'][i])+(theme()===key?'  ✓':''),act:()=>setTheme(key)})),
  {icon:BookOpen,label:t('使用帮助','Help & shortcuts'),key:'F1',act:()=>ctx.openModal('help')}
 ]
 const names=useMemo(()=>Object.keys(ctx.files),[ctx.files])
 const wanted=q.trim().toLocaleLowerCase()
 const list=[...actions.filter(x=>[x.label,x.terms,x.key].join(' ').toLocaleLowerCase().includes(wanted)),
    ...names.filter(f=>f.toLocaleLowerCase().includes(wanted)).slice(0,65).map(f=>({icon:FileCode,label:f,act:()=>ctx.editFile(f),key:t('文件','File')}))]
 const execute=(i:number)=>{const selected=list[i];if(selected){close();selected.act()}}
 return <dialog className="pl-overlay command-menu" ref={dlg} onCancel={close} onClick={e=>{if(e.target===e.currentTarget)close()}} aria-label={t('命令菜单','Command menu')}>
  <div className="command-input row"><Search/><input ref={input} role="combobox" aria-autocomplete="list" aria-controls="actions" aria-expanded="true" aria-activedescendant={list.length?'action-'+index:undefined} placeholder={t('查找命令或项目文件','Find a command or file')} aria-label={t('命令或文件名','Command or file name')} value={q}
   onChange={e=>{setQ(e.target.value);setIndex(0)}} onKeyDown={e=>{
    if(e.nativeEvent.isComposing||!list.length)return
    if(e.key==='Enter'){e.preventDefault();execute(index)}
    if(e.key==='ArrowUp'||e.key==='ArrowDown'){e.preventDefault();setIndex(i=>(i+(e.key==='ArrowUp'?-1:1)+list.length)%list.length)}
   }}/><button aria-label={t('关闭','Close')} className="icon" onClick={close}><X/></button></div>
  <div className="command-list" id="actions" role="listbox">
    {list.map(({icon:Icon,label,key},i)=><button id={'action-'+i} role="option" aria-selected={i===index} key={i} tabIndex={-1} onClick={()=>execute(i)}><Icon/><span className="ellip">{label}</span><div className="flex"/>{key&&<kbd>{key}</kbd>}</button>)}
    {!list.length&&<p>{t('没有找到匹配的命令或文件。','No matching commands or files.')}</p>}
  </div>
  <div className="command-footer row"><ArrowUp/><ArrowDown/>{t('选择','Select')} <CornerDownLeft/>{t('执行','Run')}<div className="flex"/>Esc {t('关闭','Close')}</div>
 </dialog>
}

export function DraftRecovery({value,resolve}:{value:Recovery;resolve:(restore:boolean)=>Promise<void>}){
 const ref=useRef<HTMLDialogElement>(null),[busy,setBusy]=useState(false),[message,setMessage]=useState('')
 useEffect(()=>{const d=ref.current;d?.showModal();return ()=>d?.close()},[])
 const normal=Object.keys(value.drafts),changed=Object.keys(value.conflicts)
 async function finish(restore:boolean){
  if(busy)return
  setBusy(true)
  try{await resolve(restore)}catch(e){setMessage(String(e instanceof Error?e.message:e));setBusy(false)}
 }
 const time=new Date(value.savedAt).toLocaleString(language()==='en'?'en':'zh-CN')
 return <dialog ref={ref} className="pl-overlay restore-draft" aria-labelledby="rest-title" onCancel={e=>e.preventDefault()}>
   <div className="row"><History/><h2 id="rest-title">{t('发现未保存的草稿','Unsaved drafts found')}</h2></div>
   <p>{t('本机上次备份于 ','Last backup on this computer: ')}{time}</p>
   <div className="draft-items">
    {normal.map(f=><div key={f} className="row"><Check/><span className="ellip" title={f}>{f}</span><div className="flex"/>{t('可恢复','Ready')}</div>)}
    {changed.map(f=><div key={f} className="row warning"><FileCode/><span className="ellip" title={f}>{f}</span><div className="flex"/>{t('单独备份','Separate copy')}</div>)}
   </div>
   {normal.length>0&&<p>{t('恢复后先在编辑器中查看，按 Ctrl+S 才会写入原文件。','Restored edits open in the editor. Only Ctrl+S writes them to the original files.')}</p>}
   {changed.length>0&&<p>{t('部分原文件已更改或移动。对应草稿会单独存到本机备份文件夹，避免覆盖新内容。','Some files have changed or moved. Their drafts will be saved separately in the backups folder.')}</p>}
   <p>{t('选择“只留备份”会保留所有草稿副本，继续使用磁盘上的原文。','Keep backups only saves a separate copy of every draft and opens the files from disk.')}</p>
   {message&&<p role="alert" className="warning">{message}</p>}
   <div className="actions"><button className="outline-btn" disabled={busy} onClick={()=>void finish(false)}>{t('只留备份','Keep backups only')}</button>
   {!!normal.length&&<button className="primary" disabled={busy} onClick={()=>void finish(true)}>{t('恢复到编辑器','Restore to editor')}<ChevronRight/></button>}</div>
 </dialog>
}
