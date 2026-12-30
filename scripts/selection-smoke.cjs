// Run with Electron. PAPERLAB_TEST_APP can point to a staged resources/app.
const {app,BrowserWindow,dialog,clipboard,session}=require('electron')
const fs=require('node:fs')
const path=require('node:path')
const assert=require('node:assert/strict')
const {pathToFileURL}=require('node:url')
const {createHash}=require('node:crypto')
const {setTimeout:pause}=require('node:timers/promises')

const root=path.resolve(__dirname,'..')
const res=path.resolve(process.env.PAPERLAB_TEST_APP||path.join(root,'release',require('../package.json').version,'Windows-x64/resources/app'))
const version=JSON.parse(fs.readFileSync(path.join(res,'package.json'),'utf8')).version
const mkdir=p=>{fs.mkdirSync(p,{recursive:true});return p}
const base=mkdir(path.join(root,'.work','selection-qa'))
const temp=fs.mkdtempSync(path.join(base,version+'-'))
const data=mkdir(path.join(temp,'Paper Lab Desktop','local'))
const paper=mkdir(path.join(temp,'Synthetic columns'))
const hash=bytes=>createHash('sha256').update(bytes).digest('hex')
const renderer=hash(fs.readFileSync(path.join(res,'dist','index.html')))
const left=['Lead sentence. We evaluate pass@1','in 2024 using 128 independent trials.','The model reaches 92.5% accuracy.','Results remain stable. Left tail.']
const right=['Other group. A sample from 2021','contains 64 tasks with 5 repeats.','Held-out performance is 81.2%.','All 10 settings agree. Right tail.']
const heading='SYNTHETIC STUDY / REVIEW COPY'

// PDF objects use ASCII throughout. The page paints marginalia first, then
// alternates the two columns in each row instead of using reading order.
function pageStream(page){
  let body=''
  const text=(x,y,size,s)=>{body+='BT /F1 '+size+' Tf 1 0 0 1 '+x+' '+y+' Tm ('+s+') Tj ET\n'}
  text(232,758,8,heading)
  const y=i=>714-i*15
  const count=43
  for(const x of [19,575])for(let i=0;i<count;i++)text(x,y(i),8,String((page===1?81:281)+(x===19?0:100)+i).padStart(3,'0'))
  for(let i=0;i<count;i++){
    const a=page===1?left[i]:i===0?'covers 32 trials. Leave the rest.':null
    const b=page===1&&i===count-1?'Final note. Evidence from 2024':right[i]
    text(51,y(i),10,a||'Left column observation '+(i+1)+'.')
    text(326,y(i),10,b||'Right column comparison '+(i+1)+'.')
  }
  return '<< /Length '+body.length+' >>\nstream\n'+body+'endstream'
}
function makePdf(){
  const page=stream=>'<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents '+stream+' 0 R >>'
  const objects=['<< /Type /Catalog /Pages 2 0 R >>','<< /Type /Pages /Kids [3 0 R 6 0 R] /Count 2 >>',page(5),
    '<< /Type /Font /Subtype /Type1 /BaseFont /Courier /Encoding /WinAnsiEncoding >>',
    pageStream(1),page(7),pageStream(2)]
  let pdf='%PDF-1.4\n',xref='xref\n0 '+(objects.length+1)+'\n0000000000 65535 f \n'
  for(const [i,obj] of objects.entries()){
    xref+=String(pdf.length).padStart(10,'0')+' 00000 n \n'
    pdf+=(i+1)+' 0 obj\n'+obj+'\nendobj\n'
  }
  return Buffer.from(pdf+xref+'trailer\n<< /Size '+(objects.length+1)+' /Root 1 0 R >>\nstartxref\n'+pdf.length+'\n%%EOF\n','ascii')
}
const bytes=makePdf(),fingerprint=hash(bytes)
fs.writeFileSync(path.join(temp,'columns.pdf'),bytes)
fs.writeFileSync(path.join(paper,'main.tex'),'\\documentclass[twocolumn]{article}\n\\begin{document}\n'+[...left,...right].join('\n').replaceAll('%','\\%')+'\n\\end{document}\n')
fs.writeFileSync(path.join(data,'recent.json'),JSON.stringify([{root:paper,id:hash(paper.toLowerCase()).slice(0,16),name:'Synthetic columns'}]))

