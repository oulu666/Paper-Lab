import assert from 'node:assert/strict'
import {loadModule} from './support.mjs'
const {modelRun,ollamaModels}=await loadModule('desktop/providers.mjs')
const {settingsFor}=await loadModule('core/guides.mjs')
const {applyPatch}=await loadModule('core/patches.mjs')
const models=await ollamaModels()
assert.ok(models.length,'Ollama 服务没有本地模型')
const model=process.env.PAPERLAB_TEST_MODEL||models.find(m=>m.startsWith('qwen2.5:7b')&&!m.includes('cloud'))
assert.ok(model&&models.includes(model)&&!model.includes('cloud'),'请通过 PAPERLAB_TEST_MODEL 指定已安装的本地测试模型')
const original='We utilize a small dataset in order to evaluate the model.'
const file='main.tex'
const snapshot={files:{[file]:'\\section{Method}\n'+original+'\n'},settings:settingsFor(),entry:file}
const job={type:'revision',provider:'ollama',model,prompt:'仅将选中句里的 utilize 替换为 use，保留原句其他字词不变。请给出一条建议。',selection:{file,line:2,text:original,kind:'text'}}
const time=Date.now()
const r=await modelRun(snapshot,job,{signal:new AbortController().signal,stage:console.log})
assert.equal(r.resolvedModel,model)
console.log('Model',r.resolvedModel,Date.now()-time,'ms')
assert.equal(r.items.length,1,'应得到一条能匹配原文的提案')
const result=applyPatch(snapshot.files[file],r.items[0])
assert.equal(result.text,snapshot.files[file].replace('utilize','use'))
assert.equal(applyPatch(result.text,r.items[0],true).text,snapshot.files[file])
console.log('Input:',original)
console.log('Output:',result.text.split('\n')[1])
console.log('OLLAMA_OK · model ID, JSON response, exact patch and undo verified')
