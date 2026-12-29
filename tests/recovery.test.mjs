import {test} from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {createHash} from 'node:crypto'

const root=fileURLToPath(new URL('../',import.meta.url))
const app=path.resolve(process.env.PAPERLAB_TEST_APP||root)
const {saveRecovery,readRecovery,clearRecovery}=await import(pathToFileURL(path.join(app,'desktop/recovery.mjs')))
const original={'main.tex':'Synthetic source','章节/方法.tex':'原文','refs.bib':'@misc{a}','empty.txt':''}
const project=Object.freeze({id:'sample-a',files:Object.freeze(original),entry:'main.tex'})
const edited={'main.tex':'new\nline\n📝','章节/方法.tex':'修订稿','refs.bib':'','empty.txt':'a'}

function fixture(t){
  const base=path.join(root,'.work','recovery')
  fs.mkdirSync(base,{recursive:true})
  const dir=fs.mkdtempSync(path.join(base,'qa-'))
  t.after(()=>{
    assert.equal(path.dirname(fs.realpathSync(dir)),fs.realpathSync(base))
    fs.rmSync(dir,{recursive:true,force:true,maxRetries:3})
  })
  const state=path.join(dir,'state')
  return {dir,state,file:path.join(state,'recovery.json')}
}

test('Recovery persists changed text only and never reads or changes the project directory',t=>{
  const {state,file}=fixture(t)
  const p={...project,get root(){throw Error('Unexpected source access')}}
  assert.equal(readRecovery(state,p),null)
  clearRecovery(state)
  assert.equal(fs.existsSync(state),false)
  const start=Date.now()
  const savedAt=saveRecovery(state,p,Object.freeze({...edited}))
  assert.ok(Number.isSafeInteger(savedAt)&&savedAt>=start&&savedAt<=Date.now())
  assert.deepEqual(fs.readdirSync(state),['recovery.json'])
  const raw=fs.readFileSync(file,'utf8')
  assert.ok(!raw.includes(original['main.tex']))
  assert.ok(!raw.includes(original['章节/方法.tex']))
  if(process.platform!=='win32')assert.equal(fs.statSync(file).mode&0o077,0)
  const result=readRecovery(state,p)
  assert.deepEqual(result,{drafts:edited,conflicts:{},savedAt})
  result.drafts['main.tex']='temporary'
  assert.deepEqual(readRecovery(state,{...project,entry:'章节/方法.tex'}),{drafts:edited,conflicts:{},savedAt})
  assert.equal(fs.readFileSync(file,'utf8'),raw)
})

test('Recovery isolates deleted and externally modified sources without merging or rebasing',t=>{
  const {state}=fixture(t)
  const savedAt=saveRecovery(state,project,edited)
  const files=Object.freeze({'main.tex':'external','章节/方法.tex':'修订稿','refs.bib':original['refs.bib']})
  assert.deepEqual(readRecovery(state,{...project,files}),{
    drafts:{'refs.bib':''},conflicts:{'main.tex':edited['main.tex'],'章节/方法.tex':'修订稿','empty.txt':'a'},savedAt
  })
  assert.deepEqual(readRecovery(state,{...project,files:{}}),{drafts:{},conflicts:edited,savedAt})
  assert.deepEqual(readRecovery(state,project),{drafts:edited,conflicts:{},savedAt})
})

test('New snapshots replace old drafts, reverting edits and explicit clears remove only recovery',t=>{
  const {state,file}=fixture(t)
  saveRecovery(state,project,edited)
  const review=path.join(state,'review.json')
  fs.writeFileSync(review,'{}')
  const one=Object.assign(Object.create(null),{'main.tex':original['main.tex'],'refs.bib':'next'})
  const savedAt=saveRecovery(state,project,one)
  assert.deepEqual(readRecovery(state,project),{drafts:{'refs.bib':'next'},conflicts:{},savedAt})
  assert.equal(saveRecovery(state,project,original),null)
  assert.equal(fs.existsSync(file),false)
  saveRecovery(state,project,edited)
  assert.equal(saveRecovery(state,project,{}),null)
  assert.equal(readRecovery(state,project),null)
  saveRecovery(state,project,edited)
  clearRecovery(state)
  clearRecovery(state)
  assert.deepEqual(fs.readdirSync(state),['review.json'])
  assert.equal(fs.readFileSync(review,'utf8'),'{}')
})

test('Unrelated projects cannot read, replace or clear a snapshot through save',t=>{
  const {state,file}=fixture(t)
  saveRecovery(state,project,edited)
  const before=fs.readFileSync(file)
  const other={...project,id:'sample-b'}
  assert.equal(readRecovery(state,other),null)
  for(const drafts of [edited,{}])assert.throws(()=>saveRecovery(state,other,drafts),/其他项目/)
  assert.deepEqual(fs.readFileSync(file),before)
})

