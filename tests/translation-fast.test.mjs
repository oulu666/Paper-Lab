import {test} from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {setImmediate as nextTurn} from 'node:timers/promises'
import {fileURLToPath,pathToFileURL} from 'node:url'

const app=path.resolve(process.env.PAPERLAB_TEST_APP||fileURLToPath(new URL('../',import.meta.url)))
const {Workspace}=await import(pathToFileURL(path.join(app,'desktop/workspace.mjs')))
const {digest}=await import(pathToFileURL(path.join(app,'desktop/io.mjs')))
const file='main.tex',phrase='The estimate is stable.',translation='估计值稳定。'
const source='\\documentclass{article}\n\\begin{document}\nPRIVATE_LEFT 🌱 '+phrase+' Again, '+phrase+' PRIVATE_RIGHT\n\\end{document}\n'
const selection={kind:'source',file,line:3,from:source.lastIndexOf(phrase),text:phrase}
const query=(other={})=>({selection:{...selection},targetLanguage:'zh',provider:'gpt',model:'gpt-synthetic',effort:'high',quick:true,drafts:{},...other})
const submit=(w,input=query())=>w.addJob({...input,type:'translation',reuse:true})
const job=(w,id)=>w.p.jobs.find(j=>j.id===id)
const disk=w=>fs.readFileSync(w.store,'utf8')
const result=model=>({translation,summary:'Synthetic summary',items:[],resolvedModel:model})

// Each synthetic request stays pending until its test releases the corresponding slot.
function fixture(t){
  const base=fs.realpathSync(os.tmpdir())
  const dir=fs.mkdtempSync(path.join(base,'paperlab-fast-translation-'))
  const root=path.join(dir,'manuscript'),filename=path.join(root,file)
  const clients=[],calls=[],events=[]
  t.after(async()=>{
    for(const client of clients)client.close()
    for(const call of calls)call.resolve(result(call.job.model))
    await nextTurn()
    assert.equal(fs.realpathSync(dir),dir)
    assert.equal(path.dirname(dir),base)
    assert.ok(path.basename(dir).startsWith('paperlab-fast-translation-'))
    fs.rmSync(dir,{recursive:true,force:true,maxRetries:3})
  })
  fs.mkdirSync(root)
  fs.writeFileSync(filename,source)
  function open(){
    const w=new Workspace({
      data:path.join(dir,'state'),res:path.join(dir,'resources'),
      customTools:{codex:'synthetic',agy:'synthetic',ollama:'synthetic'},
      notify:event=>events.push(structuredClone(event)),
      runModel:(_snapshot,job,context)=>new Promise((resolve,reject)=>{
        calls.push({job:structuredClone(job),context,resolve,reject})
      })
    })
    clients.push(w)
    w.open(root)
    return w
  }
  function call(id){
    const matching=calls.filter(c=>c.job.id===id)
    assert.equal(matching.length,1,'Expected one provider invocation for '+id)
    return matching[0]
  }
  async function finish(id,outcome){
    const c=call(id)
    if(outcome instanceof Error)c.reject(outcome)
    else c.resolve(outcome??result(c.job.model))
    await nextTurn()
  }
  return {w:open(),open,root,filename,calls,events,call,finish}
}

test('Fast translation · lookup and reuse share one running or completed request across sessions',async t=>{
  const {w,open,filename,calls,events,finish}=fixture(t)
  const input=query(),original=structuredClone(input)
  const initial=disk(w)
  assert.deepEqual(w.translationLookup(input),{})
  assert.equal(w.p.jobs.length,0)
  assert.equal(calls.length,0)
  assert.equal(disk(w),initial)
  const id=submit(w,input)
  assert.equal(job(w,id).status,'running')
  function hit(client){
    const before=structuredClone(client.p.jobs),saved=disk(client),notifications=events.length
    assert.deepEqual(client.translationLookup(input),{id})
    assert.equal(submit(client,structuredClone(input)),id)
    assert.deepEqual(input,original)
    assert.deepEqual(client.p.jobs,before)
    assert.equal(client.p.jobs.length,1)
    assert.equal(disk(client),saved)
    assert.equal(events.length,notifications)
    assert.equal(calls.length,1)
  }
  hit(w)
  await finish(id)
  assert.equal(job(w,id).status,'done')
  assert.equal(job(w,id).translation,translation)
  assert.equal(job(w,id).summary,'Synthetic summary')
  assert.equal(job(w,id).sourceDigest,digest(source))
  hit(w)
  const reopened=open()
  assert.notEqual(reopened.p.session,w.p.session)
  hit(reopened)
  assert.equal(job(reopened,id).translationVersion,1)
  assert.deepEqual(reopened.p.items,[])
  assert.equal(fs.readFileSync(filename,'utf8'),source)
})

