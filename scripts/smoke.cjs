// Offline end-to-end test. Run with the project's Electron executable.
// The Electron process uses a new private profile, sample files and native-dialog substitutes.
const {app,BrowserWindow,dialog,shell}=require('electron')
const fs=require('node:fs')
const path=require('node:path')
const assert=require('node:assert/strict')
const {setTimeout:pause}=require('node:timers/promises')
const translationTest=process.argv.includes('--translation')
const replay=translationTest&&process.argv.includes('--replay')
const root=process.cwd()
const version=JSON.parse(fs.readFileSync(path.join(root,'package.json'),'utf8')).version
const res=path.resolve(process.env.PAPERLAB_TEST_APP||path.join(root,'release',version,'Windows-x64/resources/app'))
const base=path.join(root,'.work','app-smoke')
fs.mkdirSync(base,{recursive:true})
const temp=fs.mkdtempSync(path.join(base,'trial-'))
const data=path.join(temp,'Paper Lab Desktop','local')
const output=path.join(temp,'results.json')
const mkdir=dir=>{fs.mkdirSync(dir,{recursive:true});return dir}
const warnings=[],errors=[],events=[]
const report=(status,extra={})=>fs.writeFileSync(output,JSON.stringify({version,status,events,warnings,errors,...extra},null,2))
function ok(step){events.push(step);report('running');console.log('PASS',step)}
let finished=false,openPath=temp,exportPath=path.join(temp,'test.pdf'),wantQuit=false,closeConfirm=false,win
const finish=async(error)=>{
 if(finished)return
 finished=true
 if(error)errors.push(error.stack||String(error))
 if(errors.length)console.error(errors)
 report(errors.length?'fail':'pass')
 app.exit(errors.length?1:0)
}
process.on('uncaughtException',finish)
process.on('unhandledRejection',finish)
for(const k of ['APPDATA','LOCALAPPDATA','USERPROFILE','HOME','CODEX_HOME'])process.env[k]=temp
process.env.PATH=[path.join(process.env.SystemRoot,'System32'),process.env.SystemRoot].join(path.delimiter)
process.env.APPDATA=mkdir(path.join(temp,'AppData','Roaming'))
process.env.LOCALAPPDATA=mkdir(path.join(temp,'AppData','Local'))
app.setPath('appData',temp)
app.setPath('userData',mkdir(path.join(temp,'Paper Lab Desktop')))
app.setPath('sessionData',mkdir(path.join(temp,'session')))
app.setPath('documents',temp)
app.setPath('home',temp)
app.setPath('temp',mkdir(path.join(temp,'temp')))
app.commandLine.appendSwitch('disable-background-networking')
app.commandLine.appendSwitch('force-device-scale-factor','1')
app.commandLine.appendSwitch('disable-renderer-backgrounding')
app.disableHardwareAcceleration()
Object.defineProperty(app,'isPackaged',{value:true,configurable:true})
process.argv.length=1
BrowserWindow.prototype.show=()=>{}
BrowserWindow.prototype.maximize=()=>{}
dialog.showOpenDialog=async()=>({canceled:!openPath,filePaths:[openPath]})
dialog.showSaveDialog=async()=>({canceled:!exportPath,filePath:exportPath})
dialog.showErrorBox=(title,err)=>{void finish(Error(title+' '+err))}
dialog.showMessageBoxSync=(_w,opts)=>{closeConfirm=true;return wantQuit?1:0}
shell.openPath=async()=>'';shell.showItemInFolder=()=>{}
const read=f=>fs.readFileSync(f,'utf8')
const json=f=>JSON.parse(read(f))
const recent=()=>json(path.join(data,'recent.json'))
const escape=s=>JSON.stringify(s)
const js=src=>win.webContents.executeJavaScript(src,true)
const evaluate=async(fn,...args)=>js('('+String(fn)+')(...'+JSON.stringify(args)+')')
const wait=async(src,label,ms=30000)=>{
 const end=Date.now()+ms
 while(Date.now()<end){
  if(await js(src))return
  await pause(75)
 }
 throw Error('Timed out: '+label+' · '+await js('document.body.innerText.slice(-650)'))
}
const query=selector=>'document.querySelector('+escape(selector)+')'
const visible=selector=>wait('!!'+query(selector)+'?.getClientRects().length',selector)
const click=async selector=>{
 await visible(selector)
 await js(query(selector)+'.click()')
 await pause(75)
}
const set=async(selector,value)=>{
 await visible(selector)
 await evaluate((selector,value)=>{
  const el=document.querySelector(selector)
  const proto=el instanceof HTMLSelectElement?HTMLSelectElement.prototype:el instanceof HTMLTextAreaElement?HTMLTextAreaElement.prototype:HTMLInputElement.prototype
  Object.getOwnPropertyDescriptor(proto,'value').set.call(el,value)
  el.dispatchEvent(new Event('input',{bubbles:true}))
  el.dispatchEvent(new Event('change',{bubbles:true}))
 },selector,value)
 await pause(80)
}
const key=async(key,ctrl=true,shift=false)=>{
 await evaluate((key,ctrlKey,shiftKey)=>document.dispatchEvent(new KeyboardEvent('keydown',{key,ctrlKey,shiftKey,bubbles:true,cancelable:true})),key,ctrl,shift)
 await pause(100)
}
const capture=async(name)=>{
 await js('document.fonts.ready.then(()=>true)')
 win.webContents.invalidate()
 await win.webContents.capturePage()
 await js('Promise.race([new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true)))),new Promise(r=>setTimeout(()=>r(false),1600))])')
 await pause(300)
 await win.webContents.capturePage()
 await pause(180)
 const image=await win.webContents.capturePage()
 assert.ok(!image.isEmpty())
 fs.writeFileSync(path.join(temp,name+'.png'),image.toPNG())
}
const compiled=async()=>{
 await wait('!!document.querySelector(".build-status.good")||!!document.querySelector(".build-status.warning")','compile finished')
 if(!await js('!!document.querySelector(".build-status.good")'))throw Error(await js('document.body.innerText.slice(-450)'))
 await wait('!!Array.from(document.querySelectorAll("canvas")).find(c=>c.width>200&&c.height>200)','PDF page render')
}
const reload=async()=>{
 const page=new Promise(resolve=>win.webContents.once('did-finish-load',resolve))
 win.reload()
 await page
 await visible('dialog.restore-draft[open]')
}
const enterSource=async text=>{
 await key('3')
 await visible('.cm-content')
 await js('document.querySelector(".cm-content").focus()')
 await pause(60)
 await win.webContents.insertText(text)
 await visible('.source-save[data-draft]')
}
async function run(){
 if(translationTest){
  await require('./translation-smoke.cjs').run({win,js,wait,click,visible,set,key,capture,compiled,evaluate,pause,ok})
  console.log('TRANSLATION_SMOKE_OK')
  return finish()
 }
 await visible('.welcome')
 await set('.welcome-prefs select:nth-of-type(1)','zh')
 await set('.welcome-prefs label:last-child select','light')
 await wait('document.documentElement.lang==="zh-CN"&&document.documentElement.dataset.theme==="light"','language and theme')
 assert.equal(recent().length,1)
 assert.ok(recent()[0].root.startsWith(temp))
 await capture('start')
 ok('First launch in a new local profile and language preferences')
 await click('.welcome-example')
 await compiled()
 await wait('document.querySelectorAll(".textLayer span,.text-layer span").length>5','PDF text layer')
 await capture('workspace')
 ok('Bundled demo compiles offline and renders with actual PDF text')
 await wait('document.querySelector(".start-review .primary")?.textContent==="本机文稿体检"','useful offline primary action')
 await click('.start-review .primary')
 await visible('#studio-inspector')
 await capture('checks')
 await key('k')
 await set('.command-input input','main.tex')
 await click('.command-list button[aria-selected=true]')
 await visible('.cm-content')
 await visible('.reading-area.split')
 ok('Local checks, command palette and source split view')
 await key('F1',false)
 await visible('.modal-help[open]')
 await click('.modal-help .modal-head .icon')
 await key(',')
 await visible('.modal-settings[open]')
 await click('.modal-settings .modal-head .icon')
 ok('Help and project settings')
 await key('e',true,true)
 await wait(`!!document.querySelector('.toast:not(.error)')`,'PDF export confirmation')
 assert.equal(read(exportPath).slice(0,5),'%PDF-')
 ok('Exported current PDF')
 if(await js('!!document.querySelector(".toast .icon")'))await click('.toast .icon')
 await click('.brand')
 await set('.welcome-prefs label:first-child select','en')
 await set('.welcome-prefs label:last-child select','dark')
 await click('.welcome-return')
 await wait('document.documentElement.lang==="en"&&document.documentElement.dataset.theme==="dark"','English dark mode')
 await visible('.reading-area.split')
 if(await js('!!document.querySelector(".sidebar")'))await click('.left-toggle')
 await wait('document.querySelector(".topbar").innerText.includes("Review")&&document.querySelector(".pdf-scroll")?.clientWidth>document.querySelector(".page-paint")?.clientWidth','English split view sized to fit')
 await capture('workspace-en')
 for(const [width,height] of [[790,560],[1100,720],[1540,920]]){
   win.setContentSize(width,height)
   await pause(300)
   const values=await js('[window.innerWidth,document.documentElement.scrollWidth,document.querySelector(".topbar").scrollWidth]')
   assert.ok(values[1]<=values[0]+2&&values[2]<=values[0]+2,JSON.stringify(values))
 }
 ok('English, dark mode and 790 / 1100 / 1540 pixel layouts')
 await click('.right-tabs button:first-child')
 await set('.composer textarea','Keep this instruction when selecting a line')
 await evaluate(()=>[...document.querySelectorAll('button')].find(el=>el.textContent==='Revise line').click())
 await pause(170)
 assert.equal(await js('document.querySelector(".composer textarea")?.value'),'Keep this instruction when selecting a line')
 await set('.composer textarea','')
 await click('.composer .row button.icon')
 ok('Selecting a passage retains the unsent revision request')
 await key('n')
 await set('.modal-project input','Local sample')
 await set('.modal-project select','zh')
 await click('.modal-project .primary')
 const doc=path.join(temp,'Local sample','main.tex')
 await wait('document.title.includes("Local sample")','new project')
 await compiled()
 const original=read(doc)
 assert.match(original,/xeCJK/)
 assert.match(original,/论文标题/)
 await capture('article')
 ok('Chinese template with local XeCJK and PDF')
 const extra='% Paper Lab recovery fixture\n'
 await enterSource(extra)
 await visible('.source-save[data-draft=saved]')
 assert.equal(read(doc),original)
 await reload()
 await capture('recovery')
 await click('.restore-draft .primary')
 await wait('document.querySelector(".cm-content")?.textContent.includes("Paper Lab recovery fixture")','actual draft in editor')
 assert.equal(read(doc),original)
 await key('s')
 await wait('!document.querySelector(".source-save[data-draft]")','saved status')
 assert.ok(read(doc).includes('Paper Lab recovery fixture'))
 ok('Draft checkpoint, reload, restore, then explicit save')
 const saved=read(doc)
 const next='% Preserved after project change\n'
 await enterSource(next)
 await key('o')
 await visible('.modal-confirm')
 await click('.modal-confirm .modal-foot button:first-child')
 assert.ok(await js('!!document.querySelector(".source-save[data-draft]")'))
 openPath=recent().find(x=>x.demo).root
 await key('o')
 await click('.modal-confirm .danger-btn')
 await wait('document.title.includes("adaptive-router-paper")','switch project')
 await compiled()
 await click('.brand')
 openPath=doc
 await click('.welcome-actions button:last-child')
 await visible('.restore-draft')
 await click('.restore-draft .primary')
 await wait('document.querySelector(".cm-content")?.textContent.includes("Preserved after project change")','draft after switching')
 assert.equal(read(doc),saved)
 ok('Cancel and confirm switching, open a .tex file, preserve edits')
 await click('.brand')
 await click('.welcome-forget[aria-label*="Local sample"]')
 await wait('!document.querySelector(\'.welcome-forget[aria-label*="Local sample"]\')','remove recent')
 assert.ok(!recent().some(x=>x.root===path.dirname(doc)))
 assert.ok(fs.existsSync(doc))
 await click('.welcome-return')
 ok('Forget a recent entry while retaining the actual file')
 win.close()
 await pause(120)
 assert.ok(closeConfirm&&!win.isDestroyed())
 wantQuit=true
 await enterSource('% Newest revision on close\n')
 const state=path.join(data,'projects')
 const draftFiles=()=>fs.readdirSync(state,{recursive:true}).map(String).filter(name=>/(?:draft|recovery).*json$/i.test(name))
 win.once('closed',()=>{
   try{
    assert.ok(draftFiles().some(name=>read(path.join(state,name)).includes('Newest revision on close')))
    assert.equal(read(doc),saved)
    ok('Native close cancellation and immediate quit preserve the latest edits')
    assert.equal(errors.length,0)
    report('pass');finished=true
    console.log('PAPERLAB_SMOKE_OK')
   }catch(e){void finish(e)}
 })
 win.close()
}
app.on('browser-window-created',(_event,created)=>{
 win=created
 win.setContentSize(1540,920)
 const wc=win.webContents
 wc.setBackgroundThrottling(false)
 wc.on('console-message',info=>{
   if(info.level==='error')errors.push(String(info.message).slice(0,500))
   if(info.level==='warning')warnings.push(String(info.message).slice(0,500))
 })
 wc.on('render-process-gone',(_e,r)=>{if(!finished)void finish(Error('Renderer exited '+r.reason))})
 wc.once('did-finish-load',()=>void run().catch(async err=>{
   try{await capture('failed')}catch{}
   await finish(err)
 }))
})
app.whenReady().then(()=>{
 const {session}=require('electron')
 session.defaultSession.webRequest.onBeforeRequest({urls:['http://*/*','https://*/*']},(_details,cb)=>{errors.push('Renderer requested an external resource');cb({cancel:true})})
})
const timeout=setTimeout(()=>void finish(Error('Timed out running the packaged app')),160000)
timeout.unref()
console.log('Trial',path.basename(temp))
if(!fs.existsSync(path.join(res,'runtime/tectonic.exe'))||!fs.existsSync(path.join(res,'dist/index.html')))throw Error('Please stage the Windows build first.')
async function launch(){
 if(translationTest)await require('./translation-smoke.cjs').setup({res,root,temp,data,replay})
 else{
  const {pathToFileURL}=require('node:url')
  const {Workspace}=await import(pathToFileURL(path.join(res,'desktop','workspace.mjs')).href)
  Workspace.prototype.probe=async()=>({available:{tectonic:true},models:[],localModels:[],localPort:1234,codexAuth:'missing'})
  Workspace.prototype.testConnection=Workspace.prototype.addJob=()=>{throw Error('Unexpected model request during offline smoke test')}
 }
 require(path.join(res,'desktop','main.cjs'))
}
launch().catch(finish)