test('An unchanged snapshot avoids additional writes, while a changed base is recorded on explicit save',t=>{
  const {state}=fixture(t)
  const savedAt=saveRecovery(state,project,edited)
  const mock=t.mock.method(fs,'renameSync',()=>{throw Error('Unexpected rewrite')})
  try{assert.equal(saveRecovery(state,project,edited),savedAt)}
  finally{mock.mock.restore()}
  const p={...project,files:{...original,'main.tex':'different base'}}
  assert.ok(Object.hasOwn(readRecovery(state,p).conflicts,'main.tex'))
  saveRecovery(state,p,edited)
  assert.deepEqual(readRecovery(state,p).drafts,edited)
})

test('Unsafe paths, non-string, oversized or malformed drafts leave the previous record intact',t=>{
  const {state,file}=fixture(t)
  saveRecovery(state,project,edited)
  const before=fs.readFileSync(file)
  for(const key of ['../unsafe.tex','/absolute.tex','D:/x.tex','a\\b.tex','x//y.tex','aux.tex','.secret','constructor','__proto__','prototype']){
    const p={...project,files:{...original,[key]:'before'}}
    assert.throws(()=>saveRecovery(state,p,{[key]:'after'}))
  }
  for(const bad of [null,undefined,[],new Map(),false,0,'',Object.create({x:1}),{'unknown.tex':'x'},
      {'main.tex':1},{'main.tex':'bad\0text'},{'main.tex':'x'.repeat(8000001)},{[Symbol('x')]:'value'},
      Object.defineProperty({},'main.tex',{value:'hidden'}),{get bad(){throw Error('getter')}}]){
    assert.throws(()=>saveRecovery(state,project,bad))
  }
  assert.throws(()=>saveRecovery(state,{...project,id:''},{}))
  assert.throws(()=>saveRecovery(state,{...project,files:[]},{}))
  assert.deepEqual(fs.readFileSync(file),before)
})

test('Malformed, altered and unsafe records are retained byte for byte, including on replace and clear',t=>{
  const {state,file}=fixture(t)
  saveRecovery(state,project,edited)
  const good=fs.readFileSync(file,'utf8')
  const {checksum,...unsafe}=JSON.parse(good)
  unsafe.entries[0].file='../unsafe.tex'
  const signedUnsafe=JSON.stringify({...unsafe,checksum:createHash('sha256').update(JSON.stringify(unsafe)).digest('hex')})
  const damaged=[Buffer.from('{"broken":'),Buffer.from([0xff,0x00,0x80]),Buffer.from(good.replace('修订稿','其他稿')),Buffer.from(signedUnsafe)]
  for(const bytes of damaged){
    fs.writeFileSync(file,bytes)
    assert.equal(readRecovery(state,project),null)
    assert.equal(fs.existsSync(file),false)
  }
  fs.writeFileSync(file,'bad before save')
  saveRecovery(state,project,edited)
  assert.deepEqual(readRecovery(state,project).drafts,edited)
  fs.writeFileSync(file,'bad before clear')
  clearRecovery(state)
  const copies=fs.readdirSync(state).map(name=>fs.readFileSync(path.join(state,name)))
  assert.equal(copies.length,damaged.length+2)
  for(const bytes of [...damaged,Buffer.from('bad before save'),Buffer.from('bad before clear')])
    assert.ok(copies.some(copy=>copy.equals(bytes)))
})

test('Interrupted flush or atomic rename preserves the last complete draft and cleans the temporary file',t=>{
  const {state,file}=fixture(t)
  saveRecovery(state,project,edited)
  const before=fs.readFileSync(file)
  for(const method of ['fsyncSync','renameSync']){
    const mock=t.mock.method(fs,method,()=>{throw Error('simulated failure')})
    try{assert.throws(()=>saveRecovery(state,project,{'main.tex':'newer'}),/simulated failure/)}
    finally{mock.mock.restore()}
    assert.deepEqual(fs.readFileSync(file),before)
    assert.deepEqual(fs.readdirSync(state),['recovery.json'])
    assert.deepEqual(readRecovery(state,project).drafts,edited)
  }
})

test('Linked directories and hard-linked recovery files cannot redirect reads, writes or deletes',t=>{
  const {dir,state,file}=fixture(t)
  const unrelated=path.join(dir,'other.json')
  fs.writeFileSync(unrelated,'untouched')
  fs.mkdirSync(state)
  fs.linkSync(unrelated,file)
  const alias=path.join(dir,'alias')
  fs.symlinkSync(state,alias,process.platform==='win32'?'junction':'dir')
  try{
    for(const unsafe of [state,alias,path.join(alias,'child'),alias+'/../second','relative',path.parse(state).root]){
      assert.throws(()=>readRecovery(unsafe,project))
      assert.throws(()=>saveRecovery(unsafe,project,edited))
      assert.throws(()=>clearRecovery(unsafe))
    }
    assert.equal(fs.readFileSync(unrelated,'utf8'),'untouched')
    assert.equal(fs.readFileSync(file,'utf8'),'untouched')
    assert.deepEqual(fs.readdirSync(state),['recovery.json'])
  }finally{fs.unlinkSync(alias)}
})
