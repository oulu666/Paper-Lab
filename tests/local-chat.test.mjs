import {test} from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import {randomUUID} from 'node:crypto'
import {once} from 'node:events'
import path from 'node:path'
import {pathToFileURL} from 'node:url'

const app=path.resolve(process.env.PAPERLAB_TEST_APP||'.')
const load=file=>import(pathToFileURL(path.join(app,file)))
const {localPort,localModels,localChat,isLocalModelId}=await load('desktop/localChat.mjs')
const {modelRun,translationSchema,responseSchema}=await load('desktop/providers.mjs')
const {testSample}=await load('desktop/connections.mjs')
const {defaults}=await load('core/guides.mjs')
const {protectTex}=await load('core/translationTex.mjs')
const schema={type:'object',additionalProperties:false,properties:{translation:{type:'string'}},required:['translation']}
const prompt='Translate only: “A sample.”'
const base={prompt,schema,model:'lab/sample@q4_k_m',translation:true,locale:'en',timeout:2500}
const answer=JSON.stringify({translation:'一个样本。'})
const response=(content=answer,model='lab/actual')=>({model,choices:[{message:{role:'assistant',content},finish_reason:'stop'}]})
const json=(res,data)=>{res.setHeader('Content-Type','application/json');res.end(JSON.stringify(data))}

// Ephemeral loopback ports only, with no installed model or user profile access.
async function fixture(t,handle){
  const calls=[],errors=[]
  const server=http.createServer(async(req,res)=>{
    res.on('error',()=>{})
    try{
      const chunks=[]
      for await(const chunk of req)chunks.push(chunk)
      const call={method:req.method,url:req.url,headers:req.headers,body:Buffer.concat(chunks).toString('utf8')}
      calls.push(call)
      await handle(call,res)
    }catch(error){errors.push(error);res.destroy()}
  })
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  const {port}=server.address()
  t.after(async()=>{
    const closed=once(server,'close')
    server.close()
    server.closeAllConnections()
    await closed
    assert.deepEqual(errors,[])
  })
  const chat=options=>localChat({...base,port,...options})
  return {port,calls,chat}
}

test('Local API · only decimal TCP ports in range, no URLs or implicit type conversions',()=>{
  assert.equal(localPort(),1234)
  for(const port of [1024,1234,65535]){
    assert.equal(localPort(port),port)
    assert.equal(localPort(String(port)),port)
  }
  for(const value of [null,true,false,{},[1234],0,80,1023,65536,NaN,Infinity,1234.1,'',' 1234','01234','1e4','1234.0','1234\n','1234@host','1234/path','https://example.invalid']){
    assert.throws(()=>localPort(value),/端口/)
    assert.throws(()=>localPort(value,'en'),/port/)
  }
})

test('Local API · discovery lists plausible chat IDs once, excluding invalid names, vector models and keys',async t=>{
  const {port,calls}=await fixture(t,(_call,res)=>json(res,{data:[
    null,{id:1},{id:'visible',type:'embedding'},{id:'bge',model_type:'reranker'},
    {id:'nomic-embed-text'},{id:'Qwen3-Embedding-4B'},{id:'qwen3-reranker-8b'},
    {id:'speech',task:'text-to-speech'},{id:'a'.repeat(129)},{id:'bad\nid'},
    {id:'https://example.invalid'},{id:'sk-PRIVATE'},{id:'../a'},{id:base.model},
    {id:'alpha:latest'},{id:base.model},{id:'local-v1.2_3+test'}
  ]}))
  assert.deepEqual(await localModels(port),[base.model,'alpha:latest','local-v1.2_3+test'])
  assert.equal(calls.length,1)
  assert.equal(calls[0].method,'GET')
  assert.equal(calls[0].url,'/v1/models')
  assert.equal(calls[0].body,'')
  assert.equal(calls[0].headers.host,'127.0.0.1:'+port)
  assert.equal(calls[0].headers.authorization,undefined)
  assert.equal(calls[0].headers.cookie,undefined)
})

test('Local API · selected model sends one text-only structured request to the specified loopback port',async t=>{
  const {port,calls,chat}=await fixture(t,(_call,res)=>json(res,response()))
  const stages=[]
  assert.deepEqual(await chat({
    stage:s=>stages.push(s),image:'data:image/png;base64,PRIVATE',apiKey:'sk-PRIVATE',
    headers:{authorization:'Bearer PRIVATE'},history:'PRIVATE',file:'PRIVATE.tex',tools:['PRIVATE']
  }),{answer,resolvedModel:'lab/actual'})
  assert.equal(calls.length,1)
  const {method,url,body,headers}=calls[0]
  assert.equal(method,'POST')
  assert.equal(url,'/v1/chat/completions')
  assert.equal(headers.host,'127.0.0.1:'+port)
  assert.equal(headers['content-type'],'application/json')
  assert.equal(Number(headers['content-length']),Buffer.byteLength(body))
  for(const key of ['authorization','proxy-authorization','cookie','x-api-key'])assert.equal(headers[key],undefined)
  assert.doesNotMatch(JSON.stringify(calls),/PRIVATE/)
  assert.deepEqual(JSON.parse(body),{
    model:base.model,stream:false,messages:[{role:'user',content:prompt}],
    response_format:{type:'json_schema',json_schema:{name:'paper_lab_translation',strict:true,schema}}
  })
  assert.equal(stages.length,1)
  assert.match(stages[0],/translating/)
})

