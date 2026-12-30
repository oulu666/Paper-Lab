// Loaded only in the offline test process. Keep tool discovery inside the checkout.
import childProcess from 'node:child_process'
import fs from 'node:fs'
import {syncBuiltinESMExports} from 'node:module'
import {Socket} from 'node:net'
import path from 'node:path'

const home=path.resolve('.work/ci-home')
fs.mkdirSync(home,{recursive:true})
Object.assign(process.env,{
  PAPERLAB_TEST_APP:process.cwd(), PATH:'',
  HOME:home, USERPROFILE:home, APPDATA:home, LOCALAPPDATA:home,
  TEMP:home, TMP:home, TMPDIR:home,
  PAPERLAB_ENGINE_RES:home, PAPERLAB_TECTONIC:'', TECTONIC_CACHE_DIR:''
})

// Fail even if a provider catches the error and falls back to an empty result.
const attempts=new Set()
const block=api=>()=>{
  attempts.add(api)
  throw Error('Offline test attempted '+api)
}
globalThis.fetch=block('fetch')
Socket.prototype.connect=block('socket connection')
for(const key of ['spawn','spawnSync','exec','execSync','execFile','execFileSync','fork']){
  childProcess[key]=block(key)
}
syncBuiltinESMExports()
process.once('exit',()=>{
  if(attempts.size){
    console.error('Blocked by offline CI:',[...attempts].join(', '))
    process.exitCode=1
  }
})

// Running this file loads complete suites. Mixed suites use this file only
// as a preload and opt in to specific offline cases in the workflow.
if(import.meta.main){
  for(const suite of [
    'core','search','patch-performance','provider-scope',
    'translation-providers','translation-tex','translation-workspace','translation-codex',
    'translation-fast','translation-reuse','translation-stream','connections','deepseek',
    'recovery','workspace','workspace-safety','engine-cache'
  ])await import('../tests/'+suite+'.test.mjs')
}
