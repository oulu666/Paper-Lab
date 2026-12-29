import {test} from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import vm from 'node:vm'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {setImmediate as nextTurn} from 'node:timers/promises'

const app=path.resolve(process.env.PAPERLAB_TEST_APP||fileURLToPath(new URL('../',import.meta.url)))
const load=file=>import(pathToFileURL(path.join(app,file)).href)
const {Workspace}=await load('desktop/workspace.mjs')
const {makePatch}=await load('core/patches.mjs')
const read=file=>fs.readFileSync(file,'utf8')
const source='\\documentclass{article}\n\\begin{document}\nAlpha\n\\end{document}\n'
const revision=(prompt,extra={})=>({type:'revision',provider:'codex',prompt,...extra})
const image='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='

function fixture(t,extra={}){
  const base=fs.realpathSync(os.tmpdir())
  const dir=fs.mkdtempSync(path.join(base,'paperlab-safety-'))
  const clients=[],calls=[],events=[]
  t.after(()=>{
    for(const client of clients)client.close()
    assert.equal(fs.realpathSync(dir),dir)
    assert.equal(path.dirname(dir),base)
    assert.ok(path.basename(dir).startsWith('paperlab-safety-'))
    fs.rmSync(dir,{recursive:true,force:true,maxRetries:3})
  })
  function paper(name,files){
    const root=path.join(dir,name)
    for(const [file,content] of Object.entries(files)){
      fs.mkdirSync(path.dirname(path.join(root,file)),{recursive:true})
      fs.writeFileSync(path.join(root,file),content)
    }
    return root
  }
  const first=paper('first',{'main.tex':source,'章节/方法.tex':'原文',...extra})
  const second=paper('second',{'main.tex':source.replace('Alpha','Beta')})
  function client(){
    const w=new Workspace({
      data:path.join(dir,'state'),res:path.join(dir,'resources'),
      customTools:{codex:'synthetic'},notify:event=>events.push(structuredClone(event)),
      runModel:async(snapshot,job)=>{
        calls.push({prompt:job.prompt,entry:snapshot.entry})
        return {items:[],summary:'Offline fixture'}
      }
    })
    w.engine.run=async snapshot=>({
      ok:true,diagnostics:[],sync:[],fingerprint:'fixture-'+snapshot.entry,
      bytes:Buffer.from('%PDF-1.4\n'+snapshot.entry+'\n%%EOF')
    })
    clients.push(w)
    return w
  }
  const w=client(),p=w.open(first)
  return {dir,first,second,w,p,client,calls,events}
}

// 只拦截指定文件的原子替换 保留备份和其他文件的真实写入
function failCommit(t,file){
  const rename=fs.renameSync
  const stub=t.mock.method(fs,'renameSync',(from,to)=>{
    if(path.resolve(to)===path.resolve(file))throw Error('simulated write failure')
    return rename(from,to)
  })
  return ()=>stub.mock.restore()
}

// 在独立上下文中执行真实IPC分发逻辑 禁用Electron启动和系统对话框
function dispatcher(workspace,dialog={}){
  const frame={url:pathToFileURL(path.join(app,'dist','index.html')).href}
  const sender={mainFrame:frame}
  const electron={dialog,app:{
    setName(){},setAppUserModelId(){},requestSingleInstanceLock:()=>false,quit(){}
  }}
  const modules=new Map([['electron',electron],['node:path',path],['node:fs',fs],['node:url',{pathToFileURL}]])
  const context=vm.createContext({
    __dirname:path.join(app,'desktop'),process:{argv:[]},workspace,windowStub:{webContents:sender},
    require(name){assert.ok(modules.has(name),'Unexpected dependency '+name);return modules.get(name)}
  })
  const filename=path.join(app,'desktop','main.cjs')
  vm.runInContext(read(filename),context,{filename})
  const handle=vm.runInContext('studio=workspace;win=windowStub;handle',context)
  return (cmd,project,args={})=>handle({sender,senderFrame:frame},cmd,{...args,projectId:project.id,session:project.session})
}

