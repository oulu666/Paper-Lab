import {test} from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {setImmediate as nextTurn} from 'node:timers/promises'
import {Workspace,settle} from './support.mjs'

const tools={codex:'mock-codex',dsh:'mock-dsh',agy:'mock-agy'}
const sample='The sample contains 12 sentences.'
const phrase='This paragraph contains 12 words.'
const source='\\documentclass{article}\n\\begin{document}\nPRIVATE_MANUSCRIPT '+phrase+'\n\\end{document}\n'
const selection={kind:'source',file:'main.tex',from:source.indexOf(phrase),line:3,text:phrase}
const request=(extra={})=>({requestId:randomUUID(),provider:'lmstudio',model:'qwen@q4',localPort:1235,locale:'zh',...extra})
const reply=job=>({translation:'样本包含 12 个句子。',summary:'Provider-only details',items:[],resolvedModel:job.model||'fixture-default'})
const secret='sk-'+'x'.repeat(40)

function fixture(t,answer=reply,customTools=tools){
  const base=fs.realpathSync(os.tmpdir())
  const dir=fs.mkdtempSync(path.join(base,'paperlab-connections-'))
  const clients=[],calls=[],events=[]
  t.after(()=>{
    for(const client of clients)client.close()
    assert.equal(fs.realpathSync(dir),dir)
    assert.equal(path.dirname(dir),base)
    assert.ok(path.basename(dir).startsWith('paperlab-connections-'))
    fs.rmSync(dir,{recursive:true,force:true,maxRetries:3})
  })
  function project(name){
    const root=path.join(dir,name)
    fs.mkdirSync(root)
    fs.writeFileSync(path.join(root,'main.tex'),source)
    return root
  }
  function open(root){
    const w=new Workspace({
      data:path.join(dir,'state'),res:path.join(dir,'resources'),customTools:{...customTools},
      notify:event=>events.push(structuredClone(event)),
      runModel:async(snapshot,job,context)=>{
        calls.push({snapshot:structuredClone(snapshot),job:structuredClone(job),signal:context.signal})
        return answer(job,context)
      }
    })
    clients.push(w)
    w.open(root)
    return w
  }
  const root=project('PRIVATE_FOLDER')
  return {w:open(root),root,project,open,calls,events}
}

function filesIn(dir){
  const entries=fs.readdirSync(dir,{recursive:true}).sort()
  return Object.fromEntries(entries.filter(rel=>fs.statSync(path.join(dir,rel)).isFile())
    .map(rel=>[rel,fs.readFileSync(path.join(dir,rel),'utf8')]))
}

function failed(r){
  assert.equal(r.ok,false)
  assert.ok(Number.isFinite(r.elapsedMs)&&r.elapsedMs>=0)
  assert.ok(typeof r.error==='string'&&r.error.trim())
}

test('Connections · only the built-in sample reaches the selected provider and no project state changes',async t=>{
  const {w,calls,events,root}=fixture(t)
  const s=w.p.settings
  w.setSettings({settings:{...s,sendData:true,sendImage:true,glossary:'PRIVATE_GLOSSARY',
    guides:{...s.guides,logic:'PRIVATE_GUIDE'},models:{...s.models,gpt:'gpt-PRIVATE_MODEL'}}})
  const state=filesIn(w.data),before=structuredClone(w.p)
  for(const [provider,model] of [['gpt','gpt-test'],['codex',''],['dsh','deepseek-flash'],
      ['lmstudio','qwen@q4'],['agy',''],['ollama','synthetic']]){
    const n=calls.length
    const result=await w.testConnection(request({provider,model,prompt:'PRIVATE_PROMPT',
      drafts:{'main.tex':'PRIVATE_DRAFT'},selection,reference:'PRIVATE_REF',image:'PRIVATE_IMAGE',pdfText:'PRIVATE_PDF'}))
    assert.equal(result.ok,true,JSON.stringify(result))
    assert.equal(result.model,model||'fixture-default')
    assert.ok(Number.isFinite(result.elapsedMs)&&result.elapsedMs>=0)
    assert.doesNotMatch(JSON.stringify(result),/PRIVATE_|样本包含|Provider-only/)
    assert.equal(calls.length,n+1)
    const {job,snapshot}=calls[n]
    assert.equal(job.provider,provider)
    assert.equal(job.type,'translation')
    assert.equal(job.targetLanguage,'zh')
    assert.equal(job.selection.text,sample)
    if(provider==='lmstudio')assert.equal(job.localPort,1235)
    assert.doesNotMatch(JSON.stringify({job,snapshot}),/PRIVATE_|This paragraph contains/)
  }
  assert.deepEqual(w.p,before)
  assert.deepEqual(filesIn(w.data),state)
  assert.equal(fs.readFileSync(path.join(root,'main.tex'),'utf8'),source)
  assert.equal(events.length,0)
  assert.equal(w.running(),0)
})