const results=[],errors=[]
let win,finished=false,doubleClickLine
function finish(error){
  if(finished)return
  finished=true
  if(error)errors.push(error.stack||String(error))
  const passed=results.filter(x=>x.pass).length
  const ok=!errors.length&&passed===results.length&&passed>0
  fs.writeFileSync(path.join(temp,'results.json'),JSON.stringify({version,renderer,fingerprint,passed,doubleClickLine,results,errors},null,2))
  console.log('Selection',version,passed+'/'+results.length,path.basename(temp))
  if(errors.length)console.error(errors)
  app.exit(ok?0:1)
}
process.on('uncaughtException',finish)
process.on('unhandledRejection',finish)
for(const k of ['APPDATA','LOCALAPPDATA','USERPROFILE','HOME','CODEX_HOME','TEMP','TMP'])process.env[k]=temp
process.env.PATH=[path.join(process.env.SystemRoot,'System32'),process.env.SystemRoot].join(path.delimiter)
for(const k of ['appData','home','temp','documents'])app.setPath(k,temp)
app.setPath('userData',path.dirname(data))
app.setPath('sessionData',mkdir(path.join(temp,'session')))
app.commandLine.appendSwitch('disable-background-networking')
app.commandLine.appendSwitch('disable-renderer-backgrounding')
app.commandLine.appendSwitch('force-device-scale-factor','1')
app.disableHardwareAcceleration()
Object.defineProperty(app,'isPackaged',{value:true,configurable:true})
process.argv.length=1
BrowserWindow.prototype.show=BrowserWindow.prototype.maximize=()=>{}
dialog.showErrorBox=(title,reason)=>finish(Error(title+' '+reason))
clipboard.writeText=()=>{errors.push('Unexpected native clipboard write')}
app.whenReady().then(()=>{
  session.defaultSession.webRequest.onBeforeRequest({urls:['http://*/*','https://*/*']},(_r,done)=>{
    errors.push('Unexpected external request')
    done({cancel:true})
  })
})

