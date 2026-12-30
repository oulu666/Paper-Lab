import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import {create,loadModule,readPDF,settle} from './support.mjs'
if(!process.argv.includes('--live'))throw Error('Use --live for two synthetic requests with your signed-in Codex account. Account usage may apply.')
const {codexLogin}=await loadModule('desktop/providers.mjs')
const {lineOf}=await loadModule('core/patches.mjs')
const w=create()
const p=w.create(w.data,'Synthetic translation','zh')
const sentence=String.raw`Across 120 held-out samples, the mean error fell from 8.4\% to 5.1\%. The bound $E \leq \epsilon$ still holds under the assumptions in \cite{example}.`
const chinese='我们使用独立的测试集评估模型，并报告了每组的平均误差。'
const main=p.files['main.tex'].split('\\begin{document}')[0]+String.raw`\begin{document}
\section{Translation study}
${sentence}

${chinese}

\begin{thebibliography}{1}
\bibitem{example} Anonymous. A synthetic example for translation.
\end{thebibliography}
\end{document}
`
w.save({'main.tex':main})
const disk=path.join(w.p.root,'main.tex'),raw=fs.readFileSync(disk)
const build=await w.compile()
assert.ok(build.ok)
assert.equal(await codexLogin(w.tools.codex),'chatgpt')
const original=(await readPDF(build.bytes)).join('').replace(/\s/g,'')
assert.ok(original.includes(chinese))
const outcomes=[]
async function translate(selection,targetLanguage){
  const started=Date.now()
  const id=w.addJob({type:'translation',selection,targetLanguage,locale:'zh'})
  await settle(w,485000)
  const job=w.p.jobs.find(j=>j.id===id)
  assert.equal(job.status,'done',job.summary)
  assert.equal(job.provider,'gpt')
  assert.equal(job.transport,'codex')
  assert.ok(/^gpt-/.test(job.resolvedModel))
  assert.ok(job.translation)
  assert.deepEqual(job.ids,[])
  assert.deepEqual(fs.readFileSync(disk),raw)
  outcomes.push({source:selection.text,kind:selection.kind,targetLanguage,model:job.resolvedModel,
    translation:job.translation,elapsedMs:Date.now()-started})
  console.log(outcomes.at(-1))
  return job
}
try{
  const from=main.indexOf(sentence)
  const source=await translate({kind:'source',file:'main.tex',line:lineOf(main,from),from,text:sentence},'zh')
  assert.match(source.translation,/\p{Script=Han}/u)
  for(const fragment of ['120','8.4\\%','5.1\\%','$E \\leq \\epsilon$','\\cite{example}'])assert.ok(source.translation.includes(fragment))
  const page=await translate({kind:'text',file:'',line:1,text:chinese,box:{page:1},fingerprint:build.fingerprint},'en')
  assert.match(page.translation,/[a-zA-Z]{4}/)
  assert.throws(()=>w.revise({action:'applyTranslation',id:page.id,expected:main}))
  assert.equal(w.p.items.length,0)
  const {change}=w.revise({action:'applyTranslation',id:source.id,expected:main})
  assert.equal(change.text,main.replace(sentence,()=>source.translation))
  const result=await w.compile()
  assert.ok(result.ok)
  const rendered=(await readPDF(result.bytes)).join('').replace(/\s/g,'')
  assert.ok(rendered.includes('5.1%')&&rendered.includes('120')&&!rendered.includes('??'))
  assert.ok(!rendered.includes('held-out'))
  const reopened=w.open(p.root)
  assert.equal(reopened.jobs[0].translation,source.translation)
  assert.equal(reopened.jobs[1].translation,page.translation)
  w.revise({action:'undo',id:reopened.items[0].id,expected:change.text})
  assert.deepEqual(fs.readFileSync(disk),raw)
  assert.ok((await w.compile()).ok)
  assert.deepEqual(fs.readdirSync(path.join(w.data,'sessions')),[])
  console.log('LIVE_TRANSLATION_PASS · PDF copy only, source confirmation, protected TeX, compile, reopen and undo')
  if(process.argv.includes('--record')){
    fs.writeFileSync('.work/translation-live.json',JSON.stringify(outcomes,null,2)+'\n')
  }
}finally{w.close()}
