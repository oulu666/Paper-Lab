import fs from 'node:fs'
import path from 'node:path'
import {fileURLToPath} from 'node:url'
import {spawnSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {createRequire} from 'node:module'
import {build,version as esbuildVersion} from 'esbuild'

const here=path.dirname(fileURLToPath(import.meta.url))
const root=path.resolve(here,'../..')
const review=path.join(root,'ui','Review.tsx')
const fixture=path.join(here,'fixture.tsx')
const rounds=5
const digest=bytes=>createHash('sha256').update(bytes).digest('hex')
const require=createRequire(import.meta.url)
const usage='Usage: node bench/review/run.mjs [path/to/previous/Review.tsx]'

async function bundle(dir,variant,source){
  // 旧组件的相对导入也从当前ui目录解析
  let injected=false
  await build({
    absWorkingDir:root,entryPoints:[fixture],outfile:path.join(dir,variant+'.js'),
    bundle:true,jsx:'automatic',define:{'process.env.NODE_ENV':'"production"'},
    loader:{'.woff2':'dataurl','.woff':'dataurl','.ttf':'dataurl'},logLevel:'silent',
    plugins:[{
      name:'review-snapshot',
      setup(builder){
        builder.onLoad({filter:/[\\/]Review\.tsx$/},args=>{
          if(path.relative(review,args.path)!=='')return
          injected=true
          return {contents:source,loader:'tsx',resolveDir:path.dirname(review)}
        })
      }
    }]
  })
  if(!injected)throw new Error('The requested Review component was not loaded.')
  const policy="default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src data:; img-src data:"
  const html='<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="'+policy+'">'+
    '<link rel="stylesheet" href="'+variant+'.css"></head><body><div id="root"></div><script src="'+variant+'.js"></script></body></html>'
  fs.writeFileSync(path.join(dir,variant+'.html'),html)
}

async function run(previous){
  const sources={current:fs.readFileSync(review)}
  if(previous){
    if(!/\.tsx$/i.test(previous)||!fs.existsSync(previous)||!fs.statSync(previous).isFile()){
      throw new Error('Provide an existing local .tsx file for the previous Review component.')
    }
    sources.previous=fs.readFileSync(previous)
  }
  const order=Array.from({length:rounds},(_,i)=>!previous?['current']:
    i%2?['current','previous']:['previous','current']).flat()
  const work=path.join(root,'.work','review','runs')
  fs.mkdirSync(work,{recursive:true})
  const dir=fs.mkdtempSync(path.join(work,'run-'))
  fs.mkdirSync(path.join(dir,'profile'))
  fs.writeFileSync(path.join(dir,'order.json'),JSON.stringify(order))
  for(const [variant,source] of Object.entries(sources))await bundle(dir,variant,source)

  const env={...process.env}
  delete env.ELECTRON_RUN_AS_NODE
  const child=spawnSync(require('electron'),[path.join(here,'electron.cjs'),dir],{
    cwd:root,env,encoding:'utf8',windowsHide:true,timeout:135000
  })
  if(child.error)throw child.error
  const measurements=path.join(dir,'measurements.json')
  if(!fs.existsSync(measurements))throw new Error('Electron did not return results. '+child.stderr.trim())
  const {rows,error,electron,chromium}=JSON.parse(fs.readFileSync(measurements,'utf8'))
  if(error||child.status!==0||rows?.length!==order.length)throw new Error(error||'Incomplete benchmark results.')

  const variants={}
  for(const [variant,source] of Object.entries(sources)){
    const raw=rows.filter((_,i)=>order[i]===variant)
    const median=Object.fromEntries(Object.keys(raw[0]).map(metric=>{
      const values=raw.map(row=>row[metric]).sort((a,b)=>a-b)
      return [metric,values[Math.floor(values.length/2)]]
    }))
    variants[variant]={reviewSha256:digest(source),median,raw}
  }
  const report={
    rounds,order,platform:process.platform,arch:process.arch,node:process.version,electron,chromium,esbuild:esbuildVersion,
    fixture:{sha256:digest(fs.readFileSync(fixture)),items:1200,pending:999,jobs:60,width:345,height:840,
      language:'en',theme:'light',hardwareAcceleration:false,pollMs:15},
    variants,report:path.relative(root,path.join(dir,'report.json')).split(path.sep).join('/')
  }
  const json=JSON.stringify(report,null,2)
  fs.writeFileSync(path.join(dir,'report.json'),json+'\n')
  console.log(json)
}

const args=process.argv.slice(2)
if(args.length===1&&['-h','--help'].includes(args[0]))console.log(usage)
else if(args.length>1||args[0]?.startsWith('-')||args[0]===''){console.error(usage);process.exitCode=1}
else await run(args[0]).catch(error=>{console.error(error.message);process.exitCode=1})
