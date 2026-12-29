// Compare two already extracted portable builds using the same synthetic paper.
import fs from 'node:fs'
import path from 'node:path'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
const paths=process.argv.slice(2,4)
if(paths.length!==2)throw Error('Provide the two Windows-x64/resources/app directories, old then new.')
const versions=paths.map(p=>JSON.parse(fs.readFileSync(path.join(p,'package.json'),'utf8')).version)
assert.equal(new Set(versions).size,2)
const dir=path.resolve('.work/compiler-benchmark')
fs.mkdirSync(dir,{recursive:true})
const results=[[],[]]
const rounds=5
for(let round=0;round<rounds;round++){
 for(const index of round%2?[1,0]:[0,1]){
  const version=versions[index]
  console.log('Trial',round+1,version)
  execFileSync(process.execPath,['bench/compiler.mjs',path.resolve(paths[index])],{
   windowsHide:true,stdio:['ignore','inherit','inherit'],env:{...process.env,SOURCE_DATE_EPOCH:'1704067200'}})
  results[index].push(JSON.parse(fs.readFileSync(path.join(dir,version+'.json'),'utf8')))
  fs.writeFileSync(path.join(dir,'trials.json'),JSON.stringify(results,null,2))
 }
}
assert.equal(new Set(results.flatMap(series=>series.map(v=>v.points))).size,1)
const operations=['setupAndBuild','forced','warm','reopen','edited','burstMs']
const medians=operations.map(operation=>{
 const [before,after]=results.map(a=>a.map(row=>row[operation]).sort((x,y)=>x-y)[Math.floor(rounds/2)])
 return [operation,{before,after,speedup:before/after}]
})
const report={versions,rounds,unit:'ms',platform:process.platform,node:process.version,summary:Object.fromEntries(medians),results}
fs.writeFileSync(path.join(dir,'compiler.json'),JSON.stringify(report,null,2)+'\n')
console.table(report.summary)