test('Connections · invalid ports, credentials and unsupported providers fail before dispatch',async t=>{
  const {w,calls}=fixture(t)
  const before=filesIn(w.data)
  for(const extra of [
    ...[0,1023,65536,1234.5,'1234/v1','127.0.0.1:1234'].map(localPort=>({localPort})),
    {provider:'unknown'},{provider:'__proto__'},{model:'line\nbreak'},
    {provider:'dsh',model:secret},{model:secret},{model:'https://example.invalid/model'}
  ]){
    const result=await w.testConnection(request(extra))
    failed(result)
    assert.ok(!JSON.stringify(result).includes(secret))
  }
  assert.equal(calls.length,0)
  assert.deepEqual(filesIn(w.data),before)
})

test('Connections · unavailable command-line clients never fall through to another provider',async t=>{
  const {w,calls}=fixture(t,reply,{agy:'mock-agy'})
  for(const provider of ['dsh','gpt','codex']){
    failed(await w.testConnection(request({provider,model:''})))
    assert.throws(()=>w.addJob({type:'proof',provider,dim:'logic'}))
  }
  assert.equal(calls.length,0)
  assert.deepEqual(w.p.jobs,[])
  const result=await w.testConnection(request())
  assert.equal(result.ok,true)
  assert.equal(calls.length,1)
  assert.equal(calls[0].job.provider,'lmstudio')
})

test('Connections · a transport response without a usable translation is not a successful test',async t=>{
  let response
  const {w}=fixture(t,()=>response)
  for(const translation of ['','   ',sample,'样本包含 65 个句子。']){
    response={translation,resolvedModel:'qwen@q4'}
    failed(await w.testConnection(request()))
  }
  assert.deepEqual(w.p.jobs,[])
})

test('Connections · unknown provider errors cannot disclose stderr, tokens or paths',async t=>{
  const {w}=fixture(t,()=>{throw Error('PRIVATE_ERROR_OUTPUT '+secret+' /PRIVATE_FOLDER/raw.txt')})
  const before=filesIn(w.data)
  for(const locale of ['zh','en']){
    const result=await w.testConnection(request({locale}))
    failed(result)
    assert.doesNotMatch(JSON.stringify(result),/PRIVATE_|raw\.txt|sk-xxx/)
  }
  assert.deepEqual(filesIn(w.data),before)
  assert.deepEqual(w.p.jobs,[])
})

test('Connections · cancelling a sample cannot cancel an existing review or add to its history',async t=>{
  const review=Promise.withResolvers(),probe=Promise.withResolvers()
  const {w,calls}=fixture(t,job=>job.type==='proof'?review.promise:probe.promise)
  const id=w.addJob({provider:'gpt',type:'proof',dim:'logic'})
  const input=request()
  const running=w.testConnection(input)
  await nextTurn()
  assert.equal(calls.length,2)
  w.cancelConnectionTest({requestId:input.requestId})
  probe.resolve(reply(calls[1].job))
  failed(await running)
  assert.equal(calls[0].signal.aborted,false)
  assert.equal(calls[1].signal.aborted,true)
  review.resolve({summary:'Synthetic review',items:[]})
  await settle(w)
  assert.deepEqual(w.p.jobs.map(job=>[job.id,job.status]),[[id,'done']])
})

