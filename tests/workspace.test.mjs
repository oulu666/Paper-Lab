import {test} from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import {setTimeout as delay} from 'node:timers/promises'
import {io,create,Workspace,res,act,loadModule,settle,dataDir,reviewDemo,testAnswers} from './support.mjs'
const {dimensions}=await loadModule('core/guides.mjs')
const {makePatch}=await loadModule('core/patches.mjs')
const read=(f)=>fs.readFileSync(f,'utf8')
const revision=(prompt,extras={})=>({type:'revision',prompt,...extras})
test('20 · Only supported relative paths; no traversal, device names or unsafe paths',()=>{
 for(const name of ['../x.tex','D:/test.tex','/etc/a','sub/../../etc','foo\\bar','con.tex','aux','a//b','b/COM1.dat','.env','a. /b.tex','test:alt.tex'])assert.throws(()=>io.safeRelative(name),undefined,name)
 assert.equal(io.safeRelative('章节 2/实验.tex'),'章节 2/实验.tex')
})
test('61 · Existing demo migrates with its original history backed up and no fake GPT attribution',()=>{
 const w=create(),p=reviewDemo(w)
 for(const j of p.jobs){j.provider='local';j.sample=true;delete j.transport;delete j.resolvedModel}
 p.settings.provider='local'
 p.items[2].edited=true
 const old={settings:p.settings,entry:p.entry,items:p.items,jobs:p.jobs}
 fs.writeFileSync(w.store,JSON.stringify(old))
 const prior=read(w.store)
 const q=w.open(p.root,true)
 assert.equal(q.settings.provider,'gpt')
 assert.equal(q.items.length,1)
 assert.ok(q.items[0].edited)
 assert.equal(q.jobs[0].provider,'local')
 assert.equal(read(path.join(w.stateDir,'review.before-codex.json')),prior)
 assert.equal(w.open(p.root,true).items.length,1)
})
test('62 · Newly opened folders and explicit main files do not launch a model on their own',()=>{
 let calls=0
 const w=create({runModel:async()=>{calls++;throw Error('Unexpected call')}})
 const p=w.create(w.data,'source')
 fs.writeFileSync(path.join(p.root,'secondary.tex'),'\\documentclass{article}\n\\begin{document}Other\\end{document}')
 const q=w.openTarget(path.join(p.root,'secondary.tex'))
 assert.equal(q.entry,'secondary.tex');assert.equal(q.name,'secondary')
 assert.equal(w.openTarget(p.root).entry,'secondary.tex')
 assert.equal(w.initial().entry,'secondary.tex')
 assert.equal(calls,0)
 assert.equal(q.items.length,0);assert.equal(q.jobs.length,0)
 assert.throws(()=>w.openTarget(path.join(p.root,'references.bib')))
})
test('63 · Reopening a project from v1.1 chooses GPT without altering paper or privacy settings',()=>{
 const w=create({customTools:{codex:'test'}}),p=w.demo()
 const old={settings:{...p.settings,models:{codex:'',ollama:'',agy:''},provider:'codex',sendData:false,sendImage:false},jobs:[],items:[],entry:p.entry,suggestionVersion:2}
 delete old.settings.modelPreferences
 fs.writeFileSync(w.store,JSON.stringify(old))
 const q=w.initial()
 assert.equal(q.settings.provider,'gpt')
 assert.equal(q.settings.sendData,false);assert.equal(q.settings.sendImage,false)
 assert.ok(q.available.gpt)
 assert.deepEqual(q.files,p.files)
 const r=w.setSettings({settings:{...q.settings,provider:'codex'}})
 assert.equal(w.initial().settings.provider,'codex')
 assert.equal(r.settings.models.codex,'')
})
test('64 · An unavailable CLI cannot create a local fallback or silently switch providers',()=>{
 const w=create({customTools:{}}),p=w.demo()
 assert.equal(p.available.gpt,false)
 assert.throws(()=>w.addJob({type:'revision',prompt:'please revise'}),/Codex/)
 assert.throws(()=>w.addJob({type:'proof',dim:'data'}),/Codex/)
 assert.throws(()=>w.addJob({type:'proof',dim:'data',provider:'local'}),/有效/)
 assert.equal(p.jobs.length,0);assert.equal(p.items.length,0)
})
test('21 · Discovery selects the entry, ignores hidden files and distinguishes assets',()=>{
 const d=dataDir()
 fs.mkdirSync(path.join(d,'sections'));fs.mkdirSync(path.join(d,'.git'))
 for(const [file,text] of Object.entries({'a.tex':'\\section{Not an entry}','main.tex':'\\documentclass{article}','data.csv':'A,B','sections/z.tex':'ok','.env':'NO','secret.json':'NO','auth.json':'NO','graph.png':'bytes','.git/f.tex':'comment'}))fs.writeFileSync(path.join(d,file),text)
 const info=io.scan(d)
 assert.equal(info.entry,'main.tex');assert.equal(info.assets.length,1)
 assert.deepEqual(Object.keys(info.files).sort(),['a.tex','data.csv','main.tex','sections/z.tex'])
})
test('22 · Creation refuses existing projects, unsafe and duplicate files',()=>{
 const w=create(),p=w.create(w.data,'中文与 spaces','zh')
 assert.equal(p.demo,false);assert.ok(p.files['main.tex'].includes('论文标题'))
 assert.throws(()=>w.create(w.data,p.name),/同名/)
 assert.throws(()=>w.addFile('bad.exe'));assert.throws(()=>w.addFile('../x.tex'))
 assert.equal(w.addFile('章节/方法.tex'),'章节/方法.tex')
 assert.throws(()=>w.addFile('章节/方法.tex'),/已经存在/)
 w.save({'章节/方法.tex':'\\section{方法}\n'})
 assert.match(read(path.join(p.root,'章节/方法.tex')),/方法/)
})
test('23 · BOM and CRLF are preserved on save, old bytes are backed up',()=>{
 const w=create(),d=io.folder(path.join(w.data,'paper')),f=path.join(d,'main.tex')
 const original='\uFEFF\\documentclass{article}\r\n中文\r\n'
 fs.writeFileSync(f,original)
 const p=w.open(d)
 assert.equal(p.files[p.entry],'\\documentclass{article}\n中文\n')
 w.save({'main.tex':p.files[p.entry].replace('中文','中文改稿')})
 assert.equal(read(f),original.replace('中文','中文改稿'))
 const b=path.join(w.stateDir,'backups')
 assert.equal(read(path.join(b,fs.readdirSync(b)[0],p.entry)),original)
})
test('24 · External edits block multi-file saves before the first file is changed',()=>{
 const w=create(),p=w.demo()
 const f=path.join(p.root,p.entry),other='sections/discussion.tex'
 const bytes=read(f)
 fs.appendFileSync(path.join(p.root,other),'\n% External edit\n')
 assert.throws(()=>w.save({[p.entry]:'changed',[other]:'changed'}),/外部程序/)
 assert.equal(read(f),bytes);assert.match(read(path.join(p.root,other)),/External edit/)
 assert.throws(()=>w.save({'ghost.tex':'content'}));assert.throws(()=>w.save({[p.entry]:'\x00'}))
})
test('25 · Merge, archive, reopen, undo and complete backup sequence',()=>{
 const w=create(),p=reviewDemo(w),i=p.items[0],f=path.join(p.root,i.file),original=read(f)
 assert.throws(()=>w.revise({id:i.id,action:'merge',expected:'unsaved'}),/未保存/)
 act(w,i)
 assert.equal(i.status,'merged');assert.match(read(f),/86\.4\\% accuracy/)
 assert.ok(p.jobs.find(j=>j.id===i.jobId).archived)
 const record=i.log[0]
 assert.equal(read(path.join(w.stateDir,'backups',record.backup,i.file)),original)
 const other=new Workspace({res,data:w.data}),reopened=other.initial()
 const ri=reopened.items.find(v=>v.id===i.id)
 assert.equal(ri.status,'merged')
 act(other,ri,'undo')
 assert.equal(ri.status,'pending');assert.equal(read(f),original)
 assert.equal(ri.log.length,2);assert.equal(ri.log[0].afterHash,ri.log[1].beforeHash)
 assert.equal(ri.log[1].afterHash,ri.log[0].beforeHash)
})
test('26 · Ignore/restore and custom suggestion edit do not alter source until accepted',()=>{
 const w=create(),p=reviewDemo(w),i=p.items[2]
 const f=path.join(p.root,i.file),original=read(f)
 act(w,i,'ignore');assert.equal(i.status,'ignored')
 act(w,i,'restore');assert.equal(i.status,'pending')
 act(w,i,'edit','The method description has been edited.')
 assert.equal(i.edited,true);assert.equal(read(f),original)
 act(w,i);assert.match(read(f),/description has been edited/)
 act(w,i,'undo');assert.equal(read(f),original)
})
test('27 · Conflicting suggestions are isolated and recover after undo',async()=>{
 const w=create({customTools:{codex:'fixture'},runModel:async s=>({items:[makePatch(s.files,{...testAnswers[0],newText:'82.1\\%'})],summary:'QA'})}),p=reviewDemo(w),i=p.items[0]
 const id=w.addJob(revision('替换为 82.1\\%',{selection:{file:i.file,line:i.line,kind:'source',from:i.start,text:i.oldText}}))
 await settle(w)
 const other=p.items.find(it=>it.jobId===id)
 assert.ok(other);assert.equal(other.start,i.start)
 act(w,i);assert.equal(other.status,'conflict')
 assert.throws(()=>act(w,other))
 act(w,i,'undo');assert.equal(other.status,'pending')
 act(w,other);assert.equal(i.status,'conflict')
 act(w,other,'undo');assert.equal(i.status,'pending')
})
test('28 · Changing content after acceptance protects new manual changes against stale undo',()=>{
 const w=create(),p=reviewDemo(w),i=p.items[0]
 act(w,i)
 const manual=p.files[i.file].replace(i.newText,'87.1\\%')
 w.save({[i.file]:manual})
 assert.throws(()=>act(w,i,'undo'),/原文已改变/)
 assert.equal(read(path.join(p.root,i.file)),manual)
})
test('29 · Settings, main file, guides and recent projects remain separate',()=>{
 const w=create(),p=w.demo(),next=w.create(w.data,'Second')
 w.addFile('alternative.tex')
 const config=structuredClone(next.settings)
 config.guides.data='# 指南 A';config.glossary='术语甲 => 术语乙';config.fontSize=17
 w.setSettings({settings:config,entry:'alternative.tex'})
 assert.throws(()=>w.setSettings({entry:'bad.tex'}))
 const demo=w.recentOpen(p.id)
 assert.notEqual(demo.settings.glossary,config.glossary);assert.equal(demo.items.length,0)
 const other=w.recentOpen(next.id)
 assert.equal(other.entry,'alternative.tex');assert.equal(other.settings.guides.data,'# 指南 A')
 assert.equal(other.settings.fontSize,17);assert.equal(other.items.length,0)
 assert.throws(()=>w.recentOpen('fake'))
})
test('30 · All six model-backed dimensions use GPT through Codex, and identical patches deduplicate',async()=>{
 const calls=[]
 const w=create({customTools:{codex:'fixture'},runModel:async(s,j)=>{
   calls.push([j.provider,j.transport,j.model])
   return {summary:'QA',items:['data','logic'].includes(j.dim)?[makePatch(s.files,{...testAnswers[0],dim:j.dim})]:[]}
 }})
 const p=w.demo(),original=JSON.stringify(p.files)
 for(const d of dimensions)w.addJob({type:'proof',dim:d.id})
 await settle(w)
 assert.equal(calls.length,6)
 assert.ok(calls.every(([provider,transport,id])=>provider==='gpt'&&transport==='codex'&&id==='gpt-6.3-astra'))
 assert.ok(p.jobs.every(j=>j.status==='done'));assert.equal(p.items.length,1)
 assert.equal(p.jobs.find(j=>j.dim==='cite').ids.length,0)
 assert.ok(p.jobs.find(j=>j.dim==='data').ids.includes(p.items[0].id))
 assert.equal(p.items[0].alsoBy.length,1)
 assert.equal(JSON.stringify(p.files),original)
})
test('31 · Four concurrent independent snapshots, queued jobs and cancellation',async()=>{
 const snapshots=[]
 let current=0,max=0
 const w=create({customTools:{codex:"fixture"},runModel:async(s,j,{signal})=>{
    current++;max=Math.max(max,current)
    snapshots.push(s.files['main.tex']);s.files['main.tex']='modified snapshot'
    try{await delay(50,null,{signal});return {items:[],summary:j.prompt}}
    finally{current--}
 }})
 const p=w.demo(),source=p.files[p.entry],ids=[]
 for(let i=0;i<7;i++)ids.push(w.addJob(revision('task '+i,{drafts:{[p.entry]:source+i}})))
 assert.equal(w.controllers.size,4);assert.equal(w.queue.length,3)
 assert.throws(()=>w.open(p.root),/运行/)
 w.jobAction({id:ids[0],action:'cancel'});w.jobAction({id:ids.at(-1),action:'cancel'})
 await settle(w)
 assert.equal(max,4);assert.equal(snapshots.length,6);assert.ok(snapshots.every((t,i)=>t===source+i))
 assert.equal(p.jobs.filter(j=>j.status==='cancelled').length,2);assert.equal(p.files[p.entry],source)
})
test('32 · Follow-up threads preserve prompts, prior modifications, image and model provenance',async()=>{
 let previous=''
 const w=create({customTools:{codex:"fixture"},runModel:async(s,job)=>{previous=job.previous;return {items:[],summary:'合成响应',resolvedModel:'fixture-version-1'}}})
 const p=reviewDemo(w),prior=p.jobs[0]
 const image='data:image/png;base64,'+fs.readFileSync(path.join(res,'dist/icon.png')).toString('base64')
 const id=w.addJob(revision('再校对',{provider:'ollama',priorId:prior.id,selection:prior.selection,image}))
 await settle(w)
 assert.equal(w.readImage(id),image);assert.equal(w.readImage(prior.id),null)
 const j=p.jobs.find(j=>j.id===id)
 assert.match(previous,/86\.4/);assert.equal(j.turn,2)
 assert.equal(j.resolvedModel,'fixture-version-1')
 w.jobAction({id,action:'archive'});assert.equal(j.archived,true)
 w.jobAction({id,action:'restore'});assert.equal(j.archived,false)
})
test('33 · Dangerous changes, missing tools and invalid input are blocked',()=>{
 const w=create({customTools:{}}),p=reviewDemo(w),item=p.items[0]
 const original=p.files[item.file]
 act(w,item,'edit','\\openout0=file')
 assert.throws(()=>act(w,item),/文件读写/)
 assert.equal(p.files[item.file],original)
 assert.throws(()=>w.addJob(revision('test',{provider:'agy'})),/命令行/)
 assert.throws(()=>w.addJob(revision('test',{provider:'codex'})),/命令行/)
 assert.throws(()=>w.addJob(revision('    ')))
 assert.throws(()=>w.addJob(revision('test',{selection:{file:'unknown.tex',line:1}})))
 assert.throws(()=>w.addJob({type:'proof',provider:'local',dim:'invalid'}))
})
test('34 · Failures of one provider do not prevent the next task or change files',async()=>{
 const w=create({customTools:{codex:"fixture"},runModel:async(s,j)=>{if(j.prompt==='fail')throw Error('example outage');return{summary:'ok',items:[]}}})
 const p=w.demo(),before=JSON.stringify(p.files)
 w.addJob(revision('fail'));w.addJob(revision('ok'));await settle(w)
 assert.equal(p.jobs.at(-2).status,'failed');assert.equal(p.jobs.at(-1).status,'done')
 assert.equal(JSON.stringify(p.files),before)
})
