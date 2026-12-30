// 仅匹配应用生成的完整提示 保留路径和外部工具输出
const messages:Record<string,string>={
  '这份译文仅供查看和复制。':'This translation can only be viewed or copied.',
  '翻译后原文或主文档已变化，请重新选择并翻译。':'The source or main document has changed. Reselect and translate the passage.',
  '没有可安全替换的译文。':'No translation is available for safe replacement.',
  '选区涉及受保护的 LaTeX 结构，译文只能复制。':'The selection crosses protected LaTeX syntax. You can still copy the translation.',
  '这份译文已经处理，请在历史中查看。':'This translation has already been processed. See History.',
  '翻译仅接受选中文字，请勿附带截图、附件或历史记录。':'Send only the selected text, without screenshots, attachments or previous tasks.',
  '正在翻译选区':'Translating selection',
  '正在连接翻译服务':'Connecting to the translator',
  '正在兼容模式下翻译':'Translating in compatibility mode',
  '正在校验译文':'Checking the translation',
  'Ollama 正在翻译选区':'Ollama is translating the selection',
  '模型没有返回有效译文。':'The model returned no usable translation.',
  '无法验证窗口。':'Paper Lab could not verify this window.',
  '项目已切换，请重新操作。':'The active project has changed. Try again in the current project.',
  '请选择 Markdown 文件。':'Choose a Markdown file.',
  '不支持的请求。':'Unsupported request.',
  '请使用本机 LaTeX 项目路径。':'Use a local path to a LaTeX project.',
  '请指定 LaTeX 项目文件夹或主文档。':'Choose a LaTeX project folder or its main document.',
  '仍有修订或校对任务在运行，请先等待完成或取消任务。':'Revision or proofreading tasks are still in progress. Wait for them to finish or cancel them first.',
  '请输入简短的项目文件夹名称。':'Enter a short name for the project folder.',
  '已有同名目录，请换一个名称。':'A folder with that name already exists. Choose another name.',
  '请选择独立的 LaTeX 项目目录。':'Choose a separate folder for your LaTeX project.',
  '指定的主文件无法读取，请检查文件编码。':'Could not read the selected main file. Check its encoding.',
  '未找到最近的项目。':'Could not find the recent project.',
  '入口文件不可用。':'The main file is unavailable.',
  '工具选项无效。':'Invalid tool settings.',
  '项目指南过长。':'The project guidelines are too long.',
  '仅支持新增 TeX、BibTeX、样式、文本与数据文件。':'You can only add TeX, BibTeX, style, text and data files.',
  '该文件已经存在。':'This file already exists.',
  '项目内没有指定源码。':'The specified source file is missing from the project.',
  '只允许使用项目内的相对路径，例如 sections/method.tex。':'Use a path relative to the project folder, such as sections/method.tex.',
  '不能通过符号链接读写项目文件。':'Paper Lab cannot read or write project files through symbolic links.',
  '路径超出项目。':'The path is outside the project folder.',
  '目录中项目文件过多，请直接选择包含论文的文件夹。':'This folder contains too many project files. Choose the folder that contains the manuscript.',
  '目录中没有可编辑的 .tex 文件。请选取 LaTeX 项目根目录，或新建项目。':'No editable .tex files found. Choose the root folder of a LaTeX project or create a project.',
  '磁盘上的文件已改变。写入已取消，请保留当前草稿并重新载入。':'The file on disk has changed. Saving was cancelled. Keep a copy of your draft before reloading.',

  '草稿对应的项目无效。':'The project associated with this draft is invalid.',
  '草稿无效或过大。':'The draft is invalid or too large.',
  '草稿目录无效。':'The draft recovery folder is invalid.',
  '草稿目录不可用或含有符号链接。':'The draft recovery folder is unavailable or its path contains a symbolic link.',
  '草稿记录必须是独立的普通文件。':'The recovery record must be a regular file without symbolic or hard links.',
  '草稿列表无效。':'The draft list is invalid.',
  '草稿文件过多。':'There are too many draft files.',
  '项目内没有指定的草稿文件。':'The specified draft file is missing from the project.',
  '草稿总大小超过64 MB。':'The drafts exceed the 64 MB total size limit.',
  '草稿属于其他项目，未覆盖。':'The existing drafts belong to another project and were left intact.',
  '请先处理发现的未保存草稿。':'Choose what to do with the recovered drafts first.',
  '恢复记录已经改变，请重新打开项目。':'The recovery record has changed. Reopen the project.',
  '草稿尚未确认保存，请按 Ctrl+S 保存后再试。':'Draft save unconfirmed. Press Ctrl+S to save and try again.',

  '编译缓存目录不可用。':'The compiler cache folder is unavailable.',
  '内置 LaTeX 环境不完整，请从完整的 Paper Lab 发布包重新启动。':'The bundled LaTeX installation is incomplete. Restart Paper Lab from a complete release package.',
  '请先选择有效的入口文件。':'Choose a valid main file first.',
  '入口文件名不能以减号开头。':'The main file name cannot start with a hyphen.',
  '附件总量超过 1.5 GB，请选择精简后的论文目录。':'Project assets exceed 1.5 GB in total. Choose a project folder with fewer or smaller assets.',
  '没有找到相应的本机程序。':'Could not find the required program on this computer.',
  '运行超时，请检查编译日志或模型状态。':'The operation timed out. Check the compile log or model status.',
  '请先重新编译，再导出当前 PDF。':'Recompile before exporting the current PDF.',
  '导出文件应为 PDF。':'Use a .pdf extension for the exported file.',
  '请选择正常的 PDF 保存位置。':'Choose a PDF destination that is not a symbolic link.',
  '该 PDF 是项目附件，请更换导出名称。':'This PDF is a project asset. Choose another name for the exported PDF.',
  '审阅记录超过导出大小限制。':'The review history exceeds the export size limit.',
  '请勿覆盖链接文件。':'Choose a destination that is not a symbolic link.',
  '请另选位置，不要覆盖项目源文件。':'Choose another location to avoid overwriting a project source file.',

  '未找到建议，请刷新审阅面板。':'Could not find the suggestion. Refresh the review panel.',
  '原文件已被移动。':'The original file has moved.',
  '已找不到原文，请重新校对。':'Could not find the original passage. Run the check again.',
  '请填写不同于原文的有效修改。':'Enter a valid edit that differs from the original text.',
  '该文件有未保存的编辑，请先保存草稿，再进行合入或撤销。':'This file has unsaved edits. Save your draft before merging or undoing a merge.',
  '建议包含文件读写或动态命令，请在源码面板中手动核实。':'This suggestion contains file operations or dynamic commands. Check it manually in the source panel.',
  '审阅状态已改变，请刷新列表。':'The review status has changed. Refresh the list.',
  '这条提醒需要先填写替换内容。':'Enter replacement text for this suggestion first.',
  '原文已改变或存在多个相同片段，未写入。请重新定位或再次校对。':'The original passage has changed or matches more than one location. No changes were written. Locate the passage again or rerun the check.',
  '请选择有效的任务。':'Choose a valid task.',
  '请输入修改要求。':'Enter revision instructions.',
  '排队任务较多，请等待部分任务完成。':'The queue is full. Wait for some tasks to finish.',
  '选区已失效。':'The selection is no longer valid.',
  '上一轮任务不属于当前项目。':'The previous task belongs to a different project.',
  '已更换主文档，请重新选择内容。':'The main document has changed. Select the content again.',
  'PDF 选区已过期，请重新编译并选择内容。':'The PDF selection is out of date. Recompile and select the content again.',
  '请在当前 PDF 中重新选择内容。':'Select the content in the current PDF again.',
  '选区已改变，请重新选择。':'The selection has changed. Select the content again.',
  '选区已失效或不属于当前主文档，请重新选择。':'This selection has changed or is outside the active manuscript. Select the passage again.',
  '主文档已失效，请重新选择入口文件。':'Select a valid main document before sending a request.',
  '截图过大或格式错误，请缩小选区后重试。':'The screenshot is too large or has an invalid format. Select a smaller area and try again.',
  '选区截图无效，请重新选择。':'The screenshot is invalid. Select the area again.',
  '找不到对应任务。':'Could not find the task.',
  '未知的任务操作。':'Unknown task action.',
  '本次任务已取消，源文件未改变。':'Task cancelled. The source files are unchanged.',
  '等待可用线程':'Queued',
  '准备独立副本':'Preparing a separate copy',
  '检查本地模型':'Checking local model',
  'Ollama 正在分析选区与源码':'Ollama is analysing the selection and source',
  '已完成':'Complete',
  '已取消':'Cancelled',
  '上次运行已中断':'Previous run interrupted',
  '运行失败':'Failed',

  '模型 ID 包含不支持的字符。':'The model ID contains unsupported characters.',
  '服务异常':'Service unavailable',
  '本次内容过长，请按章节或选区重试。':'The input is too long. Try one section or a smaller selection.',
  '模型返回的结构不符合约定，请重试或更换模型。':'The model returned an unexpected response format. Try again or choose another model.',
  '不支持的模型提供方。':'Unsupported model provider.',
  'Antigravity 未返回可解析结果，请检查 CLI 和登录状态。':'Could not read the Antigravity response. Check the CLI and your sign-in status.',
  '修订和校对需要选择可用的模型工具。':'Choose an available model provider for revision and proofreading.',
  '请先在本机启动 Ollama，选择已安装的本地模型。':'Start Ollama on this computer and choose an installed local model.',
  '此模型不支持图片，已使用选区文本与源码。':'This model does not support images. It received the selected text and source instead.',
  '未找到本机命令行。请在项目设置中检查工具状态。':'The local CLI was not found. Check the tool status in project settings.',
  'Codex 没有返回结构化的审阅结果，请稍后重试。':'Codex returned no structured review. Try again later.',
  'Codex 报告的实际模型不属于 GPT 系列，已停止导入建议。':'Codex reported a model outside the GPT family. Paper Lab stopped importing suggestions.',
  '模型没有返回可解析的建议，请缩小任务范围后重试。':'Could not read the model suggestions. Narrow the scope of the task and try again.',
  '输入较长，本次只分析了能容纳的源码片段。建议缩小检查范围。':'Only part of the source fit within the input limit. Try a smaller section.'
}

