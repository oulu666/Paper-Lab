import {test} from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import childProcess from 'node:child_process'
import {EventEmitter} from 'node:events'
import {PassThrough} from 'node:stream'
import {randomUUID} from 'node:crypto'
import {syncBuiltinESMExports} from 'node:module'
import {loadModule} from './support.mjs'

const {harnessPatch,readHarness,harnessChat,harnessCommand}=await loadModule('desktop/deepseek.mjs')
const {defaultDSH,defaults}=await loadModule('core/guides.mjs')
const {modelRun}=await loadModule('desktop/providers.mjs')
const {testSample}=await loadModule('desktop/connections.mjs')
const {protectTex}=await loadModule('core/translationTex.mjs')
const native='tool-executor-native'
const base=[
  'timer','llm','deepseek-llm-api-extensions','session','agent','agent-default-model','authorization',
  'deepseek-account','credentials','session-projection','sandbox','sandbox-policy','approval','tools',
  'system-prompt','agent-loop','llm-deepseek-account','headless-startup','headless-runner'
]
const blocked=[
  'plugin-manager','agent-instructions','llm-deepseek','llm-pi-ai','llm-retry','subprocess','shell-env',
  'tool-bash','tool-pwsh','tool-fs','tool-fs-search','ptc-runtime','tool-executor-ptc','tool-registry-ptc',
  'tool-web','web','web-fetch-http','mcp-resources','skill','skill-filesystem','tool-skill','subagent',
  'tool-subagent','workflow-ptc','tool-workflow','session-persistence-jsonl','session-projection-cache',
  'session-query-sqlite','session-title-llm','session-telemetry-otel','session-log-deepseek','otel',
  'storage-json','new-unrecognized-plugin'
]
const dump=(ids=[...base,native,...blocked])=>ids.map(id=>
  "# Synthetic profile\r\n- id: "+id+"\r\n  name: '@deepseek-ai/dsh-"+id+"'\r\n"+
  (['authorization','deepseek-account','credentials'].includes(id)?'  disabled: true\r\n':'')
).join('')
const prompt='SELECTED_SENTINEL "42 observations" 📘\n%TEMP% & (quoted text) | x > y'
const answer=JSON.stringify({translation:'42 次观测 📘\n“合成示例”'})
const privateInfo='PRIVATE_DIAGNOSTIC sk-'+'x'.repeat(36)
const clean=error=>error instanceof Error&&!!error.message&&!/PRIVATE_|sk-xxx|SELECTED_SENTINEL|raw\.log/.test(error.message)
const session={type:'session',sessionId:'s1',cwd:'PRIVATE_DIRECTORY'}
const final={type:'final',sessionId:'s1',reason:{kind:'completed'},text:answer}
const line=x=>JSON.stringify(x)
const stream=(...events)=>events.map(line).join('\r\n')+'\r\n'
const result=(stdout=stream(session,final),code=0)=>({code,stdout,stderr:privateInfo})
const home=path.resolve('synthetic user','本地登录')
const fields=rows=>Object.fromEntries(rows.map(row=>[row.id,row]))

test('DeepSeek Harness · only the account route and a bare native registry survive the profile overlay',()=>{
  for(const registry of [native,'tool-registry-native']){
    const ids=[...base,registry,...blocked]
    const rows=harnessPatch(dump(ids),'',home,'zh')
    const patch=fields(rows)
    assert.deepEqual(rows.map(r=>r.id).sort(),ids.toSorted())
    for(const id of [...base,registry])assert.notEqual(patch[id].disabled,true,id)
    for(const id of blocked)assert.equal(patch[id].disabled,true,id)
    for(const id of ['credentials','authorization','deepseek-account',registry])assert.equal(patch[id].disabled,false,id)
    assert.equal(patch.credentials.config.dshHome,home)
    assert.equal(patch.credentials.config.watch,false)
    assert.equal(patch['agent-default-model'].config.provider,'deepseek-account')
    assert.equal(patch['agent-default-model'].config.model,defaultDSH)
    assert.equal(patch['sandbox-policy'].config.mode,'read-only')
    assert.equal(patch.approval.config.policy,'never')
    assert.equal(patch['system-prompt'].config.includeRuntimeContext,false)
    assert.equal(patch['system-prompt'].config.includeHarnessIdentity,false)
    assert.doesNotMatch(JSON.stringify(rows),/deepseek-official|SELECTED_SENTINEL|PRIVATE_/)
  }
})