for(const action of ['cancel','switch','close']){
  test('Connections · '+action+' aborts only the active test and discards its late answer',async t=>{
    const pending=Promise.withResolvers()
    let first=true
    const {w,calls,project}=fixture(t,job=>{
      if(first){first=false;return pending.promise}
      return reply(job)
    })
    const input=request()
    const running=w.testConnection(input)
    await nextTurn()
    assert.equal(calls.length,1)
    const {job,signal}=calls[0]
    assert.equal(signal.aborted,false)
    w.cancelConnectionTest({requestId:randomUUID()})
    assert.equal(signal.aborted,false)
    failed(await w.testConnection(request()))
    assert.equal(calls.length,1)
    assert.equal(w.running(),0)
    if(action==='switch')w.open(project('second'))
    else if(action==='close')w.close()
    else w.cancelConnectionTest({requestId:input.requestId})
    pending.resolve(reply(job))
    assert.equal(signal.aborted,true)
    failed(await running)
    assert.deepEqual(w.p.jobs,[])
    if(action!=='close'){
      const retry=await w.testConnection(request())
      assert.equal(retry.ok,true)
      assert.equal(calls.length,2)
    }
  })
}

test('Connections · opt-in defaults affect only unseen projects, never guides, unrelated model IDs or privacy choices',t=>{
  const {w,root,open,project,calls}=fixture(t)
  const earlier=project('existing')
  w.open(earlier)
  w.setSettings({settings:{...w.p.settings,provider:'ollama'}})
  const previous=structuredClone(w.p.settings)
  w.open(root)
  const s=structuredClone(w.p.settings)
  w.setSettings({settings:{...s,provider:'lmstudio',localPort:1235,saveModelDefault:true,
    models:{...s.models,lmstudio:'qwen@q4',codex:'PRIVATE_OTHER_MODEL'},sendData:true,sendImage:false,
    guides:{...s.guides,logic:'PRIVATE_GUIDE'},glossary:'PRIVATE_GLOSSARY',autoCompile:false}})
  assert.ok(!Object.hasOwn(w.p.settings,'saveModelDefault'))
  assert.doesNotMatch(fs.readFileSync(w.store,'utf8'),/saveModelDefault/)
  const saved=fs.readFileSync(w.connectionFile,'utf8')
  assert.deepEqual(JSON.parse(saved).models,{lmstudio:'qwen@q4'})
  assert.doesNotMatch(saved,/PRIVATE_|guides|glossary|sendData|sendImage|autoCompile|saveModelDefault/)
  const fresh=open(project('new'))
  const settings=fresh.p.settings
  assert.equal(settings.provider,'lmstudio')
  assert.equal(settings.localPort,1235)
  assert.equal(settings.models.lmstudio,'qwen@q4')
  assert.equal(settings.models.codex,s.models.codex)
  for(const key of ['sendData','sendImage','guides','glossary','autoCompile'])assert.deepEqual(settings[key],s[key],key)
  assert.doesNotMatch(JSON.stringify(settings),/PRIVATE_|saveModelDefault/)
  assert.deepEqual(fresh.open(earlier).settings,previous)
  fresh.setSettings({settings:{...previous,provider:'dsh',saveModelDefault:false}})
  assert.equal(fresh.open(project('another')).settings.provider,'lmstudio')
  assert.equal(fresh.open(earlier).settings.provider,'dsh')
  assert.equal(calls.length,0)
})

test('Connections · a blank model ID preserves the chosen client and its default across restarts',t=>{
  const {w,open,project,calls}=fixture(t)
  for(const [provider,model] of [['codex',''],['dsh','deepseek-flash']]){
    const s=w.p.settings
    w.setSettings({settings:{...s,provider,models:{...s.models,[provider]:''},saveModelDefault:true}})
    const {settings}=open(project(provider)).p
    assert.equal(settings.provider,provider)
    assert.equal(settings.models[provider],model)
  }
  assert.equal(calls.length,0)
})

