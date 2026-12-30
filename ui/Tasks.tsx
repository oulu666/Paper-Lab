import {expertText} from '../core/guideText.mjs'
import {useEffect,useMemo,useRef,useState} from 'react'
import {Archive,ArrowLeft,ArrowRight,BookOpen,Check,ChevronRight,CircleStop,Cloud,FileText,GitBranch,History,Inbox,ListChecks,LoaderCircle,MessageCircle,Monitor,Paperclip,Pencil,Plus,RefreshCw,RotateCcw,Scan,SearchCheck,SendHorizontal,Settings2,SquarePen,TextSelect,Undo2,Users,X} from 'lucide-react'
import {PanelHeader,Empty,Anchor,RefreshJobs,ProviderPicker,Status,ToolTab,useStudio,symbols,jobSource} from './shared'
import {dimensions,experts,providers,failedProofDimensions,gptModel,modelWaitMinutes} from '../core/guides.mjs'
import {manuscriptScope,bibliographyRanges,dataSampleFiles} from '../core/dataScope.mjs'
import type {Job,Dim} from './types'
import {activeJob,timeStr} from './types'
import {readReference} from './pdf'
import {MathText,LiveFormula,FormulaToggle} from './MathText'
import {t,language,dimensionName,dimensionDescription,expertName,stageText} from './locale'
import './tasks.css'

const join=(parts:string[])=>parts.filter(Boolean).join(t('、',', '))
const jobTitle=(j:Job)=>j.type==='proof'&&j.dim&&(!j.title||dimensions.some(d=>d.id===j.dim&&d.name===j.title))?dimensionName(j.dim):j.title
const round=(n:number)=>t(`第 ${n} 轮`,`Turn ${n}`)
const stopped=(j:Job)=>j.status==='failed'||j.status==='cancelled'
const answer=(j:Job)=>j.status==='done'&&j.summary?j.summary:stageText(j.summary||j.stage||'')
const taskDate=(ms:number)=>new Date(ms).toLocaleString(language()==='zh'?'zh-CN':'en-GB',{dateStyle:'medium',timeStyle:'short'})

export function useModelIssue(){
 const {project,provider,models,model}=useStudio()
 if(provider==='ollama'){
   if(!models.length)return t('请启动本机 Ollama，安装一个本地模型，再点“重新检测”。可在终端运行 ollama list 核对模型。','Start Ollama, install a local model and check again. Run ollama list in a terminal to see installed models.')
   if(model&&!models.includes(model))return t('未找到所选模型。请在上方选择已安装的模型，或启动相应服务后重新检测。','This model is unavailable. Choose an installed model above or start its service and check again.')
 }else if(provider==='agy'){
   if(!project.available.agy)return t('请在本机安装并登录 Antigravity，确认终端能运行 agy，再重新检测。','Install Antigravity and sign in. Check that agy runs in a terminal, then check again.')
 }else{
   if(!project.available[provider]||project.codexAuth==='missing')return t('请在本机安装 Codex 命令行，在终端运行 codex login 完成登录，再点“重新检测”。','Install the Codex CLI on this computer. Run codex login in a terminal, sign in and check again.')
   if(project.codexAuth==='signed-out')return t('请在本机终端运行 codex login，完成登录后重新检测。','Run codex login in a terminal on this computer, then check again.')
   if(provider==='gpt'){
     try{gptModel(model)}catch{return t('请填写以 gpt- 开头的有效模型 ID，或留空使用默认模型。','Enter a valid model ID starting with gpt- or clear the field for the default.')}
   }
 }
 return ''
}

function ModelHelp({issue}:{issue:string}){
 const {probe,openModal,setPanel}=useStudio()
 const [busy,setBusy]=useState(false)
 async function refresh(){
   setBusy(true)
   try{await probe()}finally{setBusy(false)}
 }
 return <section className="task-help">
   <b>{t('先配置模型','Set up a model')}</b>
   <p>{issue}</p>
   <div className="row">
     <button className="blue" onClick={()=>openModal('models')}><Settings2/>{t('模型设置','Model settings')}</button>
     <button onClick={()=>void refresh()} disabled={busy}><RefreshCw className={busy?'spin':''}/>{busy?t('检测中','Checking…'):t('重新检测','Check again')}</button>
   </div>
   <button className="blue task-offline" onClick={()=>setPanel('health')}>{t('无需模型，先做本机文稿体检','Run local checks without a model')}<ArrowRight/></button>
 </section>
}

