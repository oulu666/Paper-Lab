// Offline Electron test. Only the model, discovery, compilation and folder picker are fixtures.
const {app,BrowserWindow,dialog,session,clipboard,shell}=require('electron')
const fs=require('node:fs')
const path=require('node:path')
const assert=require('node:assert/strict')
const {createHash}=require('node:crypto')
const {Socket}=require('node:net')
const childProcess=require('node:child_process')
const {syncBuiltinESMExports}=require('node:module')
const {pathToFileURL}=require('node:url')
const {setTimeout:pause}=require('node:timers/promises')

const root=path.resolve(__dirname,'..')
const res=path.resolve(process.env.PAPERLAB_TEST_APP||path.join(root,'release',require('../package.json').version,'Windows-x64/resources/app'))
const version=JSON.parse(fs.readFileSync(path.join(res,'package.json'),'utf8')).version
const renderer=createHash('sha256').update(fs.readFileSync(path.join(res,'dist','index.html'))).digest('hex')
const mkdir=p=>{fs.mkdirSync(p,{recursive:true});return p}
const temp=fs.mkdtempSync(path.join(mkdir(path.join(root,'.work','connection-qa')),version+'-'))
const profile=mkdir(path.join(temp,'Paper Lab Desktop'))
const errors=[],steps=[],calls=[],probes=[]
const opened=[]
shell.openExternal=async url=>{opened.push(url)}
let win,workspace,finished=false,answer='success',auth='chatgpt'
const ok=name=>{steps.push(name);console.log('PASS',name)}
function finish(error){
  if(finished)return
  finished=true
  if(error)errors.push(error.stack||String(error))
  const status=errors.length?'fail':'pass'
  fs.writeFileSync(path.join(temp,'results.json'),JSON.stringify({version,renderer,status,steps,probes,samples:calls.length,errors},null,2))
  if(errors.length)console.error(errors)
  console.log('Connections',version,status,path.basename(temp))
  app.exit(errors.length?1:0)
}
process.on('uncaughtException',finish)
process.on('unhandledRejection',finish)
for(const k of ['APPDATA','LOCALAPPDATA','USERPROFILE','HOME','CODEX_HOME','DSH_HOME','TEMP','TMP'])process.env[k]=temp
process.env.PATH=[path.join(process.env.SystemRoot,'System32'),process.env.SystemRoot].join(path.delimiter)
for(const k of ['appData','home','temp','documents'])app.setPath(k,temp)
app.setPath('userData',profile)
app.setPath('sessionData',mkdir(path.join(temp,'session')))
for(const flag of ['disable-background-networking','disable-renderer-backgrounding'])app.commandLine.appendSwitch(flag)
app.commandLine.appendSwitch('force-device-scale-factor','1')
app.disableHardwareAcceleration()
Object.defineProperty(app,'isPackaged',{value:true,configurable:true})
process.argv.length=1
BrowserWindow.prototype.show=BrowserWindow.prototype.maximize=()=>{}
dialog.showOpenDialog=async()=>({canceled:false,filePaths:[temp]})
dialog.showErrorBox=(title,reason)=>finish(Error(title+' '+reason))
clipboard.writeText=()=>{errors.push('Unexpected native clipboard write')}
app.whenReady().then(()=>{
  session.defaultSession.webRequest.onBeforeRequest({urls:['http://*/*','https://*/*']},(_r,done)=>{
    errors.push('Unexpected request from renderer')
    done({cancel:true})
  })
})

