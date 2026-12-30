const {app,BrowserWindow,dialog,ipcMain,Menu,shell,session}=require('electron')
const path=require('node:path')
const fs=require('node:fs')
const {pathToFileURL}=require('node:url')

app.setName('Paper Lab')
if(app.isPackaged)app.setPath('userData',path.join(app.getPath('appData'),'Paper Lab Desktop'))
app.setAppUserModelId('lab.paper.desktop')
const res=path.resolve(__dirname,'..')
const page=pathToFileURL(path.join(res,'dist','index.html')).href
let win,studio,dirty=false,quitting=false,closing='',lang=Intl.DateTimeFormat().resolvedOptions().locale.toLowerCase().startsWith('zh')?'zh':'en'
const msg=(zh,en)=>lang==='en'?en:zh
const setupPages=Object.freeze({
  gpt:'https://developers.openai.com/codex/cli/',
  codex:'https://developers.openai.com/codex/cli/',
  dsh:'https://github.com/deepseek-ai/deepseek-harness/releases/latest',
  lmstudio:'https://lmstudio.ai/download',
  ollama:'https://ollama.com/download/windows',
  agy:'https://antigravity.google/download/'
})
function requestedProject(argv){
  const tagged=argv.find(arg=>arg.startsWith('--paperlab-open='))
  const arg=tagged?.slice('--paperlab-open='.length)||argv[0]||''
  if(!path.isAbsolute(arg)||/^\\\\/.test(arg))return ''
  try{
    const resolved=fs.realpathSync(arg)
    return fs.statSync(resolved).isDirectory()||/\.(tex|ltx)$/i.test(resolved)?resolved:''
  }catch{return ''}
}
let pendingProject=requestedProject(process.argv.slice(app.isPackaged?1:2))
function openRequested(){
  const next=pendingProject
  pendingProject=''
  return next?studio.openTarget(next):null
}
const send=(channel,payload)=>{if(win&&!win.isDestroyed()&&!win.webContents.isDestroyed())win.webContents.send(channel,payload)}
function check(event){
  if(!win||event.sender!==win.webContents||event.senderFrame!==event.sender.mainFrame||event.senderFrame.url.split(/[?#]/)[0]!==page)throw Error('无法验证窗口。')
}
const handle=async(event,cmd,args={})=>{
  check(event)
  const requested=studio.p
  const current=()=>{
    if(requested!==studio.p||args?.projectId&&args.projectId!==studio.p?.id||args?.session&&args.session!==studio.p?.session)throw Error(msg('项目已切换，请重新操作。','The project changed. Please try again.'))
  }
  current()
  if(args?.locale==='zh'||args?.locale==='en')lang=args.locale
  const pickFolder=async(title)=>{const r=await dialog.showOpenDialog(win,{title,properties:['openDirectory','createDirectory']});current();return r.canceled?null:r.filePaths[0]}
  switch(cmd){
    case 'init':{
      if(studio.p)return studio.openView()
      const first=!studio.recent.length
      try{
        if(pendingProject)return openRequested()
        return {...studio.initial(),welcome:first}
      }catch(e){
        const demo=studio.demo(true)
        demo.skipped.push(msg('上次项目未能打开','Could not open the last project')+' · '+e.message)
        return {...demo,welcome:true,openError:e.message}
      }
    }
    case 'locale':return true
    case 'checkpoint':return studio.checkpoint(args.drafts)
    case 'recover':return studio.resolveRecovery(args)
    case 'forgetRecent':return studio.forgetRecent(args.id)
    case 'finishClose':{
      if(!closing||args.token!==closing)return false
      const token=closing
      try{
        studio.checkpoint(args.drafts)
        dirty=false
        quitting=true
        studio.close()
        setImmediate(()=>{if(win&&!win.isDestroyed())win.close()})
        return true
      }finally{if(closing===token)closing=''}
    }
    case 'openFile':{
      const r=await dialog.showOpenDialog(win,{title:msg('选择 LaTeX 主文档','Open a LaTeX document'),filters:[{name:'LaTeX',extensions:['tex','ltx']}],properties:['openFile']})
      current()
      return r.canceled?null:studio.openTarget(r.filePaths[0])
    }
    case 'openPending':return openRequested()
    case 'open':{const root=await pickFolder(msg('打开 LaTeX 项目文件夹','Open a LaTeX project folder'));return root?studio.open(root):null}
    case 'create':{const dir=await pickFolder(msg('选择新项目的上级文件夹','Choose a folder for the new project'));return dir?studio.create(dir,args.name,args.lang):null}
    case 'recent':return studio.recentOpen(args.id)
    case 'reload':return studio.open(studio.p.root,studio.p.demo)
    case 'demo':return studio.demo(true)
    case 'probe':return studio.probe(args.only,args.localPort)
    case 'modelSetup':{
      if(typeof args.provider!=='string'||!Object.hasOwn(setupPages,args.provider))return false
      await shell.openExternal(setupPages[args.provider])
      return true
    }
    case 'testConnection':return studio.testConnection(args)
    case 'cancelConnectionTest':return studio.cancelConnectionTest(args)
    case 'settings':return studio.setSettings(args)
    case 'newFile':return studio.addFile(args.name)
    case 'save':return studio.save(args.drafts)
    case 'compile':return studio.compile(args)
    case 'review':return studio.revise(args)
    case 'job':{
      if((args.type==='revision'||args.type==='translation')&&args.selection&&args.selection.kind!=='source'&&!args.selection.fingerprint)
        throw Error(msg('请在当前 PDF 中重新选择内容。','Select the content in the current PDF again.'))
      return studio.addJob(args)
    }
    case 'jobAction':return studio.jobAction(args)
    case 'translationLookup':return studio.translationLookup(args)
    case 'translationCheck':return studio.translationCheck(args)
    case 'copyTranslation':{
      const job=studio.p?.jobs.find(j=>j.id===args.id&&j.type==='translation')
      const text=args.side==='original'?job?.selection?.text:args.side==='result'&&job?.status==='done'?job.translation:null
      if(typeof text!=='string'||!text||text.length>30000||text.includes('\0'))return false
      try{require('electron').clipboard.writeText(text);return true}catch{return false}
    }
    case 'jobImage':return studio.readImage(args.id)
    case 'sync':return {items:studio.p.items,jobs:studio.p.jobs}
    case 'export':{
      const r=await dialog.showSaveDialog(win,{title:msg('导出已编译的 PDF','Export PDF'),defaultPath:path.join(app.getPath('documents'),studio.p.name+'.pdf'),filters:[{name:'PDF',extensions:['pdf']}]})
      current()
      if(r.canceled)return null
      const p=studio.exportPdf(r.filePath,args.fingerprint)
      shell.showItemInFolder(p)
      return p
    }
    case 'exportReport':{
      const r=await dialog.showSaveDialog(win,{title:msg('导出审阅记录','Export reviews'),defaultPath:studio.p.name+'-review.md',filters:[{name:'Markdown',extensions:['md']}]})
      current()
      if(r.canceled)return null
      return studio.exportReport(r.filePath,args.markdown)
    }
    case 'reveal':{
      const p=args.backups?path.join(studio.stateDir,'backups'):studio.p.root
      if(args.backups)fs.mkdirSync(p,{recursive:true})
      const err=await shell.openPath(p)
      if(err)throw Error(err)
      return true
    }
    case 'dirty':dirty=!!args.dirty;return
    default:throw Error('不支持的请求。')
  }
}
function makeWindow(){
  const {width,height}=require('electron').screen.getPrimaryDisplay().workAreaSize
  win=new BrowserWindow({
    title:'Paper Lab',width:Math.min(width,1540),height:Math.min(height,970),
    minWidth:790,minHeight:560,show:false,backgroundColor:'#f4f5f8',autoHideMenuBar:true,
    icon:path.join(res,'dist','icon.png'),
    webPreferences:{preload:path.join(__dirname,'preload.cjs'),nodeIntegration:false,contextIsolation:true,sandbox:true,webSecurity:true,spellcheck:false}
  })
  Menu.setApplicationMenu(null)
  win.webContents.setWindowOpenHandler(()=>({action:'deny'}))
  win.webContents.on('will-navigate',e=>e.preventDefault())
  win.webContents.on('will-attach-webview',e=>e.preventDefault())
  win.webContents.on('before-input-event',(e,input)=>{
    if(input.type==='keyDown'&&(input.control||input.meta)&&['r','w'].includes(input.key.toLowerCase())){
      e.preventDefault()
      if(input.key.toLowerCase()==='w')win.close()
    }
  })
  win.once('ready-to-show',()=>{if(width<1440||height<840)win.maximize();win.show()})
  win.on('close',e=>{
    if(quitting)return
    if(closing){e.preventDefault();return}
    if(dirty||studio.running()){
      const answer=dialog.showMessageBoxSync(win,{type:'question',title:'Paper Lab',
        buttons:[msg('继续编辑','Keep editing'),dirty?msg('保留草稿并退出','Keep draft and quit'):msg('停止任务并退出','Stop tasks and quit')],
        defaultId:0,cancelId:0,
        message:dirty?msg('保留尚未保存的修改？','Keep unsaved changes?'):msg('仍有任务正在运行。','Tasks are still running.'),
        detail:(dirty?msg('草稿只保存在本机，下次打开该项目时可恢复。原文件保持不变。','Drafts stay on this computer and can be restored when the project reopens. Your source files will be unchanged. '):'')+
          (studio.running()?msg('退出将停止运行中的任务。','Quitting stops running tasks.'):'')})
      if(answer!==1){e.preventDefault();return}
      if(dirty&&!win.webContents.isCrashed()){
        e.preventDefault()
        const token=closing=require('node:crypto').randomUUID()
        send('studio:tasks',{prepareClose:token,id:studio.p.id,session:studio.p.session})
        setTimeout(()=>{if(closing===token){closing='';if(win)dialog.showMessageBox(win,{message:msg('草稿尚未确认保存，请按 Ctrl+S 保存后再试。','Draft not confirmed. Press Ctrl+S and try again.')})}},8000).unref()
        return
      }
    }
    quitting=true;studio.close()
  })
  win.on('closed',()=>{win=null})
  win.loadURL(page)
}
if(!app.requestSingleInstanceLock({target:pendingProject})){app.quit()}else{
  app.on('second-instance',(_event,_argv,_cwd,additional)=>{
    if(typeof additional?.target==='string'&&additional.target)pendingProject=requestedProject([additional.target])
    if(!win)return
    if(win.isMinimized())win.restore()
    win.show();win.focus()
    if(studio?.p&&pendingProject)send('studio:tasks',{openRequested:true})
  })
  app.whenReady().then(async()=>{
    const {Workspace}=await import('./workspace.mjs')
    const data=app.isPackaged?path.join(app.getPath('userData'),'local'):path.join(res,'.work','desktop')
    studio=new Workspace({res,data,notify:payload=>send('studio:tasks',payload)})
    session.defaultSession.setPermissionCheckHandler(()=>false)
    session.defaultSession.on('will-download',event=>event.preventDefault())
    session.defaultSession.setPermissionRequestHandler((_wc,_perm,cb)=>cb(false))
    ipcMain.handle('studio:call',handle)
    makeWindow()
  }).catch(e=>{dialog.showErrorBox(msg('Paper Lab 启动失败','Paper Lab could not start'),e.message);app.quit()})
  app.on('window-all-closed',()=>app.quit())
}
