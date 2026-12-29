import {isTex,stripComments} from './inspection.mjs'

const folder=file=>file.slice(0,file.lastIndexOf('/')+1)
const relative=file=>typeof file==='string'&&file.length<=450&&!/[:\\\x00-\x1f|]/.test(file)&&file.split('/').every(s=>s&&!s.startsWith('.'))
const known=(files,file)=>relative(file)&&Object.hasOwn(files,file)&&typeof files[file]==='string'
const blank=s=>s.replace(/[^\r\n]/g,' ')

const publicSyntax=src=>src.replace(/\\begin\{(verbatim\*?|Verbatim|lstlisting|minted)\}[\s\S]*?(?:\\end\{\1\}|$)|\\verb\*?([^\sA-Za-z]).*?\2/g,blank)
function hideDisabled(src){
  if(!/\\if(?:false|true)\b/.test(src))return src
  const stack=[]
  let result='',last=0,hidden=-1,depth=0
  for(const m of publicSyntax(src).matchAll(/(?<!\\)\\(if[a-zA-Z]*|else|fi)\b/g)){
    const cmd=m[1]
    if(cmd.startsWith('if'))stack.push(cmd)
    if(hidden<0&&(cmd==='iffalse'||cmd==='else'&&stack.at(-1)==='iftrue')){
      hidden=m.index
      depth=stack.length
    }else if(hidden>=0&&stack.length===depth&&(cmd==='fi'||cmd==='else')){
      const end=m.index+m[0].length
      result+=src.slice(last,hidden)+blank(src.slice(hidden,end))
      last=end
      hidden=-1
    }
    if(cmd==='fi')stack.pop()
  }
  return result+src.slice(last,hidden===-1?src.length:hidden)+(hidden===-1?'':blank(src.slice(hidden)))
}

// Mask non-rendered material without changing UTF-16 offsets or source lines.
export function manuscriptText(src){
  const visible=hideDisabled(stripComments(src).replace(/\\begin\{comment\}[\s\S]*?(?:\\end\{comment\}|$)/g,blank))
  const end=/\\end\s*\{document\}|\\endinput\b/.exec(publicSyntax(visible))
  return end?visible.slice(0,end.index+end[0].length):visible
}

// Resolve literal paths from the actual main file or the including chapter.
// Never guess another project by basename when a target is absent.
export function manuscriptScope(files,entry){
  const sources=new Map(),libraries=new Set()
  if(!known(files,entry)||!isTex(entry))return {sources,libraries}
  const root=folder(entry)
  function resolve(file,value,ext){
    let name=value.trim().replace(/^(?:\.\/)+/,'')
    if(!relative(name))return
    if(ext==='bib'?!/\.bib$/i.test(name):!isTex(name))name+='.'+ext
    return [root+name,folder(file)+name].find(f=>known(files,f))
  }
  const pending=[entry]
  let includeOnly
  while(pending.length){
    const file=pending.pop()
    if(sources.has(file))continue
    const src=manuscriptText(files[file])
    sources.set(file,src)
    const links=publicSyntax(src)
    if(file===entry){
      const only=links.match(/\\includeonly\s*\{([^{}]*)\}/)
      if(only)includeOnly=new Set(only[1].split(',').map(s=>resolve(file,s,'tex')))
    }
    const next=[]
    for(const m of links.matchAll(/(?<!\\)\\(input|include|subfile)\s*\{([^{}]+)\}/g)){
      const hit=resolve(file,m[2],'tex')
      if(hit&&(m[1]!=='include'||!includeOnly||includeOnly.has(hit)))next.push(hit)
    }
    for(let i=next.length-1;i>=0;i--)pending.push(next[i])
    for(const m of links.matchAll(/(?<!\\)\\(?:bibliography|addbibresource|addglobalbib|addsectionbib)\s*(?:\[[^\]]*\]\s*)?\{([^{}]+)\}/g)){
      for(const name of m[1].split(',')){
        const hit=resolve(file,name,'bib')
        if(hit)libraries.add(hit)
      }
    }
  }
  return {sources,libraries}
}

const confidential=/(?:^|[^a-z0-9])(?:secrets?|private|credentials?|auth|oauth|passwords?|passwd|api[ _.-]?keys?|(?:access|refresh|auth|bearer|session)[ _.-]?token|emails?|e[ _.-]?mail|phone|mobile|address|patients?|ssn|passport|national[ _.-]?id|user[ _.-]?id|full[ _.-]?name|date[ _.-]?of[ _.-]?birth|personal|pii|confidential|contacts?)(?![a-z0-9])|密钥|密码|私密|隐私|凭据|机密|保密|个人信息|身份证|证件号|护照|银行卡|手机号|联系方式|电话|邮箱|住址|姓名/i
const sensitiveName=/(?:^|[ /_.-])(?:token|tokens|keys?|secretkey|backup|backups|archive|archived|trash|customer|customers|accounts|client[_-]secret)(?:[ /_.-]|$)|归档|备份|密级|名单/i
const sensitiveContent=/[\w.+-]@[\w.-]+\.[a-z]{2,}|-----BEGIN [A-Z ]*PRIVATE KEY-----|\b(?:sk-[a-z0-9_-]{16,}|gh[pousr]_[a-z0-9]{20,})|(?:^|[,\t])\s*"?1[3-9][0-9]{9}"?\s*(?:[,\t]|$)/im

