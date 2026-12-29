// Keep a weak reference for successive single calls. A batch can hold its
// lookup directly without keeping a previous manuscript alive.
let recentLines
function linesFor(text) {
  const cached=recentLines?.deref()
  if(cached?.text===text)return cached
  const starts=[0]
  for(let p=text.indexOf('\n');p>=0;p=text.indexOf('\n',p+1))starts.push(p+1)
  const index={text,starts}
  recentLines=new WeakRef(index)
  return index
}

// Match slice(0,offset), including UTF-16 offsets, CRLF and an empty last line.
export function createLineLookup(text) {
  const {starts}=linesFor(text)
  return offset=>{
    const n=offset===undefined?text.length:Math.trunc(offset)||0
    const end=n<0?Math.max(0,text.length+n):n
    let lo=0,hi=starts.length
    while(lo+1<hi){
      const mid=(lo+hi)>>>1
      if(starts[mid]<=end)lo=mid
      else hi=mid
    }
    return lo+1
  }
}

export function lineOf(text, offset) {return createLineLookup(text)(offset)}

export function lineStart(text, line) {
  const n=Math.ceil(Number(line))
  return n>1?linesFor(text).starts[n-1]??-1:0
}

const MULTIPLE=-2
function uniquePosition(text,needle) {
  const first=text.indexOf(needle)
  return first>=0&&text.indexOf(needle,first+1)>=0?MULTIPLE:first
}

export function makePatch(files, data) {
  const text=files[data.file]
  const {oldText}=data
  if (typeof text!=='string'||typeof oldText!=='string'||!oldText||!/\.(tex|ltx|bib|sty|cls|md|txt)$/i.test(data.file)) return null
  let start = data.start
  if (start==null) {
    const line=+data.line
    if(Number.isSafeInteger(line)&&line>0){
      const {starts}=linesFor(text)
      const hint=starts[line-1]
      if(hint!=null){
        // A multiline match can start at the newline itself.
        const end=starts[line]==null?text.length:starts[line]-1
        const row=text.slice(hint,end+(oldText.includes('\n')?oldText.length:0))
        const pos=uniquePosition(row,oldText)
        if(pos===MULTIPLE)return null
        if(pos>=0)start=hint+pos
      }
    }
    if(start==null)start=uniquePosition(text,oldText)
  }
  if (!Number.isSafeInteger(start)||start<0||!text.startsWith(oldText,start)) return null
  const end=start+oldText.length
  const newText = typeof data.newText==='string' && data.newText!==oldText ? data.newText : null
  return {...data, start, line:lineOf(text,start), newText, left:text.slice(Math.max(0,start-72),start),right:text.slice(end,end+72)}
}

function contextScore(text,i,len,item,l=0,r=0) {
  while(l<item.left.length && i-l>0 && text[i-l-1]===item.left[item.left.length-l-1])l++
  while(r<item.right.length && text[i+len+r]===item.right[r])r++
  return {l,r,score:l+r}
}

// Index one block per 16 UTF-16 units. Every sufficiently long anchor covers
// a block in each possible alignment of the source. Pick the rarest bucket
// for each alignment, then verify the entire string, including overlaps.
const BLOCK=16,LONG_TEXT=8192
function indexAnchors(text) {
  const count=Math.floor(text.length/BLOCK)
  const size=2**Math.ceil(Math.log2(count))
  const head=new Uint32Array(size),frequency=new Uint32Array(size),next=new Uint32Array(count+1)
  function bucket(s,i){
    let h=0
    for(let j=0;j<BLOCK;j++)h=Math.imul(h,31)+s.charCodeAt(i+j)
    return (h^(h>>>16))&(size-1)
  }
  for(let k=1;k<=count;k++){
    const b=bucket(text,(k-1)*BLOCK)
    next[k]=head[b]
    head[b]=k
    frequency[b]++
  }
  return needle=>{
    let first=-1,probes=0
    for(let shift=0;shift<BLOCK;shift++){
      let at=shift,best=bucket(needle,at)
      for(let j=shift+BLOCK;frequency[best]&&j+BLOCK<=needle.length;j+=BLOCK){
        const b=bucket(needle,j)
        if(frequency[b]<frequency[best]){best=b;at=j}
      }
      for(let k=head[best];k;k=next[k]){
        // Repetitive input or colliding buckets can make a scan cheaper.
        if(++probes*needle.length>text.length*2)return uniquePosition(text,needle)
        const pos=(k-1)*BLOCK-at
        if(pos<0||!text.startsWith(needle,pos))continue
        if(first>=0)return MULTIPLE
        first=pos
      }
    }
    return first
  }
}

