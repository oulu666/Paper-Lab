// Frozen Paper Lab 1.1.3 patch helpers for bench/patches.mjs only.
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

export function makePatch(files, data) {
  const text=files[data.file]
  if (typeof text!=='string'||!data.oldText||!/\.(tex|ltx|bib|sty|cls|md|txt)$/i.test(data.file)) return null
  let start = data.start
  if (start==null) {
    const hint = lineStart(text, Math.max(1,+data.line||1))
    const pos = hint<0?-1:text.indexOf(data.oldText, hint)
    if (pos>=0 && lineOf(text,pos)===+data.line && text.slice(pos+1,text.indexOf('\n',pos)<0?undefined:text.indexOf('\n',pos)).indexOf(data.oldText)<0) start=pos
    else if (text.indexOf(data.oldText)===text.lastIndexOf(data.oldText)) start=text.indexOf(data.oldText)
  }
  if (!Number.isSafeInteger(start)||start<0||text.slice(start,start+data.oldText.length)!==data.oldText) return null
  const end=start+data.oldText.length
  const newText = typeof data.newText==='string' && data.newText!==data.oldText ? data.newText : null
  return {...data, start, line:lineOf(text,start), newText, left:text.slice(Math.max(0,start-72),start),right:text.slice(end,end+72)}
}

function contextScore(text,i,len,item) {
  let l=0,r=0
  while(l<item.left.length && i-l>0 && text[i-l-1]===item.left[item.left.length-l-1])l++
  while(r<item.right.length && text[i+len+r]===item.right[r])r++
  return {l,r,score:l+r}
}

export function locate(text, item, reverse=false) {
  const target=reverse?item.newText:item.oldText
  if (typeof target!=='string') return -1
  const {left,right,start}=item
  if (target==='') {
    const anchor=left+right
    const idx=text.indexOf(anchor)
    if(!text.length && !anchor) return 0
    return anchor && idx>=0 && idx===text.lastIndexOf(anchor) ? idx+left.length : -1
  }
  const exact=text.slice(start,start+target.length)===target
  if(exact && text.slice(Math.max(0,start-left.length),start)===left && text.slice(start+target.length,start+target.length+right.length)===right) return start
  let winner=-1,high=-1,tied=false,found=0
  for(let i=text.indexOf(target);i!==-1;i=text.indexOf(target,i+1)) {
    found++
    const {l,r,score}=contextScore(text,i,target.length,item)
    const strong=(l>=Math.min(20,left.length)&&l>0)||(r>=Math.min(20,right.length)&&r>0)
    if (!strong && score<18) continue
    if (score>high){winner=i;high=score;tied=false}
    else if (score===high)tied=true
  }
  if(tied||(!high && found>1))return -1
  return winner
}
