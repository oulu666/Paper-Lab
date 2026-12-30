import {memo,useDeferredValue,useEffect,useEffectEvent,useMemo,useRef,useState} from 'react'
import {ArrowLeft,ArrowRight,BookOpen,Check,ChevronRight,Clipboard,FileCode2,History,Languages,LoaderCircle,LockKeyhole,RefreshCw,Replace,RotateCcw,Settings2,Square,X,Zap} from 'lucide-react'
import {activeJob,label,shortText,type Job,type Provider,type Selection} from './types'
import {detectedLocalModels,jobSource,localEndpoint,modelIssue,providerName,useStudio} from './shared'
import {language,stageText,t} from './locale'
import {MathText} from './MathText'
import {useTranslationPreview} from './translationFeed'
import {suggestedLanguage,translationLanguages,translationLimit} from '../core/translation.mjs'
import {defaultDSH,defaultGPT,providers} from '../core/guides.mjs'
import './translation.css'

type Launch={selection?:Selection;id?:string}
type Props={initial:Launch;close:()=>void;errorMessage:string}
type View=Launch&{target:string;quick:boolean;reused?:boolean}
type CheckResult={canReplace:boolean;reason:'ready'|'changed'|'protected'|'identical'|'readonly'|'dirty'|'handled'}
const languageName=(code?:string)=>{
 const pair=code&&Object.hasOwn(translationLanguages,code)?translationLanguages[code as keyof typeof translationLanguages]:undefined
 return pair?t(pair[0],pair[1]):'—'
}
const status=(j:Job)=>j.status==='done'?t('已完成','Done'):j.status==='failed'?t('未完成','Failed'):
  j.status==='cancelled'?t('已取消','Cancelled'):j.status==='queued'?t('排队中','Queued'):t('翻译中','Translating')
const locationOf=(s?:Selection,full=false)=>!s?'':s.kind==='source'?(full?s.file:label(s.file))+' · L'+s.line+(s.toLine&&s.toLine!==s.line?'–'+s.toLine:''):
 t('PDF 第 '+s.box?.page+' 页','PDF page '+s.box?.page)
const fromHistory=(j:Job):View=>({selection:j.selection,id:j.id,target:j.targetLanguage||'zh',quick:j.provider==='gpt'||j.provider==='codex'?!!j.quick:true})
const selectionKey=(s?:Selection)=>s&&(s.kind==='text'?[s.kind,s.fingerprint,s.box?.page,s.text]:[s.kind,s.file,s.from,s.line,s.text])

// 关闭再打开时共用还未返回编号的提交 完成后立即释放
const submissions=new Map<string,{task:Promise<string|null>;source?:string}>()
function pendingSubmission(key:string,source?:string){
 const pending=submissions.get(key)
 return pending&&pending.source===source?pending.task:undefined
}

