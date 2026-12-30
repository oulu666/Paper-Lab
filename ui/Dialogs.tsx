import {useEffect,useId,useLayoutEffect,useRef,useState,type KeyboardEvent} from 'react'
import {Check,Keyboard,RefreshCw,RotateCcw,ShieldCheck,X} from 'lucide-react'
import {useStudio,codexStatus,type ModalState} from './shared'
import {MathText} from './MathText'
import {guideLines} from '../core/readable.mjs'
import {providers,settingsFor,experts,defaultGPT,modelWaitMinutes} from '../core/guides.mjs'
import {guideText,expertText,dimensionTitle} from '../core/guideText.mjs'
import {language,setLanguage,theme,setTheme,t,type Language,type Theme} from './locale'
import {englishMessage} from './messages'
import type {Provider,Settings} from './types'
import {version} from '../package.json'
import './dialogs.css'

type SettingsTab='core'|'models'|'edit'
type SettingsForm={s:Settings;change:(patch:Partial<Settings>)=>void}
type DialogProps={
 modal:NonNullable<ModalState>;guide:string;confirmation:string;errorMessage:string
 decide:(v:boolean)=>void
}
function Switch({on,change,label,info}:{on:boolean;change:(b:boolean)=>void;label:string;info?:string}){
 const id=useId()
 return <label className="switch-row">
  <span className="flex"><b id={id}>{label}</b>{info&&<span className="switch-info" id={id+'-info'}>{info}</span>}</span>
  <input type="checkbox" role="switch" checked={on} aria-labelledby={id} aria-describedby={info?id+'-info':undefined} onChange={e=>change(e.target.checked)}/>
 </label>
}

function GuidePreview({text}:{text:string}){
 return <div className="md-preview" tabIndex={0} aria-label={t('指南预览','Guide preview')}>{guideLines(text).map((l,i)=>{
  const fmt=(v:string)=><MathText text={v} preview/>
  return /^#{1,2} /.test(l)?<h3 key={i}>{fmt(l.replace(/^#+ /,''))}</h3>:l.startsWith('### ')?<h4 key={i}>{fmt(l.slice(4))}</h4>:/^[-*] /.test(l)?<ul key={i}><li>{fmt(l.slice(2))}</li></ul>:<p key={i}>{fmt(l)}</p>
 })}</div>
}

function SettingsTabs({tab,select,panel}:{tab:SettingsTab;select:(key:SettingsTab)=>void;panel:string}){
 const tabs:[SettingsTab,string][]=[
  ['core',t('项目与编译','Project & build')],['models',t('模型与隐私','Models & privacy')],['edit',t('编辑与投稿','Editor & submission')]
 ]
 function navigate(e:KeyboardEvent<HTMLButtonElement>,i:number){
  const next={ArrowLeft:(i+tabs.length-1)%tabs.length,ArrowRight:(i+1)%tabs.length,Home:0,End:tabs.length-1}[e.key]
  if(next===undefined)return
  e.preventDefault()
  select(tabs[next][0])
  e.currentTarget.parentElement?.querySelectorAll('button')[next]?.focus()
 }
 return <div className="nav-tabs" role="tablist" aria-label={t('设置分类','Settings sections')}>
  {tabs.map(([k,v],i)=><button key={k} role="tab" id={panel+'-'+k} aria-controls={panel} aria-selected={tab===k}
   tabIndex={tab===k?0:-1} data-initial-focus={tab===k||undefined} className={tab===k?'active':''}
   onKeyDown={e=>navigate(e,i)} onClick={()=>select(k)}>{v}</button>)}
 </div>
}

