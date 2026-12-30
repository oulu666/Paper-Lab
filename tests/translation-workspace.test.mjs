import {test} from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {setImmediate as nextTurn} from 'node:timers/promises'

const app=path.resolve(process.env.PAPERLAB_TEST_APP||fileURLToPath(new URL('../',import.meta.url)))
const {Workspace}=await import(pathToFileURL(path.join(app,'desktop/workspace.mjs')))
const {digest}=await import(pathToFileURL(path.join(app,'desktop/io.mjs')))
const chapter='sections/方法.tex'
const phrase='The method is stable.'
const translated='该方法很稳定。'
const body='\\section{Method}\n示例 🌏 '+phrase+' Again: '+phrase+'\nEnd of the section.\n'
const main='\\documentclass{article}\n\\begin{document}\n'+phrase+'\n\\input{sections/方法}\n\\end{document}\n'
const encoded=text=>Buffer.from('\uFEFF'+text.replaceAll('\n','\r\n'))
const response=(translation=translated)=>({summary:'',items:[],translation,resolvedModel:'gpt-synthetic'})
const request=(selection,extra={})=>({type:'translation',provider:'gpt',model:'gpt-synthetic',targetLanguage:'zh',selection,...extra})
const find=(w,id)=>w.p.jobs.find(job=>job.id===id)
const apply=(w,id,expected=w.p.files[chapter])=>w.revise({action:'applyTranslation',id,expected})
const undo=(w,id)=>w.revise({action:'undo',id,expected:w.p.files[chapter]})

function select(text=phrase,src=body,file=chapter){
  const from=src.lastIndexOf(text)
  assert.ok(from>=0,'The fixture must contain the requested selection')
  const line=src.slice(0,from).split('\n').length
  return {kind:'source',file,line,toLine:line+text.split('\n').length-1,from,text}
}

function fixture(t,{section=body,reply=()=>response()}={}){
  const base=fs.realpathSync(os.tmpdir())
  const dir=fs.mkdtempSync(path.join(base,'paperlab-translation-'))
  const clients=[],calls=[]
  t.after(async()=>{
    for(const client of clients)client.close()
    await nextTurn()
    assert.equal(fs.realpathSync(dir),dir)
    assert.equal(path.dirname(dir),base)
    assert.ok(path.basename(dir).startsWith('paperlab-translation-'))
    fs.rmSync(dir,{recursive:true,force:true,maxRetries:3})
  })
  const root=path.join(dir,'manuscript'),file=path.join(root,chapter)
  fs.mkdirSync(path.dirname(file),{recursive:true})
  fs.writeFileSync(file,encoded(section))
  fs.writeFileSync(path.join(root,'main.tex'),main)
  fs.writeFileSync(path.join(root,'other.tex'),main.replace('article','report'))
  function open(){
    const w=new Workspace({
      data:path.join(dir,'state'),res:path.join(dir,'resources'),
      customTools:{codex:'synthetic'},
      runModel:async(snapshot,job,context)=>{
        calls.push(structuredClone(job))
        return reply(job,context)
      }
    })
    w.engine.run=async({entry,files})=>({
      ok:true,bytes:Buffer.from('%PDF-1.4\n%%EOF'),diagnostics:[],sync:[],
      fingerprint:digest(JSON.stringify({entry,files}))
    })
    clients.push(w)
    w.open(root)
    return w
  }
  const w=open()
  function unchanged(){
    assert.deepEqual(fs.readFileSync(file),encoded(section))
    assert.equal(fs.readFileSync(path.join(root,'main.tex'),'utf8'),main)
    assert.equal(w.p.items.length,0)
  }
  return {w,open,root,file,calls,unchanged}
}

async function submit(w,selection=select(),extra={}){
  const id=w.addJob(request(selection,extra))
  await nextTurn()
  const job=find(w,id)
  assert.equal(job.status,'done',job.summary)
  assert.equal(w.running(),0)
  return job
}

test('All seven target languages survive queuing and reopening without automatic review items or writes',async t=>{
  const texts={zh:translated,en:phrase,ja:'この方法は安定している。',ko:'이 방법은 안정적이다.',de:'Die Methode ist stabil.',fr:'La méthode est stable.',es:'El método es estable.'}
  const {w,calls,open,unchanged}=fixture(t,{reply:job=>response(texts[job.targetLanguage])})
  const selection=select()
  const ids=Object.keys(texts).map(targetLanguage=>w.addJob(request(selection,{targetLanguage})))
  await nextTurn()
  assert.equal(w.running(),0)
  assert.equal(calls.length,ids.length)
  const next=open()
  for(const [index,language] of Object.keys(texts).entries()){
    const job=find(next,ids[index])
    assert.equal(job.type,'translation')
    assert.equal(job.status,'done',job.summary)
    assert.equal(job.targetLanguage,language)
    assert.equal(job.translation,texts[language])
    assert.equal(job.selection.text,selection.text)
    assert.equal(job.resolvedModel,'gpt-synthetic')
    assert.deepEqual(job.ids,[])
  }
  assert.equal(next.p.items.length,0)
  assert.equal(fs.existsSync(path.join(w.stateDir,'backups')),false)
  unchanged()
})

