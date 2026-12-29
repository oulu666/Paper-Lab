// Tokenize mixed natural-language and TeX snippets. All positions are display-only.
import {groupAt,macroUse,printableMath,referenceText} from './notation.mjs'

const styles=new Map(Object.entries({
  textbf:'strong',bf:'strong',emph:'em',textit:'em',textsl:'em',textsc:'smallcaps',
  textrm:'normal',textnormal:'normal',textsf:'normal',text:'normal',mbox:'normal',
  texttt:'literal',underline:'under',sout:'strike',section:'strong',subsection:'strong',
  subsubsection:'strong',chapter:'strong',paragraph:'strong',caption:'normal',footnote:'normal',
  shortstack:'stack'
}))
const accents=new Map(Object.entries({
  '%':'%','&':'&','#':'#','_':'_','{':'{','}':'}','$':'$',' ':' ', ',':'\u2009', ':':'\u2005',
  ';':'\u2004','!':'',quad:'\u2003',qquad:'\u2003\u2003',enspace:'\u2002',thinspace:'\u2009',
  textasciitilde:'~',textbackslash:'\\',textasciicircum:'^',ldots:'…',dots:'…',
  textendash:'–',textemdash:'—',texttimes:'×',textdegree:'°',LaTeX:'LaTeX',TeX:'TeX',
  textless:'<',textgreater:'>',textbar:'|',copyright:'©',nbsp:'\u00a0',newline:'\n',
  allowbreak:'\u200b',xspace:' '
}))
const markerTypes=new Map(Object.entries({Table:'表号',Tables:'表号',Tab:'表号',Figure:'图号',Figures:'图号',Fig:'图号',Equation:'公式编号',Eq:'公式编号',Section:'章节编号',Sec:'章节编号',Appendix:'附录编号',Theorem:'定理编号',Algorithm:'算法编号',表:'表号',图:'图号',公式:'公式编号',章节:'章节编号',附录:'附录编号',定理:'定理编号',算法:'算法编号'}))
const englishMarkers={'表号':'table','图号':'figure','公式编号':'equation','章节编号':'section','附录编号':'appendix','定理编号':'theorem','算法编号':'algorithm'}
const textMath=/^(?:alpha|beta|gamma|delta|epsilon|varepsilon|zeta|eta|theta|vartheta|iota|kappa|lambda|mu|nu|xi|pi|varpi|rho|varrho|sigma|varsigma|tau|upsilon|phi|varphi|chi|psi|omega|Gamma|Delta|Theta|Lambda|Xi|Pi|Sigma|Upsilon|Phi|Psi|Omega|sum|prod|coprod|int|iint|iiint|oint|partial|nabla|infty|pm|mp|times|div|cdot|circ|bullet|dots|cdots|ldots|vdots|ddots|le|ge|leq|geq|leqslant|geqslant|neg|neq|ne|approx|equiv|sim|simeq|cong|ll|gg|propto|subseteq|supseteq|subset|supset|in|notin|ni|forall|exists|emptyset|varnothing|to|mapsto|implies|iff|rightarrow|leftarrow|Rightarrow|Leftarrow|leftrightarrow|Leftrightarrow|uparrow|downarrow|uparrow|cap|cup|vee|wedge|oplus|otimes|perp|mid|parallel|lceil|rceil|lfloor|rfloor|langle|rangle|dagger|ddagger|ast|star|checkmark|log|ln|exp|min|max|argmin|argmax|lim|sup|inf|sin|cos|det|Pr|top|bot|lVert|rVert|Vert|ell|hbar)$/
const oneArg=/^(?:mathcal|mathbb|mathbbm|mathds|mathscr|mathfrak|mathrm|mathbf|mathit|mathsf|mathtt|mathnormal|operatorname|boldsymbol|bm|hat|widehat|bar|overline|vec|tilde|widetilde|dot|ddot|sqrt|overbrace|underbrace|boxed|pmb|ensuremath)$/
const twoArgs=/^(?:[dt]?frac|[dt]?binom|overset|underset|stackrel)$/
const mathEnv=/^\\begin\s*\{(equation\*?|displaymath|math|align\*?|alignat\*?|aligned|alignedat|split|eqnarray\*?|multline\*?|gather\*?|gathered|cases|[pbBvV]?matrix|array|smallmatrix)\}/
const labelCmd=/^(?:ref|eqref|pageref|autoref|cref|Cref|vref|Vref|label|[a-zA-Z]*cite[a-zA-Z]*)$/
const escaped=(s,i)=>{
  let n=0
  while(i>0&&s[--i]==='\\')n++
  return n%2===1
}
function findClose(s,i,close){
  const last=Math.min(s.length,i+16000)
  for(let p=i;p<last;p++){
    if(s[p]!==close[0]||escaped(s,p))continue
    if(s.startsWith(close,p))return p
  }
  return -1
}
function atomEnd(s,i){
  while(i<s.length&&/[ \t]/.test(s[i]))i++
  if(s[i]==='{')return groupAt(s,i)?.end??-1
  const a=/^(?:\\[A-Za-z]+|\\.|[A-Za-z0-9*+\-])/.exec(s.slice(i,i+100))
  return a?i+a[0].length:-1
}
function scripts(s,i){
  for(let k=0;k<2&&/[_^]/.test(s[i]||'');k++){
    const end=atomEnd(s,i+1)
    if(end<0)return i
    i=end
  }
  return i
}
function envBody(env,inner){
  switch(env.replace('*','')){
    case 'equation':case 'displaymath':case 'math':return inner
    case 'align':case 'split':case 'eqnarray':return '\\begin{aligned}'+inner+'\\end{aligned}'
    case 'alignat':return '\\begin{alignedat}'+inner+'\\end{alignedat}'
    case 'multline':case 'gather':return '\\begin{gathered}'+inner+'\\end{gathered}'
    default:return '\\begin{'+env+'}'+inner+'\\end{'+env+'}'
  }
}
function readBare(s,cmd,end,defs){
  const definition=defs.get(cmd)
  if(definition){
    const use=macroUse(s,end,definition)
    if(!use)return null
    const body=use.body.replace(/^\{\s*\\(?:small|footnotesize|scriptsize|tiny)\s*([\s\S]*)\}$/,'$1')
    if(/^(?:\\(?:textsc|textbf|textit|texttt|emph|textsf|textrm|mbox|text)\s*\{|[^\x00-\x7f]|[A-Za-z0-9]{2,}(?![A-Za-z]))/.test(body)&&!/[\\][a-zA-Z]+[_^]/.test(body)){
      return {prose:body,end:use.end}
    }
    end=use.end
  }else{
    if(!textMath.test(cmd)&&!oneArg.test(cmd)&&!twoArgs.test(cmd))return null
    if(cmd==='sqrt'){const extra=groupAt(s,end,'[',']');if(extra)end=extra.end}
    const count=oneArg.test(cmd)?1:twoArgs.test(cmd)?2:0
    for(let j=0;j<count;j++){
      end=atomEnd(s,end)
      if(end<0)return null
    }
  }
  if(s.startsWith('{}',end))end+=2
  return {end:scripts(s,end)}
}
function cleanLiteral(s){return s.replace(/\\([#$%&_{}])/g,'$1').replace(/~(?=\S)/g,' ')}
function plainSnippet(s){
  return !s.includes('$')&&!s.includes('\\(')&&!s.includes('\\[')&&!/\\begin\s*\{/.test(s)
    &&/\\(?:sum|prod|geq?|leq?|math[a-z]+|frac|lambda|bar|int|Pr|infty)\b/.test(s)
    &&/[_^&]/.test(s)&&!/[一-鿿]/.test(s)
    &&!/[a-zA-Z]{4,}\s+[a-zA-Z]{3,}/.test(s.replace(/\\[a-zA-Z]+/g,''))
}
// Preserve display math spanning several lines when previewing a Markdown guide.
export function guideLines(input){
  const lines=(input||'').split('\n'),out=[]
  for(let i=0;i<lines.length;i++){
    let line=lines[i],trimmed=line.trimStart()
    const env=mathEnv.exec(trimmed)
    const start=env?.[0]||['$$','\\[','```'].find(open=>trimmed.startsWith(open))
    if(start){
      const close=env?'\\end{'+env[1]+'}':start==='\\['?'\\]':start
      if(!trimmed.slice(start.length).includes(close)){
        let j=i+1,n=line.length
        while(j<lines.length&&n<16000&&!lines[j].includes(close))n+=lines[j++].length+1
        if(j<lines.length&&n<16000){line=lines.slice(i,j+1).join('\n');i=j}
      }
    }
    out.push(line)
  }
  return out
}
export const hasNotation=s=>/[$\\_^]|(?:Table|Figure|Equation|Appendix|图|表)\s*\?{2}|[\x00-\x08\x0b\x0c\x0e-\x1f]/i.test(s||'')
export function readingParts(input,context={},depth=0,chain=new Set(),budget={tokens:1800,expanded:45000}){
  const raw=typeof input==='string'?input:''
  if(!raw)return []
  if(depth>9||budget.tokens<=0||raw.length>60000)return [{kind:'literal',text:raw}]
  // Keep ordinary line breaks. Do not display PDF control bytes as missing glyphs.
  const s=raw.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g,'\u200b')
  const defs=context.defs||new Map(),numbers=context.numbers,english=context.language==='en'
  const parts=[]
  function add(part){
    const prev=parts.at(-1)
    if(part.kind==='plain'&&prev?.kind==='plain'){prev.text+=part.text;return}
    budget.tokens--;parts.push(part)
  }
  const plain=text=>{if(text)add({kind:'plain',text})}
  function math(source,tex,block=false){
    const value=printableMath(tex,defs,numbers?.labels,context.language)
    if(value)add({kind:'math',source,tex:value,block})
    else add({kind:'literal',text:source})
  }
  if(depth===0&&plainSnippet(s)&&(/&/.test(s)||/\\\\/.test(s))&&!/\\(?:multicolumn|shortstack|tabcolsep)/.test(s)){
    math(s,'\\begin{aligned}'+s+'\\end{aligned}',true)
    return parts
  }
  const special=/[\\$~\x60*_^]|(?:\b(?:Tables?|Tab|Figures?|Fig|Equation|Eq|Section|Sec|Appendix|Theorem|Algorithm)|表|图|公式|章节|附录|定理|算法)\.?\s*~?\s*\(?\?{2}\)?|(?:tab|eq|fig|sec|app|th|thm|prop|lem|alg|proof|def):[\w.:/-]+|(?<![A-Za-z0-9_./-])[A-Za-z0-9_./-]{1,240}\.(?:tex|bib|sty|cls|csv|tsv|pdf)\b|[A-Za-z](?=[_^])/g
  const nested=(s,key=chain)=>readingParts(s,context,depth+1,key,budget)
  let pos=0
  while(pos<s.length&&budget.tokens>0){
    special.lastIndex=pos
    const found=special.exec(s)
    if(!found)break
    const i=found.index,token=found[0]
    plain(s.slice(pos,i))
    pos=special.lastIndex
    if(token.length>1){
      const mark=/^([A-Za-z一-鿿]+)\.?\s*~?\s*\(?\?{2}\)?$/.exec(token)
      if(mark&&markerTypes.has(mark[1])){
        const type=markerTypes.get(mark[1])
        add({kind:'missing',text:english?'Unresolved '+englishMarkers[type]+' number':type+'未解析',source:token})
      }else{
        const id=token.replace(/[.:]+$/,'')
        const label=numbers?.labels&&Object.hasOwn(numbers.labels,id)?numbers.labels[id]:null
        const title=label&&(english?'Compiled number '+label.number+(label.page?' · page '+label.page:'')
          :'当前编译编号 '+label.number+(label.page?' · 第 '+label.page+' 页':''))
        add({kind:'identifier',text:id,source:title||id})
        plain(token.slice(id.length))
      }
      continue
    }
    if(token==='`'){
      const fence=s.startsWith('```',i)?'```':'`'
      const end=s.indexOf(fence,i+fence.length)
      if(end>i+fence.length){
        const body=s.slice(i+fence.length,end)
        if(fence==='`'&&/^(?:[a-z]+:|[\w./-]+\.(?:tex|bib|sty|csv|tsv|pdf))/.test(body))add({kind:'identifier',text:body,source:body})
        else if(fence==='`'&&(/^(?:\$|\\(?:\(|\[)|(?:Table|Figure|Eq\.?|图|表|公式)\s*\?\?)/.test(body)
          ||/^\\[A-Za-z]+/.test(body)||/^[A-Za-z][_^][\w{}^\\]+$/.test(body))){
          const inline=nested(body)
          if(inline.some(p=>!['plain','literal'].includes(p.kind)))add({kind:'normal',children:inline})
          else add({kind:'literal',text:body})
        }
        else add({kind:'literal',text:body})
        pos=end+fence.length
      }else plain(token)
      continue
    }
    if(token==='*'&&s.startsWith('**',i)){
      const end=s.indexOf('**',i+2)
      if(end>i+2){add({kind:'strong',children:nested(s.slice(i+2,end))});pos=end+2;continue}
    }
    if(token==='~'){plain(i>0&&s[i-1]!==' '&&/^[\\A-Za-z0-9$]/.test(s.slice(pos,pos+1))?'\u00a0':'~');continue}
    if(token==='$'||token==='\\'&&['[','('].includes(s[pos])){
      const open=token==='$'?s.startsWith('$$',i)?'$$':'$':s.slice(i,i+2)
      const close=open==='\\['?'\\]':open==='\\('? '\\)':open
      const start=i+open.length,end=findClose(s,start,close)
      const body=end>start?s.slice(start,end):''
      const price=open==='$'&&/^\d/.test(body)&&/\s$/.test(body)&&/\d/.test(s[end+1]||'')
      if(body.trim()&&!price){
        pos=end+close.length
        math(s.slice(i,pos),body,open==='$$'||open==='\\[')
      }else plain(token)
      continue
    }
    if(token!=='\\'){
      if(/^[A-Za-z]$/.test(token)&&!/[A-Za-z0-9_./:\\]/.test(s[i-1]||'')){
        const end=scripts(s,pos)
        if(end>pos&&!/[A-Za-z0-9_]/.test(s[end]||'')&&!/^\.[A-Za-z]/.test(s.slice(end,end+2))){
          pos=end;math(s.slice(i,end),s.slice(i,end));continue
        }
      }
      plain(token);continue
    }
    const environment=mathEnv.exec(s.slice(i,i+68))
    if(environment){
      const env=environment[1],close='\\end{'+env+'}',end=s.indexOf(close,i+environment[0].length)
      if(end>=0){
        pos=end+close.length
        math(s.slice(i,pos),envBody(env,s.slice(i+environment[0].length,end)),env!=='math')
        continue
      }
    }
    const cmdMatch=/^([A-Za-z]+|[^\r\n])/.exec(s.slice(pos,pos+96))
    if(!cmdMatch){plain(token);continue}
    const cmd=cmdMatch[1]
    pos+=cmd.length
    if(cmd==='\\'){
      // Some model messages quote both delimiters with an extra escape.
      if(s[pos]==='('||s[pos]==='['){
        const close=s[pos]==='('? '\\\\)':'\\\\]',end=findClose(s,pos+1,close)
        if(end>pos+1){
          const value=s.slice(pos+1,end).replaceAll('\\\\','\\')
          math(s.slice(i,end+close.length),value,s[pos]==='[')
          pos=end+close.length;continue
        }
      }
      const next=/^[A-Za-z]+/.exec(s.slice(pos,pos+54))?.[0]||''
      if(next&&(defs.has(next)||textMath.test(next)||oneArg.test(next)||twoArgs.test(next)||styles.has(next)||labelCmd.test(next))){pos--;continue}
      plain('\n');continue
    }
    if(accents.has(cmd)){
      plain(accents.get(cmd))
      if(s.startsWith('{}',pos)&&cmd.length>1)pos+=2
      continue
    }
    if(labelCmd.test(cmd)||styles.has(cmd)){
      let cursor=pos+(s[pos]==='*'?1:0)
      const options=[]
      while(options.length<2){
        const opt=groupAt(s,cursor,'[',']',160)
        if(!opt)break
        options.push(opt.body);cursor=opt.end
      }
      const arg=groupAt(s,cursor)
      if(arg){
        pos=arg.end
        const source=s.slice(i,pos)
        if(styles.has(cmd)){
          const k=styles.get(cmd)
          if(!arg.body)add({kind:'literal',text:source})
          else if(k==='literal')add({kind:k,text:cleanLiteral(arg.body)})
          else add({kind:k,children:nested(arg.body)})
        }else{
          const id=arg.body.trim(),cite=/cite/i.test(cmd)
          const visible=cmd==='label'?null:referenceText(cmd,id,numbers,context.language)
          if(visible){
            const before=options.length===2?options[0]+' ':'',after=options.length?', '+options.at(-1):''
            add({kind:'ref',text:before+visible+after,source})
          }else if(cmd==='label'||cite||!numbers)add({kind:'identifier',text:cite?'['+id+']':id,source})
          else add({kind:'missing',text:(english?'Unresolved · ':'未解析 · ')+id,source})
        }
        continue
      }
    }
    if(cmd==='multicolumn'){
      const a=groupAt(s,pos),b=a&&groupAt(s,a.end),c=b&&groupAt(s,b.end)
      if(c){pos=c.end;add({kind:'normal',children:nested(c.body)});continue}
    }
    if(cmd==='verb'&&s[pos]){
      const end=s.indexOf(s[pos],pos+1)
      if(end>pos){add({kind:'literal',text:s.slice(pos+1,end)});pos=end+1;continue}
    }
    const bare=readBare(s,cmd,pos,defs)
    if(bare){
      pos=bare.end
      if(bare.prose){
        budget.expanded-=bare.prose.length
        if(chain.has(cmd)||budget.expanded<0)add({kind:'literal',text:s.slice(i,pos)})
        else add({kind:'normal',children:nested(bare.prose,new Set([...chain,cmd]))})
      }else math(s.slice(i,pos),s.slice(i,pos))
      continue
    }
    // Keep unfamiliar syntax legible, including structural edits and incomplete fragments.
    if(cmd==='begin'||cmd==='end'||cmd==='vspace'||cmd==='hspace'){
      const g=groupAt(s,pos)
      if(g)pos=g.end
    }
    add({kind:'literal',text:s.slice(i,pos)})
  }
  plain(s.slice(pos))
  return parts
}