function ProjectSettings({s,change,entry,setEntry,lang,setLang,appearance,setAppearance}:SettingsForm & {
 entry:string;setEntry:(v:string)=>void;lang:Language;setLang:(v:Language)=>void;appearance:Theme;setAppearance:(v:Theme)=>void
}){
 const {project}=useStudio()
 const engines={tectonic:t('Tectonic · 内置','Tectonic · Bundled'),xelatex:'XeLaTeX',pdflatex:'pdfLaTeX',lualatex:'LuaLaTeX'}
 return <>
  <div className="project-path"><b>{project.name}</b><p>{project.root}</p></div>
  <div className="dialog-grid">
   <label className="field"><b>{t('主文档','Main document')}</b>
    <select title={entry} value={entry} onChange={e=>setEntry(e.target.value)}>
     {Object.keys(project.files).filter(f=>/\.(tex|ltx)$/i.test(f)).map(f=><option key={f}>{f}</option>)}
    </select>
   </label>
   <label className="field"><b>{t('编译引擎','LaTeX engine')}</b>
    <select value={s.engine} onChange={e=>change({engine:e.target.value})}>
     {Object.entries(engines).map(([k,v])=><option key={k} value={k} disabled={!project.available[k]}>{v}{!project.available[k]&&t(' · 未检测到',' · Not found')}</option>)}
    </select>
   </label>
  </div>
  {!project.available[s.engine]&&<p className="tip warning" role="status">{t('找不到当前编译引擎。请选择已检测到的引擎，或安装后重启应用。','The selected engine is unavailable. Choose a detected engine or install it and restart the app.')}</p>}
  <Switch label={t('自动编译','Auto-compile')} info={t('暂停输入后更新 PDF 预览。按 Ctrl + S 保存源码。','Refresh the PDF when typing pauses. Use Ctrl + S to save your source files.')} on={s.autoCompile} change={autoCompile=>change({autoCompile})}/>
  {s.engine==='tectonic'&&<Switch label={t('允许下载缺失的 TeX 宏包','Download missing TeX packages')} info={t('默认仅使用本机缓存。开启后，Tectonic 可联网下载缺少的依赖。','Tectonic uses cached packages by default. Enable this to fetch missing dependencies online.')} on={s.onlineTex} change={onlineTex=>change({onlineTex})}/>}
  <div className="dialog-grid appearance-fields">
   <label className="field"><b>{t('界面语言 / Language','Language / 界面语言')}</b>
    <select value={lang} aria-label={t('界面语言','Interface language')} onChange={e=>setLang(e.target.value as Language)}>
     <option value="zh" lang="zh-CN">简体中文</option><option value="en" lang="en">English</option>
    </select>
   </label>
   <label className="field"><b>{t('界面主题','Theme')}</b>
    <select value={appearance} onChange={e=>setAppearance(e.target.value as Theme)}>
     <option value="system">{t('跟随系统','Use system setting')}</option>
     <option value="light">{t('浅色','Light')}</option><option value="dark">{t('深色','Dark')}</option>
    </select>
   </label>
  </div>
  <p className="tip">{t('保存后，语言和主题将应用于本机所有项目。自定义指南和术语表保留原文。','Language and theme apply to all projects on this device after saving. Custom guides and glossaries keep their original text.')}</p>
  <div className="note dialog-note"><ShieldCheck/><span>{t('请只编译可信来源的项目。编译时禁用 shell escape，缓存与源文件分开保存。','Compile only trusted projects. Shell escape is disabled and the build cache is kept separate from source files.')}</span></div>
  {!!project.skipped.length&&<details><summary>{t('未载入或只读的文件','Skipped or read-only files')} ({project.skipped.length})</summary>{project.skipped.map((v,i)=><p key={i}>{t(v,englishMessage(v))}</p>)}</details>}
 </>
}

