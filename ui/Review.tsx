import {createContext,memo,useCallback,useContext,useDeferredValue,useEffect,useLayoutEffect,useMemo,useRef,useState,useSyncExternalStore} from 'react'
import {ArrowUpRight,BookCheck,Check,ChevronDown,ChevronRight,ClipboardCheck,Download,FileClock,FileWarning,GitMerge,History,Inbox,ListChecks,LocateFixed,MessageSquare,PencilLine,RotateCcw,Search,SearchCheck,SearchX,Undo2,X,FolderOpen,TerminalSquare,FileCheck2,Quote,SpellCheck2,TextSelect,RefreshCw} from 'lucide-react'
import {PanelHeader,Empty,Anchor,Diff,Tier,RefreshJobs,ToolTab,useStudio,dimName,suggestionSource,jobSource,codexStatus,modelIssue,providerName,detectedLocalModels,localEndpoint} from './shared'
import {MathText,LiveFormula,FormulaToggle} from './MathText'
import {preflight} from '../core/local.mjs'
import {defaultDSH,defaultGPT} from '../core/guides.mjs'
import {label,timeStr} from './types'
import type {Item,Job,Build,Source} from './types'
import {t,stageText,tierLabel,language,watchPreferences} from './locale'
import './review.css'

const stateLabel=(status:Item['status'])=>({
  pending:t('待审阅','Pending'),ignored:t('已忽略','Ignored'),merged:t('已合入','Merged'),conflict:t('原文冲突','Conflict')
})[status]
const dateLabel=(at:number)=>new Date(at).toLocaleString(t('zh-CN','en-US'))
type ReviewDraft=Pick<Item,'oldText'|'newText'>&{value:string}
const Drafts=createContext<Map<string,ReviewDraft>|null>(null)