test('Fast translation · explicit retranslations bypass reuse while later automatic requests follow the active job',async t=>{
  const {w,calls,finish}=fixture(t)
  const first=submit(w)
  await finish(first)
  for(const extra of [{reuse:false},{}]){
    const previous=w.p.jobs.length
    const id=w.addJob({...query(),type:'translation',...extra})
    assert.equal(w.p.jobs.length,previous+1)
    assert.notEqual(first,id)
    assert.equal(submit(w),id)
    assert.deepEqual(w.translationLookup(query()),{id})
    await finish(id)
    assert.deepEqual(w.translationLookup(query()),{id})
    assert.equal(calls.length,previous+1)
  }
  assert.equal(new Set(calls.map(c=>c.job.id)).size,3)
  const a=w.addJob({...query(),type:'translation',reuse:false})
  const b=w.addJob({...query(),type:'translation'})
  assert.notEqual(a,b)
  assert.equal(calls.length,5)
  await finish(b)
  assert.equal(submit(w),a)
  await finish(a)
  assert.equal(calls.length,5)
})

test('Fast translation · only GPT and Codex default to low effort and project preferences stay intact',async t=>{
  const {w,call,finish,open}=fixture(t)
  w.setSettings({settings:{...w.p.settings,effort:'xhigh'}})
  const original=structuredClone(w.p.settings)
  const defaults=query()
  delete defaults.quick
  const standard=query({quick:false})
  delete standard.effort
  for(const [input,quick,effort] of [
    [defaults,true,'low'],[query({provider:'codex'}),true,'low'],
    [query({quick:false}),false,'high'],[standard,false,'xhigh'],
    [query({provider:'codex',quick:false}),false,'high'],
    [query({provider:'agy'}),false,'high'],[query({provider:'ollama'}),false,'high']
  ]){
    const id=submit(w,input)
    for(const record of [job(w,id),call(id).job]){
      assert.equal(record.quick,quick,input.provider)
      assert.equal(record.effort,effort,input.provider)
      assert.equal(record.translationVersion,1)
    }
    await finish(id)
    assert.deepEqual(w.translationLookup(input),{id})
    assert.deepEqual(w.p.settings,original)
  }
  for(const task of [{type:'proof',dim:'logic'},{type:'revision',prompt:'Synthetic revision'}]){
    const id=w.addJob({...task,provider:'gpt',model:'gpt-synthetic',effort:'high'})
    assert.equal(call(id).job.effort,'high')
    await finish(id,{items:[],summary:'Synthetic review'})
  }
  assert.deepEqual(open().p.settings,original)
})

test('Fast translation · language, provider, model, mode, occurrence and entry cannot cross-match',async t=>{
  const {w,finish,calls}=fixture(t)
  const id=submit(w)
  await finish(id)
  for(const change of [
    {targetLanguage:'ja'},{provider:'codex'},{model:'gpt-other'},{quick:false,effort:'low'},
    {selection:{...selection,from:source.indexOf(phrase)}}
  ])assert.deepEqual(w.translationLookup(query(change)),{},JSON.stringify(change))
  assert.deepEqual(w.translationLookup(query({effort:'xhigh'})),{id})
  w.addFile('alternate.tex')
  w.save({'alternate.tex':source})
  assert.deepEqual(w.translationLookup(query({selection:{...selection,file:'alternate.tex'}})),{})
  w.setSettings({entry:'alternate.tex'})
  assert.deepEqual(w.translationLookup(query()),{})
  w.setSettings({entry:file})
  assert.deepEqual(w.translationLookup(query()),{id})
  w.jobAction({action:'archive',id})
  assert.deepEqual(w.translationLookup(query()),{})
  assert.equal(calls.length,1)
})