test('DeepSeek Harness · an explicit model never selects an API-key route',()=>{
  const rows=harnessPatch(dump(),'deepseek-v4-pro',home,'en')
  const config=fields(rows)['agent-default-model'].config
  assert.equal(config.provider,'deepseek-account')
  assert.equal(config.model,'deepseek-v4-pro')
  assert.equal(fields(rows)['llm-deepseek'].disabled,true)
})

test('DeepSeek Harness · missing, duplicated or incomplete capabilities stop the request',()=>{
  const ids=[...base,native,...blocked]
  for(const bad of [
    '',privateInfo,dump([...ids,'credentials']),dump([...ids,'tool-bash']),
    dump(ids)+'- id: unrecognized_plugin\n',dump(ids)+'unexpected: metadata\n',
    ...['credentials','deepseek-account','authorization','agent-default-model','llm-deepseek-account',
      'headless-runner','system-prompt','sandbox-policy',native].map(id=>dump(ids.filter(x=>x!==id)))
  ])assert.throws(()=>harnessPatch(bad,defaultDSH,home,'en'),clean)
})

test('DeepSeek Harness · no task text or user path is interpolated into a shell command',()=>{
  const location=path.resolve('Synthetic & 启动器 %TEMP% !')
  for(const unsafe of ['','dsh.cmd',path.join(location,'invalid".cmd'),path.join(location,'dsh\nsecond.cmd')])
    assert.throws(()=>harnessCommand(unsafe,false),clean)
  for(const probe of [true,false]){
    const args=probe?['headless','--dump-default-config']:
      ['headless','--patch','paperlab.patch.yml','--approval-policy','never','--json','-']
    const executable=path.join(location,'dsh.exe')
    const direct=harnessCommand(executable,probe)
    assert.equal(direct.file,executable)
    assert.deepEqual(direct.args,args)
    assert.equal(direct.batch,false)
    if(process.platform!=='win32')continue
    const script=path.join(location,'dsh.cmd')
    const plan=harnessCommand(script,probe)
    assert.equal(plan.batch,true)
    assert.equal(path.basename(plan.file).toLowerCase(),'cmd.exe')
    assert.equal(plan.env.PAPERLAB_DSH_LAUNCHER,script)
    assert.deepEqual(plan.args,['/d','/q','/v:off','/s','/c','""%PAPERLAB_DSH_LAUNCHER%" '+args.join(' ')+'"'])
    assert.ok(!plan.args.join(' ').includes(location))
  }
})

test('DeepSeek Harness · only the terminal text of a completed matching session is returned',()=>{
  const rows=[session,{type:'status',phase:'turn_start',turn:1},
    {type:'thinking',text:privateInfo},{type:'text',text:'PRIVATE_INTERMEDIATE'},
    {type:'status',phase:'turn_end',turn:1,reason:{kind:'completed'}},final]
  assert.equal(readHarness(result(stream(...rows)),'zh'),answer)
  assert.equal(readHarness(result(rows.map(line).join('\n')),'en'),answer)
})

test('DeepSeek Harness · partial replies, unknown events and inconsistent session IDs never count as answers',()=>{
  for(const events of [
    [],[session],[final],[session,session,final],[session,final,final],
    [session,{...final,sessionId:'other'}],[{...session,sessionId:''},{...final,sessionId:''}],
    [session,{...final,text:'  '}],[session,{...final,text:42}],
    [session,{...final,reason:{kind:'cancelled'}}],[session,{...final,reason:null}],
    [session,null,final],[session,{},final],
    [session,{type:'future-event',payload:privateInfo},final],
    [session,{type:'status',sessionId:'wrong',phase:'turn_start'},final],
    [session,{type:'status',phase:'turn_end',reason:{kind:'error',error:{message:privateInfo}}},final],
    [session,{type:'text',sessionId:'wrong',text:'PRIVATE_TEXT'},final],
    [session,{type:'error',message:privateInfo},final],
    [session,final,{type:'text',text:'PRIVATE_TRAILING'}]
  ])assert.throws(()=>readHarness(result(stream(...events)),'en'),clean)
  for(const stdout of [stream(session,final).slice(0,-4),stream(session)+'invalid\n'+stream(final),stream(session,final)+'{"type":'])
    assert.throws(()=>readHarness(result(stdout),'zh'),clean)
  for(const code of [1,2,null])assert.throws(()=>readHarness(result(stream(session,final),code),'zh'),clean)
})