function Detail({item}:{item:Item}){
  const {revise,highlight,jump,startRevision,project,run,showTranslation}=useStudio()
  const translated=project.jobs.some(j=>j.id===item.jobId&&j.type==='translation')
  const drafts=useContext(Drafts)!
  const [draft,setDraft]=useState(()=>drafts.get(item.id))
  const [focusEditor,setFocusEditor]=useState(false)
  const [busy,setBusy]=useState(false)
  const merging=item.status==='merged'
  const pending=item.status==='pending'
  const edit=pending&&!!draft&&draft.oldText===item.oldText&&draft.newText===item.newText
  const value=draft?.value??''
  // 搜索暂时隐藏卡片时保留手动编辑 原建议变更后舍弃过期草稿
  useEffect(()=>{
    if(draft&&!edit){drafts.delete(item.id);setDraft(undefined)}
  },[draft,edit,drafts,item.id])
  function startEdit(){
    setFocusEditor(true)
    setDraft({oldText:item.oldText,newText:item.newText,value:item.newText??item.oldText})
  }
  function changeEdit(value:string){
    const next={oldText:item.oldText,newText:item.newText,value}
    drafts.set(item.id,next)
    setDraft(next)
  }
  function cancelEdit(){
    drafts.delete(item.id)
    setDraft(undefined)
  }
  const source={file:item.file,line:item.line,needle:(merging?item.newText:item.oldText)||undefined}
  async function doAction(op:string,v?:string){
    if(busy)return
    setBusy(true)
    try{await revise(item,op,v)}finally{setBusy(false)}
  }
  return <div className="review-detail">
    <div className="source-name"><span>{t('来源','Source')}</span>{suggestionSource(item,project.jobs)}</div>
    <p className="reason"><MathText text={item.why}/></p>
    {item.evidence&&<div className="evidence"><div className="row"><span className="tiny-head">{t('核对依据','Evidence')}</span><div className="flex"/>
      {item.links?.map((l,i)=><button key={i} onClick={()=>jump(l,l.needle?'pdf':'source')}><MathText text={l.title} compact/><ArrowUpRight/></button>)}</div>
      <div className="pl-evidence"><MathText text={item.evidence}/></div></div>}
    <div className="diff-label"><span>{item.newText==null&&!edit?t('原文片段','Original text'):t('修改对比','Changes')}</span><div className="flex"/>{pending&&!edit&&<button onClick={startEdit}><PencilLine/>{t('编辑','Edit')}</button>}</div>
    {edit?<div className="edit-diff">
      <div className="before-edit"><MathText text={item.oldText}/></div>
      <textarea autoFocus={focusEditor} aria-label={t('编辑替换内容','Edit replacement text')} rows={4} value={value} onChange={e=>changeEdit(e.target.value)}/>
      <LiveFormula text={value}/>
      <div className="actions"><button onClick={cancelEdit}>{t('取消','Cancel')}</button><button className="primary" disabled={value===item.oldText||value===item.newText||busy} onClick={()=>void doAction('edit',value)}>{t('保存建议','Save suggestion')}</button></div>
    </div>:<Diff item={item}/>}
    {item.newText==null&&!edit&&<p className="tip">{t('本条需要人工确认，可以编辑建议或发起对话。','This needs your input. Edit the suggestion or discuss it in chat.')}</p>}
    {item.status==='conflict'&&<p className="warning">{t('原文已改变，本条不会自动覆盖其他修改。请查看源码并重新校对。','The source has changed. Review the current text and run the check again to avoid overwriting edits.')}</p>}
    <div className="trace">
      <Anchor source={source}/><div className="flex"/>
      <button className="blue" title={t('在 PDF 中定位','Locate in PDF')} onClick={()=>highlight(item)}><LocateFixed/>{t('PDF 定位','Show in PDF')}</button>
    </div>
    {!edit&&<div className="actions review-actions">
      {translated?<button className="talk" onClick={()=>showTranslation(undefined,item.jobId)}><FileClock/>{t('查看译文','View translation')}</button>:
      <button className="talk" title={t('带着本条建议继续对话','Discuss this suggestion in chat')} onClick={()=>startRevision({file:item.file,line:item.line,text:source.needle,kind:'source',from:item.start},item.jobId)}><MessageSquare/>{t('对话修改','Discuss')}</button>}
      <div className="flex"/>
      {pending?<><button disabled={busy} onClick={()=>void doAction('ignore')}>{t('忽略','Ignore')}</button>
        <button className="primary" disabled={busy} onClick={()=>item.newText==null?startEdit():void doAction('merge')}>{item.newText==null?<PencilLine/>:<GitMerge/>}{item.newText==null?t('填写修改','Add edit'):t('接受并合入','Merge')}</button></>:merging?
        <button className="outline-btn" disabled={busy} onClick={()=>void doAction('undo')}><Undo2/>{t('撤销合入','Undo merge')}</button>:
        <button className="outline-btn" disabled={busy} onClick={()=>void doAction('restore')}><RotateCcw/>{t('恢复待审','Restore to pending')}</button>}
    </div>}
    {item.log?.length?<details className="history-line"><summary>{t('写入记录 · '+item.log.length+' 次','Change history · '+item.log.length)}</summary>
      {item.log.slice().reverse().map(l=><div key={l.backup}>{dateLabel(l.at)} · {l.action==='merge'?t('合入','Merged'):t('撤销','Undone')} · L{l.line}</div>)}
      <button onClick={()=>void run('reveal',{backups:true})}><FolderOpen/>{t('查看备份','View backups')}</button></details>:null}
  </div>
}
function StartReview(){
  const studio=useStudio()
  const {project,provider,startRevision,setPanel,openModal,model,settings,showTranslation}=studio
  const codex=provider==='codex'||provider==='gpt'
  const api=provider==='lmstudio'
  const localModels=detectedLocalModels(project,settings.localPort)
  const manual=api&&!!model.trim()&&!localModels.includes(model.trim())
  const issue=modelIssue(studio)
  const name=providerName(provider)
  const prompt=t('请审阅这篇论文，优先检查摘要、实验结果与结论的一致性，核实论证边界和图表说明。按重要性给出可逐条合入的修改，保留原文语言和 LaTeX 结构。证据不足时只写核对问题。','Review this paper. Check consistency across the abstract, experimental results and conclusions, then verify the scope of claims and the figure and table captions. Propose individual edits in order of importance. Preserve the original language and LaTeX structure. When evidence is insufficient, ask a question instead of proposing an edit.')
  const running=project.jobs.filter(j=>['queued','running'].includes(j.status))
  const invalidGPT=provider==='gpt'&&issue&&project.available.gpt&&project.codexAuth!=='signed-out'&&project.codexAuth!=='missing'
  const status=invalidGPT?t('检查模型 ID','Check model ID'):codex?codexStatus(project):issue?t('未检测到','Unavailable'):manual?t('手填模型 ID','Manual ID'):
    provider==='dsh'?t('已检测到 dsh','CLI detected'):api?t('已检测到模型','Model detected'):t('已选择','Selected')
  const unverified=manual||provider==='dsh'||provider==='agy'||codex&&!['chatgpt','authenticated'].includes(project.codexAuth||'')
  if(running.length)return <Empty icon={FileClock} title={t(running.length+' 个任务处理中',running.length+(running.length===1?' task in progress':' tasks in progress'))}><p>{stageText(running.at(-1)?.stage||'')}</p>
    <button className="outline-btn" onClick={()=>{
      const task=running.at(-1)!
      if(task.type==='translation')showTranslation(undefined,task.id)
      else setPanel(task.type)
    }}>{t('查看进度','View progress')}</button></Empty>
  const modelInfo=issue?'':api?t('使用 '+(model.trim()||localModels[0])+'，仅向 '+localEndpoint(settings.localPort)+' 发送文字。本机服务可能转发至云端。',
      'Using '+(model.trim()||localModels[0])+' via '+localEndpoint(settings.localPort)+'. This service may forward text to the cloud. '):
    provider==='dsh'?t('通过本机 DeepSeek Harness 调用 '+(model.trim()||defaultDSH)+'。可在模型设置中测试授权。','Using '+(model.trim()||defaultDSH)+' via DeepSeek Harness. Test access in Model settings. '):
    provider==='gpt'?t('通过本机 Codex 调用 '+(model.trim()||defaultGPT)+'。','Using '+(model.trim()||defaultGPT)+' through Codex on this device. '):
    model?t('使用 '+model+'。','Using '+model+'. '):codex?t('跟随本机 Codex 的默认模型。','Using the default Codex model on this device. '):t('使用所选模型。','Using the selected model. ')
  return <div className="start-review">
    <div className="start-header"><div className="start-symbol"><BookCheck/></div><div><h3>{t('论文审阅','Review your paper')}</h3><p>{project.entry}</p></div></div>
    <div className="model-credit"><b>{name}</b><span className={issue?'warning':unverified?'':'good'}>{status}</span></div>
    {issue?<><p>{issue}</p><p>{t('无需登录即可检查文稿的排版、术语与引用。','Check layout, terminology and citations without signing in.')}</p>
    <button className="primary" onClick={()=>setPanel('health')}><ClipboardCheck/>{t('本机文稿体检','Run local checks')}</button>
    <button className="outline-btn" onClick={()=>openModal('models')}>{t('配置模型与隐私选项','Set up models and privacy')} <ChevronRight/></button></>:<>
    <p>{modelInfo+t('提交任务后才发送文稿，建议会显示在这里。','Your paper is sent when you submit the task. Suggestions will appear here.')}</p>
    <button className="primary" onClick={()=>startRevision(null,'',prompt)}><MessageSquare/>{t('用 '+name+' 审阅全文','Review paper with '+name)}</button>
    <button className="outline-btn" onClick={()=>setPanel('proof')}><SearchCheck/>{t('按维度校对','Choose checks')}</button>
    <button className="sub-link" onClick={()=>openModal('models')}>{t('模型与隐私设置','Models and privacy')} <ChevronRight/></button></>}
    <div className="start-hint"><b>{t('只想修改某一段？','Want to revise a passage?')}</b><p>{api||provider==='dsh'?
      t('在 PDF 或源码中选择文字，再发起修订。此连接不发送选区截图。','Select text in the PDF or source editor to start a revision. This connection excludes screenshots.'):
      t('在 PDF 上划词或按住 Shift 框选图表，也可以在源码里选中一段文字，再发起修订。','Select text in the PDF or source editor to start a revision. To select a figure or table in the PDF, hold Shift and drag.')}</p></div>
    {!issue&&settings.sendData&&<p className="warning">{t('当前任务会附带 CSV / TSV 摘录。','This task will include CSV or TSV excerpts.')}</p>}
  </div>
}
type ReviewTab='pending'|'history'|'jobs'
type PickCard=(item:Item,open:boolean)=>void