function useScope(dims?:string[],attached=false){
 const {project,files,settings,provider,selection,prior,pages,build,compiling,dirty}=useStudio()
 const proof=dims!==undefined
 const sel=proof?null:selection
 const source=files||project.files,entry=project.entry
 const scope=useMemo(()=>sel?null:manuscriptScope(source,entry),[sel,source,entry])
 const cite=!!dims?.includes('cite')
 const libraries=useMemo(()=>{
   const files=new Set<string>()
   if(scope&&cite)for(const record of bibliographyRanges(source,scope))files.add(record.file)
   return [...files]
 },[scope,cite,source])
 const names:string[]=sel?[sel.file]:[...(scope?.sources.keys()||[]),...libraries]
 const includeData=settings.sendData&&(!proof||dims.includes('data'))
 const samples:string[]=useMemo(()=>includeData&&scope?dataSampleFiles(source,entry,scope):[],[source,entry,scope,includeData])
 const drafts=[...names,...samples].some(f=>dirty&&Object.hasOwn(dirty,f))
 const remote=provider!=='ollama'
 const destination=provider==='gpt'?t('GPT（通过本机 Codex）','GPT via Codex'):providers[provider]
 const context=sel?
   sel.kind==='box'?t('框选区域对应的源码行','source lines mapped to the PDF region'):
   sel.kind==='text'?t('所选 PDF 文字及对应源码片段','selected PDF text and matching source'):
   t('选中的源码','selected source'):
   t('主文档和引用章节的源码','source of the main document and included sections')
 const parts=[context,t('审阅视角','reviewer profile')]
 if(!sel)parts.push(t('术语表','glossary'))
 if(proof){
   parts.push(t('对应指南','guides for the selected checks'))
   if(build?.ok&&!build.stale&&!compiling&&pages?.some(Boolean))parts.push(t('当前 PDF 文字摘录','text from the current PDF'))
   if(dims.includes('layout')&&!build?.stale&&build?.diagnostics?.some(d=>scope?.sources.has(d.file)&&d.line>0))parts.push(t('排版检查用的编译诊断摘要','compile diagnostics for layout'))
   if(libraries.length)parts.push(t('引用检查用的已引文献条目','cited entries for reference checks'))
   if(attached)parts.push(t('所附参照文献的文字摘录','extracts from the attached reference'))
 }else{
   parts.unshift(t('修改要求','your instructions'))
   if(sel?.imageData&&settings.sendImage)parts.push(remote?t('选区截图','selection screenshot'):t('选区截图（模型支持时）','selection screenshot if supported'))
   if(prior&&project.jobs.some(j=>j.id===prior&&j.provider!=='local'))parts.push(t('上一轮要求、摘要和建议摘录','excerpts from the previous request, summary and suggestions'))
 }
 if(samples.length)parts.push(t(`${samples.length} 份 CSV / TSV 摘录`,`extracts from ${samples.length} CSV / TSV file${samples.length===1?'':'s'}`))
 const note=[
   drafts?t('含未保存的编辑。','Includes unsaved edits.'):'',
   sel?.imageData&&!settings.sendImage?t('截图未附加。','Screenshot excluded.'):'',
   !sel&&!samples.length?t('未附加 CSV / TSV 摘录。','No CSV / TSV extracts.'):''
 ].filter(Boolean).join(' ')
 return {remote,destination,names,samples,description:language()==='en'?new Intl.ListFormat('en').format(parts):join(parts),note}
}

function Scope({info,count=1}:{info:ReturnType<typeof useScope>;count?:number}){
 const {remote,destination,names,samples,description,note}=info
 const {openModal}=useStudio()
 return <section className="task-scope">
   <div className="row">
     {remote?<Cloud/>:<Monitor/>}
     <b className="flex">{remote?t('联网发送给 ','Send to '):t('本机处理 · ','On this device · ')}{destination}</b>
     <span>{t(`${count} 次调用`,`${count} request${count===1?'':'s'}`)}</span>
   </div>
   {count?<><p>{t('','Includes ')}{description}{t('。','.')} {note}</p>
     <details>
       <summary>{t('查看涉及的文件','View files in scope')}</summary>
       <ul>{[...names,...samples].map(f=><li key={f}><code>{f}</code></li>)}</ul>
       {samples.length>0&&<p>{t('最多 4 份数据文件，每份最多 '+(remote?'5,000':'1,166')+' 个字符。','Up to four data files, '+(remote?'5,000':'1,166')+' characters per file.')}</p>}
       <p>{t('长文和附件可能截取部分内容。','Long documents and attachments may be truncated.')}</p>
       <button className="blue" onClick={()=>openModal('models')}>{t('模型与隐私设置','Model and privacy settings')}<ArrowRight/></button>
     </details></>:<p>{t('请至少选择一项校对内容。','Select at least one check.')}</p>}
 </section>
}

