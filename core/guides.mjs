export const dimensions=[
  {id:'data',name:'数据一致性',description:'摘要、正文、表格与原始计数',guide:`# 数据一致性校对指南
检查数字、单位、符号方向与统计结论。区分百分点、相对百分比和绝对差。

## 核心原则
- 对照摘要、表格、页面和随文提供的 CSV。先核对数据集、方法、预算和统计口径。
- 汇总时从分子与分母复算，不直接平均不同规模组的百分数。
- 核查区间、舍入位数、样本量、基线方向及异常比率。
- 没有可追溯依据时，只提问。不得补造数据。

## 输出
给出冲突所在的文件与行号，写明复算过程和证据来源。`},
  {id:'logic',name:'逻辑与叙事',description:'推理链、论断边界与限定条件',guide:`# 逻辑与叙事校对指南
从问题、假设、方法、证据到结论逐段检查。

## 重点
- 识别把相关性写成因果关系、把实验观察推广到未测试场景的表述。
- 检查摘要贡献能否在正文找到对应实验或证明，区分定理条件和经验假设。
- 保留否定、条件和不确定性。精简绕行表述，优先写主语与动作。
- 比较缺少控制变量时只提出问题，列出所缺证据。`},
  {id:'cite',name:'引用与参考文献',description:'引用键、文献库和交叉引用',guide:`# 引用与参考文献校对指南
检查引用是否有落点，引用键和交叉引用是否唯一。

## 重点
- 核对 cite 命令和 BibTeX 条目，检查重复键、空键和未解析的引用。
- 核对标签定义，检查图、表、公式引用是否指向正确对象。
- 对照作者提供的参考资料判断论点能否获得支持。
- 不凭标题推断论文结论，不虚构作者、卷期、DOI 或文献键。键存在不代表文献真实。`},
  {id:'terms',name:'术语与写作规范',description:'项目术语、冗句、拼写与格式',guide:`# 术语与写作规范
以项目术语表为准。在保留公式、标签、交叉引用与技术含义的前提下精简表述。

## 重点
- 首次出现时定义缩写，保持方法名、大小写和连字符一致。
- 修正重复词、明显的拼写错误与空泛修饰。
- 保留数字、限定词和语气强度。若需改变技术含义，先向作者确认。`},
  {id:'layout',name:'排版与版面',description:'超栏、图注、浮动与编译警告',guide:`# 排版与版面校对指南
结合实际编译日志和 PDF 检查版面。

## 重点
- 定位溢出版心的段落、公式、表格和长标识符。优先用可断行的排版方式。
- 图注应说明变量、单位、对象和比较条件。图表不能只由颜色区分。
- 检查孤立标题、重叠、遮挡、浮动顺序和未解析的编号。
- 不通过挤压边距或删减实验内容解决篇幅问题。`},
  {id:'blind',name:'双盲与投稿合规',description:'作者、机构、致谢与身份线索',guide:`# 双盲与投稿合规校对指南
仅在匿名审稿场景下建议隐去身份。先确认目标会议或期刊的实际规定。

## 重点
- 查找署名、邮箱、机构、项目链接、致谢、基金编号与 PDF 作者字段。
- 检查图注、附录和仓库链接中的间接线索。必要时改为匿名说明。
- 不删除正常引用，不隐去关键信息。保留可恢复的署名版本。
- 人工核验图像内容、补充文件、页数、模板与当届征稿要求。`}
]
export const experts=[
 {id:'general',name:'通用学术编辑',venue:'通用',focus:'优先处理事实冲突，再核查语言与排版。保留原作者的写作风格。',dims:['data','logic','cite','terms','layout','blind']},
 {id:'ml',name:'机器学习审稿人',venue:'ICML / NeurIPS',focus:'核查假设是否支撑定理、基线是否充分、样本独立性、置信区间和统计证据的边界。',dims:['data','logic','blind']},
 {id:'nlp',name:'自然语言处理审稿人',venue:'ACL / EMNLP',focus:'核查数据划分、训练集污染、提示敏感性、解码参数和人工标注一致性，检查语言覆盖。',dims:['logic','cite','terms','blind']},
 {id:'vision',name:'视觉研究审稿人',venue:'CVPR / ICCV',focus:'检查图例、可视化可辨性、消融实验与数据预处理是否支持结论，注意图像中的身份信息。',dims:['data','layout','blind']},
 {id:'systems',name:'系统研究审稿人',venue:'SOSP / OSDI',focus:'核查硬件配置、并发负载、吞吐量与尾延迟，区分模拟成本和墙钟时间。',dims:['data','logic','terms']},
 {id:'repro',name:'复现与数据审查',venue:'跨领域',focus:'从原始计数、数据来源、参数、随机种子到汇总表逐项核验，区分复现、复算和外推。',dims:['data','cite','layout']}
]
// GPT always requests a concrete model through the already-authenticated Codex CLI.
export const defaultGPT='gpt-6.3-astra'
export const defaultDSH='deepseek-flash'
export const transportFor=provider=>provider==='gpt'?'codex':provider
// The clock starts when the CLI starts. Queued jobs have a separate state.
export function modelWaitMinutes(provider,effort){
 if(transportFor(provider)==='codex')return effort==='high'||effort==='xhigh'?45:20
 return provider==='ollama'?5:8
}
// A later success, cancellation or archive closes an older failure in that dimension.
// Do not propose a duplicate if an older request for the same dimension is still live.
export function failedProofDimensions(jobs,blind=true){
 const last=new Map(),busy=new Set()
 for(const j of jobs){
  if(j.type!=='proof'||j.provider==='local')continue
  if(j.status==='running'||j.status==='queued')busy.add(j.dim)
  last.set(j.dim,j)
 }
 return dimensions.map(d=>d.id).filter(id=>{
  const j=last.get(id)
  return (blind||id!=='blind')&&j?.status==='failed'&&!j.archived&&!busy.has(id)
 })
}
export const gptModel=value=>{
 const name=String(value||'').trim()||defaultGPT
 if(!/^gpt-[a-z0-9][a-z0-9._-]{0,118}$/i.test(name))throw Error('请填写可用的 GPT 模型 ID，或清空以使用 '+defaultGPT+'。')
 return name
}
export const defaults=()=>({
  guides:Object.fromEntries(dimensions.map(d=>[d.id,d.guide])),
  glossary:'# 项目术语表\n\n# 每行一条。使用 原词 => 推荐词，或 禁用: 词语\n# 例如\n# data set => dataset\n# 禁用: obviously',
  expert:'general',autoCompile:true,onlineTex:false,engine:'tectonic',provider:'gpt',modelPreferences:2,
  models:{gpt:defaultGPT,codex:'',agy:'',ollama:'',dsh:defaultDSH,lmstudio:''},localPort:1234,effort:'medium',blind:true,sendData:false,sendImage:true,
  pageLimit:0,wrap:true,fontSize:14
})
export function parseGlossary(s) {
  const words=[]
  for(const row of s.split(/\r?\n/)){
    const line=row.replace(/^\s*(-|\*)\s+/,'').trim()
    if(!line||line.startsWith('#'))continue
    const ban=line.match(/^(?:禁用词?|避免|ban)\s*[:：]\s*(.+)$/i)
    const pair=line.split(/\s*(?:=>|->|→)\s*/)
    if(ban)words.push({word:ban[1].trim(),to:null})
    else if(pair.length===2&&pair[0]&&pair[1]&&pair[0]!==pair[1])words.push({word:pair[0],to:pair[1]})
  }
  return words.filter(x=>x.word.length>0&&x.word.length<100).slice(0,300)
}
export const tierLabels=['','严重必改','重要改进','细节润色']
export const dimensionsById=Object.fromEntries(dimensions.map(d=>[d.id,d]))
export const providers={gpt:'GPT',codex:'Codex',agy:'Antigravity',ollama:'Ollama',dsh:'DeepSeek Harness',lmstudio:'LM Studio / Local API'}
export function settingsFor(saved={},demo=false){
 const base=defaults()
 if(demo) base.glossary+='\n\n禁用: must\nadaptive router => Adaptive Router'
 const followOldDefault=saved?.provider==='codex'&&!saved?.models?.codex&&saved?.modelPreferences!==2
 const provider=!followOldDefault&&Object.hasOwn(providers,saved?.provider)?saved.provider:base.provider
 const models=Object.fromEntries(Object.keys(providers).map(id=>[id,typeof saved?.models?.[id]==='string'?saved.models[id]:'']))
 models.gpt=models.gpt.trim()||defaultGPT
 models.dsh=models.dsh.trim()||defaultDSH
 const port=saved?.localPort
 const localPort=Number.isInteger(port)&&port>=1024&&port<=65535?port:base.localPort
 const settings={...base,...saved,provider,modelPreferences:2,guides:{...base.guides,...saved?.guides},models,localPort}
 delete settings.saveModelDefault
 return settings
}