export function createPatchLocator(text) {
  let searches=0,index
  function find(needle){
    if(needle.length>text.length)return -1
    // Leave exact hits and small batches free of index construction costs.
    if(text.length<LONG_TEXT||needle.length<BLOCK*2-1||++searches<4)return uniquePosition(text,needle)
    index??=indexAnchors(text)
    return index(needle)
  }
  return (item,reverse=false)=>locateIn(text,item,reverse,find)
}

export function locate(text,item,reverse=false) {
  return locateIn(text,item,reverse,needle=>uniquePosition(text,needle))
}

function locateIn(text,item,reverse,find) {
  const target=reverse?item.newText:item.oldText
  if (typeof target!=='string') return -1
  const {left,right,start}=item
  if (target==='') {
    const anchor=left+right
    if(!text.length && !anchor) return 0
    const idx=anchor?find(anchor):-1
    return idx>=0 ? idx+left.length : -1
  }
  const exact=text.slice(start,start+target.length)===target
  if(exact && text.slice(Math.max(0,start-left.length),start)===left && text.slice(start+target.length,start+target.length+right.length)===right) return start
  // With nonempty context a full match always qualifies and has the maximum
  // possible score. Two such matches tie even if one has the expected shift.
  if(!left&&!right)return -1
  const anchor=find(left+target+right)
  if(anchor===MULTIPLE)return -1
  if(anchor>=0)return anchor+left.length
  // When nearby edits interrupt the full anchor, a score of 63 or higher
  // must match at least 32 units on one side. If each side is unique or
  // absent, these two candidates cover all possible winners and ties.
  const side=32,cutoff=2*side-1
  if(text.length>=LONG_TEXT&&left.length+right.length>=cutoff){
    const a=left.length<side?-1:find(left.slice(-side)+target)
    const b=right.length<side?-1:find(target+right.slice(0,side))
    if(a!==MULTIPLE&&b!==MULTIPLE){
      const pos=a<0?-1:a+side
      const leftScore=pos<0?-1:contextScore(text,pos,target.length,item,side).score
      const rightScore=b<0?-1:contextScore(text,b,target.length,item,0,side).score
      if(Math.max(leftScore,rightScore)>=cutoff){
        if(pos===b)return pos
        return leftScore===rightScore?-1:leftScore>rightScore?pos:b
      }
    }
  }
  // A score of 18 requires at least 9 matching units on one side. A shorter
  // context can qualify on its own only when that entire side matches.
  const before=left.slice(-9),after=right.slice(0,9)
  let winner=-1,high=-1,tied=false
  for(const byLeft of [true,false]){
    if(!(byLeft?before:after))continue
    const needle=byLeft?before+target:target+after
    for(let p=text.indexOf(needle);p!==-1;p=text.indexOf(needle,p+1)){
      const i=byLeft?p+before.length:p
      const {l,r,score}=contextScore(text,i,target.length,item,byLeft?before.length:0,byLeft?0:after.length)
      if(!byLeft&&before&&l>=before.length)continue // Already scored from the left.
      const strong=(l>=Math.min(20,left.length)&&l>0)||(r>=Math.min(20,right.length)&&r>0)
      if(!strong&&score<18)continue
      if(score>high){winner=i;high=score;tied=false}
      else if(score===high)tied=true
    }
  }
  return tied?-1:winner
}

export function applyPatch(text,item,reverse=false) {
  if(typeof item.newText!=='string')throw Error('这条提醒需要先填写替换内容。')
  const start=locate(text,item,reverse)
  if(start<0)throw Error('原文已改变或存在多个相同片段，未写入。请重新定位或再次校对。')
  const from=reverse?item.newText:item.oldText, to=reverse?item.oldText:item.newText
  return {text:text.slice(0,start)+to+text.slice(start+from.length),start,line:lineOf(text,start)}
}

export function overlaps(a,b) {
  return a.file===b.file && a.start<b.start+b.oldText.length && b.start<a.start+a.oldText.length
}

export function unsafeTex(s) {
  return /\\(?:immediate|write\s*18|ShellEscape|openout|openin|readline|read|input|include|usepackage|RequirePackage|catcode|csname|scantokens|directlua|special|newwrite|write|lstinputlisting|includegraphics|closein|closeout|readline|writefile|newread|usepackage|pdfobj|pdfximage|pdfextension|luadirect|scantokens|endcsname|filecontents|verbatiminput|import|subimport)(?![a-zA-Z@])/i.test(s) || /\^\^[0-9a-f]{2}/i.test(s)
}