test('Explicit replacement changes only the second occurrence, backs up original bytes and undoes after reopening',async t=>{
  const {w,open,file,root,unchanged}=fixture(t)
  const selection=select()
  const job=await submit(w,selection)
  const expected=body.slice(0,selection.from)+translated+body.slice(selection.from+phrase.length)
  unchanged()
  const next=open()
  const {fingerprint}=await next.compile()
  const result=apply(next,job.id)
  assert.equal(result.change.file,chapter)
  assert.equal(result.change.text,expected)
  assert.equal(next.p.files[chapter],expected)
  assert.deepEqual(fs.readFileSync(file),encoded(expected))
  assert.equal(fs.readFileSync(path.join(root,'main.tex'),'utf8'),main)
  assert.equal(result.items.length,1)
  const item=result.items[0]
  assert.equal(item.status,'merged')
  assert.equal(item.jobId,job.id)
  assert.equal(item.start,selection.from)
  assert.equal(item.oldText,phrase)
  assert.equal(item.newText,translated)
  assert.deepEqual(find(next,job.id).ids,[item.id])
  assert.deepEqual(fs.readFileSync(path.join(next.stateDir,'backups',item.log[0].backup,chapter)),encoded(body))
  assert.throws(()=>next.exportPdf(path.join(root,'out.pdf'),fingerprint))
  assert.throws(()=>apply(next,job.id))
  assert.equal(next.p.items.length,1)
  assert.deepEqual(fs.readFileSync(file),encoded(expected))
  const reopened=open()
  const restored=undo(reopened,find(reopened,job.id).ids[0])
  assert.equal(restored.change.text,body)
  assert.deepEqual(fs.readFileSync(file),encoded(body))
  assert.equal(restored.items[0].log.length,2)
  assert.deepEqual(fs.readFileSync(path.join(reopened.stateDir,'backups',restored.items[0].log[1].backup,chapter)),encoded(expected))
  assert.throws(()=>undo(reopened,item.id))
  assert.throws(()=>apply(reopened,job.id))
  assert.deepEqual(find(reopened,job.id).ids,[item.id])
  assert.equal(reopened.p.items.length,1)
  assert.deepEqual(fs.readFileSync(file),encoded(body))
})

test('Multiline translation preserves untouched text at both ends and can be undone',async t=>{
  const selected=phrase+'\nEnd of the section.'
  const output=translated+'\n本节结束。'
  const {w,file}=fixture(t,{reply:()=>response(output)})
  const job=await submit(w,select(selected))
  assert.equal(apply(w,job.id).change.text,body.replace(selected,output))
  assert.deepEqual(fs.readFileSync(file),encoded(body.replace(selected,output)))
  assert.equal(undo(w,find(w,job.id).ids[0]).change.text,body)
  assert.deepEqual(fs.readFileSync(file),encoded(body))
})

test('Invalid selections and languages never start a task, and the exact 6000-character limit is accepted',async t=>{
  const limit='a'.repeat(6000),section='  \n'+limit+'b\n'
  const {w,calls,unchanged}=fixture(t,{section})
  const valid=select(limit,section)
  const bad=[null,undefined,{...valid,text:''},select('  ',section),select(limit+'b',section),
    {...valid,file:'missing.tex'},{...valid,from:undefined},{...valid,from:-1},{...valid,from:valid.from+1},
    {...valid,line:valid.line+1},{...valid,toLine:valid.line+1},
    {...valid,text:'unrelated passage'},{...valid,kind:'box'}]
  for(const selection of bad)assert.throws(()=>w.addJob(request(selection)))
  assert.throws(()=>w.addJob(request(valid,{targetLanguage:'invalid'})))
  assert.equal(calls.length,0)
  assert.equal(w.p.jobs.length,0)
  assert.equal(w.running(),0)
  const job=await submit(w,valid)
  assert.equal(job.selection.text,limit)
  assert.equal(calls[0].selection.text,limit)
  unchanged()
})