test('DeepSeek Harness · tools are rejected even when a plausible final answer follows',()=>{
  for(const type of ['tool_call','tool_result','tool-call','tool-result','approval_request']){
    const event={type,name:'test-tool',text:privateInfo}
    assert.throws(()=>readHarness(result(stream(session,event,final)),'en'),clean)
  }
})

test('DeepSeek Harness · account errors remain actionable without disclosing stderr or provider diagnostics',()=>{
  for(const code of ['ACCOUNT_SIGN_IN_REQUIRED','ACCOUNT_TOKEN_INVALID','ACCOUNT_QUOTA_EXCEEDED']){
    const failed={...final,reason:{kind:'error',error:{code,message:privateInfo}},text:'PRIVATE_REPLY'}
    for(const locale of ['en','zh']){
      const expected=code.includes('QUOTA')?/quota|limit|余额|额度|用量|配额/i:/sign[ -]?in|log[ -]?in|授权|登录/i
      const verify=error=>clean(error)&&expected.test(error.message)
      assert.throws(()=>readHarness(result(stream(session,failed),1),locale),verify)
      assert.throws(()=>readHarness({code:1,stdout:'',stderr:code+': '+privateInfo},locale),verify)
    }
  }
})

// 仅模拟命令行 不启动客户端或读取真实账号
function fixture(t){
  const base=fs.realpathSync(os.tmpdir())
  const dir=fs.mkdtempSync(path.join(base,'paperlab-dsh-'))
  const data=path.join(dir,'全新项目')
  fs.mkdirSync(data)
  const controller=new AbortController()
  const calls=[],stages=[]
  const exe=path.join(dir,'Mock Harness','dsh.cmd')
  const request=(overrides={})=>harnessChat({exe,data,model:defaultDSH,prompt,signal:controller.signal,
    timeout:60000,locale:'en',translation:true,stage:s=>stages.push(s),
    run:async args=>{calls.push(args);return args.dump?result(dump()):result()},...overrides})
  t.after(()=>{
    controller.abort()
    assert.equal(fs.realpathSync(dir),dir)
    assert.equal(path.dirname(dir),base)
    assert.ok(path.basename(dir).startsWith('paperlab-dsh-'))
    fs.rmSync(dir,{recursive:true,force:true,maxRetries:3})
  })
  return {request,controller,calls,stages,data,exe}
}
const within=(parent,child)=>{
  const relative=path.relative(parent,child)
  return !!relative&&relative!=='..'&&!relative.startsWith('..'+path.sep)&&!path.isAbsolute(relative)
}

test('DeepSeek Harness · profile discovery receives no text, the selected passage reaches only the second stdin',async t=>{
  const s=fixture(t)
  let rows
  const actual=await s.request({model:'deepseek-v4-pro',run:async args=>{
    s.calls.push(args)
    if(args.dump)return result(dump())
    if(within(s.data,args.cwd))rows=JSON.parse(fs.readFileSync(path.join(args.cwd,'paperlab.patch.yml'),'utf8'))
    return result()
  }})
  assert.deepEqual(actual,{answer,resolvedModel:'deepseek-v4-pro'})
  assert.equal(s.calls.length,2)
  const [probe,task]=s.calls
  assert.equal(probe.dump,true)
  assert.ok(!probe.input)
  assert.equal(task.dump,false)
  assert.equal(task.input,prompt)
  assert.equal(probe.cwd,task.cwd)
  assert.ok(within(s.data,task.cwd))
  for(const call of s.calls){
    assert.equal(call.exe,s.exe)
    assert.ok(call.timeout>0&&call.timeout<=60000)
    assert.equal(call.signal.aborted,false)
    assert.ok(within(call.cwd,call.env.DSH_HOME))
    assert.equal(call.env.DSH_PERMISSION_MODE,'read-only')
    assert.ok(!Object.hasOwn(call,'prompt'))
  }
  assert.equal(probe.env.DSH_HOME,task.env.DSH_HOME)
  const patch=fields(rows)
  assert.notEqual(patch.credentials.config.dshHome,task.env.DSH_HOME)
  assert.equal(patch['agent-default-model'].config.model,'deepseek-v4-pro')
  assert.equal(patch['tool-bash'].disabled,true)
  assert.doesNotMatch(JSON.stringify([rows,s.stages]),/SELECTED_SENTINEL|PRIVATE_|sk-xxx/)
  assert.equal(fs.existsSync(task.cwd),false)
})

