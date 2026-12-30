import {memo,useRef} from 'react'
import {ArrowLeft,ArrowRight,BookOpen,ChevronDown,ChevronRight,FileCode2,Folder,FolderOpen,FolderPlus,Languages,LockKeyhole,Monitor,Moon,Plug,Settings2,Sun,X} from 'lucide-react'
import katex from 'katex'
import {useStudio} from './shared'
import {t,language,setLanguage,theme,setTheme,type Language,type Theme} from './locale'
import './welcome.css'

//示例论文表1中的合成数据
const limits=[1,2,4,6,8]
const curves=[
  {name:'Fixed depth',values:[71.2,76.5,80.3,82.0,82.8],color:'#7b889e'},
  {name:'Adaptive Router',values:[71.2,76.8,82.1,84.8,86.4],color:'#265be0'}
]
const x=(i:number)=>75+(limits[i]-1)*39
const y=(accuracy:number)=>417-(accuracy-70)*5.6
function texLogo(node:HTMLSpanElement|null){
  if(node)katex.render('\\LaTeX',node,{output:'html',trust:false})
}
function equation(node:HTMLSpanElement|null){
  if(node)katex.render('k^\\star=\\arg\\max_{1\\leq k\\leq K}\\left[A(q,k)-\\lambda k\\right].',node,{displayMode:true,output:'html',trust:false})
}

const Specimen=memo(function Specimen(){
  return <span className="welcome-stack" aria-hidden="true" lang="en">
    <span className="welcome-paper">
      <svg viewBox="0 0 410 508" fill="#182640" fontFamily="Times New Roman, serif">
        <g fontFamily="Segoe UI, sans-serif" fontWeight="600" fontSize="9.7" letterSpacing="1.6">
          <text x="34" y="37" fill="#244fbd">PAPER LAB</text>
          <text x="376" y="37" textAnchor="end" fill="#61728e">01</text>
        </g>
        <path d="M34 48H376" stroke="#2752b6" strokeWidth="1.4"/>
        <g fontSize="27" fontWeight="bold" letterSpacing="-.6">
          <text x="34" y="87">Adaptive Retrieval Routing</text>
          <text x="34" y="116">under Cost Constraints</text>
        </g>
        <text x="35" y="141" fontSize="13" fill="#556782">Anonymous Authors　 /　 Synthetic data</text>
        <text x="34" y="177" fontSize="16" fontWeight="bold">Abstract</text>
        <g fontSize="14">
          <text x="34" y="198">A question with a unique answer may need only one</text>
          <text x="34" y="216">passage. At a limit of eight passages, Adaptive Router</text>
          <text x="34" y="234">reaches</text>
          <rect x="78" y="221" width="43" height="17" rx="2.5" fill="#ffebe7"/>
          <text x="81" y="234" fill="#a14539">84.6%</text>
          <path d="M79 230H120" stroke="#c34938" strokeWidth="1.4"/>
          <rect x="124" y="221" width="43" height="17" rx="2.5" fill="#e2edff"/>
          <text x="127" y="234" fill="#2149ac" fontWeight="bold">86.4%</text>
          <text x="171" y="234">accuracy on two question sets.</text>
        </g>
        <text x="375" y="275" textAnchor="end" fontSize="13">(1)</text>
        <g fontFamily="Segoe UI, sans-serif" fontSize="11" fill="#50617a">
          {[70,75,80,85].map(value=><g key={value}>
            <path d={'M75 '+y(value)+'H348'} stroke="#d6deeb" strokeDasharray={value===70?'':'3 3'}/>
            <text x="65" y={y(value)+4} textAnchor="end">{value}%</text>
          </g>)}
          {limits.map((value,i)=><text key={value} x={x(i)} y="435" textAnchor="middle">{value}</text>)}
          {curves.map(({name,values,color},j)=><g key={name}>
            <g transform={'translate('+(j?218:102)+' 312)'}>
              <path d="M0 0h20" stroke={color} strokeWidth="2.3" strokeDasharray={j?'':'5 3'}/>
              <text x="26" y="4">{name}</text>
            </g>
            <polyline points={values.map((v,i)=>x(i)+','+y(v)).join(' ')} fill="none" stroke={color}
              strokeWidth={j?2.8:2} strokeDasharray={j?'':'5 3'} strokeLinejoin="round"/>
            {values.map((v,i)=>j?<circle key={i} cx={x(i)} cy={y(v)} r="4.2" fill={color} stroke="white" strokeWidth="1.3"/>:
              <rect key={i} x={x(i)-3} y={y(v)-3} width="6" height="6" fill={color}/>)}
            <text x="356" y={y(values[4])+4} fill={color} fontWeight="600">{values[4]}%</text>
          </g>)}
        </g>
        <text x="205" y="468" textAnchor="middle" fontSize="13.5">
          <tspan fontWeight="bold">Figure 1.</tspan> Accuracy by retrieval depth limit.
        </text>
      </svg>
      <span className="welcome-equation" ref={equation}/>
    </span>
  </span>
})