function HistoryList({records,show}:{records:Job[];show:(j:Job)=>void}){
 const [limit,setLimit]=useState(40)
 const lang=language()
 const dates=useMemo(()=>new Intl.DateTimeFormat(lang==='en'?'en-GB':'zh-CN',{month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'}),[lang])
 return <div className="tr-records">
  {records.length?<>{records.slice(0,limit).map(j=><button type="button" className="tr-record" key={j.id} onClick={()=>show(j)}>
   <span className="tr-record-text"><b>{shortText(j.selection?.text?.trim()||j.title,100)}</b>
    <small title={locationOf(j.selection,true)}>{locationOf(j.selection)} · {dates.format(j.created)} · {languageName(j.targetLanguage)} · {jobSource(j)}</small></span>
   <span className={'tr-job-status '+j.status}>{activeJob(j)&&<LoaderCircle aria-hidden="true" className="spin"/>}{status(j)}</span><ChevronRight aria-hidden="true"/>
  </button>)}
   {records.length>limit&&<button type="button" className="blue tr-more" onClick={()=>setLimit(n=>n+40)}>{t('显示更多记录','Show more translations')}</button>}
  </>:<div className="tr-empty"><Languages aria-hidden="true"/><b>{t('还没有翻译记录','No translations yet')}</b>
   <p>{t('在源码或 PDF 中选中一段文字，点击“翻译”或按 Ctrl+Shift+T。','Select text in the source editor or PDF, then click Translate or press Ctrl+Shift+T.')}</p></div>}
 </div>
}

function Elapsed({since}:{since:number}){
 const [now,setNow]=useState(Date.now)
 useEffect(()=>{
   const timer=window.setInterval(()=>setNow(Date.now()),1000)
   return ()=>window.clearInterval(timer)
 },[])
 const seconds=Math.max(0,Math.floor((now-since)/1000))
 return <span className="tr-timer" role="timer" aria-live="off">{t('已用 '+seconds+' 秒',seconds+'s elapsed')}</span>
}

function Progress({job,preview,ahead,target,stopping}:{job?:Job;preview:string;ahead:number;target:string;stopping:boolean}){
 const [started]=useState(Date.now)
 const queued=job?.status==='queued'
 const stage=stopping?t('正在停止翻译','Stopping translation'):
   queued?(ahead?t('排队中 · 前面还有 '+ahead+' 项','Queued · '+ahead+' ahead'):t('已排队','Queued')):
   !job?t('正在提交翻译任务','Submitting translation'):
   stageText(job.stage)||t('正在翻译选区','Translating selection')
 const title=<><LoaderCircle className="spin" aria-hidden="true"/><b role="status">{stage}</b>
   <Elapsed since={job?.created||started}/></>
 return preview?<>
   <div className="tr-progress tr-stream">{title}</div>
   <div className="tr-preview" role="region" tabIndex={0} aria-live="off" aria-busy="true" aria-label={t('生成中的译文','Translation in progress')}
     lang={target} dir="auto" onCopy={e=>e.preventDefault()}>{preview}</div>
 </>:<div className="tr-empty tr-progress">{title}
   <p>{t('可以关闭此窗口，稍后在翻译记录中查看。','You can close this window and return via Translation history.')}</p>
 </div>
}

const Passage=memo(function Passage({text,tex,raw,lang}:{text:string;tex:boolean;raw:boolean;lang?:string}){
 const deferred=useDeferredValue(text,'')
 return <div className={'tr-body'+(raw&&tex?' tr-mono':'')} tabIndex={0} dir="auto" lang={lang}>
   {!raw&&tex&&deferred===text?<MathText text={text} preview/>:text}
 </div>
})

export function Translation(props:Props){
 const {initial}=props
 const key=useMemo(()=>initial.id||JSON.stringify(selectionKey(initial.selection)),[initial.id,initial.selection])
 return <TranslationDialog key={key} {...props}/>
}

function TranslationDialog({initial,close,errorMessage}:Props){
 const studio=useStudio()
 const {project,files,dirty,effort,models,build,compiling,run,probe,openModal,applyTranslation,revise}=studio
 const prefKey='paperlab.translationProvider.'+project.id
 const [override,setOverride]=useState<Provider|undefined>(()=>{
   try{
     const saved=window.localStorage.getItem(prefKey)
     if(saved&&Object.hasOwn(providers,saved))return saved as Provider
   }catch{}
 })
 const provider=override||studio.provider
 const model=provider===studio.provider?studio.model:project.settings.models[provider]
 const refreshTool=useEffectEvent((id:Provider)=>probe(id))
 useEffect(()=>{
   if(override&&override===studio.provider){
     try{window.localStorage.removeItem(prefKey)}catch{}
     setOverride(undefined)
     return
   }
   if(override&&override!==studio.provider)void refreshTool(override)
 },[override,studio.provider,prefKey])
 const records=useMemo(()=>project.jobs.filter(j=>j.type==='translation').reverse(),[project.jobs])
 const [view,setView]=useState<View>(()=>{
   const record=initial.id&&records.find(j=>j.id===initial.id)
   return record?fromHistory(record):{selection:initial.selection,target:suggestedLanguage(initial.selection?.text||''),quick:true}
 })
 const [history,setHistory]=useState(!view.selection),[raw,setRaw]=useState(false)
 const [bookmark,setBookmark]=useState<View>()
 const [sending,setSending]=useState(false),[stopping,setStopping]=useState(''),[writing,setWriting]=useState(false),[confirm,setConfirm]=useState(false)
 const [detecting,setDetecting]=useState(false)
 const [copied,setCopied]=useState(''),[copyError,setCopyError]=useState('')
 const dialog=useRef<HTMLDialogElement>(null),cancel=useRef<HTMLButtonElement>(null),direction=useRef<HTMLSelectElement>(null)
 const copyTimer=useRef<number>(0),copyId=useRef(0),submitLock=useRef(false)
 const issue=modelIssue({project,provider,models,model})
 const {selection,target}=view
 const source=selection?.kind==='source',original=selection?.text||''
 const tex=source&&/\.(tex|ltx)$/i.test(selection.file)
 const content=source?files[selection.file]:undefined
 const isDirty=source&&Object.hasOwn(dirty,selection.file)
 const supportsQuick=provider==='gpt'||provider==='codex',quick=supportsQuick&&view.quick
 const localPort=provider==='lmstudio'?project.settings.localPort:undefined
 const autoModel=localPort?detectedLocalModels(project,localPort)[0]:provider==='ollama'?models[0]:undefined
 const requestedModel=model.trim()||(provider==='gpt'?defaultGPT:provider==='dsh'?defaultDSH:autoModel||'')
 const requestedEffort=quick?'low':effort
 const request=useMemo(()=>({selection,targetLanguage:target,provider,model:requestedModel,effort:requestedEffort,quick,localPort}),
   [selection,target,provider,requestedModel,requestedEffort,quick,localPort,content,project.entry])
 const requestKey=useMemo(()=>JSON.stringify([project.session,project.id,project.entry,selectionKey(request.selection),
   request.targetLanguage,request.provider,request.model,request.effort,request.quick,request.localPort]),[request,project.id,project.session,project.entry])
 const [hit,setHit]=useState<{request:typeof request;id?:string}>()
 const lookup=!!selection&&!view.id
 const checking=lookup&&hit?.request!==request
 const id=view.id||(lookup&&!checking?hit?.id:undefined)
 const record=id?records.find(j=>j.id===id):undefined
 const job=record?.targetLanguage===target&&record.selection?.text===original?record:undefined
 const partial=useTranslationPreview(!history&&!tex&&job?.status==='running'?job.id:undefined)
 const loadingId=!!id&&!record
 const running=!!job&&activeJob(job),waiting=sending||running||loadingId
 const busy=sending||loadingId||writing||confirm
 const value=job?.status==='done'&&!waiting?job.translation:undefined
 const hasResult=!!value
 const reused=!!job&&(!view.id||view.reused)
 const merged=job?.ids?.length?project.items.find(i=>i.jobId===job.id):undefined
 const start=selection?.from
 const stale=selection&&(source?
   start==null||content==null||!content.startsWith(original,start)||!!job?.entry&&job.entry!==project.entry:
   !selection.fingerprint||compiling||!build?.ok||build.stale||build.fingerprint!==selection.fingerprint)
 const identical=hasResult&&original.trim()===value.trim()
 const extent=useMemo(()=>Math.max(original.length,value?.length||0,original.split('\n').length*40,(value?.split('\n').length||0)*40),[original,value])
 const selectedName=languageName(target)
 const modelName=requestedModel||(provider==='ollama'?models[0]:'')||t('默认模型','Default model')
 const modelText=(localPort?t('本机 API','Local API')+' · '+localPort:providerName(provider))+' · '+modelName
 const changedConnection=job&&(job.provider!==provider||job.model!==requestedModel||provider==='lmstudio'&&job.localPort!==localPort)
 const mayRetry=!!selection&&!stale&&!waiting&&!writing&&!checking
 const canStart=mayRetry&&!issue&&!!original.trim()&&original.length<=translationLimit
 const ahead=job?.status==='queued'?project.jobs.slice(0,project.jobs.indexOf(job)).filter(j=>j.status==='queued').length:0

 // 原文和模式决定查询 任务流式更新不触发新查询
 const query=useEffectEvent((name:string,args:object)=>run(name,{...args,drafts:dirty}))
 useEffect(()=>{
   if(!lookup)return
   let current=true
   const pending=pendingSubmission(requestKey,content)
   void (async()=>{
     const submitted=pending?await pending:null
     if(!current)return
     const id=submitted||(await query('translationLookup',request))?.id
     if(current)setHit({request,id})
   })()
   return ()=>{current=false}
 },[lookup,request,requestKey,content])
 const sync=useEffectEvent(()=>run('sync'))
 useEffect(()=>{
   if(!loadingId)return
   const timer=window.setTimeout(()=>void sync(),1000)
   return ()=>window.clearTimeout(timer)
 },[id,loadingId])

 // 完成后异步检查写回资格 合入前仍由主进程复核
 const sameSource=source&&job?.selection?.kind==='source'&&selection.file===job.selection.file&&start===job.selection.from
 const checkId=hasResult&&sameSource&&!stale&&!isDirty&&!merged&&!identical?job.id:undefined
 const check=useMemo(()=>checkId?{id:checkId}:null,[checkId,content,project.entry,project.session])
 const [checked,setChecked]=useState<{check:typeof check;result?:CheckResult}>()
 useEffect(()=>{
   if(!check)return
   let current=true
   void query('translationCheck',check).then(result=>{if(current)setChecked({check,result})})
   return ()=>{current=false}
 },[check])
 const verdict=check&&checked?.check===check?checked.result:undefined
 const canApply=!!verdict?.canReplace&&verdict.reason==='ready'
 const checkingWrite=!!check&&checked?.check!==check

 useEffect(()=>{
   const d=dialog.current!
   d.showModal()
   direction.current?.focus({preventScroll:true})
   return ()=>{window.clearTimeout(copyTimer.current);d.close()}
 },[])
 useEffect(()=>{
   setConfirm(false);setCopied('');setCopyError('')
   return ()=>{copyId.current++;window.clearTimeout(copyTimer.current)}
 },[id,history,request])
 useEffect(()=>{if(confirm)cancel.current?.focus({preventScroll:true})},[confirm])
 async function copy(text:string,side:string){
   const token=++copyId.current
   try{
     try{await navigator.clipboard.writeText(text)}
     catch{
       if(token!==copyId.current)return
       if(!job||!await run('copyTranslation',{id:job.id,side}))throw Error()
     }
     if(token!==copyId.current)return
     setCopyError('');setCopied(side)
     window.clearTimeout(copyTimer.current);copyTimer.current=window.setTimeout(()=>setCopied(''),2000)
   }catch{
     if(token!==copyId.current)return
     setCopied('');setRaw(true);setCopyError(t('剪贴板不可用，请选中上方文字并按 Ctrl+C。','Select the text above and press Ctrl+C to copy.'))
   }
 }
 async function submit(){
   if(!canStart||!selection||submitLock.current)return
   submitLock.current=true;setSending(true);setConfirm(false)
   const inFlight=pendingSubmission(requestKey,content)
   const task=inFlight||run('job',{type:'translation',...request,reuse:!job,drafts:dirty})
   if(!inFlight)submissions.set(requestKey,{task,source:content})
   try{
     const next=await task
     if(next)setView(v=>v===view?{...v,id:next,reused:!!inFlight||records.some(j=>j.id===next)}:v)
   }finally{
     if(submissions.get(requestKey)?.task===task)submissions.delete(requestKey)
     submitLock.current=false;setSending(false)
   }
 }
 async function detect(){
   if(detecting)return
   setDetecting(true)
   try{await probe(provider,localPort)}
   finally{setDetecting(false)}
 }
 async function stop(){
   if(!job||!running||stopping===job.id)return
   setStopping(job.id)
   try{await run('jobAction',{id:job.id,action:'cancel'})}
   finally{setStopping('')}
 }
 async function replace(){
   if(writing||!job)return
   setWriting(true)
   try{
     if(merged?.status==='merged')await revise(merged,'undo')
     else if(confirm&&canApply){
       if(!view.id)setView(v=>({...v,id:job.id,reused:true}))
       await applyTranslation(job)
     }
   }finally{setWriting(false);setConfirm(false)}
 }
 function show(j:Job){
   if(initial.selection&&!bookmark)setBookmark(view)
   setView(fromHistory(j));setHistory(false);setRaw(false)
 }
 function change(target:string,quick:boolean){
   if(busy)return
   setView({selection,target,quick})
 }
 function changeProvider(value:Provider){
   if(busy||!Object.hasOwn(providers,value)||value===provider)return
   const selected=value===studio.provider?undefined:value
   try{
     if(selected)window.localStorage.setItem(prefKey,selected)
     else window.localStorage.removeItem(prefKey)
   }catch{}
   setOverride(selected)
   setView({selection,target,quick:view.quick})
 }
 function copyButton(text:string,side:string){
   const caption=copied===side?t('已复制','Copied'):side==='result'?t('复制译文','Copy translation'):t('复制原文','Copy original')
   return <button type="button" className="copy-text" title={caption} aria-label={caption} onClick={()=>void copy(text,side)}>
     {copied===side?<Check aria-hidden="true"/>:<Clipboard aria-hidden="true"/>}<span aria-live="polite">{caption}</span>
   </button>
 }
 const closeText=t('关闭','Close')
 const destination=provider==='gpt'?t('GPT（通过 Codex）','GPT via Codex'):providerName(provider)
 const notice=localPort?t('选中文字将发送给本机 API（'+localEndpoint(localPort)+'）。该服务可能将内容转发至云端。',
   'Only the selection goes to the local API at '+localEndpoint(localPort)+'. The service may forward it to the cloud.'):
   provider==='ollama'?t('选中文字将发送给本机 Ollama。云端模型会将内容发往服务商。','Only the selection goes to Ollama. Cloud models send it to their provider.'):
   provider==='dsh'?t('通过本机 DeepSeek Harness 发送选中文字，可能使用云端模型并消耗账号额度。','DeepSeek Harness receives only the selection. Cloud processing and account usage may apply.'):
    t('仅向 '+destination+' 发送选中文字，可能消耗账号额度。','Only the selected text goes to '+destination+'. Account usage may apply.')
 const settings=t('模型设置','Model settings')
 const modeHint=quick?t('使用当前模型，思考水平为低。不会更改审阅设置。','Use the current model with low reasoning effort. Review settings stay unchanged.'):
   t('使用项目设置的思考水平。','Use the project’s reasoning effort.')
 const modelLabel=job?jobSource(job):modelText
 const resultHint=identical||verdict?.reason==='identical'?t('译文和原文相同，无需替换。','The translation is unchanged.'):
    !source?t('PDF 译文仅供查看和复制。若需替换，请从源码中选择段落。','PDF translation is read-only. Select the source passage to replace it.'):
    isDirty||verdict?.reason==='dirty'?t('该文件有未保存的编辑。请先保存，再从翻译记录中替换。','Save this file first, then reopen Translation history to replace the selection.'):
    checkingWrite?t('正在核对原文，译文已可复制。','Checking the source. You can copy the translation now.'):
    verdict?.reason==='protected'?t('选区位于公式、引用或命令内部，仅可复制。','This selection is inside protected LaTeX syntax. Copy only.'):
    verdict?.reason==='changed'?t('翻译后原文或主文档已变化，请重新选择并翻译。','The source or main document has changed. Select the passage again.'):
    verdict?.reason==='handled'?t('这份译文已处理，请在审阅历史中查看。','This translation has already been handled. See review history.'):
    !canApply?t('这份译文仅供查看和复制。','This translation is read-only. You can still copy it.'):
    tex?t('请核对术语和公式。复制译文会保留原始 LaTeX 标记。','Check terminology and equations. Copying retains the original LaTeX markup.'):
    t('请先核对译文，再决定是否替换。','Review the translation before replacing the original.')
 const preview=partial&&!partial.includes('[[PL')?partial:''
 const backText=t('返回本次选区','Back to selection')
 const historyText=t('翻译记录','Translation history')
 return <dialog ref={dialog} className="pl-overlay tr-dialog" aria-labelledby="tr-heading"
   onCancel={e=>{e.preventDefault();if(confirm)setConfirm(false);else if(!writing)close()}}>
  <header className="tr-header">
    {history&&selection?<button type="button" className="icon" title={t('返回','Back')} aria-label={t('返回','Back')} onClick={()=>setHistory(false)}><ArrowLeft aria-hidden="true"/></button>:
       <span className="tr-emblem" aria-hidden="true">{history?<History/>:<Languages/>}</span>}
    <h2 id="tr-heading">{history?t('翻译记录','Translation history'):t('选区翻译','Translate selection')}</h2>
    <div className="flex"/>
    {!history&&bookmark&&<button type="button" className="tr-return" disabled={busy} title={backText} aria-label={backText}
      onClick={()=>{setView(bookmark);setBookmark(undefined);setRaw(false)}}><ArrowLeft aria-hidden="true"/><span>{backText}</span></button>}
    {!history&&<button type="button" onClick={()=>setHistory(true)} className="tr-history" title={historyText} aria-label={historyText} disabled={busy}>
      <History aria-hidden="true"/>{historyText}{records.length>0&&<span>{records.length}</span>}</button>}
    <button type="button" className="icon" aria-label={closeText} title={closeText+' · Esc'} onClick={close} disabled={writing}><X aria-hidden="true"/></button>
  </header>
  {history?<HistoryList records={records} show={show}/>:<>
   <div className="tr-bar">
    <div className="tr-doc" title={locationOf(selection,true)}>{source?<FileCode2 aria-hidden="true"/>:<BookOpen aria-hidden="true"/>}<span className="ellip">{locationOf(selection)}</span></div>
    <div className="tr-direction">
     <span>{t('自动检测','Auto-detect')}</span><ArrowRight aria-hidden="true"/>
     <select ref={direction} aria-label={t('目标语言','Translate into')} value={target} onChange={e=>change(e.target.value,view.quick)} disabled={busy}>
      {Object.keys(translationLanguages).map(code=><option value={code} key={code}>{languageName(code)}</option>)}
     </select>
    </div>
    <div className="tr-tools">
     <label className="tr-provider" title={t('仅在本项目中用于翻译，修订和校对工具保持不变。','Only translations in this project use this choice. Review settings stay unchanged.')}>
      <select aria-label={t('翻译工具','Translation provider')} value={provider} onChange={e=>changeProvider(e.target.value as Provider)} disabled={busy}>
       {(Object.keys(providers) as Provider[]).map(name=><option key={name} value={name}>
        {name===studio.provider?t('跟随修订 · ','Review tool · '):''}{providerName(name)}
       </option>)}
      </select>
     </label>
     {tex&&<button type="button" className={'tr-raw '+(raw?'on':'')} aria-pressed={raw} onClick={()=>setRaw(!raw)}>{raw?t('排版预览','Preview'):t('显示源码','Show LaTeX')}</button>}
    </div>
   </div>
   <div className={'tr-columns '+(extent>520?'tr-long':extent>185?'tr-medium':'tr-short')}>
    <section>
     <header><h3>{t('原文','Original')}</h3><small>{original.length.toLocaleString(language()==='zh'?'zh-CN':'en-US')} / 6,000</small><div className="flex"/>{copyButton(original,'original')}</header>
     <Passage text={original} tex={tex} raw={raw}/>
    </section>
    <section className="tr-output">
     <header><h3>{t('译文','Translation')}</h3><small title={selectedName}>{selectedName}</small><div className="flex"/>
       {preview&&<span className="tr-generating">{t('生成中','Generating')}</span>}
       {hasResult&&copyButton(value,'result')}</header>
     {hasResult?<Passage key={id} text={value} tex={tex} raw={raw} lang={target}/>:
       waiting?<Progress job={running?job:undefined} preview={preview} target={target} ahead={ahead} stopping={!!job&&stopping===job.id}/>:
       <div className="tr-empty" role="status">
         {checking?<><LoaderCircle aria-hidden="true" className="spin"/><b>{t('正在查找已有译文','Checking for existing translations')}</b></>:
          job?<><RefreshCw aria-hidden="true"/><b>{status(job)}</b><p>{stageText(job.summary||job.stage)}</p></>:
          <><Languages aria-hidden="true"/><b>{t('译成','Translate into ')+selectedName}</b>
          <p>{source?t('译文会先显示在这里，由你决定是否替换原文。','Review the translation here before deciding whether to replace the source.'):
          t('PDF 选区只供翻译和复制，原文件保持不变。','Read or copy this translation. The PDF will stay unchanged.')}</p></>}
       </div>}
    </section>
   </div>
   <div className="tr-info" aria-live="polite">
     {reused&&(hasResult||running)&&<p className="tr-reused"><History aria-hidden="true"/>{hasResult?t('已有译文 · 未再次请求','Existing translation · No new request'):t('已有任务 · 未再次请求','Task already in progress · No new request')}</p>}
     {errorMessage||copyError?<p role="alert" className="tr-error">{errorMessage||copyError}</p>:
     merged?.status==='merged'?<p className="tr-ok"><Check aria-hidden="true"/>{t('已备份原文件并替换选区，可在审阅历史中撤销。','The original was backed up. Undo this replacement in review history.')}</p>:
     merged?<p>{t('替换已撤销。可在审阅面板查看记录。','Replacement undone. View the record in Review.')}</p>:
     stale?<p className="tr-error">{t('文稿或编译结果已变化。请重新选择文字。','The document or PDF has changed. Select the passage again.')}</p>:
     hasResult?<p>{resultHint}</p>:
     !waiting&&issue?<p className="tr-error">{issue}</p>:
     preview?<p>{t('预览尚未校验，完成后才可复制或替换。','This preview is unverified. Copy or replace only after translation finishes.')}</p>:
     !waiting&&!changedConnection?<p><LockKeyhole aria-hidden="true"/>{notice}</p>:null}
     {hasResult&&job?.summary&&!identical&&<p>{stageText(job.summary)}</p>}
     {changedConnection&&mayRetry&&<p><LockKeyhole aria-hidden="true"/>{t('再次翻译将使用 ','Retry uses ')+modelText+t('。','.')+' '+notice}</p>}
   </div>
   <footer className="tr-actions">
    {confirm?<><button type="button" className="primary tr-confirm-apply" disabled={writing||!canApply} onClick={e=>{if(e.detail<2)void replace()}}>{t('确认替换','Confirm replacement')}</button>
      <span className="tr-confirm" role="status">{locationOf(selection,true)} · {selectedName}<br/>
       {t('将先备份文件，再替换选中文字并保存。','Back up the file, replace only this selection and save?')}</span>
      <button ref={cancel} type="button" className="tr-cancel-confirm" disabled={writing} onClick={()=>setConfirm(false)}>{t('取消','Cancel')}</button></>:
    <>
     {running&&<button type="button" className="outline-btn tr-stop" disabled={stopping===job?.id} onClick={e=>{if(e.detail<2)void stop()}}><Square aria-hidden="true"/>{t('停止翻译','Stop translation')}</button>}
     <span className="tr-model ellip" title={modelLabel}>{modelLabel}</span>
     {!waiting&&!issue&&<button type="button" className="tr-setup icon" title={settings} aria-label={settings} aria-haspopup="dialog"
       disabled={writing} onClick={()=>openModal('models')}><Settings2 aria-hidden="true"/></button>}
     <div className="flex"/>
     {supportsQuick&&<label className="tr-mode" title={modeHint}>
       {quick&&<Zap aria-hidden="true"/>}
       <select aria-label={t('翻译模式','Translation mode')} aria-describedby="tr-mode-hint" value={quick?'quick':'project'}
         onChange={e=>change(target,e.target.value==='quick')} disabled={busy}>
         <option value="quick">{t('快速','Quick')}</option><option value="project">{t('跟随项目','Project settings')}</option>
       </select>
       <span id="tr-mode-hint" hidden>{modeHint}</span>
     </label>}
     {!waiting&&<>
       {issue?<><button type="button" disabled={detecting} onClick={()=>void detect()}>{detecting?<LoaderCircle className="spin" aria-hidden="true"/>:<RefreshCw aria-hidden="true"/>}{t('重新检测','Check again')}</button>
          <button type="button" onClick={()=>openModal('models')}><Settings2 aria-hidden="true"/>{settings}</button></>:
       <button type="button" className={'tr-submit '+(hasResult?'outline-btn':'primary')} disabled={!canStart} title={notice} onClick={e=>{if(e.detail<2)void submit()}}>
        {hasResult?<RefreshCw aria-hidden="true"/>:<Languages aria-hidden="true"/>}{!job?t('开始翻译','Translate'):hasResult?t('重新翻译','Translate again'):t('重试','Retry')}
       </button>}
       {canApply&&<button type="button" className="primary tr-replace" disabled={writing} onClick={()=>setConfirm(true)}><Replace aria-hidden="true"/>{t('替换选区','Replace selection')}</button>}
       {merged?.status==='merged'&&<button type="button" className="outline-btn tr-undo" disabled={writing||isDirty} onClick={e=>{if(e.detail<2)void replace()}}><RotateCcw aria-hidden="true"/>{t('撤销替换','Undo replacement')}</button>}
     </>}
    </>}
   </footer>
  </>}
 </dialog>
}
