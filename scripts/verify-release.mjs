import fs from 'node:fs'
import path from 'node:path'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'
import {readPDF} from '../tests/support.mjs'

const read = p => fs.readFileSync(p, 'utf8')
const manifest = JSON.parse(read('.work/last-package.json'))
const versionPath = 'v1-' + manifest.buildID
const unpacked = path.resolve(process.env.LOCALAPPDATA,'Paper Lab',versionPath)
const stage = path.resolve('release',manifest.version,'Windows-x64')
const release = path.dirname(stage)
const cache = path.resolve(process.env.APPDATA, 'Paper Lab Desktop','local')
const hash = async p => {
 const h=createHash('sha256')
 for await(const chunk of fs.createReadStream(p,{highWaterMark:1024*1024}))h.update(chunk)
 return h.digest('hex')
}
assert.equal(await hash(path.join(release,'Paper Lab.exe')),manifest.exeHash)
assert.equal(await hash(path.join(release,'PaperLab-Windows-x64.zip')),manifest.zipHash)
assert.equal(manifest.zipHash.slice(0,14),manifest.buildID)
assert.equal(read(path.join(unpacked,'ready.txt')),manifest.buildID)
let count=0, total=0
function files(root, sub='') {
 const list=[]
 for(const d of fs.readdirSync(path.join(root,sub),{withFileTypes:true})){
  const p=path.join(sub,d.name)
  assert.ok(!d.isSymbolicLink(),p)
  if(d.isDirectory())list.push(...files(root,p))
  else if(d.isFile())list.push(p)
 }
 return list
}
const names=files(stage).sort()
assert.deepEqual(files(unpacked).filter(n=>n!=='ready.txt').sort(),names)
for(const n of names){
 const src=path.join(stage,n),dest=path.join(unpacked,n)
 const size=fs.statSync(src).size
 assert.equal(fs.statSync(dest).size,size,n)
 if(size>1048576)assert.equal(await hash(dest),await hash(src),n)
 else assert.ok(fs.readFileSync(src).equals(fs.readFileSync(dest)),n)
 count++
 total+=size
}
console.log('Launch extraction matches portable build:',manifest.buildID,count,'files,',total,'bytes')
if(process.argv.includes('--fresh-demo')){
 const demo=JSON.parse(read(path.join(cache,'recent.json'))).find(d=>d.demo&&d.name==='adaptive-router-paper')
 assert.ok(demo&&/^[a-f0-9]{16}$/.test(demo.id))
 assert.equal(path.resolve(demo.root),path.join(cache,'samples','adaptive-router-paper'))
 const history=JSON.parse(read(path.join(cache,'projects',demo.id,'review.json')))
 assert.equal(history.jobs.length,0)
 assert.equal(history.items.length,0)
 assert.equal(history.settings.provider,'gpt')
 assert.equal(history.settings.onlineTex,false)
 assert.ok(fs.existsSync(path.join(cache,'texcache-v33','seed.ok')))
 const base=path.join(cache,'build',demo.id)
 const pdf=files(base).find(p=>/^[a-f0-9]{10}[\\/]out[\\/]main\.pdf$/.test(p))
 assert.ok(pdf,'Demo PDF not yet generated')
 const pages=await readPDF(fs.readFileSync(path.join(base,pdf)))
 assert.equal(pages.length,3)
 assert.match(pages[0],/84\.6% accuracy/)
 assert.match(pages[0],/Paper Lab/)
 assert.match(pages[2],/Atlas Lab/)
 console.log('First launch: 3-page PDF, bundled cache, no preset suggestions, GPT via Codex, offline TeX')
}
console.log('RELEASE_OK')
