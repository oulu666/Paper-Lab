import {test} from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import {res,loadModule,makeSnapshot,io,testAnswers} from './support.mjs'
const {lineOf,lineStart,applyPatch,locate,makePatch,unsafeTex}=await loadModule('core/patches.mjs')
const {dimensions,parseGlossary,experts,settingsFor,defaultGPT,gptModel,providers}=await loadModule('core/guides.mjs')
const {activeFiles,sourceRows,stripComments,styleHits,outline,parseDiagnostics,checkReferences}=await loadModule('core/inspection.mjs')
const {normalized,findSourceText}=await loadModule('core/sync.mjs')
const {preflight}=await loadModule('core/local.mjs')
const {modelContext,validateReply}=await loadModule('desktop/providers.mjs')
const example={...io.scan(path.join(res,'example')),settings:settingsFor({},true)}
test('01 · Six editable dimensions and six distinct expert presets',()=>{
 assert.equal(dimensions.length,6);assert.equal(experts.length,6)
 const s=settingsFor({guides:{terms:'# Custom\ntest => assess'}})
 assert.equal(s.guides.logic,dimensions.find(d=>d.id==='logic').guide);assert.match(s.guides.terms,/Custom/)
 assert.deepEqual(experts.flatMap(e=>e.dims).filter(d=>!dimensions.some(x=>x.id===d)),[])
 assert.equal(s.provider,'gpt');assert.equal(s.sendData,false);assert.equal(s.onlineTex,false)
})
test('02 · Structured model fixtures map to exact source anchors and are reversible',()=>{
 const seeds=validateReply({summary:'QA',items:testAnswers},example,{type:'revision'}).items
 assert.deepEqual(seeds.map(i=>[i.tier,i.line]),[[1,44],[2,79],[3,65]])
 for(const i of seeds){
  assert.equal(example.files[i.file].slice(i.start,i.start+i.oldText.length),i.oldText)
  const changed=applyPatch(example.files[i.file],i)
  assert.equal(applyPatch(changed.text,i,true).text,example.files[i.file])
 }
 assert.equal(seeds[0].newText,'86.4\\%')
 assert.ok(seeds.every(item=>item.why))
})
test('03 · Outline follows includes, preserves source lines and stops cycles',()=>{
 const files={'main.tex':'\\begin{abstract}\n\\end{abstract}\n\\section{Overview}\n\\input{ch/a}\n% \\input{draft}\n\\section{End}','ch/a.tex':'\\subsection{Alpha}\n\\input{main.tex}','draft.tex':'\\section{Never}'}
 assert.deepEqual(activeFiles(files,'main.tex'),['main.tex','ch/a.tex'])
 assert.deepEqual(outline(files,'main.tex').map(n=>n.title),['Abstract','Overview','Alpha','End'])
 assert.equal(outline(files,'main.tex').at(-1).line,6)
})
test('04 · LaTeX comments preserve positions and escaped percent signs',()=>{
 const raw='有效 72\\% % 余下\\cite{ghost}\n% \\ref{unknown}\nA \\\\% tail\n'
 const stripped=stripComments(raw)
 assert.equal(stripped.length,raw.length);assert.match(stripped,/72\\%/);assert.doesNotMatch(stripped,/ghost|unknown|tail/)
 assert.equal(sourceRows({'main.tex':raw},'main.tex')[1].start,raw.indexOf('A '))
})
test('05 · New and legacy projects default to an explicit GPT selection',()=>{
 for(const old of [undefined,{}, {provider:'local'},{provider:'codex',models:{codex:''}},{provider:'invalid'}]){
  const settings=settingsFor(old)
  assert.equal(settings.provider,'gpt')
  assert.equal(settings.models.gpt,defaultGPT)
  assert.equal(settings.models.codex,'')
  assert.ok(!('local' in settings.models))
 }
 assert.ok(!Object.hasOwn(providers,'local'))
 assert.equal(gptModel(''),defaultGPT)
 assert.throws(()=>gptModel('bad --input'))
})
test('06 · Deliberate overrides, custom guides and model selections survive reopening',()=>{
 for (const provider of ['ollama','agy','codex','gpt']){
  const s=settingsFor()
  s.provider=provider
  s.guides.terms='custom'
  assert.deepEqual(settingsFor(s),s)
 }
 assert.equal(settingsFor({provider:'codex',models:{codex:'example-id'}}).provider,'codex')
 assert.equal(settingsFor({provider:'ollama',models:{ollama:'installed'}}).models.ollama,'installed')
})
test('07 · Data evidence is opt-in and contains raw counts, with no rule-generated answers',()=>{
 const snap=makeSnapshot('Overall accuracy is 47\\%.',{'survey.tsv':'样本\t正确数\t样本数\n甲\t2\t3\n乙\t1\t1'})
 const job={type:'proof',dim:'data',provider:'gpt'}
 assert.doesNotMatch(modelContext(snap,job).prompt,/survey\.tsv/)
 snap.settings.sendData=true
 const prompt=modelContext(snap,job).prompt
 assert.match(prompt,/survey\.tsv/)
 assert.match(prompt,/甲\t2\t3/)
 assert.doesNotMatch(prompt,/75%|候选依据|按正确数复算/)
})
test('08 · No local correction is fabricated when the model returns no items',()=>{
 const snap=makeSnapshot('Overall accuracy is 148\\%.')
 assert.deepEqual(validateReply({summary:'Uncertain',items:[]},snap,{type:'proof',dim:'data'}),{summary:'Uncertain',items:[]})
})
test('09 · BibTeX, in-document references, multi-key commands, duplicates and broken labels',()=>{
 const src=String.raw`\citep[see][p. 1]{a, b, missing} \ref{fig:X} \label{eq:1}\eqref{eq:1}
\bibitem{b} B. % \cite{ghost}
\label{eq:1}`
 const s=makeSnapshot(src,{'data.bib':'@article{a,title={OK}}\n@misc{a, title={Duplicate}}\n@book{z,title={unused}}'})
 const r=checkReferences(s.files,s.entry)
 assert.deepEqual(r.unused,['z']);assert.equal(r.used,3);assert.equal(r.inline,1)
 assert.deepEqual(r.issues.map(i=>i.kind).sort(),['duplicate','label','missing','ref'])
 assert.ok(r.issues.every(i=>!Object.hasOwn(i,'newText')))
})
test('10 · Glossary treats metacharacters literally, with word boundaries and guide overrides',()=>{
 const s=makeSnapshot('must mustard C++ dataset 数据集 % must',{}, {glossary:'禁用: must\nC++ => ISO C++\n数据集 => 语料库',guides:{terms:'dataset => data set'}})
 assert.deepEqual(styleHits(s.files,s.entry,s.settings).map(r=>r.word),['must','C++','数据集','dataset'])
 assert.equal(parseGlossary('# 概要\n- a → b\nban: x\nignore').length,2)
})
test('11 · UTF-8 and LaTeX can round-trip through the model schema',()=>{
 const s=makeSnapshot('总体准确率为 71.5\\%。')
 const item={file:'main.tex',line:1,oldText:'71.5\\%',newText:'75.0\\%',title:'核对数字',tier:1,why:'测试'}
 const [i]=validateReply(JSON.stringify({summary:'摘要',items:[item]}),s,{type:'proof',dim:'data'}).items
 const result=applyPatch(s.files[s.entry],i)
 assert.equal(result.text,'总体准确率为 75.0\\%。')
 assert.equal(applyPatch(result.text,i,true).text,s.files[s.entry])
})
test('12 · Each proof dimension supplies only the appropriate instructions',()=>{
 const s=makeSnapshot('Example')
 for(const d of dimensions)s.settings.guides[d.id]='MARKER_'+d.id
 for(const d of dimensions){
   const {prompt}=modelContext(s,{type:'proof',provider:'gpt',dim:d.id})
   assert.deepEqual(prompt.match(/MARKER_[a-z]+/g),['MARKER_'+d.id])
 }
})
test('13 · Overfull box parser removes repeated pass messages and maps include paths',()=>{
 const msg='warning: sections/discussion.tex:50: Overfull \\hbox (25.497pt too wide) in paragraph at lines 48--50'
 const d=parseDiagnostics(msg+'\n'+msg+'\nOverfull \\vbox (1.08pt too high) detected at line 63\n',example.files,'main.tex')
 assert.deepEqual(d.map(i=>[i.line,i.type]),[[48,'hbox'],[63,'vbox']])
 assert.equal(d[0].file,'sections/discussion.tex');assert.match(d[0].message,/25.50/)
})
test('14 · Preflight flags a stale preview, page limits and missing citations',()=>{
 const s=makeSnapshot('\\cite{missing}',{},{pageLimit:1})
 const r=preflight(s.files,s.entry,s.settings,{ok:true,stale:true,pages:2})
 assert.deepEqual(r.map(i=>i.ok),[false,false,true,false])
 assert.match(r[0].summary,/页数/)
})
test('15 · An exact edit is staged, reversible and scoped to the supplied selection',()=>{
 const s=makeSnapshot('ABC A\nWe utilize a model.\nABC')
 const selection={file:s.entry,kind:'source',line:2,text:'utilize',from:9}
 const response=items=>validateReply({summary:'QA',items},s,{type:'revision',selection})
 const r=response([{file:'main.tex',line:2,oldText:'utilize',newText:'use'}])
 assert.equal(r.items.length,1);assert.equal(r.items[0].newText,'use')
 assert.equal(applyPatch(s.files[s.entry],r.items[0]).text,'ABC A\nWe use a model.\nABC')
 assert.equal(response([{file:'main.tex',line:1,oldText:'ABC',newText:'XYZ'}]).items.length,0)
})
test('16 · Safe line offset and Unicode anchoring after unrelated edits',()=>{
 const text='写作工具📄\nThis is a long left context in a paragraph. Match. End of this long right context.\n'
 const i=makePatch({'main.tex':text},{file:'main.tex',oldText:'Match',newText:'Done',line:2})
 assert.equal(lineOf(text,i.start),2);assert.equal(lineStart(text,2),text.indexOf('This'));assert.equal(lineStart(text,100),-1)
 assert.equal(locate('New first line\n'+text,i),i.start+15)
 assert.throws(()=>applyPatch(text.replace('Match','Changed'),i),/原文已改变/)
})
test('17 · Ambiguous repeated matches, changed context and empty replacements',()=>{
 const text='A word word\n'
 assert.equal(makePatch({'a.tex':text},{file:'a.tex',oldText:'word',line:1,newText:'x'}),null)
 const f={'a.tex':'More details (Atlas Lab).'}
 const i=makePatch(f,{file:'a.tex',oldText:' (Atlas Lab)',newText:''})
 const merged=applyPatch(f['a.tex'],i)
 assert.equal(merged.text,'More details.');assert.equal(applyPatch(merged.text,i,true).text,f['a.tex'])
 assert.throws(()=>applyPatch('Everything changed',i,true))
})
test('18 · Unsafe TeX operations blocked and ordinary math allowed',()=>{
 for(const op of ['\\input{file}','\\write18{test}','\\directlua{test}','\\openout0=foo','\\csname test\\endcsname'])assert.equal(unsafeTex(op),true,op)
 assert.equal(unsafeTex('A \\textbf{result} with \\(x+y\\).'),false)
})
test('19 · PDF ligatures, hyphenated words and TeX commands normalize correctly',()=>{
 assert.equal(normalized('\\mbox{\\textbf{84.6\\% accuracy}}'),'846%accuracy')
 assert.equal(normalized('Efﬁ-cient'),'efficient')
 const hit=findSourceText({'a.tex':'Text\nAn efficient solution.\nOther'},'efﬁ-cient',{file:'a.tex',line:3})
 assert.equal(hit.line,2)
})
