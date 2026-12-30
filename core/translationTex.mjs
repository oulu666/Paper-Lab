// Only expose prose to the translator. All offsets refer to the original
// string, including CRLFs, comments and the whitespace at selection edges.
const proseCommands=new Set([
  'text','textbf','textit','textnormal','textsf','textrm','textsc','textsl','textup','emph',
  'underline','sout','uline','uuline','hl','mbox','fbox','footnote','footnotetext','marginpar',
  'title','subtitle','part','chapter','section','subsection','subsubsection','paragraph',
  'subparagraph','caption','subcaption','enquote','MakeUppercase','MakeLowercase'
])
const proseEnvironments=new Set([
  'document','abstract','quote','quotation','center','flushleft','flushright','itemize',
  'enumerate','description','proof','theorem','lemma','corollary','definition','example','remark',
  'figure','figure*','table','table*','proposition','conjecture','acknowledgments'
])
const verbatimEnvironments=new Set(['verbatim','verbatim*','Verbatim','lstlisting','minted','comment'])
const accents=new Set(["'",'"','^','~','=','.',String.fromCharCode(96)])
const hasKey=/^(?:[A-Za-z]*cite[A-Za-z]*|label|ref|eqref|pageref|[aAvVcC](?:uto)?ref|nameref|url|path|includegraphics|input|include|bibliography)$/
const marker=/\[\[PL\d+\]\]/g
const literalMarker=/\[\[PL\d+\]\]/y
const number=/(?:[+\-−±∓＋－][ \t]*)?(?:\p{N}+(?:[.,:/–−，．：／-]\p{N}+)*|[.．]\p{N}+)(?:[Ee][+\-−]?\p{N}+)?(?:\\%|[％‰‱]|(?:pt|em|ex|in|pc|bp|dd|cc|sp|mu)\b|[ \t]?(?:[nμµmkMG]?s|[nμµcmk]?m|[nμµmk]?g|[μµm]?L|[kMG]?Hz|[kMGT]i?B|dB|°[CF]|[mk]?W|[mk]?Wh|m?Ah|m?V|mol)(?![A-Za-z]))?/uy
const control=/\\([A-Za-z@]+|[^\r\n])/uy
const envName=/\s*\{([A-Za-z@][\w@*.-]*)\}/y
const spaces=/\s+/uy
const unsafePlain=/[\\{}$%&#^_~\[\]<=>≤≥≠≈±∓％‰‱\p{N}\u0000-\u001f\u007f-\u009f\u2028\u2029\u202a-\u202e\u2066-\u2069]/u

function fail(code){
  throw Object.assign(new Error(code==='PL_TEX_SOURCE'?'Unsupported or incomplete LaTeX selection':'Translation changed protected LaTeX'),{code})
}
const invalid=()=>fail('PL_TEX_SOURCE')
const reject=()=>fail('PL_TEX_RESTORE')

function scan(s,selection){
  const fixed=[],groups=[]
  function at(pattern,i){
    pattern.lastIndex=i
    return pattern.exec(s)
  }
  const whitespace=i=>i+(at(spaces,i)?.[0].length||0)
  function comment(i){
    while(i<s.length&&s[i]!=='\n'&&s[i]!=='\r')i++
    return i
  }
  function gap(i){
    i=whitespace(i)
    while(s[i]==='%')i=whitespace(comment(i))
    return i
  }
  function command(i){
    const match=at(control,i)
    if(!match)invalid()
    return {name:match[1],end:i+match[0].length}
  }
  function environment(i){
    const match=at(envName,i)
    if(!match)invalid()
    return {name:match[1],end:i+match[0].length}
  }
  function verb(i){
    if(s[i]==='*')i++
    const delimiter=s[i]
    if(!delimiter||/\s/.test(delimiter))invalid()
    const end=s.indexOf(delimiter,i+1)
    if(end<0||/[\r\n]/.test(s.slice(i,end)))invalid()
    return end+1
  }
  function rawUrl(i){
    if(s[i]!=='{')invalid()
    for(i++;i<s.length;i++){
      if(s[i]==='\\'){i++;continue}
      if(s[i]==='}')return i+1
      if(s[i]==='{'||s[i]==='\n'||s[i]==='\r')invalid()
    }
    invalid()
  }
  // The opening and closing halves of a custom environment can live in
  // different macro bodies. Within a declaration only balance its braces.
  function definition(i){
    let depth=1
    while(i<s.length){
      const c=s[i++]
      if(c==='\\')i=command(i-1).end
      else if(c==='%')i=comment(i)
      else if(c==='{')depth++
      else if(c==='}'&&!--depth)return i
    }
    invalid()
  }
  // An opaque region is copied as a single literal, never interpreted as
  // prose. Respect escaped delimiters, balanced groups and nested environments.
  function opaque(i,close,depth=0){
    if(depth>80)invalid()
    if(close.startsWith('env:')&&verbatimEnvironments.has(close.slice(4))){
      const token='\\end{'+close.slice(4)+'}',end=s.indexOf(token,i)
      if(end<0)invalid()
      return end+token.length
    }
    while(i<s.length){
      const c=s[i]
      if(!close.startsWith('env:')&&s.startsWith(close,i))return i+close.length
      if(c==='%'){i=comment(i);continue}
      if(c==='{'){i=opaque(i+1,'}',depth+1);continue}
      if(c==='}')invalid()
      if(c==='['&&close===']'){i=opaque(i+1,']',depth+1);continue}
      if(c==='$'){
        if(close==='$'||close==='$$'||close==='\\)'||close==='\\]')invalid()
        const delimiter=s[i+1]==='$'?'$$':'$'
        i=opaque(i+delimiter.length,delimiter,depth+1)
        continue
      }
      if(c!=='\\'){i++;continue}
      const {name,end}=command(i)
      i=end
      if(name==='begin'||name==='end'){
        const env=environment(i)
        if(name==='end'){
          if(close!=='env:'+env.name)invalid()
          return env.end
        }
        i=opaque(env.end,'env:'+env.name,depth+1)
      }else if(name==='('||name==='[')i=opaque(i,name==='('?'\\)':'\\]',depth+1)
      else if(name===')'||name===']')invalid()
      else if(name==='verb')i=verb(i)
      else if(name==='url'||name==='path'||name==='href')i=rawUrl(whitespace(i))
    }
    invalid()
  }
  function protect(start,end){
    if(selection){
      if(start<selection.end&&end>selection.start&&(start<selection.start||end>selection.end))invalid()
      if(end===selection.start&&/^\\[A-Za-z@]+$/.test(s.slice(start,end))&&!/\s/.test(s[end]))invalid()
      return end
    }
    const last=fixed.at(-1)
    // Keep spaces between adjacent protected tokens, e.g. a comparison and
    // its threshold, without asking the translator to recreate the gap.
    if(last&&(last.end===start||/^ +$/.test(s.slice(last.end,start))))last.end=end
    else fixed.push({start,end})
    return end
  }
  function pop(expected){
    if(groups.pop()!==expected)invalid()
  }
  function macro(start){
    const {name,end}=command(start)
    if(name==='('||name==='[')return opaque(end,name==='('?'\\)':'\\]')
    if(name===')'||name===']')invalid()
    if(name==='verb')return verb(end)
    if(accents.has(name)){
      if(s[end]==='{')return opaque(end+1,'}')
      if(/[A-Za-z]/.test(s[end]||''))return end+1
    }
    if(name==='begin'||name==='end'){
      const env=environment(end)
      if(name==='end'){pop('env:'+env.name);return env.end}
      if(!proseEnvironments.has(env.name))return opaque(env.end,'env:'+env.name)
      groups.push('env:'+env.name)
      let next=env.end
      while(s[whitespace(next)]==='[')next=opaque(whitespace(next)+1,']')
      return next
    }
    if(!/^[A-Za-z@]+$/.test(name)&&name!=='\\')return end
    let i=end+(s[end]==='*'?1:0)
    // Declarations are never translated. A valid declaration before the
    // selected paragraph must not make the rest of the document read-only.
    if(/^(?:[exg]?def|newcommand|renewcommand|providecommand|DeclareRobustCommand|newenvironment|renewenvironment|(?:New|Renew|Provide|Declare)Document(?:Command|Environment))$/.test(name)){
      if(!selection)invalid()
      i=gap(i)
      if(s[i]==='\\')i=command(i).end
      else if(s[i]==='{')i=opaque(i+1,'}')
      else invalid()
      if(/^[exg]?def$/.test(name)){
        while(i<s.length&&s[i]!=='{'&&!/[\r\n]/.test(s[i]))i++
      }
      while(s[gap(i)]==='[')i=opaque(gap(i)+1,']')
      const count=1+Number(name.includes('Document'))+Number(/environment$/i.test(name))
      for(let n=0;n<count;n++){
        i=gap(i)
        if(s[i]!=='{')invalid()
        i=definition(i+1)
      }
      return i
    }
    if(!selection&&/^(?:let|catcode|csname|endcsname|directlua|write|openout|openin|read|special|scantokens|expandafter|futurelet)$/.test(name))invalid()
    const options=s[gap(i)]==='['
    while(s[gap(i)]==='[')i=opaque(gap(i)+1,']')
    if(name==='mintinline'){
      i=gap(i)
      if(s[i]!=='{')invalid()
      i=gap(opaque(i+1,'}'))
    }
    if(name==='lstinline'||name==='mintinline')return s[i]==='{'?definition(i+1):verb(i)
    if(name==='url'||name==='path')return rawUrl(gap(i))
    if(name==='href')i=rawUrl(gap(i))
    if(name==='foreignlanguage'||name==='textcolor'||name==='colorbox'){
      i=gap(i)
      if(s[i]!=='{')invalid()
      i=opaque(i+1,'}')
    }
    if(proseCommands.has(name)||['href','textcolor','colorbox','foreignlanguage'].includes(name)||name==='hyperref'&&options){
      i=gap(i)
      if(s[i]!=='{')invalid()
      groups.push('}')
      return i+1
    }
    if(hasKey.test(name)&&s[gap(i)]!=='{')invalid()
    // Unknown arguments can be paths, options or keys. Leave them opaque.
    while(s[gap(i)]==='{'){
      i=opaque(gap(i)+1,'}')
      if(/cites$/i.test(name))while(s[gap(i)]==='[')i=opaque(gap(i)+1,']')
    }
    // Never expose the space separating a control word from its next word.
    return !selection&&i===end&&name!=='\\'?whitespace(i):i
  }
  const limit=selection?.end??s.length
  for(let i=0;i<limit;){
    const c=s[i]
    if(c==='\\'){i=protect(i,macro(i));continue}
    if(c==='%'){i=protect(i,comment(i));continue}
    if(c==='$'){
      const delimiter=s[i+1]==='$'?'$$':'$'
      i=protect(i,opaque(i+delimiter.length,delimiter))
      continue
    }
    if(c==='{')groups.push('}')
    if(c==='}')pop('}')
    if(c==='^'&&s[i+1]==='^')invalid()
    if(c==='['&&s.startsWith('[[PL',i)){
      const original=at(literalMarker,i)
      if(original){i=protect(i,i+original[0].length);continue}
    }
    const num=at(number,i)
    if(num){i=protect(i,i+num[0].length);continue}
    if(/\s/u.test(c)){
      const end=whitespace(i)
      if(!selection&&(!i||end===s.length||s[i-1]==='{'||s[end]==='}'||/[^\x20]/.test(s.slice(i,end))))protect(i,end)
      i=end
      continue
    }
    if(unsafePlain.test(c))protect(i,i+1)
    i+=s.codePointAt(i)>0xffff?2:1
  }
  if(!selection&&groups.length)invalid()
  return fixed
}

/**
 * Both error codes require a read-only fallback. PL_TEX_SOURCE means that
 * the selection cannot be safely split. PL_TEX_RESTORE rejects a changed
 * marker sequence, new TeX syntax or a different protected tokenization.
 */
export function protectTex(text){
  if(typeof text!=='string'||!text.isWellFormed())invalid()
  const fixed=scan(text),reserved=new Set(text.match(marker))
  let cursor=0,id=0,masked=''
  for(const item of fixed){
    do{item.key='[[PL'+(++id)+']]'}while(reserved.has(item.key))
    masked+=text.slice(cursor,item.start)+item.key
    item.raw=text.slice(item.start,item.end)
    cursor=item.end
  }
  masked+=text.slice(cursor)
  function restore(translatedMasked){
    if(typeof translatedMasked!=='string'||!translatedMasked.isWellFormed())reject()
    const translated=translatedMasked.trim()
    let result='',cursor=0,n=0
    function prose(part){
      if(unsafePlain.test(part))reject()
      // Ignore spaces the translator padded around a protected line break,
      // formatting brace or indent. The original whitespace is already held.
      if(n&&/[\s{]$/.test(fixed[n-1].raw))part=part.trimStart()
      if(n<fixed.length&&/^[\s}]/.test(fixed[n].raw))part=part.trimEnd()
      return part
    }
    for(const match of translated.matchAll(marker)){
      const piece=fixed[n]
      if(!piece||piece.key!==match[0])reject()
      result+=prose(translated.slice(cursor,match.index))+piece.raw
      n++
      cursor=match.index+match[0].length
    }
    if(n!==fixed.length)reject()
    result+=prose(translated.slice(cursor))
    if(text.length-text.trimStart().length!==result.length-result.trimStart().length||
      text.length-text.trimEnd().length!==result.length-result.trimEnd().length)reject()
    // A translated letter can extend a control word even with its marker
    // intact. Check the reconstructed source, including comment boundaries.
    let checked
    try{checked=scan(result)}catch{reject()}
    if(checked.length!==fixed.length||checked.some(({start,end},i)=>result.slice(start,end)!==fixed[i].raw))reject()
    return result
  }
  return {masked,restore}
}

// start and end use the editor's half-open UTF-16 range. Check the complete
// selection separately, then scan only the document prefix needed to know
// whether either boundary falls inside an opaque token.
export function canReplaceTex(source,start,end){
  if(typeof source!=='string'||!Number.isSafeInteger(start)||!Number.isSafeInteger(end)
    ||start<0||end<=start||end>source.length)return false
  for(const at of [start,end]){
    if(source[at-1]==='\r'&&source[at]==='\n')return false
    if(/[\ud800-\udbff]/.test(source[at-1])&&/[\udc00-\udfff]/.test(source[at]))return false
  }
  try{
    scan(source.slice(start,end))
    scan(source,{start,end})
    return true
  }catch{return false}
}