const cliErrors:Record<string,string>={
  '未登录或登录已过期，请登录后重试。':'requires sign-in or your session has expired. Sign in and try again.',
  '的使用额度或调用频率已达上限，请稍后重试。':'has reached its usage or rate limit. Try again later.',
  '当前账号无法使用指定模型。请选择有权限的模型，或切换到对应命令行工具并留空模型 ID。':'cannot use the requested model with this account. Choose a model you can access, or switch to the corresponding CLI and leave the model ID blank.',
  '版本与调用参数不兼容，请更新命令行后重试。':'does not support these options. Update the CLI and try again.',
  '暂时无法连接服务，请检查网络后重试。':'cannot reach the service right now. Check your network and try again.',
  '未返回有效结果，请检查登录、可用模型和网络后重试。':'returned no valid result. Check your sign-in status, available models and network, then try again.'
}

const fileMessages=[
  [' 正被占用或没有写入权限。请保留当前草稿，关闭占用程序后重试。',' is in use or you lack write permission. Keep a copy of your draft, close any program using the file and try again.'],
  [' 已被外部程序修改，未覆盖。请先复制草稿，再重新载入。',' changed outside Paper Lab and was left intact. Copy your draft before reloading.'],
  [' 非 UTF-8 编码，只读',' · Read-only (not UTF-8)'],
  [' 文件过大，只读',' · Read-only (file too large)'],
  [' 超过 256 MB',' exceeds 256 MB']
]
const filePath=/^(?:[a-z]:)?[^:*?"<>|\x00-\x1f]+\.[a-z0-9_]+$/i

const contexts:Record<string,string>={
  '上次项目未能打开':'Could not open the last project',
  'Could not open the last project':'Could not open the last project',
  '草稿恢复失败':'Draft recovery failed',
  '源码已写入，但审阅记录未保存':'Source saved, but the review history could not be saved',
  '任务记录未能保存':'Could not save the task history'
}

// 按编译器追加提示的逆序检查日志末尾
const offline='提示：当前仅使用离线 TeX 资源。若缺少宏包，可在项目设置中允许下载 TeX 宏包后重试。'
const bbm='数学字体 bbm 需要当前引擎无法生成的位图字体。请使用支持该字体的 TeX Live 引擎，或在源码中按需要改用 dsfont 和 \\mathds。'
const hints=[
  [bbm,'The bbm math font requires bitmap fonts that this engine cannot generate. Use a TeX Live engine that supports bbm, or switch to dsfont and \\mathds in the source if appropriate.'],
  [offline,'Only offline TeX resources are enabled. If a package is missing, allow TeX package downloads in project settings and try again.']
]

function translate(raw:string):string{
  if(!/[\u4e00-\u9fff]/.test(raw))return raw
  if(Object.hasOwn(messages,raw))return messages[raw]
  if(raw.startsWith('Ollama 请求失败 · '))return 'Ollama request failed · '+raw.slice('Ollama 请求失败 · '.length)
  let log=raw,tail=''
  for(const [zh,en] of hints){
    if(log===zh)return en+tail
    if(log.endsWith('\n'+zh)){
      log=log.slice(0,-zh.length-1)
      tail='\n'+en+tail
    }
  }
  if(tail)return log+tail
  if(/[\r\n]/.test(raw))return raw

  for(const [zh,en] of fileMessages){
    if(!raw.endsWith(zh))continue
    const name=raw.slice(0,-zh.length)
    if(filePath.test(name))return name+en
  }
  const asset=raw.match(/^(附件已移动，请重新载入项目|附件在编译时发生变动，请重试) · (.+)$/)
  if(asset&&filePath.test(asset[2]))return (asset[1].startsWith('附件已移动')?'An asset has moved. Reload the project':'An asset changed during compilation. Try again')+' · '+asset[2]
  const cli=raw.match(/^(Codex|Antigravity) (.+)$/)
  if(cli&&Object.hasOwn(cliErrors,cli[2]))return cli[1]+' '+cliErrors[cli[2]]
  const timeout=raw.match(/^(GPT|Codex|Antigravity) 等待超过 (\d+) 分钟，已停止本次请求，原稿未修改。(可在六维校对中只选失败项，适当降低思考水平再提交。|可缩小选区或降低思考水平再提交。)$/)
  if(timeout){
    const retry=timeout[3].startsWith('可在六维校对')?'In proofreading, retry only the failed checks and consider lowering the reasoning effort.':'Try a smaller selection or lower the reasoning effort.'
    const unit=timeout[2]==='1'?' minute':' minutes'
    return timeout[1]+' timed out after '+timeout[2]+unit+'. The request was stopped and the manuscript is unchanged. '+retry
  }
  const skipped=raw.match(/^(\d+) 条建议无法安全匹配原文，已跳过。$/)
  if(skipped)return 'Skipped '+skipped[1]+(skipped[1]==='1'?' suggestion':' suggestions')+' that could not be matched safely to the source.'
  return raw
    .replace(/^未找到 ([a-zA-Z0-9_-]+)。请在项目设置中选择已安装的编译器。$/,'Could not find $1. Choose an installed compiler in project settings.')
    .replace(/^超出栏宽 (\d+\.\d{2}) pt$/,'Exceeds column width by $1 pt')
    .replace(/^超出页高 (\d+\.\d{2}) pt$/,'Exceeds page height by $1 pt')
    .replace(/^未检测到 (Codex|Antigravity) 命令行，请安装并登录后在项目设置中刷新检测。$/,'The $1 CLI was not found. Install it, sign in and refresh the tool status in project settings.')
    .replace(/^请填写可用的 GPT 模型 ID，或清空以使用 (gpt-[A-Za-z0-9._-]+)。$/,'Enter a valid GPT model ID or leave it blank to use $1.')
    .replace(/^GPT 正在审阅 · (gpt-[A-Za-z0-9._-]+) · 通过 Codex$/,'GPT is reviewing · $1 via Codex')
    .replace(/^等待本机 (Codex|Antigravity) 返回建议$/,'Waiting for suggestions from $1')
    .replace(/^请求使用 (gpt-[A-Za-z0-9._-]+)，本机 Codex 实际报告 ([A-Za-z0-9./:_+-]+)。$/,'Requested $1. The local Codex CLI reported $2.')
}

export function englishMessage(raw:string):string{
  const split=raw.indexOf(' · ')
  if(split>0){
    const label=raw.slice(0,split)
    if(Object.hasOwn(contexts,label))return contexts[label]+' · '+translate(raw.slice(split+3))
  }
  return translate(raw)
}