test('Connections · unsafe connection defaults cannot be stored in either project or app settings',t=>{
  const {w}=fixture(t)
  const s=structuredClone(w.p.settings),before=filesIn(w.data)
  for(const extra of [{localPort:1023},{localPort:65536},{models:{...s.models,lmstudio:secret}},{provider:'dsh',models:{...s.models,dsh:secret}}]){
    assert.throws(()=>w.setSettings({settings:{...s,provider:'lmstudio',saveModelDefault:true,...extra}}))
    assert.deepEqual(w.p.settings,s)
    assert.deepEqual(filesIn(w.data),before)
  }
})

test('Connections · a blocked default write rolls back both the in-memory and saved project settings',t=>{
  const {w}=fixture(t)
  const settings=structuredClone(w.p.settings)
  fs.mkdirSync(w.connectionFile)
  const before=filesIn(w.data)
  assert.throws(()=>w.setSettings({settings:{...settings,provider:'dsh',saveModelDefault:true}}))
  assert.deepEqual(w.p.settings,settings)
  assert.deepEqual(filesIn(w.data),before)
})

test('Connections · revision, proof and translation preserve provider and model without a local API executable',async t=>{
  const {w,calls}=fixture(t,reply,{dsh:'mock-dsh'})
  for(const [provider,model] of [['dsh','deepseek-flash'],['lmstudio','qwen@q4']]){
    w.setSettings({settings:{...w.p.settings,provider,localPort:1235,models:{...w.p.settings.models,[provider]:model}}})
    for(const task of [{type:'revision',prompt:'Synthetic request'},{type:'proof',dim:'logic'},
        {type:'translation',selection,targetLanguage:'zh'}]){
      const id=w.addJob(task)
      await settle(w)
      const saved=w.p.jobs.find(j=>j.id===id)
      assert.equal(saved.status,'done')
      for(const j of [calls.at(-1).job,saved]){
        assert.equal(j.provider,provider)
        assert.equal(j.model,model)
        if(provider==='lmstudio')assert.equal(j.localPort,1235)
        if(j.type==='translation')assert.equal(j.quick,false)
      }
    }
  }
  assert.equal(calls.length,6)
})

test('Connections · text-only providers discard selection screenshots before dispatch and persistence',async t=>{
  const {w,calls}=fixture(t)
  for(const provider of ['lmstudio','dsh']){
    const input={type:'revision',provider,prompt:'Review the selected paragraph.',
      image:'PRIVATE_TOP_IMAGE',selection:{...selection,imageData:'PRIVATE_NESTED_IMAGE'}}
    const original=structuredClone(input)
    const id=w.addJob(input)
    await settle(w)
    assert.deepEqual(input,original)
    assert.equal(w.readImage(id),null)
    assert.doesNotMatch(JSON.stringify(calls.at(-1).job),/PRIVATE_(?:TOP|NESTED)_IMAGE/)
    assert.doesNotMatch(fs.readFileSync(w.store,'utf8'),/PRIVATE_(?:TOP|NESTED)_IMAGE/)
  }
})

test('Connections · changing the loopback port isolates translations even for identical model IDs',async t=>{
  const {w,calls}=fixture(t,job=>({...reply(job),translation:'这一段有 12 个单词。'}))
  const input={type:'translation',provider:'lmstudio',model:'qwen@q4',targetLanguage:'zh',selection,reuse:true}
  const use=localPort=>w.setSettings({settings:{...w.p.settings,localPort}})
  use(1235)
  const first=w.addJob(input)
  await settle(w)
  assert.deepEqual(w.translationLookup(input),{id:first})
  use(1236)
  assert.deepEqual(w.translationLookup(input),{})
  const second=w.addJob(input)
  assert.notEqual(second,first)
  await settle(w)
  assert.deepEqual(w.translationLookup(input),{id:second})
  const stale={...input,localPort:1235}
  assert.deepEqual(w.translationLookup(stale),{})
  assert.throws(()=>w.addJob(stale))
  use(1235)
  assert.equal(w.addJob(input),first)
  assert.deepEqual(calls.map(({job})=>job.localPort),[1235,1236])
})