function ProofScope({dims,attached}:{dims:string[];attached:boolean}){
 const info=useScope(dims,attached)
 return <Scope info={info} count={dims.length}/>
}

function JobProgress({job}:{job:Job}){
 const {project}=useStudio()
 const queued=project.jobs.filter(j=>j.status==='queued')
 if(job.status==='queued'){
   const ahead=queued.findIndex(j=>j.id===job.id)
   return <div className="task-progress" role="status"><b>{stageText(job.stage)||t('已排队','Queued')}</b>
     <p>{ahead>0?t(`前面还有 ${ahead} 个任务，轮到后自动开始。`,`${ahead} ahead in the queue. This task will start automatically.`):t('下一个空位将分配给此任务。','This task is next in the queue.')}</p></div>
 }
 return <div className="task-progress" role="status">
   <b><LoaderCircle className="spin"/>{stageText(job.stage)||t('运行中','Running')}</b>
   <p>{t(`单项最多等待 ${modelWaitMinutes(job.provider,job.effort)} 分钟。可继续编辑，完成后再审阅建议。`,`Up to ${modelWaitMinutes(job.provider,job.effort)} minutes per request. You can keep editing and review the suggestions later.`)}</p>
 </div>
}

function Thread({job,back,retryProof}:{job:Job;back:()=>void;retryProof?:(dim:string)=>void}){
 const {run,project,reviewJob,startRevision,settings,notice,prompt,selection,prior,toast}=useStudio()
 const [image,setImage]=useState<string|null>(job.hasImage?null:'')
 const changes=project.items.filter(i=>i.jobId===job.id||job.ids?.includes(i.id))
 const ancestors:Job[]=[]
 let j=job
 while(j.priorId&&ancestors.length<12){
   const previous=project.jobs.find(p=>p.id===j.priorId)
   if(!previous||ancestors.includes(previous)||previous===job)break
   ancestors.unshift(previous);j=previous
 }
 useEffect(()=>{
   if(!job.hasImage)return
   let current=true
   void run('jobImage',{id:job.id}).then(r=>{if(current)setImage(r||'')})
   return ()=>{current=false}
 },[job.id,job.hasImage])
 const proof=job.type==='proof'
 const canRetry=stopped(job)&&job.provider!=='local'&&(!proof||!!job.dim&&retryProof)
 const busy=proof&&project.jobs.some(j=>j.type==='proof'&&j.dim===job.dim&&activeJob(j))
 const disabledBlind=job.dim==='blind'&&!settings.blind
 async function compose(retry=false){
   if(image===null)return
   if((prompt?.trim()||selection||prior)&&!(await notice(t('继续会替换尚未发送的修改要求和选区。是否继续？','This will replace your unsent revision draft and selection. Continue?'))))return
   const restored=startRevision(job.selection?{...job.selection,imageData:image}:null,retry?job.priorId||'':job.id,retry?job.prompt:'')
   if(retry&&restored!==false)toast(t('已恢复修改要求。请核对选区和当前模型后再发送。','Draft restored. Check the selection and current model before sending.'))
 }
 async function toggleArchive(){
   if(await run('jobAction',{id:job.id,action:job.archived?'restore':'archive'}))back()
 }
 return <div className="panel-scroll padded thread task-pane">
   <div className="row task-row"><button onClick={back}><ArrowLeft/>{proof?t('校对记录','Check history'):t('全部对话','Conversations')}</button><div className="flex"/><Status job={job}/></div>
   <h3><em>#{job.num}</em> <MathText text={jobTitle(job)}/></h3>
   <div className="sub">{jobSource(job)} · {taskDate(job.created)} · {round(job.turn)}</div>
   {job.selection&&<Anchor source={job.selection}/>}
   {image&&<img className="selection-image" src={image} alt={t('本次修订的 PDF 选区','PDF selection for this revision')}/>}
   {job.hasImage&&image===''&&<p className="tip">{t('原截图已不可用。需要附图时，请重新框选。','The saved screenshot is unavailable. Select the PDF region again to include it.')}</p>}
   {job.selection?.text&&<blockquote><MathText text={job.selection.text}/></blockquote>}
   {ancestors.map(p=><details key={p.id}><summary>{round(p.turn)} · <MathText text={jobTitle(p)} compact/></summary><p><MathText text={answer(p)}/></p></details>)}
   {job.prompt&&<div className="request"><MathText text={job.prompt}/></div>}
   {job.referenceName&&<small>{t('参照文献','Reference')} · {job.referenceName}</small>}
   <div className="answer">{activeJob(job)?<JobProgress job={job}/>:<MathText text={answer(job)}/>}</div>
   {canRetry&&<div className="task-retry">
     {busy?<p>{t('相同维度已有任务在进行中。','This check is already queued or running.')}</p>:disabledBlind?
       <p>{t('请先在项目设置中启用双盲检查。','Enable anonymity checks in project settings first.')}</p>:<>
       <p>{proof?t('将使用当前稿件与模型。如有参照文献，请重新添加。','Uses the current draft and model. Reattach any reference before submitting.'):t('恢复原要求后可编辑，确认后才发送。','Review or edit the restored request before sending.')}</p>
       <button className="blue" disabled={image===null} onClick={()=>proof?retryProof?.(job.dim!):void compose(true)}><RotateCcw/>{proof?t('重新选择此项','Select this check again'):t('恢复修改要求','Restore request')}</button>
     </>}
   </div>}
   {changes.length>0&&<button className="primary full-btn" onClick={()=>reviewJob(job.id)}><ListChecks/>{t(`查看 ${changes.length} 条建议`,`Review ${changes.length} suggestion${changes.length===1?'':'s'}`)}<ArrowRight/></button>}
   <div className="actions spread task-row">
     {activeJob(job)?<button className="danger" onClick={()=>void run('jobAction',{id:job.id,action:'cancel'})}><CircleStop/>{t('取消任务','Cancel task')}</button>:<>
       <button onClick={()=>void toggleArchive()}>{job.archived?<Undo2/>:<Archive/>}{job.archived?t('移出归档','Unarchive'):t('归档','Archive')}</button>
       <button className="outline-btn" disabled={image===null} onClick={()=>void compose()}><MessageCircle/>{t('继续对话','Follow up')}</button>
     </>}
   </div>
 </div>
}

