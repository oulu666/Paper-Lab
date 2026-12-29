import {test} from 'node:test'
import assert from 'node:assert/strict'
import {performance} from 'node:perf_hooks'
import {loadModule} from './support.mjs'

const {createLineLookup,createPatchLocator,lineOf,lineStart,makePatch,locate,applyPatch}=await loadModule('core/patches.mjs')
const file='main.tex'

test('Line lookups follow UTF-16 slice offsets across snapshots, CRLF and trailing empty lines',()=>{
  const text='📄\r\n第一行\n\nx\r\u2028🐈\n'
  const lineAt=createLineLookup(text)
  const changed=text.replace('\n',' ')
  const other=createLineLookup(changed)
  for(const offset of [undefined,NaN,Infinity,-Infinity,1.7,-1.7,...Array.from({length:text.length*2+5},(_,i)=>i-text.length-2)]){
    assert.equal(lineAt(offset),text.slice(0,offset).split('\n').length)
    assert.equal(other(offset),changed.slice(0,offset).split('\n').length)
    assert.equal(lineOf(text,offset),lineAt(offset))
  }
  const rows=text.split('\n')
  for(let i=0,start=0;i<rows.length;i++){
    assert.equal(lineStart(text,i+1),start)
    assert.equal(lineAt(start),i+1)
    start+=rows[i].length+1
  }
  assert.equal(lineStart(text,rows.length+1),-1)
  assert.equal(createLineLookup('')(0),1)
})

test('Line hints distinguish repeated rows, overlapping occurrences and multiline edits',()=>{
  const files={[file]:'aaa\r\n📄行\nabc\n📄行\nabc\nend'}
  const patch=(oldText,line,start)=>makePatch(files,{file,oldText,newText:'x',line,start})
  assert.equal(patch('aa',1),null)
  assert.equal(patch('aa',1,1).start,1)
  assert.equal(patch('abc',1),null)
  assert.equal(patch('abc','5').start,files[file].lastIndexOf('abc'))
  assert.equal(patch('行\nabc',4).start,files[file].lastIndexOf('行'))
  assert.equal(patch('\n📄行',3).start,files[file].lastIndexOf('\n📄行'))
  assert.equal(patch('end',999).line,6)
  assert.equal(patch('end',6,1),null)
  files[file]=files[file].replace('\n',' ')
  assert.equal(patch('end',6).line,5)
})

test('Re-anchoring respects overlapping ties, exact old positions and deletion undo',()=>{
  const prefix='x'.repeat(9000),context='a'.repeat(72)
  const item={start:72,oldText:'a',newText:'',left:context,right:context}
  const moved=prefix+'a'.repeat(146)
  const find=createPatchLocator(moved)
  for(let i=0;i<8;i++){
    assert.equal(find(item),-1)
    assert.equal(find(item,true),-1)
    assert.equal(find({...item,start:prefix.length+72}),prefix.length+72)
  }
  assert.throws(()=>applyPatch(moved,item),/原文已改变/)
  const unique=prefix+'a'.repeat(144)
  assert.equal(applyPatch(unique,item,true).text,unique+'a')
  const all={...item,left:'',right:'',start:0}
  assert.equal(createPatchLocator('')(all,true),0)
  assert.equal(createPatchLocator('b')(all,true),-1)
  assert.equal(createPatchLocator('ba')(all),-1)
})

test('Partial contexts retain the score threshold, short edge matches and ambiguity rules',()=>{
  const item={start:0,oldText:'§',left:'LEFT123456789',right:'abcdefghiRIGHT'}
  const acceptable='Q123456789§abcdefghiQ'
  assert.equal(locate(acceptable,item),10)
  assert.equal(locate(acceptable.slice(2),item),-1)
  assert.equal(locate(acceptable.repeat(2),item),-1)
  const stronger=acceptable+'LEFT123456789§abcdefghiQ'
  assert.equal(locate(stronger,item),stronger.lastIndexOf('§'))
  assert.equal(locate('x§z',{...item,left:'x'}),1)
  assert.equal(locate('z§x',{...item,right:'x'}),1)
})

