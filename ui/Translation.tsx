import {useEffect,useMemo,useRef,useState} from 'react'
import {ArrowLeft,ArrowRight,BookOpen,Check,ChevronRight,Clipboard,FileCode2,History,Languages,LoaderCircle,LockKeyhole,RefreshCw,Replace,RotateCcw,Settings2,Square,X} from 'lucide-react'
import {activeJob,label,shortText,type Job,type Selection} from './types'
import {jobSource,useStudio} from './shared'
import {useModelIssue} from './Tasks'
import {language,stageText,t} from './locale'
import {MathText} from './MathText'
import {suggestedLanguage,translationLanguages,translationLimit} from '../core/translation.mjs'
import {canReplaceTex} from '../core/translationTex.mjs'
import {providers,defaultGPT} from '../core/guides.mjs'
import './translation.css'

type Launch={selection?:Selection;id?:string}
const languageName=(code?:string)=>{
 const pair=code&&Object.hasOwn(translationLanguages,code)?translationLanguages[code as keyof typeof translationLanguages]:undefined
 return pair?t(pair[0],pair[1]):'—'
}
const shortDate=(ms:number)=>new Date(ms).toLocaleString(language()==='en'?'en-GB':'zh-CN',{month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'})
const status=(j:Job)=>j.status==='done'?t('已完成','Done'):j.status==='failed'?t('未完成','Failed'):
  j.status==='cancelled'?t('已取消','Cancelled'):j.status==='queued'?t('排队中','Queued'):t('翻译中','Translating')
const locationOf=(s?:Selection)=>!s?'':s.kind==='source'?label(s.file)+' · L'+s.line+(s.toLine&&s.toLine!==s.line?'–'+s.toLine:''):
 t('PDF 第 '+s.box?.page+' 页','PDF page '+s.box?.page)

export function Translation({initial,close,errorMessage}:{initial:Launch;close:()=>void;errorMessage:string}){
 const {project,files,dirty,provider,model,effort,models,build,compiling,run,probe,openModal,applyTranslation,revise}=useStudio()
 const records=useMemo(()=>project.jobs.filter(j=>j.type==='translation').reverse(),[project.jobs])
 const [id,setId]=useState(initial.id||'')
 const job=records.find(j=>j.id===id),selection=job?.selection||initial.selection
 const [target,setTarget]=useState(job?.targetLanguage||suggestedLanguage(initial.selection?.text||''))
 const [history,setHistory]=useState(!selection),[raw,setRaw]=useState(false)
 const [sending,setSending]=useState(false),[writing,setWriting]=useState(false),[confirm,setConfirm]=useState(false)
 const [copied,setCopied]=useState(''),[copyError,setCopyError]=useState('')
 const dialog=useRef<HTMLDialogElement>(null),copyTimer=useRef<number>(0),submitLock=useRef(false)
 const issue=useModelIssue()
 const source=selection?.kind==='source',original=selection?.text||'',value=job?.translation
 const running=!!job&&activeJob(job),waiting=sending||running
 const tex=!!selection&&source&&/\.(tex|ltx)$/i.test(selection.file)
 const content=selection&&source?files[selection.file]:undefined
 const start=selection?.from
 const stale=selection&&(source?
    start==null||content==null||content.slice(start,start+original.length)!==original||!!job?.entry&&job.entry!==project.entry:
    !selection.fingerprint||compiling||!build?.ok||build.stale||build.fingerprint!==selection.fingerprint)
 const protectedText=useMemo(()=>tex&&content!=null&&start!=null&&!canReplaceTex(content,start,start+original.length),[tex,content,start,original])
 const merged=job?.ids?.length?project.items.find(i=>i.jobId===id):undefined
 const extent=Math.max(original.length,value?.length||0,original.split('\n').length*40,(value?.split('\n').length||0)*40)
 const isDirty=!!selection&&source&&Object.hasOwn(dirty,selection.file)
 const identical=!!value&&original.trim()===value.trim()
 const selectedName=languageName(target)
 const modelText=providers[provider]+' · '+(model||(provider==='gpt'?defaultGPT:provider==='ollama'?models[0]:'')||t('默认模型','Default model'))
 const hasResult=!!job&&job.status==='done'&&!!value
 const canApply=hasResult&&source&&!protectedText&&!identical&&!stale&&!isDirty&&!merged
 const mayRetry=!!selection&&!stale&&!waiting&&!writing
 const canStart=mayRetry&&!issue&&!!original.trim()&&original.length<=translationLimit
 useEffect(()=>{
   const d=dialog.current!
   d.showModal()
   return ()=>{window.clearTimeout(copyTimer.current);d.close()}
 },[])
 useEffect(()=>{setConfirm(false);setCopied('');setCopyError('')},[id,history,target])
 async function copy(text:string,side:string){
   try{
     try{await navigator.clipboard.writeText(text)}
     catch{
       if(!job||!await run('copyTranslation',{id:job.id,side}))throw Error()
     }
     setCopyError('');setCopied(side)
     window.clearTimeout(copyTimer.current);copyTimer.current=window.setTimeout(()=>setCopied(''),2000)
   }catch{
     setCopied('');setRaw(true);setCopyError(t('剪贴板不可用，请选中上方文字并按 Ctrl+C。','Select the text above and press Ctrl+C to copy.'))
   }
 }
 async function submit(){
   if(!canStart||!selection||submitLock.current)return
   submitLock.current=true;setSending(true);setConfirm(false)
   try{
     const next=await run('job',{type:'translation',selection,targetLanguage:target,provider,model,effort,drafts:dirty})
     if(next)setId(next)
   }finally{submitLock.current=false;setSending(false)}
 }
 async function replace(){
   if(writing||!job)return
   setWriting(true)
   try{
     if(merged?.status==='merged')await revise(merged,'undo')
     else if(canApply)await applyTranslation(job)
   }finally{setWriting(false);setConfirm(false)}
 }
 function show(j:Job){
   setId(j.id);setTarget(j.targetLanguage||'zh');setHistory(false);setRaw(false)
 }
 function copyButton(text:string,side:string){
   const caption=copied===side?t('已复制','Copied'):side==='result'?t('复制译文','Copy translation'):t('复制原文','Copy original')
   return <button type="button" className="copy-text" title={caption} aria-label={caption} onClick={()=>void copy(text,side)}>
     {copied===side?<Check/>:<Clipboard/>}<span aria-live="polite">{caption}</span>
   </button>
 }
 const closeText=t('关闭','Close')
 const destination=provider==='gpt'?t('GPT（通过 Codex）','GPT via Codex'):providers[provider]
 const notice=provider==='ollama'?t('仅将所选文字发送给本机模型。','Only the selected text goes to the local model.'):
    t('仅向 '+destination+' 发送选中文字，可能消耗账号额度。','Only the selected text goes to '+destination+'. Account usage may apply.')
 const instruction=t('在源码或 PDF 中选中一段文字，点击“翻译”或按 Ctrl+Shift+T。','Select text in LaTeX or a PDF, then click Translate or press Ctrl+Shift+T.')
 return <dialog ref={dialog} className="pl-overlay tr-dialog" aria-labelledby="tr-heading"
   onCancel={e=>{e.preventDefault();if(confirm)setConfirm(false);else if(!writing)close()}}>
  <header className="tr-header">
    {history&&selection?<button className="icon" title={t('返回','Back')} aria-label={t('返回','Back')} onClick={()=>setHistory(false)}><ArrowLeft/></button>:
       <span className="tr-emblem">{history?<History/>:<Languages/>}</span>}
    <h2 id="tr-heading">{history?t('翻译记录','Translation history'):t('选区翻译','Translate selection')}</h2>
    <div className="flex"/>
    {!history&&<button onClick={()=>setHistory(true)} className="tr-history" disabled={writing||sending}><History/>{t('翻译记录','Translation history')}{records.length>0&&<span>{records.length}</span>}</button>}
    <button className="icon" aria-label={closeText} title={closeText+' · Esc'} onClick={close} disabled={writing}><X/></button>
  </header>
  {history?<div className="tr-records">
   {records.length?<>{records.map(j=><button className="tr-record" key={j.id} onClick={()=>show(j)}>
    <span className="tr-record-text"><b>{shortText(j.selection?.text?.trim()||j.title,100)}</b>
     <small>{locationOf(j.selection)} · {shortDate(j.created)} · {languageName(j.targetLanguage)}</small></span>
    <span className={'tr-job-status '+j.status}>{activeJob(j)&&<LoaderCircle className="spin"/>}{status(j)}</span><ChevronRight/>
   </button>)}</>:<div className="tr-empty"><Languages/><b>{t('还没有翻译记录','No translations yet')}</b><p>{instruction}</p></div>}
  </div>:<>
   <div className="tr-bar">
    <div className="tr-doc" title={selection?.file}>{source?<FileCode2/>:<BookOpen/>}<span className="ellip">{locationOf(selection)}</span></div>
    <div className="tr-direction">
     <span>{t('自动检测','Auto-detect')}</span><ArrowRight/>
     <select aria-label={t('目标语言','Translate into')} value={target} onChange={e=>setTarget(e.target.value)} disabled={waiting||writing||confirm}>
      {Object.keys(translationLanguages).map(code=><option value={code} key={code}>{languageName(code)}</option>)}
     </select>
    </div>
    <div className="flex"/>
    {tex&&<button className={'tr-raw '+(raw?'on':'')} aria-pressed={raw} onClick={()=>setRaw(!raw)}>{raw?t('排版预览','Preview'):t('显示源码','Show LaTeX')}</button>}
   </div>
   <div className={'tr-columns '+(extent>520?'tr-long':extent>185?'tr-medium':'tr-short')} key={id}>
    <section>
     <header><h3>{t('原文','Original')}</h3><small>{original.length.toLocaleString(language()==='zh'?'zh-CN':'en-US')} / 6,000</small><div className="flex"/>{copyButton(original,'original')}</header>
     <div className={'tr-body'+(raw&&tex?' tr-mono':'')} tabIndex={0} dir="auto">{raw||!tex?original:<MathText text={original} preview/>}</div>
    </section>
    <section className="tr-output" aria-busy={waiting}>
     <header><h3>{t('译文','Translation')}</h3><small>{hasResult?languageName(job.targetLanguage):selectedName}</small><div className="flex"/>{hasResult&&copyButton(value,'result')}</header>
     {hasResult?<div tabIndex={0} dir="auto" lang={job.targetLanguage} className={'tr-body'+(raw&&tex?' tr-mono':'')}>{raw||!tex?value:<MathText text={value} preview/>}</div>:
      <div className="tr-empty" role="status">
       {waiting?<><LoaderCircle className="spin"/><b>{job?.status==='queued'?t('已排队','Queued'):t('正在翻译…','Translating…')}</b>
         <p>{t('可以关闭此窗口，稍后在翻译记录中查看。','You can close this window and return via Translation history.')}</p></>:
        job?<><RefreshCw/><b>{status(job)}</b><p>{stageText(job.summary||job.stage)}</p></>:
          <><Languages/><b>{t('译成','Translate into ')+selectedName}</b>
          <p>{source?t('译文会先显示在这里，由你决定是否替换原文。','Review the translation here before deciding whether to replace the source.'):
          t('PDF 选区只供翻译和复制，原文件保持不变。','Read or copy this translation. The PDF will stay unchanged.')}</p></>}
      </div>}
    </section>
   </div>
   <div className="tr-info" aria-live="polite">
     {errorMessage||copyError?<p role="alert" className="tr-error">{errorMessage||copyError}</p>:
     merged?.status==='merged'?<p className="tr-ok"><Check/>{t('已备份原文件并替换选区，可在审阅历史中撤销。','The original was backed up. Undo this replacement in review history.')}</p>:
     merged?<p>{t('替换已撤销。可在审阅面板查看记录。','Replacement undone. View the record in Review.')}</p>:
     stale?<p className="tr-error">{t('文稿或编译结果已变化。请重新选择文字。','The document or PDF has changed. Select the passage again.')}</p>:
     !hasResult&&!waiting&&issue?<p className="tr-error">{issue}</p>:
     hasResult?<p>{identical?t('译文和原文相同，无需替换。','The translation is unchanged.'):
       protectedText?t('选区位于公式、引用或命令内部，仅可复制。','This selection is inside protected LaTeX syntax. Copy only.'):
       !source?t('PDF 译文仅供查看和复制。若需替换，请从源码中选择段落。','PDF translation is read-only. Select the source passage to replace it.'):
       isDirty?t('该文件有未保存的编辑。请先保存，再从翻译记录中替换。','Save this file first, then reopen Translation history to replace the selection.'):
       tex?t('请核对术语和公式。复制译文会保留原始 LaTeX 标记。','Check terminology and equations. Copying retains the original LaTeX markup.'):
       t('请先核对译文，再决定是否替换。','Review the translation before replacing the original.')}</p>:
     !waiting?<p><LockKeyhole/>{notice}</p>:null}
     {hasResult&&job.summary&&!identical&&<p>{job.summary}</p>}
     {hasResult&&job.targetLanguage!==target&&<p>{t('当前显示的是','Showing the ')+languageName(job.targetLanguage)+t('译文，点击重新翻译再切换。',' translation. Retranslate to switch.')}</p>}
     {job&&!waiting&&mayRetry&&(job.provider!==provider||job.model!==model)&&<p><LockKeyhole/>{t('再次翻译将使用 ','Retry uses ')+modelText+t('。','.')+' '+notice}</p>}
   </div>
   <footer className="tr-actions">
    {confirm?<><span className="tr-confirm">{t('将备份并保存此文件，只替换选中文字。','Back up and save this file, replacing only the selected text?')}</span>
      <button disabled={writing} onClick={()=>setConfirm(false)}>{t('取消','Cancel')}</button>
      <button className="primary" disabled={writing||!canApply} onClick={()=>void replace()}>{t('确认替换','Confirm replacement')}</button></>:
    <>
     <span className="tr-model ellip" title={job?jobSource(job):modelText}>{job?jobSource(job):modelText}</span>
     {!job&&!issue&&<button className="tr-setup icon" title={t('模型设置','Model settings')} aria-label={t('模型设置','Model settings')} onClick={()=>openModal('models')}><Settings2/></button>}
     <div className="flex"/>
     {waiting?running&&<button className="outline-btn" onClick={()=>void run('jobAction',{id:job.id,action:'cancel'})}><Square/>{t('停止翻译','Stop translation')}</button>:
      <>{issue?<><button onClick={()=>void probe()}><RefreshCw/>{t('重新检测','Check again')}</button><button onClick={()=>openModal('models')}><Settings2/>{t('模型设置','Model settings')}</button></>:
       <button className={hasResult?'outline-btn':'primary'} disabled={!canStart} title={notice} onClick={()=>void submit()}>
        {hasResult?<RefreshCw/>:<Languages/>}{!job?t('开始翻译','Translate'):hasResult?t('重新翻译','Translate again'):t('重试','Retry')}
       </button>}
       {canApply&&target===job?.targetLanguage&&<button className="primary" disabled={writing} onClick={()=>setConfirm(true)}><Replace/>{t('替换选区','Replace selection')}</button>}
       {merged?.status==='merged'&&<button className="outline-btn" disabled={writing||isDirty} onClick={()=>void replace()}><RotateCcw/>{t('撤销替换','Undo replacement')}</button>}
      </>}
    </>}
   </footer>
  </>}
 </dialog>
}
