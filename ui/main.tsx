import React,{useState,useEffect,useRef,useMemo,useSyncExternalStore} from 'react'
import {createRoot} from 'react-dom/client'
import {AlertCircle,Check,LoaderCircle,X} from 'lucide-react'
import {Ctx,providerName,localEndpoint,type StudioCtx,type ModalState} from './shared'
import {Dialogs} from './Dialogs'
import {Shell} from './Shell'
import {saveDiff,errText,activeJob} from './types'
import type {Mode,Panel,Project,Settings,Recovery,Selection,Focus,Source,Item,Provider,Files,Build,Job} from './types'
import {locate,lineOf} from '../core/patches.mjs'
import {dimensionName,t,language,preferenceKey,watchPreferences,stageText} from './locale'
import {Welcome} from './Welcome'
import {Commands,DraftRecovery} from './Overlays'
import {Translation} from './Translation'
import {receivePreview,retainPreviews} from './translationFeed'
import {translationLimit} from '../core/translation.mjs'
import {MathProvider} from './MathText'
import 'katex/dist/katex.min.css'
import './style.css'
import './panels.css'
import './math.css'
import './appearance.css'

function request(p:Project|null,cmd:string,payload:any={}){
  return window.paper.call(cmd,{...payload,projectId:p?.id,session:p?.session,locale:language()})
}
function same(a:Project|null,b:Project|null){
  return a?.id===b?.id&&a?.session===b?.session
}