function JobList({jobs,archive,setArchive,proof=false}:{jobs:Job[];archive:boolean;setArchive:(v:boolean)=>void;proof?:boolean}){
 const {setJobId,run,reviewJob,project}=useStudio()
 const listed=jobs.filter(j=>!!j.archived===archive).reverse().sort((a,b)=>Number(activeJob(b))-Number(activeJob(a)))
 const running=listed.filter(j=>j.status==='running').length,queued=listed.filter(j=>j.status==='queued').length
 return <>
   <div className="row subnav task-row"><div className="segments">
     <ToolTab active={!archive} onClick={()=>setArchive(false)}>{proof?t('全部记录','All checks'):t('全部对话','Conversations')}</ToolTab>
     <ToolTab active={archive} onClick={()=>setArchive(true)}>{t('已归档','Archived')}</ToolTab>
   </div><div className="flex"/><span className="sub" role="status">{running+queued?
     [running?t(`${running} 个运行中`,`${running} running`):'',queued?t(`${queued} 个排队`,`${queued} queued`):''].filter(Boolean).join(' · '):
     t(`${listed.length} 个任务`,`${listed.length} task${listed.length===1?'':'s'}`)}</span></div>
   {listed.length?listed.map(j=>{
     const count=project.items.filter(i=>(i.jobId===j.id||j.ids?.includes(i.id))&&i.status==='pending').length
     const details=activeJob(j)?stageText(j.stage):stopped(j)?answer(j):[jobSource(j),round(j.turn)].join(' · ')
     return <article key={j.id} className="job">
       <button className="job-main" onClick={()=>setJobId(j.id)}>
         <div className="row"><em>#{j.num}</em><b className="ellip flex" title={jobTitle(j)}><MathText text={jobTitle(j)} compact/></b><Status job={j}/></div>
         <div className="row sub"><span className="ellip flex" title={details}>{details}</span><time title={taskDate(j.created)}>{timeStr(j.created)}</time><ChevronRight/></div>
       </button>
       {(!!count||activeJob(j)||stopped(j))&&<div className="job-extra">
         {!!count&&<button className="blue" onClick={()=>reviewJob(j.id)}>{t(`查看 ${count} 处修改`,`Review ${count} change${count===1?'':'s'}`)}<ArrowRight/></button>}
         {activeJob(j)&&<button className="danger" onClick={()=>void run('jobAction',{id:j.id,action:'cancel'})}>{t('取消','Cancel')}</button>}
         {stopped(j)&&<button className="blue" onClick={()=>setJobId(j.id)}>{t('查看详情','View details')}<ArrowRight/></button>}
       </div>}
     </article>
   }):<Empty icon={Inbox} title={archive?t('暂时没有归档','No archived tasks'):proof?t('暂无校对记录','No checks yet'):t('暂无修订记录','No revisions yet')}>
     <p>{archive?t('打开已完成的任务即可归档或恢复。','Open a finished task to archive or restore it.'):t('提交后可在这里查看进度、取消任务或打开建议。','After submitting, track progress, cancel tasks or open suggestions here.')}</p>
   </Empty>}
 </>
}