// Preview and transport use the same eligibility rules, ordering and limit.
export function dataSampleFiles(files,entry,scope=manuscriptScope(files,entry)){
  if(!scope.sources.size)return []
  const root=folder(entry)
  const activeDirs=new Set([root])
  const inactiveDirs=new Set()
  const activeData=new Set(),inactiveData=new Set()
  for(const file of Object.keys(files)){
    if(!file.startsWith(root)||!isTex(file))continue
    const active=scope.sources.has(file)
    const src=active?scope.sources.get(file):files[file]
    if(typeof src==='string'&&/\.(?:csv|tsv)/i.test(src)){
      // Sibling manuscripts may store their tables in the same data directory.
      for(const m of publicSyntax(active?src:manuscriptText(src)).matchAll(/\{([^{}]+?\.(?:csv|tsv))\s*\}/gi)){
        const name=m[1].trim().replace(/^(?:\.\/)+/,'')
        if(!relative(name))continue
        const path=[root+name,folder(file)+name].find(f=>known(files,f))
        if(path)(active?activeData:inactiveData).add(path)
      }
    }
    if(!active){inactiveDirs.add(folder(file));continue}
    for(let dir=folder(file);dir.length>root.length;dir=folder(dir.slice(0,-1)))activeDirs.add(dir)
  }
  const samples=[]
  for(const file of Object.keys(files).sort()){
    if(!file.startsWith(root)||!/\.(?:csv|tsv)$/i.test(file)||!known(files,file))continue
    let dir=folder(file)
    while(dir!==root&&!inactiveDirs.has(dir))dir=folder(dir.slice(0,-1))
    if(!activeData.has(file)&&(!activeDirs.has(dir)||inactiveData.has(file)))continue
    const sample=files[file].slice(0,5256)
    if(!sample.slice(0,5000).trim()||confidential.test(file)||sensitiveName.test(file)||confidential.test(sample)||sensitiveContent.test(sample))continue
    samples.push(file)
    if(samples.length===4)break
  }
  return samples
}

const publicField=/^\s*(?:author|editor|title|booktitle|journal|journaltitle|publisher|year|month|date|volume|number|pages|edition|doi|url|isbn|issn|eprint|archiveprefix|series|institution|organization)\s*=/i
function* citedRecords(src,keys){
  // Keep original positions while skipping unrelated entries and private manager fields.
  const open=/@([\w-]+)\s*([{(])/g
  let entry
  while((entry=open.exec(src))){
    const begin=open.lastIndex,close=entry[2]==='('?')':'}'
    let field=begin,depth=0,quoted=false,key='',text=''
    for(let i=begin;i<src.length;i++){
      const ch=src[i]
      if(ch==='\\'){i++;continue}
      if(!depth&&ch==='"')quoted=!quoted
      if(ch==='{'){depth++;continue}
      if(depth&&ch==='}'){depth--;continue}
      if(depth||quoted||ch!==','&&ch!==close)continue
      if(field===begin){
        key=src.slice(begin,i).trim()
        if(keys.has(key)&&ch===','&&!/^(?:comment|string|preamble)$/i.test(entry[1]))text=src.slice(entry.index,i+1)
      }else if(text){
        const part=src.slice(field,i)
        text+=(publicField.test(part)&&!/(?:file:\/\/|[A-Za-z]:[\\/]|\/(?:Users|home)\/)/i.test(part)?part:blank(part))+ch
      }
      field=i+1
      if(ch===close){
        if(text)yield {start:entry.index,text}
        break
      }
    }
    if(field===begin||src[field-1]!==close)break
    open.lastIndex=field
  }
}

export function* bibliographyRanges(files,scope){
  const keys=new Set()
  for(const src of scope.sources.values()){
    for(const m of publicSyntax(src).matchAll(/(?<!\\)\\[A-Za-z]*cite[A-Za-z]*\*?\s*(?:\[[^\]]*\]\s*){0,3}\{([^{}]*)\}/gi)){
      for(const key of m[1].split(','))if(key.trim()&&key.trim()!=='*')keys.add(key.trim())
    }
  }
  if(!keys.size)return
  for(const file of scope.libraries){
    if(confidential.test(file))continue
    const source=stripComments(files[file])
    let line=1,at=0
    for(const {start,text} of citedRecords(source,keys)){
      line+=source.slice(at,start).split('\n').length-1
      at=start
      yield {file,line,start,text}
    }
  }
}
