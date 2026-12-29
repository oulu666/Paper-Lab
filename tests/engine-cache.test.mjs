import {test} from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import {fileURLToPath} from 'node:url'
import {io,loadModule,readPDF,res} from './support.mjs'
import {manuscript} from '../bench/fixtures.mjs'

const {Compiler}=await loadModule('desktop/engine.mjs')
const {TexRuntime}=await loadModule('desktop/tex-runtime.mjs')
const ref='https,58,,47,,47,relay.fullyjustified.net,47,default_bundle_v33.tar'
const id='a'.repeat(64)
const pkg='bundles/data/'+id
const format='formats/'+id+'-latex-33.fmt'
function scratch(t){
  const base=fs.realpathSync(io.folder(path.resolve('.work/engine')))
  const dir=fs.mkdtempSync(path.join(base,'test-'))
  t.after(()=>{
    const target=fs.realpathSync(dir)
    assert.equal(path.dirname(target),base)
    assert.match(path.basename(target),/^test-[\w-]+$/)
    fs.rmSync(target,{recursive:true,force:true,maxRetries:3})
  })
  return dir
}
function resources(t,direct=true){
  const dir=scratch(t)
  const app=path.join(dir,'临时 软件')
  const data=io.folder(path.join(dir,'个人 缓存'))
  const root=path.join(app,'runtime/texcache')
  const put=(name,contents)=>io.atomic(path.join(root,name),contents)
  put('bundles/hashes/'+ref,id+'\n')
  if(direct)put(pkg+'/SHA256SUM',id)
  put(format,'synthetic resource')
  for(const file of ['article.cls','plain.bst','xeCJK.sty','ec-lmr5.tfm','ec-lmr6.tfm','ec-lmr7.tfm']){
    put(pkg+'/'+file,'synthetic package')
  }
  return {app,data,root,cache:path.join(data,'texcache-v33'),runtime:new TexRuntime(app,data)}
}

test('Fresh offline setup uses a read-only directory bundle and retains a private format',async t=>{
  const {app,data,root,cache,runtime}=resources(t)
  const first=await runtime.prepare(true)
  assert.equal(first.cache,cache)
  assert.equal(fileURLToPath(first.bundle),path.join(root,pkg))
  assert.equal(fs.existsSync(path.join(cache,'bundles')),false)
  assert.equal(fs.readFileSync(path.join(cache,format),'utf8'),'synthetic resource')
  assert.deepEqual(await new TexRuntime(app,data).prepare(true),first)
  // Preparing online mode installs the full cache without making a network request.
  const online=await runtime.prepare(false)
  assert.equal(online.bundle,'')
  const added=path.join(cache,pkg,'extra.sty')
  fs.writeFileSync(added,'downloaded')
  const next=await runtime.prepare(true)
  assert.equal(fileURLToPath(next.bundle),path.join(cache,pkg))
  assert.equal(fs.readFileSync(added,'utf8'),'downloaded')
  assert.equal(fs.existsSync(path.join(root,pkg,'extra.sty')),false)
})

test('Upgrade preserves extra and customized packages, and honors a changed default bundle',async t=>{
  const {runtime,cache,root}=resources(t,false)
  const privatePkg=io.folder(path.join(cache,pkg))
  fs.writeFileSync(path.join(cache,'seed.ok'),'v33-1.1.0')
  fs.writeFileSync(path.join(privatePkg,'plain.bst'),'custom')
  fs.writeFileSync(path.join(privatePkg,'extra.sty'),'added')
  const first=await runtime.prepare(true)
  assert.equal(fileURLToPath(first.bundle),privatePkg)
  assert.equal(fs.readFileSync(path.join(privatePkg,'plain.bst'),'utf8'),'custom')
  assert.equal(fs.readFileSync(path.join(privatePkg,'extra.sty'),'utf8'),'added')
  assert.equal(fs.readFileSync(path.join(privatePkg,'SHA256SUM'),'utf8'),id)
  assert.equal(fs.existsSync(path.join(root,pkg,'SHA256SUM')),false)
  fs.writeFileSync(path.join(cache,'bundles/hashes',ref),'b'.repeat(64))
  assert.equal((await runtime.prepare(true)).bundle,'')
})

test('A mismatched release digest is rejected before seeding any private cache',async t=>{
  const {runtime,root,cache}=resources(t)
  fs.writeFileSync(path.join(root,pkg,'SHA256SUM'),'b'.repeat(64))
  await assert.rejects(runtime.prepare(true),/不完整/)
  assert.equal(fs.existsSync(cache),false)
})

test('Queued requests skip obsolete snapshots and cancellation invalidates the active result',async()=>{
  const compiler=new Compiler({res,data:res,tools:{}})
  const started=[],gate=Promise.withResolvers(),ready=Promise.withResolvers()
  compiler.build=async n=>{
    started.push(n)
    ready.resolve()
    await gate.promise
    return {n}
  }
  const running=compiler.run(1)
  await ready.promise
  const queued=compiler.run(2)
  compiler.cancel()
  const final=compiler.run(3)
  gate.resolve()
  assert.deepEqual(await Promise.all([running,queued,final]),[{superseded:true},{superseded:true},{n:3}])
  assert.deepEqual(started,[1,3])
})

