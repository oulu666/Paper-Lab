import {test} from 'node:test'
import assert from 'node:assert/strict'
import * as previous from '../bench/previous.mjs'
import {loadModule} from './support.mjs'

const {normalized,forwardSync,reverseSync,findSourceText,appendHighlight}=await loadModule('core/sync.mjs')
const {searchPdf,searchFiles}=await loadModule('core/search.mjs')

// Each generated case can be replayed without a clock, a PDF engine or a project on disk.
function randomInt(seed){
 return bound=>{seed=(seed*48271)%2147483647;return seed%bound}
}
const mark=(line,extra={})=>({file:'a.tex',line,page:1,kind:'line',x:20,y:30,w:100,h:10,n:2,...extra})

test('S01 · PDF search normalizes ligatures, LaTeX, full-width text and supplementary characters',()=>{
 const pages=['\\textbf{Efﬁ-cient} ８４.６％','', 'ＥＦＦＩＣＩＥＮＴ\n中文𠮷','cafe\u0301 café']
 for(const query of ['', ' \n', '—?!', 'efficient', '84.6\\%', '中文𠮷', 'café', 'not present']){
  assert.equal(normalized(query),previous.normalized(query))
  assert.deepEqual(searchPdf(pages,query),previous.searchPdf(pages,query))
 }
 assert.deepEqual(searchPdf(pages,'efficient'),[{page:1,occ:0},{page:3,occ:0}])
 assert.deepEqual(searchPdf(pages,'CAFÉ'),[{page:4,occ:0},{page:4,occ:1}])
 assert.deepEqual(searchPdf([],'term'),[])
})

test('S02 · PDF occurrences do not overlap or span pages and obey a global cap',()=>{
 const pages=['aaaaa','a','','AAaa','a'.repeat(3000)]
 const all=previous.searchPdf(pages,'aa')
 assert.equal(all.length,1200)
 assert.deepEqual(all.slice(0,4),[{page:1,occ:0},{page:1,occ:1},{page:4,occ:0},{page:4,occ:1}])
 assert.deepEqual(searchPdf(pages,'aa'),all)
 for(const cap of [0,1,3,5,1199])assert.deepEqual(searchPdf(pages,'aa',cap),all.slice(0,cap))
 assert.deepEqual(searchPdf(['inter','national'],'international'),[])
})

test('S03 · Incremental PDF extraction, replacement and document changes invalidate cached text',()=>{
 const pages=['alpha',,'omega']
 const compare=()=>assert.deepEqual(searchPdf(pages,'alpha'),previous.searchPdf(pages,'alpha'))
 compare()
 pages[1]='alpha alpha'
 compare()
 pages[0]='omega'
 pages[2]='alpha'
 compare()
 pages.splice(1,1)
 compare()
 assert.deepEqual(searchPdf(['alpha','omega'],'alpha'),[{page:1,occ:0}])
 assert.deepEqual(searchPdf(pages,'alpha'),[{page:2,occ:0}])
})

test('S04 · Project search preserves original rows after Unicode case expansion and CRLF',()=>{
 const files={'a.tex':'İİ\r\n\n  📄 İdea İDEA  \r\n  𠮷中文[A]  \nTail','b.tex':'idea idea\n\n'}
 const order=['b.tex','a.tex']
 for(const query of ['','\t','\n','İİ','İdea','idea','i\u0307','𠮷中文','[A]','.*','  📄','tail','A\nT']){
  assert.deepEqual(searchFiles(files,order,query),previous.searchFiles(files,order,query),query)
 }
 assert.deepEqual(searchFiles(files,order,'dea'),[
  {file:'b.tex',line:1,text:'idea idea'},{file:'a.tex',line:3,text:'📄 İdea İDEA'}
 ])
 assert.deepEqual(searchFiles(files,order,'tail'),[{file:'a.tex',line:5,text:'Tail'}])
})

