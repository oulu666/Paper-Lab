import {test} from 'node:test'
import assert from 'node:assert/strict'
import {loadModule,makeSnapshot} from './support.mjs'

const {modelContext,modelRun,validateReply,cliPlan}=await loadModule('desktop/providers.mjs')
const {manuscriptScope,dataSampleFiles}=await loadModule('core/dataScope.mjs')
const {defaultGPT}=await loadModule('core/guides.mjs')
const revision={type:'revision',provider:'gpt',prompt:'Review the wording.'}
const proof=dim=>({type:'proof',dim,provider:'gpt'})
const source=(text,from,line=1)=>({kind:'source',file:'main.tex',text,from,line})
const reply=(snap,job,...items)=>validateReply({summary:'Review',items},snap,job)
const change=(oldText,line=1,file='main.tex')=>({file,line,oldText,newText:'Changed'})

test('Scope · send only the exact UTF-16 selection and anchor a repeated word at its selected occurrence',()=>{
  const raw='SECRET_BEFORE\n📃 model SECRET_LEFT model SECRET_RIGHT\nSECRET_AFTER'
  const snap=makeSnapshot(raw,{'counts.csv':'SECRET_DATA','other.tex':'SECRET_DRAFT'},{sendData:true,glossary:'SECRET_GLOSSARY'})
  snap.build={ok:true,diagnostics:[{file:snap.entry,line:2,message:'SECRET_LOG'}]}
  const from=raw.lastIndexOf('model')
  const job={...revision,selection:source('model',from,2),previous:'SECRET_HISTORY',pdfText:'SECRET_PDF',reference:'SECRET_REFERENCE'}
  const {prompt}=modelContext(snap,job)
  assert.match(prompt,/2\|model/)
  assert.doesNotMatch(prompt,/SECRET_|counts\.csv|other\.tex/)
  const response=reply(snap,job,change('model',2),change('SECRET_RIGHT',2),change('model SECRET_RIGHT',2),change('SECRET_DRAFT',1,'other.tex'))
  assert.deepEqual(response.items.map(i=>i.start),[from])
  assert.match(modelContext(snap,{...job,priorId:'deliberate-reply'}).prompt,/SECRET_HISTORY/)
})

test('Scope · reject stale, missing, invalid and ambiguous selections before contacting a provider',async t=>{
  let calls=0
  t.mock.method(globalThis,'fetch',async()=>{calls++;throw Error('Unexpected request')})
  const snap=makeSnapshot('study study\nAnother line.',{'draft.tex':'study','data.csv':'study'})
  for(const selection of [
    source('study',2),source('obsolete',0),source('study'),source('study',0,2),source('',0),source('study',0,0),
    {...source('study',0),file:'draft.tex'},{...source('study',0),file:'data.csv'},
    {...source('study',0),file:'missing.tex'},{...source('study',0),toLine:2},
    {kind:'box',line:900,file:'main.tex'},{kind:'other',file:'main.tex',line:1},false
  ]){
    const job={...revision,provider:'ollama',selection}
    await assert.rejects(()=>modelRun(snap,job,{signal:new AbortController().signal,stage:()=>{}}),/选区/)
  }
  assert.equal(calls,0)
  for(const entry of [undefined,'missing.tex','data.csv','../main.tex'])assert.throws(()=>modelContext({...snap,entry},revision),/主文档/)
})

test('Scope · PDF text with ligatures, TeX and wraps sends just the matched span. Box edits stop at the last mapped line',()=>{
  const raw='SECRET_TOP\nSECRET_LEFT An \\emph{efficient}\nsolution at 82\\%. SECRET_RIGHT\nBox\nCaption % SECRET_NOTE\nSECRET_BOTTOM'
  const snap=makeSnapshot(raw)
  const job={...revision,selection:{file:snap.entry,kind:'text',line:2,text:'An efﬁcient solution at 82%'}}
  const {prompt}=modelContext(snap,job)
  assert.match(prompt,/2\|An \\emph\{efficient\}\n3\|solution at 82\\%/)
  assert.doesNotMatch(prompt,/SECRET_/)
  assert.equal(reply(snap,job,change('efficient',2),change('SECRET_LEFT',2)).items.length,1)
  const box={...revision,selection:{kind:'box',line:4,toLine:5,file:snap.entry}}
  const selected=modelContext(snap,box).prompt
  assert.match(selected,/4\|Box\n5\|Caption/)
  assert.doesNotMatch(selected,/SECRET_|solution/)
  assert.deepEqual(reply(snap,box,change('Caption',5),change('Caption % SECRET_NOTE',5),change('Box\nCaption',4),change('SECRET_BOTTOM',6)).items.map(i=>i.line),[5,4])
  assert.throws(()=>modelContext(snap,{...job,selection:{...job.selection,text:'outdated'}}),/选区/)
})

