import fs from 'node:fs'
import path from 'node:path'
import {pathToFileURL} from 'node:url'
import {atomic,folder,inside} from './io.mjs'

const ref='https,58,,47,,47,relay.fullyjustified.net,47,default_bundle_v33.tar'
const required=['article.cls','plain.bst','xeCJK.sty','ec-lmr5.tfm','ec-lmr6.tfm','ec-lmr7.tfm']
const incomplete=()=>Error('内置 LaTeX 环境不完整，请从完整的 Paper Lab 发布包重新启动。')
const stat=p=>fs.lstatSync(p,{throwIfNoEntry:false})
const regular=p=>{const s=stat(p);return s?.isFile()&&s.size>0}
const read=p=>{
  const s=stat(p)
  return s?.isFile()&&s.size<512?fs.readFileSync(p,'utf8').trim():''
}

// Tectonic's remote cache and its directory bundle use the same bundle ID.
// Require the release's own mapping. Do not pick an arbitrary cache directory.
function describe(root){
  const id=read(inside(root,'bundles/hashes/'+ref))
  if(!/^[0-9a-f]{64}$/.test(id))throw incomplete()
  const packages=inside(root,'bundles/data/'+id)
  const format='formats/'+id+'-latex-33.fmt'
  if(!regular(inside(root,format))||!required.every(f=>regular(path.join(packages,f))))throw incomplete()
  const sha=path.join(packages,'SHA256SUM')
  if(stat(sha)&&read(sha)!==id)throw incomplete()
  return {root,id,packages,format,direct:regular(sha)}
}

// On upgrades and when downloads are enabled, supplement the user's cache.
// Retain every added package. Install the completion marker last so that an
// interrupted seed can retry, even if some directories already exist.
async function seedCache(src,dest){
  const queue=[]
  function visit(from,to){
    if(!stat(to)?.isDirectory())throw Error('编译缓存目录不可用。')
    for(const dirent of fs.readdirSync(from,{withFileTypes:true})){
      const a=path.join(from,dirent.name),b=path.join(to,dirent.name)
      if(dirent.isDirectory())visit(a,folder(b))
      else if(dirent.isFile())queue.push([a,b])
    }
  }
  visit(src,dest)
  let cursor=0
  const copy=async()=>{
    while(cursor<queue.length){
      const [from,to]=queue[cursor++]
      try{await fs.promises.copyFile(from,to,fs.constants.COPYFILE_EXCL)}
      catch(e){if(e.code!=='EEXIST'||!stat(to)?.isFile())throw e}
    }
  }
  await Promise.all(Array.from({length:8},copy))
}

// Tectonic treats a Windows drive letter as a URL scheme. A file URL also
// handles spaces, non-ASCII names, and installations on a different drive.
function directoryBundle(packages,id){
  if(read(path.join(packages,'SHA256SUM'))!==id)return ''
  if(fs.readdirSync(packages,{withFileTypes:true}).some(f=>!f.isFile()))return ''
  return pathToFileURL(packages).href
}

export class TexRuntime {
  constructor(res,data,cache){
    this.res=res
    this.data=data
    this.override=cache
    this.root=path.join(res,'runtime','texcache')
  }
  identity(){
    const source=this.override||this.root
    const s=stat(path.join(source,'bundles','hashes',ref))
    if(s)return [source,s.size,s.mtimeMs,s.ctimeMs]
    return [source,this.override||process.env.TECTONIC_CACHE_DIR||'']
  }
  async prepare(offline){
    if(this.override)return {cache:this.override}
    const root=this.root
    if(!fs.existsSync(root)){
      const dev=path.join(this.res,'.work','texcache')
      return {cache:fs.existsSync(dev)?dev:process.env.TECTONIC_CACHE_DIR||''}
    }
    const release=describe(root)
    const cache=this.cache??=folder(inside(this.data,'texcache-v33'))
    const bundles=inside(cache,'bundles')
    // A new offline installation only needs the prebuilt format in writable
    // storage. Read packages directly from the release, without touching it.
    // An existing private bundle may include packages the user downloaded.
    const direct=offline&&release.direct&&!stat(bundles)
    const revision='v33-2/'+release.id+(direct?'/local':'/full')
    const marker=inside(cache,'seed.ok')
    const fmt=inside(cache,release.format)
    if(!regular(fmt)){
      folder(path.dirname(fmt))
      await fs.promises.copyFile(path.join(root,release.format),fmt,fs.constants.COPYFILE_EXCL)
    }
    let packages=release.packages
    if(!direct){
      packages=inside(cache,'bundles/data/'+release.id)
      const complete=()=>required.every(f=>regular(path.join(packages,f)))
      if(read(marker)!==revision||!complete()){
        await seedCache(root,cache)
        if(!complete())throw incomplete()
      }
      // Older portable releases supplied the official hash but no directory
      // marker. Add it to the private copy only, without replacing a file.
      if(offline&&!stat(path.join(packages,'SHA256SUM'))){
        fs.writeFileSync(path.join(packages,'SHA256SUM'),release.id,{flag:'wx'})
      }
    }
    if(read(marker)!==revision)atomic(marker,revision)
    // Online operation always uses Tectonic's normal cache. If that cache
    // switched bundle versions, let Tectonic select the matching version.
    const current=direct?release.id:read(inside(cache,'bundles/hashes/'+ref))
    const bundle=offline&&current===release.id?directoryBundle(packages,release.id):''
    if(direct&&!bundle)throw incomplete()
    return {cache,bundle}
  }
}
