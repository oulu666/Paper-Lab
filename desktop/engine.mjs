import fs from 'node:fs'
import path from 'node:path'
import zlib from 'node:zlib'
import {performance} from 'node:perf_hooks'
import {parseSync} from '../core/sync.mjs'
import {parseDiagnostics} from '../core/inspection.mjs'
import {compiledNotation} from '../core/notation.mjs'
import {inside,folder,execute,digest,atomic} from './io.mjs'
import {TexRuntime} from './tex-runtime.mjs'

const has=p=>fs.existsSync(p)
const shorten=s=>s.split(/\r?\n/).filter(l=>!l.includes('accessing absolute path')&&!l.startsWith('Fontconfig error: Cannot load default config file')).join('\n').slice(-60000)

// \include writes labels to child .aux files. Only follow the current main
// file's literal .aux references, within this build's private output directory.
function readCompiledNotation(dest){
  const base=path.dirname(dest)
  const root=path.basename(dest)+'.aux'
  const read=file=>{
    const stat=fs.lstatSync(file)
    if(!stat.isFile()||stat.size>5000000)return ''
    return fs.readFileSync(file,'utf8')
  }
  const safeAux=name=>{
    const segments=name.split('/')
    if(!/\.aux$/i.test(name)||name.length>360||segments.length>14)return ''
    let file=base
    for(const part of segments){
      if(!part||part==='.'||part==='..'||/[\\:*?"<>|\x00-\x1f]|[. ]$/.test(part))return ''
      file=path.join(file,part)
      if(fs.lstatSync(file).isSymbolicLink())return ''
    }
    return read(file)
  }
  try{
    const log=has(dest+'.log')?read(dest+'.log'):''
    if(/No auxiliary output files\./.test(log))return undefined
    const queue=new Set([root])
    const data=[]
    let bytes=0
    for(const key of queue){
      let part
      try{part=safeAux(key)}catch{continue}
      if(!part)continue
      bytes+=Buffer.byteLength(part)
      if(bytes>5000000)return undefined
      data.push(part)
      for(const m of part.matchAll(/^\\@input\{([^{}\r\n]+\.aux)\}/gm)){
        queue.add(m[1].replace(/^\.\//,''))
        if(queue.size>256)return undefined
      }
    }
    if(data.length)return compiledNotation(data.join('\n'),log)
  }catch{} // PDF viewing still works when the optional number index is unavailable.
}

const stamp=s=>s&&[s.size,s.mtimeMs,s.ctimeMs,s.ino].join(':')
const stat=file=>fs.lstatSync(file,{throwIfNoEntry:false})
const readOutput=file=>stat(file)?.isFile()?fs.readFileSync(file):null
const ensureDir=file=>stat(file)?.isDirectory()?file:folder(file)
const targetKey=file=>process.platform==='win32'?file.toLowerCase():file
const intermediates=['aux','toc','lof','lot','out','bbl']
function loadManifest(file){
  const s=stat(file)
  if(!s?.isFile()||s.size>32*1024**2)return {}
  try{return JSON.parse(fs.readFileSync(file).toString())||{}}
  catch(e){if(e instanceof SyntaxError)return {};throw e}
}

function intermediateHashes(dest){
  const result={}
  for(const ext of intermediates){
    const file=dest+'.'+ext,s=stat(file)
    if(s?.isFile()&&s.size<=16*1024**2)result[ext]=digest(fs.readFileSync(file))
  }
  return result
}

// A missing or truncated manifest has no reliable list of removed inputs.
// Only reconcile the compiler-owned mirror, never the project directory.
function recoverMirror(mirror,targets){
  if(targetKey(fs.realpathSync(mirror))!==targetKey(path.resolve(mirror)))throw Error('编译缓存路径不可用。')
  function visit(dir){
    for(const entry of fs.readdirSync(dir,{withFileTypes:true})){
      const file=path.join(dir,entry.name)
      if(entry.isSymbolicLink())throw Error('不能使用包含符号链接的编译缓存。')
      if(entry.isDirectory())visit(file)
      else if(entry.isFile()&&!targets.has(targetKey(file)))fs.unlinkSync(file)
    }
  }
  visit(mirror)
}

// Use only the previous successful run's intact hints. An edited .aux file
// contains TeX code, so never feed it back to the next compilation.
function reuseIntermediates(dest,cwd,targets,expected){
  for(const ext of intermediates){
    const from=dest+'.'+ext,to=path.join(cwd,path.basename(from))
    const src=stat(from)
    if(!targets.has(targetKey(to))){
      const bytes=expected?.[ext]&&src?.isFile()&&src.size<=16*1024**2?fs.readFileSync(from):null
      if(bytes&&digest(bytes)===expected[ext])atomic(to,bytes)
      else if(stat(to)?.isFile())fs.unlinkSync(to)
    }
    if(src?.isFile())fs.unlinkSync(from)
  }
}

// Save the compiler's own reference index along with the exact PDF and SyncTeX
// it describes. Later edits to auxiliary files must not change a cache hit.
function outputKey({hashes,copies,fingerprint,report,pdfHash,syncHash,notation,hints}){
  return digest(JSON.stringify([hashes,copies,fingerprint,report,pdfHash,syncHash,notation,hints]))
}
function restoreNotation(notation){
  if(!notation)return undefined
  return {
    ...notation,
    labels:Object.assign(Object.create(null),notation.labels),
    citations:Object.assign(Object.create(null),notation.citations)
  }
}

export class Compiler {
  constructor({res,data,tools,cache}) {
    this.res=res;this.tools=tools;this.data=data;this.cache=cache
    this.tex=new TexRuntime(res,data,cache)
    this.tail=Promise.resolve()
    this.ticket=0
    this.positionCache=null
  }
  async getCache() {
    return this.cache=(await this.tex.prepare(false)).cache
  }
  run(snapshot,force=false) {
    // A build that has not even started is obsolete after a newer preview
    // request. Let the active process finish writing to its private mirror.
    const ticket=++this.ticket
    const work=this.tail.then(async()=>{
      if(ticket!==this.ticket)return {superseded:true}
      const result=await this.build(snapshot,force,ticket)
      return ticket===this.ticket?result:{superseded:true}
    })
    this.tail=work.catch(()=>{})
    return work
  }
  cancel(){this.ticket++;this.child?.kill()}
  positions(base,compressed,files,fingerprint,syncHash){
    if(!compressed)return []
    const key='sync-v1/'+fingerprint+'/'+syncHash
    if(this.positionCache?.key===key)return this.positionCache.points
    const file=path.join(base,'positions.json')
    let points
    // Never mix geometry from different compilation outputs or source snapshots.
    // The cache is optional. A missing, truncated or outdated file is rebuilt.
    try{
      const s=stat(file)
      if(s?.isFile()&&s.size<=24000000){
        const stored=fs.readFileSync(file).toString()
        if(stored.startsWith(key+'\n')){
          const payload=stored.slice(key.length+1+65)
          if(digest(payload)===stored.slice(key.length+1,key.length+65)){
            const value=JSON.parse(payload)
            if(Array.isArray(value))points=value
          }
        }
      }
    }catch{}
    if(!points){
      points=parseSync(zlib.gunzipSync(compressed,{maxOutputLength:100*1024**2}).toString('utf8'),files)
      if(points.length>200&&points.length<140000){
        try{
          const payload=JSON.stringify(points)
          if(payload.length<23000000)atomic(file,key+'\n'+digest(payload)+'\n'+payload)
        }catch{} // Continue to show the PDF on a read-only or full cache drive.
      }
    }
    this.positionCache=points.length<=140000?{key,points}:null
    return points
  }
  async build({id,root,entry,files,assets,settings},force,ticket=this.ticket) {
    const t=performance.now()
    const engine=settings.engine, exe=this.tools[engine]
    if(!['tectonic','xelatex','pdflatex','lualatex'].includes(engine)||!exe)throw Error('未找到 '+engine+'。请在项目设置中选择已安装的编译器。')
    if(!Object.hasOwn(files,entry)||!/\.(?:tex|ltx)$/i.test(entry))throw Error('请先选择有效的入口文件。')
    const base=ensureDir(inside(this.data,'build/'+id+'/'+digest(engine+'/'+entry).slice(0,10)))
    const cache=inside(base,'manifest.json')
    const mirror=inside(base,'src')
    const existing=stat(mirror)?.isDirectory()
    if(!existing)folder(mirror)
    const out=ensureDir(inside(base,'out'))
    const source=inside(mirror,entry)
    const cwd=ensureDir(path.dirname(source))
    const main=path.basename(source)
    if(main.startsWith('-'))throw Error('入口文件名不能以减号开头。')
    const stem=path.parse(main).name
    const dest=path.join(out,stem)
    const pdfPath=dest+'.pdf', syncPath=dest+'.synctex.gz'
    const hashes=Object.create(null),copies=Object.create(null),targets=new Set()
    const saved=loadManifest(cache)
    const intact=!!saved.key&&saved.key===outputKey(saved)
    const last=intact?saved:{}
    let changed=0,total=0
    for(const [f,txt] of Object.entries(files)){
      if(typeof txt!=='string')continue
      const sig=digest(txt)
      hashes[f]=sig
      const target=f===entry?source:inside(mirror,f)
      targets.add(targetKey(target))
      const previous=stat(target)
      if(last.hashes?.[f]!==sig||!previous?.isFile()||last.copies?.[f]!==stamp(previous)){
        atomic(target,txt);changed++
        copies[f]=stamp(stat(target))
      }else copies[f]=last.copies[f]
    }
    for(const a of assets){
      const src=inside(root,a.name), target=inside(mirror,a.name)
      if(!has(src))throw Error('附件已移动，请重新载入项目 · '+a.name)
      const st=fs.statSync(src)
      if(!st.isFile()||st.size>256*1024**2)continue
      if((total+=st.size)>1536*1024**2)throw Error('附件总量超过 1.5 GB，请选择精简后的论文目录。')
      if(target===path.join(cwd,stem+'.pdf'))continue
      const sig=stamp(st)
      hashes[a.name]=sig
      targets.add(targetKey(target))
      const previous=stat(target)
      if(last.hashes?.[a.name]!==sig||!previous?.isFile()||last.copies?.[a.name]!==stamp(previous)){
        folder(path.dirname(target))
        fs.copyFileSync(src,target)
        if(stamp(fs.statSync(src))!==sig)throw Error('附件在编译时发生变动，请重试 · '+a.name)
        copies[a.name]=stamp(stat(target))
        changed++
      }else copies[a.name]=last.copies[a.name]
    }
    if(existing&&!intact)recoverMirror(mirror,targets)
    for(const f of Object.keys(last.hashes||{})){
      if(Object.hasOwn(hashes,f))continue
      const p=inside(mirror,f)
      if(!targets.has(targetKey(p))&&stat(p)?.isFile()){fs.unlinkSync(p);changed++}
    }
    const finalize=(report,cached,pdf,compressed,syncHash,notation)=>{
      const sync=report.ok?this.positions(base,compressed,files,report.fingerprint,syncHash):[]
      const bytes=pdf?pdf.byteLength===pdf.buffer.byteLength?new Uint8Array(pdf.buffer):new Uint8Array(pdf):null
      return {...report,bytes,sync,notation,engine,cached,changed,duration:Math.round(performance.now()-t)}
    }
    const inputs=Object.entries(hashes).sort(([a],[b])=>a.localeCompare(b))
    const identity=[engine,entry,exe,stamp(stat(exe)),engine==='tectonic'&&[!!settings.onlineTex,this.tex.identity()]]
    const fingerprint=digest(JSON.stringify(['build-v2',identity,inputs]))
    const valid=last.report?.ok&&last.report.fingerprint===last.fingerprint
    if(!force&&!changed&&last.fingerprint===fingerprint&&valid){
      const pdf=readOutput(pdfPath),compressed=readOutput(syncPath)
      if(pdf&&digest(pdf)===last.pdfHash&&(compressed?digest(compressed):null)===last.syncHash){
        return finalize(last.report,true,pdf,compressed,last.syncHash,restoreNotation(last.notation))
      }
    }
    atomic(cache,JSON.stringify({hashes,copies,fingerprint}))
    // These files belong to the private build directory only. An old PDF must never pass as a new build.
    for(const f of [pdfPath,syncPath])if(has(f))fs.unlinkSync(f)
    const opts={cwd,timeout:settings.onlineTex?240000:100000,track:p=>this.child=p}
    let run,log=''
    if(engine==='tectonic'){
      const {cache:cacheDir,bundle}=await this.tex.prepare(!settings.onlineTex)
      this.cache=cacheDir
      if(ticket!==this.ticket)return {superseded:true}
      const args=['--untrusted','--color','never','--synctex','--keep-logs','--keep-intermediates','--outdir',out]
      if(!settings.onlineTex)args.push('--only-cached')
      if(!settings.onlineTex&&bundle)args.push('--bundle',bundle)
      reuseIntermediates(dest,cwd,targets,valid?last.hints:null)
      run=await execute(exe,[...args,main],{...opts,env:{...(cacheDir?{TECTONIC_CACHE_DIR:cacheDir}:{}),TECTONIC_UNTRUSTED_MODE:'1'}})
      log=shorten(run.stdout+'\n'+run.stderr)
    } else {
      const env={openin_any:'p',openout_any:'p',shell_escape:'f',TEXMFOUTPUT:out}
      const command=async()=>{
        const ret=await execute(exe,['-no-shell-escape','-file-line-error','-interaction=nonstopmode','-halt-on-error','-synctex=1','-output-directory='+out,main],{...opts,env})
        log+=shorten(ret.stdout+'\n'+ret.stderr)+'\n'
        return ret
      }
      run=await command()
      if(run.code===0) {
        const aux=has(dest+'.aux')?fs.readFileSync(dest+'.aux','utf8'):''
        const bib=has(dest+'.bcf')?'biber':aux.includes('\\bibdata')?'bibtex':''
        if(bib&&this.tools[bib]){
          const ret=await execute(this.tools[bib],[stem],{...opts,cwd:out,env:{...env,BIBINPUTS:cwd+path.delimiter,BSTINPUTS:cwd+path.delimiter}})
          log+=shorten(ret.stdout+ret.stderr)
          if(ret.code!==0)run=ret
          else run=await command()
        }
        if(run.code===0)run=await command()
      }
    }
    const output=run.code===0?readOutput(pdfPath):null
    const ok=!!output&&output.length>100&&output.subarray(0,5).toString()==='%PDF-'
    if(!ok&&engine==='tectonic'&&!settings.onlineTex&&/not found|locate|could not open|not available|couldn't find|bundle|cached|missing|no such file|cannot find/i.test(log))log+='\n提示：当前仅使用离线 TeX 资源。若缺少宏包，可在项目设置中允许下载 TeX 宏包后重试。'
    if(!ok&&engine==='tectonic'&&/(?:PK font|font for TFM) "bbm/i.test(log))log+='\n数学字体 bbm 需要当前引擎无法生成的位图字体。请使用支持该字体的 TeX Live 引擎，或在源码中按需要改用 dsfont 和 \\mathds。'
    const diagnostics=parseDiagnostics(log,files,entry)
    const report={ok,log,diagnostics,stamp:Date.now(),fingerprint}
    const pdf=ok?output:null,compressed=ok?readOutput(syncPath):null
    const notation=ok?readCompiledNotation(dest):undefined
    const hints=ok&&engine==='tectonic'?intermediateHashes(dest):undefined
    const record={hashes,copies,fingerprint,report,pdfHash:pdf&&digest(pdf),syncHash:compressed&&digest(compressed),notation,hints}
    const result=finalize(report,false,pdf,compressed,record.syncHash,notation)
    atomic(cache,JSON.stringify({...record,key:outputKey(record)}))
    result.duration=Math.round(performance.now()-t)
    return result
  }
}
