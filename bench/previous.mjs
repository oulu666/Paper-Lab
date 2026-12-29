// Paper Lab 1.1.3 baseline. The navigation and patch helpers below are from
// core/sync.mjs and core/patches.mjs in the 1.1.3 source archive. The two
// searches reproduce the loops in PdfReader and Shell without React.
export function forwardSync(points,file,line,preferImage=false) {
  let score=Infinity, best
  for(const p of points) {
    if(p.file!==file) continue
    const penalty=p.kind==='image' ? (preferImage?-20:5) : (preferImage?5:0)
    const s=100*Math.abs(line-p.line)+penalty-Math.min(12,p.n||0)-Math.min(p.w/200,1)
    if(s<score){score=s;best=p}
  }
  return best
}

export function reverseSync(points,page,x,y) {
  let best, score=Infinity
  for (const p of points) {
    if (p.page!==page) continue
    const dx=Math.max(p.x-x,0,x-p.x-p.w), dy=Math.max(p.y-y,0,y-p.y-p.h)
    const image=p.kind==='image'
    const s=dx*.6+dy*2+(image?(dx||dy?45:1):Math.abs(y-p.y-p.h/2)*.28)+(p.n>1?-1.8:0)
    if(s<score){best=p;score=s}
  }
  return best
}

export function normalized(txt) {
  return txt.normalize('NFKC').replace(/\\(?:textbf|textit|texttt|emph|mbox|underline|mathbf|mathrm|text|protect|noindent|small|large|paragraph|subsection|section|captionof|caption|[vht]space)\*?(?=[^\p{L}]|$)/gu,'').toLowerCase().replace(/[^\p{L}\p{N}%]/gu,'')
}

// Resolve hyphenated PDF fragments against source around the physical anchor.
export function findSourceText(files, text, hint) {
  const q=normalized(text)
  if (!q) return hint
  const keys=Object.keys(files).filter(k=>/\.(tex|ltx)$/i.test(k))
  if (hint && keys.includes(hint.file)) keys.unshift(...keys.splice(keys.indexOf(hint.file),1))
  let best, score=Infinity
  for (const file of keys) {
    const lines=files[file].split('\n')
    for(let i=0;i<lines.length;i++) {
      const a=normalized(lines[i])
      if (!a) continue
      const distance=(hint?.file===file?0:1000)+(hint?Math.abs(hint.line-1-i):i/1e4)
      if (distance>=score) continue
      if (a.includes(q) || (q.length>10 && (a+normalized(lines.slice(i+1,i+5).join(' '))).includes(q) && a.includes(q.slice(0,5)))) {
        best={file,line:i+1};score=distance
      }
    }
    if (score<10) break
  }
  return best||hint
}
// All offsets use UTF-16, matching CodeMirror and JavaScript string indexing.
export function lineOf(text, offset) {return text.slice(0,offset).split('\n').length}

export function lineStart(text, line) {
  let i=0
  for(let n=1;n<line;n++){
    const p=text.indexOf('\n',i)
    if(p<0) return -1
    i=p+1
  }
  return i
}

export function searchPdf(pages,term) {
  const q=normalized(term),out=[]
  if(!q)return out
  pages.forEach((p,i)=>{
    const text=normalized(p)
    for(let pos=text.indexOf(q),occ=0;pos>=0&&out.length<1200;pos=text.indexOf(q,pos+q.length),occ++)out.push({page:i+1,occ})
  })
  return out
}
export function searchFiles(files,all,q){
  const hits=[]
  if(q.trim())for(const f of all){
    const lines=files[f].split('\n')
    for(let i=0;i<lines.length;i++)if(lines[i].toLowerCase().includes(q.toLowerCase())){
      hits.push({file:f,line:i+1,text:lines[i].trim()})
      if(hits.length===120)return hits
    }
  }
  return hits
}