const ReviewCard=memo(function ReviewCard({item,open,pick}:{item:Item;open:boolean;pick:PickCard}){
  useSyncExternalStore(watchPreferences,language,language)
  return <article id={'change-'+item.id} className={'review-card '+(open?'expanded':'')}>
    <button className="card-top" aria-expanded={open} onClick={()=>pick(item,open)}>
      <div className="row"><Tier level={item.tier}/><span className="dim-name">{dimName(item.dim)}</span><div className="flex"/>
        {item.status!=='pending'&&<small className={'state '+item.status}>{stateLabel(item.status)}</small>}
        {open?<ChevronDown/>:<ChevronRight/>}
      </div>
      <h3><MathText text={item.title} compact/></h3>
      {!open&&<div className="brief"><span className="ellip" title={item.file}>{label(item.file)} · L{item.line}</span><span>{item.newText==null?t('需确认','Needs input'):t('1 处修改','1 change')}</span></div>}
    </button>
    {open&&<Detail item={item}/>}
  </article>
})

// 离屏分组保留实测高度 展开项和键盘焦点所在组始终挂载
const groupSize=10
const ReviewGroup=memo(function ReviewGroup({items,activeId,pick,first}:{items:Item[];activeId:string;pick:PickCard;first:boolean}){
  const block=useRef<HTMLDivElement>(null)
  const [near,setNear]=useState(first)
  const [focused,setFocused]=useState(false)
  const [rowHeight,setRowHeight]=useState(122)
  const show=near||!!activeId||focused||first
  useLayoutEffect(()=>{
    const node=block.current
    if(!node||first)return
    const observer=new IntersectionObserver(([entry])=>{
      if(!entry.isIntersecting&&node.childElementCount&&!node.querySelector('.expanded'))setRowHeight(entry.boundingClientRect.height/node.childElementCount)
      setNear(entry.isIntersecting)
    },{root:node.parentElement,rootMargin:'900px 0px'})
    observer.observe(node)
    return ()=>observer.disconnect()
  },[first])
  return <div ref={block} className="review-group" style={show?undefined:{height:rowHeight*items.length}}
    onFocusCapture={()=>setFocused(true)} onBlurCapture={e=>{if(!e.currentTarget.contains(e.relatedTarget))setFocused(false)}}>
    {show&&items.map(item=><ReviewCard key={item.id} item={item} open={activeId===item.id} pick={pick}/>)}
  </div>
})
const ReviewCards=memo(function ReviewCards({records,activeId,pick}:{records:Item[];activeId:string;pick:PickCard}){
  const groups=useMemo(()=>{
    const batches:Item[][]=[]
    for(let i=0;i<records.length;i+=groupSize)batches.push(records.slice(i,i+groupSize))
    return batches
  },[records])
  const activeGroup=activeId?Math.floor(records.findIndex(i=>i.id===activeId)/groupSize):-1
  return groups.map((items,i)=><ReviewGroup key={i} items={items} activeId={i===activeGroup?activeId:''} pick={pick} first={i===0}/>)
})

