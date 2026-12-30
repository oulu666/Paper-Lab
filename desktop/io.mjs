import path from 'node:path'
import os from 'node:os'
import fs from 'node:fs'
import {createHash,randomUUID} from 'node:crypto'
import {spawn} from 'node:child_process'

export const digest=content=>createHash('sha256').update(content).digest('hex')
export const slash=f=>f.replaceAll('\\','/')
export const folder=p=>{fs.mkdirSync(p,{recursive:true});return p}
export const readJSON=(p,otherwise)=>fs.existsSync(p)?JSON.parse(fs.readFileSync(p,'utf8')):otherwise

export function atomic(p,content,{expect}={}) {
  folder(path.dirname(p))
  const tmp=path.join(path.dirname(p),'.ps-'+randomUUID()+'.tmp')
  try {
    fs.writeFileSync(tmp,content,{flag:'wx'})
    // A newly created document may be held briefly by an indexer. Always
    // recheck the original bytes after a retry, before the atomic rename.
    const pauses=[15,30,60,100,180]
    for(let attempt=0;;attempt++){
      try {
        if(expect!==undefined && (!fs.existsSync(p)||fs.lstatSync(p).isSymbolicLink()||digest(fs.readFileSync(p))!==expect))throw Error('磁盘上的文件已改变。写入已取消，请保留当前草稿并重新载入。')
        fs.renameSync(tmp,p)
        break
      } catch (e){
        if(!['EPERM','EBUSY','EACCES'].includes(e.code))throw e
        if(attempt>=pauses.length)throw Error(path.basename(p)+' 正被占用或没有写入权限。请保留当前草稿，关闭占用程序后重试。')
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,pauses[attempt])
      }
    }
  } finally { if(fs.existsSync(tmp))fs.unlinkSync(tmp) }
}
export const putJSON=(p,data)=>atomic(p,JSON.stringify(data,null,2))

