// SyncTeX positions are scaled points from the physical page's top left.
// Store compact line runs rather than retaining a mark for every glyph.
const portable = p => p.replaceAll('\\','/').replace(/\/\.\//g, '/').replace(/^\.\//, '')
const rounded = x => Math.round(x * 100) / 100

export function parseSync(input, files) {
  const source = Array.isArray(files)?null:Object.fromEntries(Object.entries(files).map(([k,v])=>[k,v.split('\n')]))
  const paths = (source?Object.keys(source):[...files]).sort((a,b) => b.length-a.length)
  const refs = new Map(), groups = new Map(), figures = new Map()
  let page = 0, mag = 1000, unit = 1, ox = 0, oy = 0, oldY = 0
  const stack = []
  for (const row of input.split(/\r?\n/)) {
    if (row.startsWith('Input:')) {
      const m = row.match(/^Input:(\d+):(.+)$/)
      if (!m) continue
      const f = portable(m[2]).toLowerCase()
      const path = paths.find(p => f === p.toLowerCase() || f.endsWith('/'+p.toLowerCase()))
      if (path) refs.set(Number(m[1]),path)
      continue
    }
    if (row[0] === '{') { page = parseInt(row.slice(1)); stack.length=0; continue }
    if (row[0] === '}') { page = 0; continue }
    if (!page) {
      if (row.startsWith('Magnification:')) mag=Number(row.split(':')[1])||1000
      if (row.startsWith('Unit:')) unit=Number(row.split(':')[1])||1
      if (row.startsWith('X Offset:')) ox=Number(row.split(':')[1])||0
      if (row.startsWith('Y Offset:')) oy=Number(row.split(':')[1])||0
      continue
    }
    if (row[0] === ')'||row[0]===']') {stack.pop(); continue}
    const m = row.match(/^([(\[hkxgv$r])(\d+),(\d+)(?:,\d+)?:(-?\d+),(-?\d+|=)(?::(-?\d+)(?:,(-?\d+),(-?\d+))?)?/)
    if (!m) continue
    const scale = unit * mag / (1000 * 65536) * 72 / 72.27
    const type=m[1], file=refs.get(+m[2]), line=+m[3]
    const x=(+m[4]+ox)*scale, y=(m[5]==='='?oldY:(+m[5]+oy)*scale)
    oldY=y
    const w=(+m[6]||0)*scale, h=(+m[7]||0)*scale, d=(+m[8]||0)*scale
    if (type==='('||type==='[') stack.push({x,y,w,h,d,type})
    if (!file || line < 1 || x < -20 || y < 0 || !Number.isFinite(y)) continue
    const picture = source && /\\(?:includegraphics|includepdf|pgfimage|adjustimage)\b/.test(source[file]?.[line-1]||'')
    if (type==='(' && h>30 && w>30 && (picture || (!source && h<480 && d<8))) {
      const key=page+'/'+Math.round(x/5)+'/'+Math.round(y/5)+'/'+Math.round(w/10)
      if (!figures.has(key) || line<figures.get(key).line) figures.set(key,{page,file,line,x,y:y-h,w,h:h+d,kind:'image'})
    }
    if (type==='[' || type==='v'|| (type==='(' && (h>25||w<2||h<2))) continue
    const box=stack.findLast(b=>b.type==='(' && b.w>28 && b.h<26 && b.h>3 && Math.abs(b.y-y)<4)
    const key=page+'/'+file+'/'+line+'/'+Math.round(y*2)+'/'+Math.round((box?.x??x)/60)
    const g=groups.get(key) || {file,line,page,x:1e6,right:-1e6,y:y-9,h:11,weight:0,kind:'line'}
    const isPoint = ['g','x','k','$'].includes(type)
    if (isPoint && g.weight===0) {g.x=1e6;g.right=-1e6}
    if (isPoint || !g.weight) {
      g.x=Math.min(g.x,x-(isPoint?Math.min(Math.max(w,0),15):0))
      g.right=Math.max(g.right,x+(isPoint?0:w))
      if (box) {
        g.y=y-Math.max(8,box.h+1.4)
        g.h=Math.max(11,box.h+box.d+2.5)
        if (Math.abs(g.x-box.x)<32) g.x=box.x
      }
      if (isPoint) g.weight++
    }
    groups.set(key,g)
  }
  const result = []
  for (const g of [...groups.values(),...figures.values()]) {
    if (g.kind!=='image' && g.weight<=1 && g.right-g.x<3) continue
    const {file,line,page,kind} = g
    result.push({file,line,page,kind,x:rounded(g.x),y:rounded(g.y),w:rounded(g.w??Math.max(9,g.right-g.x)),h:rounded(g.h),n:g.weight||0})
  }
  return result
}

// A compiled SyncTeX result is an immutable point list. Build its lookup
// tables lazily. Keep original offsets so equally good matches remain stable.
const syncIndexes=new WeakMap()
function indexFor(points){
 let entry=syncIndexes.get(points)
 if(entry?.length===points.length)return entry
 const byFile=new Map(),byPage=new Map()
 for(let i=0;i<points.length;i++){
  const p=points[i]
  let page=byPage.get(p.page)
  if(!page)byPage.set(p.page,page=[])
  page.push(p)
  let file=byFile.get(p.file)
  if(!file)byFile.set(p.file,file={lines:[],positions:new Map()})
  let bucket=file.positions.get(p.line)
  if(!bucket){file.positions.set(p.line,bucket=[]);file.lines.push(p.line)}
  bucket.push(i)
 }
 for(const file of byFile.values())file.lines.sort((a,b)=>a-b)
 entry={length:points.length,byFile,byPage}
 syncIndexes.set(points,entry)
 return entry
}
export function forwardSync(points,file,line,preferImage=false) {
 const group=indexFor(points).byFile.get(file)
 if(!group)return undefined
 const {lines,positions}=group
 let lo=0,hi=lines.length
 while(lo<hi){
  const mid=(lo+hi)>>>1
  if(lines[mid]<line)lo=mid+1
  else hi=mid
 }
 // One full source line costs 100. All geometry and image bonuses together
 // have a range below 100, so only the adjacent lines can be optimal.
 let best=-1,score=Infinity
 for(let j=Math.max(0,lo-1);j<=lo&&j<lines.length;j++){
  for(const i of positions.get(lines[j])){
   const p=points[i]
   const penalty=p.kind==='image' ? (preferImage?-20:5) : (preferImage?5:0)
   const s=100*Math.abs(line-p.line)+penalty-Math.min(12,p.n||0)-Math.min(p.w/200,1)
   if(s<score||s===score&&i<best){score=s;best=i}
  }
 }
 return points[best]
}

export function reverseSync(points,page,x,y) {
  let best, score=Infinity
  for (const p of indexFor(points).byPage.get(page)||[]) {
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

const textIndexes=new WeakMap()
function fileText(files,file){
 let index=textIndexes.get(files)
 if(!index){index=new Map();textIndexes.set(files,index)}
 const source=files[file]
 let entry=index.get(file)
 if(entry?.source!==source){
  const lines=source.split('\n')
  entry={source,lines,folded:[]}
  index.set(file,entry)
 }
 return entry
}
// Resolve hyphenated PDF fragments against the immutable editor snapshot.
// Use the physical hint first, then scan other lines only as needed.
export function findSourceText(files,text,hint){
 const q=normalized(text)
 if(!q)return hint
 const keys=Object.keys(files).filter(k=>/\.(tex|ltx)$/i.test(k))
 if(hint&&keys.includes(hint.file))keys.unshift(...keys.splice(keys.indexOf(hint.file),1))
 let best,score=Infinity
 const prefix=q.length>10?q.slice(0,5):null
 for(const file of keys){
  const {lines,folded}=fileText(files,file)
  const hit=i=>{
   const a=folded[i]??=normalized(lines[i])
   return !!a&&(a.includes(q)||!!prefix&&a.includes(prefix)&&(a+normalized(lines.slice(i+1,i+5).join(' '))).includes(q))
  }
  const local=hint?.file===file
  if(local&&Number.isInteger(hint.line)){
   const at=hint.line-1
   for(let d=0;d<10;d++){
    const a=at-d,b=at+d
    if(a>=0&&a<lines.length&&hit(a))return {file,line:a+1}
    if(d&&b>=0&&b<lines.length&&hit(b))return {file,line:b+1}
   }
  }
  if(!local&&score<=1000)break
  for(let i=0;i<lines.length;i++){
   const distance=(local?0:1000)+(hint?Math.abs(hint.line-1-i):i/1e4)
   if(distance>=score||!hit(i))continue
   best={file,line:i+1};score=distance
   if(!hint)break
  }
 }
 return best||hint
}

// PDF.js can split a single line at every switch between CJK, Latin and
// mathematical fonts. Accumulate overlapping boxes in reading order.
export function appendHighlight(rects,box){
 const last=rects.at(-1)
 if(last&&last.page===box.page){
  const small=Math.min(last.h,box.h)
  const gap=Math.min(3.5,small*.3)
  const overlap=Math.min(last.y+last.h,box.y+box.h)-Math.max(last.y,box.y)
  const near=box.x<=last.x+last.w+gap&&last.x<=box.x+box.w+gap
  if(near&&overlap>=small*.65&&Math.max(last.h,box.h)<=small*1.7){
   const x=Math.min(last.x,box.x),y=Math.min(last.y,box.y)
   last.w=Math.max(last.x+last.w,box.x+box.w)-x
   last.h=Math.max(last.y+last.h,box.y+box.h)-y
   last.x=x;last.y=y
   return
  }
 }
 rects.push(box)
}