function Overview({view}:{view:(job:Job,item:Item)=>void}){
  const {project,setPanel,setJobId,showTranslation}=useStudio()
  // 每个任务计入直接生成和其他任务已生成的相同建议
  const summaries=useMemo(()=>{
    const byId=new Map(project.items.map(i=>[i.id,i]))
    const byJob=new Map<string,Item[]>()
    for(const item of project.items){
      const group=byJob.get(item.jobId)
      if(group)group.push(item)
      else byJob.set(item.jobId,[item])
    }
    return [...project.jobs].reverse().map(job=>{
      const items=new Set(byJob.get(job.id))
      for(const id of job.ids||[]){
        const linked=byId.get(id)
        if(linked)items.add(linked)
      }
      const all=[...items]
      return {job,first:all.find(i=>i.status==='pending')||all[0],merged:all.filter(i=>i.status==='merged').length}
    })
  },[project.jobs,project.items])
  return <div className="overview">{summaries.map(({job,first,merged})=>
    <div className="overview-item" key={job.id}>
      <button onClick={()=>{if(job.type==='translation'){showTranslation(undefined,job.id);return}setPanel(job.type==='proof'?'proof':'revision');setJobId(job.id)}}><span>#{job.num}</span><b className="ellip"><MathText text={job.title} compact/></b><ChevronRight/></button>
      <div className="sub">{jobSource(job)} · {job.archived?t('已归档','Archived'):stageText(job.stage)} · {t(job.turn+' 轮对话',job.turn+(job.turn===1?' turn':' turns'))} · {t('已写入 '+merged+' 处',merged+' merged')}</div>
      {first&&<button className="blue" onClick={()=>view(job,first)}>{t('查看记录','View suggestions')}<ArrowUpRight/></button>}
    </div>)}
    {!summaries.length&&<Empty icon={Inbox} title={t('还没有修订任务','No revision tasks yet')}><p>{t('选择文字、框选图表或开始整篇校对。','Select text or a figure, or check the whole paper.')}</p></Empty>}
  </div>
}