test('Translation rejects images, previous threads and reference material before dispatch',async t=>{
  const {w,calls,unchanged}=fixture(t)
  const prior=await submit(w)
  const image='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='
  for(const extra of [{image},{selection:{...select(),imageData:image}},{priorId:prior.id},
    {referenceName:'notes.md',reference:'not selected'},{pdfText:'unselected PDF text'},{dim:'data'}]){
    assert.throws(()=>w.addJob(request(select(),extra)))
  }
  assert.throws(()=>w.addJob({type:'revision',provider:'gpt',priorId:prior.id,prompt:'Reuse translation'}))
  assert.equal(calls.length,1)
  assert.equal(w.p.jobs.length,1)
  assert.equal(fs.existsSync(path.join(w.stateDir,'images')),false)
  unchanged()
})

test('A PDF passage needs its current fingerprint and page, but never a source anchor or replace action',async t=>{
  const {w,calls,open,unchanged}=fixture(t)
  const {fingerprint}=await w.compile()
  const selection={kind:'text',file:'',line:1,text:'Only the rendered passage.',fingerprint,box:{page:1,x:12,y:13,w:90,h:16}}
  for(const invalid of [{fingerprint:''},{fingerprint:'earlier'},{box:{page:0}},{box:undefined}]){
    assert.throws(()=>w.addJob(request({...selection,...invalid})))
  }
  const drafts={[chapter]:body+'New edits.\n'}
  assert.throws(()=>w.addJob(request(selection,{drafts})))
  assert.equal(calls.length,0)
  const job=await submit(w,selection)
  assert.equal(job.selection.file,'')
  assert.equal(job.selection.box.page,1)
  assert.equal(job.selection.text,selection.text)
  assert.equal(job.translation,translated)
  assert.deepEqual(job.ids,[])
  assert.throws(()=>apply(w,job.id))
  const next=open()
  assert.equal(find(next,job.id).translation,translated)
  assert.throws(()=>apply(next,job.id))
  assert.equal(next.p.items.length,0)
  unchanged()
})

test('Translation can read an unsaved selection but must not replace until that draft is saved',async t=>{
  const {w,file,calls,unchanged}=fixture(t)
  const fresh='This edited sentence exists only in the draft.'
  const draft=body.replace('End of the section.',fresh)
  const drafts={[chapter]:draft},selection=select(fresh,draft)
  assert.throws(()=>w.addJob(request(selection)))
  const job=await submit(w,selection,{drafts})
  assert.equal(calls.length,1)
  assert.equal(calls[0].selection.text,fresh)
  assert.throws(()=>apply(w,job.id,draft))
  assert.throws(()=>apply(w,job.id,body))
  assert.deepEqual(find(w,job.id).ids,[])
  unchanged()
  assert.deepEqual(w.save(drafts),[chapter])
  assert.equal(apply(w,job.id).change.text,draft.replace(fresh,translated))
  undo(w,find(w,job.id).ids[0])
  assert.deepEqual(fs.readFileSync(file),encoded(draft))
})

test('New draft edits and external disk changes stop replacement without leaving phantom review items',async t=>{
  const {w,file,unchanged}=fixture(t)
  const job=await submit(w)
  assert.throws(()=>apply(w,job.id,body+'Uncommitted edit.\n'))
  assert.deepEqual(find(w,job.id).ids,[])
  unchanged()
  const external=encoded(body+'Written by another editor.\n')
  fs.writeFileSync(file,external)
  assert.throws(()=>apply(w,job.id))
  assert.deepEqual(fs.readFileSync(file),external)
  assert.equal(w.p.items.length,0)
  assert.deepEqual(find(w,job.id).ids,[])
  const stored=JSON.parse(fs.readFileSync(w.store,'utf8'))
  assert.equal(stored.items.length,0)
  assert.deepEqual(stored.jobs.find(j=>j.id===job.id).ids,[])
})

test('A removed selection cannot be replaced by matching a different identical sentence',async t=>{
  const {w,file}=fixture(t)
  const selection=select(),job=await submit(w,selection)
  const updated=body.slice(0,selection.from)+'Another result.'+body.slice(selection.from+phrase.length)
  w.save({[chapter]:updated})
  assert.throws(()=>apply(w,job.id))
  assert.deepEqual(fs.readFileSync(file),encoded(updated))
  assert.deepEqual(find(w,job.id).ids,[])
  assert.equal(w.p.items.length,0)
})

test('Changing main documents cannot reuse a translation even when both refer to the same chapter',async t=>{
  const {w,unchanged}=fixture(t)
  const job=await submit(w)
  w.setSettings({entry:'other.tex'})
  assert.throws(()=>apply(w,job.id))
  assert.deepEqual(find(w,job.id).ids,[])
  unchanged()
})