test('Fast translation · whole-file digest follows unsaved edits even when the selected text and offsets stay fixed',async t=>{
  const {w,finish,calls,open,filename}=fixture(t)
  const first=submit(w)
  await finish(first)
  const changed=source.replace('PRIVATE_RIGHT','PRIVATE_DRAFT_SUFFIX')
  const draft=query({drafts:{[file]:changed}})
  assert.deepEqual(w.translationLookup(draft),{})
  const second=submit(w,draft)
  assert.notEqual(first,second)
  assert.equal(job(w,second).sourceDigest,digest(changed))
  assert.deepEqual(w.translationLookup(query()),{id:first})
  assert.deepEqual(w.translationLookup(draft),{id:second})
  await finish(second)
  assert.equal(fs.readFileSync(filename,'utf8'),source)
  assert.doesNotMatch(disk(w),/PRIVATE_LEFT|PRIVATE_RIGHT|PRIVATE_DRAFT_SUFFIX/)
  w.save(draft.drafts)
  const reopened=open()
  assert.deepEqual(reopened.translationLookup(query()),{id:second})
  assert.equal(submit(reopened),second)
  assert.equal(calls.length,2)
})

test('Fast translation · merged and undone translations cannot be reused even with an identical source digest',async t=>{
  const {w,finish,open,calls}=fixture(t)
  const id=submit(w)
  await finish(id)
  const applied=w.revise({id,action:'applyTranslation',expected:source})
  assert.equal(applied.items[0].status,'merged')
  assert.deepEqual(w.translationLookup(query()),{})
  assert.deepEqual(w.translationLookup(query({drafts:{[file]:source}})),{})
  w.revise({id:applied.items[0].id,action:'undo',expected:applied.change.text})
  assert.equal(w.p.files[file],source)
  const reopened=open()
  assert.deepEqual(reopened.translationLookup(query()),{})
  const next=submit(reopened)
  assert.notEqual(next,id)
  await finish(next)
  assert.equal(calls.length,2)
})

test('Fast translation · previews are scoped to one running task and never become history or disk content',async t=>{
  const {w,call,finish,events,root}=fixture(t)
  const id=submit(w)
  const {preview}=call(id).context
  const before=structuredClone(w.p.jobs),saved=disk(w)
  const partial='只用于预览的片段'
  const start=events.length
  preview(partial)
  assert.deepEqual(events.slice(start),[{
    id:w.p.id,session:w.p.session,translationPreview:{id,text:partial}
  }])
  assert.deepEqual(w.p.jobs,before)
  assert.equal(disk(w),saved)
  assert.deepEqual(w.translationLookup(query()),{id})
  await finish(id)
  assert.equal(job(w,id).translation,translation)
  assert.ok(!disk(w).includes(partial))
  assert.ok(!JSON.stringify(w.p.jobs).includes(partial))
  const count=events.length
  preview('Late result')
  assert.equal(events.length,count)
  const session=w.p.session
  w.open(root)
  assert.notEqual(w.p.session,session)
  const afterOpen=events.length
  preview('Previous session')
  assert.equal(events.length,afterOpen)
  assert.equal(job(w,id).translation,translation)
  assert.doesNotMatch(disk(w),/Late result|Previous session|只用于预览的片段/)
})

test('Fast translation · failure and cancellation abandon partial results, including callbacks arriving after a retry',async t=>{
  const {w,call,finish,events,calls,open}=fixture(t)
  const failed=submit(w)
  call(failed).context.preview('失败前预览')
  await finish(failed,Error('Synthetic failure'))
  assert.equal(job(w,failed).status,'failed')
  assert.deepEqual(w.translationLookup(query()),{})
  const cancelled=submit(w)
  assert.notEqual(cancelled,failed)
  const {signal,preview}=call(cancelled).context
  preview('取消前预览')
  w.jobAction({action:'cancel',id:cancelled})
  assert.ok(signal.aborted)
  assert.deepEqual(w.translationLookup(query()),{})
  const retry=submit(w)
  assert.notEqual(retry,cancelled)
  const count=events.length
  preview('取消后预览')
  call(failed).context.preview('失败后预览')
  assert.equal(events.length,count)
  await finish(cancelled,{...result('gpt-synthetic'),translation:'已丢弃的迟到译文'})
  assert.equal(job(w,cancelled).status,'cancelled')
  assert.ok(!job(w,cancelled).translation)
  assert.deepEqual(w.translationLookup(query()),{id:retry})
  await finish(retry)
  assert.deepEqual(open().translationLookup(query()),{id:retry})
  assert.doesNotMatch(disk(w),/预览|已丢弃的迟到译文/)
  assert.equal(calls.length,3)
})