function ModelSetup({provider}:{provider:Provider}){
 const {project,models}=useStudio()
 const {available,codexAuth}=project
 if(provider==='ollama')return models.length?
  t('留空时使用第一个本地模型 '+models[0]+'。纯文本模型会跳过截图。','Leave the ID blank to use the first local model, '+models[0]+'. Text-only models skip screenshots.'):
  t('请先启动本机 Ollama 并安装一个本地模型，再点击“刷新检测”。','Start Ollama on this device and install a local model, then refresh the list.')
 if(provider==='agy')return t('请安装 Antigravity 命令行工具 agy 并登录。此处仅检测工具是否存在。','Install the Antigravity CLI (agy) and sign in. This check only detects the tool.')
 if(!available.codex||codexAuth==='missing')return <>{t('GPT 和 Codex 都需要本机 Codex CLI。安装后在终端运行 ','GPT and Codex require the Codex CLI. Install it, run ')}<code>codex login</code>{t('，登录完成后点击“刷新检测”。',' in a terminal, sign in, then refresh the list.')}</>
 if(codexAuth==='signed-out')return <>{t('在终端运行 ','Run ')}<code>codex login</code>{t('，按提示登录后点击“刷新检测”。请勿在模型 ID 中粘贴密钥。',' in a terminal, follow the sign-in steps, then refresh the list. Keep keys out of the model ID fields.')}</>
 if(codexAuth==='unknown')return <>{t('在终端运行 ','Run ')}<code>codex login status</code>{t(' 查看登录状态。如未登录，请先运行 ',' in a terminal. If signed out, run ')}<code>codex login</code>{t('，再点击“刷新检测”。',', then refresh the list.')}</>
 if(!codexAuth)return t('正在检查本机 Codex 的登录状态…','Checking the local Codex sign-in…')
 return t('GPT 使用本机 Codex 的账号和额度，默认指定 '+defaultGPT+'。选择 Codex 并清空模型 ID 可沿用命令行配置。',
  'GPT uses your Codex account and quota. The default model is '+defaultGPT+'. Choose Codex and leave its ID blank to use your CLI configuration.')
}

function ModelSettings({s,change}:SettingsForm){
 const {project,models,probe,report}=useStudio()
 const [checking,setChecking]=useState(false)
 const minutes=modelWaitMinutes(s.provider,s.effort)
 const ollamaList=useId()
 async function refresh(){
  if(checking)return
  setChecking(true)
  try{await probe()}catch(e){report(e)}finally{setChecking(false)}
 }
 useEffect(()=>{void refresh()},[])
 return <>
  <div className="row">
   <b>{t('本机工具','Local tools')}</b><div className="flex"/>
   <button onClick={()=>void refresh()} disabled={checking}><RefreshCw className={checking?'spin':''}/>{checking?t('检测中…','Checking…'):t('刷新检测','Refresh')}</button>
  </div>
  <div className="tool-list" aria-busy={checking}>
   {Object.entries(providers).map(([k,v])=>{
    const id=k as Provider
    const codex=k==='codex'||k==='gpt'
    const ready=codex?project.available.codex&&['chatgpt','authenticated'].includes(project.codexAuth||''):k==='ollama'?models.length>0:project.available[k]
    const status=codex?codexStatus(project):k==='ollama'?(models.length?t(models.length+' 个本地模型',models.length+(models.length===1?' local model':' local models')):t('未检测到本地模型','No local models')):ready?t('已检测到','Detected'):t('未检测到','Not found')
    const placeholder=k==='gpt'?defaultGPT:k==='codex'?t('跟随本机 Codex','Use Codex defaults'):t('默认模型 ID','Default model ID')
    return <div key={k} className="row">
     <b>{v}</b><span className={'status-txt '+(ready?'good':'')}>{status}</span><div className="flex"/>
     <input aria-label={t(v+'模型 ID',v+' model ID')} value={s.models[id]} placeholder={placeholder} autoComplete="off" spellCheck={false}
      list={k==='ollama'?ollamaList:undefined} onChange={e=>change({models:{...s.models,[id]:e.target.value}})}/>
    </div>
   })}
   <datalist id={ollamaList}>{models.map(m=><option key={m} value={m}/>)}</datalist>
  </div>
  <div className="dialog-grid">
   <label className="field horizontal"><b>{t('默认处理工具','Default tool')}</b>
    <select value={s.provider} onChange={e=>change({provider:e.target.value as Provider})}>
     {Object.entries(providers).map(([k,v])=><option value={k} key={k}>{v}</option>)}
    </select>
   </label>
   <label className="field horizontal"><b>{t('思考水平','Reasoning effort')}</b>
    <select value={s.effort} disabled={s.provider==='ollama'} onChange={e=>change({effort:e.target.value})}>
     <option value="low">{t('低','Low')}</option><option value="medium">{t('中','Medium')}</option>
     <option value="high">{t('高','High')}</option><option value="xhigh">{t('极高','Extra high')}</option>
    </select>
   </label>
  </div>
  <div className="note model-setup" role="status">
   <div><ModelSetup provider={s.provider}/></div>
   <div>{t('单项最多等待 '+minutes+' 分钟，不含排队时间。可在任务中取消。','Each request can run for up to '+minutes+' minutes after leaving the queue. You can cancel it from the task list.')}</div>
  </div>
  <Switch label={t('向模型附带选区截图','Include selection screenshots')} info={t('修订 PDF 划选文字或框选区域时附带截图，可能包含邻近内容。纯文本 Ollama 模型会跳过图片。','PDF text and region selections can include a screenshot with nearby content. Text-only Ollama models skip images.')} on={s.sendImage} change={sendImage=>change({sendImage})}/>
  <Switch label={t('向模型附带项目 CSV / TSV 摘录','Include CSV / TSV excerpts')} info={t('默认关闭。开启后，仅全文审阅和数据一致性校对可附带原始数据摘录。','Off by default. Only full reviews and data consistency checks can include excerpts of raw data.')} on={s.sendData} change={sendData=>change({sendData})}/>
  <p className="tip">{t('编辑和编译无需登录。提交模型任务前，请核对将发送的源码、指南、参考材料和其他附件。','Editing and compiling work without signing in. Before submitting a task, check which source files, guides, references and other materials the model will receive.')}</p>
 </>
}

