import {test} from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import {execFileSync} from 'node:child_process'
import {io,loadModule,res,makeSnapshot,create,dataDir,settle,act} from './support.mjs'
const {modelContext,validateReply,readAgy,cliPlan,modelRun,codexLogin,ollamaModels}=await loadModule('desktop/providers.mjs')
const {defaultGPT}=await loadModule('core/guides.mjs')
const data=dataDir()
const s=makeSnapshot('\\section{Method}\nWe utilize a model.\n\\input{methods}',{'methods.tex':'Here is the method.','unrelated.tex':'UNRELATED','results.csv':'correct,total\n1,2','other.txt':'NO PRIVATE INPUT'})
const j={type:'revision',provider:'codex',effort:'medium',model:'fixture',prompt:'精简表达',selection:{file:'main.tex',line:2,kind:'source',text:'We utilize a model.'}}
const valid={file:'main.tex',line:2,tier:3,title:'措辞',why:'动词精简',oldText:'utilize',newText:'use'}
const ok={summary:'Done',items:[valid]}
const run=(provider,options={},tool=fixture)=>modelRun(s,{...j,provider,...options},{tools:{[provider]:tool},data,signal:new AbortController().signal,stage:()=>{}})
let fixture
test('46 · Scoped context excludes unrelated text and CSV by default',()=>{
 const {prompt}=modelContext(s,j)
 assert.match(prompt,/2\|We utilize a model\./)
 assert.doesNotMatch(prompt,/UNRELATED|NO PRIVATE INPUT|correct,total|Here is the method/)
 const proof=modelContext(s,{provider:'codex',type:'proof',dim:'data',reference:'Author material',pdfText:'PDF text'}).prompt
 assert.match(proof,/Here is the method/)
 assert.match(proof,/Author material/);assert.match(proof,/PDF text/)
 assert.doesNotMatch(proof,/UNRELATED|NO PRIVATE INPUT|correct,total/)
})
test('47 · Guides, role, previous turn and consented CSV are included when requested',()=>{
 const snap=structuredClone(s)
 snap.settings.expert='systems';snap.settings.sendData=true
 snap.settings.guides.data='# Explicit reviewer guidance'
 const {prompt}=modelContext(snap,{type:'proof',dim:'data',provider:'codex',previous:'Prior request'})
 for(const term of ['系统研究审稿人','Explicit reviewer guidance','Prior request','correct,total'])assert.ok(prompt.includes(term))
})
test('48 · Schema, scope, anchoring, duplicate prevention and no executable substitutions',()=>{
 const r=validateReply({summary:'mock',items:[valid,valid,{...valid,file:'../x.tex'},{...valid,file:'methods.tex',oldText:'method'},{...valid,oldText:'not found'},{...valid,newText:'\\input{x}'},{...valid,newText:'\\openout0=test'}]},s,j)
 assert.equal(r.items.length,1);assert.equal(r.items[0].start,s.files[s.entry].indexOf('utilize'))
 assert.match(r.summary,/6 条建议/)
 assert.throws(()=>validateReply('{}',s,j));assert.throws(()=>validateReply('garbage',s,j))
 assert.equal(validateReply('```json\n'+JSON.stringify(ok)+'\n```',s,j).items.length,1)
 assert.equal(validateReply({summary:'check',items:[{...valid,newText:'utilize'}]},s,j).items[0].newText,null)
})
test('49 · Codex launch flags, effort and model handling without shell interpolation',()=>{
 const p=cliPlan('codex',{model:'example-model',effort:'high',image:true,prompt:'user text with spaces'})
 assert.equal(p.args[0],'exec');assert.equal(p.args.at(-1),'-')
 for(const key of ['--ephemeral','--no-subagents','read-only','schema.json','reply.json','selection.png','high','example-model'])assert.ok(p.args.includes(key),key)
 assert.equal(p.input,'user text with spaces')
 assert.throws(()=>cliPlan('codex',{model:'x; command'}))
 assert.throws(()=>cliPlan('agy',{model:'--bad-option'}))
 assert.throws(()=>cliPlan('other',{}))
})
test('50 · Antigravity streaming input, terminal structured output, bad event handling',()=>{
 const p=cliPlan('agy',{effort:'low',prompt:'测试\nnext line',image:true})
 assert.equal(p.input.trim().split('\n').length,1)
 assert.equal(JSON.parse(p.input).event,'user')
 assert.match(JSON.parse(p.input).message.content,/selection\.png/)
 assert.deepEqual(readAgy('pipeline text\n'+JSON.stringify({event:'result',result:{status:'SUCCESS',structured_output:ok}})),ok)
 assert.throws(()=>readAgy('{"event":"result","result":{"status":"ERROR","error":"fixture failure"}}'),/fixture failure/)
 assert.throws(()=>readAgy('{"event":"init"}'))
})
test('51 · Codex CLI option parsing on installed binary without requesting inference',async t=>{
 const exe=io.detectTools(res).codex
 if(!exe)return t.skip('No installed Codex CLI')
 const p=cliPlan('codex',{model:'example-model',effort:'medium',image:true,prompt:'Test'})
 const r=await io.execute(exe,[...p.args.slice(0,-1),'--help'],{cwd:data})
 assert.equal(r.code,0,r.stderr)
 for(const token of ['--effort','--no-subagents','--output-schema','--image','--web-search','--sandbox'])assert.ok(r.stdout.includes(token),token)
})
test('52 · Controlled local CLI fixture performs complete codex and agy subprocess round trips',async()=>{
 const net=path.join(process.env.SystemRoot,'Microsoft.NET/Framework64/v4.0.30319/csc.exe')
 fixture=path.join(data,'Protocol Fixture.exe')
 execFileSync(net,['/nologo','/target:exe','/codepage:65001','/out:'+fixture,path.resolve('tests/FixtureCli.cs')],{windowsHide:true})
 const image='data:image/png;base64,'+fs.readFileSync(path.join(res,'dist/icon.png')).toString('base64')
 for(const provider of ['codex','agy']){
   const result=await run(provider,{image,model:'with-image'})
   assert.equal(result.items.length,1)
   if(provider==='codex')assert.equal(result.resolvedModel,'fixture-codex-resolved')
   assert.equal(result.items[0].newText,'use')
   assert.deepEqual(fs.readdirSync(path.join(data,'sessions')),[])
   await assert.rejects(()=>run(provider,{model:'fail-fixture'}),/未返回有效结果/)
   assert.deepEqual(fs.readdirSync(path.join(data,'sessions')),[])
   const off=structuredClone(s);off.settings.sendImage=false
   const no=await modelRun(off,{...j,image,provider,model:'no-image'},{tools:{[provider]:fixture},data,signal:new AbortController().signal,stage:()=>{}})
   assert.equal(no.items.length,1)
 }
})
test('53 · Fixture model result passes through task queue, review, merge, undo and reload',async()=>{
 const w=create({customTools:{codex:fixture}}),p=w.create(w.data,'Fixture')
 w.save({'main.tex':s.files[s.entry]})
 const id=w.addJob(j);await settle(w)
 const job=w.p.jobs.find(x=>x.id===id)
 assert.equal(job.status,'done',job.summary)
 assert.equal(job.resolvedModel,'fixture-codex-resolved')
 const i=p.items[0];act(w,i)
 assert.match(p.files[p.entry],/We use a model/)
 act(w,i,'undo')
 const refreshed=w.open(p.root)
 assert.equal(refreshed.files[p.entry],s.files[s.entry])
 assert.equal(refreshed.jobs[0].resolvedModel,'fixture-codex-resolved')
})
test('54 · Local Ollama transport with text-only and vision simulated responses',async t=>{
 const calls=[]
 t.mock.method(globalThis,'fetch',async(url,opts)=>{
   assert.match(String(url),/^http:\/\/127\.0\.0\.1:11434\/api\//)
   calls.push([String(url),opts.body?JSON.parse(opts.body):null])
   const x=String(url).endsWith('/tags')?{models:[{name:'fake:cloud'},{name:'vision'},{name:'text'}]}:String(url).endsWith('/show')?{capabilities:JSON.parse(opts.body).model==='vision'?['vision']:[]}:{model:JSON.parse(opts.body).model,message:{content:JSON.stringify(ok)}}
   return new Response(JSON.stringify(x))
 })
 assert.deepEqual(await ollamaModels(),['vision','text'])
 for(const model of ['text','vision']){
   const r=await run('ollama',{model,image:'data:image/png;base64,QUJD'})
   assert.equal(r.items[0].oldText,'utilize');assert.equal(r.resolvedModel,model)
   const input=calls.at(-1)[1]
   assert.equal(!!input.messages[0].images,model==='vision')
   assert.equal(input.stream,false)
   if(model==='text')assert.match(r.summary,/不支持图片/)
 }
 await assert.rejects(()=>run('ollama',{model:'uninstalled'}),/已安装/)
})
test('55 · Abort handling does not leave pending workers',async()=>{
 const c=new AbortController();c.abort()
 await assert.rejects(()=>modelRun(s,j,{signal:c.signal}),/取消/)
 await assert.rejects(()=>io.execute(fixture,[],{cwd:data,signal:c.signal}),/取消/)
})
test('56 · Missing Codex, legacy provider and aborted signals never fall back to suggestions',async()=>{
 assert.equal(await codexLogin(''),'missing')
 await assert.rejects(()=>modelRun(s,{...j,provider:'local'},{signal:new AbortController().signal}),/模型工具/)
 await assert.rejects(()=>modelRun(s,{...j,provider:'gpt'},{tools:{},signal:new AbortController().signal}),/模型 ID/)
 await assert.rejects(()=>modelRun(s,{...j,provider:'gpt',model:defaultGPT},{tools:{},signal:new AbortController().signal}),/未找到/)
})
test('57 · The GPT tool always pins a GPT model via the existing Codex account',()=>{
 const plan=cliPlan('gpt',{prompt:'QA',image:false,effort:'high'})
 assert.equal(plan.args[plan.args.indexOf('--model')+1],defaultGPT)
 for(const setting of ['--ephemeral','--no-subagents','--no-read-memories','shell_tool','computer_use','apps','unified_exec','read-only'])assert.ok(plan.args.includes(setting))
 assert.ok(!cliPlan('codex',{prompt:'QA'}).args.includes('--model'))
 assert.throws(()=>cliPlan('gpt',{prompt:'QA',model:'non-gpt'}))
})
test('58 · Unselected bibliography and data files are not sent for a general revision',()=>{
 const snap=makeSnapshot('We use a model.',{'a.bib':'private-bibliography','counts.csv':'private-data','draft.tex':'unrelated-draft'})
 const {prompt}=modelContext(snap,{type:'revision',prompt:'edit',provider:'gpt'})
 assert.doesNotMatch(prompt,/private-data|private-bibliography|unrelated-draft/)
})
test('59 · Long multi-file manuscripts and included evidence fit within the hosted model context',()=>{
 const snap=makeSnapshot(('a'.repeat(499)+'\n').repeat(285)+'\\input{appendix}',{'appendix.tex':'b'.repeat(47000)+'TAIL_MARKER'})
 const r=modelContext(snap,{type:'revision',prompt:'check',provider:'gpt'})
 assert.equal(r.truncated,false);assert.match(r.prompt,/TAIL_MARKER/)
})
test('60 · Review records distinguish a requested model from a reported one',async()=>{
 const w=create({customTools:{codex:fixture},runModel:async(s,j)=>({items:[],summary:'fixture',resolvedModel:'gpt-different'})})
 const p=w.demo()
 const id=w.addJob({type:'revision',prompt:'test only'})
 await settle(w)
 const j=p.jobs.find(j=>j.id===id)
 assert.equal(j.provider,'gpt');assert.equal(j.transport,'codex')
 assert.equal(j.model,defaultGPT);assert.equal(j.resolvedModel,'gpt-different')
})