test('DeepSeek Harness · separate requests cannot inherit each other’s working directories or profiles',async t=>{
  const s=fixture(t)
  const outputs=await Promise.all([s.request({model:''}),s.request({model:'deepseek-v4-pro',translation:false})])
  assert.deepEqual(outputs.map(x=>x.resolvedModel),[defaultDSH,'deepseek-v4-pro'])
  const tasks=s.calls.filter(call=>!call.dump)
  assert.equal(tasks.length,2)
  assert.notEqual(tasks[0].cwd,tasks[1].cwd)
  assert.notEqual(tasks[0].env.DSH_HOME,tasks[1].env.DSH_HOME)
  for(const task of tasks)assert.equal(fs.existsSync(task.cwd),false)
})

test('DeepSeek Harness · unsupported profiles and discovery errors fail before disclosure',async t=>{
  for(const lookup of [result(''),result(dump(),1),result(dump(base)),result(privateInfo)]){
    const s=fixture(t)
    await assert.rejects(s.request({run:async args=>{s.calls.push(args);return lookup}}),clean)
    assert.equal(s.calls.length,1)
    assert.ok(!s.calls[0].input)
    assert.equal(fs.existsSync(s.calls[0].cwd),false)
  }
})

test('DeepSeek Harness · unsafe model IDs do not reach the model process',async t=>{
  for(const model of ['https://example.invalid','model\ninjected','sk-'+'z'.repeat(36)]){
    const s=fixture(t)
    await assert.rejects(s.request({model}),error=>clean(error)&&!error.message.includes(model))
    assert.ok(s.calls.every(call=>call.dump&&!call.input))
  }
})

test('DeepSeek Harness · failures after submission stop without retry and leave no private working directory',async t=>{
  for(const response of [result(stream(session),1),result(stream(session,{type:'tool_call'},final)),null]){
    const s=fixture(t)
    await assert.rejects(s.request({run:async args=>{
      s.calls.push(args)
      if(args.dump)return result(dump())
      if(!response)throw Error(privateInfo+' raw.log')
      return response
    }}),clean)
    assert.equal(s.calls.length,2)
    assert.equal(s.calls.filter(call=>call.input===prompt).length,1)
    assert.equal(fs.existsSync(s.calls[1].cwd),false)
  }
})

test('DeepSeek Harness · cancellation before discovery, at handoff and before a late final frame is terminal',async t=>{
  for(const phase of ['before','discovery','response']){
    const s=fixture(t)
    if(phase==='before')s.controller.abort()
    await assert.rejects(s.request({run:async args=>{
      s.calls.push(args)
      if(args.dump===(phase==='discovery'))s.controller.abort()
      return args.dump?result(dump()):result()
    }}),clean)
    assert.equal(s.calls.length,phase==='before'?0:phase==='discovery'?1:2)
    for(const call of s.calls){
      assert.equal(call.signal.aborted,true)
      assert.equal(fs.existsSync(call.cwd),false)
    }
  }
})

test('DeepSeek Harness · cancellation from a progress callback prevents the next launch',async t=>{
  for(const stopAt of [1,2]){
    const s=fixture(t)
    let step=0
    await assert.rejects(s.request({stage:()=>{if(++step===stopAt)s.controller.abort()}}),clean)
    assert.equal(s.calls.length,stopAt-1)
    for(const call of s.calls)assert.equal(fs.existsSync(call.cwd),false)
  }
})

