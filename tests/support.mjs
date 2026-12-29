import fs from 'node:fs'
import path from 'node:path'
import {pathToFileURL} from 'node:url'
import assert from 'node:assert/strict'
import {setTimeout as delay} from 'node:timers/promises'
export const res=path.resolve(process.env.PAPERLAB_TEST_APP||'.')
export const loadModule=file=>import(pathToFileURL(path.join(res,file)).href)
export const {Workspace}=await loadModule('desktop/workspace.mjs')
export const io=await loadModule('desktop/io.mjs')
export const dataDir=()=>fs.mkdtempSync(path.join(io.folder(path.resolve('.work/tests')),'qa-'))
export const create=(opts={})=>new Workspace({res,data:dataDir(),...opts})
export const makeSnapshot=(main,extra={},options={})=>({files:{'main.tex':main,...extra},entry:'main.tex',settings:{...defaults(),...options},build:null})
const {defaults}=await loadModule('core/guides.mjs')
export async function settle(w,timeout=16000){
 const end=Date.now()+timeout
 while(w.running()&&Date.now()<end)await delay(12)
 assert.equal(w.running(),0,'Background work timed out')
}

// Artificial model responses for exercising review persistence. This module is not shipped.
const {validateReply}=await loadModule('desktop/providers.mjs')
export const testAnswers=[
  {file:'main.tex',line:44,tier:1,title:'Synthetic correction',oldText:'84.6\\%',newText:'86.4\\%',why:'Synthetic accuracy change'},
  {file:'main.tex',line:79,tier:2,title:'Synthetic caption',oldText:'Accuracy.',newText:'Accuracy by passage limit.',why:'Caption fixture'},
  {file:'main.tex',line:65,tier:3,title:'Synthetic style',oldText:'We perform an estimation of query complexity in order to determine the number of passages that the reader must process.',newText:'We estimate query complexity to decide how many passages to read.',why:'Language fixture'}
]
export function fixtureEdits(w,answers=testAnswers){
 const p=w.p
 const result=validateReply({items:answers,summary:'Only for QA'},p,{type:'revision'})
 assert.equal(result.items.length,answers.length)
 for(const item of result.items){
   const id='qa-'+p.jobs.length
   const job={id,num:p.jobs.length+1,type:'revision',title:item.title,provider:'gpt',transport:'codex',resolvedModel:'gpt-test-fixture',prompt:'test',status:'done',summary:item.why,created:Date.now(),turn:1,selection:{file:item.file,line:item.line,text:item.oldText,kind:'source'}}
   p.jobs.push(job)
   p.items.push({...item,id:'item-'+id,jobId:id,status:'pending',created:Date.now()})
 }
 w.persist()
 return p
}
export function reviewDemo(w){
 const p=w.demo()
 assert.equal(p.jobs.length,0);assert.equal(p.items.length,0)
 return fixtureEdits(w)
}
export async function readPDF(bytes){
 const {getDocument}=await import('pdfjs-dist/legacy/build/pdf.mjs')
 const task=getDocument({data:new Uint8Array(bytes),isEvalSupported:false,verbosity:0})
 try{
  const pdf=await task.promise
  const pages=[]
  for(let i=1;i<=pdf.numPages;i++){
    const content=await(await pdf.getPage(i)).getTextContent()
    pages.push(content.items.map(x=>x.str).join(' ').replace(/\s+/g,' '))
  }
  return pages
 }finally{await task.destroy()}
}
export function act(w,item,action='merge',value){
 return w.revise({id:item.id,action,value,expected:w.p.files[item.file]})
}
