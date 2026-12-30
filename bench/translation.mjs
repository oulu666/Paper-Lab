// Run once per build with an explicit --live flag. Only this fixed passage is translated.
import fs from 'node:fs'
import path from 'node:path'
import assert from 'node:assert/strict'
import {pathToFileURL} from 'node:url'

if(!process.argv.includes('--live'))throw Error('Pass --live to translate a synthetic paragraph with your own Codex account. This may use account quota.')
const app=path.resolve(process.env.PAPERLAB_TEST_APP||'.')
const load=file=>import(pathToFileURL(path.join(app,file)).href)
const {defaults}=await load('core/guides.mjs')
const {detectTools}=await load('desktop/io.mjs')
const {codexLogin,modelRun}=await load('desktop/providers.mjs')
const tools=detectTools(app)
assert.equal(await codexLogin(tools.codex),'chatgpt')
const paragraph='In our evaluation, we collected 480 short essays from five independent classes. Each essay was reviewed twice, once by a teacher and once by a student. We measured agreement using a rubric with four criteria and retained the original scores for comparison. The error rate decreased from 8.4% to 5.1% after the second review. We also examined whether the improvement varied across classes. The observed difference was not statistically significant, and the sample was too small to draw conclusions about readers outside the study. Further work should test longer essays and report error bars for each group.'
const settings=defaults()
const snapshot={entry:'main.tex',settings,files:{'main.tex':'Synthetic only'}}
const job={type:'translation',provider:'gpt',model:settings.models.gpt,effort:'low',quick:true,
  selection:{kind:'text',text:paragraph,line:1,file:'',box:{page:1},fingerprint:'sample'},targetLanguage:'zh',locale:'zh'}
const result={version:JSON.parse(fs.readFileSync(path.join(app,'package.json'),'utf8')).version,
  chars:paragraph.length,firstPreviewMs:null,frames:0}
const root=path.resolve('.work')
fs.mkdirSync(root,{recursive:true})
const data=fs.mkdtempSync(path.join(root,'translation-bench-'))
const signal=AbortSignal.timeout(140000)
const start=performance.now()
const time=()=>Math.round(performance.now()-start)
const reply=await modelRun(snapshot,job,{data,tools,signal,stage:()=>{},preview:text=>{
  if(!text.trim())return
  result.firstPreviewMs??=time()
  result.frames++
}})
result.completeMs=time()
result.model=reply.resolvedModel
result.streamed=reply.streamed===true
assert.equal(result.model,job.model)
assert.match(reply.translation,/\p{Script=Han}/u)
for(const string of ['480','8.4','5.1'])assert.ok(reply.translation.includes(string))
console.log(JSON.stringify(result))