function EditorSettings({s,change}:SettingsForm){
 return <>
  <Switch label={t('源码自动换行','Wrap source lines')} on={s.wrap} change={wrap=>change({wrap})}/>
  <label className="field horizontal"><b>{t('编辑字号','Editor font size')}</b>
   <input type="range" min={11} max={22} value={s.fontSize} aria-valuetext={s.fontSize+' px'} onChange={e=>change({fontSize:+e.target.value})}/><span>{s.fontSize} px</span>
  </label>
  <Switch label={t('双盲投稿检查','Check for double-blind review')} info={t('检查署名、致谢和机构等可能泄露身份的内容。','Check names, acknowledgments and affiliations for details that could identify the authors.')} on={s.blind} change={blind=>change({blind})}/>
  <label className="field horizontal"><b>{t('PDF 总页数上限','PDF page limit')}</b>
   <input type="number" min="0" max="9999" value={s.pageLimit} onChange={e=>change({pageLimit:Math.min(9999,Math.max(0,Math.floor(+e.target.value)))})}/>
   <small>{t('0 表示不限','0 for no limit')}</small>
  </label>
  <div className="note">{t('本机历史包括修订、选区和写入前的备份。从主菜单可打开该项目的备份目录。','Local history includes revisions, selections and backups made before files are written. Open the project’s backup folder from the main menu.')}</div>
 </>
}

function ExpertSettings({s,change}:SettingsForm){
 return <>
  <p className="tip">{t('选择审稿视角来调整推荐维度和审阅重点。预设仅提供写作提示，不代表会议官方政策或真实审稿人。','Choose a perspective to adjust the recommended checks and review priorities. These writing prompts do not represent reviewers or official venue policies.')}</p>
  <div className="expert-list">{experts.map(e=>{
   const selected=e.id===s.expert
   const profile=expertText(e,language())
   return <button key={e.id} aria-pressed={selected} className={selected?'chosen':''} onClick={()=>change({expert:e.id})}>
    <div className="row"><b>{profile.name}</b><span className="sub">{profile.venue}</span><div className="flex"/>{selected&&<Check/>}</div>
    <p>{profile.focus}</p>
   </button>
  })}</div>
 </>
}