test('Returning to the same folder invalidates saves, checkpoints and jobs from its old session',async t=>{
  const {w,p,first,second,calls}=fixture(t)
  const call=dispatcher(w)
  const other=w.open(second)
  const again=w.recentOpen(p.id)
  assert.equal(again.id,p.id)
  assert.ok(again.session)
  assert.notEqual(again.session,p.session)
  const drafts={'main.tex':'old edits'}
  for(const [locale,message] of [['zh','项目已切换，请重新操作。'],['en','The project changed. Please try again.']]){
    await call('locale',again,{locale})
    for(const stale of [p,other]){
      await assert.rejects(call('save',stale,{drafts}),{message})
      await assert.rejects(call('checkpoint',stale,{drafts}),{message})
      await assert.rejects(call('job',stale,revision('old request')),{message})
    }
  }
  assert.deepEqual(calls,[])
  assert.equal(read(path.join(first,'main.tex')),source)
  assert.equal(w.openView().recovery,undefined)
  await call('checkpoint',again,{drafts})
  assert.deepEqual(w.openView().recovery.drafts,drafts)
})

test('A save dialog opened before a project switch cannot write a report afterwards',async t=>{
  const {w,p,second,dir}=fixture(t)
  let finishDialog
  const call=dispatcher(w,{showSaveDialog:()=>new Promise(resolve=>{finishDialog=resolve})})
  const filePath=path.join(dir,'existing.md')
  fs.writeFileSync(filePath,'keep')
  const pending=call('exportReport',p,{markdown:'old report',locale:'en'})
  const next=w.open(second)
  finishDialog({canceled:false,filePath})
  await assert.rejects(pending,{message:'The project changed. Please try again.'})
  assert.equal(read(filePath),'keep')
  assert.equal(w.p.session,next.session)
})

test('A failed recent-list commit leaves the previous project and its recovery location active',t=>{
  const {w,p,first,second}=fixture(t)
  const original=read(w.entryList),store=w.store,state=w.stateDir
  const unblock=failCommit(t,w.entryList)
  assert.throws(()=>w.open(second),/simulated write failure/)
  unblock()
  assert.equal(w.p.session,p.session)
  assert.equal(w.store,store)
  assert.equal(w.stateDir,state)
  assert.equal(read(w.entryList),original)
  assert.deepEqual(w.recent.map(r=>r.id),[p.id])
  w.save({'main.tex':'still first'})
  assert.equal(read(path.join(first,'main.tex')),'still first')
  assert.equal(read(path.join(second,'main.tex')),source.replace('Alpha','Beta'))
})

test('A failed history commit removes the image and cannot dispatch the rejected job later',async t=>{
  const {w,p,calls,events}=fixture(t)
  const history=read(w.store)
  const {fingerprint}=await w.compile()
  const selection={file:p.entry,line:3,kind:'box',fingerprint,box:{page:1,x:0,y:0,w:1,h:1}}
  const unblock=failCommit(t,w.store)
  assert.throws(()=>w.addJob(revision('rejected',{image,selection})),/simulated write failure/)
  unblock()
  assert.equal(read(w.store),history)
  assert.equal(w.running(),0)
  assert.deepEqual(w.p.jobs,[])
  assert.deepEqual(calls,[])
  assert.deepEqual(events,[])
  const images=path.join(w.stateDir,'images')
  assert.deepEqual(fs.existsSync(images)?fs.readdirSync(images):[],[])
  const id=w.addJob(revision('accepted'))
  await nextTurn()
  assert.deepEqual(calls,[{prompt:'accepted',entry:p.entry}])
  assert.deepEqual(JSON.parse(read(w.store)).jobs.map(j=>j.id),[id])
  assert.ok(events.length>0&&events.every(e=>e.id===p.id&&e.session===p.session))
  assert.equal(w.running(),0)
})