const evaluate=(fn,...args)=>win.webContents.executeJavaScript('('+fn.toString()+')(...'+JSON.stringify(args)+')',true)
async function wait(predicate,label){
  const end=Date.now()+7000
  while(Date.now()<end){
    if(await predicate())return
    await pause(40)
  }
  throw Error('Timed out waiting for '+label)
}
const visible=q=>wait(()=>evaluate(q=>!!document.querySelector(q)?.getClientRects().length,q),q)
const absent=q=>wait(()=>evaluate(q=>!document.querySelector(q),q),'no '+q)
const read=q=>evaluate(q=>document.querySelector(q)?.textContent,q)
const value=q=>evaluate(q=>document.querySelector(q)?.value,q)
async function click(q){
  await visible(q+':enabled')
  await evaluate(q=>document.querySelector(q).scrollIntoView({block:'nearest',behavior:'instant'}),q)
  await pause(55)
  const point=await evaluate(q=>{
    const el=document.querySelector(q),r=el.getBoundingClientRect()
    const x=Math.round(r.left+r.width/2),y=Math.round(r.top+r.height/2)
    return el.contains(document.elementFromPoint(x,y))?{x,y}:null
  },q)
  assert.ok(point,'Button not reachable '+q)
  for(const type of ['mouseMove','mouseDown','mouseUp'])win.webContents.sendInputEvent({type,...point,button:'left',clickCount:1})
  await pause(65)
}
async function set(q,v){
  await visible(q+':enabled')
  await evaluate((q,v)=>{
    const el=document.querySelector(q)
    const proto=el instanceof HTMLSelectElement?HTMLSelectElement.prototype:HTMLInputElement.prototype
    Object.getOwnPropertyDescriptor(proto,'value').set.call(el,v)
    el.dispatchEvent(new Event('input',{bubbles:true}))
    el.dispatchEvent(new Event('change',{bubbles:true}))
  },q,v)
  await pause(55)
}
async function capture(name){
  await evaluate(()=>document.fonts.ready.then(()=>true))
  win.webContents.sendInputEvent({type:'mouseMove',x:1,y:1})
  // Hidden windows can pause CSS transitions at the previous selection.
  await evaluate(()=>{
    for(const animation of document.getAnimations())if(animation instanceof CSSTransition)animation.finish()
  })
  win.webContents.invalidate()
  await win.webContents.capturePage()
  await pause(230)
  const image=await win.webContents.capturePage()
  assert.ok(!image.isEmpty())
  fs.writeFileSync(path.join(temp,name+'.png'),image.toPNG())
}
async function checkLayout(){
  const clipped=await evaluate(()=>{
    const selectors=['.modal-settings','.modal-body','.connection-provider','.connection-fields','.connection-trial','.connection-host']
    const overflow=selectors.filter(q=>Array.from(document.querySelectorAll(q)).some(el=>el.scrollWidth>el.clientWidth+2))
    const r=document.querySelector('.modal-settings .modal-foot').getBoundingClientRect()
    if(r.top<0||r.bottom>innerHeight+1||r.left<0||r.right>innerWidth+1)overflow.push('footer')
    return overflow
  })
  assert.deepEqual(clipped,[])
}
const card=id=>'.connection-provider[data-provider="'+id+'"]'
const state=id=>'.connection-result[data-state="'+id+'"]'
const ready='.connection-providers[aria-busy="false"]'
const save='.modal-settings .modal-foot .primary',close='.modal-settings .modal-head .icon'
const choose=async id=>{await click(card(id));await visible(card(id)+'[aria-pressed="true"]')}
async function preferences(lang,theme){
  await set('.welcome-prefs label:first-child select',lang)
  await set('.welcome-prefs label:last-child select',theme)
  assert.ok(await evaluate((l,t)=>document.documentElement.lang.startsWith(l)&&document.documentElement.dataset.theme===t,lang,theme))
}
async function openSettings(){
  await click('.welcome-connect')
  await visible('.modal-settings[open]')
  await visible(ready)
}
async function run(){
  assert.equal(win.isVisible(),false)
  await evaluate(()=>{
    const memory=window.memoryClipboard={attempts:[],contents:'',blocked:false}
    Object.defineProperty(navigator,'clipboard',{value:{writeText:async text=>{
      memory.attempts.push(text)
      if(memory.blocked)throw new DOMException('Clipboard unavailable','NotAllowedError')
      memory.contents=text
    }}})
  })
  await preferences('zh','light')
  assert.equal(workspace.data,path.join(profile,'local'))
  assert.equal(workspace.p.demo,true)
  assert.match(await read('.welcome-connect'),/模型连接/)
  await capture('welcome-zh')
  await openSettings()
  assert.deepEqual(await evaluate(()=>Array.from(document.querySelectorAll('.connection-provider'),b=>b.dataset.provider).sort()),
    ['agy','codex','dsh','gpt','lmstudio','ollama'])
  await visible(card('gpt')+'[aria-pressed="true"]')
  assert.match(await read(card('gpt')),/ChatGPT/)
  assert.match(await read(card('dsh')),/已检测到命令行/)
  assert.match(await read(card('agy')),/未检测到/)
  assert.equal(calls.length,0)
  await checkLayout()
  ok('Clean profile opens the Chinese connection panel and distinguishes discovery, sign-in and missing tools')

  await click('.connection-guide')
  await wait(()=>opened.length===1,'Codex setup page')
  assert.equal(opened[0],'https://developers.openai.com/codex/cli/')
  await choose('dsh')
  await click('.connection-guide')
  await wait(()=>opened.length===2,'DeepSeek setup page')
  assert.equal(opened[1],'https://github.com/deepseek-ai/deepseek-harness/releases/latest')
  for(const provider of ['__proto__','file:///example','https://example.invalid/']){
    assert.equal(await evaluate(provider=>window.paper.call('modelSetup',{provider}),provider),false)
  }
  assert.equal(opened.length,2)
  assert.equal(calls.length,0)
  ok('Only the selected official installer page can be opened, without sending a sample')

  auth='signed-out'
  await click('.connection-refresh')
  await visible(ready)
  assert.match(await read(card('codex')),/未登录/)
  await choose('codex')
  assert.match(await read('.connection-setup'),/codex login/)
  const copyCommand='.connection-command button'
  await click(copyCommand)
  await visible(copyCommand+'[aria-label="已复制 codex login"]')
  assert.equal(await evaluate(()=>window.memoryClipboard.contents),'codex login')
  await evaluate(()=>{
    window.memoryClipboard.blocked=true
    window.memoryClipboard.contents='unchanged'
  })
  await click(copyCommand)
  await visible(copyCommand+'[aria-label="请按 Ctrl+C codex login"]')
  assert.deepEqual(await evaluate(()=>window.memoryClipboard.attempts),['codex login','codex login'])
  assert.equal(await evaluate(()=>window.memoryClipboard.contents),'unchanged')
  assert.equal(await evaluate(()=>getSelection().toString()),'codex login')
  assert.ok(await evaluate(()=>document.querySelector('.connection-command code').contains(getSelection().anchorNode)))
  await checkLayout()
  ok('In-memory command copy and permission-denied fallback select only the login command')
  auth='chatgpt'
  await click('.connection-refresh')
  await visible(ready)
  await absent('.connection-command')
  await choose('agy')
  await visible('.connection-effort')
  await choose('ollama')
  await absent('.connection-effort')
  await set('.connection-model-list','local-fixture')
  assert.equal(await value('.connection-model'),'local-fixture')
  await choose('dsh')
  assert.equal(calls.length,0)
  assert.match(await read('.connection-trial'),/不发送论文/)
  await capture('deepseek-zh')
  ok('Refresh handles sign-out and local model discovery without submitting any text')

  await set('.connection-model','sk-'+'fixture')
  await visible('.connection-model[aria-invalid="true"]')
  await visible('.connection-test:disabled')
  assert.notEqual(await value('.connection-model'),'sk-'+'fixture')
  await set('.connection-model','')
  await click('.connection-test')
  await visible(state('success'))
  assert.match(await read(state('success')),/deepseek-flash/)
  assert.equal(calls.length,1)
  assert.equal(calls[0].job.provider,'dsh')
  assert.equal(calls[0].job.model,'deepseek-flash')
  assert.deepEqual(workspace.p.jobs,[])
  assert.equal(workspace.p.settings.provider,'gpt')
  ok('Potential keys are blocked and the DeepSeek sample uses a separate temporary request')

  answer='pending'
  await click('.connection-test')
  await visible(state('testing'))
  await visible(save+':disabled')
  await visible(card('gpt')+':disabled')
  await wait(()=>calls.length===2,'second test request')
  await click('.connection-cancel')
  await visible(state('cancelled'))
  await wait(()=>calls[1].signal.aborted,'backend cancellation')
  await visible(save+':enabled')
  await click('.connection-test')
  await wait(()=>calls.length===3,'third test request')
  await click(close)
  await absent('.modal-settings')
  await wait(()=>calls[2].signal.aborted,'cancellation on dialog close')
  assert.equal(workspace.p.settings.provider,'gpt')
  ok('Explicit cancellation and closing the dialog both stop a running test without saving')

  win.setContentSize(816,566)
  await preferences('en','dark')
  assert.match(await read('.welcome-connect'),/Connect a model/)
  await openSettings()
  await choose('lmstudio')
  assert.equal(await value('.connection-port'),'1234')
  assert.match(await read('.connection-setup'),/without sending your manuscript/)
  await set('.connection-port','80')
  for(const q of [save,'.connection-discover','.connection-test'])await visible(q+':disabled')
  await set('.connection-port','1235')
  await absent('.connection-model-list')
  assert.match(await read('.connection-host'),/127\.0\.0\.1:1235\/v1/)
  await click('.connection-discover')
  await visible(ready)
  assert.ok(probes.some(p=>p.only==='lmstudio'&&p.port===1235))
  await set('.connection-model-list','qwen@q4')
  assert.equal(await value('.connection-model'),'qwen@q4')
  await checkLayout()
  await capture('local-en-dark-small')
  ok('English dark mode at 816 × 566, invalid port blocking and model list refresh at a custom port')

  answer='failure'
  await set('.connection-model','manual-model')
  await click('.connection-test')
  await visible(state('error'))
  assert.doesNotMatch(await read(state('error')),/PRIVATE_DIAGNOSTIC/)
  assert.equal(calls.at(-1).job.model,'manual-model')
  await set('.connection-model','qwen@q4')
  await absent('.connection-result')
  answer='success'
  await click('.connection-test')
  await visible(state('success'))
  assert.match(await read(state('success')),/qwen@q4/)
  assert.equal(calls.at(-1).job.provider,'lmstudio')
  assert.equal(calls.at(-1).job.localPort,1235)
  assert.equal(calls.length,5)
  assert.deepEqual(workspace.p.jobs,[])
  assert.deepEqual(workspace.p.items,[])
  ok('Manual model, sanitized failure, stale result clearing and retry with the selected loopback port')

  await click('.connection-default input')
  await visible('.connection-default input:checked')
  await click(save)
  await absent('.modal-settings')
  assert.equal(workspace.p.settings.provider,'lmstudio')
  assert.equal(workspace.p.settings.saveModelDefault,undefined)
  await click('.welcome-actions button:nth-child(2)')
  await set('.modal-project input','Connection sample')
  await click('.modal-project .modal-foot .primary')
  await wait(()=>workspace.p.name==='Connection sample','new project')
  assert.equal(workspace.p.settings.provider,'lmstudio')
  assert.equal(workspace.p.settings.localPort,1235)
  assert.equal(workspace.p.settings.models.lmstudio,'qwen@q4')
  assert.equal(workspace.p.settings.models.ollama,'')
  await click('.brand')
  await openSettings()
  await visible(card('lmstudio')+'[aria-pressed="true"]')
  assert.equal(await value('.connection-model'),'qwen@q4')
  assert.equal(await value('.connection-port'),'1235')
  await visible('.connection-default input:not(:checked)')
  assert.equal(calls.length,5)
  ok('Only the chosen connection carries to a new project and the opt-in checkbox resets')
  finish()
}