// Use the packaged Tectonic executable and its official resources for all PDF
// tests. The optional resource override lets source tests exercise an old build.
const runtimeRoot=path.resolve(process.env.PAPERLAB_ENGINE_RES||res)
const exe=process.env.PAPERLAB_TECTONIC||path.join(runtimeRoot,'runtime/tectonic.exe')
const integration={skip:fs.existsSync(exe)&&fs.existsSync(path.join(runtimeRoot,'runtime/texcache'))?false:'Requires the packaged offline TeX runtime'}
function project(t){
  const data=scratch(t)
  const create=()=>new Compiler({res:runtimeRoot,data,tools:{tectonic:exe}})
  const entry='main.tex'
  const snapshot={root:io.folder(path.join(data,'合成 论文')),entry,id:'testdoc',files:{[entry]:manuscript(5)},assets:[],settings:{engine:'tectonic',onlineTex:false}}
  const base=path.join(data,'build',snapshot.id,io.digest('tectonic/'+entry).slice(0,10))
  fs.writeFileSync(path.join(snapshot.root,entry),snapshot.files[entry])
  return {base,snapshot,create}
}
test('Intact PDFs survive a broken position index, damaged outputs and stale reports trigger genuine rebuilds',integration,async t=>{
  const {create,snapshot,base}=project(t)
  const engine=create()
  const first=await engine.run(snapshot)
  assert.ok(first.ok,first.log)
  assert.match(first.log,/only cached/)
  assert.ok(first.sync.length>200)
  assert.equal((await readPDF(first.bytes)).length,5)
  const manifest=path.join(base,'manifest.json')
  const index=path.join(base,'positions.json')
  const output=name=>path.join(base,'out','main.'+name)
  assert.ok(fs.statSync(index).size>100)
  fs.truncateSync(index,40)
  const reopened=await create().run(snapshot)
  assert.equal(reopened.cached,true)
  assert.deepEqual(reopened.bytes,first.bytes)
  assert.deepEqual(reopened.sync,first.sync)
  assert.deepEqual(reopened.notation,first.notation)
  assert.ok(fs.statSync(index).size>100)
  const mutations=[
    ()=>fs.truncateSync(output('synctex.gz'),10),
    ()=>fs.truncateSync(output('pdf'),10),
    ()=>{
      const previous=io.readJSON(manifest)
      previous.report.log='edited after compilation'
      io.putJSON(manifest,previous)
    },
    ()=>fs.writeFileSync(manifest,'{'),
    ()=>fs.writeFileSync(path.join(base,'src','main.tex'),'corrupted mirror')
  ]
  for(const mutate of mutations){
    mutate()
    const result=await engine.run(snapshot)
    assert.ok(result.ok,result.log)
    assert.equal(result.cached,false)
    assert.deepEqual(result.sync,first.sync)
    assert.deepEqual(result.notation,first.notation)
    assert.doesNotMatch(result.log,/edited after compilation/)
  }
  fs.writeFileSync(output('aux'),'\\InvalidAuxiliaryCommand{}')
  const forced=await engine.run(snapshot,true)
  assert.ok(forced.ok,forced.log)
  assert.equal(forced.cached,false)
  const bad=await engine.run({...snapshot,files:{'main.tex':'\\documentclass{article}\\begin{document}\\InvalidCommand{}\\end{document}'}})
  assert.equal(bad.ok,false)
  assert.equal(bad.bytes,null)
  assert.deepEqual(bad.sync,[])
  const fixed=await engine.run(snapshot)
  assert.ok(fixed.ok,fixed.log)
  assert.equal(fixed.cached,false)
  assert.equal(fs.readFileSync(path.join(snapshot.root,'main.tex'),'utf8'),snapshot.files['main.tex'])
})

test('An extra package in an upgraded private cache still compiles offline',integration,async t=>{
  const {create,snapshot}=project(t)
  const engine=create()
  const cache=await engine.getCache()
  const bundle=fs.readFileSync(path.join(cache,'bundles/hashes',ref),'utf8').trim()
  const extra=path.join(cache,'bundles/data',bundle,'paperlabextra.sty')
  const sty='\\ProvidesPackage{paperlabextra}\n\\newcommand{\\extraText}{Private package retained}\n'
  fs.writeFileSync(extra,sty,{flag:'wx'})
  fs.writeFileSync(path.join(cache,'seed.ok'),'v33-1.1.0')
  const tex='\\documentclass{article}\n\\usepackage{paperlabextra}\n\\begin{document}\\extraText\\end{document}'
  const actual=await create().run({...snapshot,files:{'main.tex':tex}})
  assert.ok(actual.ok,actual.log)
  assert.match(actual.log,/only cached/)
  assert.match((await readPDF(actual.bytes))[0],/Private package retained/)
  assert.equal(fs.readFileSync(extra,'utf8'),sty)
})

test('An unreadable manifest cannot resurrect a removed input from the mirror',integration,async t=>{
  const {create,snapshot,base}=project(t)
  const tex='\\documentclass{article}\n\\begin{document}\\input{sections/part}\\end{document}'
  const files={'main.tex':tex,'sections/part.tex':'A synthetic chapter.'}
  const first=await create().run({...snapshot,files})
  assert.ok(first.ok,first.log)
  fs.truncateSync(path.join(base,'manifest.json'),9)
  const missing=await create().run({...snapshot,files:{'main.tex':tex}})
  assert.equal(missing.ok,false)
  assert.equal(missing.bytes,null)
  assert.equal(fs.existsSync(path.join(base,'src/sections/part.tex')),false)
})