test('Scope · the active entry, included chapters and imports share one document boundary',()=>{
  const snap=makeSnapshot('ROOT_SECRET',{
    'paper/main.tex':'\\includeonly{one}\n\\include{one}\\include{two}\n\\input{body.ltx}\n% \\input{hidden}\n\\begin{verbatim}\\input{hidden}\\end{verbatim}\n\\iffalse \\input{hidden}\\fi\n\\end{document}\n\\input{tail} TAIL_SECRET',
    'paper/one.tex':'CHAPTER_VISIBLE\\input{main.tex}','paper/two.tex':'CHAPTER_SECRET',
    'paper/body.ltx':'BODY_VISIBLE 80\\% % COMMENT_SECRET','paper/hidden.tex':'HIDDEN_SECRET','paper/tail.tex':'END_SECRET',
    'paper/other.tex':'UNRELATED_SECRET'
  })
  snap.entry='paper/main.tex'
  const {sources}=manuscriptScope(snap.files,snap.entry)
  assert.deepEqual([...sources.keys()],['paper/main.tex','paper/one.tex','paper/body.ltx'])
  const {prompt}=modelContext(snap,revision)
  assert.match(prompt,/BODY_VISIBLE 80\\%/);assert.match(prompt,/CHAPTER_VISIBLE/)
  assert.doesNotMatch(prompt,/_SECRET/)
  const res=reply(snap,revision,change('BODY_VISIBLE',1,'paper/body.ltx'),change('COMMENT_SECRET',1,'paper/body.ltx'),change('ROOT_SECRET'),change('CHAPTER_SECRET',1,'paper/two.tex'),change('TAIL_SECRET',7,snap.entry))
  assert.deepEqual(res.items.map(i=>i.oldText),['BODY_VISIBLE'])
})

test('Scope · sample preview follows transport consent, dimension, file limits and project boundaries',()=>{
  const snap=makeSnapshot('Outer',{
    'paper/main.tex':'Current','paper/other/main.tex':'Other manuscript','paper/other/eval.csv':'OUTSIDE',
    'elsewhere.tsv':'OUTSIDE','paper/data/credentials.csv':'RESTRICTED','paper/private/model.csv':'RESTRICTED',
    'paper/data/summary.csv':'name,email\nA,foo@example.org','paper/clients.tsv':'姓名\t手机号\n甲\t1234',
    'paper/raw.tsv':'id\tvalue\n1\tcontact@example.org','paper/data/a.tsv':'DATA_A\t2\t3',
    'paper/b.csv':'DATA_B\n'+('7'.repeat(5000))+'BEYOND_LIMIT','paper/c.csv':'DATA_C','paper/e.csv':'DATA_E',
    'paper/f.csv':'DATA_F'
  })
  snap.entry='paper/main.tex'
  const expected=['paper/b.csv','paper/c.csv','paper/data/a.tsv','paper/e.csv']
  assert.deepEqual(dataSampleFiles(snap.files,snap.entry),expected)
  for(const consent of [false,undefined,'false',1]){
    snap.settings.sendData=consent
    assert.doesNotMatch(modelContext(snap,proof('data')).prompt,/DATA_[ABCEF]/)
  }
  snap.settings.sendData=true
  for(const job of [revision,proof('data'),{...revision,provider:'ollama'}]){
    const {prompt}=modelContext(snap,job)
    for(const file of expected)assert.ok(prompt.includes(file))
    assert.doesNotMatch(prompt,/DATA_F|OUTSIDE|RESTRICTED|BEYOND_LIMIT|@example|手机号/)
  }
  for(const dim of ['terms','logic','cite','layout','blind'])assert.doesNotMatch(modelContext(snap,proof(dim)).prompt,/DATA_[ABCEF]/)
})

test('Scope · bibliography review sends cited public fields from linked libraries only',()=>{
  const snap=makeSnapshot('\\citep[see]{a, b} \\nocite{*}\n\\bibliography{refs}\n\\addbibresource[location=local]{lib/b.bib}',{
    'refs.bib':'@article{a,\n title={{Paper, A}}, author="Alpha, One",\n file={C:/private/MANAGER_SECRET.pdf},note={NOTES_SECRET}, year={2023}}\n@misc{unused,title={UNUSED_SECRET}}\n',
    'lib/b.bib':'@book(b, title="Visible Book", abstract={ABSTRACT_SECRET}, author={B})',
    'extra.bib':'@book{a,title={UNLINKED_SECRET}}'
  })
  const job=proof('cite')
  const {prompt}=modelContext(snap,job)
  for(const marker of ['Paper, A','Alpha, One','Visible Book','2023'])assert.ok(prompt.includes(marker),marker)
  assert.doesNotMatch(prompt,/_SECRET|C:\/private/)
  for(const task of [revision,proof('terms')])assert.doesNotMatch(modelContext(snap,task).prompt,/Paper, A|Visible Book/)
  const res=reply(snap,job,change('Paper, A',2,'refs.bib'),change('UNUSED_SECRET',4,'refs.bib'),change('NOTES_SECRET',3,'refs.bib'),change('UNLINKED_SECRET',1,'extra.bib'))
  assert.deepEqual(res.items.map(i=>i.oldText),['Paper, A'])
})