const evaluate=(fn,...args)=>win.webContents.executeJavaScript('('+fn.toString()+')(...'+JSON.stringify(args)+')',true)
async function waitFor(selector,ms=3000){
  const end=Date.now()+ms
  do{
    if(await evaluate(q=>!!document.querySelector(q)?.getClientRects().length,selector))return
    await pause(45)
  }while(Date.now()<end)
  throw Error('Missing '+selector)
}
// A DOM range measures one glyph. Only native mouse events create a selection.
function endpoint(word,end,page){
  const layer=document.querySelector('.sheet[data-page="'+page+'"] .textLayer')
  const walker=document.createTreeWalker(layer,NodeFilter.SHOW_TEXT)
  while(walker.nextNode()){
    const node=walker.currentNode,start=node.data.indexOf(word)
    if(start<0)continue
    const i=end?start+word.length-1:start
    const r=document.createRange()
    r.setStart(node,i);r.setEnd(node,i+1)
    const box=r.getBoundingClientRect()
    return {x:Math.round(box.left+box.width*(end ? .82 : .18)),y:Math.round(box.top+box.height/2)}
  }
  throw Error('Missing PDF run '+word)
}
const mouse=(type,point,drag=false,clickCount=1)=>win.webContents.sendInputEvent({
  type,...point,button:'left',clickCount,modifiers:drag?['leftButtonDown']:[]
})
async function drag(a,b){
  mouse('mouseMove',a)
  mouse('mouseDown',a)
  for(let i=1;i<=12;i++){
    mouse('mouseMove',{x:Math.round(a.x+(b.x-a.x)*i/12),y:Math.round(a.y+(b.y-a.y)*i/12)},true)
    await pause(12)
  }
  mouse('mouseUp',b)
  await pause(120)
}
async function click(selector){
  await waitFor(selector)
  const point=await evaluate(q=>{
    const r=document.querySelector(q).getBoundingClientRect()
    return {x:Math.round(r.left+r.width/2),y:Math.round(r.top+r.height/2)}
  },selector)
  mouse('mouseMove',point);mouse('mouseDown',point);mouse('mouseUp',point)
  await pause(90)
}
async function capture(name){
  for(let i=0;i<2;i++){
    win.webContents.invalidate()
    await win.webContents.capturePage()
    await pause(160)
  }
  const image=await win.webContents.capturePage()
  assert.ok(!image.isEmpty())
  fs.writeFileSync(path.join(temp,name+'.png'),image.toPNG())
}
function inspectSelection(){
  // Use a memory-only copy event. No OS clipboard commands or shortcuts.
  const selection=getSelection(),native=selection.toString()
  const data=new DataTransfer()
  const event=new ClipboardEvent('copy',{clipboardData:data,bubbles:true,cancelable:true})
  selection.anchorNode?.parentElement?.dispatchEvent(event)
  const copy=event.defaultPrevented?data.getData('text/plain'):native
  return {native,copy,handled:event.defaultPrevented,menu:!!document.querySelector('.quick .translate')?.getClientRects().length}
}
async function run(){
  assert.equal(win.isVisible(),false)
  await waitFor('.sheet[data-page="1"] .textLayer[data-ready="true"]',20000)
  await waitFor('.page-paint canvas')
  await evaluate(()=>{
    Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async()=>{throw Error('Clipboard disabled')}}})
    window.trustedDrags=0
    document.addEventListener('pointerup',e=>{if(e.isTrusted&&e.target.closest('.textLayer'))window.trustedDrags++},true)
    return document.fonts.ready.then(()=>true)
  })
  await pause(220)
  const cases=[
    ['left','We evaluate','remain stable.','We evaluate pass@1\nin 2024 using 128 independent trials.\nThe model reaches 92.5% accuracy.\nResults remain stable.'],
    ['right','A sample','settings agree.','A sample from 2021\ncontains 64 tasks with 5 repeats.\nHeld-out performance is 81.2%.\nAll 10 settings agree.'],
    ['partial','2024','128','2024 using 128'],
    ['midword','valuate','pass@','valuate pass@'],
    ['margin','Lead sentence','trials.',left.slice(0,2).join('\n'),-44,12],
    ['gutter','Other group','repeats.',right.slice(0,2).join('\n'),-32,15],
    ['scrolled','observation 40','observation 42.','observation 40.\nLeft column observation 41.\nLeft column observation 42.'],
    ['cross-page','Evidence from','32 trials.','Evidence from 2024\ncovers 32 trials.']
  ]
  for(const [label,start,end,expected,fromX=0,toX=0] of cases)for(const reverse of [false,true]){
    const name=label+(reverse?'-reverse':'-forward')
    if(label==='scrolled'&&!reverse){
      await evaluate(()=>{
        const area=document.querySelector('.pdf-scroll')
        const sheet=document.querySelector('.sheet[data-page="1"]')
        area.scrollTop=sheet.offsetTop+sheet.offsetHeight-area.clientHeight/2
      })
      await waitFor('.sheet[data-page="2"] .textLayer[data-ready="true"]')
      await pause(220)
    }
    const first=await evaluate(endpoint,start,false,1),last=await evaluate(endpoint,end,true,label==='cross-page'?2:1)
    first.x+=fromX;last.x+=toX
    await drag(...(reverse?[last,first]:[first,last]))
    const {native,copy,menu,handled}=await evaluate(inspectSelection)
    const screenshot=!reverse&&(label==='left'||label==='cross-page')
    if(screenshot)await capture(label+'-selection')
    let actual=null
    if(menu){
      await click('.quick .translate')
      const original='.tr-dialog[open] .tr-columns section:first-child .tr-body'
      await waitFor(original)
      actual=await evaluate(q=>document.querySelector(q).textContent,original)
      if(screenshot)await capture(label+'-original')
      await click('.tr-header .icon:last-child')
    }
    const pass=native===expected&&copy===expected&&actual===expected
    results.push({name,pass,first,last,expected,actual,native,copy,handled})
    console.log(pass?'PASS':'FAIL',name,JSON.stringify(actual))
  }
  assert.equal(await evaluate(()=>window.trustedDrags),results.length)
  await evaluate(()=>{document.querySelector('.pdf-scroll').scrollTop=0})
  await waitFor('.sheet[data-page="1"] .textLayer[data-ready="true"]')
  await pause(150)
  const point=await evaluate(endpoint,'evaluate',false,1)
  mouse('mouseMove',point)
  for(const count of [1,2]){
    mouse('mouseDown',point,false,count)
    mouse('mouseUp',point,false,count)
    await pause(65)
  }
  await waitFor('.reading-area.split .cm-content .cm-activeLine')
  doubleClickLine=await evaluate(()=>document.querySelector('.cm-content .cm-activeLine').textContent)
  assert.equal(doubleClickLine,left[0])
  finish()
}
app.on('browser-window-created',(_event,created)=>{
  win=created
  win.setContentSize(1400,880)
  win.webContents.setBackgroundThrottling(false)
  win.webContents.once('did-finish-load',()=>run().catch(finish))
  win.webContents.on('render-process-gone',(_e,r)=>finish(Error('Renderer exited '+r.reason)))
})
async function launch(){
  const {Workspace}=await import(pathToFileURL(path.join(res,'desktop','workspace.mjs')).href)
  const open=Workspace.prototype.open
  Workspace.prototype.open=function(...args){
    assert.equal(args[0],paper)
    this.engine.run=async()=>({ok:true,bytes:new Uint8Array(bytes),fingerprint,stamp:1,engine:'tectonic',diagnostics:[],sync:[],duration:1,log:''})
    return open.apply(this,args)
  }
  Workspace.prototype.probe=async()=>({available:{tectonic:true},models:[],codexAuth:'missing'})
  Workspace.prototype.addJob=()=>{errors.push('Unexpected model request');throw Error('No model in this test')}
  require(path.join(res,'desktop','main.cjs'))
}
setTimeout(()=>finish(Error('Selection test timed out')),60000).unref()
launch().catch(finish)