test('Interrupted anchors compare both sides and include ties outside the long hints',()=>{
  const item={start:0,left:'a'.repeat(72),oldText:'§',right:'b'.repeat(72)}
  for(const [pairs,winner] of [
    [[[32,31],[31,31]],0],
    [[[32,31],[31,32]],-1],
    [[[32,30],[31,31]],-1],
    [[[32,29],[31,31]],1],
    [[[40,40],[31,31]],0],
    [[[55,10],[63,11]],1]
  ]){
    let text='x'.repeat(9000)
    const positions=pairs.map(([l,r])=>{
      const pos=text.length+l
      text+='a'.repeat(l)+'§'+'b'.repeat(r)+'x'
      return pos
    })
    const find=createPatchLocator(text)
    for(let i=0;i<8;i++)assert.equal(find(item),positions[winner]??-1)
  }
})

test('Indexed matching verifies complete strings at every alignment, including colliding blocks',()=>{
  let text=' '.repeat(16*520)+'BB'.repeat(72)+' '.repeat(16)
  const expected=[{pos:text.length+64,anchor:'Aa'.repeat(72),left:64}]
  text+='Aa'.repeat(72)
  for(let i=0;i<64;i++){
    text+=' '.repeat((i-text.length%16+16)%16)
    const anchor='📎'+String(i).padStart(5,'0')+'z'.repeat(24+Math.floor(i/16))
    expected.push({pos:text.length+7,anchor,left:7})
    text+=anchor
  }
  const find=createPatchLocator(text)
  for(const {pos,anchor,left} of expected.reverse()){
    const item={start:0,left:anchor.slice(0,left),oldText:anchor.slice(left,left+3),right:anchor.slice(left+3)}
    assert.equal(find(item),pos)
    assert.equal(locate(text,item),pos)
    assert.equal(find({...item,newText:item.oldText},true),pos)
  }
})

test('Seeded candidate sets select only a unique highest qualifying score in either direction',()=>{
  let seed=20261229,text='📄'.repeat(4200)
  const random=n=>Math.floor((seed=(Math.imul(seed,1664525)+1013904223)>>>0)*n/4294967296)
  const cases=[]
  for(let i=0;i<200;i++){
    const item={start:0,left:'a'.repeat(72),right:'b'.repeat(72),oldText:'§'+i+'!',newText:'¶'+i+'!'}
    const reverse=i%2===1,target=reverse?item.newText:item.oldText
    const matches=[]
    for(let j=0;j<3;j++){
      const full=i%5===0&&j<1+i%2
      const bound=i%3?73:17
      const l=full?72:random(bound),r=full?72:random(bound)
      text+='\n📎'+'a'.repeat(l)
      matches.push({pos:text.length,score:l+r})
      text+=target+'b'.repeat(r)+'。'
    }
    // Both sides are 72 units long, so a short-side exception cannot apply.
    const [best,next]=matches.sort((a,b)=>b.score-a.score)
    cases.push({item,reverse,expected:best.score>=18&&best.score>next.score?best.pos:-1})
  }
  const find=createPatchLocator(text)
  for(const {item,reverse,expected} of cases){
    assert.equal(find(item,reverse),expected)
    assert.equal(locate(text,item,reverse),expected)
  }
})

test('Hundreds of suggestions in a shifted manuscript preserve exact positions and lines',t=>{
  const rows=[],offsets=[]
  let length=0
  for(let i=0;i<5000;i++){
    const row='第'+i+'段 📐 We compare the synthetic calibration example '+i+' under revision with a reference method, at a fixed threshold. 样本。'
    offsets.push(length+row.indexOf('the '))
    rows.push(row)
    length+=row.length+1
  }
  const files={[file]:rows.join('\n')},prefix='前置编辑📎\r\n\n'
  const moved=prefix+files[file]
  const start=performance.now()
  const patches=Array.from({length:300},(_,i)=>{
    const line=1+(i*2971+728)%rows.length
    return makePatch(files,{file,line,oldText:'the ',newText:'a '})
  })
  const find=createPatchLocator(moved),lineAt=createLineLookup(moved)
  for(const patch of patches){
    const pos=find(patch)
    assert.equal(pos,offsets[patch.line-1]+prefix.length)
    assert.equal(lineAt(pos),patch.line+2)
  }
  t.diagnostic('5,000 rows, 300 proposals including index construction and relocation in '+(performance.now()-start).toFixed(1)+' ms')
})