test('S05 · Project search respects file order, one hit per row and the 120-row default',()=>{
 const files={'a.tex':'hit hit\n'.repeat(90),'b.tex':'\n HIT \n'.repeat(60)}
 for(const order of [['b.tex','a.tex'],['a.tex','b.tex'],['b.tex'],[]]){
  const all=previous.searchFiles(files,order,'hit')
  assert.deepEqual(searchFiles(files,order,'hit'),all)
  if(order.length===2)assert.equal(all.length,120)
  for(const cap of [0,1,59,60,61,119])assert.deepEqual(searchFiles(files,order,'hit',cap),all.slice(0,cap))
 }
 assert.deepEqual(searchFiles(files,['removed.tex','b.tex'],'hit'),previous.searchFiles(files,['b.tex'],'hit'))
})

test('S06 · Both source indexes follow edits in place and independent editor snapshots',()=>{
 const files={'a.tex':'İx\nalpha','b.tex':'beta'}
 const snapshot={...files}
 function check(project){
  const keys=Object.keys(project)
  for(const q of ['alpha','beta','İx']){
   assert.deepEqual(searchFiles(project,keys,q),previous.searchFiles(project,keys,q))
   assert.deepEqual(findSourceText(project,q),previous.findSourceText(project,q))
  }
 }
 check(files)
 files['a.tex']='alpha\nİx'
 check(files)
 files['a.tex']=''
 files['b.tex']='\n\nALPHA'
 check(files)
 delete files['b.tex']
 check(files)
 check(snapshot)
})

test('S07 · Forward lookup retains original order for tied neighbors and honors image preference',()=>{
 const higher=mark(11),lower=mark(9),image=mark(11,{kind:'image',n:0,w:240})
 const points=[higher,lower,image,mark(11),mark(10,{file:'other.tex'})]
 for(const line of [-1,1,9,10,11,12,1000])for(const prefer of [false,true]){
  assert.equal(forwardSync(points,'a.tex',line,prefer),previous.forwardSync(points,'a.tex',line,prefer))
 }
 assert.equal(forwardSync(points,'a.tex',10),higher)
 assert.equal(forwardSync(points,'a.tex',10,true),image)
 assert.equal(forwardSync(points,'a.tex',9,true),lower)
 assert.equal(forwardSync(points,'missing.tex',10),undefined)
 assert.equal(forwardSync([],'a.tex',1),undefined)
})

test('S08 · Reverse lookup keeps page boundaries, geometric ties and image edge behavior',()=>{
 const first=mark(7),image=mark(9,{kind:'image',x:140,y:20,w:80,h:90,n:0})
 const points=[mark(1,{page:2}),first,mark(8),image]
 for(const page of [0,1,2,3])for(const [x,y] of [[-10,0],[20,35],[140,20],[220,110],[220.1,110],[600,800]]){
  assert.equal(reverseSync(points,page,x,y),previous.reverseSync(points,page,x,y))
 }
 assert.equal(reverseSync(points,1,20,35),first)
 assert.equal(reverseSync(points,1,160,50),image)
 assert.equal(reverseSync(points,2,20,35),points[0])
 assert.equal(reverseSync([],1,20,35),undefined)
})

test('S09 · Navigation caches track point count and isolate same-sized recompiled snapshots',()=>{
 const points=[mark(1)]
 function check(list){
  assert.equal(forwardSync(list,'a.tex',12),previous.forwardSync(list,'a.tex',12))
  assert.equal(reverseSync(list,2,20,35),previous.reverseSync(list,2,20,35))
 }
 check(points)
 points.push(mark(12,{page:2}))
 check(points)
 check([mark(12),mark(1,{page:2})])
 check(points)
 points.pop()
 check(points)
})

test('S10 · Selected phrases use a five-line window, a five-character prefix and a long-query threshold',()=>{
 const files={'note.bib':'efficient estimation of 损失 42%','part.LTX':'intro\n\\textbf{Efﬁcient}\nesti-\nmation of\n损失\n42\\%\nend'}
 const hint=mark(23,{file:'part.LTX'})
 for(const text of ['Efficient estimation of 损失 42%','Efficient estimation of 损失 42% end','—','unrelated']){
  assert.deepEqual(findSourceText(files,text,hint),previous.findSourceText(files,text,hint))
 }
 assert.deepEqual(findSourceText(files,'Efficient estimation of 损失 42%',hint),{file:'part.LTX',line:2})
 assert.equal(findSourceText(files,'Efficient estimation of 损失 42% end',hint),hint)
 assert.equal(findSourceText({'a.tex':'abcde\nfghij'},'abcdefghij'),undefined)
 assert.equal(findSourceText({'a.tex':'abcd\nefghijk'},'abcdefghijk'),undefined)
 assert.deepEqual(findSourceText({'a.tex':'abcde\nfghijk'},'abcdefghijk'),{file:'a.tex',line:1})
})