test('Local API · both discovery and model calls bypass a configured global HTTP agent',async t=>{
  const {port,calls,chat}=await fixture(t,(call,res)=>json(res,call.method==='GET'?{data:[{id:base.model}]}:response()))
  const prior=http.globalAgent
  const guard=new http.Agent()
  let intercepted=0
  guard.addRequest=()=>{intercepted++;throw Error('Unexpected proxy use')}
  http.globalAgent=guard
  try{
    assert.deepEqual(await localModels(port),[base.model])
    assert.equal((await chat()).answer,answer)
    assert.deepEqual(calls.map(c=>c.method),['GET','POST'])
    assert.equal(intercepted,0)
  }finally{
    http.globalAgent=prior
    guard.destroy()
  }
})

test('Local API · blank ID discovers one model before review and assembles only text parts',async t=>{
  const review=JSON.stringify({summary:'Test',items:[]})
  const {calls,chat}=await fixture(t,(call,res)=>{
    if(call.method==='GET')return json(res,{data:[{id:'bge-reranker'},{id:'first'},{id:'second'}]})
    json(res,response([{type:'text',text:review.slice(0,6)},{type:'text',text:review.slice(6)}],'sk-PRIVATE'))
  })
  const stages=[]
  const result=await chat({translation:false,model:'',locale:'zh',stage:s=>stages.push(s)})
  assert.deepEqual(result,{answer:review,resolvedModel:'first'})
  assert.deepEqual(calls.map(c=>c.method),['GET','POST'])
  assert.equal(JSON.parse(calls[1].body).model,'first')
  assert.equal(JSON.parse(calls[1].body).response_format.json_schema.name,'paper_lab_review')
  assert.match(stages.join(' '),/检查.*审阅/)
})

test('Local API · empty inventory never causes a manuscript to be posted',async t=>{
  const {calls,chat}=await fixture(t,(_call,res)=>json(res,{data:[{id:'embed-only'}]}))
  await assert.rejects(chat({model:''}),/No chat model/)
  assert.deepEqual(calls.map(c=>c.method),['GET'])
})

test('Local API · invalid model, timeout, port, input or cancellation fails before a request',async t=>{
  const {port,calls,chat}=await fixture(t,(_call,res)=>json(res,response()))
  assert.equal(isLocalModelId(base.model),true)
  assert.equal(isLocalModelId(''),false)
  for(const model of [null,{},[],false,'x\ny','sk-PRIVATE','lab/sk-PRIVATE','Bearer PRIVATE','a/../b','https://example.invalid','a'.repeat(129)]){
    assert.equal(isLocalModelId(model),false)
    await assert.rejects(chat({model}),/model ID/)
  }
  for(const invalid of [{port:'1234/path'},{timeout:0},{timeout:-1},{prompt:''},{prompt:{}},{schema:null}]){
    await assert.rejects(chat(invalid))
  }
  const signal=AbortSignal.abort(Error('PRIVATE'))
  await assert.rejects(chat({signal}),/^Error: Cancelled$/)
  assert.deepEqual(await localModels(port,{signal}),[])
  assert.equal(calls.length,0)
})

test('Local API · redirects cannot forward discovery or manuscript text to another listener',async t=>{
  const other=await fixture(t,(_call,res)=>json(res,response()))
  const {port,calls,chat}=await fixture(t,(_call,res)=>{
    res.writeHead(307,{Location:'http://127.0.0.1:'+other.port+'/private'})
    res.end('PRIVATE')
  })
  assert.deepEqual(await localModels(port),[])
  await assert.rejects(chat(),/redirect.*307/)
  assert.deepEqual(calls.map(c=>c.method),['GET','POST'])
  assert.equal(other.calls.length,0)
})

test('Local API · report status codes without response content and never auto-resubmit',async t=>{
  let status
  const {chat,calls}=await fixture(t,(_call,res)=>{
    res.statusCode=status
    json(res,{error:{message:'PRIVATE '+prompt}})
  })
  const statuses=[400,401,403,404,422,429,500]
  for(status of statuses){
    await assert.rejects(chat(),error=>{
      assert.match(error.message,new RegExp('HTTP '+status))
      assert.doesNotMatch(error.message,/PRIVATE|sample/)
      return true
    })
  }
  assert.equal(calls.length,statuses.length)
})