test('Provider failure leaves no applicable result and the next translation still completes',async t=>{
  let attempt=0
  const {w,open,unchanged}=fixture(t,{reply:()=>{
    if(++attempt===1)throw Error('Synthetic task failed')
    return response()
  }})
  const id=w.addJob(request(select()))
  await nextTurn()
  assert.equal(find(w,id).status,'failed')
  assert.throws(()=>apply(w,id))
  const job=await submit(w)
  assert.equal(job.translation,translated)
  assert.equal(find(open(),id).status,'failed')
  unchanged()
})

test('Cancelling running and queued translations discards late results and never submits the queued request',async t=>{
  let release
  const hold=new Promise(resolve=>{release=resolve})
  const {w,calls,open,unchanged}=fixture(t,{reply:async()=>{
    await hold
    return response()
  }})
  const ids=Array.from({length:5},()=>w.addJob(request(select())))
  const running=ids[0],queued=ids[4]
  try{
    assert.equal(find(w,running).status,'running')
    assert.equal(find(w,queued).status,'queued')
    assert.throws(()=>apply(w,running))
    for(const id of [running,queued])w.jobAction({action:'cancel',id})
  }finally{release()}
  await nextTurn()
  assert.equal(w.running(),0)
  assert.equal(calls.length,4)
  assert.ok(calls.every(call=>call.id!==queued))
  const next=open()
  for(const id of [running,queued]){
    const job=find(next,id)
    assert.equal(job.status,'cancelled')
    assert.ok(!job.translation)
    assert.throws(()=>apply(next,id))
  }
  assert.equal(next.p.jobs.filter(j=>j.status==='done').length,3)
  unchanged()
})

test('An identical translation or unsupported TeX command can never change the manuscript',async t=>{
  const {w,unchanged}=fixture(t,{reply:job=>response(job.targetLanguage==='en'?phrase:'\\includegraphics{figure.pdf}')})
  for(const targetLanguage of ['en','zh']){
    const id=w.addJob(request(select(),{targetLanguage}))
    await nextTurn()
    assert.throws(()=>apply(w,id))
    assert.equal(find(w,id).ids?.length||0,0)
    unchanged()
  }
})

test('Undo refuses to erase manual work that changed the translated passage',async t=>{
  const {w,file}=fixture(t)
  const job=await submit(w)
  const {change}=apply(w,job.id)
  const itemId=find(w,job.id).ids[0]
  const manual=change.text.replace(translated,'作者已手动重写这一句。')
  w.save({[chapter]:manual})
  assert.throws(()=>undo(w,itemId))
  assert.deepEqual(fs.readFileSync(file),encoded(manual))
  assert.equal(w.p.items.find(i=>i.id===itemId).status,'merged')
})

test('A failed write leaves the translation available for a single retry with no phantom merge',async t=>{
  const {w,file,unchanged}=fixture(t)
  const job=await submit(w)
  const rename=fs.renameSync
  const blocked=t.mock.method(fs,'renameSync',(from,to)=>{
    if(path.resolve(to)===file)throw Error('Synthetic write failure')
    return rename(from,to)
  })
  try{assert.throws(()=>apply(w,job.id),/Synthetic write failure/)}
  finally{blocked.mock.restore()}
  unchanged()
  assert.deepEqual(find(w,job.id).ids,[])
  assert.equal(find(w,job.id).translation,translated)
  const result=apply(w,job.id)
  assert.equal(result.items.length,1)
  assert.deepEqual(find(w,job.id).ids,[result.items[0].id])
  assert.deepEqual(fs.readFileSync(file),encoded(result.change.text))
})

test('Two translations of one passage cannot overwrite each other or another occurrence',async t=>{
  const {w,file}=fixture(t,{reply:job=>response(job.targetLanguage==='zh'?translated:'Die Methode ist stabil.')})
  const first=w.addJob(request(select()))
  const second=w.addJob(request(select(),{targetLanguage:'de'}))
  await nextTurn()
  assert.equal(find(w,second).translation,'Die Methode ist stabil.')
  const applied=apply(w,first)
  assert.throws(()=>apply(w,second))
  assert.deepEqual(fs.readFileSync(file),encoded(applied.change.text))
  assert.equal(w.p.items.length,1)
  assert.deepEqual(find(w,second).ids,[])
  assert.deepEqual(find(w,first).ids,[applied.items[0].id])
})

