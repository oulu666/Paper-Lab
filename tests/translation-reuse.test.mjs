import {test} from 'node:test'
import assert from 'node:assert/strict'
import {loadModule} from './support.mjs'

const {reusableTranslation}=await loadModule('core/translationReuse.mjs')
const {protectTex}=await loadModule('core/translationTex.mjs')
const source={kind:'source',file:'chapters/text.tex',line:3,from:41,text:'The result is stable.'}
const query={selection:source,entry:'main.tex',targetLanguage:'zh',provider:'gpt',model:'gpt-fixture',
  effort:'low',quick:true,sourceDigest:'current-file'}
const record=(overrides={})=>({
  ...query,id:'done',type:'translation',translationVersion:1,status:'done',created:100,
  archived:false,ids:[],translation:'结果稳定。',...overrides
})
const task=(status,created=120,overrides={})=>record({id:status,status,created,ids:undefined,translation:undefined,...overrides})
const match=(jobs,q=query)=>reusableTranslation(jobs,q)

test('Translation reuse · shares an exact job by reference without editing or reordering project history',()=>{
  const wanted=structuredClone(query)
  const saved=record({selection:{...source,toLine:3},resolvedModel:query.model})
  const jobs=[record({id:'old',created:20}),saved]
  const before=structuredClone({jobs,wanted})
  for(const job of jobs){
    Object.freeze(job.selection);Object.freeze(job.ids);Object.freeze(job)
  }
  Object.freeze(jobs);Object.freeze(wanted.selection);Object.freeze(wanted)
  assert.equal(match(jobs,wanted),saved)
  assert.equal(match(jobs,wanted),saved)
  assert.deepEqual({jobs,wanted},before)
})

test('Translation reuse · active tasks outrank completed results and need no translation yet',()=>{
  const recent=record({created:900})
  const queued=task('queued',1),running=task('running',2)
  assert.equal(match([queued,recent]),queued)
  assert.equal(match([recent,running]),running)
  assert.equal(match([running,recent,queued]),running)
  assert.equal(match([recent,{...running,archived:true},{...queued,quick:false}]),recent)
  assert.equal(match([recent,task('cancelled'),task('failed')]),recent)
})

test('Translation reuse · newest valid completion wins, with stable ties and corrupt records skipped',()=>{
  const newer=record({id:'newer',created:300})
  const equalTime=record({id:'tie',created:300})
  const older=record({id:'older',created:200})
  const broken=record({id:'broken',created:500,translation:' \t'})
  assert.equal(match([newer,older,broken]),newer)
  assert.equal(match([newer,equalTime,older,broken]),equalTime)
  assert.equal(match([older,broken,task('running',400,{targetLanguage:'ja'})]),older)
})

test('Translation reuse · task type, version, speed mode, effort, provider, target and entry are all mandatory boundaries',()=>{
  for(const change of [
    {type:'revision'},{type:'proof'},{translationVersion:undefined},{translationVersion:0},{translationVersion:2},
    {translationVersion:'1'},{quick:undefined},{quick:false},{quick:1},{effort:'medium'},
    {provider:'codex'},{targetLanguage:'en'},{entry:'other.tex'}
  ]){
    assert.equal(match([record(change)]),undefined,JSON.stringify(change))
    assert.equal(match([task('running',120,change)]),undefined,JSON.stringify(change))
  }
  const standard=record({quick:false})
  assert.equal(match([standard],{...query,quick:false}),standard)
  assert.equal(match([standard],{...query,quick:undefined}),standard)
})

test('Translation reuse · never guess an implicit model or accept a conflicting model report',()=>{
  for(const provider of ['gpt','codex','agy','ollama']){
    const requested={...query,provider}
    for(const resolvedModel of [undefined,'',requested.model]){
      const job=record({provider,resolvedModel})
      assert.equal(match([job],requested),job)
    }
    for(const change of [
      {model:'other'},{model:'',resolvedModel:requested.model},{model:'other',resolvedModel:requested.model},
      {resolvedModel:'different'},{resolvedModel:123},{resolvedModel:' '}
    ])assert.equal(match([record({provider,...change})],requested),undefined)
    for(const model of [undefined,'','   ',null]){
      const q={...requested,model}
      assert.equal(match([record({provider,model,resolvedModel:requested.model})],q),undefined)
      assert.equal(match([task('queued',100,{provider,model})],q),undefined)
    }
  }
})

test('Translation reuse · original text, UTF-16 position, selected file and whole-file digest must match exactly',()=>{
  for(const change of [
    {file:'other.tex'},{line:4},{from:42},{text:source.text+' '},{text:source.text+'\n'},
    {text:source.text.toUpperCase()},{kind:'text'},{kind:'box'}
  ])assert.equal(match([record({selection:{...source,...change}})]),undefined)
  for(const sourceDigest of [undefined,'','  ',null,'changed-file']){
    assert.equal(match([record({sourceDigest})]),undefined)
    assert.equal(match([record()],{...query,sourceDigest}),undefined)
    if(sourceDigest!=='changed-file')assert.equal(match([record({sourceDigest})],{...query,sourceDigest}),undefined)
  }
  const a={...source,text:'Café $x$ costs 10.'},b={...source,text:'Café $y$ costs 12.'}
  assert.equal(protectTex(a.text).masked,protectTex(b.text).masked)
  const job=record({selection:a,translation:'咖啡 $x$ 价格为 10。'})
  assert.equal(match([job],{...query,selection:a}),job)
  assert.equal(match([job],{...query,selection:b}),undefined)
  assert.equal(match([job],{...query,selection:{...a,text:a.text.normalize('NFD')}}),undefined)
})