const allowedText=/\.(?:tex|ltx|bib|sty|cls|bst|clo|bbx|cbx|def|tikz|pgf|txt|md|csv|tsv|bbl|cfg|dat|ltx|texi|ist|biblatex|fd|lbx)$/i
const allowedAsset=/\.(?:pdf|png|jpe?g|eps|ps|svg|webp|tif{1,2}|ttf|otf|ttc|woff2?|ico|bmp|mps|json|lua|eps_tex|pdf_tex|pdftex|map|pfb|tfm|vf|enc|cmap|afm|bst|xmpdata|xmp|gls|ind)$/i
const ignored=/^(?:\.|node_modules$|__pycache__$|venv$|target$|dist$|build$|out$|release$|cache$|__MACOSX$|\.?paperlab$)/i
export const editableName=/\.(?:tex|ltx|bib|sty|cls|txt|md|csv|tsv|bst|tikz|pgf|dat|bbl|cfg)$/i
export function safeRelative(name) {
  if(typeof name!=='string'||!name||name.length>450||/[:*?"<>|\0-\x1f\\]/.test(name)||path.isAbsolute(name)||name.split('/').some(s=>!s||s.startsWith('.')||/[\s.]$/.test(s)||/^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(s))) throw Error('只允许使用项目内的相对路径，例如 sections/method.tex。')
  return name
}
export function inside(root,relative) {
  safeRelative(relative)
  let p=root
  for(const s of relative.split('/')){
    p=path.join(p,s)
    if(fs.lstatSync(p,{throwIfNoEntry:false})?.isSymbolicLink())throw Error('不能通过符号链接读写项目文件。')
  }
  if(path.relative(root,p).startsWith('..') || !p.startsWith(root+path.sep))throw Error('路径超出项目。')
  return p
}
export function scan(root) {
  const files={}, meta={}, assets=[], skipped=[]
  let seen=0,bytes=0
  const walk=(dir,depth)=>{
    if(depth>14)return
    for(const dirent of fs.readdirSync(dir,{withFileTypes:true})){
      if(ignored.test(dirent.name)||dirent.isSymbolicLink())continue
      const abs=path.join(dir,dirent.name)
      const f=slash(path.relative(root,abs))
      if(dirent.isDirectory()){walk(abs,depth+1);continue}
      if(!dirent.isFile()||!(allowedText.test(f)||allowedAsset.test(f))||/^(?:credentials?|secrets?|auth|config\.local|package-lock)\.json$/i.test(dirent.name))continue
      if(++seen>6000)throw Error('目录中项目文件过多，请直接选择包含论文的文件夹。')
      const st=fs.statSync(abs)
      if(allowedText.test(f)&&st.size<=5*1024**2&&bytes+st.size<=42*1024**2) {
        const buf=fs.readFileSync(abs)
        const bom=buf[0]===239&&buf[1]===187&&buf[2]===191
        const src=buf.toString('utf8',bom?3:0)
        if(!src.includes('\uFFFD')&&!src.includes('\x00')){
          files[f]=src.replace(/\r\n/g,'\n')
          meta[f]={bom,eol:src.includes('\r\n')?'\r\n':'\n',hash:digest(buf),size:st.size,mtime:st.mtimeMs}
          bytes+=st.size
          continue
        }
        skipped.push(f+' 非 UTF-8 编码，只读')
      } else if (allowedText.test(f)) skipped.push(f+' 文件过大，只读')
      if(st.size>256*1024**2){skipped.push(f+' 超过 256 MB');continue}
      assets.push({name:f,size:st.size,mtime:st.mtimeMs})
    }
  }
  walk(root,0)
  const tex=Object.keys(files).filter(f=>/\.(?:tex|ltx)$/i.test(f))
  const entry=tex.find(f=>f.toLowerCase()==='main.tex'&&/\\documentclass/.test(files[f]))||tex.find(f=>/^\s*\\documentclass/m.test(files[f]))||tex[0]
  if(!entry)throw Error('目录中没有可编辑的 .tex 文件。请选取 LaTeX 项目根目录，或新建项目。')
  return {files,meta,assets,entry,skipped}
}

export function encode(text,meta){
  return Buffer.from((meta?.bom?'\uFEFF':'')+text.replace(/\r?\n/g,meta?.eol||'\n'),'utf8')
}

export function executable(name,extra=[]) {
  const ext=process.platform==='win32'?'.exe':''
  const locs=[...extra,...(process.env.PATH||'').split(path.delimiter).filter(x=>x&&path.isAbsolute(x)).map(p=>path.join(p,name+ext))]
  return locs.find(f=>f&&path.isAbsolute(f)&&fs.existsSync(f)&&fs.statSync(f).isFile())||''
}
export function detectTools(res){
  const home=os.homedir(), local=process.env.LOCALAPPDATA||path.join(home,'AppData','Local')
  const npm=process.env.APPDATA||path.join(home,'AppData','Roaming')
  const native=path.join(npm,'npm','node_modules','@openai','codex','node_modules','@openai','codex-win32-x64','vendor','x86_64-pc-windows-msvc','bin','codex.exe')
  const dshBins=process.platform!=='win32'?[path.join(home,'.local','bin','dsh')]:[
    ...[path.join(local,'Programs'),path.join(home,'AppData','Local','Programs'),process.env.ProgramFiles].filter(Boolean).map(base=>path.join(base,'DeepSeek Harness','resources','runtime','cli','bin','dsh.cmd')),
    path.join(home,'.local','bin','dsh.exe'),path.join(npm,'npm','dsh.cmd'),
    ...(process.env.PATH||'').split(path.delimiter).filter(dir=>path.isAbsolute(dir)).map(dir=>path.join(dir,'dsh.cmd'))
  ]
  return {
    tectonic:executable('tectonic',[path.join(res,'runtime','tectonic.exe')]),
    xelatex:executable('xelatex'),pdflatex:executable('pdflatex'),lualatex:executable('lualatex'),bibtex:executable('bibtex'),biber:executable('biber'),
    codex:executable('codex',[native,path.join(home,'.local','bin','codex.exe'),path.join(home,'.cargo','bin','codex.exe')]),
    dsh:executable('dsh',dshBins),
    agy:executable('agy',[path.join(home,'.local','bin','agy.exe'),path.join(home,'.agy','bin','agy.exe'),path.join(local,'Programs','agy','agy.exe'),path.join(home,'.local','bin','agy')]),
    ollama:executable('ollama',[path.join(local,'Programs','Ollama','ollama.exe')])
  }
}

// 桌面版的命令行可能不在PATH中 仅在普通检测失败后按需查询
export async function packagedCodex(){
  if(process.platform!=='win32'||!process.env.SystemRoot)return ''
  try{
    const ps=path.join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe')
    const r=await execute(ps,['-NoProfile','-NonInteractive','-Command',
      '[Console]::OutputEncoding=[Text.Encoding]::UTF8; Get-AppxPackage -Name OpenAI.Codex | Select-Object -First 1 -ExpandProperty InstallLocation'],
      {timeout:12000,limit:4000})
    const base=r.stdout.trim()
    if(r.code!==0||!path.isAbsolute(base)||!/^OpenAI\.Codex_[\w.-]+$/i.test(path.basename(base)))return ''
    const cli=path.join(base,'app','resources','codex.exe')
    return fs.statSync(cli).isFile()?cli:''
  }catch{return ''}
}

export function execute(exe,args,{cwd,input='',env={},timeout=120000,timeoutMessage,limit=3000000,signal,track}={}){
  if(!exe) throw Error('没有找到相应的本机程序。')
  return new Promise((resolve,reject)=>{
    if(signal?.aborted)return reject(Error('已取消'))
    const proc=spawn(exe,args,{cwd,env:{...process.env,...env},shell:false,windowsHide:true,stdio:['pipe','pipe','pipe']})
    track?.(proc)
    let stdout='',stderr='',timedOut=false
    const append=(s,d)=>{const next=s+d;return next.length>limit?next.slice(-limit):next}
    proc.stdout.setEncoding('utf8');proc.stderr.setEncoding('utf8')
    proc.stdout.on('data',d=>stdout=append(stdout,d))
    proc.stderr.on('data',d=>stderr=append(stderr,d))
    const kill=()=>{if(proc.exitCode==null)proc.kill()}
    const timer=setTimeout(()=>{timedOut=true;kill()},timeout)
    signal?.addEventListener('abort',kill,{once:true})
    const end=()=>{clearTimeout(timer);signal?.removeEventListener('abort',kill);track?.(null)}
    proc.on('error',e=>{end();reject(e)})
    proc.on('close',code=>{
      end()
      if(timedOut)return reject(Error(timeoutMessage||'运行超时，请检查编译日志或模型状态。'))
      if(signal?.aborted)return reject(Error('已取消'))
      resolve({code,stdout,stderr})
    })
    proc.stdin.on('error',()=>{})
    proc.stdin.end(input)
  })
}