function App(){
  useSyncExternalStore(watchPreferences,preferenceKey,preferenceKey)
  const lang=language()
  const [home,setHome]=useState(false),[resume,setResume]=useState(false),[commands,setCommands]=useState(false)
  const [recovery,setRecovery]=useState<Recovery|null>(null),[pending,setPending]=useState(false)
  const [draftStatus,setDraftStatus]=useState<'pending'|'saved'|'failed'>('pending')
  const [busy,setBusy]=useState(false)
  const opening=useRef(false),writing=useRef(false),hadDraft=useRef(false),draftId=useRef(0)
  const preview=useRef<Build|null>(null)
  function showHome(){setHome(true);setResume(true)}
  function showCommands(){setHome(false);setCommands(true)}
  const [project,setProject]=useState<Project|null>(null),[failure,setFailure]=useState('')
  const [files,setFiles]=useState<Files>({}),[current,setCurrent]=useState('')
  const [message,setMessage]=useState<{text:string;error:boolean;translationId?:string}|null>(null)
  const localProbe=useRef(0)
  const [mode,setMode]=useState<Mode>('pdf'),[panel,setPanelState]=useState<Panel>('review')
  const [focus,setFocus]=useState<Focus|null>(null),[activeId,setActiveId]=useState(''),[reviewFilter,setReviewFilter]=useState('')
  const [build,setBuild]=useState<Build|null>(null),[goodBuild,setGoodBuild]=useState<Build|null>(null),[compiling,setCompiling]=useState(true),[pages,setPages]=useState<string[]>([])
  const [models,setModels]=useState<string[]>([]),[provider,setProviderState]=useState<Provider>('gpt'),[model,setModel]=useState(''),[effort,setEffort]=useState('medium')
  const [selection,setSelection]=useState<Selection|null>(null),[prompt,setPrompt]=useState(''),[prior,setPrior]=useState(''),[jobId,setJobId]=useState('')
  const [translation,setTranslation]=useState<{selection?:Selection;id?:string}|null>(null)
  const [modal,openModal]=useState<ModalState>(null),[guide,setGuide]=useState('data'),[confirmation,setConfirm]=useState('')
  const confirmCb=useRef<(answer:boolean)=>void>(()=>{}),timer=useRef<number>(0),compileId=useRef(0),focusId=useRef(0)
  const latest=useRef<{p:Project|null;f:Files}>({p:project,f:files})
  latest.current={p:project,f:files}
  const dirty=useMemo(()=>project?saveDiff(files,project.files):{},[project?.files,files])
  const changed=Object.keys(dirty).length
  const compileTimer=useRef<number>(0)
  const lastCompiled=useRef<Files|null>(null)
  const calls=useRef<StudioCtx|null>(null)
  function toast(text:string,error=false,translationId?:string){
    window.clearTimeout(timer.current)
    setMessage({text,error,translationId})
    timer.current=window.setTimeout(()=>setMessage(null),error||translationId?8000:3200)
  }
  function report(e:unknown){toast(stageText(errText(e)),true)}
  function notice(text:string){return new Promise<boolean>(res=>{confirmCb.current(false);confirmCb.current=res;setConfirm(text);openModal('confirm')})}
  function decide(b:boolean){openModal(null);confirmCb.current(b);confirmCb.current=()=>{}}
  function setPanel(next:Panel){
    setPanelState(next)
    if(next==='review')setReviewFilter('')
    if(next!==panel)setJobId('')
    if((next==='proof'||next==='revision')&&(provider==='ollama'||provider==='lmstudio'))void probe(provider)
  }
  function targeted(s:Source,type:Focus['type']='sync',scroll=true){
    setFocus({...s,id:++focusId.current,type,scroll})
  }
  function setProvider(p:Provider){
    setProviderState(p);setModel(project?.settings.models[p]||'')
    void probe(p)
  }
  function canEdit(file:string){
    if(same(project,latest.current.p)&&Object.hasOwn(latest.current.f,file))return true
    toast(t('找不到可编辑的原文件。请重新载入项目或选择其他文件。','This file is missing or read-only. Reload the project or select another file.'),true)
    return false
  }
  function showTranslation(s?:Selection,id?:string){
    if(s?.kind==='source'&&!canEdit(s.file))return
    if(s?.kind==='source'&&!/\.(tex|ltx|txt|md)$/i.test(s.file)){
      toast(t('请在 TeX、Markdown 或纯文本文稿中选择段落。','Select a passage in a TeX, Markdown or plain text file.'),true);return
    }
    if(s?.text&&s.text.length>translationLimit){
      toast(t('选区超过 6,000 个字符，请分段翻译。','The selection exceeds 6,000 characters. Translate it in smaller sections.'),true);return
    }
    if(s&&(!s.text?.trim()||s.kind==='box')){
      toast(t('请先选中要翻译的文字。','Select the text to translate.'),true);return
    }
    if(s?.kind==='text'&&(!build?.ok||build.stale||compiling||s.fingerprint!==build.fingerprint)){
      toast(t('请在当前 PDF 中重新选中文字。','Reselect the text in the current PDF.'),true);return
    }
    setMessage(null);setTranslation({selection:s,id})
    if(provider==='ollama'||provider==='lmstudio')void probe(provider)
  }
  function applyTranslation(job:Job){
    const s=job.selection!
    return revise({id:job.id,file:s.file,oldText:s.text||'',newText:job.translation||null},'applyTranslation')
  }
  function editFile(f:string){
    if(!canEdit(f))return
    setCurrent(f)
    setMode(m=>m==='pdf'?'split':m)
  }
  function jump(s:Source,type:'pdf'|'source'|'both'='both'){
    if(!s?.file||type!=='pdf'&&!canEdit(s.file))return
    if(type!=='pdf')setCurrent(s.file)
    if(type==='both')setMode('split')
    if(type==='source')setMode(m=>m==='pdf'?'split':m)
    if(type==='pdf')setMode(m=>m==='source'?'split':m)
    targeted(s,'sync')
  }
  function highlight(i:Item){
    const txt=files[i.file],pos=txt!=null?locate(txt,i,i.status==='merged'):-1
    const line=pos>=0?lineOf(txt,pos):i.line
    setActiveId(i.id)
    setPanelState('review')
    if(mode==='source')setMode('split')
    if(mode!=='pdf'&&txt!=null)setCurrent(i.file)
    targeted({file:i.file,line,needle:(i.status==='merged'?i.newText:i.oldText)||undefined},'review')
  }
  function startRevision(s?:Selection|null,prev='',value=''){
    if(s&&!canEdit(s.file))return false
    if(s&&s.kind!=='source'){
      if(!build?.ok||build.stale||compiling||(s.fingerprint?s.fingerprint!==build.fingerprint:!!prev)){
        toast(t('请编译并在当前 PDF 上重新选择内容。','Compile and select the content in the current PDF again.'),true)
        return false
      }
      s={...s,fingerprint:build.fingerprint}
    }
    if(!s||prev||value)setPrompt(value)
    setSelection(s||null);setPrior(prev)
    setJobId('');setPanelState('revision')
    if(provider==='ollama'||provider==='lmstudio')void probe(provider)
    return true
  }
  function reviewJob(id:string){
    const j=project?.jobs.find(x=>x.id===id)
    const matched=project?.items.filter(i=>i.jobId===id||j?.ids?.includes(i.id))||[]
    setPanelState('review');setReviewFilter(id)
    const item=matched.find(i=>i.status==='pending')||matched[0]
    if(item)highlight(item)
  }
  function action(cmd:string,args:any={}){
    return request(project,cmd,args)
  }
  async function probe(only?:Provider,p=project,port?:number){
    if(!p)return
    const discover=!only||only==='lmstudio'
    const seq=discover?++localProbe.current:0
    try{
      const r=await request(p,'probe',{only,localPort:port??p.settings.localPort})
      if(!same(p,latest.current.p))return
      setProject(v=>{
        if(!v||!same(p,v))return v
        const fresh=discover&&seq===localProbe.current&&Array.isArray(r.localModels)
        const available={...v.available,...r.available}
        if(!fresh)available.lmstudio=v.available.lmstudio
        if(only&&only!=='ollama')available.ollama=v.available.ollama
        return {...v,available,codexAuth:r.codexAuth??v.codexAuth,...(fresh?{localModels:r.localModels,localPort:r.localPort}:{})}
      })
      if(!only||only==='ollama')setModels(r.models||[])
    }catch(e){if(same(p,latest.current.p))report(e)}
  }
  async function compile(force=false,p=latest.current.p,f=latest.current.f){
    if(!p||!same(p,latest.current.p))return
    clearTimeout(compileTimer.current)
    const id=++compileId.current
    setCompiling(true)
    try{
      const b=await request(p,'compile',{drafts:saveDiff(f,p.files),force})
      if(b.superseded||compileId.current!==id||!same(p,latest.current.p))return
      lastCompiled.current=f
      setBuild({...b,stale:latest.current.f!==f})
      if(b.ok){
        if(b.stamp!==preview.current?.stamp||b.fingerprint!==preview.current?.fingerprint)setPages([])
        preview.current=b;setGoodBuild(b)
        if(force)toast(t('编译成功 · ','Compiled in ')+(b.duration/1000).toFixed(2)+t(' 秒',' s'))
      }else{
        toast(preview.current?t('编译失败，已保留上次成功的预览。请查看日志。','Build failed. The last successful PDF is still visible. Check the log.'):t('编译失败，请在日志中查看原因。','Build failed. See the log for details.'),true)
        if(force||!preview.current)setPanelState('log')
      }
    }catch(e){
      if(compileId.current!==id||!same(p,latest.current.p))return
      setBuild({ok:false,engine:p.settings.engine,diagnostics:[],stamp:Date.now(),log:errText(e),duration:0} as unknown as Build)
      setPanelState('log');report(e)
    }finally{if(compileId.current===id)setCompiling(false)}
  }
  function resetPreview(){
    preview.current=null;lastCompiled.current=null;setGoodBuild(null);setBuild(null);setPages([])
    setSelection(null);setPrompt('');setPrior('');setJobId('');setReviewFilter('');setFocus(null);setActiveId('')
  }
  function activate(data:Project){
    const {recovery:found,...p}=data
    retainPreviews([])
    localProbe.current++
    latest.current={p,f:p.files};draftId.current++;hadDraft.current=false;setDraftStatus('pending')
    setMessage(null);decide(false);setCommands(false);setTranslation(null)
    setRecovery(found||null);setHome(!!p.welcome&&!found);setResume(false)
    setProject(p);setCurrent(p.entry);setFiles(p.files);setPanelState('review')
    setMode('pdf');resetPreview()
    setProviderState(p.settings.provider);setEffort(p.settings.effort);setModel(p.settings.models[p.settings.provider]||'')
    setModels([])
    const first=p.items.filter(i=>i.status==='pending').sort((a,b)=>a.tier-b.tier)[0]
    if(first){setActiveId(first.id);targeted({file:first.file,line:first.line,needle:first.oldText},'review',!p.demo)}
    document.title=p.name+'  —  Paper Lab'
    if(p.openError)toast(t('上次项目未能打开 · ','Could not open the last project · ')+stageText(p.openError),true)
    else if(p.skipped?.length)toast(t('部分文件未载入，请在项目设置中查看详情。','Some files were skipped. See Project settings for details.'),true)
    void compile(false,p,p.files)
    if(p.settings.provider!=='agy')void probe(p.settings.provider,p)
  }
  async function resolveDraft(restore:boolean){
    if(!project||!recovery)return
    try{
      const r=await action('recover',{savedAt:recovery.savedAt,restore})
      if(!same(project,latest.current.p))return
      const first=Object.keys(r.drafts)[0]
      if(first){
        const f={...project.files,...r.drafts}
        latest.current={p:project,f};setFiles(f);editFile(first);setHome(false);setFocus(null)
        setBuild(b=>b?{...b,stale:true}:b);hadDraft.current=true
        if(project.settings.autoCompile)void compile(false,project,f)
      }
      setRecovery(null)
      if(r.backup)toast(t('草稿副本已保留。可从命令菜单查看源文件备份。','Drafts backed up. Open source backups from the command palette.'))
      else if(first)toast(t('草稿已恢复到编辑器，按 Ctrl+S 保存。','Restored to the editor. Press Ctrl+S to save.'))
    }catch(e){throw Error(stageText(errText(e)))}
  }
  async function run(cmd:string,payload:any={}){
    const swap=['open','openFile','openPending','recent','create','demo','reload'].includes(cmd)
    if(opening.current||!same(project,latest.current.p))return null
    if(swap){
      if(writing.current){toast(t('请等待文件写入完成。','Wait for the file to finish saving.'),true);return null}
      opening.current=true;setBusy(true)
    }
    try{
      if(swap&&project){
        if(project.jobs.some(activeJob))throw Error(t('请先等待正在运行的任务完成或取消任务。','Finish or cancel active tasks before switching projects.'))
        const hasRequest=!!(prompt.trim()||prior||selection)
        if((hasRequest||changed)&&!await notice([
          changed?t('未保存的源码会留在本机草稿中，下次打开该项目时可以恢复。','Unsaved source edits will be kept locally for recovery next time.'):null,
          hasRequest?t('未发送的修订要求和选区将被清除。','The unsent request and selection will be cleared.'):null,
          t('是否继续？','Continue?')
        ].filter(Boolean).join(' ')))return null
        if(!same(project,latest.current.p))return null
        if(changed||hadDraft.current)await action('checkpoint',{drafts:saveDiff(latest.current.f,project.files)})
      }
      if(cmd==='job'){
        if(latest.current.f!==files)throw Error(t('稿件有新修改，请核对后再提交。','The source has changed. Check it before submitting.'))
        const s=payload.selection
        if(s&&s.kind!=='source'&&(!s.fingerprint||!build?.ok||compiling||build.stale||s.fingerprint!==build.fingerprint)){
          throw Error(t('PDF 选区已过期，请重新编译并选择内容。','The PDF selection is out of date. Compile and select it again.'))
        }
      }
      const r=await action(cmd,payload)
      if(!same(project,latest.current.p))return null
      if(swap&&r)activate(r)
      if(cmd==='sync')setProject(p=>p?{...p,...r}:p)
      if(cmd==='forgetRecent'&&r)setProject(p=>p?{...p,recent:r}:p)
      if(cmd==='newFile'&&r){
        setProject(p=>p?{...p,files:{...p.files,[r]:''}}:p)
        setFiles(f=>({...f,[r]:''}));setCurrent(r);setMode(m=>m==='pdf'?'split':m)
        setBuild(b=>b?{...b,stale:true}:b)
        if(project?.settings.autoCompile){
          clearTimeout(compileTimer.current)
          compileTimer.current=window.setTimeout(()=>void compile(),300)
        }
      }
      return r
    }catch(e){
      if(same(project,latest.current.p)){
        if(project)report(e);else setFailure(stageText(errText(e)))
      }
      return null
    }finally{
      if(swap){opening.current=false;setBusy(false)}
    }
  }
  async function save(){
    const {p,f}=latest.current
    if(!p||opening.current||writing.current||!same(project,p))return
    const diff=saveDiff(f,p.files)
    if(!Object.keys(diff).length){toast(t('所有文件均已保存','All changes saved.'));return}
    writing.current=true
    try{
      const r=await request(p,'save',{drafts:diff})
      const {p:active,f:now}=latest.current
      if(!active||!same(active,p))return
      const names:string[]=Array.isArray(r)?r:r.saved
      const saved={...active.files,...Object.fromEntries(names.map(name=>[name,diff[name]]))}
      const next={...active,files:saved}
      latest.current={p:next,f:now}
      setProject(v=>v&&same(v,p)?{...v,files:saved}:v)
      if(!Array.isArray(r))toast(t('已保存 '+names.length+' 个文件，其余未写入。','Saved '+names.length+' files. Other changes remain in the editor. ')+stageText(r.error),true)
      else toast(t('已保存 '+names.length+' 个文件','Saved '+names.length+(names.length===1?' file.':' files.')))
      if(next.settings.autoCompile&&lastCompiled.current!==now)void compile(false,next,now)
      if(now===f&&Array.isArray(r)){
        ++draftId.current
        await request(p,'checkpoint',{drafts:{}})
        if(same(p,latest.current.p)&&latest.current.f===now)hadDraft.current=false
      }
    }catch(e){if(same(p,latest.current.p))report(e)}
    finally{writing.current=false}
  }
  async function configure(s:Settings,entry?:string){
    if(!project)return
    if(opening.current||writing.current)throw Error(t('请稍后重试。','Please try again in a moment.'))
    const r:Project=await action('settings',{settings:s,entry})
    if(!same(project,latest.current.p))return
    const match=r.settings.localPort===project.localPort
    const next={...r,codexAuth:project.codexAuth,...(match?{localModels:project.localModels,localPort:project.localPort}:{})}
    latest.current.p=next;setProject(next)
    if(s.provider!=='agy')void probe(s.provider,next)
    if(modal==='models'||s.provider!==project.settings.provider||s.models[s.provider]!==project.settings.models[s.provider]||s.localPort!==project.settings.localPort){
      setProviderState(s.provider);setModel(r.settings.models[s.provider])
    }
    if(modal==='models'||s.effort!==project.settings.effort)setEffort(s.effort)
    const change=r.entry!==project.entry
    if(change||s.engine!==project.settings.engine||s.onlineTex!==project.settings.onlineTex||s.autoCompile&&!project.settings.autoCompile){
      if(change){resetPreview();setCurrent(r.entry);setPanelState('review')}
      void compile(true,next,latest.current.f)
    }else if(!s.autoCompile)clearTimeout(compileTimer.current)
  }
  async function revise(i:Pick<Item,'file'|'id'|'newText'|'oldText'>,op:string,value?:string){
    if(!project||writing.current||opening.current||!same(project,latest.current.p))return
    writing.current=true
    try{
      const expected=files[i.file]
      const result=await action('review',{id:i.id,action:op,value,expected})
      const {p,f}=latest.current
      if(!p||!same(p,project))return
      const next={...p,items:result.items,jobs:result.jobs}
      if(result.change){
        const {file,text,line}=result.change
        const edited=f[file]!==expected
        const newFiles=edited?f:{...f,[file]:text}
        next.files={...p.files,[file]:text}
        latest.current={p:next,f:newFiles}
        setFiles(newFiles)
        if(edited){
          toast(t('操作已完成，新输入保留在草稿中。请核对后再保存。','Change applied. Newer edits were kept as a draft. Check them before saving.'),true)
        }else{
          const applied=op==='merge'||op==='applyTranslation'
          targeted({file,line,needle:applied?(i.newText||undefined):i.oldText},applied?'sync':'review')
          toast(applied?t('已备份并合入，可在历史中撤销','Backed up and applied. Undo in History.'):t('已撤销合入，建议回到待审列表','Reverted. The suggestion is pending again.'))
        }
        setBuild(b=>b?{...b,stale:true}:b)
        void compile(false,next,newFiles)
      }
      setProject(next)
      if(op==='ignore'){setActiveId('');setFocus(null);toast(t('已忽略，可从历史恢复','Dismissed. Restore in History.'))}
      if(op==='restore'){setActiveId(i.id);toast(t('建议已恢复','Suggestion restored.'))}
      if(result.warning)toast(stageText(result.warning),true)
    }catch(e){if(same(project,latest.current.p))report(e)}
    finally{writing.current=false}
  }
  async function check(dims:string[],ref?:{name:string;text:string}){
    if(!project||!dims.length||opening.current)return false
    let submitted=0
    try{
      const remote=provider!=='ollama'
      if(remote&&provider!=='lmstudio'&&!project.available[provider])throw Error(t('未检测到所选工具，请检查安装或切换模型。','The selected tool is missing. Check the installation or switch tools.'))
      if(project.jobs.filter(activeJob).length+dims.length>24)throw Error(t('排队任务较多，请等待部分任务完成。','The queue is busy. Wait for a few tasks to finish.'))
      const destination=provider==='gpt'?t('GPT（通过本机 Codex）','GPT via Codex'):provider==='lmstudio'?
        localEndpoint(project.settings.localPort)+t('（本机服务可能转发至云端）',' (the service may forward to the cloud)'):providerName(provider)
      const pdfText=build?.ok&&!build.stale&&!compiling?pages.join('\f').slice(0,40000):''
      const extras=[
        changed?t('未保存的编辑','unsaved edits'):'',
        pdfText?t('PDF 文字摘录','PDF text'):'',
        ref?.text?t('参照文献摘录','attached reference text'):'',
        dims.includes('data')&&project.settings.sendData?t('数据文件摘录','data extracts'):'',
        dims.includes('cite')?t('已引用文献条目','cited references'):'',
        dims.includes('layout')?t('编译诊断','build diagnostics'):''
      ].filter(Boolean).join(t('、',', '))
      const names=dims.map(dimensionName).join(t('、',', '))
      const msg=t(`将向 ${destination} 发送当前文稿相关源码、校对指南、审阅视角和术语表${extras?'，以及'+extras:''}。${names}共 ${dims.length} 项，每项单独请求，可能消耗账号额度。`,
        `Send the relevant source, guides, reviewer profile and glossary${extras?', plus '+extras:''} to ${destination}? ${names} will use ${dims.length} separate request(s) and may use your account quota.`)
      if(remote&&!await notice(msg))return false
      if(!same(project,latest.current.p)||opening.current)return false
      if(latest.current.f!==files)throw Error(t('稿件有新修改，请确认后再提交。','The source changed. Review it before submitting.'))
      for(const dim of dims){
        await action('job',{provider,model,effort,type:'proof',dim,drafts:dirty,reference:ref?.text,referenceName:ref?.name,pdfText,fingerprint:pdfText?build?.fingerprint:undefined})
        submitted++
      }
      if(!same(project,latest.current.p))return false
      toast(t('已提交 '+dims.length+' 项校对','Submitted '+dims.length+' check'+(dims.length===1?'':'s')+'.'))
      if(panel!=='proof')setPanelState('proof')
      return true
    }catch(e){
      if(same(project,latest.current.p))toast((submitted?t('已提交 '+submitted+' 项，其余未提交。','Submitted '+submitted+' checks. The rest were skipped. '):'')+stageText(errText(e)),true)
      return false
    }
  }
  function changeSource(file:string,text:string){
    const p=latest.current.p
    if(!p||opening.current||!same(p,project)||!canEdit(file))return
    const f={...latest.current.f,[file]:text}
    latest.current={p,f}
    setFiles(f);setBuild(b=>b?{...b,stale:true}:b)
    setFocus(null)
    window.clearTimeout(compileTimer.current)
    if(p.settings.autoCompile)compileTimer.current=window.setTimeout(()=>void compile(),950)
  }
  function handlePages(a:string[]){
    setPages(a)
    setBuild(b=>b?.ok?{...b,pages:a.length}:b)
  }
  async function exportPdf(){
    if(!build?.ok||build.stale||compiling){toast(t('请先完成当前版本的编译','Compile the current version first.'),true);return}
    const path=await run('export',{fingerprint:build.fingerprint})
    if(path)toast(t('PDF 已导出 · ','Exported PDF · ')+path)
  }
  useEffect(()=>{
    if(!window.paper){setFailure(t('请双击 Paper Lab.exe 启动桌面工作台。','Double-click Paper Lab.exe to start the desktop app.'));return}
    const off=window.paper.listen(data=>{
      if(data.openRequested){setPending(true);return}
      const {p,f}=latest.current
      if(!p||p.id!==data.id||(data.session&&p.session!==data.session))return
      if(data.prepareClose){
        void request(p,'finishClose',{token:data.prepareClose,drafts:saveDiff(f,p.files)}).catch(report)
        return
      }
      if(data.warning)toast(stageText(data.warning),true)
      if(data.translationPreview){receivePreview(data.translationPreview);return}
      if(data.items&&data.jobs){
        retainPreviews(data.jobs)
        if(!data.warning&&!document.querySelector('.tr-dialog[open]')){
          const previous=p.jobs.filter(j=>j.type==='translation'&&activeJob(j))
          const ended=previous.length&&data.jobs.find(j=>j.type==='translation'&&(j.status==='done'||j.status==='failed')&&previous.some(old=>old.id===j.id))
          if(ended)toast(ended.status==='done'?t('翻译完成','Translation ready'):
            t('翻译未完成','Translation failed'),ended.status==='failed',ended.id)
        }
        setProject(v=>v&&same(v,p)?{...v,items:data.items,jobs:data.jobs}:v)
      }
    })
    request(null,'init').then(activate).catch(e=>setFailure(stageText(errText(e))))
    return off
  },[])
  useEffect(()=>{if(project)void action('locale').catch(()=>{})},[lang,project?.session])
  useEffect(()=>{
    if(!pending||!project||busy||modal||commands||recovery||translation)return
    setPending(false);void run('openPending')
  },[pending,!!project,busy,modal,commands,recovery,translation])
  useEffect(()=>{
    if(project)void action('dirty',{dirty:!!changed}).catch(()=>{})
  },[!!changed,project?.id,project?.session])
  useEffect(()=>{
    if(!project||recovery||(!changed&&!hadDraft.current))return
    const id=++draftId.current
    if(changed){hadDraft.current=true;setDraftStatus('pending')}
    const timeout=window.setTimeout(()=>{
      if(writing.current&&latest.current.f!==files)return
      void action('checkpoint',{drafts:dirty}).then(()=>{
        if(id!==draftId.current||!same(project,latest.current.p))return
        hadDraft.current=!!changed;setDraftStatus('saved')
      }).catch(e=>{
        if(id!==draftId.current||!same(project,latest.current.p))return
        setDraftStatus('failed');report(e)
      })
    },changed?700:0)
    return ()=>{window.clearTimeout(timeout);if(draftId.current===id)++draftId.current}
  },[dirty,project?.session,recovery])
  useEffect(()=>{
    const key=(e:KeyboardEvent)=>{
      const ctx=calls.current
      if(!ctx||e.defaultPrevented||e.isComposing||opening.current||document.querySelector('dialog[open]'))return
      if((e.metaKey||e.ctrlKey)&&!e.altKey){
        switch(e.key.toLowerCase()){
          case 'k':e.preventDefault();ctx.showCommands();break
          case 'n':e.preventDefault();ctx.openModal('project');break
          case 'o':e.preventDefault();void ctx.run('open');break
          case 's':e.preventDefault();void ctx.save();break
          case 'b':e.preventDefault();setHome(false);ctx.compile();break
          case 'e':if(e.shiftKey){e.preventDefault();ctx.exportPdf()}break
          case ',':e.preventDefault();ctx.openModal('settings');break
          case '1':e.preventDefault();setHome(false);setMode('pdf');break
          case '2':e.preventDefault();setHome(false);setMode('split');break
          case '3':e.preventDefault();setHome(false);setMode('source');break
        }
      }
      if(e.key==='F1'){e.preventDefault();ctx.openModal('help')}
    }
    window.addEventListener('keydown',key)
    return ()=>window.removeEventListener('keydown',key)
  },[])
  if(!project)return <div className="launch"><img src="./mark.svg" alt=""/><h1><img className="wordmark" src="./wordmark.svg" alt="Paper Lab"/></h1>{failure?<><p>{failure}</p>{window.paper&&<button className="primary" onClick={()=>void run('open')}>{t('打开本地项目','Open local project')}</button>}</>:<><LoaderCircle className="spin"/>{t('正在载入本地项目…','Opening local project…')}</>}</div>
  const ctx:StudioCtx={project,files,settings:project.settings,dirty,currentFile:current,build,compiling,pages,models,panel,setPanel,activeId,setActiveId,highlight,
    jobId,setJobId,selection,setSelection,prompt,setPrompt,prior,setPrior,action,run,toast,report,notice,jump,openModal,revise,configure,reviewJob,startRevision,showTranslation,applyTranslation,
    check,compile:()=>void compile(true),setGuide,provider,setProvider,model,setModel,effort,setEffort,probe:(only,port)=>probe(only,project,port),exportPdf,save,editFile,reviewFilter,setReviewFilter,showHome,showCommands}
  calls.current=ctx
  return <Ctx.Provider value={ctx}><MathProvider key={project.session||project.id} files={files} entry={project.entry} numbers={build?.ok&&!build.stale&&!compiling?build.notation:undefined}>
    <div className="workstage" hidden={home} inert={home||busy}>
      <Shell mode={mode} setMode={setMode} focus={focus} clearFocus={()=>setFocus(null)} goodBuild={goodBuild} changeSource={changeSource} onText={handlePages} draftStatus={draftStatus}/>
    </div>
    {home&&<Welcome resume={resume} onClose={()=>setHome(false)}/>}
    {commands&&<Commands close={()=>setCommands(false)} setMode={setMode}/>}
    {translation&&<Translation initial={translation} close={()=>setTranslation(null)} errorMessage={message?.error?message.text:''}/>}
    {recovery&&<DraftRecovery value={recovery} resolve={resolveDraft}/>}
    {modal&&<Dialogs key={modal} modal={modal} guide={guide} confirmation={confirmation} decide={decide} errorMessage={message?.error?message.text:''}/>}
    {message&&!modal&&!commands&&!recovery&&!translation&&<div className={'toast '+(message.error?'error':'')} role={message.error?'alert':'status'}>
      {message.error?<AlertCircle/>:<Check/>}<span>{message.text}</span>
      {message.translationId&&<button className="toast-open" onClick={()=>showTranslation(undefined,message.translationId)}>
        {message.error?t('查看详情','Details'):t('查看译文','View translation')}</button>}
      <button aria-label={t('关闭','Close')} className="icon" onClick={()=>setMessage(null)}><X/></button>
    </div>}
  </MathProvider></Ctx.Provider>
}

class Boundary extends React.Component<{children:React.ReactNode},{error:string}>{
  state={error:''}
  static getDerivedStateFromError(e:Error){return {error:e.message}}
  render(){return this.state.error?<div className="launch"><h2>{t('窗口加载异常','The workspace could not be displayed')}</h2><p>{stageText(this.state.error)}</p><button onClick={()=>location.reload()}>{t('重新载入工作台','Reload workspace')}</button></div>:this.props.children}
}
createRoot(document.getElementById('root')!).render(<Boundary><App/></Boundary>)
