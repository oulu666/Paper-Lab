import fs from 'node:fs'
import path from 'node:path'
import {createHash} from 'node:crypto'
import {fileURLToPath} from 'node:url'

const project=fileURLToPath(new URL('../',import.meta.url))
const work=path.join(project,'.work')
const version=JSON.parse(fs.readFileSync(path.join(project,'package.json'),'utf8')).version
const bundle='6ffe055852f8faf66c0acbe1a7fb27f87b869a90bad1204f3bf4d9683f597c7c'
const hashRef='bundles/hashes/https,58,,47,,47,relay.fullyjustified.net,47,default_bundle_v33.tar'
const packageDir='bundles/data/'+bundle
const sha256=bytes=>createHash('sha256').update(bytes).digest('hex')
const stat=file=>fs.lstatSync(file,{throwIfNoEntry:false})
const usage='Usage: npm run prepare:tex -- "<unpacked Windows-x64 or resources/app directory>"'

// Check each component before entering it, including junctions on Windows.
function directory(dir,create=false){
  const root=path.parse(dir).root
  if(!/^[a-z]:\\$/i.test(root))throw Error('Use a local Windows drive.')
  let current=root
  for(const part of dir.slice(root.length).split(path.sep).filter(Boolean)){
    current=path.join(current,part)
    let s=stat(current)
    if(!s){
      if(!create)return false
      fs.mkdirSync(current)
      s=stat(current)
    }
    if(!s?.isDirectory()||s.isSymbolicLink())throw Error('Expected a directory without links: '+current)
  }
  return true
}

function readFile(file,limit){
  const s=stat(file)
  if(!s?.isFile()||s.isSymbolicLink()||s.nlink!==1)throw Error('Missing file or unsupported link: '+file)
  if(s.size>limit)throw Error('Unexpected file size: '+file)
  return fs.readFileSync(file)
}

function runtimeAt(input){
  if(!input||input.startsWith('-')||/^[\\/]{2}|[\x00-\x1f]/.test(input)||input.replace(/^[a-z]:[\\/]/i,'').includes(':'))throw Error(usage)
  const selected=path.resolve(input)
  const app=selected.toLowerCase().endsWith(path.sep+'resources'+path.sep+'app')?selected:path.join(selected,'resources/app')
  if(!directory(app))throw Error(usage)
  const info=JSON.parse(readFile(path.join(app,'package.json'),16384).toString('utf8'))
  if(info.name!=='paper-lab-local'||info.productName!=='Paper Lab'||info.version!==version)throw Error('Expected the Paper Lab '+version+' Windows x64 release.')
  const runtime=path.join(app,'runtime')
  if(!directory(runtime))throw Error('The selected release has no runtime directory.')
  return runtime
}

function expectedFiles(){
  const manifest=path.join(project,'scripts/tex-sha256.json')
  const entries=Object.entries(JSON.parse(readFile(manifest,1024**2).toString('utf8')))
  entries.sort(([a],[b])=>a<b?-1:a>b?1:0)
  if(entries.length!==753||sha256(JSON.stringify(entries))!=='935ac40bf8052578eb606954cc3a8058f870f0ee5ac18088c994813c38b49684'){
    throw Error('The TeX package checksum list does not match Paper Lab '+version+'.')
  }
  const files=new Map([
    ['tectonic.exe','4ab98403c538d2274ee999c3b252ab456b74a7f4c82ac959e276a9f578f52fad'],
    // The remote cache includes a trailing newline. The directory marker is
    // the same 64-byte v33 ID without a newline.
    ['texcache/'+hashRef,sha256(bundle+'\n')],
    ['texcache/'+packageDir+'/SHA256SUM',sha256(bundle)],
    ['texcache/'+packageDir+'.index','0fb434b0fa5fdebea7f767ed9c31939c99a780d6f95cd3f540aae55910bb5697'],
    ['texcache/formats/'+bundle+'-latex-33.fmt','a86ffcac335474fb9fae47cd9986b929719dc3ddf29bfb31123ecc1790ef6bbb']
  ])
  for(const [name,hash] of entries)files.set('texcache/'+packageDir+'/'+name,hash)
  return files
}

function prepare(input){
  if(process.platform!=='win32'||process.arch!=='x64')throw Error('Run this script on Windows x64.')
  const runtime=runtimeAt(input)
  const files=expectedFiles()
  const dirs=['','texcache','texcache/bundles','texcache/bundles/hashes','texcache/bundles/data','texcache/'+packageDir,'texcache/formats']
  for(const name of dirs){
    if(!directory(path.join(runtime,name)))throw Error('Missing runtime directory: '+name)
  }
  for(const name of dirs){
    for(const child of fs.readdirSync(path.join(runtime,name),{withFileTypes:true})){
      const relative=name?name+'/'+child.name:child.name
      if(child.isSymbolicLink()||!(child.isDirectory()?dirs.includes(relative):files.has(relative))){
        throw Error('Unexpected file or link in the release runtime: '+relative)
      }
    }
  }

  const destDirs=['toolchain',...dirs.slice(1)].map(name=>path.join(work,name))
  for(const dir of destDirs)directory(dir)
  // Validate the entire input and every existing target before creating any
  // destination. Write the same verified bytes even if the source changes.
  const missing=[]
  for(const [name,hash] of files){
    const bytes=readFile(path.join(runtime,name),name==='tectonic.exe'?55086384:24451466)
    if(sha256(bytes)!==hash)throw Error('Release SHA-256 mismatch: '+name)
    const target=path.join(work,name==='tectonic.exe'?'toolchain/tectonic.exe':name)
    if(stat(target)){
      if(!readFile(target,bytes.length).equals(bytes))throw Error('Refusing to overwrite a different file: '+target)
    }else missing.push({target,bytes,hash})
  }
  for(const dir of destDirs)directory(dir,true)
  for(const {target,bytes,hash} of missing){
    if(!directory(path.dirname(target)))throw Error('Destination directory disappeared.')
    fs.writeFileSync(target,bytes,{flag:'wx'})
    if(sha256(readFile(target,bytes.length))!==hash)throw Error('Copy verification failed: '+target)
  }
  console.log('Verified Tectonic and TeX v33 ('+files.size+' files). Added '+missing.length+', kept '+(files.size-missing.length)+' identical files.')
}

try{
  if(process.argv.length!==3)throw Error(usage)
  prepare(process.argv[2])
}catch(error){
  console.error('prepare:tex:',error.message)
  process.exitCode=1
}