function Preferences(){
  const Appearance={system:Monitor,dark:Moon,light:Sun}[theme()]
  return <div className="welcome-prefs">
    <label><Languages/>
      <select aria-label={t('界面语言','Language')} value={language()} lang={language()}
        onChange={e=>setLanguage(e.target.value as Language)}>
        <option value="zh" lang="zh-CN">简体中文</option>
        <option value="en" lang="en">English</option>
      </select>
      <ChevronDown/>
    </label>
    <label><Appearance/>
      <select aria-label={t('外观','Appearance')} value={theme()} onChange={e=>setTheme(e.target.value as Theme)}>
        <option value="system">{t('跟随系统','System')}</option>
        <option value="light">{t('浅色','Light')}</option>
        <option value="dark">{t('深色','Dark')}</option>
      </select>
      <ChevronDown/>
    </label>
  </div>
}

export function Welcome({resume,onClose}:{resume:boolean;onClose:()=>void}){
  const {project,run,openModal}=useStudio()
  const openButton=useRef<HTMLButtonElement>(null)
  const recent=project.recent.filter(item=>!item.demo)
  const settingsLabel=project.demo?t('示例项目设置','Example project settings'):t('项目设置','Project settings')
  const removeLabel=t('从最近项目移除，保留本地文件','Remove from recent projects and keep local files')
  async function forgetRecent(button:HTMLButtonElement,id:string){
    const row=button.closest('li')
    const neighbor=(row?.nextElementSibling||row?.previousElementSibling)?.querySelector('button')||openButton.current
    const focused=document.activeElement===button
    const result=await run('forgetRecent',{id})
    if(Array.isArray(result)&&focused&&(document.activeElement===button||document.activeElement===document.body))neighbor?.focus()
  }
  return <div className="welcome">
    <header className="welcome-head">
      <div className="welcome-brand">
        <img src="./mark.svg" alt=""/>
        <img src="./wordmark.svg" alt="Paper Lab"/>
      </div>
      {resume&&<button className="welcome-return" title={project.root} onClick={onClose}>
        <ArrowLeft/>{t('返回工作区','Back to workspace')}
      </button>}
      <Preferences/>
    </header>
    <main className="welcome-body">
      <div className="welcome-start">
        <h1 aria-label={t('LaTeX 工作台','LaTeX workspace')}><span className="welcome-tex" aria-hidden="true" ref={texLogo}/> {t('工作台','workspace')}</h1>
        <p>{t('编写源码，预览 PDF，逐条审阅修改建议。','Write, preview your PDF, and review suggested edits.')}</p>
        <div className="welcome-actions">
          <button className="welcome-open" ref={openButton} aria-keyshortcuts="Control+o" onClick={()=>void run('open')}>
            <FolderOpen/>{t('打开项目文件夹','Open project folder')}<kbd>Ctrl + O</kbd>
          </button>
          <button onClick={()=>openModal('project')}><FolderPlus/>{t('新建项目','New project')}</button>
          <button onClick={()=>void run('openFile')}><FileCode2/>{t('选择 .tex 文件','Open .tex file')}</button>
        </div>
        <button type="button" className="welcome-connect" aria-haspopup="dialog" aria-labelledby="welcome-connect-label" aria-describedby="welcome-connect-info"
          title="GPT / Codex · DeepSeek Harness · LM Studio · Ollama · Antigravity" onClick={()=>openModal('models')}>
          <Plug aria-hidden="true"/><span id="welcome-connect-label">{t('模型连接','Connect a model')}</span>
          <span id="welcome-connect-info">{t('Codex · DeepSeek Harness · 本机 API','Codex · DeepSeek Harness · Local API')}</span><ChevronRight aria-hidden="true"/>
        </button>
        <section className="welcome-recent" aria-labelledby="welcome-recent-title">
          <div className="welcome-recent-head">
            <h2 id="welcome-recent-title">{t('最近项目','Recent projects')}</h2>
            <span aria-hidden="true">{t('仅移出列表，保留本地文件','Remove from list only')}</span>
          </div>
          {recent.length===0?<p>{t('打开过的项目会显示在这里。','Projects you open will appear here.')}</p>:
            <ul>{recent.map(item=><li key={item.id}>
              <button title={item.root} aria-current={item.id===project.id?true:undefined}
                onClick={()=>item.id===project.id?onClose():void run('recent',{id:item.id})}>
                <Folder/><span><strong>{item.name}</strong><small dir="rtl"><bdi dir="ltr">{item.root}</bdi></small></span>
              </button>
              <button className="welcome-forget" title={removeLabel} aria-label={removeLabel+' · '+item.name}
                onClick={e=>void forgetRecent(e.currentTarget,item.id)}><X/></button>
            </li>)}</ul>}
        </section>
      </div>
      <button className="welcome-example" onClick={()=>project.demo?onClose():void run('demo')}
        title={t('用合成数据示例练习校对和修订','Practice reviewing and revising a paper with synthetic data')}>
        <Specimen/>
        <span className="welcome-link">{t('打开示例项目','Open example project')}<ArrowRight/></span>
      </button>
    </main>
    <footer className="welcome-foot">
      <p><LockKeyhole/>{t('编辑和编译均在本机完成。调用模型时，所选服务可能将内容发送至云端。','Editing and compilation run locally. Your selected model service may send content to the cloud.')}</p>
      <button title={t('使用帮助 · F1','Help · F1')} onClick={()=>openModal('help')}><BookOpen/>{t('使用帮助','Help')}</button>
      <button title={settingsLabel} aria-label={settingsLabel} onClick={()=>openModal('settings')}><Settings2/></button>
    </footer>
  </div>
}
