import {test} from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import {pathToFileURL} from 'node:url'
import {build} from 'esbuild'
import {execFileSync} from 'node:child_process'
import {create,settle,loadModule,makeSnapshot,dataDir} from './support.mjs'

const {modelWaitMinutes,failedProofDimensions,dimensions,defaultGPT}=await loadModule('core/guides.mjs')
const {modelRun}=await loadModule('desktop/providers.mjs')
const data=dataDir()
const fixture=path.join(data,'Slow Fixture.exe')
const program=path.join(data,'slow.cs')
fs.writeFileSync(program,'class Delay { static void Main(){ System.Console.In.ReadToEnd(); System.Threading.Thread.Sleep(10000); } }')
execFileSync(path.join(process.env.SystemRoot,'Microsoft.NET/Framework64/v4.0.30319/csc.exe'),['/nologo','/target:exe','/out:'+fixture,program],{windowsHide:true})
const slow=signal=>modelRun(makeSnapshot('Exercise text.'),{provider:'gpt',type:'proof',dim:'logic',effort:'xhigh'},{tools:{codex:fixture},data,signal,stage:()=>{}})
test('66 · Real child timeout uses the full GPT high-effort limit, specific message and session cleanup',async t=>{
 for(const provider of ['gpt','codex']){
   for(const e of ['low','medium'])assert.equal(modelWaitMinutes(provider,e),20)
   for(const e of ['high','xhigh'])assert.equal(modelWaitMinutes(provider,e),45)
 }
 assert.equal(modelWaitMinutes('ollama','xhigh'),5)
 assert.equal(modelWaitMinutes('agy','xhigh'),8)
 const real=globalThis.setTimeout
 const limits=[]
 // Compress only the clock, not the process, output handling or cleanup.
 t.mock.method(globalThis,'setTimeout',(fn,ms,...a)=>{
   if(ms>100000){limits.push(ms);return real(fn,170,...a)}
   return real(fn,ms,...a)
 })
 await assert.rejects(slow(new AbortController().signal),/GPT 等待超过 45 分钟.*只选失败项/)
 assert.deepEqual(limits,[45*60*1000])
 assert.deepEqual(fs.readdirSync(path.join(data,'sessions')),[])
})
test('67 · A user can cancel long GPT requests immediately without leaving a child session',async()=>{
 const control=new AbortController()
 const p=slow(control.signal)
 setTimeout(()=>control.abort(),150)
 await assert.rejects(p,/已取消/)
 assert.deepEqual(fs.readdirSync(path.join(data,'sessions')),[])
})
test('68 · Failed proof selection excludes successful, archived, active and disabled dimensions',()=>{
 const failure=dim=>({type:'proof',provider:'codex',status:'failed',dim})
 const jobs=dimensions.map(d=>failure(d.id))
 const changes=[{...failure('terms'),status:'queued'}, {...failure('logic'),status:'done'},
  {...failure('layout'),archived:true},{...failure('cite'),status:'cancelled'}, {...failure('data'),type:'revision'}]
 jobs.push(...changes)
 assert.deepEqual(failedProofDimensions(jobs),['data','blind'])
 assert.deepEqual(failedProofDimensions(jobs,false),['data'])
 jobs.push({...failure('data'),status:'running'},failure('data'))
 assert.deepEqual(failedProofDimensions(jobs,false),[])
 assert.deepEqual(failedProofDimensions([{...failure('data'),provider:'local'}]),[])
})
test('69 · Six proof jobs, two timeouts, reopened project and only two explicit retries',async()=>{
 const calls=[]
 const w=create({customTools:{codex:fixture},runModel:async(s,j)=>{
   calls.push(j.dim)
   if(calls.length<=6&&['data','logic'].includes(j.dim))throw Error('test timeout')
   return {items:[],summary:'synthetic',resolvedModel:'gpt-fixture'}
 }})
 const p=w.create(w.data,'Retry test','en')
 const original=JSON.stringify(p.files)
 for(const d of dimensions)w.addJob({type:'proof',dim:d.id})
 await settle(w)
 const restored=w.open(p.root)
 const only=failedProofDimensions(restored.jobs)
 assert.deepEqual(only,['data','logic'])
 assert.equal(calls.length,6)
 const prior=JSON.stringify(restored.jobs)
 for(const dim of only)w.addJob({type:'proof',dim})
 await settle(w)
 assert.deepEqual(calls.slice(6),only)
 assert.deepEqual(failedProofDimensions(w.p.jobs),[])
 assert.equal(JSON.stringify(w.p.jobs.slice(0,6)),prior)
 assert.equal(JSON.stringify(w.p.files),original)
})
test('70 · Offline component render shows GPT, the time budget, failed-only selection and active timer',async()=>{
 const outfile=path.join(data,'ui-test.mjs')
 await build({
  stdin:{resolveDir:path.resolve('ui'),loader:'tsx',contents:`
   import {renderToStaticMarkup} from 'react-dom/server'
   import {Ctx,Status} from './shared'
   import {Proof,Revision} from './Tasks'
   export const render=(ctx)=>renderToStaticMarkup(<Ctx.Provider value={ctx}><Proof/><Revision/><Status job={{status:'running',started:Date.now()-90000}}/></Ctx.Provider>)
  `},
  jsx:'automatic',bundle:true,format:'esm',platform:'node',packages:'external',outfile,
  plugins:[{name:'no-pdf-io',setup(b){
   b.onResolve({filter:/^\.\/pdf$/},()=>({path:'no-files',namespace:'mock'}))
   b.onLoad({filter:/.*/,namespace:'mock'},()=>({contents:'export const readReference=()=>{throw Error("unexpected read")}'}))
  }}]
 })
 const {render}=await import(pathToFileURL(outfile).href)
 const w=create({customTools:{codex:fixture}}),p=w.demo()
 const ctx={project:{...p,available:{gpt:true,codex:true},codexAuth:'chatgpt'},settings:p.settings,provider:'gpt',model:defaultGPT,models:[],effort:'xhigh',prompt:'exercise',prior:'',jobId:'',selection:null}
 const original=render(ctx)
 assert.doesNotMatch(original,/只选失败项/)
 assert.match(original,/修订工具/);assert.match(original,/校对工具/)
 assert.match(original,/value="gpt" selected="">GPT/);assert.match(original,/gpt-6\.3-astra/)
 assert.match(original,/单项最多等待 45 分钟/);assert.match(original,/1:3[0-9]/)
 ctx.project.jobs=[{id:'failed1',type:'proof',status:'failed',provider:'codex',dim:'logic',title:'逻辑与叙事',num:1,created:Date.now(),turn:1}]
 assert.match(render(ctx),/只选失败项/)
})
