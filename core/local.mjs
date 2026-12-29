// Informational checks for the build and export panel only. No revision generator.
import {checkReferences,styleHits,parseDiagnostics} from './inspection.mjs'

export function preflight(files,entry,settings,build){
  const refs=checkReferences(files,entry)
  const style=styleHits(files,entry,settings)
  const checks=build?.diagnostics||parseDiagnostics(build?.log||'',files,entry)
  const boxes=checks.filter(d=>d.type!=='warning')
  const warnings=checks.filter(d=>d.type==='warning')
  const limit=settings.pageLimit>0&&build?.pages>settings.pageLimit
  const status=!build?.ok?'尚未编译通过':build.stale?'PDF 需更新':`编译成功 · ${entry}`
  return [
    {id:'compile',name:'LaTeX 编译',ok:!!build?.ok&&!build.stale&&!warnings.length&&!limit,summary:status+(limit?' · 超出页数设置':''),items:[...warnings,...(limit?[{file:entry,line:1,message:`PDF 共 ${build.pages} 页，超过项目上限 ${settings.pageLimit} 页。`}]:[])]},
    {id:'layout',name:'Overfull \\hbox / \\vbox',ok:!!build?.ok&&!build.stale&&!boxes.length,summary:boxes.length?`${boxes.length} 处超栏或超页`:build?.ok&&!build.stale?'未检测到溢出':'请先编译',items:boxes},
    {id:'terms',name:'用词与样式',ok:!style.length,summary:style.length?`${style.length} 处与项目术语表不符`:'未命中项目禁用词与替换规则',items:style.map(x=>({...x,needle:x.word}))},
    {id:'cite',name:'BibTeX 引用',ok:!refs.issues.length,summary:`${refs.used} 个引用键 · ${refs.records} 条库记录 · ${refs.issues.length?refs.issues.length+' 处异常':'无缺失键'}`,items:refs.issues.map(i=>({...i,message:i.key+' · '+i.reason,needle:i.key})),unused:refs.unused}
  ]
}
