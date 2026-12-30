import http from 'node:http'

const say=(locale,zh,en)=>locale==='en'?en:zh
const probeMs=1500
const maxModels=256
const modelId=/^[a-zA-Z0-9][a-zA-Z0-9./:_+@-]{0,127}$/
const secret=/(?:^|[/:])(?:sk[-_]|gh[pousr]_|github_pat_|hf_|bearer[-_]|api[-_]?key[-_]|(?:xai-|AIza)[a-z0-9_-]{20,})/i
const nonChat=/(?:^|[^a-z0-9])(?:embeds?|embeddings?|rerank(?:er|ing)?s?|whisper|tts|transcription|text-to-speech|image-generation)(?:$|[^a-z0-9])/i
export const isLocalModelId=id=>typeof id==='string'&&modelId.test(id)&&!secret.test(id)&&!id.includes('//')&&!id.includes('..')

export function localPort(value=1234,locale){
  const port=typeof value==='string'&&/^[1-9]\d{3,4}$/.test(value)?Number(value):value
  if(!Number.isInteger(port)||port<1024||port>65535)
    throw Error(say(locale,'本机 API 端口必须是 1024 至 65535 的整数。','The local API port must be an integer from 1024 to 65535.'))
  return port
}

function httpError(status,locale){
  const label=' (HTTP '+status+')'
  if(status>=300&&status<400)return Error(say(locale,'本机 API 返回了重定向，已停止连接。','The local API attempted to redirect the request. The redirect was blocked.')+label)
  if(status===401||status===403)return Error(say(locale,'本机 API 拒绝访问。Paper Lab 不向本机 API 发送密钥。','The local API denied access. Paper Lab does not send an API key to this endpoint.')+label)
  if(status===400||status===422)return Error(say(locale,'本机 API 拒绝请求，请检查模型 ID、上下文长度和 JSON Schema 支持。','The local API rejected this request. Check the model ID, context length and JSON Schema support.')+label)
  if(status===404)return Error(say(locale,'请检查本机 API 的模型 ID 和 /v1 接口。','Check the model ID and /v1 endpoints on the local API.')+label)
  return Error(say(locale,'本机 API 请求失败，请检查服务和模型状态。','Check the local API service and the loaded model.')+label)
}

const cancelled=locale=>Error(say(locale,'已取消','Cancelled'))
const invalid=locale=>Error(say(locale,'本机 API 返回了无法识别的结果，请确认服务兼容 OpenAI 接口。','The local API returned an unreadable response. Check OpenAI compatibility.'))

// Use a direct IPv4 socket, never a proxy, redirect or user-supplied host.
// An API server on the loopback interface can itself forward requests.
async function request({port,body,signal,timeout,locale}){
  if(signal?.aborted)throw cancelled(locale)
  const limit=body?2*1024*1024:256*1024
  const deadline=AbortSignal.timeout(timeout)
  const stop=signal?AbortSignal.any([signal,deadline]):deadline
  const headers={accept:'application/json'}
  if(body){
    headers['content-type']='application/json'
    headers['content-length']=Buffer.byteLength(body)
  }
  return new Promise((resolve,reject)=>{
    const fail=()=>reject(signal?.aborted?cancelled(locale):deadline.aborted?
      Error(say(locale,'本机 API 响应超时，请检查模型是否已加载。','The local API timed out. Check that a model is loaded.')):
      Error(say(locale,'无法连接本机 API，请启动服务并检查端口。','Could not reach the local API. Start the server and check the port.')))
    const req=http.request({
      hostname:'127.0.0.1',family:4,port,agent:false,signal:stop,headers,
      path:body?'/v1/chat/completions':'/v1/models',method:body?'POST':'GET'
    },res=>{
      res.on('error',fail)
      const abort=error=>{reject(error);res.destroy()}
      if(res.statusCode<200||res.statusCode>=300)return abort(httpError(res.statusCode,locale))
      const tooLarge=()=>abort(Error(say(locale,'本机 API 返回的内容过大，已停止读取。','The local API response exceeded the size limit.')))
      if(Number(res.headers['content-length'])>limit)return tooLarge()
      const chunks=[]
      let size=0
      res.on('data',chunk=>{
        size+=chunk.length
        if(size>limit)return tooLarge()
        chunks.push(chunk)
      })
      res.on('end',()=>{
        if(stop.aborted)return fail()
        try{resolve(JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks))))}
        catch{reject(invalid(locale))}
      })
    })
    req.on('error',fail)
    req.on('upgrade',(_,socket)=>{socket.destroy();reject(invalid(locale))})
    req.end(body)
  })
}

