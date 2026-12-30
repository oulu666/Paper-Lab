import {useSyncExternalStore} from 'react'
import type {Job} from './types'

// 增量仅更新翻译窗口 避免每次重绘整个阅读器
const previews=new Map<string,string>()
const listeners=new Set<()=>void>()
const subscribe=(listener:()=>void)=>{
  listeners.add(listener)
  return ()=>{listeners.delete(listener)}
}
export function useTranslationPreview(id?:string){
  const value=()=>id?previews.get(id)||'':''
  return useSyncExternalStore(subscribe,value,value)
}
export function receivePreview({id,text}:{id:string;text:string}){
  if(text===previews.get(id)||!text||text.length>30000)return
  previews.set(id,text)
  for(const update of listeners)update()
}
export function retainPreviews(jobs:Job[]){
  for(const id of previews.keys()){
    if(!jobs.some(j=>j.id===id&&j.status==='running'&&j.type==='translation'))previews.delete(id)
  }
}