test('Local API · reject malformed, truncated, non-text or tool responses without leaking payloads',async t=>{
  let reply
  const {chat}=await fixture(t,(_call,res)=>res.end(reply))
  for(const bad of [
    null,{},response(''),response('  '),response({translation:'PRIVATE'}),
    {...response(),error:{message:'PRIVATE'}},{choices:{0:response().choices[0]}},
    {choices:[...response().choices,...response('PRIVATE').choices]},
    response([{type:'image_url',url:'PRIVATE'}]),
    {choices:[{message:{content:answer,tool_calls:[{}]}}]},
    {choices:[{message:{content:answer,refusal:'PRIVATE'}}]},
    {choices:[{message:{content:answer,role:'user'}}]},
    {choices:[{finish_reason:'length',message:{content:'PRIVATE'}}]},
    {choices:[{finish_reason:'tool_calls',message:{content:answer}}]}
  ]){
    reply=JSON.stringify(bad)
    await assert.rejects(chat(),/unreadable|truncated/)
  }
  for(reply of ['<html>PRIVATE</html>',Buffer.from([0xff,0xfe]),'{"PRIVATE":']){
    await assert.rejects(chat({locale:'zh'}),/无法识别/)
  }
})

test('Local API · cap inventory, declared and chunked response sizes',async t=>{
  let mode='inventory'
  const {port,chat}=await fixture(t,(_call,res)=>{
    if(mode==='inventory')return json(res,{data:Array.from({length:500},(_,i)=>({id:'sample-'+i}))})
    if(mode==='declared'){
      res.setHeader('content-length',3000000)
      res.flushHeaders()
      return
    }
    if(mode==='oversized-models')return json(res,{data:[{id:'first'}],padding:'x'.repeat(270000)})
    res.write('{"choices":')
    res.end('x'.repeat(2*1024*1024))
  })
  assert.equal((await localModels(port)).length,256)
  mode='oversized-models'
  assert.deepEqual(await localModels(port),[])
  for(mode of ['declared','chunked'])await assert.rejects(chat(),/size limit/)
})

test('Local API · cancellation interrupts discovery and active output, no hidden retry',async t=>{
  let controller
  const {chat,calls}=await fixture(t,(_call,res)=>{
    res.write('{"data":')
    setImmediate(()=>controller.abort(Error('PRIVATE')))
  })
  for(const model of ['',base.model]){
    controller=new AbortController()
    await assert.rejects(chat({model,signal:controller.signal}),/^Error: Cancelled$/)
  }
  assert.deepEqual(calls.map(c=>c.method),['GET','POST'])
})

test('Local API · cancellation after discovery suppresses the pending POST',async t=>{
  const {chat,calls}=await fixture(t,(_call,res)=>json(res,{data:[{id:'first'}]}))
  const controller=new AbortController()
  await assert.rejects(chat({model:'',signal:controller.signal,stage:s=>{
    if(s.includes('translating'))controller.abort()
  }}),/Cancelled/)
  assert.deepEqual(calls.map(c=>c.method),['GET'])
})

test('Local API · abrupt server disconnects do not silently repeat the request',async t=>{
  const {chat,calls}=await fixture(t,(_call,res)=>res.destroy())
  await assert.rejects(chat(),/Could not reach/)
  assert.equal(calls.length,1)
})

test('Local API · hard deadlines cover stalled responses and limit discovery to 1.5 seconds',{timeout:7000},async t=>{
  const {port,chat,calls}=await fixture(t,(_call,res)=>{res.write('{"data":')})
  await assert.rejects(chat({timeout:200}),/timed out/)
  const start=performance.now()
  assert.deepEqual(await localModels(port),[])
  const elapsed=performance.now()-start
  assert.ok(elapsed>=1300&&elapsed<4200,'Discovery deadline was not applied')
  assert.deepEqual(calls.map(c=>c.method),['POST','GET'])
})