function Help(){
 const shortcuts=[
  [t('打开命令菜单','Open the command menu'),'Ctrl + K'],
  [t('新建项目','Create a project'),'Ctrl + N'],
  [t('打开项目文件夹','Open a project folder'),'Ctrl + O'],
  [t('保存全部源码','Save all source files'),'Ctrl + S'],
  [t('重新编译','Recompile'),'Ctrl + B'],
  [t('项目设置','Project settings'),'Ctrl + ,'],
  [t('PDF / 分栏 / 源码视图','PDF / split / source view'),'Ctrl + 1 / 2 / 3'],
  [t('查找 PDF / 源码','Find in PDF or source'),'Ctrl + F'],
  [t('在源码中跳转到指定行','Go to a source line'),'Ctrl + G'],
  [t('跳转至源码','Jump to source'),t('双击 PDF','Double-click PDF')],
  [t('从源码定位到 PDF','Locate source in PDF'),'Ctrl + Enter'],
  [t('翻译源码或 PDF 选中文字','Preview translation of selected source or PDF text'),'Ctrl + Shift + T'],
  [t('框选图表或公式','Select a figure, table or equation'),t('Shift + 拖动','Shift + drag')],
  [t('在修订输入框中发送要求','Send instructions in the revision box'),'Ctrl + Enter'],
  [t('导出 PDF','Export PDF'),'Ctrl + Shift + E'],
  [t('使用帮助','Help'),'F1']
 ]
 return <>
  <h3>{t('从首页开始','Start from Home')}</h3>
  <p>{t('打开项目文件夹或主文档 .tex，也可以新建项目或先试用示例。在工作区按 Ctrl + K 打开命令菜单，搜索要执行的操作。如果预览了错误的文档，可在项目设置中切换主文档。',
   'Open a project folder or the main .tex file, create a project or explore the example. Press Ctrl + K in the workspace to search the command menu. If the preview shows the wrong document, change the main file in Project settings.')}</p>
  <h3>{t('保存源码与更新预览','Save your work and update the preview')}</h3>
  <p>{t('开启自动编译后，暂停输入即可预览草稿。按 Ctrl + S 将改动写入源文件。用于恢复的草稿只保存在本机，换设备前请先保存。若其他程序改动了文件，请复制草稿后再重新载入。',
   'Auto-compile refreshes the draft preview when you pause typing. Press Ctrl + S to write changes to your source files. Recovery drafts stay on this device. Save before switching devices. If an external editor changed a file, copy your draft before reloading.')}</p>
  <p>{t('编译失败时会保留上次成功的预览。检查编译日志，修复后按 Ctrl + B 重试。若缺少宏包，可允许 Tectonic 下载依赖，或选择已安装的其他引擎。',
   'If a build fails, the last successful preview stays visible. Check the build log, fix the issue and press Ctrl + B. For missing packages, allow Tectonic to download dependencies or choose another installed engine.')}</p>
  <h3>{t('翻译选中文字','Translate a selection')}</h3>
  <p>{t('在 LaTeX 源码中选中一段连续文字，点击“翻译”或按 Ctrl + Shift + T。在 PDF 中划选文字，点击浮条上的“翻译”。Shift 框选图片不能翻译。每次最多 6000 个 UTF-16 代码单元。',
   'Select a continuous passage in LaTeX and click “Translate” or press Ctrl + Shift + T. In a PDF, select text and click “Translate” on the floating toolbar. Shift-drag regions cannot be translated. The limit is 6,000 UTF-16 code units.')}</p>
  <p>{t('检测到中文正文时默认译成英语，否则默认译成简体中文。可选简体中文、英语、日语、韩语、法语、德语或西班牙语。在预览中点击“开始翻译”才会向当前模型发送选文和目标语言，默认通过本机 Codex 调用 GPT。完整的 LaTeX 公式、引用等用占位符保护。翻译不附带截图、文稿其他内容、历史或附件。',
   'The target defaults to English for detected Chinese prose and Simplified Chinese otherwise. Choose Simplified Chinese, English, Japanese, Korean, French, German or Spanish. Only clicking “Translate” in the preview sends the passage and target language to the current model, by default GPT via the local Codex CLI. Placeholders protect complete LaTeX equations and citations. Screenshots, other manuscript content, history and attachments are excluded.')}</p>
  <p>{t('译文可以复制。PDF 译文只读。源码已保存且原文未变时，可确认“替换选区”。应用先备份再替换，支持撤销。从右上角“更多操作”或 Ctrl + K 打开“翻译记录”，可查看本机保存的原文、译文、目标语言、任务状态和模型来源。',
   'Copy any translation. PDF translations are read-only. For saved, unchanged source, confirm “Replace selection” to back up the file and replace the passage. You can undo this. Open “Translation history” from “More actions” at the top right or with Ctrl + K. The original, translation, target language, task status and model source stay in the local project record.')}</p>
  <h3>{t('在 PDF 或源码中发起修订','Request revisions in the PDF or source')}</h3>
  <p>{t('划选文字，或按住 Shift 拖动框选图表、公式。点击“发给 AI”，输入要求并发送。也可以在源码中选中文本后发起选区修订。',
   'Select text, or hold Shift and drag around a figure, table or equation. Choose “Send to AI”, then enter and send your instructions. You can also request a revision after selecting text in the source.')}</p>
  <p>{t('打开项目、编辑和编译不会调用模型。提交全文审阅、选区修订或六维校对任务时会向所选工具发送相关内容。默认通过本机 Codex 调用 GPT（'+defaultGPT+'）。可在“模型与隐私”中查看登录状态、模型和附件选项。',
   'Opening, editing and compiling do not call a model. Full reviews, selection revisions and proofreading send relevant content to the selected tool when submitted. GPT uses '+defaultGPT+' through the local Codex CLI by default. Check sign-in, model IDs and attachments in Models & privacy.')}</p>
  <p>{t('等待期间可以取消任务。校对失败时可用“只选失败项”重新提交。逐条查看建议并定位原文，确认合入后会自动备份并重新编译，可在历史中撤销。',
   'Cancel tasks while they run or select only failed checks to retry. Review each suggestion against its source. Accepting a change backs up the file and rebuilds the PDF. Undo a merge in History.')}</p>
  <h3>{t('公式与引用','Equations and references')}</h3>
  <p>{t('审阅、校对与修订默认显示排版后的公式和项目命令。点击公式可放大和复制，打开源码视图可核对原文。点击未解析的引用可查看原因和标签写法。旧建议中的问号会保留，请以最新编译的 PDF 为准。',
   'Review, proofreading and revision panels render equations and project macros. Select an equation to enlarge or copy it, or view the source to verify the original. Select unresolved references for label details. Old suggestions keep their original question marks, so verify numbering in the latest PDF.')}</p>
  <h3 className="row shortcuts-heading" tabIndex={0}><Keyboard/>{t('快捷键','Keyboard shortcuts')}</h3>
  <div className="shortcuts">{shortcuts.map(([k,v])=><div className="row" key={k}><span>{k}</span><div className="flex"/><kbd>{v}</kbd></div>)}</div>
  <p className="tip">Paper Lab · {version}</p>
 </>
}

