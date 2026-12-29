import {test} from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import {res,loadModule,create,readPDF,act,settle,io,dataDir,fixtureEdits} from './support.mjs'
const {forwardSync,reverseSync}=await loadModule('core/sync.mjs')
const {preflight}=await loadModule('core/local.mjs')
const w=create(),demo=w.demo()
let first
const source=demo.files[demo.entry]
const success=r=>{assert.ok(r.ok,r.log?.slice(-1500));assert.equal(Buffer.from(r.bytes).subarray(0,5).toString(),'%PDF-');assert.ok(r.sync.length>0)}
test('35 · Fresh offline compile and PDF text extraction, including bundled engine',async()=>{
 assert.equal(demo.settings.onlineTex,false)
 if(process.env.PAPERLAB_TEST_APP){
  assert.equal(w.tools.tectonic,path.join(res,'runtime/tectonic.exe'))
  assert.equal(w.engine.cache,undefined)
 }
 first=await w.compile()
 success(first)
 if(process.env.PAPERLAB_TEST_APP)assert.ok(w.engine.cache.startsWith(w.data))
 const pages=await readPDF(first.bytes)
 assert.equal(pages.length,3)
 assert.match(pages[0],/84\.6% accuracy/);assert.match(pages[0],/Paper Lab/)
 assert.match(pages[2],/Atlas Lab/)
 assert.ok(first.log.includes('only cached'))
 assert.equal(first.diagnostics.find(d=>d.type==='hbox').line,48)
 console.log('compile',first.duration,'ms',first.sync.length,'SyncTeX records')
})
test('65 · A v1.0 cache is upgraded in place and all three Latin Modern small font metrics are installed',async t=>{
 if(!process.env.PAPERLAB_TEST_APP)return t.skip('Only applies to packaged runtime')
 const more=create(),folder=io.folder(path.join(more.data,'texcache-v33'))
 fs.writeFileSync(path.join(folder,'seed.ok'),'1')
 fs.writeFileSync(path.join(folder,'previous.txt'),'keep')
 const cache=await more.engine.getCache()
 assert.equal(readFile(path.join(cache,'previous.txt')),'keep')
 assert.notEqual(readFile(path.join(cache,'seed.ok')),'1')
 const data=path.join(cache,'bundles/data'),bundle=fs.readdirSync(data).find(n=>/^[a-f0-9]{64}$/.test(n))
 for(const f of ['ec-lmr5.tfm','ec-lmr6.tfm','ec-lmr7.tfm'])assert.ok(fs.statSync(path.join(data,bundle,f)).size>0)
 function readFile(p){return fs.readFileSync(p,'utf8')}
})
test('36 · Forward and inverse SyncTeX for abstract and all three plots',()=>{
 const p=forwardSync(first.sync,'main.tex',44)
 assert.ok(p&&p.page===1&&p.line===44)
 const back=reverseSync(first.sync,p.page,p.x+p.w/2,p.y+p.h/2)
 assert.equal(back.file,p.file);assert.ok(Math.abs(back.line-44)<=1)
 for(const [file,line,page] of [['main.tex',78,1],['sections/evaluation.tex',49,2],['sections/discussion.tex',4,3]]){
  const image=forwardSync(first.sync,file,line,true)
  assert.equal(image.kind,'image');assert.equal(image.page,page)
  const source=reverseSync(first.sync,page,image.x+image.w/2,image.y+image.h/2)
  assert.equal(source.line,line);assert.equal(source.file,file)
 }
})
test('37 · Unchanged build is reused and an unsaved draft updates one file only',async()=>{
 const cached=await w.compile()
 assert.equal(cached.cached,true);assert.equal(cached.changed,0)
 assert.equal(first.fingerprint,cached.fingerprint)
 const r=await w.compile({drafts:{'main.tex':source.replace('84.6','85.7')}})
 success(r);assert.equal(r.changed,1);assert.equal(r.cached,false)
 assert.match((await readPDF(r.bytes))[0],/85\.7% accuracy/)
 assert.equal(fs.readFileSync(path.join(demo.root,'main.tex'),'utf8'),source)
 assert.notEqual(r.fingerprint,first.fingerprint)
 console.log('cache',cached.duration,'ms, draft',r.duration,'ms')
})
test('38 · Export guards refuse mismatched builds, assets and non-PDF destinations',async()=>{
 const r=await w.compile()
 success(r)
 const file=path.join(w.data,'最终稿 Paper Lab.pdf')
 assert.throws(()=>w.exportPdf(file,'outdated'),/重新编译/)
 assert.throws(()=>w.exportPdf(path.join(w.data,'bad.tex'),r.fingerprint),/PDF/)
 assert.throws(()=>w.exportPdf(path.join(w.p.root,'figures/accuracy.pdf'),r.fingerprint),/附件/)
 w.exportPdf(file,r.fingerprint)
 assert.equal(io.digest(fs.readFileSync(file)),io.digest(r.bytes))
 assert.equal((await readPDF(fs.readFileSync(file))).length,3)
})
test('39 · Actual reviewer merge rewrites and recompiles PDF then undo restores original',async()=>{
 const original=w.p.files['main.tex'],i=fixtureEdits(w).items[0]
 act(w,i)
 assert.throws(()=>w.exportPdf(path.join(w.data,'stale.pdf'),first.fingerprint))
 const updated=await w.compile()
 success(updated);assert.match((await readPDF(updated.bytes))[0],/86\.4% accuracy/)
 assert.doesNotMatch(w.p.files['main.tex'],/84\.6\\% accuracy/)
 act(w,i,'undo')
 const restored=await w.compile()
 success(restored);assert.match((await readPDF(restored.bytes))[0],/84\.6% accuracy/)
 assert.equal(w.p.files['main.tex'],original)
})
test('40 · Review fixtures repair a real overflow and blinded caption, both reversible',async()=>{
 const file='sections/discussion.tex'
 const oldText=w.p.files[file].split('\n')[47].replace('\\noindent','')
 const s=fixtureEdits(w,[
   {file,line:48,title:'25.50 pt',oldText,newText:'\\texttt{adaptive\\_router\\_maximum\\_\\allowbreak{}evidence\\_budget\\_per\\_query\\_v2}'},
   {file,line:5,title:'Anonymity',oldText:' (Atlas Lab)',newText:''}
 ])
 const overflow=s.items.find(i=>i.title.includes('25.50 pt'))
 const lab=s.items.find(i=>i.oldText.includes('Atlas Lab'))
 assert.ok(overflow&&lab)
 act(w,overflow);act(w,lab)
 const built=await w.compile()
 success(built)
 assert.ok(!built.diagnostics.some(d=>d.type==='hbox'),JSON.stringify(built.diagnostics))
 const pages=await readPDF(built.bytes)
 assert.doesNotMatch(pages.join('\n'),/Atlas Lab/)
 const checks=preflight(s.files,s.entry,s.settings,built)
 assert.equal(checks[1].ok,true)
 act(w,lab,'undo');act(w,overflow,'undo')
 const after=await w.compile()
 assert.ok(after.diagnostics.some(d=>d.type==='hbox'))
})
test('41 · Error log for invalid LaTeX, stale export blocked, full recovery',async()=>{
 const invalid=await w.compile({drafts:{'main.tex':source.replace('\\begin{document}','\\begin{document}\n\\UndefinedDemoCommand{}')}})
 assert.equal(invalid.ok,false);assert.equal(invalid.bytes,null)
 assert.match(invalid.log,/undefined control sequence/i)
 assert.throws(()=>w.exportPdf(path.join(w.data,'old.pdf'),first.fingerprint))
 const fixed=await w.compile()
 success(fixed);assert.equal(fixed.fingerprint,first.fingerprint)
})
test('42 · Competing build requests only expose the latest generated document',async()=>{
 const [a,b]=await Promise.all([w.compile({drafts:{'main.tex':source.replace('84.6','81.9')}}),w.compile({drafts:{'main.tex':source.replace('84.6','82.5')}})])
 assert.equal(a.superseded,true);success(b)
 assert.match((await readPDF(w.latest.bytes))[0],/82\.5% accuracy/)
})
test('43 · English and Chinese templates work offline under non-ASCII Windows paths',async()=>{
 for(const lang of ['en','zh']){
  const p=w.create(w.data,'研究 项目 '+lang,lang)
  assert.equal(p.settings.onlineTex,false)
  const r=await w.compile()
  success(r)
  const text=(await readPDF(r.bytes)).join(' ').replaceAll(' ','')
  if(lang==='zh'){
    assert.match(text,/论文标题.*匿名作者.*引言.*研究设计/)
    const {outline}=await loadModule('core/inspection.mjs')
    assert.equal(outline(w.p.files,p.entry)[0].title,'摘要')
  }
  else assert.match(text,/Untitledmanuscript.*Introduction/)
  assert.ok(!r.diagnostics.length,JSON.stringify(r.diagnostics))
 }
})
test('44 · Offline BibTeX and fresh data after bibliography edit',async()=>{
 const p=w.create(w.data,'Bibliography')
 const tex=String.raw`\documentclass{article}
\begin{document}
Reference check \cite{example}.
\bibliographystyle{plain}
\bibliography{references}
\end{document}`
 const bib='@article{example, author={Example, A.}, title={Synthetic title}, journal={Testing}, year={2025}}'
 w.save({'main.tex':tex,'references.bib':bib})
 let r=await w.compile();success(r)
 assert.match((await readPDF(r.bytes))[0],/Synthetic title/i)
 w.save({'references.bib':bib.replace('Synthetic title','Updated title')})
 r=await w.compile();success(r)
 assert.match((await readPDF(r.bytes))[0],/Updated title/i)
 assert.doesNotMatch((await readPDF(r.bytes))[0],/Synthetic title/i)
})
test('45 · Optional engine absence and invalid entry produce actionable errors',async()=>{
 const p=w.create(w.data,'Bad config')
 assert.throws(()=>w.setSettings({entry:'references.bib'}))
 const no=create({customTools:{}});no.open(p.root)
 await assert.rejects(()=>no.compile(),/未找到 tectonic/)
 assert.throws(()=>w.setSettings({settings:{...p.settings,engine:'bad'}}))
})
