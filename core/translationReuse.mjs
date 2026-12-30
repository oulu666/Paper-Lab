import {providers} from './guides.mjs'
import {translationLanguages,translationLimit,translationResult} from './translation.mjs'
import {protectTex} from './translationTex.mjs'
import {unsafeTex} from './patches.mjs'

const present=value=>typeof value==='string'&&value.trim().length>0
const positive=value=>Number.isSafeInteger(value)&&value>0

function validEnd(s){
  if(s.toLine==null)return true
  const end=s.line+s.text.split('\n').length-1
  return s.toLine===end||s.text.endsWith('\n')&&s.toLine===end-1
}

function validQuery(query){
  if(!present(query?.entry)||!present(query.model)||!present(query.effort)||
    !present(query.provider)||!Object.hasOwn(providers,query.provider)||
    !present(query.targetLanguage)||!Object.hasOwn(translationLanguages,query.targetLanguage))return false
  if(query.provider==='lmstudio'&&(!Number.isInteger(query.localPort)||query.localPort<1024||query.localPort>65535))return false
  const s=query.selection
  if(!present(s?.text)||s.text.length>translationLimit||!s.text.isWellFormed()||
     /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(s.text))return false
  if(s.kind==='text')return present(s.fingerprint)&&positive(s.box?.page)
  return s.kind==='source'&&present(query.sourceDigest)&&present(s.file)&&/\.(tex|ltx|txt|md)$/i.test(s.file)&&
    positive(s.line)&&Number.isSafeInteger(s.from)&&s.from>=0&&validEnd(s)
}

function sameSelection(job,query){
  const s=job.selection,wanted=query.selection
  // Compare the original string. Distinct equations can have identical masked text.
  if(s?.kind!==wanted.kind||s.text!==wanted.text)return false
  if(s.kind==='text')return s.fingerprint===wanted.fingerprint&&s.box?.page===wanted.box.page
  return job.sourceDigest===query.sourceDigest&&s.file===wanted.file&&s.line===wanted.line&&s.from===wanted.from&&validEnd(s)
}

function intact(job){
  const {selection,translation}=job
  if(!present(translation)||translation.length>30000)return false
  const tex=selection.kind==='source'&&/\.(tex|ltx)$/i.test(selection.file)
  try{
    // Stored TeX is already restored. Recheck it against the original protected pieces.
    if(!tex&&selection.kind==='source'&&unsafeTex(translation))return false
    const guard=tex?protectTex(selection.text):undefined
    const prose=guard?.masked??selection.text
    const words=prose.replace(/\[\[PL\d+\]\]/g,'')
    if(!/\p{L}/u.test(words))return false
    const context={selection,restore:guard?.restore,markerChars:tex?prose.length-words.length:0}
    const raw=tex?protectTex(translation).masked:translation.trim()
    return translationResult({translation:raw},context,job).translation===translation
  }catch{return false}
}

// The caller supplies only the current project's history, in insertion order.
// Newer timestamps win. For ties, prefer the later record without sorting or mutating jobs.
export function reusableTranslation(jobs,query){
  if(!Array.isArray(jobs)||!validQuery(query))return
  let active,done
  for(let i=jobs.length-1;i>=0;i--){
    const job=jobs[i]
    if(job?.type!=='translation'||job.translationVersion!==1||!present(job.id)||
       job.archived!==undefined&&job.archived!==false||
       job.created!==undefined&&(!Number.isFinite(job.created)||job.created<0)||
       job.ids!==undefined&&(!Array.isArray(job.ids)||job.ids.length)||
       job.entry!==query.entry||job.provider!==query.provider||job.quick!==!!query.quick||
       query.provider==='lmstudio'&&job.localPort!==query.localPort||
       job.targetLanguage!==query.targetLanguage||job.effort!==query.effort||job.model!==query.model||
       job.resolvedModel!=null&&job.resolvedModel!==''&&job.resolvedModel!==query.model||
       !sameSelection(job,query))continue
    if(job.status==='running'||job.status==='queued'){
      if(!active||(job.created??0)>(active.created??0))active=job
    }else if(!active&&job.status==='done'&&(!done||(job.created??0)>(done.created??0))&&intact(job)){
      done=job
    }
  }
  return active||done
}
