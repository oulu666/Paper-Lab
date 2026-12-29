import fs from 'node:fs'
import path from 'node:path'
import {execFileSync} from 'node:child_process'
import * as Res from 'resedit'
import {detectTools,folder,digest} from '../desktop/io.mjs'
import './icon.mjs'

if(process.platform!=='win32'||process.arch!=='x64') throw Error('Build on Windows x64.')
const project=process.cwd(),electron=path.resolve('node_modules/electron/dist')
const version=JSON.parse(fs.readFileSync('package.json','utf8')).version
if(!/^\d+\.\d+\.\d+$/.test(version))throw Error('Invalid version')
const rel=folder(path.resolve('release',version))
const build=fs.mkdtempSync(path.join(folder(path.resolve('.work')),'pack-'))
const out=folder(path.join(build,'Windows-x64'))
const stage=path.join(rel,'Windows-x64')
const res=folder(path.join(out,'resources','app'))
const copy=(src,dest,filter)=>fs.cpSync(src,dest,{recursive:true,filter,force:true})
const save=(file,txt)=>fs.writeFileSync(file,txt,'utf8')
const read=(file)=>fs.readFileSync(file,'utf8')
const hashFile=f=>digest(fs.readFileSync(f))
const seven=process.env.PAPERLAB_7Z||path.join(process.env.ProgramFiles,'7-Zip','7z.exe')
const net=path.join(process.env.SystemRoot,'Microsoft.NET','Framework64','v4.0.30319')
const prepared=path.resolve('.work/toolchain/tectonic.exe')
const tool=process.env.PAPERLAB_TECTONIC||(fs.existsSync(prepared)?prepared:detectTools(project).tectonic)
const cache=path.resolve('.work/texcache')
const check=p=>{if(!p||!fs.existsSync(p))throw Error('Missing resource: '+p)}
for(const p of [tool,cache,seven,net,'dist/index.html','licenses/Tectonic-LICENSE.txt'])check(p)
for(const p of [rel,out,res]){
  if(fs.realpathSync(p).toLowerCase()!==path.resolve(p).toLowerCase())throw Error('Unexpected output path: '+p)
}
if(hashFile(tool)!=='4ab98403c538d2274ee999c3b252ab456b74a7f4c82ac959e276a9f578f52fad')throw Error('Unexpected Tectonic version. Use npm run prepare:tex first.')
if(read('node_modules/electron/dist/version').trim()!==JSON.parse(read('node_modules/electron/package.json')).version)throw Error('Electron runtime version differs from package lock')
console.log('Preparing Electron, Tectonic and offline TeX files…')
for(const f of fs.readdirSync(electron)){
 if(f==='electron.exe'||f==='resources')continue
 const src=path.join(electron,f),dest=path.join(out,f)
 if(fs.statSync(src).isFile()&&fs.existsSync(dest)&&hashFile(src)===hashFile(dest))continue
 copy(src,dest)
}
const destExe=path.join(out,'Paper Lab.exe')
if(!fs.existsSync(destExe)||process.argv.includes('--refresh-shell')){
 const exe=Res.NtExecutable.from(fs.readFileSync(path.join(electron,'electron.exe')),{ignoreCert:true})
 const resources=Res.NtExecutableResource.from(exe)
 const ico=Res.Data.IconFile.from(fs.readFileSync('.work/PaperLab.ico'))
 Res.Resource.IconGroupEntry.replaceIconsForResource(resources.entries,1,1033,ico.icons.map(e=>e.data))
 const vi=Res.Resource.VersionInfo.fromEntries(resources.entries)[0]
 vi.setFileVersion(...version.split('.').map(Number),0,1033)
 vi.setProductVersion(...version.split('.').map(Number),0,1033)
 vi.setStringValues({lang:1033,codepage:1200},{ProductName:'Paper Lab',CompanyName:'Paper Lab',InternalName:'Paper Lab',FileDescription:'Paper Lab',OriginalFilename:'Paper Lab.exe',LegalCopyright:'Paper Lab · See accompanying third-party notices'})
 vi.outputToResourceEntries(resources.entries)
 resources.outputResource(exe)
 fs.writeFileSync(destExe,Buffer.from(exe.generate()))
}
const appPackage={name:'paper-lab-local',productName:'Paper Lab',main:'desktop/main.cjs',type:'module',version}
save(path.join(res,'package.json'),JSON.stringify(appPackage,null,2))
for(const f of ['dist','desktop','core','example'])copy(f,path.join(res,f),src=>!path.basename(src).startsWith('.')&&!fs.lstatSync(src).isSymbolicLink())
// Remove obsolete generated Vite chunks only in our own staged release.
const assets=path.join(res,'dist','assets')
if(fs.realpathSync(assets).toLowerCase()!==assets.toLowerCase())throw Error('Unexpected asset location')
for(const name of fs.readdirSync(assets)){
 if(/^[\w.-]+-[\w-]{8,}\.(?:m?js|css)$/.test(name)&&!fs.existsSync(path.join('dist/assets',name)))fs.unlinkSync(path.join(assets,name))
}
const runtime=folder(path.join(res,'runtime'))
copy(tool,path.join(runtime,'tectonic.exe'))
// Only official bundle files whose sizes agree with the bundle index are eligible.
const bd=path.join(cache,'bundles/data')
const wanted='6ffe055852f8faf66c0acbe1a7fb27f87b869a90bad1204f3bf4d9683f597c7c'
const index=wanted+'.index'
const wantedFiles=JSON.parse(read('scripts/tex-sha256.json'))
if(hashFile(path.join(bd,index))!=='0fb434b0fa5fdebea7f767ed9c31939c99a780d6f95cd3f540aae55910bb5697')throw Error('Unexpected Tectonic bundle index')
const names=new Map(read(path.join(bd,index)).trim().split('\n').map(s=>{const m=/^(.+) \d+ (\d+)$/.exec(s.trim());return m?[m[1],+m[2]]:['',0]}))
let packages=0
const seed=path.join(runtime,'texcache')
const ok=folder(path.join(seed,'bundles/data',wanted))
function copyVerified(name,expected){
 const src=path.join(cache,name),dest=path.join(seed,name)
 if(!fs.lstatSync(src).isFile()||fs.realpathSync(src).toLowerCase()!==src.toLowerCase())throw Error('Unexpected path for '+name)
 folder(path.dirname(dest))
 fs.copyFileSync(src,dest,fs.constants.COPYFILE_EXCL)
 if(expected&&hashFile(dest)!==expected)throw Error('Unexpected TeX file content: '+name)
}
copyVerified('bundles/data/'+index,'0fb434b0fa5fdebea7f767ed9c31939c99a780d6f95cd3f540aae55910bb5697')
copyVerified('formats/'+wanted+'-latex-33.fmt','a86ffcac335474fb9fae47cd9986b929719dc3ddf29bfb31123ecc1790ef6bbb')
const mapping='bundles/hashes/https,58,,47,,47,relay.fullyjustified.net,47,default_bundle_v33.tar'
copyVerified(mapping)
for(const [file,sha] of Object.entries(wantedFiles)){
 if(!names.has(file)||path.basename(file)!==file||names.get(file)!==fs.statSync(path.join(bd,wanted,file)).size)throw Error('Unexpected bundle file: '+file)
 copyVerified('bundles/data/'+wanted+'/'+file,sha)
 packages++
}
if(packages!==753)throw Error('Incomplete TeX manifest')
const bundleID=read(path.join(seed,mapping)).trim()
if(bundleID!==index.slice(0,-6))throw Error('TeX bundle ID differs from its file index')
save(path.join(ok,'SHA256SUM'),bundleID)
for(const file of ['article.cls','plain.bst','FandolSong-Regular.otf','xeCJK.sty','IEEEtran.cls','ec-lmr5.tfm','ec-lmr6.tfm','ec-lmr7.tfm'])check(path.join(ok,file))
const legal=folder(path.join(out,'Third-party'))
copy('licenses',legal)
const dep=JSON.parse(read('package-lock.json')).packages
let notes=['Paper Lab '+version,'Runtime dependencies and license notices','Electron '+read('node_modules/electron/dist/version').trim()+' · LICENSE and LICENSES.chromium.html','Tectonic · https://github.com/tectonic-typesetting/tectonic','Unmodified TeX Live package files made available by the Tectonic default bundle v33.','Bundle index and package license information https://relay.fullyjustified.net/default_bundle_v33.tar and https://ctan.org/','The TeX package list is in TeX-files.txt. Original notices in each file apply.','Font, example figure and TeX notices: Font-and-TeX-notices.txt (including OFL.txt)','Fandol font sources and licensing: https://ctan.org/pkg/fandol · https://mirrors.ctan.org/fonts/fandol/','','']
for(const [name,p] of Object.entries(dep)){
 if(!name||p.dev||p.optional||!fs.existsSync(name))continue
 const license=fs.readdirSync(name).find(f=>/^licen[cs]e(\.(md|txt))?$/i.test(f))
 notes.push(name.replace('node_modules/','')+' '+p.version+' · '+(p.license||''),p.resolved||'',license?read(path.join(name,license)):'', '' )
}
save(path.join(legal,'NOTICES.txt'),notes.join('\r\n'))
save(path.join(legal,'TeX-files.txt'),fs.readdirSync(ok).sort().join('\r\n'))
for(const guide of ['使用说明.md','docs/PRIVACY.md','docs/GUIDE.en.md'])if(fs.existsSync(guide))copy(guide,path.join(out,path.basename(guide)))
console.log('Bundled',packages,'TeX files,',fs.statSync(destExe).size,'byte native shell.')
// Publish a complete tree so old files can never enter the portable archive.
if(fs.existsSync(stage)){
 if(fs.realpathSync(stage).toLowerCase()!==stage.toLowerCase()||!fs.existsSync(path.join(stage,'resources/app/package.json')))throw Error('Unexpected stage')
 fs.renameSync(stage,path.join(build,'previous-stage'))
}
fs.renameSync(out,stage)
if(process.argv.includes('--stage'))process.exit(0)
const archive=path.join(build,'PaperLab-Windows-x64.zip')
const exec=(cmd,args,opts={})=>execFileSync(cmd,args,{stdio:'inherit',windowsHide:true,...opts})
console.log('Compressing portable files…')
exec(seven,['a','-tzip','-mm=Deflate','-mx=5','-mmt=4','-mcu=on','-bsp0','-bb0',archive,'.\\*'],{cwd:stage})
exec(seven,['t','-bsp0','-bb0',archive])
const zip=path.join(rel,'PaperLab-Windows-x64.zip')
fs.copyFileSync(archive,zip)
const zipHash=hashFile(zip)
const buildID=zipHash.slice(0,14)
console.log('Building standalone Windows launcher',buildID)
const meta=path.join(build,'BuildInfo.cs')
save(meta,'internal static class BuildInfo { public const string Id="'+buildID+'"; public const string ZipHash="'+zipHash+'"; }')
const indexFile=path.join(build,'PaperLab.index')
const records=[]
function indexTree(dir){
 for(const item of fs.readdirSync(dir,{withFileTypes:true}).sort((a,b)=>a.name.localeCompare(b.name,'en'))){
  const src=path.join(dir,item.name)
  if(item.isDirectory())indexTree(src)
  else if(item.isFile()){
   const name=path.relative(stage,src).replaceAll('\\','/')
   if(/[\t\r\n]/.test(name))throw Error('Invalid name in archive')
   records.push([hashFile(src),fs.statSync(src).size,name].join('\t'))
  }else throw Error('Unexpected link in archive')
 }
}
indexTree(stage)
save(indexFile,records.join('\n')+'\n')
const launch=path.join(rel,'Paper Lab.exe')
exec(path.join(net,'csc.exe'),['/nologo','/target:winexe','/platform:x64','/optimize+','/codepage:65001','/win32icon:'+path.resolve('.work/PaperLab.ico'),'/out:'+launch,'/resource:'+archive+',PaperLab.zip','/resource:'+indexFile+',PaperLab.index','/resource:'+path.resolve('.work/PaperLab.png')+',PaperLab.png','/reference:System.Windows.Forms.dll','/reference:System.Drawing.dll','/reference:System.IO.Compression.dll','/reference:System.IO.Compression.FileSystem.dll',path.resolve('scripts/Launcher.cs'),meta])
const exeHash=hashFile(launch)
save(path.join(rel,'SHA256SUMS.txt'),exeHash+'  Paper Lab.exe\r\n'+zipHash+'  PaperLab-Windows-x64.zip\r\n')
save(path.join('.work','last-package.json'),JSON.stringify({buildID,zipHash,exeHash,packages,version,launcherSize:fs.statSync(launch).size,binary:hashFile(path.join(stage,'Paper Lab.exe'))},null,2))
console.log('Release complete:',launch,'size',fs.statSync(launch).size)