test('Scope · the layout reviewer receives locations and measured overflow, never raw compiler paths or other projects',()=>{
  const snap=makeSnapshot('Body',{'inactive.tex':'Elsewhere'})
  snap.build={ok:true,diagnostics:[
    {file:'main.tex',line:1,type:'hbox',message:'Overfull 3.14 pt C:/PERSONAL_PATH',raw:'RAW_LOG'},
    {file:'inactive.tex',line:1,type:'vbox',message:'Other 12.57 pt'}
  ]}
  const data={reference:'AUTHOR_REFERENCE',referenceName:'LOCAL_FILE',pdfText:'RENDERED_TEXT'}
  const {prompt}=modelContext(snap,{...proof('layout'),...data})
  assert.match(prompt,/3\.14 pt/);assert.match(prompt,/AUTHOR_REFERENCE/);assert.match(prompt,/RENDERED_TEXT/)
  assert.doesNotMatch(prompt,/LOCAL_FILE|PERSONAL_PATH|RAW_LOG|inactive\.tex|12\.57/)
  assert.doesNotMatch(modelContext(snap,{...revision,...data}).prompt,/3\.14|RENDERED_TEXT|AUTHOR_REFERENCE/)
  snap.build.stale=true
  assert.doesNotMatch(modelContext(snap,{...proof('layout'),...data}).prompt,/3\.14|RENDERED_TEXT/)
})

test('Scope · the exact clipped source sets the import boundary, including on a single long line',()=>{
  const snap=makeSnapshot('VISIBLE_START '+('x'.repeat(270000))+' INVISIBLE_END')
  for(const provider of ['gpt','ollama']){
    const job={...revision,provider}
    const {prompt,truncated}=modelContext(snap,job)
    assert.equal(truncated,true)
    assert.match(prompt,/VISIBLE_START/);assert.doesNotMatch(prompt,/INVISIBLE_END/)
    assert.deepEqual(reply(snap,job,change('VISIBLE_START'),change('INVISIBLE_END')).items.map(i=>i.oldText),['VISIBLE_START'])
  }
})

test('Scope · English feedback preserves the manuscript language and all GPT CLI safeguards',()=>{
  const snap=makeSnapshot('原文句子。')
  for(const task of [revision,proof('terms')]){
    const job={...task,locale:'en'}
    const {prompt}=modelContext(snap,job)
    assert.match(prompt,/Write summary, title and why in English/)
    assert.match(prompt,/Keep newText in the original language/)
    assert.match(prompt,/原文句子。/)
    assert.doesNotMatch(prompt,/中文概述|中文标题|中文理由/)
    assert.match(reply(snap,job,change('wrong')).summary,/1 suggestion was skipped/)
    assert.match(modelContext(snap,task).prompt,/中文标题/)
  }
  const {args}=cliPlan('gpt',{prompt:'Synthetic'})
  assert.equal(args[args.indexOf('--model')+1],defaultGPT)
  for(const token of ['--ephemeral','--no-subagents','--no-read-memories','--sandbox read-only','--web-search disabled','--disable apps','--disable shell_tool','--disable unified_exec','--disable computer_use']){
    assert.ok(args.join(' ').includes(token),token)
  }
})

test('Scope · ignore an orphaned image or disabled image setting even when a model accepts vision',async t=>{
  const snap=makeSnapshot('Example')
  const messages=[]
  t.mock.method(globalThis,'fetch',async(url,opts)=>{
    if(url.endsWith('/tags'))return Response.json({models:[{name:'fixture'}]})
    if(url.endsWith('/show'))return Response.json({capabilities:['vision']})
    assert.ok(url.endsWith('/chat'))
    messages.push(JSON.parse(opts.body).messages[0])
    return Response.json({message:{content:JSON.stringify({summary:'Done',items:[]})}})
  })
  const job={...revision,provider:'ollama',image:'data:image/png;base64,QUJD'}
  const run=()=>modelRun(snap,job,{signal:new AbortController().signal,stage:()=>{}})
  await run()
  job.selection=source('Example',0)
  snap.settings.sendImage=false
  await run()
  snap.settings.sendImage=true
  await run()
  assert.deepEqual(messages.map(m=>m.images),[undefined,undefined,['QUJD']])
})