app.on('browser-window-created',(_event,created)=>{
  win=created
  win.setContentSize(1420,944)
  win.webContents.setBackgroundThrottling(false)
  win.webContents.on('render-process-gone',(_e,r)=>finish(Error('Renderer exited '+r.reason)))
  win.webContents.on('console-message',e=>{if(e.level==='error')errors.push(String(e.message).slice(0,350))})
  win.webContents.once('did-finish-load',()=>run().catch(async error=>{
    try{await capture('failed')}catch{}
    finish(error)
  }))
})
async function launch(){
  const block=what=>()=>{errors.push('Unexpected '+what);throw Error('Unexpected '+what)}
  globalThis.fetch=block('fetch')
  Socket.prototype.connect=block('socket')
  for(const name of ['spawn','spawnSync','exec','execSync','execFile','execFileSync','fork'])childProcess[name]=block(name)
  syncBuiltinESMExports()
  const {Workspace}=await import(pathToFileURL(path.join(res,'desktop','workspace.mjs')).href)
  const original=Workspace.prototype.open
  Workspace.prototype.open=function(...args){
    workspace=this
    assert.equal(this.data,path.join(profile,'local'))
    assert.ok(path.resolve(args[0]).startsWith(temp+path.sep))
    this.tools={codex:'fixture',dsh:'fixture',ollama:'fixture',tectonic:'fixture'}
    this.launcher=async(snapshot,job,{signal})=>{
      calls.push({job,signal})
      assert.equal(job.type,'translation')
      assert.equal(job.selection.text,'The sample contains 12 sentences.')
      assert.equal(job.targetLanguage,'zh')
      assert.doesNotMatch(JSON.stringify({job,snapshot}),/Adaptive Retrieval Routing|adaptive-router-paper|\\documentclass/)
      if(answer==='pending')await pause(60000,null,{signal})
      if(answer==='failure')throw Error('PRIVATE_DIAGNOSTIC')
      return {translation:'样本包含 12 个句子。',resolvedModel:job.model}
    }
    return original.apply(this,args)
  }
  Workspace.prototype.compile=async()=>({superseded:true})
  Workspace.prototype.probe=async function(only,port=this.p.settings.localPort){
    probes.push({only:only||'all',port})
    const localModels=port===1235?['local-chat','qwen@q4']:['another-model']
    return {available:{gpt:true,codex:true,agy:false,dsh:true,lmstudio:true,ollama:true,tectonic:true},
      models:['local-fixture'],codexAuth:auth,localModels,localPort:port}
  }
  Workspace.prototype.addJob=()=>{errors.push('Unexpected manuscript request');throw Error('Unexpected request')}
  require(path.join(res,'desktop','main.cjs'))
}
setTimeout(()=>finish(Error('Connection test timed out')),65000).unref()
launch().catch(finish)