test('S11 · Misaligned anchors keep earlier ties, the local scan boundary and cross-file distance rules',()=>{
 const hint=mark(20)
 for(const distance of [0,1,9,10,11,19]){
  const lines=Array(40).fill('')
  lines[19-distance]=lines[19+distance]='target'
  const files={'b.tex':'target','a.tex':lines.join('\n')}
  assert.deepEqual(findSourceText(files,'target',hint),previous.findSourceText(files,'target',hint))
  assert.deepEqual(findSourceText(files,'target',hint),{file:'a.tex',line:20-distance})
 }
 for(const gap of [999,1000,1001]){
  const files={'b.tex':'target','a.tex':'\n'.repeat(gap)+'target'}
  const result=findSourceText(files,'target',mark(1))
  assert.deepEqual(result,previous.findSourceText(files,'target',mark(1)))
  assert.equal(result.file,gap>1000?'b.tex':'a.tex')
 }
 assert.deepEqual(findSourceText({'a.tex':'\ntarget','b.tex':'target'},'target'),{file:'b.tex',line:1})
})

test('S12 · Seeded mixed manuscripts match the original scans across repeated and missing anchors',()=>{
 const next=randomInt(130619),pick=values=>values[next(values.length)]
 const keys=['a.tex','chapter/乙.tex','intro.LTX','data.bib']
 const tokens=['',' Alpha ','中文𠮷','ofﬁce','İdea','\\textbf{A}','[p=1]','99\\%','X-X','beta','ΓΟΣ']
 const line=()=>pick(tokens)+pick(tokens)
 const files=Object.fromEntries(keys.map(file=>[file,Array.from({length:42},line).join('\n')]))
 const pages=Array.from({length:9},()=>Array.from({length:12},line).join('\n'))
 const points=Array.from({length:400},()=>mark(1+next(42),{
  file:pick(keys),page:1+next(9),kind:next(7)?'line':'image',n:next(24),
  x:next(500),y:next(720),w:9+next(290),h:10+next(100)
 }))
 for(let i=0;i<240;i++){
  const file=i%13?pick(keys):'missing.tex',row=next(70)-10,page=next(12)
  const x=next(680)-40,y=next(840)-40,prefer=!!next(2),query=i%3?pick(tokens):line()
  const hint=i%5?{file,line:row}:undefined
  const label='generated case '+i
  assert.equal(forwardSync(points,file,row,prefer),previous.forwardSync(points,file,row,prefer),label)
  assert.equal(reverseSync(points,page,x,y),previous.reverseSync(points,page,x,y),label)
  assert.deepEqual(findSourceText(files,query,hint),previous.findSourceText(files,query,hint),label)
  assert.deepEqual(searchFiles(files,keys,query),previous.searchFiles(files,keys,query),label)
  assert.deepEqual(searchPdf(pages,query),previous.searchPdf(pages,query),label)
 }
})

test('S13 · Mixed Chinese, Latin and numeric spans form a single continuous line highlight',()=>{
 const rects=[]
 for(const [x,y,w,h] of [[10,20,55,11],[65.5,18,9,13],[65.9,19,8,13],[76,20,42,11]]){
  appendHighlight(rects,{page:1,x,y,w,h})
 }
 assert.deepEqual(rects,[{page:1,x:10,y:18,w:108,h:14}])
 appendHighlight(rects,{page:1,x:10,y:35,w:17,h:11})
 appendHighlight(rects,{page:1,x:90,y:35,w:17,h:11})
 appendHighlight(rects,{page:2,x:90,y:35,w:17,h:11})
 assert.equal(rects.length,4,'line, column and page boundaries stay distinct')
})
