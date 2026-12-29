// Run with node bench/patches.mjs [--record]. Generated text only.
import assert from 'node:assert/strict'
import {mkdirSync,writeFileSync} from 'node:fs'
import {performance} from 'node:perf_hooks'
import * as previous from './patches-previous.mjs'
import * as patches from '../core/patches.mjs'

const file='main.tex',prefix='前置编辑📎\r\n\n'
const manuscript=width=>Array.from({length:5000},(_,i)=>
  '第'+String(i).padStart(width,'0')+'段 📐 We compare the synthetic calibration example '+i+' under revision with a reference method, at a fixed threshold. 样本。')
const rows=manuscript(0),files={[file]:rows.join('\n')},moved=prefix+files[file]
const proposals=Array.from({length:300},(_,i)=>({file,line:1+(i*2971+728)%rows.length,oldText:'the ',newText:'a '}))
const median=values=>values.slice().sort((a,b)=>a-b)[Math.floor(values.length/2)]

// Include new lookup tables on every run. Time generation, relocation and
// line updates separately. Calculate the median of each combined time too.
function batch(api){
  const t0=performance.now()
  const items=proposals.map(p=>api.makePatch(files,p))
  const t1=performance.now()
  const locateAt=api.createPatchLocator?.(moved)??(item=>api.locate(moved,item))
  const positions=items.map(item=>locateAt(item))
  const t2=performance.now()
  const lineAt=api.createLineLookup?.(moved)??(pos=>api.lineOf(moved,pos))
  const lines=positions.map(pos=>lineAt(pos))
  const t3=performance.now()
  return {
    timings:{makePatch:t1-t0,locate:t2-t1,lines:t3-t2,reanchor:t3-t1,total:t3-t0},
    results:{items,positions,lines}
  }
}

// Check absolute UTF-16 offsets against the generated rows independently.
const offsets=[]
let length=0
for(const row of rows){
  offsets.push(length+row.indexOf('the '))
  length+=row.length+1
}
const before=batch(previous),after=batch(patches)
assert.deepEqual(after.results,before.results)
for(const [i,{line}] of proposals.entries()){
  assert.equal(before.results.items[i].line,line)
  assert.equal(before.results.items[i].start,offsets[line-1])
  assert.equal(before.results.positions[i],offsets[line-1]+prefix.length)
  assert.equal(before.results.lines[i],line+2)
}

const baseline=[],current=[]
function run(api,series){
  const {timings,results}=batch(api)
  assert.deepEqual(results,before.results)
  series.push(timings)
}
for(let i=0;i<9;i++){
  if(i%2){run(patches,current);run(previous,baseline)}
  else{run(previous,baseline);run(patches,current)}
}
const timings=Object.fromEntries(Object.keys(before.timings).map(key=>{
  const a=median(baseline.map(row=>row[key])),b=median(current.map(row=>row[key]))
  return [key,{old:a,current:b,speedup:a/b}]
}))

// Also change a nearby character on every row to interrupt all full anchors.
// Rotate implementations each round. Only relocation is timed in this part.
function interruptedAnchors(){
  const text=manuscript(6).join('\n'),source={[file]:text},prefix='前置编辑。\n'
  const edited=prefix+text.replaceAll('synthetic','sYnthetic')
  const sample=proposals.slice(0,100).map(p=>previous.makePatch(source,p))
  const cases=[]
  for(const target of ['the','e',' ']){
    const items=sample.map(p=>previous.makePatch(source,{file,oldText:target,start:p.start+p.oldText.indexOf(target)}))
    const expected=items.map(p=>p.start+prefix.length)
    const methods=[()=>p=>previous.locate(edited,p),()=>p=>patches.locate(edited,p),()=>patches.createPatchLocator(edited)]
    const raw=methods.map(()=>[])
    for(let i=0;i<5;i++)for(let j=0;j<methods.length;j++){
      const k=(i+j)%methods.length
      const start=performance.now(),find=methods[k]()
      const positions=items.map(item=>find(item))
      raw[k].push(performance.now()-start)
      assert.deepEqual(positions,expected)
    }
    const [old,single,batch]=raw.map(median)
    cases.push({target,old,single,batch,speedup:old/batch,raw:{old:raw[0],single:raw[1],batch:raw[2]}})
  }
  return {codeUnits:edited.length,proposals:sample.length,rounds:5,cases}
}

const partial=interruptedAnchors()
const report={
  node:process.version,platform:process.platform,baselineVersion:'1.1.3',unit:'ms',
  rows:rows.length,codeUnits:moved.length,proposals:proposals.length,rounds:baseline.length,
  first:{old:before.timings,current:after.timings},timings,baseline,current,partial
}
console.log(rows.length,'synthetic rows,',proposals.length,'proposals,',baseline.length,'alternating rounds')
for(const [name,{old,current,speedup}] of Object.entries(timings)){
  console.log(name,'1.1.3',old.toFixed(3),'ms, current',current.toFixed(3),'ms,',speedup.toFixed(2)+'x')
}
for(const {target,old,single,batch} of partial.cases){
  console.log('partial',JSON.stringify(target),'1.1.3',old.toFixed(3),'ms, single',single.toFixed(3),'ms, batch',batch.toFixed(3),'ms')
}
if(process.argv.includes('--record')){
  const dir=new URL('../.work/',import.meta.url)
  mkdirSync(dir,{recursive:true})
  writeFileSync(new URL('patch-comparison.json',dir),JSON.stringify(report,null,2)+'\n')
}