test('Failure to record a completed task raises a session warning and releases the worker',async t=>{
  const {w,p,events,calls}=fixture(t)
  const id=w.addJob(revision('finish'))
  const unblock=failCommit(t,w.store)
  await nextTurn()
  unblock()
  assert.equal(w.running(),0)
  assert.equal(w.p.jobs.find(j=>j.id===id).status,'done')
  assert.ok(events.some(e=>e.session===p.session&&e.warning?.includes('simulated write failure')))
  w.addJob(revision('next'))
  await nextTurn()
  assert.deepEqual(calls.map(c=>c.prompt),['finish','next'])
  assert.deepEqual(JSON.parse(read(w.store)).jobs.map(j=>j.status),['done','done'])
})

test('Recovery separates edited and deleted files, archives both, and restores clean drafts only',t=>{
  const {w,client,first,second}=fixture(t,{'removed.txt':'original'})
  const drafts={'main.tex':'uncommitted'}
  const conflicts={'章节/方法.tex':'本地修改','removed.txt':'draft of removed file'}
  const savedAt=w.checkpoint({...drafts,...conflicts})
  const chapter=path.join(first,'章节/方法.tex'),removed=path.join(first,'removed.txt')
  fs.writeFileSync(chapter,'外部修改')
  fs.unlinkSync(removed)
  assert.equal(w.open(second).recovery,undefined)
  const reopened=client()
  const state=reopened.open(first).recovery
  assert.deepEqual(state,{drafts,conflicts,savedAt})
  assert.throws(()=>reopened.checkpoint({}),/草稿/)
  assert.throws(()=>reopened.resolveRecovery({savedAt:savedAt+1,restore:true}),/恢复记录/)
  assert.deepEqual(reopened.openView().recovery,state)
  const result=reopened.resolveRecovery({savedAt,restore:true})
  assert.deepEqual(result.drafts,drafts)
  assert.equal(path.dirname(result.backup),path.join(reopened.stateDir,'backups'))
  for(const [file,text] of Object.entries(conflicts))assert.equal(read(path.join(result.backup,file)),text)
  assert.equal(fs.existsSync(path.join(result.backup,'main.tex')),false)
  assert.equal(read(path.join(first,'main.tex')),source)
  assert.equal(read(chapter),'外部修改')
  assert.equal(fs.existsSync(removed),false)
  assert.throws(()=>reopened.resolveRecovery({savedAt,restore:true}),/恢复记录/)
  const restored=client().initial().recovery
  assert.deepEqual(restored.drafts,drafts)
  assert.deepEqual(restored.conflicts,{})
})

test('A failed recovery archive keeps the pending choice retryable; discarding still backs up all text',t=>{
  const {w,first,client}=fixture(t)
  const drafts={'main.tex':'','章节/方法.tex':'保留草稿\n'}
  const savedAt=w.checkpoint(drafts)
  const next=client()
  assert.equal(next.initial().recovery.savedAt,savedAt)
  const recovery=path.join(next.stateDir,'recovery.json')
  const pending=read(recovery)
  const backupDir=path.join(next.stateDir,'backups')
  fs.writeFileSync(backupDir,'unavailable')
  assert.throws(()=>next.resolveRecovery({savedAt,restore:false}))
  assert.equal(read(recovery),pending)
  assert.throws(()=>next.checkpoint({}),/草稿/)
  fs.unlinkSync(backupDir)
  const result=next.resolveRecovery({savedAt,restore:false})
  assert.deepEqual(result.drafts,{})
  for(const [file,text] of Object.entries(drafts))assert.equal(read(path.join(result.backup,file)),text)
  assert.equal(read(path.join(first,'main.tex')),source)
  assert.equal(read(path.join(first,'章节/方法.tex')),'原文')
  assert.equal(fs.existsSync(recovery),false)
  assert.equal(client().initial().recovery,undefined)
})