// 替换进程边界 实际运行提示构造和响应校验
async function withProvider(t,check){
  const {data,exe,controller}=fixture(t)
  const calls=[]
  let reply
  const fake=t.mock.method(childProcess,'spawn',(file,args,options)=>{
    const child=new EventEmitter()
    const command=args.join(' ')
    const probe=command.includes('--dump-default-config')
    const call={command,file,cwd:options.cwd,probe,input:'',shell:options.shell,hidden:options.windowsHide}
    calls.push(call)
    child.stdin=new PassThrough()
    child.stderr=new PassThrough()
    child.stdout=new PassThrough()
    child.stdin.setEncoding('utf8')
    child.stdin.on('data',text=>{call.input+=text})
    child.stdin.on('finish',()=>{
      const payload=probe?dump():stream(session,{type:'thinking',text:privateInfo},{...final,text:JSON.stringify(reply)})
      const bytes=Buffer.from(payload)
      child.stdout.write(bytes.subarray(0,17))
      child.stdout.end(bytes.subarray(17))
      child.stderr.end(privateInfo)
      child.exitCode=0
      child.emit('close',0)
    })
    return child
  })
  syncBuiltinESMExports()
  try{
    const text='We examined 42 samples with $x^2$.'
    const before='PRIVATE_BEFORE\n'
    const source=before+text+'\nPRIVATE_AFTER'
    const snapshot={entry:'main.tex',files:{'main.tex':source,'counts.csv':'PRIVATE_DATA'},
      settings:{...defaults(),provider:'dsh',sendImage:true,sendData:true,glossary:'PRIVATE_TERMS'}}
    const original=structuredClone(snapshot)
    const selection={kind:'source',file:snapshot.entry,from:before.length,line:2,text}
    const job={provider:'dsh',model:defaultDSH,locale:'en',selection,dim:'terms',targetLanguage:'zh',prompt:'Review wording.',
      image:'data:image/png;base64,UFJJVkFURQ==',previous:'PRIVATE_HISTORY',reference:'PRIVATE_REF',pdfText:'PRIVATE_PDF'}
    const context={tools:{dsh:exe},data,signal:controller.signal,stage:()=>{}}
    const run=(type,output)=>{
      reply=output
      return modelRun(snapshot,{...job,type},context)
    }
    const sample=translation=>{
      reply={translation}
      return testSample({p:snapshot,data,tools:context.tools,launcher:modelRun},{...job,requestId:randomUUID()})
    }
    await check({calls,run,sample,text,selection})
    for(const call of calls){
      assert.equal(call.shell,false)
      assert.equal(call.hidden,true)
      assert.equal(fs.existsSync(call.cwd),false)
      assert.doesNotMatch(call.command,/PRIVATE_|examined|main\.tex|contains 12/)
      if(call.probe)assert.equal(call.input,'')
      assert.doesNotMatch(call.input,/PRIVATE_|data:image|UFJJVkFURQ==|selection\.png/)
    }
    assert.deepEqual(snapshot,original)
  }finally{
    fake.mock.restore()
    syncBuiltinESMExports()
  }
}

test('DeepSeek Harness · the connection test sends only the built-in sentence and validates its numbers',async t=>{
  await withProvider(t,async({calls,sample})=>{
    const response=await sample('样本包含 12 个句子。')
    assert.equal(response.ok,true)
    assert.equal(response.model,defaultDSH)
    assert.equal((await sample('样本包含 13 个句子。')).ok,false)
    assert.equal(calls.length,4)
    for(const call of calls.filter(x=>!x.probe)){
      assert.match(call.input,/The sample contains 12 sentences\./)
      assert.doesNotMatch(call.input,/examined|main\.tex|Review wording/)
    }
  })
})

test('DeepSeek Harness · translation restores protected numbers and math, and rejects modified placeholders',async t=>{
  await withProvider(t,async({calls,run,text})=>{
    const translation=protectTex(text).masked.replace('We examined','检查了').replace('samples with','个样本，使用')
    const output=await run('translation',{translation})
    assert.equal(output.translation,'检查了 42 个样本，使用 $x^2$.')
    assert.deepEqual(output.items,[])
    assert.equal(output.resolvedModel,defaultDSH)
    await assert.rejects(run('translation',{translation:'检查了 41 个样本。'}),/protected/)
    assert.equal(calls.length,4)
    for(const call of calls.filter(x=>!x.probe)){
      assert.match(call.input,/We examined \[\[PL\d+\]\] samples/)
      assert.doesNotMatch(call.input,/42 samples|x\^2|main\.tex|Review wording/)
    }
  })
})

test('DeepSeek Harness · proofreading and revision accept only safe edits inside the submitted passage',async t=>{
  await withProvider(t,async({calls,run,selection})=>{
    const edit={file:'main.tex',line:2,tier:3,title:'Wording',why:'Clarity',oldText:'We examined',newText:'We analyzed'}
    const items=[edit,{...edit,oldText:'PRIVATE_BEFORE'},{...edit,newText:'\\input{bad}'}]
    for(const type of ['proof','revision']){
      const output=await run(type,{summary:'Review',items})
      assert.equal(output.items.length,1)
      assert.equal(output.items[0].start,selection.from)
      assert.equal(output.items[0].newText,edit.newText)
      assert.equal(output.resolvedModel,defaultDSH)
      assert.match(calls.at(-1).input,/2\|We examined 42 samples/)
    }
    assert.equal(calls.length,4)
  })
})
