import fs from 'node:fs'
import path from 'node:path'
import {randomUUID} from 'node:crypto'
import {settingsFor,dimensionsById,providers,transportFor} from '../core/guides.mjs'
import {readRecovery,saveRecovery,clearRecovery} from './recovery.mjs'
import {applyPatch,makePatch,locate,unsafeTex,createLineLookup,createPatchLocator} from '../core/patches.mjs'
import {translationContext,translationSelection,translationTitle} from '../core/translation.mjs'
import {reusableTranslation} from '../core/translationReuse.mjs'
import {protectTex,canReplaceTex} from '../core/translationTex.mjs'
import {safeRelative,scan,encode,folder,inside,readJSON,putJSON,digest,atomic,editableName,detectTools,packagedCodex} from './io.mjs'
import {Compiler} from './engine.mjs'
import {modelRun,ollamaModels,codexLogin} from './providers.mjs'
import {localModels,localPort} from './localChat.mjs'
import {connectionModel,connectionDefaults,needsCLI,testSample} from './connections.mjs'

const uid=()=>randomUUID().slice(0,15)
const now=()=>Date.now()
function requestSettings(input,settings,translation){
  const provider=input.provider??settings.provider
  if(!Object.hasOwn(providers,provider))throw Error('请选择有效的任务。')
  const requested=input.model??settings.models[provider]??''
  const transport=transportFor(provider)
  const quick=translation&&transport==='codex'&&input.quick!==false
  return {provider,transport,model:connectionModel(provider,requested,input.locale),
    ...(provider==='lmstudio'?{localPort:localPort(settings.localPort)}:{}),
    effort:quick?'low':input.effort??settings.effort,quick}
}
const translationKey=(input,selection,snapshot)=>({
  targetLanguage:input.targetLanguage,translationVersion:1,
  ...(selection.kind==='source'?{sourceDigest:digest(snapshot.files[selection.file])}:{})
})
function savedState(file,fallback,valid){
  try{
    const state=readJSON(file,fallback)
    if(state===fallback||valid(state))return state
  }catch(error){if(!(error instanceof SyntaxError))throw error}
  // Never discard a malformed file or let it trap the app in a startup loop.
  fs.renameSync(file,file+'.corrupt-'+uid())
  return fallback
}
const statusActive=j=>j.status==='running'||j.status==='queued'
export class Workspace {
  constructor({data,res,notify=()=>{},cache,customTools,runModel=modelRun}) {
    this.data=folder(path.resolve(data));this.res=path.resolve(res)
    this.notify=notify
    this.tools=customTools||detectTools(this.res)
    this.customTools=!!customTools
    this.connectionFile=path.join(this.data,'connection-default.json')
    this.connectionTest=null
    this.engine=new Compiler({res:this.res,data:this.data,tools:this.tools,cache})
    this.launcher=runModel
    this.queue=[];this.controllers=new Map();this.gavePriority=false
    this.entryList=path.join(this.data,'recent.json')
    this.recent=savedState(this.entryList,[],Array.isArray).filter(r=>typeof r?.root==='string'&&path.isAbsolute(r.root)&&fs.existsSync(r.root))
  }
  running(){return this.queue.length+this.controllers.size}
  initial(){return this.recent[0]?this.open(this.recent[0].root,this.recent[0].demo):this.demo()}
  openTarget(target){
    if(typeof target!=='string'||!path.isAbsolute(target)||/^\\\\/.test(target)||target.includes('\0'))throw Error('请使用本机 LaTeX 项目路径。')
    const resolved=fs.realpathSync(target)
    if(fs.statSync(resolved).isDirectory())return this.open(resolved)
    if(!/\.(tex|ltx)$/i.test(resolved))throw Error('请指定 LaTeX 项目文件夹或主文档。')
    return this.open(path.dirname(resolved),false,path.basename(resolved))
  }
  demo(fresh=false){
    const base=folder(path.join(this.data,'samples'))
    const root=path.join(base,'adaptive-router-paper'+(fresh?'-'+uid().slice(0,5):''))
    if(!fs.existsSync(root))fs.cpSync(path.join(this.res,'example'),root,{recursive:true})
    return this.open(root,true)
  }
  create(dir,title,lang='en'){
    if(this.running())throw Error('仍有修订或校对任务在运行，请先等待完成或取消任务。')
    title=title.trim()
    if(!title||title.length>70||title.includes('/'))throw Error('请输入简短的项目文件夹名称。')
    const root=inside(fs.realpathSync(dir),title)
    if(fs.existsSync(root))throw Error('已有同名目录，请换一个名称。')
    fs.mkdirSync(root)
    const zh=lang==='zh'
    const tex=String.raw`\documentclass[11pt]{article}
\usepackage[margin=1in]{geometry}
\usepackage{amsmath,graphicx,booktabs}
${zh?'\\usepackage{xeCJK}\n\\IfFontExistsTF{SimSun}{\\setCJKmainfont[BoldFont=SimHei]{SimSun}}{\\setCJKmainfont[BoldFont=FandolSong-Bold.otf]{FandolSong-Regular.otf}}\n\\renewcommand{\\abstractname}{摘要}':''}
\title{${zh?'论文标题':'Untitled manuscript'}}
\author{${zh?'匿名作者':'Anonymous Authors'}}
\date{}
\begin{document}
\maketitle
\begin{abstract}
${zh?'在这里概括问题、方法和主要发现。':'Describe the problem, approach and main findings here.'}
\end{abstract}

\section{${zh?'引言':'Introduction'}}
${zh?'从研究问题和已有证据开始。':'Start with your research question and the evidence so far.'}

\section{${zh?'方法':'Method'}}
${zh?'描述研究设计。':'Describe the study design.'}

\section{${zh?'结果':'Results'}}
${zh?'报告结果和不确定性。':'Report results and uncertainty.'}

\section{${zh?'结论':'Conclusion'}}
${zh?'说明结论的适用范围。':'State the scope of the conclusions.'}
\end{document}
`
    fs.writeFileSync(path.join(root,'main.tex'),tex,{flag:'wx'})
    fs.writeFileSync(path.join(root,'references.bib'),'% BibTeX\n',{flag:'wx'})
    return this.open(root,false)
  }
  open(dir,demo=false,selectedEntry=''){
    if(this.running())throw Error('仍有修订或校对任务在运行，请先等待完成或取消任务。')
    const root=fs.realpathSync(dir)
    if(path.parse(root).root===root||root===this.data||root===this.res)throw Error('请选择独立的 LaTeX 项目目录。')
    const id=digest(process.platform==='win32'?root.toLowerCase():root).slice(0,16)
    const stateDir=folder(path.join(this.data,'projects',id))
    const store=path.join(stateDir,'review.json')
    const old=savedState(store,null,r=>r&&typeof r==='object'&&Array.isArray(r.items||[])&&Array.isArray(r.jobs||[]))
    const {files,entry,meta,assets,skipped}=scan(root)
    if(selectedEntry&&!Object.hasOwn(files,selectedEntry))throw Error('指定的主文件无法读取，请检查文件编码。')
    const chosen=selectedEntry||(old?.entry&&Object.hasOwn(files,old.entry)?old.entry:entry)
    let initial=old?.settings
    if(!initial){
      const saved=savedState(this.connectionFile,null,s=>s&&Object.hasOwn(providers,s.provider)&&s.models&&typeof s.models==='object')
      if(saved)try{initial=connectionDefaults(saved)}catch{}
    }
    const settings=settingsFor(initial,demo)
    const items=old?.items||[],jobs=old?.jobs||[]
    for(const j of jobs)if(statusActive(j)){j.status='cancelled';j.stage='上次运行已中断'}
    const name=/^(source|src|latex|tex)$/i.test(path.basename(root))?path.parse(chosen).name:path.basename(root)
    const project={id,session:uid(),root,name,demo:!!demo,files,assets,skipped,entry:chosen,settings,items,jobs}
    // Preserve all originals before upgrading a previous default or tutorial history.
    if(old&&old.suggestionVersion!==2&&
       (old.settings?.provider==='local'||jobs.some(j=>j.provider==='local'))){
      const archive=path.join(stateDir,'review.before-codex.json')
      if(!fs.existsSync(archive))fs.copyFileSync(store,archive,fs.constants.COPYFILE_EXCL)
      const legacy=jobs.filter(j=>j.provider==='local')
      const oldIds=new Set(legacy.map(j=>j.id))
      const untouched=new Set(legacy.filter(j=>j.sample&&
        !jobs.some(k=>k.priorId===j.id)&&
        items.filter(i=>i.jobId===j.id).every(i=>i.status==='pending'&&!i.edited&&!i.log?.length&&!i.alsoBy?.length)
      ).map(j=>j.id))
      for(const j of legacy)j.archived=true
      for(let k=items.length-1;k>=0;k--){
        const i=items[k]
        if(untouched.has(i.jobId)){items.splice(k,1);continue}
        if(oldIds.has(i.jobId)&&i.status==='pending'&&!i.edited&&!i.log?.length&&!i.alsoBy?.length){
          i.status='ignored';i.updated=now()
        }
      }
      for(let k=jobs.length-1;k>=0;k--)if(untouched.has(jobs[k].id))jobs.splice(k,1)
    }
    const recent=[{id,root,demo:!!demo,name:project.name},...this.recent.filter(r=>r.id!==id)].slice(0,10)
    putJSON(store,{suggestionVersion:2,entry:chosen,settings,items,jobs})
    putJSON(this.entryList,recent)
    this.connectionTest?.controller.abort()
    this.p=project;this.meta=meta;this.store=store;this.stateDir=stateDir
    this.recent=recent;this.build=null;this.latest=null;this.compileNumber=0
    return this.openView()
  }
  openView(){
    const view=this.public()
    this.pendingRecovery=null
    try{
      const saved=readRecovery(this.stateDir,this.p)
      if(saved){
        // A save that made it to disk just before a crash needs no recovery.
        for(const [name,text] of Object.entries(saved.conflicts))if(text===this.p.files[name])delete saved.conflicts[name]
        if(Object.keys(saved.drafts).length||Object.keys(saved.conflicts).length){
          this.pendingRecovery=saved
          view.recovery=saved
        }else clearRecovery(this.stateDir)
      }
    }catch(e){view.skipped=[...view.skipped,'草稿恢复失败 · '+e.message]}
    return view
  }
  checkpoint(drafts){
    if(this.pendingRecovery)throw Error('请先处理发现的未保存草稿。')
    return saveRecovery(this.stateDir,this.p,this.drafts(drafts))
  }
  resolveRecovery({savedAt,restore}){
    const data=this.pendingRecovery
    if(!data||savedAt!==data.savedAt||typeof restore!=='boolean')throw Error('恢复记录已经改变，请重新打开项目。')
    const archive=restore?data.conflicts:{...data.drafts,...data.conflicts}
    let backup
    if(Object.keys(archive).length){
      backup=folder(path.join(this.stateDir,'backups',now()+'-'+uid()+'-recovered'))
      for(const [name,text] of Object.entries(archive))atomic(inside(backup,name),text)
    }
    const drafts=restore?{...data.drafts}:{}
    saveRecovery(this.stateDir,this.p,drafts)
    this.pendingRecovery=null
    return {drafts,backup}
  }
  forgetRecent(id){
    const next=this.recent.filter(p=>p.id!==id)
    putJSON(this.entryList,next)
    this.recent=next
    return next
  }
  recentOpen(id) {
    const r=this.recent.find(r=>r.id===id)
    if(!r)throw Error('未找到最近的项目。')
    return this.open(r.root,r.demo)
  }
  public(){return {...this.p,recent:this.recent,available:{...Object.fromEntries(Object.entries(this.tools).map(([k,x])=>[k,!!x])),gpt:!!this.tools.codex}}}
  async probe(only,port=this.p?.settings.localPort) {
    const fresh=this.customTools?this.tools:detectTools(this.res)
    const gpt=!only||transportFor(only)==='codex'
    const local=!only||only==='lmstudio'
    if(local)port=localPort(port)
    if(!fresh.codex&&!this.customTools){
      if(this.tools.codex&&fs.existsSync(this.tools.codex))fresh.codex=this.tools.codex
      else if(gpt)fresh.codex=await packagedCodex()
    }
    if(!this.customTools)Object.assign(this.tools,fresh)
    const [models,codexAuth,ids]=await Promise.all([
      !only||only==='ollama'?ollamaModels():[],
      gpt?codexLogin(fresh.codex):undefined,
      local?localModels(port):undefined
    ])
    return {available:{...Object.fromEntries(Object.entries(this.tools).map(([k,x])=>[k,!!x])),gpt:!!fresh.codex,
      ollama:!!this.tools.ollama||models.length>0,...(local?{lmstudio:ids.length>0}:{})},
      models,codexAuth,...(local?{localModels:ids,localPort:port}:{})}
  }
  testConnection(input){return testSample(this,input)}
  cancelConnectionTest({requestId}){
    if(!this.connectionTest||this.connectionTest.requestId!==requestId)return false
    this.connectionTest.controller.abort()
    return true
  }
  persist(notify=false){
    const {id,entry,settings,items,jobs}=this.p
    putJSON(this.store,{suggestionVersion:2,entry,settings,items,jobs})
    if(notify)this.notify({id,session:this.p.session,items,jobs})
  }
  setSettings({settings,entry}){
    const oldEntry=this.p.entry, oldSettings=this.p.settings
    if(entry!=null&&(!Object.hasOwn(this.p.files,entry)||!/\.(tex|ltx)$/i.test(entry)))throw Error('入口文件不可用。')
    if(settings){
      if(!['tectonic','xelatex','lualatex','pdflatex'].includes(settings.engine)||!Object.hasOwn(providers,settings.provider))throw Error('工具选项无效。')
      if(JSON.stringify(settings).length>300000)throw Error('项目指南过长。')
      const port=localPort(settings.localPort)
      const clean=settingsFor({...settings,localPort:port},this.p.demo)
      for(const name of Object.keys(providers))clean.models[name]=connectionModel(name,clean.models[name])
      this.p.settings=clean
    }
    if(entry)this.p.entry=entry
    let persisted=false
    try{
      this.persist()
      persisted=true
      if(settings?.saveModelDefault===true)putJSON(this.connectionFile,connectionDefaults(this.p.settings))
    }catch(e){
      this.p.entry=oldEntry;this.p.settings=oldSettings
      if(persisted)this.persist()
      throw e
    }
    if(this.p.entry!==oldEntry||this.p.settings.engine!==oldSettings.engine||this.p.settings.onlineTex!==oldSettings.onlineTex){
      ++this.compileNumber;this.latest=null;this.build=null
    }
    return this.public()
  }
  addFile(name){
    safeRelative(name)
    if(!editableName.test(name))throw Error('仅支持新增 TeX、BibTeX、样式、文本与数据文件。')
    const p=inside(this.p.root,name)
    if(fs.existsSync(p))throw Error('该文件已经存在。')
    folder(path.dirname(p))
    fs.writeFileSync(p,'',{flag:'wx'})
    this.p.files[name]='';this.meta[name]={hash:digest(''),eol:'\n'}
    return name
  }
  checkDisk(file){
    if(!Object.hasOwn(this.p.files,file))throw Error('项目内没有指定源码。')
    const p=inside(this.p.root,file)
    if(!fs.existsSync(p)||digest(fs.readFileSync(p))!==this.meta[file].hash)throw Error(file+' 已被外部程序修改，未覆盖。请先复制草稿，再重新载入。')
    return p
  }
  writeSource(file,text,tag) {
    const dest=this.checkDisk(file)
    const meta=this.meta[file]
    const backup=now()+'-'+uid().slice(0,8)+'-'+tag
    const folderPath=folder(path.join(this.stateDir,'backups',backup))
    const orig=inside(folderPath,file)
    folder(path.dirname(orig))
    fs.copyFileSync(dest,orig,fs.constants.COPYFILE_EXCL)
    const bytes=encode(text,meta)
    atomic(dest,bytes,{expect:meta.hash})
    this.p.files[file]=text
    if(this.latest?.files[file]!==text)this.latest=null
    meta.hash=digest(bytes)
    return {backup,beforeHash:digest(fs.readFileSync(orig)),afterHash:meta.hash}
  }
  drafts(input={}){
    const out={}
    for(const [file,text] of Object.entries(input)){
      if(!Object.hasOwn(this.p.files,file)||typeof text!=='string'||text.length>8000000||text.includes('\x00'))throw Error('草稿无效或过大。')
      if(text!==this.p.files[file])out[file]=text
    }
    return out
  }
  save(drafts) {
    const changes=this.drafts(drafts)
    for(const file of Object.keys(changes))this.checkDisk(file)
    const saved=[]
    for(const [file,text] of Object.entries(changes)){
      try{this.writeSource(file,text,'save');saved.push(file)}
      catch(e){
        if(!saved.length)throw e
        return {saved,error:file+' · '+e.message}
      }
    }
    return saved
  }
  async compile({drafts,force=false}={}) {
    const p=this.p, token=++this.compileNumber
    const files={...p.files,...this.drafts(drafts)}
    const result=await this.engine.run({...p,files},force)
    if(result.superseded||this.p!==p||token!==this.compileNumber)return {superseded:true}
    const {bytes,sync,...meta}=result
    this.build=meta
    this.latest=meta.ok?{bytes,files,entry:p.entry,fingerprint:meta.fingerprint}:null
    return result
  }
  exportPdf(dest,fingerprint) {
    const cur=this.latest
    if(!cur||!cur.bytes||cur.fingerprint!==fingerprint||cur.entry!==this.p.entry)throw Error('请先重新编译，再导出当前 PDF。')
    if(!/\.pdf$/i.test(dest))throw Error('导出文件应为 PDF。')
    if(fs.lstatSync(dest,{throwIfNoEntry:false})?.isSymbolicLink())throw Error('请选择正常的 PDF 保存位置。')
    const target=path.join(fs.realpathSync(path.dirname(dest)),path.basename(dest)).toLowerCase()
    const ownPdf=path.resolve(this.p.root,this.p.entry).replace(/\.(tex|ltx)$/i,'.pdf').toLowerCase()
    if(this.p.assets.some(a=>path.resolve(this.p.root,a.name).toLowerCase()===target)&&target!==ownPdf)throw Error('该 PDF 是项目附件，请更换导出名称。')
    atomic(dest,cur.bytes)
    return dest
  }
  exportReport(dest,markdown){
    if(!/\.md$/i.test(dest)||typeof markdown!=='string')throw Error('请选择 Markdown 文件。')
    if(markdown.length>8000000)throw Error('审阅记录超过导出大小限制。')
    if(fs.lstatSync(dest,{throwIfNoEntry:false})?.isSymbolicLink())throw Error('请勿覆盖链接文件。')
    const target=path.join(fs.realpathSync(path.dirname(dest)),path.basename(dest)).toLowerCase()
    if([...Object.keys(this.p.files),...this.p.assets.map(a=>a.name)].some(f=>path.resolve(this.p.root,f).toLowerCase()===target))throw Error('请另选位置，不要覆盖项目源文件。')
    atomic(dest,markdown)
    return dest
  }
  snapshot(drafts) {
    const {files,entry,settings}=this.p
    // Source values are immutable strings. Keep an isolated key map and
    // share the actual text across simultaneous proofing dimensions.
    return {files:{...files,...this.drafts(drafts)},entry,...structuredClone({settings,build:this.build?{ok:this.build.ok,diagnostics:this.build.diagnostics}:null})}
  }
  currentPDF(fingerprint,files){
    return !!this.latest&&this.latest.fingerprint===fingerprint&&this.latest.entry===this.p.entry&&
      Object.keys(files).every(name=>this.latest.files[name]===files[name])
  }
  translationLookup(input){
    try{
      if((input.provider??this.p.settings.provider)==='lmstudio'&&input.localPort!=null&&input.localPort!==this.p.settings.localPort)return {}
      if(!this.p.jobs.some(j=>j.type==='translation'&&j.translationVersion===1))return {}
      const snapshot={files:{...this.p.files,...this.drafts(input.drafts)}}
      const selection=translationSelection(snapshot,input)
      if(selection.kind==='text'&&!this.currentPDF(selection.fingerprint,snapshot.files))return {}
      const match=reusableTranslation(this.p.jobs,{selection,entry:this.p.entry,
        ...requestSettings(input,this.p.settings,true),...translationKey(input,selection,snapshot)})
      return match?{id:match.id}:{}
    }catch{return {}}
  }
  translationCheck({id,drafts}){
    const job=this.p.jobs.find(j=>j.id===id&&j.type==='translation')
    const s=job?.selection
    const reject=reason=>({canReplace:false,reason})
    if(job?.status!=='done'||s?.kind!=='source'||!job.translation)return reject('readonly')
    if(job.ids?.length)return reject('handled')
    if(job.translation.trim()===s.text.trim())return reject('identical')
    const source=this.p.files[s.file]
    if(drafts&&Object.hasOwn(drafts,s.file)&&drafts[s.file]!==source)return reject('dirty')
    if(job.entry!==this.p.entry||typeof source!=='string'||digest(source)!==job.sourceDigest||
        !source.startsWith(s.text,s.from))return reject('changed')
    try{this.checkDisk(s.file)}catch{return reject('changed')}
    try{this.checkTranslation(job,job.translation,source)}catch{return reject('protected')}
    return {canReplace:true,reason:'ready'}
  }
  checkTranslation(job,value,expected){
    const s=job?.selection,source=this.p.files[s?.file]
    if(job?.type!=='translation'||job.status!=='done'||s?.kind!=='source'||!/\.(?:tex|ltx|txt|md)$/i.test(s.file))
      throw Error('这份译文仅供查看和复制。')
    if(job.entry!==this.p.entry||typeof source!=='string'||digest(source)!==job.sourceDigest||
       !Number.isSafeInteger(s.from)||s.from<0||!source.startsWith(s.text,s.from))throw Error('翻译后原文或主文档已变化，请重新选择并翻译。')
    if(source!==expected)throw Error('该文件有未保存的编辑，请先保存草稿，再进行合入或撤销。')
    if(typeof value!=='string'||!value.trim()||value===s.text||value.length>30000||unsafeTex(value))
      throw Error('没有可安全替换的译文。')
    if(/\.(?:tex|ltx)$/i.test(s.file)){
      try{
        if(!canReplaceTex(source,s.from,s.from+s.text.length)||
          protectTex(s.text).restore(protectTex(value).masked)!==value)throw Error()
      }catch{throw Error('选区涉及受保护的 LaTeX 结构，译文只能复制。')}
    }
    return s
  }
  applyTranslation(id,expected){
    const p=this.p,job=p.jobs.find(j=>j.id===id)
    const s=this.checkTranslation(job,job?.translation,expected)
    if(job.ids?.length)throw Error('这份译文已经处理，请在历史中查看。')
    const patch=makePatch(p.files,{file:s.file,start:s.from,line:s.line,oldText:s.text,newText:job.translation,
      tier:3,dim:'terms',title:translationTitle(job),why:job.locale==='en'?'Applied a translation of the selected passage.':'已按确认替换选中的段落。'})
    if(!patch?.newText)throw Error('没有可安全替换的译文。')
    const item={...patch,id:uid(),jobId:job.id,status:'pending',created:now()}
    p.items.push(item);job.ids=[item.id]
    try{return this.revise({id:item.id,action:'merge',expected})}
    catch(e){
      if(item.status==='pending'){p.items.pop();job.ids=[]}
      throw e
    }
  }
  revise({id,action,value,expected}){
    if(action==='applyTranslation')return this.applyTranslation(id,expected)
    const p=this.p,item=p.items.find(i=>i.id===id)
    if(!item)throw Error('未找到建议，请刷新审阅面板。')
    const file=item.file, text=p.files[file]
    if(typeof text!=='string')throw Error('原文件已被移动。')
    let change=null
    if(action==='ignore'&&item.status==='pending')item.status='ignored'
    else if(action==='restore'&&['ignored','conflict'].includes(item.status)){
      if(locate(text,item)<0)throw Error('已找不到原文，请重新校对。')
      item.status='pending'
    }else if(action==='edit'&&item.status==='pending'){
      if(typeof value!=='string'||value.length>30000||value===item.oldText)throw Error('请填写不同于原文的有效修改。')
      item.newText=value
      item.edited=true
    }else if((action==='merge'&&item.status==='pending')||(action==='undo'&&item.status==='merged')){
      if(expected!==text)throw Error('该文件有未保存的编辑，请先保存草稿，再进行合入或撤销。')
      const reverse=action==='undo'
      const origin=p.jobs.find(j=>j.id===item.jobId)
      if(!reverse&&origin?.type==='translation')this.checkTranslation(origin,item.newText,expected)
      if(!reverse&&unsafeTex(item.newText||''))throw Error('建议包含文件读写或动态命令，请在源码面板中手动核实。')
      const result=applyPatch(text,item,reverse)
      const log=this.writeSource(file,result.text,reverse?'undo':'merge')
      item.log=[...(item.log||[]),{...log,action,at:now(),line:result.line}]
      item.status=reverse?'pending':'merged'
      item.line=result.line
      item.start=result.start
      const n=reverse?item.oldText.length:item.newText.length
      item.left=result.text.slice(Math.max(0,result.start-72),result.start)
      item.right=result.text.slice(result.start+n,result.start+n+72)
      change={file,text:result.text,line:result.line}
      const locateAt=createPatchLocator(result.text),lineAt=createLineLookup(result.text)
      for (const alt of p.items) {
        if(alt.id===id||alt.file!==file||!['pending','conflict','merged'].includes(alt.status))continue
        const pos=locateAt(alt,alt.status==='merged')
        if(pos<0 && alt.status==='pending') {alt.status='conflict';alt.blockedBy=id}
        else if(pos>=0) {
          alt.start=pos;alt.line=lineAt(pos)
          if(alt.status==='conflict'&&alt.blockedBy===id&&reverse)alt.status='pending'
        }
      }
    }else throw Error('审阅状态已改变，请刷新列表。')
    item.updated=now()
    for(const job of p.jobs.filter(j=>j.id===item.jobId||j.ids?.includes(id))){
      job.archived=!p.items.some(i=>(i.jobId===job.id||job.ids?.includes(i.id))&&i.status==='pending')
    }
    let warning
    try{this.persist(true)}catch(e){
      if(!change)throw e
      warning='源码已写入，但审阅记录未保存 · '+e.message
    }
    return {change,items:p.items,jobs:p.jobs,warning}
  }
  addJob(input){
    const {type,dim,priorId}=input
    let selection=input.selection
    const translating=type==='translation'
    const {provider,model,transport,effort,quick,localPort:port}=requestSettings(input,this.p.settings,translating)
    const endpoint=port?{localPort:port}:{}
    if(port&&input.localPort!=null&&input.localPort!==port)throw Error('本机 API 端口已变更，请重新选择模型。')
    if(!['proof','revision','translation'].includes(type)||type==='proof'&&!Object.hasOwn(dimensionsById,dim))throw Error('请选择有效的任务。')
    if(translating&&(priorId||input.image||selection?.imageData||input.reference||input.referenceName||input.pdfText||dim))
      throw Error('翻译仅接受选中文字，请勿附带截图、附件或历史记录。')
    if(selection&&Object.hasOwn(selection,'imageData')){
      const {imageData,...textOnly}=selection
      selection=textOnly
    }
    const prompt=translating?'':String(input.prompt||'').trim().slice(0,8000)
    if(type==='revision'&&!prompt)throw Error('请输入修改要求。')
    if(!translating&&selection&&!Object.hasOwn(this.p.files,selection.file))throw Error('选区已失效。')
    const prior=this.p.jobs.find(j=>j.id===priorId)
    if(priorId&&(!prior||prior.type==='translation'))throw Error('上一轮任务不属于当前项目。')
    if(prior?.entry&&prior.entry!==this.p.entry)throw Error('已更换主文档，请重新选择内容。')
    const snapshot=this.snapshot(input.drafts)
    if(translating)selection=translationContext(snapshot,input).selection
    const fp=selection?.fingerprint||input.fingerprint
    if(fp&&!this.currentPDF(fp,snapshot.files))throw Error('PDF 选区已过期，请重新编译并选择内容。')
    if(selection?.kind==='source'&&Number.isInteger(selection.from)&&selection.text&&
       snapshot.files[selection.file].slice(selection.from,selection.from+selection.text.length)!==selection.text)throw Error('选区已改变，请重新选择。')
    const translation=translating?{quick,...translationKey(input,selection,snapshot)}:null
    if(translating&&input.reuse===true){
      const match=reusableTranslation(this.p.jobs,{...translation,...endpoint,entry:this.p.entry,selection,provider,model,effort})
      if(match)return match.id
    }
    if(needsCLI(provider)&&!this.tools[transport])throw Error('未检测到 '+providers[transport]+' 命令行，请安装并登录后在项目设置中刷新检测。')
    if(this.running()>=24)throw Error('排队任务较多，请等待部分任务完成。')
    const job={id:uid(),locale:input.locale==='en'?'en':'zh',entry:this.p.entry,num:(this.p.jobs.at(-1)?.num||0)+1,type,provider,transport,dim,model,effort,prompt,
      selection,priorId,turn:(prior?.turn||0)+1,referenceName:String(input.referenceName||'').slice(0,250),
      ...translation,...endpoint,
      title:translating?translationTitle(input):type==='proof'?dimensionsById[dim].name:prompt.slice(0,55),
      status:'queued',stage:'等待可用线程',created:now(),archived:false}
    const image=provider==='lmstudio'||provider==='dsh'?undefined:input.image
    if(image){
      if(typeof image!=='string'||image.length>=18000000||!/^data:image\/png;base64,[a-zA-Z0-9+/=]+$/.test(image))throw Error('截图过大或格式错误，请缩小选区后重试。')
      const bytes=Buffer.from(image.split(',')[1],'base64')
      if(bytes.length<24||bytes.subarray(0,8).toString('hex')!=='89504e470d0a1a0a')throw Error('选区截图无效，请重新选择。')
      {
        fs.writeFileSync(path.join(folder(path.join(this.stateDir,'images')),job.id+'.png'),bytes)
        job.hasImage=true
      }
    }
    const previous=prior&&prior.provider!=='local'?[prior.prompt,prior.summary,...this.p.items.filter(i=>i.jobId===prior.id).map(i=>i.oldText+' → '+i.newText)].join('\n'):''
    this.p.jobs.push(job)
    try{this.persist(true)}catch(e){
      this.p.jobs.pop()
      if(job.hasImage)try{fs.unlinkSync(path.join(this.stateDir,'images',job.id+'.png'))}catch{}
      throw e
    }
    this.queue.push({job,snapshot,extra:{previous,image:job.hasImage?image:null,reference:String(input.reference||'').slice(0,70000),pdfText:String(input.pdfText||'').slice(0,40000)}})
    this.pump()
    return job.id
  }
  readImage(id){
    const job=this.p.jobs.find(j=>j.id===id)
    if(!job?.hasImage)return null
    const f=path.join(this.stateDir,'images',job.id+'.png')
    return fs.existsSync(f)?'data:image/png;base64,'+fs.readFileSync(f).toString('base64'):null
  }
  pump() {
    while(this.controllers.size<4&&this.queue.length){
      // Let an interactive request go first, then always serve the oldest job.
      const priority=this.gavePriority?-1:this.queue.findIndex(t=>t.job.type==='translation')
      this.gavePriority=priority>0
      const task=priority>0?this.queue.splice(priority,1)[0]:this.queue.shift()
      const ctrl=new AbortController()
      this.controllers.set(task.job.id,ctrl)
      this.start(task,ctrl.signal).catch(e=>{
        this.notify({id:this.p.id,session:this.p.session,jobs:this.p.jobs,items:this.p.items,warning:'任务记录未能保存 · '+e.message})
      }).finally(()=>{
        this.controllers.delete(task.job.id)
        this.pump()
      })
    }
    if(!this.queue.length)this.gavePriority=false
  }
  async start({job,snapshot,extra},signal){
    job.status='running';job.started=now()
    const project=this.p
    const preview=text=>{
      if(this.p!==project||job.status!=='running'||job.type!=='translation'||signal.aborted||
        typeof text!=='string'||!text||text.length>24000)return
      this.notify({id:project.id,session:project.session,translationPreview:{id:job.id,text}})
    }
    const stage=s=>{if(!signal.aborted){job.stage=s;this.notify({id:this.p.id,session:this.p.session,jobs:this.p.jobs,items:this.p.items})}}
    stage('准备独立副本')
    try {
      const result=await this.launcher(snapshot,{...job,...extra},{tools:this.tools,data:this.data,signal,stage,preview})
      if(signal.aborted)throw Error('已取消')
      const ids=[]
      if(job.type==='translation'){
        if(typeof result.translation!=='string'||!result.translation.trim()||result.translation.length>30000)
          throw Error(job.locale==='en'?'The model returned no usable translation.':'模型没有返回有效译文。')
        job.translation=result.translation
        job.streamed=result.streamed===true
      }
      for(const patch of job.type==='translation'?[]:result.items){
        const old=this.p.items.find(i=>i.file===patch.file&&i.status==='pending'&&!i.edited&&this.p.jobs.find(j=>j.id===i.jobId)?.provider!=='local'&&i.oldText===patch.oldText&&i.newText===patch.newText&&i.start===patch.start)
        if(old){
          old.alsoBy=[...new Set([...(old.alsoBy||[]),job.id])]
          ids.push(old.id);continue
        }
        const item={...patch,id:uid(),jobId:job.id,status:'pending',created:now()}
        this.p.items.push(item);ids.push(item.id)
      }
      if(result.resolvedModel)job.resolvedModel=result.resolvedModel
      job.summary=result.summary||''
      job.ids=ids;job.status='done';job.stage='已完成'
    } catch (e) {
      job.status=signal.aborted?'cancelled':'failed'
      job.stage=signal.aborted?'已取消':'运行失败'
      job.summary=signal.aborted?'本次任务已取消，源文件未改变。':e.message
    } finally {
      job.ended=now()
      this.persist(true)
    }
  }
  jobAction({id,action}){
    const job=this.p.jobs.find(j=>j.id===id)
    if(!job)throw Error('找不到对应任务。')
    if(!['cancel','archive','restore'].includes(action))throw Error('未知的任务操作。')
    if(action==='cancel'){
      if(!statusActive(job))return this.p.jobs
      this.controllers.get(id)?.abort()
      this.queue=this.queue.filter(t=>t.job.id!==id)
      job.status='cancelled';job.stage='已取消';job.ended=now()
    } else if(action==='archive'||action==='restore')job.archived=action==='archive'
    this.persist(true)
    return this.p.jobs
  }
  close(){
    this.connectionTest?.controller.abort()
    this.engine.cancel()
    this.queue.length=0
    for(const c of this.controllers.values())c.abort()
  }
}