test('Replacing translated TeX preserves the restored formula, citation, number and adjacent paragraphs',async t=>{
  const selected='The error at $x_1$ is 12\\%~\\cite{demo}.'
  const output='在 $x_1$ 处的误差为 12\\%~\\cite{demo}。'
  const section=body+selected+'\nNext paragraph.\n'
  const {w,file}=fixture(t,{section,reply:()=>response(output)})
  const job=await submit(w,select(selected,section))
  const result=apply(w,job.id)
  assert.equal(result.items[0].newText,output)
  assert.deepEqual(fs.readFileSync(file),encoded(section.replace(selected,output)))
  undo(w,result.items[0].id)
  const id=result.items[0].id
  for(const altered of [output.replace('12','21'),output.replace('demo','other'),output.replace('x_1','x_2')]){
    w.revise({id,action:'edit',value:altered})
    assert.throws(()=>w.revise({id,action:'merge',expected:section}))
    assert.deepEqual(fs.readFileSync(file),encoded(section))
  }
  w.revise({id,action:'edit',value:output})
  assert.equal(w.revise({id,action:'merge',expected:section}).change.text,section.replace(selected,output))
  undo(w,id)
  assert.deepEqual(fs.readFileSync(file),encoded(section))
})

test('A translation follows its selected file across editor changes, including .ltx, .txt and .md',async t=>{
  const {w,file,root}=fixture(t)
  const selected='An independent note.'
  const original='Heading\n'+selected+'\n'
  const names=['appendix.ltx','notes.txt','draft.md']
  for(const name of names)w.addFile(name)
  w.save(Object.fromEntries(names.map(name=>[name,original])))
  for(const name of names){
    const selection=select(selected,original,name)
    delete selection.toLine
    const job=await submit(w,selection)
    const other=names.find(n=>n!==name)
    const otherText='Unrelated file edited since translation.\n'
    w.save({[other]:otherText})
    const result=apply(w,job.id,w.p.files[name])
    assert.equal(result.change.file,name)
    assert.equal(fs.readFileSync(path.join(root,name),'utf8'),original.replace(selected,translated))
    assert.equal(fs.readFileSync(path.join(root,other),'utf8'),otherText)
    assert.deepEqual(fs.readFileSync(file),encoded(body))
    const [itemId]=find(w,job.id).ids
    assert.equal(result.items.find(item=>item.id===itemId).file,name)
    w.revise({id:itemId,action:'undo',expected:w.p.files[name]})
    assert.equal(fs.readFileSync(path.join(root,name),'utf8'),original)
    w.save({[other]:original})
  }
})

test('Explicit selections in data, bibliography and style files never reach the translation provider',t=>{
  const {w,calls,unchanged}=fixture(t)
  const files={'results.csv':'score\n','notes.tsv':'study\n','library.bib':'author\n','style.sty':'package\n'}
  for(const name of Object.keys(files))w.addFile(name)
  w.save(files)
  for(const [file,source] of Object.entries(files)){
    const selection=select(source.trim(),source,file)
    assert.throws(()=>w.addJob(request(selection)))
  }
  assert.equal(w.p.jobs.length,0)
  assert.equal(calls.length,0)
  unchanged()
})

test('A new source version invalidates the earlier translation even if its selected offsets still match',async t=>{
  const {w,file,open}=fixture(t)
  const job=await submit(w)
  const newer=body+'Author comment added after the selection.\n'
  w.save({[chapter]:newer})
  const next=open()
  assert.throws(()=>apply(next,job.id))
  assert.deepEqual(fs.readFileSync(file),encoded(newer))
  assert.equal(next.p.items.length,0)
  assert.deepEqual(find(next,job.id).ids,[])
})

test('Words selected inside a citation key or math formula remain read-only even when they look like prose',async t=>{
  const section='See \\cite{StableMethod} and $formula$.\n'
  const {w,unchanged}=fixture(t,{section})
  for(const text of ['StableMethod','formula']){
    const job=await submit(w,select(text,section))
    assert.throws(()=>apply(w,job.id))
    assert.deepEqual(find(w,job.id).ids,[])
    unchanged()
  }
})

test('An empty result fails and suggestions embedded alongside a translation never enter review',async t=>{
  const {w,unchanged}=fixture(t,{reply:job=>job.targetLanguage==='en'?response('  \n '):{
    ...response(),items:[{file:'main.tex',line:3,oldText:phrase,newText:'Unrequested edit'}]
  }})
  const bad=w.addJob(request(select(),{targetLanguage:'en'}))
  await nextTurn()
  assert.equal(find(w,bad).status,'failed')
  assert.throws(()=>apply(w,bad))
  const valid=await submit(w)
  assert.equal(valid.translation,translated)
  assert.deepEqual(valid.ids,[])
  unchanged()
})
