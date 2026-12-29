import {performance} from 'node:perf_hooks'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import * as previous from './previous.mjs'
import {corpus} from './fixtures.mjs'
const baselineOnly=process.argv.includes('--baseline')
const current=baselineOnly?null:{...await import('../core/sync.mjs'),...await import('../core/search.mjs'),...await import('../core/patches.mjs')}
const runCount=11
const stats=a=>{
 const ordered=a.slice().sort((a,b)=>a-b)
 return {median:ordered[Math.floor(a.length/2)],p95:ordered[Math.ceil(a.length*.95)-1],raw:a}
}
const {files,all,pages,points,phrases}=corpus()
const sample=Array.from({length:60},(_,i)=>phrases[(i*509+197)%phrases.length])
const expectedPositions=sample.map(q=>points.find(p=>p.file===q.file&&p.line===q.line))
const suite=[
 ['source_to_pdf',360,m=>i=>{const q=sample[i%60];return m.forwardSync(points,q.file,q.line)}],
 ['pdf_to_source',360,m=>i=>{const q=expectedPositions[i%60];return m.reverseSync(points,q.page,135,q.y+7)}],
 ['selection_to_source',12,m=>i=>{const q=sample[i%60];return m.findSourceText(files,q.phrase,{file:q.file,line:q.line+2})}],
 ['pdf_search',12,m=>i=>m.searchPdf(pages,sample[i%60].phrase)],
 ['project_search',36,m=>i=>m.searchFiles(files,all,sample[i%60].phrase)],
 ['review_loop',12,m=>i=>{const q=sample[i%60];const at=m.forwardSync(points,q.file,q.line);const hint=m.reverseSync(points,at.page,at.x+25,at.y+1);return [at,hint,m.findSourceText(files,q.phrase,hint),m.searchPdf(pages,q.phrase),m.searchFiles(files,all,q.phrase)]}]
]
let sink
function batch(fn,count,offset){
 const t=performance.now()
 for(let k=0;k<count;k++)sink=fn(offset+k)
 return performance.now()-t
}
const output={node:process.version,platform:process.platform,rounds:runCount,pages:pages.length,points:points.length,lines:phrases.length,timings:{}}
for(const [name,count,builder] of suite){
 const a=builder(previous),b=current&&builder(current)
 const t1=batch(a,1,0),t2=b?batch(b,1,0):null
 for(let j=0;j<60;j++)if(b)assert.deepEqual(b(j),a(j),name)
 batch(a,count,0)
 if(b)batch(b,count,0)
 const old=[],next=[]
 for(let i=0;i<runCount;i++){
   const first=()=>old.push(batch(a,count,i*7))
   const second=()=>b&&next.push(batch(b,count,i*7))
   if(i%2){second();first()}else{first();second()}
 }
 const prev=stats(old),now=b?stats(next):null
 const speedup=now?prev.median/now.median:null
 output.timings[name]={count,firstCall:{previous:t1,current:t2},previous:prev,current:now,speedup}
 console.log(name,'batch',count,'1.1.3',prev.median.toFixed(3),'ms',now?'current '+now.median.toFixed(3)+' ms, '+speedup.toFixed(2)+'x':'')
}
assert.ok(sink)
if(process.argv.includes('--record')){
 fs.mkdirSync('.work',{recursive:true})
 fs.writeFileSync('.work/'+(baselineOnly?'before':'comparison')+'.json',JSON.stringify(output,null,2))
}
