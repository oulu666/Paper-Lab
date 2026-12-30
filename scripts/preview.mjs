// Local QA surface: disposable example only, with no remote providers, folder picker,
// arbitrary path access or writes outside its own test directory. Not in the release.
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import {pathToFileURL} from 'node:url'
const version=JSON.parse(fs.readFileSync('package.json','utf8')).version
const target=process.argv.includes('--packaged')?'release/'+version+'/Windows-x64/resources/app':'.'
const res=path.resolve(target)
const {Workspace}=await import(pathToFileURL(path.join(res,'desktop/workspace.mjs')))
const id=crypto.randomBytes(16).toString('hex')
const prefix='/'+id+'/'
const data=path.resolve('.work/ui-'+id.substring(0,7))
const studio=new Workspace({res,data,customTools:{tectonic:(await import(pathToFileURL(path.join(res,'desktop/io.mjs')))).detectTools(res).tectonic}})
const demo=studio.demo()
const dist=path.join(res,'dist')
const api=async(op,a)=>{
  switch(op){
    case 'init':return studio.openView()
    case 'locale':return true
    case 'checkpoint':return studio.checkpoint(a.drafts)
    case 'recover':return studio.resolveRecovery(a)
    case 'openFile':return studio.open(demo.root,true)
    case 'demo':return studio.demo(true)
    case 'reload':return studio.open(studio.p.root,studio.p.demo)
    case 'open':return studio.open(demo.root,true)
    case 'forgetRecent':return studio.forgetRecent(a.id)
    case 'recent':return studio.recentOpen(a.id)
    case 'create':return studio.create(data,a.name,a.lang)
    case 'save':return studio.save(a.drafts)
    case 'settings':return studio.setSettings({...a,settings:{...a.settings,provider:'gpt',onlineTex:false,engine:'tectonic'}})
    case 'newFile':return studio.addFile(a.name)
    case 'probe':return {available:{tectonic:true},models:[]}
    case 'dirty':case 'reveal':return true
    case 'compile':{const r=await studio.compile(a);return {...r,bytes:r.bytes&&Buffer.from(r.bytes).toString('base64')}}
    case 'review':return studio.revise(a)
    case 'job':throw Error('网页预览不调用模型。请在桌面版中提交。')
    case 'jobImage':return studio.readImage(a.id)
    case 'jobAction':return studio.jobAction(a)
    case 'sync':return {jobs:studio.p.jobs,items:studio.p.items,id:studio.p.id}
    case 'export':return studio.exportPdf(path.join(data,'export.pdf'),a.fingerprint)
    case 'exportReport':return studio.exportReport(path.join(data,'review.md'),a.markdown)
    default:throw Error('Unsupported QA operation')
  }
}
const bridge=`let listener=()=>{},previous=''
window.paper={call:async(op,args={})=>{
  const r=await fetch('./api',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({op,args})})
  const {value,error}=await r.json();if(error)throw Error(error)
  if(value?.bytes)value.bytes=Uint8Array.from(atob(value.bytes),c=>c.charCodeAt(0))
  return value
},listen:cb=>{listener=cb;return ()=>{listener=()=>{}}}}
setInterval(async()=>{try{const d=await window.paper.call('sync');const key=JSON.stringify(d);if(previous!==key){previous=key;listener(d)}}catch{}},450)`
const types={'.html':'text/html; charset=utf-8','.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.png':'image/png','.wasm':'application/wasm'}
const server=http.createServer(async(req,res)=>{
  res.setHeader('Cache-Control','no-store')
  res.setHeader('Referrer-Policy','no-referrer')
  res.setHeader('X-Frame-Options','DENY')
  const host='127.0.0.1:'+server.address().port
  if(req.headers.host!==host||!req.url.startsWith(prefix)){res.writeHead(404);return res.end()}
  const key=req.url.slice(prefix.length).split('?')[0]||'index.html'
  if(key==='api'&&req.method==='POST'&&req.headers.origin==='http://'+host&&req.headers['content-type']==='application/json'){
    res.setHeader('Content-Type','application/json')
    try{
      let input=''
      req.setEncoding('utf8')
      for await(const data of req){input+=data;if(input.length>16e6)throw Error('数据过长')}
      const {op,args}=JSON.parse(input)
      const value=await api(op,args)
      return res.end(JSON.stringify({value}))
    }catch(e){return res.end(JSON.stringify({error:e.message}))}
  }
  if(key==='test.js'){res.setHeader('Content-Type','text/javascript');return res.end(bridge)}
  const f=path.resolve(dist,key)
  if(!f.startsWith(dist+path.sep)||!fs.existsSync(f)||!fs.statSync(f).isFile()){res.writeHead(404);return res.end()}
  res.setHeader('Content-Type',types[path.extname(f)]||'application/octet-stream')
  if(key==='index.html')return res.end(fs.readFileSync(f,'utf8').replace('<head>','<head><script src="./test.js"></script>'))
  fs.createReadStream(f).pipe(res)
})
server.listen(0,'127.0.0.1',()=>console.log('QA server: http://127.0.0.1:'+server.address().port+prefix+'\nData: '+data))
server.on('error',e=>{console.error(e);process.exitCode=1})
process.on('SIGINT',()=>{studio.close();server.close();process.exit(0)})
