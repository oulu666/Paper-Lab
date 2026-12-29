import {normalized} from './sync.mjs'

// A page list belongs to a single compiled document. Cached records disappear
// with it. Compare the source string as well, for incremental extraction.
const pageCache=new WeakMap()
export function searchPdf(pages,term,limit=1200){
 const q=normalized(term),out=[]
 if(!q||limit<1)return out
 let cache=pageCache.get(pages)
 if(!cache){cache=[];pageCache.set(pages,cache)}
 for(let i=0;i<pages.length&&out.length<limit;i++){
  const source=pages[i]||''
  if(cache[i]?.source!==source)cache[i]={source,text:normalized(source)}
  const text=cache[i].text
  for(let pos=text.indexOf(q),occ=0;pos>=0&&out.length<limit;pos=text.indexOf(q,pos+q.length),occ++)out.push({page:i+1,occ})
 }
 return out
}

function starts(text){
 const out=[0]
 for(let j=text.indexOf('\n');j!==-1;j=text.indexOf('\n',j+1))out.push(j+1)
 return out
}
function rowAt(offsets,pos){
 let lo=0,hi=offsets.length
 while(lo+1<hi){
  const mid=(lo+hi)>>>1
  if(offsets[mid]<=pos)lo=mid
  else hi=mid
 }
 return lo
}
const projectCache=new WeakMap()
export function searchFiles(files,order,query,limit=120){
 const hits=[]
 if(!query.trim()||query.includes('\n')||limit<1)return hits
 const q=query.toLowerCase()
 let store=projectCache.get(files)
 if(!store){store=new Map();projectCache.set(files,store)}
 for(const file of order){
  const source=files[file]
  if(typeof source!=='string')continue
  let index=store.get(file)
  if(!index||index.source!==source){
   index={source,text:source.toLowerCase()}
   store.set(file,index)
  }
  const {text}=index
  let at=text.indexOf(q)
  if(at===-1)continue
  // Unicode case folding can change a string's length. Preserve source offsets.
  index.offsets??=starts(text)
  index.original??=text.length===source.length?index.offsets:starts(source)
  while(at!==-1){
   const row=rowAt(index.offsets,at)
   const end=index.original[row+1]??source.length+1
   hits.push({file,line:row+1,text:source.slice(index.original[row],end-1).trim()})
   if(hits.length>=limit)return hits
   if(index.offsets[row+1]===undefined)break
   at=text.indexOf(q,index.offsets[row+1])
  }
 }
 return hits
}
