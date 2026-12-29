import {manuscript} from './fixtures.mjs'
import fs from 'node:fs'
import path from 'node:path'
import assert from 'node:assert/strict'
import {pathToFileURL} from 'node:url'
import {performance} from 'node:perf_hooks'

const res=path.resolve(process.argv[2]||'.')
const {Workspace}=await import(pathToFileURL(path.join(res,'desktop/workspace.mjs')))
const folder=path.resolve('.work/compiler-benchmark')
fs.mkdirSync(folder,{recursive:true})
const data=fs.mkdtempSync(path.join(folder,'trial-'))
const w=new Workspace({res,data,runModel(){throw Error('Offline test')}})
const p=w.create(data,'Paper Lab timing','en')
const tex=manuscript()
w.save({'main.tex':tex})
const measure=async f=>{
 const t=performance.now()
 const result=await f()
 const ms=performance.now()-t
 assert.ok(result.ok,result.log?.slice(-450))
 return {ms,result}
}
assert.equal(p.settings.onlineTex,false)
const cold=await measure(()=>w.compile())
const forced=await measure(()=>w.compile({force:true}))
const warm=[],reopen=[]
for(let i=0;i<11;i++){
 const hit=await measure(()=>w.compile())
 assert.equal(hit.result.cached,true)
 assert.deepEqual(hit.result.bytes,forced.result.bytes)
 assert.deepEqual(hit.result.sync,forced.result.sync)
 warm.push(hit.ms)
}
for(let i=0;i<7;i++){
 const hit=await measure(async()=>{
  const next=new Workspace({res,data})
  next.open(p.root)
  return next.compile()
 })
 assert.equal(hit.result.cached,true)
 assert.deepEqual(hit.result.bytes,forced.result.bytes)
 assert.deepEqual(hit.result.sync,forced.result.sync)
 reopen.push(hit.ms)
}
const edited=await measure(()=>w.compile({drafts:{'main.tex':tex.replace('Sample 3.1 ', 'Entry 3.1 ')}}))
assert.notEqual(edited.result.fingerprint,forced.result.fingerprint)
assert.equal(edited.result.cached,false)
const t=performance.now()
const burst=await Promise.all(Array.from({length:5},(_,i)=>w.compile({drafts:{'main.tex':tex.replace('Sample 3.1 ', 'Trial '+i+' ')}})))
const burstMs=performance.now()-t
assert.ok(burst.at(-1).ok)
assert.ok(burst.slice(0,-1).every(x=>x.superseded))
assert.equal(fs.readFileSync(path.join(p.root,'main.tex'),'utf8'),tex)
const mid=a=>a.slice().sort((x,y)=>x-y)[Math.floor(a.length/2)]
const version=JSON.parse(fs.readFileSync(path.join(res,'package.json'),'utf8')).version
const summary={version,points:cold.result.sync.length,setupAndBuild:cold.ms,forced:forced.ms,warm:mid(warm),reopen:mid(reopen),edited:edited.ms,burstMs}
console.log(summary)
fs.writeFileSync(path.join(folder,version+'.json'),JSON.stringify({...summary,warmTimes:warm,reopenTimes:reopen},null,2))