test('Partial save exposes the committed files and restores just the remainder after restart',t=>{
  const {w,first,client}=fixture(t)
  const chapter='章节/方法.tex',main=path.join(first,'main.tex')
  const drafts={'main.tex':'saved first',[chapter]:'later'}
  w.checkpoint(drafts)
  const unblock=failCommit(t,path.join(first,chapter))
  const result=w.save(drafts)
  unblock()
  assert.deepEqual(result.saved,['main.tex'])
  assert.ok(result.error.includes(chapter)&&result.error.includes('simulated write failure'))
  assert.equal(read(main),drafts['main.tex'])
  assert.equal(w.p.files['main.tex'],read(main))
  assert.equal(read(path.join(first,chapter)),'原文')
  assert.equal(w.p.files[chapter],'原文')
  const backups=path.join(w.stateDir,'backups')
  const originals=fs.readdirSync(backups).map(name=>path.join(backups,name,'main.tex')).filter(f=>fs.existsSync(f))
  assert.deepEqual(originals.map(read),[source])
  const next=client(),pending=next.initial().recovery
  assert.deepEqual(pending.drafts,{[chapter]:drafts[chapter]})
  assert.deepEqual(pending.conflicts,{})
  const recovered=next.resolveRecovery({savedAt:pending.savedAt,restore:true})
  assert.deepEqual(next.save(recovered.drafts),[chapter])
  assert.equal(read(path.join(first,chapter)),drafts[chapter])
  assert.equal(client().initial().recovery,undefined)
  assert.equal(fs.existsSync(path.join(next.stateDir,'recovery.json')),false)
})

test('A review-history error after merge returns the committed text, warning and original backup',async t=>{
  const {w,first}=fixture(t)
  const patch=makePatch(w.p.files,{file:'main.tex',line:3,oldText:'Alpha',newText:'Gamma'})
  w.launcher=async()=>({items:[patch],summary:'Synthetic change'})
  w.addJob(revision('merge'))
  await nextTurn()
  const {id}=w.p.items[0]
  const unblock=failCommit(t,w.store)
  const result=w.revise({id,action:'merge',expected:source})
  unblock()
  const expected=source.replace('Alpha','Gamma')
  assert.match(result.warning,/simulated write failure/)
  assert.equal(result.change.text,expected)
  assert.equal(w.p.files['main.tex'],expected)
  assert.equal(read(path.join(first,'main.tex')),expected)
  assert.equal(read(path.join(w.stateDir,'backups',result.items[0].log[0].backup,'main.tex')),source)
  assert.equal(w.revise({id,action:'undo',expected}).change.text,source)
})

test('Failed settings persistence preserves the active entry, its privacy preferences and valid build',async t=>{
  const {w,p,dir}=fixture(t,{'other.tex':source})
  const before=structuredClone(p.settings)
  const build=await w.compile()
  const unblock=failCommit(t,w.store)
  assert.throws(()=>w.setSettings({entry:'other.tex',settings:{...before,sendData:!before.sendData}}),/simulated write failure/)
  unblock()
  assert.equal(w.p.entry,p.entry)
  assert.deepEqual(w.p.settings,before)
  assert.deepEqual(JSON.parse(read(w.store)).settings,before)
  const out=path.join(dir,'valid.pdf')
  w.exportPdf(out,build.fingerprint)
  assert.deepEqual(fs.readFileSync(out),build.bytes)
})

test('Stale source text, PDF snapshots and earlier manuscript threads cannot dispatch jobs',async t=>{
  const {w,p,calls}=fixture(t,{'other.tex':source})
  const {fingerprint}=await w.compile()
  const selection={file:p.entry,line:3,kind:'source',from:source.indexOf('Alpha'),text:'Alpha'}
  const drafts={[p.entry]:source.replace('Alpha','Beta')}
  assert.throws(()=>w.addJob(revision('stale source',{selection,drafts})),/选区/)
  const box={file:p.entry,line:3,kind:'box',fingerprint,box:{page:1,x:0,y:0,w:1,h:1}}
  assert.throws(()=>w.addJob(revision('stale box',{selection:box,image,drafts})),/选区/)
  assert.throws(()=>w.addJob({type:'proof',dim:'data',provider:'codex',pdfText:'old',fingerprint,drafts}),/选区|过期/)
  assert.equal(w.p.jobs.length,0)
  assert.equal(fs.existsSync(path.join(w.stateDir,'images')),false)
  const priorId=w.addJob(revision('valid',{selection}))
  await nextTurn()
  w.setSettings({entry:'other.tex'})
  assert.throws(()=>w.addJob(revision('wrong manuscript',{priorId})),/主文档/)
  assert.throws(()=>w.addJob(revision('unknown thread',{priorId:'missing'})),/上一轮/)
  assert.deepEqual(calls,[{prompt:'valid',entry:p.entry}])
})

