const {app,BrowserWindow}=require('electron')
const fs=require('node:fs')
const path=require('node:path')
const {pathToFileURL}=require('node:url')

const dir=process.argv[2]
const file=name=>path.join(dir,name)
const order=JSON.parse(fs.readFileSync(file('order.json'),'utf8'))
const allowed=new Set([...new Set(order)].flatMap(variant=>
  ['html','js','css'].map(ext=>pathToFileURL(file(variant+'.'+ext)).href)))

app.setPath('userData',file('profile'))
app.setPath('sessionData',file('profile'))
app.disableHardwareAcceleration()
app.commandLine.appendSwitch('disable-background-networking')
app.commandLine.appendSwitch('disable-component-update')

let finished=false
function finish(result){
  if(finished)return
  finished=true
  fs.writeFileSync(file('measurements.json'),JSON.stringify(result,null,2))
  app.exit(result.error?1:0)
}
setTimeout(()=>finish({error:'The review benchmark timed out.'}),120000)

app.whenReady().then(async()=>{
  const window=new BrowserWindow({
    show:false,width:600,height:840,useContentSize:true,
    webPreferences:{
      offscreen:true,backgroundThrottling:false,partition:'paper-review-benchmark',
      contextIsolation:true,nodeIntegration:false,sandbox:true
    }
  })
  const contents=window.webContents
  contents.setWindowOpenHandler(()=>({action:'deny'}))
  contents.on('will-navigate',event=>event.preventDefault())
  contents.session.webRequest.onBeforeRequest((details,callback)=>{
    callback({cancel:!allowed.has(details.url)&&!details.url.startsWith('data:')})
  })
  contents.on('render-process-gone',(_,info)=>finish({error:'Renderer exited: '+info.reason}))
  const rows=[]
  for(const variant of order){
    await window.loadFile(file(variant+'.html'))
    const result=await contents.executeJavaScript('window.reviewTest')
    const metrics=['mountMs','mounted','nodes','openMs','tierMs']
    if(!metrics.every(key=>Number.isFinite(result?.[key])&&result[key]>=0)||!result.mounted||!result.nodes){
      throw new Error('Invalid measurements for '+variant)
    }
    rows.push(Object.fromEntries(metrics.map(key=>[key,result[key]])))
  }
  finish({electron:process.versions.electron,chromium:process.versions.chrome,rows})
}).catch(error=>finish({error:error.message}))
