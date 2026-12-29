// Deterministic, generated manuscripts only. No user files, network or models.
export function corpus(count=60){
 const files={},pages=[],points=[],phrases=[]
 for(let page=1;page<=count;page++){
  const file='chapter-'+Math.ceil(page/5)+'.tex'
  const lines=[],start=((page-1)%5)*60
  for(let k=1;k<=60;k++){
   const id=String((page-1)*60+k).padStart(6,'0')
   const phrase=`calibration example ${id} under revision`
   lines.push(`We compare the synthetic ${phrase} with a reference method, giving ${k}% at a fixed threshold. 样本${id}。`)
   phrases.push({phrase,file,line:start+k,page})
   for(let j=0;j<3;j++)points.push({file,line:start+k,page,kind:'line',x:28+184*j,y:10+k*11,w:164,h:10,n:(k+j)%17})
  }
  files[file]=(files[file]?files[file]+'\n':'')+lines.join('\n')
  pages.push(lines.join('\n'))
 }
 return {files,all:Object.keys(files),pages,points,phrases}
}
export function manuscript(count=36){
 return String.raw`\documentclass[10pt]{article}
\usepackage[margin=22mm]{geometry}
\begin{document}
`+Array.from({length:count},(_,i)=>String.raw`\section{Experiment ${i+1}}\label{sec:${i+1}}
See Section~\ref{sec:1}.
`+Array.from({length:21},(_,k)=>String.raw`Sample ${i+1}.${k+1} compares the calibrated score with the reference estimate. We keep one threshold fixed at $p_{${k+1}}=0.5$ for every repeat of this synthetic experiment.\par`).join('\n')).join('\n\\newpage\n')+'\n\\end{document}\n'
}
