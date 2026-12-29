import {englishMessage} from './messages'
import {dimensionsById,experts,tierLabels} from '../core/guides.mjs'

export type Language='zh'|'en'
export type Theme='light'|'dark'|'system'
const read=(key:string)=>{try{return window.localStorage.getItem('paperlab.'+key)}catch{return null}}
const save=(key:string,value:string)=>{try{window.localStorage.setItem('paperlab.'+key,value)}catch{}}
const subscribers=new Set<()=>void>()
const initial=read('language')
let lang:Language=initial==='zh'||initial==='en'?initial:typeof window==='undefined'||window.navigator.language.toLowerCase().startsWith('zh')?'zh':'en'
const style=read('theme')
let appearance:Theme=style==='light'||style==='dark'?style:'system'
const system=typeof window==='undefined'?null:window.matchMedia?.('(prefers-color-scheme: dark)')
function apply(){
 if(typeof document!=='undefined'){
  const root=document.documentElement
  root.lang=lang==='zh'?'zh-CN':'en'
  root.dataset.theme=appearance==='system'?(system?.matches?'dark':'light'):appearance
 }
 for(const fn of subscribers)fn()
}
apply()
system?.addEventListener?.('change',apply)
export function watchPreferences(fn:()=>void){subscribers.add(fn);return ()=>{subscribers.delete(fn)}}
export const language=()=>lang
export const theme=()=>appearance
export const preferenceKey=()=>lang+'/'+appearance+'/'+(system?.matches?'dark':'light')
export function setLanguage(value:Language){lang=value;save('language',lang);apply()}
export function setTheme(value:Theme){appearance=value;save('theme',value);apply()}
export const t=(zh:string,en:string)=>lang==='en'?en:zh
const dims:Record<string,[string,string]>={
 data:['Data consistency','Abstract, text, tables and original counts'],
 logic:['Reasoning','Assumptions, evidence and the scope of claims'],
 cite:['References','Citation keys, bibliography and cross-references'],
 terms:['Writing & terms','Terminology, clarity, spelling and style'],
 layout:['Layout','Overflow, captions, floats and compile warnings'],
 blind:['Anonymity','Authors, affiliations, credits and identifying details']
}
export function dimensionName(id:string){return t(dimensionsById[id]?.name||id,dims[id]?.[0]||id)}
export function dimensionDescription(id:string){return t(dimensionsById[id]?.description||'',dims[id]?.[1]||'')}
const roles:Record<string,string>={general:'Academic editor',ml:'Machine learning',nlp:'Natural language processing',vision:'Computer vision',systems:'Computer systems',repro:'Reproducibility'}
export function expertName(id:string){return t(experts.find(x=>x.id===id)?.name||id,roles[id]||id)}
export function tierLabel(level:number){return t(tierLabels[level]||'',['','Critical','Important','Polish'][level]||'')}
const stages:Record<string,string>={
 '等待可用线程':'Queued','准备独立副本':'Preparing a separate copy','正在运行':'Running','检查本地模型':'Checking local model',
 'Ollama 正在分析选区与源码':'Ollama is reading the selected material','已完成':'Complete','已取消':'Cancelled','上次运行已中断':'Previous run interrupted','运行失败':'Failed',
 '排队中':'Queued','已排队':'Queued','运行中':'Running','失败':'Failed','取消中':'Cancelling'
}
export function stageText(value:string){
 if(!value||lang==='zh')return value
 return stages[value]||englishMessage(value).replace(/^GPT 正在审阅 · (.+) · 通过 Codex$/,'GPT is reviewing · $1 via Codex')
  .replace(/^等待本机 (.+) 返回建议$/,'Waiting for $1')
}