test('Changing the entry or compiler while a build resolves invalidates that result before export',async t=>{
  const {w,dir}=fixture(t,{'other.tex':source})
  const dest=path.join(dir,'output.pdf')
  const changes=[{entry:'other.tex'},{settings:{...w.p.settings,engine:'xelatex'}}]
  for(const change of changes){
    const fingerprint='fixture-'+w.p.entry
    const old=w.compile()
    w.setSettings(change)
    assert.equal((await old).superseded,true)
    assert.equal(w.latest,null)
    assert.equal(w.build,null)
    assert.throws(()=>w.exportPdf(dest,fingerprint),/编译/)
    assert.equal(fs.existsSync(dest),false)
  }
  const fresh=await w.compile()
  w.exportPdf(dest,fresh.fingerprint)
  assert.deepEqual(fs.readFileSync(dest),fresh.bytes)
})

test('PDF export protects a same-named figure while allowing the main output at the exact path',async t=>{
  const {w,first}=fixture(t,{'main.pdf':'old output','figures/main.pdf':'keep figure'})
  const own=path.join(first,'main.pdf'),figure=path.join(first,'figures','main.pdf')
  const build=await w.compile()
  assert.throws(()=>w.exportPdf(own,'old fingerprint'),/编译/)
  assert.equal(read(own),'old output')
  assert.throws(()=>w.exportPdf(figure,build.fingerprint),/附件/)
  assert.equal(read(figure),'keep figure')
  w.exportPdf(own,build.fingerprint)
  assert.deepEqual(fs.readFileSync(own),build.bytes)
})

test('An alternate folder path does not turn manuscript attachments or notes into export targets',async t=>{
  const {w,dir,first}=fixture(t,{'figures/main.pdf':'figure','figures/notes.md':'notes'})
  const alias=path.join(dir,'alias')
  try{fs.symlinkSync(path.join(first,'figures'),alias,process.platform==='win32'?'junction':'dir')}
  catch(error){
    if(!['EPERM','EACCES','ENOTSUP'].includes(error.code))throw error
    return t.skip('Folder links unavailable on this volume')
  }
  const build=await w.compile()
  assert.throws(()=>w.exportPdf(path.join(alias,'main.pdf'),build.fingerprint),/附件|链接/)
  assert.throws(()=>w.exportReport(path.join(alias,'notes.md'),'report'),/源文件|链接/)
  assert.equal(read(path.join(first,'figures/main.pdf')),'figure')
  assert.equal(read(path.join(first,'figures/notes.md')),'notes')
})

test('Report export protects both editable and read-only sources; oversized and failed exports leave no partial output',t=>{
  const invalid=Buffer.from([0xff,0xfe,0x41,0x00])
  const {w,dir,first}=fixture(t,{'notes.md':'notes','legacy.md':invalid})
  const target=path.join(dir,'report.md')
  const notes=path.join(first,'notes.md'),legacy=path.join(first,'legacy.md')
  assert.ok(w.p.assets.some(a=>a.name==='legacy.md'))
  assert.throws(()=>w.exportReport(notes,'report'),/源文件/)
  assert.throws(()=>w.exportReport(legacy,'report'),/源文件/)
  assert.equal(read(notes),'notes')
  assert.deepEqual(fs.readFileSync(legacy),invalid)
  fs.writeFileSync(target,'previous report')
  assert.throws(()=>w.exportReport(target,'x'.repeat(8_000_001)),/大小限制/)
  assert.equal(read(target),'previous report')
  const unblock=failCommit(t,target)
  assert.throws(()=>w.exportReport(target,'retry'),/simulated write failure/)
  unblock()
  assert.equal(read(target),'previous report')
  assert.equal(fs.readdirSync(dir).some(f=>f.endsWith('.tmp')),false)
  w.exportReport(target,'# 审阅记录\n\n完整文本')
  assert.equal(read(target),'# 审阅记录\n\n完整文本')
})
