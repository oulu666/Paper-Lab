import {parseGlossary} from './guides.mjs'
import {lineOf} from './patches.mjs'

const regexEscape = s => s.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')
export const isTex = f => /\.(tex|ltx)$/i.test(f)
export function stripComments(s) {
  // Preserve offsets, including escaped percent characters and CRLF.
  return s.replace(/(^|[^\\\n])((?:\\\\)*)%[^\r\n]*/gm,(all,prefix,pairs)=>prefix+pairs+' '.repeat(all.length-prefix.length-pairs.length))
}
export function activeFiles(files,entry) {
  const visited=new Set()
  function walk(file){
    if(!file||visited.has(file)||!Object.hasOwn(files,file))return
    visited.add(file)
    const parent=file.includes('/')?file.slice(0,file.lastIndexOf('/')+1):''
    const root=entry?.includes('/')?entry.slice(0,entry.lastIndexOf('/')+1):''
    for(const m of stripComments(files[file]).matchAll(/\\(?:input|include|subfile)\s*\{([^{}]+)\}/g)) {
      const p=m[1].replace(/^\.\//,'').replace(/(?:\.tex)?$/,'.tex')
      const hit=[root+p,parent+p,p].find(x=>Object.hasOwn(files,x))
      walk(hit)
    }
  }
  if (entry) walk(entry)
  else for (const k of Object.keys(files)) if(isTex(k))walk(k)
  return [...visited]
}
export function sourceRows(files,entry) {
  const rows=[]
  for(const file of activeFiles(files,entry)){
    let start=0,line=1
    for(const raw of stripComments(files[file]).split('\n')){
      if(raw.trim())rows.push({file,line,start,text:raw.trimEnd()})
      start+=raw.length+1
      line++
    }
  }
  return rows
}
export function outline(files,entry){
  const nodes=[],seen=new Set()
  const chinese=/\\(?:documentclass(?:\[[^\]]+\])?\{ctex|renewcommand\s*\{\\abstractname\}\s*\{摘要\})/.test(stripComments(files[entry]||''))
  function visit(file){
    if(!file || seen.has(file) || !(file in files))return
    seen.add(file)
    const source=stripComments(files[file])
    let line=1
    for(const row of source.split('\n')){
      const input=row.match(/\\(?:input|include|subfile)\s*\{([^{}]+)\}/)
      if(input){
        const p=input[1].replace(/^\.\//,'').replace(/(?:\.tex)?$/,'.tex')
        const k=Object.keys(files).filter(isTex).find(k=>k===p||k.endsWith('/'+p))
        if(k)visit(k)
      }
      let match=row.match(/^\s*\\(chapter|section|subsection|subsubsection|part)\*?(?:\[[^\]]*\])?\{(.+)\}/)
      if(match) {
        const title=match[2].split('}\\label')[0].replace(/\\(?:[a-zA-Z]+)\*?/g,' ').replace(/[{}$]/g,'').replace(/\s+/g,' ').trim()
        const displayTitle=match[2].split('}\\label')[0].trim()
        if(displayTitle)nodes.push({file,line,title:title||displayTitle,displayTitle,level:match[1]==='subsubsection'?2:match[1]==='subsection'?1:0})
      } else if(/\\begin\{abstract\}|\\(?:bfseries|textbf\{)\s*(?:Abstract\b|摘要)/.test(row))nodes.push({file,line,title:chinese||row.includes('摘要')?'摘要':'Abstract',level:0})
      else if(/\\(?:begin\{thebibliography\}|printbibliography|bibliography\{)/.test(row))nodes.push({file,line,title:chinese?'参考文献':'References',level:0})
      line++
    }
  }
  visit(entry)
  return nodes
}

export function checkReferences(files,entry) {
  const entries=new Map(),bibitems=new Set(),keys=new Set(),labels=new Map(),refs=[],uses=[],issues=[]
  const add=(row,key,reason,kind)=>issues.push({file:row.file,line:row.line,key,reason,kind,start:row.start})
  for(const [file,src] of Object.entries(files)){
    if(!file.endsWith('.bib'))continue
    for(const m of stripComments(src).matchAll(/@(?!(?:preamble|string|comment)\b)[\w-]+\s*[{(]\s*([^\s,}]+)\s*,/gi)){
      const row={file,line:lineOf(src,m.index),start:m.index+m[0].lastIndexOf(m[1])}
      if(entries.has(m[1]))add(row,m[1],'文献库中存在重复键','duplicate')
      else entries.set(m[1],row)
    }
  }
  for(const file of activeFiles(files,entry)){
    const src=stripComments(files[file])
    const raw=/\\([a-zA-Z]*cite[a-zA-Z]*|bibitem|label|(?:auto|eq|page|name|c|C|v|V)?ref)\*?\s*(?:\[[^\]]*\]\s*){0,3}\{([^{}]*)\}/g
    for(const m of src.matchAll(raw)){
      const cmd=m[1]
      let offset=m.index+m[0].lastIndexOf('{')+1
      for(const part of m[2].split(',')){
        const key=part.trim()
        const start=offset+part.indexOf(key)
        offset+=part.length+1
        if(!key||key==='*'||key.includes('\\'))continue
        const row={file,line:lineOf(src,start),key,start}
        if(cmd==='label'){
          if(labels.has(key))add(row,key,'交叉引用标签重复','label')
          else labels.set(key,row)
        } else if(cmd==='bibitem'){
          if(bibitems.has(key))add(row,key,'文献列表条目重复','duplicate')
          bibitems.add(key)
        } else if(/cite/i.test(cmd)){keys.add(key);uses.push(row)}
        else refs.push(row)
      }
    }
  }
  for(const row of uses) if(!entries.has(row.key)&&!bibitems.has(row.key)) add(row,row.key,'未找到对应的 BibTeX 或 bibitem','missing')
  for(const row of refs) if(!labels.has(row.key))add(row,row.key,'未找到交叉引用标签','ref')
  return {used:keys.size,records:entries.size,inline:bibitems.size,labels:labels.size,issues,unused:[...entries.keys()].filter(k=>!keys.has(k))}
}

export function parseDiagnostics(output,files,entry) {
  const found=[], seen=new Set()
  for(const row of output.replaceAll('\\','/').split(/\r?\n/)){
    const loc=row.match(/^(?:warning: |error: )?(.+?):(\d+):\s*(.+)$/)
    const tail=loc?.[3]||row
    const lines=tail.match(/at lines? (\d+)/i)
    const overflow=tail.match(/Overfull\s+[/\\]([hv])box\s*\(([0-9.]+)pt too (?:wide|high)/i)
    const warning=/(?:undefined (?:references|citations)|(?:citation|reference) .+ undefined|multiply defined|missing character:|undefined control sequence|^! |^error:)/i.test(row)
    if(!overflow&&!warning) continue
    const f=loc?.[1]?.replace(/^\.\//,'')||entry
    const file=Object.keys(files).filter(isTex).find(k=>f===k||f+'.tex'===k||f.endsWith('/'+k)||k.endsWith('/'+f+'.tex'))||entry
    const line=Number(lines?.[1]||loc?.[2]||1)
    const type=overflow?overflow[1]+'box':'warning'
    const message=overflow?`超出${type==='hbox'?'栏宽':'页高'} ${Number(overflow[2]).toFixed(2)} pt`:tail.trim().slice(0,240)
    const key=file+':'+line+':'+message
    if(seen.has(key))continue
    seen.add(key)
    found.push({file,line,type,message})
  }
  return found.slice(0,200)
}

export function styleHits(files,entry,settings) {
  const rules=parseGlossary([settings.glossary,settings.guides?.terms||''].join('\n'))
  const checks=rules.map(({word,to})=>({word,to,re:new RegExp((/^\w/.test(word)?'(?<![a-zA-Z0-9_])':'')+regexEscape(word)+(/\w$/.test(word)?'(?![a-zA-Z0-9_])':''),'gu')}))
  const out=[]
  for(const row of sourceRows(files,entry)){
    for(const {word,to,re} of checks){
      for(const m of row.text.matchAll(re)){
        out.push({...row,start:row.start+m.index,word,to,message:to?`${word} → ${to}`:`${word} · 项目禁用词`})
        if(out.length>=250)return out
      }
    }
  }
  return out
}