//控件变化时保持焦点在当前弹窗内
function containTab(e:KeyboardEvent<HTMLDialogElement>){
 if(e.key!=='Tab'||e.defaultPrevented||e.altKey||e.ctrlKey||e.metaKey)return
 const dialog=e.currentTarget
 if((e.target as HTMLElement).closest('dialog')!==dialog)return
 const controls=Array.from(dialog.querySelectorAll<HTMLElement>('button,input,select,textarea,summary,a[href],[tabindex]'))
  .filter(node=>node.tabIndex>=0&&!node.matches(':disabled')&&node.getClientRects().length>0)
 const current=controls.indexOf(document.activeElement as HTMLElement)
 if(current<0||(e.shiftKey?current===0:current===controls.length-1)){
  e.preventDefault()
  const destination=e.shiftKey?controls.at(-1):controls[0]
  destination?.focus()
 }
}

export function Dialogs({modal:requested,guide,confirmation,decide,errorMessage}:DialogProps){
 const {settings,project,openModal,configure,run,toast,report}=useStudio()
 const modal=requested==='models'?'settings':requested
 const [tab,setTab]=useState<SettingsTab>(requested==='models'?'models':'core')
 const [s,setS]=useState(settings)
 const [entry,setEntry]=useState(project.entry),[preview,setPreview]=useState(false)
 const [name,setName]=useState(''),[template,setTemplate]=useState('en')
 const [lang,setLang]=useState(language),[appearance,setAppearance]=useState(theme)
 const [busy,setBusy]=useState(false)
 const saving=useRef(false),ref=useRef<HTMLDialogElement>(null)
 const id=useId(),panel=id+'-panel'
 const glossary=guide==='glossary'
 const [guideDraft,setGuideDraft]=useState<string|null>(null)
 const localized=guideText(guide,glossary?s.glossary:s.guides[guide]||'',language())
 const value=guideDraft??localized
 function change(patch:Partial<Settings>){setS(prev=>({...prev,...patch}))}
 function withGuide(text:string){return glossary?{...s,glossary:text}:{...s,guides:{...s.guides,[guide]:text}}}
 function restoreGuide(){
  const base=settingsFor({},project.demo)
  setS(withGuide(glossary?base.glossary:base.guides[guide]||''))
  setGuideDraft(null)
 }
 const titles={
  settings:t('项目设置','Project settings'),project:t('新建 LaTeX 项目','New LaTeX project'),file:t('新建文件','New file'),
  help:t('使用帮助','Help'),experts:t('顶会专家库','Review perspectives'),confirm:t('请确认','Confirm action'),
  guide:glossary?t('本项目术语表','Project glossary'):dimensionTitle(guide,language())+t('校对指南',' guide')
 }
 const actions={
  project:t('选择位置','Choose location'),file:t('新建文件','Create file'),help:t('知道了','Got it'),
  experts:t('使用该视角','Use perspective'),confirm:t('继续','Continue'),guide:t('保存','Save'),settings:t('保存设置','Save settings')
 }
 const title=titles[modal]
 const creating=modal==='file'||modal==='project'
 function close(){
  if(saving.current)return
  if(modal==='confirm')decide(false)
  else openModal(null)
 }
 function showShortcuts(){
  const heading=ref.current?.querySelector<HTMLElement>('.shortcuts-heading')
  heading?.focus({preventScroll:true})
  heading?.scrollIntoView({block:'start'})
 }
 useLayoutEffect(()=>{
  const dialog=ref.current!
  const opener=document.activeElement
  dialog.showModal()
  dialog.querySelector<HTMLElement>('[data-initial-focus]')?.focus({preventScroll:true})
  return ()=>{
   dialog.close()
   if(opener instanceof HTMLElement&&opener.isConnected&&!document.querySelector('dialog[open]'))opener.focus({preventScroll:true})
  }
 },[])
 async function save(){
  if(saving.current||(creating&&!name.trim()))return
  if(modal==='confirm'){decide(true);return}
  if(modal==='help'){close();return}
  saving.current=true
  setBusy(true)
  try{
   if(creating){
    const result=await run(modal==='file'?'newFile':'create',{name:name.trim(),lang:template})
    if(!result)return
   }else{
    //未改动的译文沿用项目原文
    await configure(modal==='guide'&&value!==localized?withGuide(value):s,entry)
    if(modal==='settings'){
     if(lang!==language())setLanguage(lang)
     if(appearance!==theme())setTheme(appearance)
    }
    toast(t('设置已保存到本机','Settings saved on this device'))
   }
   openModal(null)
  }catch(e){report(e)}finally{saving.current=false;setBusy(false)}
 }
 const closeLabel=t('关闭','Close')
 return <dialog ref={ref} className={'modal modal-'+modal} aria-labelledby={id+'-title'} aria-modal="true"
  aria-describedby={modal==='confirm'?id+'-confirm':undefined} aria-busy={busy}
  onKeyDown={containTab} onCancel={e=>{e.preventDefault();close()}}
  onClick={e=>{
   if(e.target!==e.currentTarget)return
   const b=e.currentTarget.getBoundingClientRect()
   if(e.clientX<b.left||e.clientX>b.right||e.clientY<b.top||e.clientY>b.bottom)close()
  }}>
  <div className="modal-head">
   <h2 id={id+'-title'}>{title}</h2><div className="flex"/>
   <button className="icon" onClick={close} disabled={busy} title={closeLabel} aria-label={closeLabel}><X/></button>
  </div>
  {modal==='settings'&&<SettingsTabs tab={tab} panel={panel} select={setTab}/>}
  {errorMessage&&<p role="alert" className="warning dialog-error">{t(errorMessage,englishMessage(errorMessage))}</p>}
  <div className="modal-body" key={tab} id={panel}
    role={modal==='settings'?'tabpanel':undefined} aria-labelledby={modal==='settings'?panel+'-'+tab:undefined}
    tabIndex={modal==='help'?0:undefined} data-initial-focus={modal==='help'||undefined}>
   {modal==='confirm'&&<p id={id+'-confirm'}>{confirmation}</p>}
   {creating&&<>
    <label className="field"><b>{modal==='file'?t('文件名或相对路径','File name or relative path'):t('项目文件夹名称','Project folder name')}</b>
     <input data-initial-focus value={name} placeholder={modal==='file'?'sections/method.tex':'my-research-paper'} disabled={busy}
      autoComplete="off" maxLength={modal==='file'?450:70} spellCheck={false} aria-describedby={id+'-hint'} onChange={e=>setName(e.target.value)}
      onKeyDown={e=>{if(e.key==='Enter'&&!e.nativeEvent.isComposing&&e.nativeEvent.keyCode!==229&&!e.repeat){e.preventDefault();void save()}}}/>
    </label>
    {modal==='project'?<>
     <label className="field"><b>{t('文稿模板','Manuscript template')}</b>
      <select value={template} disabled={busy} onChange={e=>setTemplate(e.target.value)}>
       <option value="en">{t('英文论文 · Article','English · Article')}</option><option value="zh">{t('中文论文 · XeCJK','Chinese · XeCJK')}</option>
      </select>
     </label>
     <p className="tip" id={id+'-hint'}>{t('下一步选择上级文件夹。程序将创建一个新目录，内含 main.tex 和 references.bib。','Next, choose a parent folder. Paper Lab creates a new directory containing main.tex and references.bib.')}</p>
    </>:<p className="tip" id={id+'-hint'}>{t('使用 / 分隔子目录，文件名需包含扩展名，例如 sections/method.tex。','Use / between folders and include an extension, such as sections/method.tex.')}</p>}
   </>}
   {modal==='settings'&&tab==='core'&&<ProjectSettings {...{s,change,entry,setEntry,lang,setLang,appearance,setAppearance}}/>}
   {modal==='settings'&&tab==='models'&&<ModelSettings s={s} change={change}/>}
   {modal==='settings'&&tab==='edit'&&<EditorSettings s={s} change={change}/>}
   {modal==='guide'&&<>
    <div className="row">
     <div className="segments">
      <button aria-pressed={!preview} className={!preview?'active':''} onClick={()=>setPreview(false)}>{t('编辑','Edit')}</button>
      <button aria-pressed={preview} className={preview?'active':''} onClick={()=>setPreview(true)}>{t('预览','Preview')}</button>
     </div>
     <div className="flex"/>
     <button onClick={restoreGuide}><RotateCcw/>{t('恢复默认','Restore default')}</button>
    </div>
    {preview?<GuidePreview text={value}/>:<textarea className="guide-editor" data-initial-focus aria-label={title} aria-describedby={id+'-hint'} spellCheck={false} value={value} onChange={e=>setGuideDraft(e.target.value)}/>}
    <p className="tip" id={id+'-hint'}>{glossary?
     t('每行填写“原词 => 推荐词”或“禁用: 词语”。以 # 开头的行会被忽略。','Use “original => preferred” or “ban: word”, one entry per line. Lines starting with # are ignored.'):
     t('支持 Markdown。校对此维度时，模型会收到你保存的项目指南。','Markdown is supported. The model receives this saved project guide when checking this category.')}</p>
   </>}
   {modal==='experts'&&<ExpertSettings s={s} change={change}/>}
   {modal==='help'&&<Help/>}
  </div>
  <div className="modal-foot">
   {modal==='help'&&<button className="blue help-jump" onClick={showShortcuts}><Keyboard/>{t('查看快捷键','View shortcuts')}</button>}
   {modal!=='help'&&<button data-initial-focus={modal==='confirm'||undefined} disabled={busy} onClick={close}>{modal==='confirm'?t('返回','Cancel'):t('取消','Cancel')}</button>}
   <button className={modal==='confirm'?'danger-btn':'primary'} onClick={()=>void save()} disabled={busy||(creating&&!name.trim())}>{actions[modal]}</button>
  </div>
 </dialog>
}