const excerpt='This paper uses 12 samples.'
async function integration(t){
  let result
  const {port,calls}=await fixture(t,(_call,res)=>json(res,response(JSON.stringify(result))))
  const direct=http.request
  t.mock.method(http,'request',(options,callback)=>{
    assert.equal(options.hostname,'127.0.0.1')
    assert.equal(options.port,port)
    return direct(options,callback)
  })
  t.mock.method(globalThis,'fetch',()=>{throw Error('Unexpected transport')})
  const prefix='PRIVATE_BEFORE\n',source=prefix+excerpt+'\nPRIVATE_AFTER\n\\input{extra}'
  const snapshot={files:{'main.tex':source,'extra.tex':'PRIVATE_EXTRA','data.csv':'PRIVATE_DATA'},
    entry:'main.tex',settings:{...defaults(),provider:'lmstudio',localPort:port,sendImage:true,sendData:true}}
  const selection={kind:'source',file:'main.tex',from:prefix.length,line:2,text:excerpt}
  const job={provider:'lmstudio',model:base.model,localPort:port,locale:'en',effort:'medium',selection,
    image:'data:image/png;base64,UFJJVkFURQ==',reference:'PRIVATE_REFERENCE',previous:'PRIVATE_HISTORY',pdfText:'PRIVATE_PDF'}
  const run=(type,reply,extra={})=>{
    result=reply
    return modelRun(snapshot,{...job,type,prompt:'Edit the wording.',dim:'terms',targetLanguage:'zh',...extra},
      {tools:{},stage:()=>{},signal:new AbortController().signal})
  }
  const probe=translation=>{
    result={translation}
    return testSample({p:snapshot,tools:{},launcher:modelRun},{...job,requestId:randomUUID()})
  }
  function requestAt(i,expectedSchema){
    const call=calls[i]
    assert.equal(call.method,'POST')
    assert.equal(call.headers.host,'127.0.0.1:'+port)
    assert.doesNotMatch(call.body,/PRIVATE|UFJJVkFURQ==|data:image|selection\.png/)
    const sent=JSON.parse(call.body)
    assert.deepEqual(sent.response_format.json_schema.schema,expectedSchema)
    assert.equal(sent.model,base.model)
    assert.equal(sent.messages.length,1)
    assert.equal(typeof sent.messages[0].content,'string')
    return sent.messages[0].content
  }
  return {calls,run,probe,requestAt,snapshot,selection}
}

test('Local API · the connection button round trip only sends the built-in sample and checks its answer',async t=>{
  const {calls,probe,requestAt,snapshot}=await integration(t)
  const original=structuredClone(snapshot)
  const result=await probe('样文包含 12 个句子。')
  assert.equal(result.ok,true)
  assert.equal(result.model,'lab/actual')
  assert.ok(result.elapsedMs>=0)
  const sent=requestAt(0,translationSchema)
  assert.match(sent,/The sample contains 12 sentences\./)
  assert.doesNotMatch(sent,/This paper uses|main\.tex/)
  assert.equal((await probe('样文包含 13 个句子。')).ok,false)
  assert.equal((await probe('The sample contains 12 sentences.')).ok,false)
  assert.equal(calls.length,3)
  assert.deepEqual(snapshot,original)
})

test('Local API · provider translation restores protected source and refuses changed data or attached edits',async t=>{
  const {calls,run,requestAt}=await integration(t)
  const translation=protectTex(excerpt).masked.replace('This paper uses','本文使用').replace('samples.','个样本。')
  const result=await run('translation',{translation})
  assert.equal(result.translation,'本文使用 12 个样本。')
  assert.equal(result.resolvedModel,'lab/actual')
  assert.deepEqual(result.items,[])
  const sent=requestAt(0,translationSchema)
  assert.match(sent,/This paper uses \[\[PL\d+\]\] samples\./)
  assert.doesNotMatch(sent,/12 samples|Edit the wording|main\.tex/)
  await assert.rejects(run('translation',{translation:'本文使用 13 个样本。'}),/protected/)
  await assert.rejects(run('translation',{translation,items:[]}),/usable translation/)
  assert.equal(calls.length,3)
})

test('Local API · provider revision and proofing apply source scope and TeX checks without transmitting screenshots',async t=>{
  const {calls,run,requestAt,snapshot,selection}=await integration(t)
  const original=structuredClone(snapshot)
  const edit={file:'main.tex',line:2,tier:3,title:'Wording',why:'Shorter',oldText:'This paper uses',newText:'We use'}
  const suggestions={summary:'Review',items:[edit,{...edit,oldText:'PRIVATE_BEFORE'},{...edit,newText:'\\input{bad}'}]}
  for(const type of ['revision','proof']){
    const result=await run(type,suggestions)
    assert.equal(result.items.length,1)
    assert.equal(result.items[0].start,selection.from)
    assert.equal(result.items[0].newText,'We use')
    assert.equal(result.resolvedModel,'lab/actual')
    assert.match(requestAt(calls.length-1,responseSchema),/2\|This paper uses 12 samples\./)
  }
  await assert.rejects(run('revision',{translation:'Invalid shape'}),/invalid response/)
  await assert.rejects(run('proof',suggestions,{selection:{...selection,text:'Stale'}}),/selection/)
  assert.equal(calls.length,3)
  assert.deepEqual(snapshot,original)
})
