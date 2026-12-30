// Run only from scripts/smoke.cjs in its disposable Electron profile.
const fs=require('node:fs')
const path=require('node:path')
const {pathToFileURL}=require('node:url')
const {createHash}=require('node:crypto')
const assert=require('node:assert/strict')

const passage=String.raw`Across 120 held-out samples, the mean error fell from 8.4\% to 5.1\%. The bound $E \leq \epsilon$ still holds under the assumptions in \cite{example}.`
const chinese='我们使用独立的测试集评估模型，并报告了每组的平均误差。'
const longPassage='The study used a separate validation set to assess errors. '.repeat(90).trim()
const main=String.raw`\documentclass[11pt]{article}
\usepackage{xeCJK}
\IfFontExistsTF{SimSun}{\setCJKmainfont{SimSun}}{\setCJKmainfont{FandolSong-Regular.otf}}
\begin{document}
\section{Error analysis}
${passage}

${chinese}

\begin{thebibliography}{1}
\bibitem{example} Anonymous. A synthetic example for translation.
\end{thebibliography}
\end{document}
${longPassage}
`
const calls=[]
const nativeCopies=[]
const sourceReady=Promise.withResolvers(),pdfReady=Promise.withResolvers()
const queuedTargets=['ko','de','es','fr']
let disk,translated,english,model,workspace
exports.setup=async({res,root,temp,data,replay})=>{
 const clipboard=require('electron').clipboard
 const intercept=text=>nativeCopies.push(text)
 clipboard.writeText=intercept
 assert.equal(require('electron').clipboard.writeText,intercept)
 const paper=path.join(temp,'Translation study')
 fs.mkdirSync(paper)
 disk=path.join(paper,'main.tex')
 fs.writeFileSync(disk,main,{flag:'wx'})
 const id=createHash('sha256').update(paper.toLowerCase()).digest('hex').slice(0,16)
 fs.mkdirSync(data,{recursive:true})
 fs.writeFileSync(path.join(data,'recent.json'),JSON.stringify([{id,root:paper,name:path.basename(paper),demo:false}]))
 const {Workspace}=await import(pathToFileURL(path.join(res,'desktop','workspace.mjs')).href)
 const {protectTex}=await import(pathToFileURL(path.join(res,'core','translationTex.mjs')).href)
 if(replay){
   const answers=JSON.parse(fs.readFileSync(path.join(root,'.work','translation-live.json'),'utf8'))
   assert.equal(answers[0].source,passage);assert.equal(answers[1].source,chinese)
   assert.equal(answers[0].model,answers[1].model)
   translated=answers[0].translation;english=answers[1].translation;model=answers[0].model
   assert.equal(protectTex(passage).restore(protectTex(translated).masked),translated)
 }else{
   translated=protectTex(passage).restore('在 [[PL1]] 个测试样本上，平均误差从 [[PL2]] 降至 [[PL3]]。在相应条件下，界 [[PL4]] 仍成立，见 [[PL5]]。')
   english='We used an independent test set to evaluate the model and reported the mean error of each group.'
 }
 const original=Workspace.prototype.open
 Workspace.prototype.open=function(...args){
   workspace=this
   this.tools.codex='fixture'
   this.tools.dsh='fixture'
   this.launcher=async(_snap,job,{signal,preview})=>{
     assert.equal(job.type,'translation')
     assert.equal(job.hasImage,undefined)
     assert.ok(!job.previous&&!job.image&&!job.reference&&!job.pdfText)
     calls.push({job,signal,preview})
     const source=job.selection.kind==='source'
     assert.equal(job.selection.text.replace(/\s+/g,''),(source?passage:chinese).replace(/\s+/g,''))
     assert.ok(job.model)
     if(replay)assert.equal(job.model,model)
     if(source){
       assert.equal(job.targetLanguage,'zh')
       await sourceReady.promise
     }else{
       assert.ok(job.targetLanguage==='en'||queuedTargets.includes(job.targetLanguage))
       if(calls.length===2)await pdfReady.promise
       else await new Promise((_,reject)=>signal.addEventListener('abort',()=>reject(signal.reason),{once:true}))
     }
     return {summary:'',translation:source?translated:english,items:[],resolvedModel:replay?model:job.model,streamed:!source}
   }
   return original.apply(this,args)
 }
 Workspace.prototype.probe=async function(){return {available:{gpt:true,codex:true,dsh:true,tectonic:true},models:[],codexAuth:'chatgpt'}}
}
exports.run=async({win,js,wait,click,visible,set,key,capture,compiled,evaluate,pause,ok})=>{
 const read=()=>fs.readFileSync(disk,'utf8')
 const close=()=>click('.tr-header .icon:last-child')
 const content=()=>js('document.querySelector(".tr-output .tr-body")?.innerText')
 const noResult=async()=>assert.equal(await js('!!document.querySelector(".tr-output .tr-body,.tr-output .copy-text,.tr-replace,.tr-confirm-apply,.tr-undo")'),false)
 const submit=()=>click('.tr-submit:enabled')
 const cancel=async()=>{
   await click('.tr-stop:enabled')
   await wait('document.querySelector(".tr-empty b")?.innerText==="Cancelled"','cancel translation')
   await noResult()
   assert.equal(await js('!!document.querySelector(".tr-preview")'),false)
 }
 async function selectSource(text){
   await click('.editorbar button[aria-keyshortcuts="Control+F"]')
   await set('.cm-search input[name="search"]',text.replaceAll('\\','\\\\'))
   await click('.cm-search button[name="next"]')
   await click('.cm-search button[name="close"]')
   await visible('.source-translate')
 }
 async function reopenSource(){
   await close()
   await wait('!document.querySelector(".tr-dialog")','close translation')
   await selectSource(passage)
 }
 async function dimensions(width,height){
   win.setContentSize(width,height)
   await pause(220)
   const sizes=await evaluate(()=>{
     const d=document.querySelector('.tr-dialog'),a=d.getBoundingClientRect()
     return [innerWidth-a.right,innerHeight-a.bottom,d.clientWidth-d.scrollWidth,d.clientHeight-d.scrollHeight,
       ...Array.from(d.querySelectorAll('button')).filter(b=>b.getClientRects().length).map(b=>a.right-b.getBoundingClientRect().right)]
   })
   assert.ok(sizes.every(n=>n>=-2),JSON.stringify({width,height,sizes}))
 }
 async function stacked(){
   // The app window has a native 790px minimum. Exercise the CSS container breakpoint separately.
   const initial=await evaluate(()=>{
     const d=document.querySelector('.tr-dialog'),previous=d.style.maxWidth
     d.style.maxWidth='490px'
     return previous
   })
   try{
     await dimensions(790,650)
     assert.ok(await js('document.querySelector(".tr-dialog").clientWidth<=490'))
     assert.equal(await js('getComputedStyle(document.querySelector(".tr-columns")).flexDirection'),'column')
   }finally{await evaluate(value=>{document.querySelector('.tr-dialog').style.maxWidth=value},initial)}
 }
 await visible('.brand')
 await click('.brand')
 await set('.welcome-prefs label:first-child select','zh')
 await set('.welcome-prefs label:last-child select','light')
 await click('.welcome-return')
 await compiled()
 await key('3')
 await visible('.cm-content')
 await click('.right-tabs button:first-child')
 await set('.composer textarea','Keep my unsent revision')
 await selectSource(passage)
 await click('.source-translate')
 await visible('.tr-dialog[open]')
 assert.equal(await js('document.querySelector(".tr-direction select").value'),'zh')
 assert.equal(await js('document.querySelectorAll(".tr-direction select option").length'),7)
 assert.equal(await js('document.querySelector(".tr-mode select").value'),'quick')
 for(const target of ['en','ja','ko','fr','de','es','zh']){
   await set('.tr-direction select',target)
   assert.equal(await js('document.querySelector(".tr-direction select").value'),target)
   assert.equal(await js('document.querySelector(".tr-output header small").textContent'),await js('document.querySelector(".tr-direction select").selectedOptions[0].textContent'))
 }
 assert.equal(calls.length,0)
 await dimensions(790,560)
 await dimensions(1100,730)
 await dimensions(1430,875)
 ok('Source selection opens with seven languages and no automatic request')
 await visible('.tr-submit:enabled')
 await evaluate(()=>{
   const submit=document.querySelector('.tr-submit')
   submit.click();submit.click()
 })
 await visible('.tr-stop')
 await visible('.tr-timer')
 await noResult()
 assert.equal(calls.length,1)
 assert.equal(calls[0].job.quick,true)
 assert.equal(calls[0].job.effort,'low')
 assert.equal(workspace.p.settings.effort,'medium')
 await reopenSource()
 await click('.source-translate')
 await visible('.tr-info .tr-reused')
 await visible('.tr-stop')
 await noResult()
 assert.equal(calls.length,1)
 sourceReady.resolve()
 await visible('.tr-output .tr-body')
 assert.equal(calls.length,1)
 assert.equal(read(),main)
 await wait('!!document.querySelector(".tr-output .katex")','translated equation')
 await visible('.tr-replace:enabled')
 ok('Quick mode leaves review settings intact, a double click and reopening a running translation share one request')
 await capture('translation')
 await set('.tr-direction select','ja')
 await visible('.tr-submit.primary:enabled')
 await noResult()
 await set('.tr-direction select','zh')
 await visible('.tr-output .tr-body[lang="zh"]')
 await visible('.tr-info .tr-reused')
 await set('.tr-mode select','project')
 await visible('.tr-submit.primary:enabled')
 await noResult()
 await set('.tr-mode select','quick')
 await visible('.tr-output .tr-body[lang="zh"]')
 await visible('.tr-info .tr-reused')
 assert.equal(calls.length,1)
 ok('Language and mode changes hide unrelated output and replacement actions without sending text')
 const revisionProvider=()=>js('document.querySelector(".composer .provider-block select").value')
 assert.equal(await revisionProvider(),'gpt')
 assert.equal(await js('document.querySelector(".tr-provider select").value'),'gpt')
 await set('.tr-provider select','dsh')
 assert.equal(await js('document.querySelector(".tr-provider select").value'),'dsh')
 await visible('.tr-submit.primary:enabled')
 await noResult()
 assert.equal(await revisionProvider(),'gpt')
 assert.equal(workspace.p.settings.provider,'gpt')
 assert.equal(calls.length,1)
 await set('.tr-provider select','gpt')
 await visible('.tr-output .tr-body[lang="zh"]')
 await visible('.tr-info .tr-reused')
 assert.equal(await revisionProvider(),'gpt')
 assert.equal(calls.length,1)
 ok('Choosing DeepSeek Harness for translation keeps GPT for revisions. Returning to GPT reuses the result without a new request')
 await reopenSource()
 // Time from click to a visible result in the renderer, without the polling interval of wait().
 const cachedMs=await evaluate(()=>new Promise((resolve,reject)=>{
   const observer=new MutationObserver(()=>{
     const result=document.querySelector('.tr-output .tr-body[lang="zh"]')
     if(!result?.getClientRects().length||!result.innerText||!document.querySelector('.tr-info .tr-reused'))return
     observer.disconnect();clearTimeout(timer)
     resolve(Math.round((performance.now()-start)*10)/10)
   })
   const timer=setTimeout(()=>{observer.disconnect();reject(Error('Missing reused translation after reopening'))},10000)
   observer.observe(document.body,{childList:true,subtree:true})
   const start=performance.now()
   document.querySelector('.source-translate').click()
 }))
 assert.equal(calls.length,1)
 assert.equal(workspace.p.jobs.length,1)
 ok('Reselecting completed source shows the existing result without another model call ('+cachedMs+' ms from click to visible output)')
 await click('.tr-raw')
 assert.equal(await content(),translated)
 assert.equal(await js('document.querySelector(".tr-columns section:first-child .tr-body").innerText'),passage)
 await evaluate(()=>{
  Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async value=>{window.testCopy=value}}})
 })
 await click('.tr-output .copy-text')
 assert.equal(await js('window.testCopy'),translated)
 assert.equal(nativeCopies.length,0)
 await evaluate(()=>{navigator.clipboard.writeText=async()=>{throw Error('Clipboard permission denied')}})
 await click('.tr-output .copy-text')
 await click('.tr-columns section:first-child .copy-text')
 assert.deepEqual(nativeCopies,[translated,passage])
 assert.equal(await evaluate(()=>window.paper.call('copyTranslation',{id:'unknown',side:'result',text:'ignore'})),false)
 assert.equal(nativeCopies.length,2)
 await dimensions(790,560)
 await stacked()
 await dimensions(1430,875)
 ok('Rendered formula, original TeX, two columns and a narrow stacked layout, browser copy and native clipboard fallback')
 await click('.tr-replace:enabled')
 await visible('.tr-confirm-apply')
 assert.equal(await js('document.activeElement.matches(".tr-cancel-confirm")'),true)
 assert.equal(read(),main)
 await click('.tr-cancel-confirm')
 assert.equal(read(),main)
 await click('.tr-replace:enabled')
 await click('.tr-confirm-apply:enabled')
 await visible('.tr-info .tr-ok')
 assert.equal(read(),main.replace(passage,()=>translated))
 await wait('!!document.querySelector(".build-status.good")','recompiled replacement')
 await click('.tr-undo:enabled')
 await wait('!document.querySelector(".tr-info .tr-ok")','translation undo')
 assert.equal(read(),main)
 await close()
 assert.equal(await js('document.querySelector(".composer textarea").value'),'Keep my unsent revision')
 await wait('!!document.querySelector(".build-status.good")','recompiled original')
 ok('Cancel confirmation, replace only the selection, undo and keep the unsent revision')
 await selectSource(longPassage)
 await evaluate(()=>{
   const ed=document.querySelector('.cm-content')
   ed.focus()
   ed.dispatchEvent(new KeyboardEvent('keydown',{key:'T',code:'KeyT',keyCode:84,which:84,ctrlKey:true,shiftKey:true,bubbles:true,cancelable:true}))
 })
 await visible('.tr-dialog .tr-long')
 await dimensions(790,560)
 assert.equal(await evaluate(()=>{
    const node=document.querySelector('.tr-body')
    node.scrollTop=node.scrollHeight
    return node.scrollTop>100?node.innerText.length:-1
 }),longPassage.length)
 assert.equal(calls.length,1)
 await close()
 win.setContentSize(1430,875);await pause(180)
 ok('Shortcut opens a scrollable long text preview in a narrow window without sending')
 await click('.brand')
 await set('.welcome-prefs label:first-child select','en')
 await set('.welcome-prefs label:last-child select','dark')
 await click('.welcome-return')
 await key('1')
 await compiled()
 await wait('document.querySelectorAll(".textLayer span").length>5','PDF text')
 await evaluate(text=>{
  const layer=document.querySelector('.sheet[data-page="1"] .textLayer')
  const walker=document.createTreeWalker(layer,NodeFilter.SHOW_TEXT)
  const map=[]
  let raw='',node
  while(node=walker.nextNode()){
    for(let i=0;i<node.length;i++)if(!/\s/.test(node.data[i])){map.push([node,i]);raw+=node.data[i]}
  }
  const start=raw.indexOf(text)
  if(start<0)throw Error('Could not match fixture PDF text: '+raw)
  const r=document.createRange(),sel=getSelection()
  r.setStart(...map[start])
  const [last,offset]=map[start+text.length-1]
  r.setEnd(last,offset+1);sel.removeAllRanges();sel.addRange(r)
  layer.dispatchEvent(new PointerEvent('pointerup',{bubbles:true,pointerId:1}))
 },chinese)
 await visible('.quick .translate')
 await click('.quick .translate')
 await visible('.tr-dialog[open]')
 assert.equal(await js('document.querySelector(".tr-direction select").value'),'en')
 await dimensions(790,560)
 await submit()
 await visible('.tr-stop')
 assert.equal(calls.length,2)
 const partial=english.slice(0,24)
 calls[1].preview(partial)
 await visible('.tr-output .tr-preview[lang="en"]')
 assert.equal(await js('document.querySelector(".tr-preview").textContent'),partial)
 assert.equal(await evaluate(()=>document.querySelector('.tr-preview').dispatchEvent(
   new ClipboardEvent('copy',{bubbles:true,cancelable:true}))),false)
 await noResult()
 assert.ok(!fs.readFileSync(workspace.store,'utf8').includes(partial))
 await stacked()
 await dimensions(790,560)
 await set('.tr-direction select','ja')
 await visible('.tr-submit.primary:enabled')
 assert.equal(await js('!!document.querySelector(".tr-preview")'),false)
 await set('.tr-direction select','en')
 await visible('.tr-info .tr-reused')
 await visible('.tr-preview')
 await noResult()
 assert.equal(calls.length,2)
 pdfReady.resolve()
 await visible('.tr-output .tr-body')
 assert.equal(await content(),english)
 assert.equal(await js('!!document.querySelector(".tr-preview,.tr-replace,.tr-undo")'),false)
 assert.equal(calls.length,2)
 assert.equal(read(),main)
 ok('A streaming preview is transient and cannot be copied or applied before the verified result')
 await capture('translation-pdf-en')
 await click('.tr-output .copy-text')
 assert.deepEqual(nativeCopies,[translated,passage,english])
 ok('PDF selection translates to English with no image and no source replacement')
 await close()
 await key('k')
 await set('.command-input input','Translation history')
 await click('.command-list button[aria-selected=true]')
 await visible('.tr-record')
 assert.equal(await js('document.querySelectorAll(".tr-record").length'),2)
 await click('.tr-record')
 assert.equal(await content(),english)
 await submit()
 await visible('.tr-stop')
 assert.equal(calls.length,3)
 calls[2].preview(partial)
 await visible('.tr-preview')
 await cancel()
 assert.ok(calls[2].signal.aborted)
 calls[2].preview('Late preview after cancellation')
 await pause(80)
 assert.equal(await js('!!document.querySelector(".tr-preview")'),false)
 assert.equal(read(),main)
 assert.equal(calls.length,3)
 ok('Translation history via command menu, explicit retry and cancellation ignore late preview updates')
 for(const target of queuedTargets){
   await set('.tr-direction select',target)
   await submit()
   await visible('.tr-stop:enabled')
 }
 assert.equal(calls.length,7)
 await set('.tr-direction select','ja')
 await submit()
 await wait('document.querySelector(".tr-progress b")?.innerText.startsWith("Queued")','translation waiting for a free slot')
 assert.equal(workspace.p.jobs.at(-1).status,'queued')
 await cancel()
 assert.equal(workspace.p.jobs.at(-1).status,'cancelled')
 for(const target of queuedTargets){
   await set('.tr-direction select',target)
   await visible('.tr-info .tr-reused')
   await cancel()
 }
 assert.ok(calls.slice(3).every(({signal})=>signal.aborted))
 assert.equal(calls.length,7)
 assert.equal(workspace.running(),0)
 assert.equal(read(),main)
 ok('Cancelling a queued translation avoids a model call and all four active tasks stop cleanly')
}