test('Fast translation · a queued translation gets the next free slot without preempting any running proof',async t=>{
  const {w,call,finish,calls,events}=fixture(t)
  const proofs=['data','logic','terms','cite','layout','blind'].map(dim=>w.addJob({type:'proof',dim,provider:'gpt'}))
  const id=submit(w),other=query({targetLanguage:'de'}),cancelled=submit(w,other)
  assert.deepEqual(calls.map(c=>c.job.id),proofs.slice(0,4))
  assert.equal(job(w,id).status,'queued')
  assert.deepEqual(w.translationLookup(query()),{id})
  assert.equal(submit(w),id)
  assert.equal(w.p.jobs.length,8)
  assert.equal(w.running(),8)
  w.jobAction({id:cancelled,action:'cancel'})
  assert.deepEqual(w.translationLookup(other),{})
  for(const proof of proofs.slice(0,4)){
    assert.equal(job(w,proof).status,'running')
    assert.equal(call(proof).context.signal.aborted,false)
    call(proof).context.preview?.('Not a translation')
  }
  assert.ok(!events.some(e=>e.translationPreview))
  const review={summary:'Synthetic proof',items:[]}
  await finish(proofs[1],review)
  assert.equal(job(w,id).status,'running')
  assert.deepEqual(calls.map(c=>c.job.id),[...proofs.slice(0,4),id])
  assert.equal(job(w,proofs[4]).status,'queued')
  assert.equal(job(w,proofs[5]).status,'queued')
  await finish(id)
  await finish(proofs[0],review)
  assert.deepEqual(calls.slice(5).map(c=>c.job.id),proofs.slice(4))
  for(const proof of proofs.slice(2))await finish(proof,review)
  assert.ok(proofs.every(proof=>job(w,proof).status==='done'))
  assert.equal(job(w,cancelled).status,'cancelled')
  assert.ok(calls.every(c=>c.job.id!==cancelled))
  assert.equal(w.running(),0)
})

test('Fast translation · the PDF must still be current, on the same page and with the same selected text',async t=>{
  const {w,finish,calls}=fixture(t)
  w.engine.run=async({entry,files})=>({
    ok:true,bytes:Buffer.from('Synthetic PDF'),diagnostics:[],sync:[],
    fingerprint:digest(JSON.stringify({entry,files}))
  })
  const {fingerprint}=await w.compile()
  const passage={kind:'text',file:'',line:1,box:{page:1,x:10,y:12},fingerprint,text:phrase}
  const input=query({selection:passage})
  const id=submit(w,input)
  await finish(id)
  assert.deepEqual(w.translationLookup(input),{id})
  assert.equal(submit(w,query({selection:{...passage,box:{page:1,x:30}}})),id)
  assert.deepEqual(w.translationLookup(query()),{})
  for(const change of [{box:{page:2}},{text:'Other selection.'},{fingerprint:'stale'}]){
    assert.deepEqual(w.translationLookup(query({selection:{...passage,...change}})),{})
  }
  const drafts={[file]:source+'% unsaved synthetic note\n'}
  assert.deepEqual(w.translationLookup({...input,drafts}),{})
  const next=await w.compile({drafts})
  assert.notEqual(next.fingerprint,fingerprint)
  assert.deepEqual(w.translationLookup(input),{})
  assert.deepEqual(w.translationLookup(query({drafts,selection:{...passage,fingerprint:next.fingerprint}})),{})
  assert.equal(calls.length,1)
})

test('Fast translation · a matching request cannot bypass attachment restrictions or reuse a different resolved model',async t=>{
  const {w,calls,finish}=fixture(t)
  const id=submit(w)
  for(const extra of [
    {priorId:id},{image:'synthetic image'},{selection:{...selection,imageData:'synthetic image'}},
    {reference:'PRIVATE_ATTACHMENT'},{pdfText:'PRIVATE_PDF'},{dim:'data'}
  ])assert.throws(()=>submit(w,query(extra)))
  assert.equal(calls.length,1)
  assert.equal(w.p.jobs.length,1)
  assert.doesNotMatch(disk(w),/PRIVATE_|synthetic image/)
  await finish(id,result('gpt-different'))
  assert.deepEqual(w.translationLookup(query()),{})
  const retry=submit(w)
  assert.notEqual(retry,id)
  await finish(retry)
  assert.deepEqual(w.translationLookup(query()),{id:retry})
})