test('Scope · nested disabled content, example commands and archived data cannot add attachments',()=>{
  const sourceText='\\iffalse\n\\iftrue keep hidden\\fi\n\\input{old}\n\\else Active branch\\fi\n'+
    '\\iftrue Second active branch\\else \\input{old}\\fi\n'+
    '\\begin{verbatim}\\cite{sample}\\end{verbatim}\n\\bibliography{refs}'
  const snap=makeSnapshot(sourceText,{
    'old.tex':'OTHER_SOURCE','archive/results.csv':'OTHER_DATA','data/tokens.csv':'TOKEN_SECRET',
    'refs.bib':'@article{sample,title={EXAMPLE_BIB}}'
  },{sendData:true})
  const {prompt}=modelContext(snap,proof('cite'))
  assert.match(prompt,/Active branch/);assert.match(prompt,/Second active branch/)
  assert.doesNotMatch(prompt,/keep hidden|OTHER_SOURCE|EXAMPLE_BIB/)
  assert.deepEqual(dataSampleFiles(snap.files,snap.entry),[])
})

test('Scope · remote-marked models and raw service errors cannot leak through the local-only transport',async t=>{
  const snap=makeSnapshot('Example')
  const calls=[]
  t.mock.method(globalThis,'fetch',async url=>{
    calls.push(url)
    if(url.endsWith('/tags'))return Response.json({models:[
      {name:'hosted:CLOUD'},{name:'proxy',remote_host:'not-local'},{name:'remote',remote_model:'other'},{name:'fixture'}
    ]})
    return new Response('PRIVATE_ECHO',{status:503})
  })
  const run=model=>modelRun(snap,{...revision,locale:'en',provider:'ollama',model},{signal:new AbortController().signal,stage:()=>{}})
  for(const name of ['hosted:CLOUD','proxy','remote'])await assert.rejects(()=>run(name),/installed local model/)
  assert.ok(calls.every(url=>url.endsWith('/tags')))
  await assert.rejects(()=>run('fixture'),error=>/HTTP 503/.test(error.message)&&!error.message.includes('PRIVATE_ECHO'))
})

test('Scope · another manuscript can share a data directory without donating its tables',()=>{
  const snap=makeSnapshot('\\pgfplotstableread{data/shared.csv}',{
    'alternate.tex':'\\pgfplotstableread{data/separate.csv}\\csvreader{data/shared.csv}',
    'data/shared.csv':'RESULTS_FOR_BOTH','data/separate.csv':'ALTERNATE_ONLY','data/other.tsv':'AUTHOR_DATA'
  },{sendData:true})
  assert.deepEqual(dataSampleFiles(snap.files,snap.entry),['data/other.tsv','data/shared.csv'])
  const {prompt}=modelContext(snap,revision)
  assert.match(prompt,/RESULTS_FOR_BOTH/)
  assert.match(prompt,/AUTHOR_DATA/)
  assert.doesNotMatch(prompt,/ALTERNATE_ONLY|separate\.csv/)
})

test('Scope · selections ending at the start of the next line never include the following text',()=>{
  const snap=makeSnapshot('First line\nSecond line\nPRIVATE_NEXT_LINE')
  for(const [text,end] of [['First line\n',1],['First line\nSecond line\n',2]]){
    for(const toLine of [end,end+1]){
      const job={...revision,selection:{...source(text,0),toLine}}
      const {prompt}=modelContext(snap,job)
      assert.match(prompt,/First line/)
      assert.doesNotMatch(prompt,/PRIVATE_NEXT_LINE/)
      if(end===1)assert.doesNotMatch(prompt,/Second line/)
    }
  }
  assert.throws(()=>modelContext(snap,{...revision,selection:{...source('First line\n',0),toLine:3}}))
})

test('English guides · translate bundled instructions, preserve every user customization',()=>{
  const job={...proof('terms'),locale:'en'}
  const sample=makeSnapshot('Sample.')
  const {prompt}=modelContext(sample,job)
  assert.doesNotMatch(prompt,/\p{Script=Han}/u)
  const custom=makeSnapshot('Sample.',{},{guides:{...sample.settings.guides,terms:'保留我的指引'},glossary:'我的术语表'})
  assert.match(modelContext(custom,job).prompt,/保留我的指引/)
  assert.match(modelContext(custom,job).prompt,/我的术语表/)
  assert.match(modelContext(sample,proof('terms')).prompt,/# 术语与写作规范/)
})
