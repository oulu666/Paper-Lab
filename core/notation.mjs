// Display data only. Never rewrite a source string, model response or saved edit.
import {activeFiles,stripComments} from './inspection.mjs'

export function groupAt(s,i,open='{',close='}',limit=18000){
  while(i<s.length&&/\s/.test(s[i]))i++
  if(s[i]!==open)return null
  const start=++i
  let depth=1
  for(;i<s.length&&i-start<=limit;i++){
    if(s[i]==='\\'){i++;continue}
    if(s[i]===open)depth++
    else if(s[i]===close&&!--depth)return {body:s.slice(start,i),end:i+1}
  }
  return null
}

const forbidden=/\\(?:def|edef|gdef|xdef|let|futurelet|catcode|csname|endcsname|expandafter|noexpand|global|newcommand|renewcommand|providecommand|input|include|includegraphics|url|href|write|read|openin|openout|require|usepackage|directlua|special|html\w*|class|style|unicode|verb|loop|repeat)(?![a-zA-Z@])/i
const simpleNumber=/^[\p{L}\d][\p{L}\d.·:–-]{0,45}$/u
const keyPattern=/^[^{}\\\s,\x00-\x1f]{1,180}$/
function plainNumber(s){
  const num=s.trim()
  return simpleNumber.test(num)?num:''
}
function cleanAuthor(s){
  const name=s.replace(/\\&/g,'&').replace(/[{}]/g,'').replace(/~/g,' ').trim()
  return name.length<=120&&!/[\\<>\x00-\x1f]/.test(name)?name:''
}
// Read only the printable parts of LaTeX's own output. Never expand .aux instructions.
export function compiledNotation(aux='',log=''){
  const labels=Object.create(null),citations=Object.create(null)
  const bad=new Set(),seen=new Set()
  for(const m of log.slice(-3000000).matchAll(/(?:Reference|Citation)\s+[\x60'‘"]([^'’"\x60\n]+)['’"\x60][^\n]*(?:undefined|multiply defined)/gi))bad.add(m[1])
  for(const m of aux.slice(0,5000000).matchAll(/^\\(newlabel|bibcite)\s*\{([^{}]+)\}\s*\{/gm)){
    if(seen.size>16000)break
    const [,cmd,k]=m
    if(!keyPattern.test(k)||k.endsWith('@cref')||bad.has(k))continue
    const table=cmd==='newlabel'?labels:citations
    if(seen.has(cmd+k)){delete table[k];continue}
    seen.add(cmd+k)
    const g=groupAt(aux,m.index+m[0].length-1)
    if(!g)continue
    const num=groupAt(g.body,0)
    const number=plainNumber(num?.body??g.body)
    if(!number)continue
    const next=num&&groupAt(g.body,num.end)
    if(cmd==='newlabel')labels[k]={number,page:plainNumber(next?.body||'')}
    else {
      const authors=next&&groupAt(g.body,next.end)
      citations[k]={number,year:plainNumber(next?.body||''),author:cleanAuthor(authors?.body||'')}
    }
  }
  return {labels,citations}
}

const reserved=/^(?:begin|end|label|ref|cite|frac|left|right|text|ensuremath|mathbb|mathrm|operatorname|mathbf|mathit|href|url|def|newcommand|renewcommand|input|include|includegraphics|global|html.*|__proto__|constructor|prototype)$/
export function projectMacros(files={},entry=''){
  const defs=new Map()
  let room=1750000
  for(const file of activeFiles(files,entry)){
    if(room<=0||defs.size>=500)break
    const source=stripComments(files[file].slice(0,room))
        .replace(/\\begin\{(verbatim\*?|lstlisting|minted|comment)\}[\s\S]*?\\end\{\1\}/g,'')
    room-=source.length
    const start=/\\(newcommand|renewcommand|providecommand|DeclareMathOperator|def)(?![A-Za-z@])(\*)?\s*(?:\{\s*\\([A-Za-z]+)\s*\}|\\([A-Za-z]+))/g
    let hit,count=0
    while((hit=start.exec(source))&&count++<1500&&defs.size<500){
      const [,op,star,a,b]=hit,name=a||b
      if(reserved.test(name)||name.length>60||(op==='providecommand'&&defs.has(name)))continue
      let pos=start.lastIndex,n=0,optional
      if(op==='def'){
        while(n<6&&source.slice(pos,pos+2)==='#'+(n+1)){pos+=2;n++}
      }else{
        const arity=groupAt(source,pos,'[',']',5)
        if(arity){
          if(!/^[0-6]$/.test(arity.body.trim()))continue
          n=Number(arity.body);pos=arity.end
          const first=groupAt(source,pos,'[',']',140)
          if(first){optional=first.body;pos=first.end}
        }
      }
      const g=groupAt(source,pos,'{','}',1600)
      if(!g)continue
      start.lastIndex=g.end
      const body=op==='DeclareMathOperator'?'\\operatorname'+(star||'')+'{'+g.body+'}':g.body.trim()
      if(!body||forbidden.test(body)||forbidden.test(optional||'')||body.includes('^^')||/\\(?:begin|end)\s*\{(?![bpvBV]?matrix|cases|aligned|array)/.test(body))continue
      defs.set(name,{n,body,optional})
    }
  }
  return defs
}

function argumentAt(s,i){
  while(i<s.length&&/\s/.test(s[i]))i++
  if(s[i]==='{')return groupAt(s,i)
  const m=/^(?:\\[A-Za-z]+|\\.|[^\s{}$])/.exec(s.slice(i,i+80))
  return m?{body:m[0],end:i+m[0].length}:null
}
export function macroUse(text,end,def){
  const args=[]
  if(def.optional!==undefined){
    const o=groupAt(text,end,'[',']')
    args.push(o?.body??def.optional)
    if(o)end=o.end
  }
  while(args.length<def.n){
    const g=argumentAt(text,end)
    if(!g)return null
    args.push(g.body);end=g.end
  }
  if(!def.n&&text.slice(end,end+2)==='{}')end+=2
  let length=0
  const body=def.body.replace(/#([1-6])/g,(_,d)=>{
    const a=args[Number(d)-1]??''
    length+=a.length
    return length>16000?'':a
  })
  return length>16000?null:{body,end}
}

function expandAll(s,defs,state,active){
  if(s.length>18000||active.size>10||state.budget<0)throw Error('expansion length')
  const cmd=/\\([A-Za-z]+)/g
  let m,cursor=0,result=''
  while((m=cmd.exec(s))){
    const name=m[1],def=defs.get(name)
    if(!def)continue
    if(--state.steps<0||active.has(name))throw Error('recursive macro')
    const use=macroUse(s,cmd.lastIndex,def)
    if(!use)continue
    active.add(name)
    const expansion=expandAll(use.body,defs,state,active)
    active.delete(name)
    result+=s.slice(cursor,m.index)+expansion
    if(/[a-zA-Z]$/.test(expansion)&&/[a-zA-Z]/.test(s[use.end]||''))result+=' '
    cursor=cmd.lastIndex=use.end
    if(result.length>18000)throw Error('expansion length')
  }
  result+=s.slice(cursor)
  state.budget-=result.length
  return result
}
export function printableMath(tex,defs=new Map(),labels={},language='zh'){
  if(!tex||tex.length>16000||forbidden.test(tex)||tex.includes('^^'))return null
  let s
  try{s=expandAll(tex,defs,{steps:160,budget:72000},new Set())}catch{return null}
  if(forbidden.test(s)||s.length>18000)return null
  // Commands not implemented by KaTeX are reduced only when the visible meaning is known.
  s=s.replace(/\\(?:ensuremath|protect|allowbreak|nonumber|notag)(?![A-Za-z])/g,'')
    .replace(/\\textsc(?![A-Za-z])/g,'\\text')
    .replace(/\\(?:mathbbm|mathds)(?![A-Za-z])/g,'\\mathbb')
    // A model may use bare percentage signs in a one-line formula. Avoid
    // losing the rest of the formula to TeX's end-of-line comment syntax.
    .replace(/(\d)%(?=[^\n\r]*$)/g,'$1\\%')
    .replace(/\\label\s*\{[^{}]*\}/g,'')
    .replace(/\\(eqref|ref|pageref)\s*\{([^{}]+)\}/g,(m,cmd,key)=>{
      const l=Object.hasOwn(labels,key)?labels[key]:null,num=cmd==='pageref'?l?.page:l?.number
      return num&&simpleNumber.test(num)?(cmd==='eqref'?'('+num+')':num)
        :language==='en'?'\\text{[unresolved]}':'\\text{[编号待解析]}'
    })
    .trim()
  if(!s)return null
  return s
}

const autoTypes={
  zh:{tab:'表',fig:'图',eq:'式',sec:'节',app:'附录',lem:'引理',th:'定理',thm:'定理',prop:'命题'},
  en:{tab:'Table',fig:'Figure',eq:'Equation',sec:'Section',app:'Appendix',lem:'Lemma',th:'Theorem',thm:'Theorem',prop:'Proposition'}
}
export function referenceText(command,keys,notation,language='zh'){
  const cite=/cite/i.test(command)
  const ids=keys.split(',').map(k=>k.trim()).filter(Boolean)
  const records=cite?notation?.citations:notation?.labels
  const parts=ids.map(k=>{
    const rec=records&&Object.hasOwn(records,k)?records[k]:null
    if(!rec)return ''
    if(cite){
      if(rec.author&&rec.year){
        if(command==='citeauthor')return rec.author
        if(command==='citeyear')return rec.year
        return command==='citet'?rec.author+' ('+rec.year+')':rec.author+', '+rec.year
      }
      return rec.number
    }
    if(command==='pageref')return rec.page
    if(command==='eqref')return '('+rec.number+')'
    if(/^(?:auto|c|C|v|V)ref$/.test(command)){
      const type=autoTypes[language==='en'?'en':'zh'][k.split(':')[0]]
      return (typeof type==='string'?type+' ':'')+rec.number
    }
    return rec.number
  })
  if(!parts.length||parts.some(p=>!p))return null
  if(!cite)return parts.join(', ')
  const names=ids.every(k=>records[k]?.author&&records[k]?.year)
  const text=parts.join(names?(language==='en'?'; ':'；'):', ')
  if(command==='citealp'||command==='citealt'||command==='citeyear'||command==='citeauthor'||names&&command==='citet')return text
  return names?'('+text+')':'['+text+']'
}
