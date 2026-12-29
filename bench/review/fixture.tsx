import {useState} from 'react'
import {createRoot} from 'react-dom/client'
import {Review} from '../../ui/Review'
import {Ctx,type StudioCtx} from '../../ui/shared'
import {MathProvider} from '../../ui/MathText'
import {setLanguage,setTheme} from '../../ui/locale'
import type {Item,Job,Project} from '../../ui/types'
import {defaults} from '../../core/guides.mjs'
import 'katex/dist/katex.min.css'
import '../../ui/style.css'
import '../../ui/panels.css'
import '../../ui/math.css'
import '../../ui/appearance.css'

const files={
  'generated.tex':'\\documentclass{article}\n\\begin{document}\nWidget \\cite{abc} \\ref{notFound}\n\\end{document}',
  'generated.bib':'@article{unused, title={Generated}}'
}
const jobs:Job[]=Array.from({length:60},(_,i)=>({
  id:'job'+i,num:i+1,type:'revision',provider:'gpt',title:'Synthetic job '+i,
  prompt:'',stage:'已完成',status:'done',created:i,turn:2,archived:false,
  ids:i===59?['item11','item11','item59']:[]
}))
const items:Item[]=Array.from({length:1200},(_,i)=>({
  id:'item'+i,jobId:'job'+i%jobs.length,file:i===1103?'deeply-nested/examples/proof-unique.tex':'generated.tex',
  title:'Suggestion #'+i+' '+(i%5===0?'$E=mc^2$':'')+(i%41===0?
    ' Extra long comment for checking multiline text and preserving the full title when the list is expanded':''),
  why:i===1103?'nimbus $x^2$ 文本原样':i===911?'history-only':'Test $P(X=x)$',
  oldText:'Original '+i+' $x_{k}$'+(i===1103?' Oldmarker':''),
  newText:i===2?null:'Replacement '+i+(i===1103?' NEWMARKER':'')+' $y_{k}$',
  status:i===911?'merged':i%6===0?'ignored':'pending',
  line:i+1,created:i*1000,tier:i%3+1,dim:'terms',start:0,left:'',right:'',
  evidence:i===1103?'UniqueEvidence':'Example reviewer evidence $t=1$.',
  links:[{title:'Supporting example',file:'generated.tex',line:4}]
}))

const project:Project={
  id:'synthetic',root:'',name:'Synthetic',demo:false,entry:'generated.tex',items,jobs,files,
  assets:[],skipped:[],recent:[],settings:{...defaults(),provider:'gpt'},
  available:{gpt:false,codex:false,agy:false,ollama:false}
}

// 只提供列表和展开卡片所需的内存状态
function Fixture(){
  const [activeId,setActiveId]=useState('')
  const [reviewFilter,setReviewFilter]=useState('')
  const context:Partial<StudioCtx>={
    project,files,settings:project.settings,activeId,setActiveId,reviewFilter,setReviewFilter,
    highlight:(item:Item)=>setActiveId(item.id)
  }
  return <Ctx.Provider value={context as StudioCtx}>
    <MathProvider files={files} entry="generated.tex">
      <div className="app" lang="en">
        <aside className="inspector" style={{width:345,height:'100%'}}><Review/></aside>
      </div>
    </MathProvider>
  </Ctx.Provider>
}

const wait=(ms:number)=>new Promise<void>(resolve=>setTimeout(resolve,ms))
function element(selector:string){
  const node=document.querySelector<HTMLElement>(selector)
  if(!node)throw new Error('Missing '+selector)
  return node
}
async function until(selector:string){
  for(let i=0;i<100;i++){
    if(document.querySelector(selector))return
    await wait(15)
  }
  throw new Error('Timed out waiting for '+selector)
}

async function measure(){
  setLanguage('en')
  setTheme('light')
  if(items.length!==1200||jobs.length!==60||items.filter(i=>i.status==='pending').length!==999){
    throw new Error('The synthetic fixture no longer matches the specified workload.')
  }
  const start=performance.now()
  createRoot(element('#root')).render(<Fixture/>)
  await until('.review-card')
  element('.review-scroll').getBoundingClientRect()
  const mountMs=Math.round(performance.now()-start)

  await wait(180)
  const mounted=document.querySelectorAll('.review-card').length
  const nodes=document.querySelectorAll('.review-scroll *').length
  if(element('.tiers .t0 b').textContent!=='999'||element('.inspector').offsetWidth!==345){
    throw new Error('Unexpected initial review count or panel width.')
  }
  const before=performance.now()
  element('.card-top').click()
  await until('.review-card.expanded')
  element('.review-detail').getBoundingClientRect()
  const openMs=Math.round(performance.now()-before)

  await wait(100)
  const begin=performance.now()
  element('.tiers .t2').click()
  await until('.tiers .t2.active')
  element('.review-scroll').getBoundingClientRect()
  const tierMs=Math.round(performance.now()-begin)
  element('.review-card .tier.t2')
  return {mountMs,mounted,nodes,openMs,tierMs}
}

Object.assign(window,{reviewTest:measure()})
