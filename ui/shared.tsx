import {createContext,useContext,useEffect,useId,useState} from 'react'
import {ArrowUpRight,BookOpen,ChartNoAxesCombined,FileCheck2,LayoutPanelTop,LoaderCircle,Network,RefreshCw,Settings2,SpellCheck2,X} from 'lucide-react'
import {providers,defaultGPT,modelWaitMinutes} from '../core/guides.mjs'
import type {Project,Settings,Job,Source,Selection,Item,Build,Panel,Files,Provider} from './types'
import {label} from './types'
import {MathText} from './MathText'
import {t,language,stageText,tierLabel,dimensionName} from './locale'
export const symbols={data:ChartNoAxesCombined,logic:Network,cite:BookOpen,terms:SpellCheck2,layout:LayoutPanelTop,blind:FileCheck2}
export type ModalState='settings'|'models'|'guide'|'project'|'file'|'help'|'experts'|'confirm'|null
export type StudioCtx={
  project:Project;files:Files;settings:Settings;dirty:Record<string,string>;currentFile:string;build:Build|null;compiling:boolean;
  pages:string[];models:string[];panel:Panel;setPanel:(p:Panel)=>void;
  activeId:string;setActiveId:(s:string)=>void;highlight:(i:Item)=>void;
  jobId:string;setJobId:(j:string)=>void;selection:Selection|null;setSelection:(s:Selection|null)=>void;
  prompt:string;setPrompt:(s:string)=>void;prior:string;setPrior:(s:string)=>void;
  action:(cmd:string,payload?:any)=>Promise<any>;run:(cmd:string,payload?:any)=>Promise<any>;
  toast:(s:string,error?:boolean)=>void;report:(e:unknown)=>void;notice:(text:string)=>Promise<boolean>;
  jump:(s:Source,type?:'pdf'|'source'|'both')=>void;openModal:(m:ModalState)=>void;
  showHome:()=>void;showCommands:()=>void;
  showTranslation:(s?:Selection,id?:string)=>void;
  applyTranslation:(job:Job)=>Promise<void>;
  revise:(item:Item,op:string,v?:string)=>Promise<void>;configure:(s:Settings,entry?:string)=>Promise<void>;
  reviewJob:(id:string)=>void;startRevision:(s?:Selection|null,prior?:string,prompt?:string)=>boolean|void;
  check:(dims:string[],ref?:{name:string;text:string})=>Promise<boolean>;compile:()=>void;setGuide:(d:string)=>void;
  provider:Provider;setProvider:(p:Provider)=>void;model:string;setModel:(m:string)=>void;effort:string;setEffort:(e:string)=>void;
  probe:()=>void;exportPdf:()=>void;save:()=>Promise<void>;editFile:(f:string)=>void;reviewFilter:string;setReviewFilter:(v:string)=>void
}
export const Ctx=createContext<StudioCtx|null>(null)
export function useStudio(){const c=useContext(Ctx);if(!c)throw Error(t('尚未载入项目','No project is open.'));return c}
export function jobSource(job?:Job){
  if(job?.provider==='local')return t('旧版记录 · 本地规则','Legacy record · local rules')
  if(!job||!Object.hasOwn(providers,job.provider))return t('未记录来源','Source not recorded')
  const model=job.resolvedModel||(job.model?t('指定 ','requested ')+job.model:
    job.provider==='ollama'?t('本机默认模型','default local model'):t('CLI 默认模型','CLI default model'))
  return providers[job.provider]+' · '+model+(job.provider==='gpt'?t(' · 通过 Codex',' · via Codex'):'')
}
export function suggestionSource(item:Item,jobs:Job[]){
  const sources=[item.jobId,...(item.alsoBy||[])].map(id=>jobSource(jobs.find(j=>j.id===id)))
  return [...new Set(sources)].join(language()==='zh'?'、':', ')+(item.edited?t(' · 已手动编辑',' · edited manually'):'')
}
export function Tier({level}:{level:number}){
  const name=tierLabel(level)
  const text='Tier '+level+(name?' · '+name:'')
  return <span className={'tier t'+level}><i aria-hidden="true"/><span style={{whiteSpace:'normal',wordBreak:'keep-all'}}>{text}</span></span>
}
export function Anchor({source,children}:{source:Source;children?:React.ReactNode}){
  const {jump}=useStudio()
  const destination=source.file+' · '+t('跳转到源码第 '+source.line+' 行','Go to source line '+source.line)
  return <button type="button" className="source-link" title={destination} aria-label={children==null?destination:undefined}
    onClick={e=>{e.stopPropagation();jump(source,'both')}}>
    <span className="ellip">{children??label(source.file)}</span>
    {children==null&&<span style={{flexShrink:0}}>:L{source.line}</span>}
    <ArrowUpRight aria-hidden="true"/>
  </button>
}
export function PanelHeader({icon:Icon,title,children}:{icon:typeof X;title:string;children?:React.ReactNode}){
  const {setPanel}=useStudio()
  const close=t('关闭面板','Close panel')
  return <div className="panel-h"><Icon aria-hidden="true"/><h2 className="ellip" title={title}>{title}</h2><div className="flex"/>{children}
    <button type="button" title={close} aria-label={close} className="icon close" onClick={()=>setPanel(null)}><X aria-hidden="true"/></button>
  </div>
}
export function Empty({icon:Icon,title,children}:{icon:typeof X;title:string;children?:React.ReactNode}){
  return <div className="empty"><Icon aria-hidden="true"/><b>{title}</b>{children}</div>
}
export function codexStatus(project:Project){
  if(!(project.available.codex??project.available.gpt)||project.codexAuth==='missing')return t('未检测到命令行','CLI not found')
  switch(project.codexAuth){
    case 'chatgpt':return t('已登录 ChatGPT','Signed in with ChatGPT')
    case 'authenticated':return t('已登录','Signed in')
    case 'signed-out':return t('未登录','Signed out')
    case 'unknown':return t('登录状态待核实','Sign-in status unknown')
    default:return t('正在检测登录状态','Checking sign-in status')
  }
}
function providerHint(project:Project,provider:Provider,warning:boolean){
  if(provider==='ollama')return warning?t('当前选择的 Ollama 模型不可用。','The selected Ollama model is unavailable.'):
    t('使用本机 Ollama，纯文本模型会跳过截图。','Ollama runs locally. Text-only models skip screenshots.')
  if(!project.available[provider]){
    const cli=provider==='agy'?'agy':'codex'
    return t('未检测到 '+cli+' 命令行。','The '+cli+' CLI was not found.')
  }
  const quota=t('提交任务可能消耗该账号的额度。','Requests may use your account quota.')
  if(provider==='agy')return quota
  const via=provider==='gpt'?t('通过本机 Codex，','Via local Codex · '):''
  return via+codexStatus(project)+(warning?t('。','.'):t('。','. ')+quota)
}
export function ProviderPicker({compact=false}:{compact?:boolean}){
  const {project,provider,setProvider,model,setModel,effort,setEffort,models,openModal}=useStudio()
  const id=useId()
  const remote=provider!=='ollama'
  const available=remote?project.available[provider]:models.length>0
  const missingModel=!remote&&!!model&&!models.includes(model)
  const signedOut=(provider==='codex'||provider==='gpt')&&(project.codexAuth==='signed-out'||project.codexAuth==='missing')
  const warning=!available||signedOut||missingModel
  const missing=t(' · 未检测到',' · not found')
  const toolName=(key:string,name:string)=>project.available[key]||(key==='ollama'&&models.length)?name:name+missing
  const settings=t('工具设置','Tool settings')
  const effortLabel=t('思考水平','Reasoning effort')
  const placeholder=provider==='gpt'?defaultGPT:provider==='codex'?t('跟随本机 Codex','Codex default'):t('使用默认模型','Default model')
  const localDefault=models[0]?t('默认 · ','Default · ')+models[0]:t('未检测到本地模型','No local models found')
  const minutes=modelWaitMinutes(provider,effort)
  return <div className="provider-block">
    <div className="row">
      <label className="caption" htmlFor={id+'-tool'}>{compact?t('修订工具','Revision tool'):t('校对工具','Proofreading tool')}</label><div className="flex"/>
      <select id={id+'-tool'} value={provider} aria-describedby={id+'-hint'} title={t('处理工具','Tool')+' · '+toolName(provider,providers[provider])}
        onChange={e=>setProvider(e.target.value as Provider)}>
        {Object.entries(providers).map(([key,value])=><option value={key} key={key}>{toolName(key,value)}</option>)}
      </select>
      <button type="button" className="icon" title={settings} aria-label={settings} aria-haspopup="dialog" onClick={()=>openModal('models')}><Settings2 aria-hidden="true"/></button>
    </div>
    <div className="row model">
      <label className="caption" htmlFor={id+'-model'}>{t('模型','Model')}</label>
      {remote?<input id={id+'-model'} value={model} placeholder={placeholder} title={model||placeholder} spellCheck={false}
        autoComplete="off" aria-label={t('模型 ID','Model ID')} onChange={e=>setModel(e.target.value)}/>:
        <select id={id+'-model'} value={model} title={missingModel?model+missing:model||localDefault} aria-label={t('Ollama 模型','Ollama model')}
          aria-invalid={missingModel||undefined} aria-describedby={id+'-hint'} onChange={e=>setModel(e.target.value)}>
          <option value="">{localDefault}</option>
          {missingModel&&<option value={model} disabled>{model}{missing}</option>}
          {models.map(m=><option value={m} key={m}>{m}</option>)}
        </select>}
      {remote&&<select value={effort} onChange={e=>setEffort(e.target.value)} aria-label={effortLabel} title={effortLabel}
        aria-describedby={warning?undefined:id+'-wait'}>
        <option value="low">{t('低','Low')}</option><option value="medium">{t('中','Medium')}</option>
        <option value="high">{t('高','High')}</option><option value="xhigh">{t('极高','Extra high')}</option>
      </select>}
    </div>
    <p id={id+'-hint'} role="status" className={warning?'tip warning':'tip'}>{providerHint(project,provider,warning)}</p>
    {!warning&&<p id={id+'-wait'} className="tip">{t('单项最多等待 '+minutes+' 分钟，可随时取消。','Up to '+minutes+' minutes per task. Cancel anytime.')}</p>}
  </div>
}
export function RefreshJobs(){
  const {run,toast}=useStudio()
  const refresh=t('同步状态','Refresh status')
  return <button type="button" className="icon" title={refresh} aria-label={refresh}
    onClick={()=>void run('sync').then(r=>r&&toast(t('已同步当前任务和建议','Tasks and suggestions refreshed.')))}><RefreshCw aria-hidden="true"/></button>
}
function JobTimer({start}:{start:number}){
  const [now,setNow]=useState(Date.now)
  useEffect(()=>{const id=window.setInterval(()=>setNow(Date.now()),1000);return ()=>window.clearInterval(id)},[start])
  const secs=Math.max(0,Math.floor((now-start)/1000))
  const mins=Math.floor(secs/60),seconds=secs%60
  return <span role="timer" aria-live="off" style={{fontVariantNumeric:'tabular-nums'}} title={t('本次已运行时长','Elapsed time')}
    aria-label={t('已运行 '+mins+' 分 '+seconds+' 秒','Elapsed time '+mins+' min '+seconds+' sec')}>{mins}:{String(seconds).padStart(2,'0')}</span>
}
const statusLabels:Record<Job['status'],string>={queued:'已排队',running:'运行中',done:'已完成',cancelled:'已取消',failed:'运行失败'}
export function Status({job}:{job:Job}) {
  const running=job.status==='running'
  return <span className={'job-status '+job.status}>
    {running?<LoaderCircle className="spin" aria-hidden="true"/>:<i aria-hidden="true"/>}
    <span role="status">{stageText(statusLabels[job.status])}</span>
    {running&&!!job.started&&<JobTimer start={job.started}/>}
  </span>
}
export const dimName=(dim:string)=>Object.hasOwn(symbols,dim)?dimensionName(dim):t('修订','Revision')
export function ToolTab({children,active,onClick,n}:{children:React.ReactNode;active:boolean;onClick:()=>void;n?:number}){
  return <button type="button" aria-pressed={active} className={active?'active':''} onClick={onClick}>{children}{n!==undefined&&<b>{n}</b>}</button>
}
export function Diff({item}:{item:Item}){
  if(item.newText==null)return <div className="diff"><div className="pl-excerpt" role="group" aria-label={t('原文片段','Original passage')}><div className="pl-body"><MathText text={item.oldText}/></div></div></div>
  return <div className="diff">
    <div className="minus" role="group" aria-label={t('原文','Original text')}><span aria-hidden="true">−</span><div className="pl-body"><MathText text={item.oldText}/></div></div>
    <div className="plus" role="group" aria-label={t('建议修改','Suggested change')}><span aria-hidden="true">+</span><div className="pl-body"><MathText text={item.newText===''?t('删除这一处','Delete this passage'):item.newText}/></div></div>
  </div>
}
