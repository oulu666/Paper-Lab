export type Files=Record<string,string>
export type Mode='pdf'|'split'|'source'
export type Panel='revision'|'proof'|'review'|'health'|'log'|null
export type CodexAuth='chatgpt'|'authenticated'|'signed-out'|'missing'|'unknown'
export type Provider='gpt'|'codex'|'agy'|'ollama'|'dsh'|'lmstudio'
export type Dim='data'|'logic'|'cite'|'terms'|'layout'|'blind'
export type Source={file:string;line:number;needle?:string;image?:boolean}
export type Focus=Source & {id:number;type:'review'|'sync'|'search';scroll?:boolean}
export type Rect={x:number;y:number;w:number;h:number;page:number}
export type Point=Source&Rect&{kind:string;n:number}
export type Selection=Source&{toLine?:number;text?:string;kind:'box'|'text'|'source';imageData?:string;fingerprint?:string;box?:Rect;from?:number}
export type Item=Source&{
  id:string;dim:Dim;jobId:string;status:'pending'|'merged'|'ignored'|'conflict';tier:number;title:string;why:string;
  oldText:string;newText:string|null;start:number;left:string;right:string;created:number;updated?:number;
  alsoBy?:string[];edited?:boolean;evidence?:string;links?:(Source&{title:string})[];log?:{backup:string;at:number;action:string;line:number}[]
}
export type Settings={
  guides:Record<string,string>;glossary:string;expert:string;autoCompile:boolean;onlineTex:boolean;engine:string;
  provider:Provider;models:Record<Provider,string>;effort:string;blind:boolean;sendData:boolean;sendImage:boolean;
  pageLimit:number;wrap:boolean;fontSize:number;localPort:number;saveModelDefault?:boolean
}
export type Job={
  id:string;num:number;type:'proof'|'revision'|'translation';provider:Provider|'local';transport?:string;dim?:Dim;model?:string;resolvedModel?:string;sample?:boolean;effort?:string;prompt:string;title:string;
  translation?:string;targetLanguage?:string;entry?:string;sourceDigest?:string
  translationVersion?:number;quick?:boolean;preview?:string;streamed?:boolean;localPort?:number
  status:'queued'|'running'|'done'|'failed'|'cancelled';stage:string;summary?:string;created:number;started?:number;ended?:number;
  archived:boolean;selection?:Selection;hasImage?:boolean;priorId?:string;turn:number;ids?:string[];referenceName?:string
}
export type Lists={items:Item[];jobs:Job[]}
export type Recovery={savedAt:number;drafts:Files;conflicts:Files}
export type Project=Lists&{
  session?:string;recovery?:Recovery;welcome?:boolean;openError?:string;localPort?:number;localModels?:string[]
  id:string;root:string;name:string;demo:boolean;files:Files;assets:{name:string;size:number}[];entry:string;skipped:string[];
  settings:Settings;codexAuth?:CodexAuth;available:Record<string,boolean>;recent:{name:string;root:string;id:string;demo:boolean}[]
}
export type Build={
  notation?:{labels:Record<string,{number:string;page:string}>;citations:Record<string,{number:string;author:string;year:string}>}
  ok:boolean;log:string;diagnostics:(Source&{type:string;message:string})[];duration:number;cached:boolean;stamp:number;changed:number;
  fingerprint:string;engine:string;bytes:Uint8Array;sync:Point[];pages?:number;stale?:boolean
}
export const statusText={queued:'已排队',running:'运行中',done:'已完成',failed:'失败',cancelled:'已取消'}
export const activeJob=(j:Job)=>j.status==='running'||j.status==='queued'
export const timeStr=(n:number)=>new Date(n).toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit',hour12:false})
export const label=(file:string)=>file.split('/').at(-1)
export const errText=(e:unknown)=>String(e instanceof Error?e.message:e).replace(/^Error invoking remote method '[^']+': (?:Error: )?/,'')
export function shortText(txt:string,len=50){return txt.length>len?txt.slice(0,len)+'…':txt}
export function saveDiff(files:Files,base:Files){return Object.fromEntries(Object.entries(files).filter(([f,v])=>v!==base[f]))}
declare global{
  interface Window{paper:{call:(cmd:string,args?:any)=>Promise<any>;listen:(fn:(p:Lists&{id:string;session?:string;openRequested?:boolean;prepareClose?:string;warning?:string;translationPreview?:{id:string;text:string}})=>void)=>()=>void}}
}