const normalize=(text:string)=>text.normalize('NFKC').toLowerCase().trim()
function searchText(item:Item){
  return normalize([item.title,item.why,item.oldText,item.newText,item.evidence,item.file,'L'+item.line,
    item.dim,dimName(item.dim),stateLabel(item.status),tierLabel(item.tier),...(item.links?.map(link=>link.title)||[])].join('\n'))
}
function matchesText(text:string,query:string){
  return query.split(/\s+/).every(word=>text.includes(word))
}

export function Review(){
  const {project,highlight,activeId,setActiveId,reviewFilter,setReviewFilter,setPanel,run,toast}=useStudio()
  const [tab,setTab]=useState<ReviewTab>('pending')
  const [tier,setTier]=useState(0)
  const [input,setInput]=useState('')
  const [drafts]=useState(()=>new Map<string,ReviewDraft>())
  const locale=useSyncExternalStore(watchPreferences,language,language)
  const search=useRef<HTMLInputElement>(null)
  const list=useRef<HTMLDivElement>(null)
  const normalized=normalize(input)
  const deferred=useDeferredValue(normalized)
  const query=normalized?deferred:''
  const filter=project.jobs.find(j=>j.id===reviewFilter)
  const active=project.items.find(item=>item.id===activeId)
  const pick=useCallback<PickCard>((item,open)=>open?setActiveId(''):highlight(item),[highlight,setActiveId])
  const source=useMemo(()=>{
    const ids=new Set(filter?.ids)
    const pending:Item[]=[],history:Item[]=[]
    for(const item of project.items){
      if(filter&&filter.id!==item.jobId&&!ids.has(item.id))continue
      if(item.status==='pending')pending.push(item)
      else history.push(item)
    }
    pending.sort((a,b)=>a.tier-b.tier)
    history.sort((a,b)=>(b.updated||b.created)-(a.updated||a.created))
    const totals=[pending.length,0,0,0]
    for(const item of pending)totals[item.tier]++
    return {pending,history,totals}
  },[project.items,filter])
  const searching=!!query
  const index=useMemo(()=>searching?new Map([...source.pending,...source.history].map(i=>[i.id,searchText(i)])):null,[source,searching,locale])
  const {pending,history,counts}=useMemo(()=>{
    if(!index)return {...source,counts:source.totals}
    const words=query.split(/\s+/)
    const matches=(i:Item)=>words.every(word=>index.get(i.id)?.includes(word))
    const pending=source.pending.filter(matches)
    const history=source.history.filter(matches)
    const counts=[pending.length,0,0,0]
    for(const item of pending)counts[item.tier]++
    return {pending,history,counts}
  },[source,index,query])
  const records=useMemo(()=>tab==='history'?history:tier?pending.filter(item=>item.tier===tier):pending,[tab,tier,pending,history])
  const total=tab==='history'?source.history.length:source.totals[tier]
  const clearSearch=()=>{setInput('');search.current?.focus()}
  const clearFilters=()=>{setInput('');setTier(0);setReviewFilter('');search.current?.focus()}

  // 只在选中项或状态变化时跟随定位 手动搜索和切换标签不会被覆盖
  useLayoutEffect(()=>{
    if(!active)return
    setTab(active.status==='pending'?'pending':'history')
    if(tier&&tier!==active.tier)setTier(0)
    if(normalized&&!matchesText(searchText(active),normalized))setInput('')
  },[activeId,active?.status,active?.newText])
  useLayoutEffect(()=>{
    if(reviewFilter){
      setTier(0)
      setInput('')
      setTab(source.pending.length?'pending':'history')
    }
  },[reviewFilter])
  useLayoutEffect(()=>{
    if(list.current)list.current.scrollTop=0
  },[tab,tier,reviewFilter,query])
  useLayoutEffect(()=>{
    const viewport=list.current
    const card=activeId&&document.getElementById('change-'+activeId)
    if(!card||!viewport)return
    const box=card.getBoundingClientRect(),bounds=viewport.getBoundingClientRect()
    if(box.top<bounds.top||box.bottom>bounds.bottom)viewport.scrollTop+=box.top-bounds.top-12
  },[activeId,active?.status,tab,reviewFilter,tier,searching])

  const exportReport=async()=>{
    const rows=project.items.map(i=>'## '+i.title+'\n\n'+stateLabel(i.status)+' · Tier '+i.tier+' · '+dimName(i.dim)+' · '+i.file+' L'+i.line+
      '\n\n'+t('来源','Source')+' · '+suggestionSource(i,project.jobs)+'\n\n'+i.why+'\n\n'+(i.evidence||'')+'\n\n~~~diff\n- '+i.oldText+'\n'+(i.newText==null?'':'+ '+i.newText)+'\n~~~')
    const path=await run('exportReport',{markdown:'# '+project.name+' · '+t('审阅记录','Review history')+'\n\n'+dateLabel(Date.now())+'\n\n'+rows.join('\n\n')})
    if(path)toast(t('审阅记录已导出','Review history exported'))
  }
  return <>
    <PanelHeader icon={ListChecks} title={t('审阅','Review')}>
      <FormulaToggle/><button className="icon" title={t('导出全部审阅记录','Export all review records')} onClick={()=>void exportReport()}><Download/></button><RefreshJobs/>
    </PanelHeader>
    <div className="nav-tabs review-tabs">
      <ToolTab active={tab==='pending'} onClick={()=>{setTab('pending');setTier(0)}} n={pending.length}>{t('待审','Pending')}</ToolTab>
      <ToolTab active={tab==='jobs'} onClick={()=>setTab('jobs')}>{t('对话概览','Chats')}</ToolTab>
      <ToolTab active={tab==='history'} onClick={()=>setTab('history')} n={history.length||undefined}>{t('历史','History')}</ToolTab>
    </div>
    {tab!=='jobs'&&filter&&<div className="filter-line review-filter">{t('任务','Task')} #{filter.num} · <span className="ellip"><MathText text={filter.title} compact/></span><button className="icon" title={t('清除任务筛选','Clear task filter')} onClick={()=>{setReviewFilter('');setTier(0)}}><X/></button></div>}
    {tab!=='jobs'&&!!project.items.length&&<div className="review-search" role="search">
      <Search aria-hidden="true"/>
      <input ref={search} type="search" autoComplete="off" spellCheck={false} value={input} onChange={e=>setInput(e.target.value)}
        aria-label={t('搜索审阅建议','Search suggestions')} aria-controls="review-results" placeholder={t('搜索标题、理由、原文或建议','Search titles, reasons, text or edits')}
        title={t('可搜索文件名和核对依据，空格分隔多个关键词','Also searches files and evidence. Separate keywords with spaces.')}
        onKeyDown={e=>{if(e.key==='Escape'&&!e.nativeEvent.isComposing&&input){e.preventDefault();e.stopPropagation();clearSearch()}}}/>
      <span className="review-count" role="status" aria-live="polite">{searching&&<><span className="review-sr">{t('当前匹配','Matching suggestions')}</span>{records.length} / {total}</>}</span>
      {input&&<button className="icon" title={t('清除搜索','Clear search')} aria-label={t('清除搜索','Clear search')} onClick={clearSearch}><X/></button>}
    </div>}
    {tab==='pending'&&source.pending.length>0&&<div className="tiers review-tiers" role="group" aria-label={t('按优先级筛选','Filter by priority')}>
      {[0,1,2,3].map(n=><button title={n?tierLabel(n):t('显示全部','Show all')} key={n} className={'t'+n+(tier===n?' active':'')} aria-pressed={tier===n} onClick={()=>setTier(n)}>
        {!!n&&<i/>}{n?'T'+n:t('全部','All')}<b>{counts[n]}</b>
      </button>)}
    </div>}
    <div id="review-results" ref={list} className="panel-scroll review-scroll" aria-busy={normalized!==query}>
      {tab==='jobs'?<Overview view={(job,item)=>{setReviewFilter(job.id);setInput('');setTier(0);highlight(item);setTab(item.status==='pending'?'pending':'history')}}/>:
      records.length?<Drafts.Provider value={drafts}><ReviewCards records={records} activeId={activeId} pick={pick}/></Drafts.Provider>:
      searching?<Empty icon={SearchX} title={t('没有匹配的建议','No matching suggestions')}>
        <p>{t('试试更短的关键词，或放宽筛选条件。','Try a shorter keyword or remove a filter.')}</p>
        {tab==='pending'&&tier>0&&pending.length?<button className="outline-btn" onClick={()=>setTier(0)}>{t('查看所有级别','Show all priorities')} · {pending.length}</button>:
          tab==='pending'&&history.length?<button className="outline-btn" onClick={()=>setTab('history')}>{t('查看历史匹配项','Show matches in history')} · {history.length}</button>:
          tab==='history'&&pending.length?<button className="outline-btn" onClick={()=>{setTier(0);setTab('pending')}}>{t('查看待审匹配项','Show pending matches')} · {pending.length}</button>:null}
        <button className="blue" onClick={clearFilters}>{t('清除全部筛选','Clear all filters')}</button>
      </Empty>:tab==='pending'&&!tier&&!filter?<StartReview/>:
      <Empty icon={tab==='history'?History:Check} title={tab==='history'?t('还没有历史记录','No review history yet'):tier?t('此级别没有待审建议','No pending suggestions at this priority'):t('当前没有待审建议','No pending suggestions')}>
        <p>{tab==='history'?t('已合入、已忽略或冲突的建议会保存在这里。','Merged, ignored and conflicting suggestions appear here.'):t('可以选择校对维度，再检查一遍全文。','Choose checks to review the paper again.')}</p>
        {tier>0||filter?<button className="outline-btn" onClick={clearFilters}>{t('查看全部','Show all')}</button>:<button className="outline-btn" onClick={()=>setPanel('proof')}><SearchCheck/>{t('新建校对','New check')}</button>}
      </Empty>}
    </div>
    <button className="panel-footer" onClick={()=>setPanel('health')}><ClipboardCheck/>{t('文稿体检与导出','Checks and export')}<span className="flex"/><ChevronRight/></button>
  </>
}

type HealthGroup=ReturnType<typeof preflight>[number]
type HealthLine=Source&{message:string;type?:string;reason?:string;key?:string;word?:string;to?:string|null}

function healthSummary(group:HealthGroup,build:Build|null,entry:string){
  const count=group.items.length
  switch(group.id){
    case 'compile':{
      const status=!build?.ok?'Build not yet successful':build.stale?'PDF needs updating':'Build succeeded · '+entry
      return t(group.summary,status+(group.summary.endsWith(' · 超出页数设置')?' · Page limit exceeded':''))
    }
    case 'layout':
      return t(group.summary,count?count+(count===1?' overflow':' overflows'):group.ok?'No overflow detected':'Compile first')
    case 'terms':
      return t(group.summary,count?count+(count===1?' glossary mismatch':' glossary mismatches'):'No glossary issues found')
    case 'cite':{
      const counts=group.summary.match(/^(\d+) 个引用键 · (\d+) 条库记录/)
      if(!counts)return group.summary
      const keys=counts[1]+(counts[1]==='1'?' citation key':' citation keys')
      const entries=counts[2]+(counts[2]==='1'?' entry':' entries')
      return t(group.summary,keys+' · '+entries+' · '+(count?count+(count===1?' issue':' issues'):'No missing keys'))
    }
    default:return group.summary
  }
}
const healthNames:Record<string,string>={compile:'LaTeX build',layout:'Overfull \\hbox / \\vbox',terms:'Terminology and style',cite:'BibTeX references'}
const referenceReasons:Record<string,string>={
  '文献库中存在重复键':'Duplicate bibliography key','交叉引用标签重复':'Duplicate cross-reference label',
  '文献列表条目重复':'Duplicate bibliography item','未找到对应的 BibTeX 或 bibitem':'No matching BibTeX entry or bibitem','未找到交叉引用标签':'Missing cross-reference label'
}
// 只翻译内置检查文案 编译器输出和用户术语保持原样
function diagnosticText(line:HealthLine){
  if(line.reason&&line.key&&referenceReasons[line.reason])return t(line.message,line.key+' · '+referenceReasons[line.reason])
  if(line.word&&line.to===null)return t(line.message,line.word+' · Disallowed term')
  if(line.type==='hbox'||line.type==='vbox'){
    return t(line.message,line.message.replace(/^超出栏宽 ([\d.]+) pt$/,'Line too wide by $1 pt').replace(/^超出页高 ([\d.]+) pt$/,'Page too tall by $1 pt'))
  }
  if(!line.type)return t(line.message,line.message.replace(/^PDF 共 (\d+) 页，超过项目上限 (\d+) 页。$/,'The PDF has $1 pages and exceeds the $2-page limit.'))
  return line.message
}

export function Health(){
  const {project,files,settings,build,compiling,jump,setPanel,exportPdf,check,compile,openModal,setGuide}=useStudio()
  const [expanded,setExpanded]=useState('')
  const list=useMemo(()=>preflight(files,project.entry,settings,build),[files,project.entry,settings,build])
  const icons=[FileCheck2,TextSelect,SpellCheck2,Quote]
  return <>
    <PanelHeader icon={ClipboardCheck} title={t('文稿体检与导出','Checks and export')}/>
    <div className="panel-scroll padded health">
      <div className="row"><h3>{t('交稿前检查','Preflight checks')}</h3><div className="flex"/><button className="blue" onClick={compile} disabled={compiling}><RefreshCw className={compiling?'spin':''}/>{compiling?t('编译中','Compiling'):t('重新检查','Recheck')}</button></div>
      <p className="tip">{list.filter(x=>x.ok).length} / {list.length} {t('项通过。这里只展示编译和文件检查结果，修改建议由所选模型生成。','checks passed. These results come from compilation and file checks. The selected model provides suggestions.')}</p>
      {list.map((group,i)=>{
        const Icon=icons[i],open=expanded===group.id
        return <section key={group.id} className={'health-item '+(open?'expanded':'')}>
          <button aria-expanded={open} onClick={()=>setExpanded(open?'':group.id)}><Icon/>
            <div className="flex"><h4>{t(group.name,healthNames[group.id]||group.name)}</h4><div className={'sub '+(group.ok?'':'warning')}>{healthSummary(group,build,project.entry)}</div></div>
            {group.ok?<Check className="good"/>:<FileWarning className="warning"/>}<ChevronDown className={open?'up':''}/></button>
          {open&&<div className="health-lines">
            {group.items.map((it:HealthLine,j:number)=><button key={j} onClick={()=>jump(it,'both')}><span>{label(it.file)} L{it.line}</span>{diagnosticText(it)}<ArrowUpRight/></button>)}
            {group.id==='compile'?<button className="blue" onClick={()=>setPanel('log')}>{t('打开编译日志','Open build log')}<ArrowUpRight/></button>:<button className="blue" onClick={()=>void check([group.id])}>{t('按该维度发起校对','Run this check')}<ChevronRight/></button>}
            {group.id==='terms'&&<button className="blue" onClick={()=>{setGuide('glossary');openModal('guide')}}>{t('编辑项目术语表','Edit project glossary')}<ArrowUpRight/></button>}
            {group.unused?.length?<p className="tip">{t('未引用的库条目','Uncited entries')} · {group.unused.slice(0,30).join(t('、',', '))}</p>:null}
          </div>}
        </section>
      })}
      <p className="tip quiet-note">{t('引用键预检只核对当前项目内的键名，不验证文献真伪。投稿规范请按当届要求复核。','This check compares citation keys within this project. Verify the references yourself and check the current submission guidelines.')}</p>
    </div>
    <div className="bottom-actions"><button className="outline-btn" onClick={()=>setPanel('review')}>{t('返回审阅','Back to review')}</button><div className="flex"/><button className="primary" disabled={compiling||!build?.ok||build.stale} onClick={exportPdf}><Download/>{t('导出 PDF','Export PDF')}</button></div>
  </>
}

export function CompileLog(){
  const {build,compiling,compile,jump,openModal,setPanel}=useStudio()
  const changed=build?.changed
  return <><PanelHeader icon={TerminalSquare} title={t('编译日志','Build log')}/>
    <div className="panel-scroll padded log">
      <div className="row"><h3>{compiling?t('正在编译','Compiling'):!build?t('尚未编译','No build yet'):build.ok?t('编译成功','Build succeeded'):t('编译未通过','Build failed')}</h3><div className="flex"/><button onClick={()=>openModal('settings')}>{t('项目设置','Project settings')}<ArrowUpRight/></button></div>
      {build&&<p className="tip">{build.engine} · {build.duration} ms · {build.cached?t('命中缓存','Cached'):changed==null?null:t(changed+' 个文件变更',changed+(changed===1?' file changed':' files changed'))}{(build.cached||changed!=null)&&' · '}{timeStr(build.stamp)}</p>}
      {build?.diagnostics.map((d,i)=><button className="diag" key={i} onClick={()=>jump(d,'source')}><b>{label(d.file)} L{d.line}</b> {diagnosticText(d)}</button>)}
      <pre>{build?.log||t('尚无编译日志','No build log yet')}</pre>
    </div>
    <div className="bottom-actions"><button onClick={()=>setPanel('health')}>{t('文稿体检','Preflight checks')}</button><div className="flex"/><button disabled={compiling} className="primary" onClick={compile}><RefreshCw className={compiling?'spin':''}/>{t('重新编译','Recompile')}</button></div></>
}