test('Translation reuse · unanchored PDF selections require the same build, page and verbatim passage',()=>{
  const selection={kind:'text',file:'',line:1,text:source.text,fingerprint:'current-build',box:{page:4}}
  const q={...query,selection,sourceDigest:undefined}
  const job=record(q)
  assert.equal(match([job],q),job)
  assert.equal(match([job],{...q,selection:{...selection,box:{page:4,x:12,y:88}}}),job)
  assert.equal(match([job],query),undefined)
  assert.equal(match([record()],q),undefined)
  for(const change of [{fingerprint:'new-build'},{box:{page:5}},{text:source.text+'!'}]){
    const updated={...selection,...change}
    assert.equal(match([job],{...q,selection:updated}),undefined)
    assert.equal(match([task('running',100,{selection:updated})],q),undefined)
  }
  for(const change of [{box:null},{box:{page:0}},{box:{page:1.5}},{fingerprint:''},{fingerprint:undefined}]){
    const invalid={...q,selection:{...selection,...change}}
    assert.equal(match([record(invalid)],invalid),undefined)
  }
})

test('Translation reuse · applied or undone translations, archived jobs, failures and malformed results are unusable',()=>{
  for(const bad of [
    null,undefined,{},record({id:''}),record({archived:true}),record({created:'soon'}),record({created:NaN}),record({ids:['merged-or-undone']}),
    record({ids:'wrong'}),record({ids:{length:0}}),record({ids:null}),record({selection:null}),
    record({status:'failed'}),record({status:'cancelled'}),record({status:'unknown'}),
    task('running',10,{ids:['changed']}),task('queued',12,{archived:true})
  ])assert.equal(match([bad]),undefined)
  for(const translation of [undefined,null,false,{},[],1,'',' \n','...','译\u0000文','译\ud800文','```json','译'.repeat(30001)]){
    assert.equal(match([record({translation})]),undefined)
  }
})

test('Translation reuse · restored TeX must preserve equations, references, numeric values and formatting commands',()=>{
  const selection={...source,text:'The error $e_i$ is 10\\% in \\textbf{our study}~\\cite{paper}.'}
  const translation='误差 $e_i$ 为 10\\%，见 \\textbf{我们的研究}~\\cite{paper}。'
  const q={...query,selection}
  const safe=record({selection,translation})
  assert.equal(match([safe],q),safe)
  for(const changed of [
    translation.replace('10','12'),translation.replace('e_i','e_j'),translation.replace('paper','other'),
    translation.replace('textbf','emph'),translation.replace('$e_i$','[[PL1]]'),translation+' \\input{notes}',
    translation.replace('~',''),translation+' $unfinished'
  ]){
    const corrupt=record({selection,translation:changed,created:200})
    assert.equal(match([corrupt],q),undefined,changed)
    assert.equal(match([safe,corrupt],q),safe)
  }
})

test('Translation reuse · plain text and Markdown keep literal punctuation and exact selection-edge spacing',()=>{
  for(const file of ['draft.txt','notes.md']){
    const selection={...source,file,text:'  A literal 10% and an unfinished $ in text.\n'}
    const q={...query,selection}
    const job=record({selection,translation:'  原样保留 10% 和美元符号 $。\n'})
    assert.equal(match([job],q),job)
    assert.equal(match([{...job,translation:job.translation.trim()}],q),undefined)
  }
})

test('Translation reuse · malformed queries are rejected even if a damaged job repeats the same fields',()=>{
  assert.equal(reusableTranslation(null,query),undefined)
  assert.equal(reusableTranslation([record()],undefined),undefined)
  for(const change of [{provider:'local'},{targetLanguage:'unknown'},{effort:''},{entry:' '},{selection:null}]){
    assert.equal(match([record(change)],{...query,...change}),undefined)
  }
  for(const change of [
    {file:'table.csv'},{kind:'box'},{from:-1},{from:0.5},{line:0},{line:1.5},{toLine:80},
    {text:''},{text:'  '},{text:'Malformed \ud800'},{text:'x'.repeat(6001)}
  ]){
    const selection={...source,...change}
    assert.equal(match([record({selection})],{...query,selection}),undefined)
  }
})

test('Translation reuse · valid dense TeX counts protected markers separately from translated prose',()=>{
  const selection={...source,text:'x1'.repeat(3000)}
  const translation='值1'.repeat(3000)
  assert.equal(selection.text.length,6000)
  assert.ok(protectTex(translation).masked.length>24000)
  const job=record({selection,translation})
  assert.equal(match([job],{...query,selection}),job)
  assert.equal(match([{...job,translation:translation.slice(0,-2)}],{...query,selection}),undefined)
})

test('Translation reuse · equivalent line endings stay anchored without inviting text from the next line',()=>{
  const selection={...source,text:'First\nSecond\n',toLine:4}
  const job=record({selection,translation:'第一行\n第二行\n'})
  assert.equal(match([job],{...query,selection:{...selection,toLine:5}}),job)
  assert.equal(match([job],{...query,selection:{...selection,toLine:6}}),undefined)
  assert.equal(match([{...job,selection:{...selection,toLine:7}}],{...query,selection}),undefined)
})