async function discover(port,signal,timeout,locale){
  const reply=await request({port,signal,timeout,locale})
  if(!Array.isArray(reply?.data))throw invalid(locale)
  const models=new Set()
  for(const model of reply.data){
    if(!isLocalModelId(model?.id))continue
    if([model.id,model.type,model.model_type,model.task,model.object].some(value=>typeof value==='string'&&nonChat.test(value)))continue
    models.add(model.id)
    if(models.size===maxModels)break
  }
  return [...models]
}

export async function localModels(port,{signal}={}){
  try{return await discover(localPort(port),signal,probeMs)}
  catch{return []}
}

export async function localChat({port,model='',prompt,schema,signal,locale,timeout=300000,stage,translation=false}){
  const target=localPort(port,locale)
  if(signal?.aborted)throw cancelled(locale)
  if(model!==''&&!isLocalModelId(model))throw Error(say(locale,'请填写有效的本机模型 ID，不要输入网址或密钥。','Enter a valid local model ID, not a URL or API key.'))
  if(typeof prompt!=='string'||!prompt.trim()||schema?.type!=='object')throw invalid(locale)
  if(!Number.isSafeInteger(timeout)||timeout<1||timeout>2147483647)throw invalid(locale)
  const end=performance.now()+timeout
  if(!model){
    stage?.(say(locale,'正在检查本机 API','Checking the local API'))
    const models=await discover(target,signal,Math.min(timeout,probeMs),locale)
    model=models[0]
    if(!model)throw Error(say(locale,'未发现可用的对话模型。请加载模型，或在设置里填写模型 ID。','No chat model was found. Load one or enter its ID in settings.'))
  }
  if(signal?.aborted)throw cancelled(locale)
  stage?.(translation?say(locale,'本机 API 正在翻译选区','Local API is translating the selection'):say(locale,'本机 API 正在审阅文本','Local API is reviewing the text'))
  const body=JSON.stringify({
    model,stream:false,messages:[{role:'user',content:prompt}],
    response_format:{type:'json_schema',json_schema:{name:translation?'paper_lab_translation':'paper_lab_review',strict:true,schema}}
  })
  const remaining=Math.ceil(end-performance.now())
  if(remaining<1)throw Error(say(locale,'本机 API 响应超时。','The local API timed out.'))
  const reply=await request({port:target,body,signal,timeout:remaining,locale})
  if(signal?.aborted)throw cancelled(locale)
  if(reply?.error||!Array.isArray(reply?.choices)||reply.choices.length!==1)throw invalid(locale)
  const choice=reply.choices[0],message=choice?.message
  if(choice?.finish_reason==='length')throw Error(say(locale,'本机模型的输出已被截断，请缩小选区或增大输出上限。','The local model truncated its output. Try a shorter passage or increase the output limit.'))
  if(!message||message.refusal||message.tool_calls?.length||message.function_call||
      (choice.finish_reason!=null&&choice.finish_reason!=='stop')||(message.role!=null&&message.role!=='assistant'))throw invalid(locale)
  let answer=message.content
  if(Array.isArray(answer)&&answer.every(part=>part?.type==='text'&&typeof part.text==='string'))answer=answer.map(part=>part.text).join('')
  if(typeof answer!=='string'||!answer.trim())throw invalid(locale)
  return {answer,resolvedModel:isLocalModelId(reply.model)?reply.model:model}
}