function Composer({onSent}:{onSent:()=>void}){
 const {selection,setSelection,prior,setPrior,project,settings,dirty,prompt,setPrompt,provider,model,effort,run,notice,build,files}=useStudio()
 const [sending,setSending]=useState(false)
 const box=selection?.box
 const input=useRef<HTMLTextAreaElement>(null)
 const prev=project.jobs.find(j=>j.id===prior)
 const issue=useModelIssue()
 const info=useScope()
 const changed=selection?.kind==='source'&&selection.from!=null&&selection.text?
   (files||project.files)[selection.file]?.slice(selection.from,selection.from+selection.text.length)!==selection.text:
   !!box&&(!!build?.stale||!!selection?.fingerprint&&selection.fingerprint!==build?.fingerprint)
 const tooLong=prompt.trim().length>8000
 const blocked=!!issue||changed||tooLong||!prompt.trim()||sending
 const examples=[
   [t('核对摘要数字','Check numbers'),t('核对摘要与正文、表格中的数字，列出不一致之处和依据。','Compare numbers in the abstract, main text and tables. Identify discrepancies and cite the evidence.')],
   [t('补全图注','Improve captions'),t('核对图注，补充正文明确说明的符号和单位。','Check the caption and explain symbols and units supported by the text.')],
   [t('精简表达','Make concise'),t('精简表达，保留原意、公式、数值和引用。','Make the writing more concise while preserving meaning, formulas, numbers and citations.')]
 ]
 async function submit(){
   if(blocked)return
   setSending(true)
   try{
     if(info.remote){
       const data=info.samples.length?t(`数据文件包括 ${join(info.samples)}。`,`Data files include ${join(info.samples)}. `):''
       const message=t(`将通过网络向 ${info.destination} 发送${info.description}。${data}${info.note}本次调用可能消耗账号额度。建议需经你确认后才会合入。`,
         `This request sends ${info.description} to ${info.destination} over the network. ${data}${info.note} It may use your account quota. You decide which suggestions to apply.`)
       if(!await notice(message))return
     }
     const {imageData,...where}=selection||{}
     const id=await run('job',{type:'revision',provider,model,effort,prompt,priorId:prior,selection:selection?where:null,image:settings.sendImage?imageData:undefined,drafts:dirty})
     if(id){setPrompt('');setPrior('');setSelection(null);onSent()}
   }finally{setSending(false)}
 }
 return <div className="composer">
   {prev&&<div className="reply-to"><History/>{t('接续','Follow up on')} #{prev.num} · <span className="ellip"><MathText text={jobTitle(prev)} compact/></span><div className="flex"/><button className="icon" disabled={sending} title={t('移除上一轮对话','Remove previous turn')} onClick={()=>setPrior('')}><X/></button></div>}
   {selection?<div className="sel-info">
     <div className="row">{box?<Scan/>:<TextSelect/>}<b>{box?t(`PDF 第 ${box.page} 页`,`PDF page ${box.page}`):t('源码选区','Source selection')}</b><div className="flex"/><Anchor source={selection}/><button className="icon" title={t('移除选区，改为修订全文','Remove selection and revise the whole paper')} disabled={sending} onClick={()=>setSelection(null)}><X/></button></div>
     {selection.imageData&&<img src={selection.imageData} className="selection-image" alt={t('高分辨率选区预览','Selection preview')}/>}
     {selection.text&&<blockquote><MathText text={selection.text}/></blockquote>}
     {changed&&<p role="alert">{t('稿件已变动，请在最新源码或 PDF 中重新选择。','The draft has changed. Select the passage again in the current source or PDF.')}</p>}
   </div>:<p className="tip select-hint"><Scan/><span>{t('当前修订全文。选中源码或 PDF 文字可限定范围，按住 Shift 拖动可框选图表。','Revising the whole paper. Select text in the editor or PDF to narrow the scope, or Shift-drag over a figure or table.')}</span></p>}
   <textarea ref={input} autoFocus={!!selection||!!prior} placeholder={t('例如，精简方法段，保留公式、引用和技术含义','For example, shorten the methods section while preserving equations, meaning and citations.')}
     value={prompt} readOnly={sending} onChange={e=>setPrompt(e.target.value)}
     onKeyDown={e=>{if(e.key==='Enter'&&(e.ctrlKey||e.metaKey)&&!e.nativeEvent.isComposing&&!e.repeat){e.preventDefault();void submit()}}}
     rows={4} aria-label={t('修改要求','Revision request')} aria-invalid={tooLong}/>
   {tooLong&&<p className="tip danger" role="alert">{t('要求超过 8,000 个字符，请精简后发送。','Shorten the request to 8,000 characters or fewer.')}</p>}
   <LiveFormula text={prompt}/>
   <div className="suggest">{examples.map(([name,value])=><button key={name} title={value} disabled={sending} onClick={()=>{setPrompt(prompt.trim()?prompt.trimEnd()+'\n'+value:value);input.current?.focus()}}>{name}</button>)}</div>
   <ProviderPicker compact/>
   {issue&&<ModelHelp issue={issue}/>}
   <Scope info={info}/>
   <div className="row task-row task-submit"><span className="sub">{t('Ctrl + Enter 发送','Ctrl + Enter to send')}</span><div className="flex"/>
     <button className="primary" disabled={blocked} onClick={()=>void submit()}>{sending?<LoaderCircle className="spin"/>:<SendHorizontal/>}{sending?t('提交中','Submitting…'):t('发给 ','Send to ')+providers[provider]}</button>
   </div>
 </div>
}

function NewTask({proof=false,onClick}:{proof?:boolean;onClick:()=>void}){
 const title=proof?t('新建校对','New check'):t('新建修订','New revision')
 return <button className="small-primary task-new" title={title} aria-label={title} onClick={onClick}><Plus/><span>{title}</span>{language()==='en'&&<span className="task-new-compact" aria-hidden="true">New</span>}</button>
}

export function Revision(){
 const {project,jobId,setJobId,startRevision,selection,prior,prompt,notice}=useStudio()
 const jobs=project.jobs.filter(j=>j.type==='revision')
 const [compose,setCompose]=useState(!jobs.length||!!selection||!!prior||!!prompt)
 const [archive,setArchive]=useState(false)
 const [focusRequest,setFocusRequest]=useState(0)
 const scroll=useRef<HTMLDivElement>(null)
 const job=project.jobs.find(j=>j.id===jobId)
 useEffect(()=>{if(!jobId&&(selection||prior||prompt)){setCompose(true);scroll.current?.scrollTo(0,0)}},[selection,prior,jobId])
 useEffect(()=>{
   if(!focusRequest)return
   scroll.current?.scrollTo(0,0)
   scroll.current?.querySelector('textarea')?.focus({preventScroll:true})
 },[focusRequest])
 function showComposer(){
   setCompose(true);setFocusRequest(n=>n+1)
 }
 async function create(){
   if((prompt.trim()||selection||prior)&&!(await notice(t('新建修订会清空当前修改要求和选区。是否继续？','Starting a new revision will clear your unsent request and selection. Continue?'))))return
   startRevision();setArchive(false);showComposer()
 }
 return <><PanelHeader icon={GitBranch} title={t('修订','Revise')}><FormulaToggle/><NewTask onClick={()=>void create()}/><RefreshJobs/></PanelHeader>
   {job?<Thread key={job.id} job={job} back={()=>setJobId('')}/>:<div className="panel-scroll padded task-pane" ref={scroll}>
     <div className="row task-row"><h3>{compose?t('修改要求','Revision request'):t('并行修订','Revisions')}</h3><div className="flex"/><button className="blue" aria-expanded={compose} onClick={()=>compose?setCompose(false):showComposer()}>{compose?t('收起','Collapse'):<><SquarePen/>{t('输入修改要求','Write a request')}</>}</button></div>
     {compose?<Composer onSent={()=>{setArchive(false);setCompose(false);scroll.current?.scrollTo(0,0)}}/>:<p className="tip">{t('每次修订都是独立任务，可同时进行。完成后到审阅面板逐条合入建议。','Revisions can run in parallel. Open Review to apply suggestions one at a time.')}</p>}
     <JobList jobs={jobs} archive={archive} setArchive={setArchive}/>
   </div>}
 </>
}

export function Proof(){
 const {project,settings,jobId,setJobId,openModal,check,setGuide,report,toast}=useStudio()
 const jobs=project.jobs.filter(j=>j.type==='proof')
 const job=jobs.find(j=>j.id===jobId)
 const running=jobs.filter(activeJob)
 const [view,setView]=useState<'new'|'guides'|'history'>(running.length?'history':'new')
 const [archive,setArchive]=useState(false)
 const expert=experts.find(e=>e.id===settings.expert)||experts[0]
 const [dims,setDims]=useState<string[]>(()=>expert.dims.filter(x=>x!=='blind'||settings.blind))
 const [reference,setReference]=useState<{name:string;text:string}>()
 const [loading,setLoading]=useState(false)
 const [submitting,setSubmitting]=useState(false)
 const scroll=useRef<HTMLDivElement>(null)
 const input=useRef<HTMLInputElement>(null)
 const issue=useModelIssue()
 useEffect(()=>{setDims(expert.dims.filter(d=>settings.blind||d!=='blind'))},[expert,settings.blind])
 useEffect(()=>{scroll.current?.scrollTo(0,0)},[view])
 function guide(id:string){setGuide(id);openModal('guide')}
 async function attach(f?:File){
   if(!f)return
   setLoading(true)
   try{
     const text=await readReference(f)
     if(!text.trim())throw Error(t('参照文献没有可读文字，请换一个文件。','The reference contains no readable text. Choose another file.'))
     setReference({name:f.name,text})
   }catch(e){report(e)}finally{setLoading(false)}
 }
 const failed=failedProofDimensions(jobs,settings.blind)
 function selectAgain(selected:string[],failedOnly=false){
   if(submitting||loading||!selected.length)return
   setJobId('');setDims(selected);setReference(undefined);setView('new')
   scroll.current?.scrollTo(0,0)
   toast((failedOnly?t(`已选 ${selected.length} 个失败维度。`,`Selected ${selected.length} failed check${selected.length===1?'':'s'}. `):'')+t('请核对当前稿件，需要时重新添加参照文献。','Review the current draft and reattach any reference.'))
 }
 async function submit(){
   if(loading||submitting||!dims.length||issue)return
   setSubmitting(true)
   try{if(await check(dims,reference)){setArchive(false);setView('history')}}finally{setSubmitting(false)}
 }
 const all=dimensions.filter(d=>settings.blind||d.id!=='blind').map(d=>d.id)
 const duplicates=running.filter(j=>j.dim&&dims.includes(j.dim))
 return <><PanelHeader icon={SearchCheck} title={t('校对','Proofread')}><FormulaToggle/><NewTask proof onClick={()=>{setJobId('');setView('new');scroll.current?.scrollTo(0,0)}}/><RefreshJobs/></PanelHeader>
   {job?<Thread key={job.id} job={job} back={()=>{setJobId('');setView('history')}} retryProof={dim=>selectAgain([dim])}/>:<>
   <nav className="nav-tabs task-tabs" aria-label={t('校对面板','Proofreading')}>
     <ToolTab active={view==='new'} onClick={()=>setView('new')}>{t('六维校对','Checks')}</ToolTab>
     <ToolTab active={view==='guides'} onClick={()=>setView('guides')}>{t('指南','Guides')}</ToolTab>
     <ToolTab active={view==='history'} n={running.length||undefined} onClick={()=>setView('history')}>{t('校对记录','History')}</ToolTab>
   </nav>
   <div className="panel-scroll padded task-pane" ref={scroll}>
   {view!=='guides'&&failed.length>0&&<div className="retry-proof">
     <span>{t(`${failed.length} 项校对失败`,`${failed.length} failed`)} · {join(failed.map(dimensionName))}</span>
     <button className="blue" disabled={loading||submitting} onClick={()=>selectAgain(failed,true)}>{t('只选失败项','Select failed only')}</button>
   </div>}
   {view==='new'?<>
     <div className="row task-row"><h3>{t('选择维度','Choose checks')}</h3><div className="flex"/><button onClick={()=>setDims(dims.length===all.length?[]:all)} className="blue">{dims.length===all.length?t('取消全选','Clear all'):t('全选','Select all')}</button></div>
     <p className="task-intro">{t('每项单独调用一次模型。完成后到审阅面板逐条确认建议。','Each check uses one model request. Open Review to decide which suggestions to apply.')}</p>
     <div className="dimension-grid">{dimensions.map(d=>{
       const checked=dims.includes(d.id),Icon=symbols[d.id as Dim]
       const disabled=d.id==='blind'&&!settings.blind
       return <button key={d.id} className={checked?'checked':''} aria-pressed={checked} disabled={disabled}
         title={disabled?t('可在设置中启用双盲检查','Enable anonymity checks in settings'):dimensionDescription(d.id)}
         onClick={()=>setDims(checked?dims.filter(id=>id!==d.id):[...dims,d.id])}>
         <Icon/><span>{dimensionName(d.id)}</span>{checked&&<Check/>}
       </button>
     })}</div>
     <button className="expert-picker" onClick={()=>openModal('experts')}><Users/><div className="flex"><strong>{expertName(expert.id)}</strong><div className="sub">{t('审阅视角','Reviewer profile')} · {expert.id==='general'?t('通用','General'):expertText(expert,language()).venue}</div></div><ChevronRight/></button>
     <button className="sub-link" onClick={()=>setView('guides')}><BookOpen/>{t('项目术语表与校对指南','Project glossary and guides')}<ChevronRight/></button>
     <ProviderPicker/>
     {issue&&<ModelHelp issue={issue}/>}
     <input ref={input} hidden type="file" accept=".txt,.tex,.md,.bib,.pdf" onChange={e=>{void attach(e.target.files?.[0]);e.target.value=''}}/>
     {reference?<div className="row reference"><FileText/><span className="ellip flex" title={reference.name}>{reference.name}</span><button className="icon" title={t('移除参照文献','Remove reference')} onClick={()=>setReference(undefined)}><X/></button></div>:
       <button className="sub-link" onClick={()=>input.current?.click()} disabled={loading}><Paperclip/>{loading?t('读取文献中…','Reading reference…'):t('自选参照文献','Attach a reference')}<span className="sub">{t('PDF / 文本','PDF / text')}</span></button>}
     <ProofScope dims={dims} attached={!!reference}/>
     {!!duplicates.length&&<p className="tip">{t('部分所选维度仍在运行。重新提交会创建新任务。','Some selected checks are still in progress. Submitting again will create new tasks.')}</p>}
   </>:view==='guides'?<>
     <div className="row task-row"><h3>{t('本项目术语表','Project glossary')}</h3><div className="flex"/><button className="blue" onClick={()=>guide('glossary')}><Pencil/>{t('编辑','Edit')}</button></div>
     <p className="tip">{t('记录术语替换和项目禁用词。本机体检会自动读取这些规则。','List preferred terms and words to avoid. Local checks read these rules automatically.')}</p>
     <div className="guide-list">{dimensions.map(d=>{
       const Icon=symbols[d.id as Dim]
       return <button onClick={()=>guide(d.id)} key={d.id}><Icon/><div className="flex"><b>{dimensionName(d.id)}</b><p>{settings.guides[d.id]===d.guide?t('内置指南','Built-in guide'):t('项目自定义','Custom guide')}</p></div><Pencil/></button>
     })}</div>
     <p className="tip">{t('Markdown 指南随项目保存，校对时会发送对应指南。本机体检可检查编译、引用和术语。','Each check sends its Markdown guide saved in this project. Local checks cover compilation, citations and terminology.')}</p>
   </>:<JobList jobs={jobs} archive={archive} setArchive={setArchive} proof/>}
   </div>
   {view==='new'&&<div className="bottom-actions task-footer"><small>{t(`已选 ${dims.length} / ${all.length} 维`,`${dims.length} of ${all.length} selected`)}</small><div className="flex"/>
     {issue?<button className="primary" onClick={()=>openModal('models')}><Settings2/>{t('配置模型','Set up model')}</button>:
       <button disabled={!dims.length||loading||submitting} className="primary" onClick={()=>void submit()}><SearchCheck/>{submitting?t('提交中','Submitting…'):t('开始校对','Start checks')}</button>}
   </div>}
   </>}
 </>
}
