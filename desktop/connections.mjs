import {defaults,providers,transportFor,gptModel,defaultDSH} from '../core/guides.mjs'
import {isLocalModelId,localPort} from './localChat.mjs'

const t=(locale,zh,en)=>locale==='en'?en:zh
const sample='The sample contains 12 sentences.'

export function connectionModel(provider,value='',locale){
  if(typeof provider!=='string'||!Object.hasOwn(providers,provider))throw Error(t(locale,'请选择有效的模型工具。','Choose an available model provider.'))
  const model=typeof value==='string'?value.trim():null
  if(model===null||model&&(!isLocalModelId(model)||provider!=='lmstudio'&&model.includes('@')))
    throw Error(t(locale,'请填写有效的模型 ID，勿输入密钥或网址。','Enter a model ID. Do not enter a key or URL.'))
  return provider==='gpt'?gptModel(model):provider==='dsh'?model||defaultDSH:model
}

// 仅复制选中的连接 不带走项目指南和数据授权
export function connectionDefaults({provider,models,effort,localPort:port}){
  const model=connectionModel(provider,models?.[provider])
  return {provider,modelPreferences:2,models:{[provider]:model},
    ...(provider==='lmstudio'?{localPort:localPort(port)}:{}),
    ...(['gpt','codex','agy'].includes(provider)&&['low','medium','high','xhigh'].includes(effort)?{effort}:{})}
}

export function needsCLI(provider){return provider!=='ollama'&&provider!=='lmstudio'}

function help(error,provider,locale){
  const msg=String(error?.message||'')
  const say=(zh,en)=>t(locale,zh,en)
  if(/(?:quota|balance|rate limit|额度|余额|频率|429)/i.test(msg))
    return say('请检查模型账号额度或稍后重试。','Check the account quota or try again later.')
  if(/(?:log[ -]?in|sign[ -]?in|not logged|auth|登录|授权|401|403)/i.test(msg)&&needsCLI(provider))
    return provider==='dsh'?say('请在 DeepSeek Harness 中登录并确认账号可用，再重新测试。','Sign in to DeepSeek Harness and check your account before testing again.'):
      say('请在本机 '+providers[transportFor(provider)]+' 中登录后重试。','Sign in to '+providers[transportFor(provider)]+' on this device and retry.')
  if(provider==='lmstudio'){
    if(/(?:401|403|密钥|API key)/i.test(msg))return say('服务要求授权。Paper Lab 仅支持无需密钥的本机接口。','The service requires authorization. Only local APIs that require no key are supported.')
    if(/(?:400|422|JSON Schema|截断|truncated)/i.test(msg))return say('检查模型 ID、上下文长度和 JSON Schema 支持。','Check the model ID, context size and JSON Schema support.')
    return say('请核对本机端口，启动兼容的 /v1 服务并加载对话模型。','Check the port, start a compatible /v1 server and load a chat model.')
  }
  if(provider==='ollama')return say('请先启动 Ollama，并确认本机已安装所选对话模型。','Start Ollama and make sure the chat model is installed locally.')
  if(provider==='dsh')return say('请检查 DeepSeek Harness 版本、账号登录、网络与模型 ID。','Check the DeepSeek Harness version, sign-in, network and model ID.')
  return say('请检查客户端版本、登录状态、网络与模型权限。','Check your client version, sign-in, network and model access.')
}

export async function testSample(studio,input={}){
  const start=performance.now()
  const {requestId,provider}=input
  const locale=input.locale==='en'?'en':'zh'
  const say=(zh,en)=>t(locale,zh,en)
  const elapsed=()=>Math.max(0,Math.round(performance.now()-start))
  const fail=error=>({ok:false,error,elapsedMs:elapsed()})
  if(typeof requestId!=='string'||!/^[a-f0-9-]{36}$/i.test(requestId)||typeof provider!=='string'||!Object.hasOwn(providers,provider))
    return fail(say('无效的连接请求。','Invalid connection request.'))
  if(studio.connectionTest)return fail(say('另一个连接正在测试，请先取消或等待完成。','A connection test is in progress. Wait or cancel it first.'))
  let model,port
  try{
    model=connectionModel(provider,input.model,locale)
    if(provider==='lmstudio')port=localPort(input.localPort,locale)
  }catch{
    return fail(say('请核对模型 ID 和端口，勿填写网址或密钥。','Check the model ID and port. Do not enter a URL or key.'))
  }
  const transport=transportFor(provider)
  if(needsCLI(provider)&&!studio.tools[transport])
    return fail(say('未找到 '+providers[transport]+' 命令行。请安装后刷新检测。','Install the '+providers[transport]+' CLI and refresh detection.'))
  const controller=new AbortController()
  const {signal}=controller
  studio.connectionTest={requestId,controller}
  const timeout=setTimeout(()=>controller.abort('timeout'),90000)
  try{
    const settings=defaults()
    settings.provider=provider
    settings.models[provider]=model
    if(port)settings.localPort=port
    const snapshot={entry:'sample.txt',files:{'sample.txt':sample},settings}
    const job={type:'translation',provider,transport,model,effort:'low',locale,quick:transport==='codex',
      targetLanguage:'zh',selection:{kind:'text',file:'',line:1,text:sample,fingerprint:'sample',box:{page:1}},
      ...(port?{localPort:port}:{})}
    const aborted=new Promise((_,reject)=>signal.addEventListener('abort',()=>reject(new Error('Cancelled')),{once:true}))
    const result=await Promise.race([
      studio.launcher(snapshot,job,{tools:studio.tools,data:studio.data,signal,stage:()=>{}}),aborted
    ])
    signal.throwIfAborted()
    if(!/\p{Script=Han}/u.test(result?.translation||'')||result.translation.match(/\d+/g)?.join()!=='12')
      return fail(say('已收到回复，但样文翻译未通过中文和数字校验。','The reply failed the sample language or number check.'))
    return {ok:true,elapsedMs:elapsed(),model:isLocalModelId(result.resolvedModel)?result.resolvedModel:model}
  }catch(error){
    if(signal.aborted)return fail(signal.reason==='timeout'?say('测试超过 90 秒，请检查连接或模型加载状态。','The 90-second test timed out. Check the connection or model loading status.'):say('测试已取消。','Test cancelled.'))
    return fail(help(error,provider,locale))
  }finally{
    clearTimeout(timeout)
    if(studio.connectionTest?.controller===controller)studio.connectionTest=null
  }
}
