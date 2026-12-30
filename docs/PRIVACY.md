# Paper Lab · 隐私与本机数据 / Privacy and local data

[简体中文](#简体中文) · [English](#english)

## 简体中文

编辑、搜索、PDF 预览和本机文稿体检无需提交模型任务。**打开项目可能立即编译，但不会自动把论文发给模型。** 需要离线工作时，请保持 Tectonic 的宏包下载关闭，使用已备齐的本机资源，避免提交远程任务。

### 打开项目前

选择只包含这篇论文的可信文件夹。选择 `.tex` 或 `.ltx` 文件时，应用会扫描其所在目录和子目录中支持的文件。编译副本可能包含主文档未引用的文件。请把密钥、私人数据和其他稿件放在项目外。

自动编译默认开启。Tectonic 默认只用本机资源，开启“允许下载缺失的 TeX 宏包”后可联网。其他 TeX 引擎可能调用 BibTeX 或 Biber，并遵循各自的网络配置。应用会从随附文件、常见安装位置或 `PATH` 查找工具。请核实项目、宏包和可执行文件的来源。编译限制不能隔离所有不可信代码。

### 提交给模型的内容

工具检测可能运行 `codex login status` 或查询本机 Ollama 的模型列表，这些检查无需稿件内容。GPT 和 Codex 都通过本机 Codex 命令行调用，Antigravity 使用 `agy`。这些工具可将请求发送给远程服务，登录、日志和数据保留取决于工具与账号配置。Ollama 请求发往 `http://127.0.0.1:11434`，应用会过滤明显的云端模型。请自行确认该服务和模型确实在本机运行。

提交修订或校对前展开**查看涉及的文件**，核对目标工具、文件和调用次数。每个校对维度单独请求。请求可包含未保存的编辑、相对文件名、行号和审阅视角。

- **选区修订**会附上修改要求和所选源码，或 PDF 选中文字及对应源码。框选会包含对应源码行，默认附带区域截图。可在模型设置关闭截图。追问还可携带上一轮要求、摘要和建议摘录。
- **全文修订和校对**可包含主文档、引用章节和术语表。校对还可附带指南、当前 PDF 及所选参照文献的文字摘录。引用检查可包含已引用的书目字段，排版检查可包含编译诊断摘要。
- **CSV / TSV 摘录默认关闭**。开启后，全文修订和数据一致性校对最多可附带四份文件的片段。关闭此项仍可能发送已写入正文或截图的数据。文件过滤和双盲检查都不能代替人工脱敏。

### 选区翻译

选择源码或 PDF 文字并打开翻译预览时，应用不会提交选文。只有在预览中点击**开始翻译**，才会向当前模型发送选文和目标语言，默认由本机 Codex 调用 GPT。每次最多 6000 个 UTF-16 代码单元。完整的 LaTeX 公式、引用等结构会用占位符保护。翻译不附带截图、其他文稿内容、历史或附件，即使已为修订开启截图也一样。提交前请检查选文本身是否包含敏感信息。

原文、译文、目标语言、任务状态和模型来源保存在本机项目记录中。可在右上角**更多操作 → 翻译记录**查看，或按 `Ctrl+K` 搜索“翻译记录”。PDF 译文只读，可复制。只有源文件已保存且选中原文未变，确认**替换选区**后才会写回 LaTeX。应用先备份再替换，支持撤销。

### 本机保存与恢复

Windows 发布版的数据目录为 `%APPDATA%\Paper Lab Desktop\local`，开发版为仓库内的 `.work/desktop`。以下路径均相对此目录。应用未单独加密这些文件，请留意共享账号、云盘同步和系统备份。

| 位置 | 可能保存的内容 |
| --- | --- |
| `recent.json` | 最近项目名称、完整路径和项目标识 |
| `projects/<id>/` | `review.json` 中的设置、要求、选区、建议、审阅历史和翻译记录，`images/` 中的截图，`recovery.json` 中的未保存草稿，以及 `backups/` 中的备份。损坏的记录可能另存为带 `corrupt` 的文件 |
| `build/<id>/` | 编译用源码副本、未保存的编辑、附件、PDF、日志及定位信息 |
| `samples/`、`sessions/`、`texcache-v33/` | 可编辑的示例副本、命令行任务临时文件和 TeX 资源。任务临时目录通常会清理，异常退出后可能残留 |

保存源码、合入建议或撤销合入会先备份受影响的文件，再写入项目。选择**保留草稿并退出**会在本机保存未写入源码的编辑。重新打开项目时，恢复操作把匹配的草稿放回编辑器，原稿已变动或缺失的冲突稿会另存到备份。选择不恢复也会备份待恢复内容。请用 **Ctrl+S** 保存重要修改，并另行备份整个项目。

### 移除记录与清理

1. 在欢迎页的**最近项目**点条目旁的 **×**，只移除列表记录，翻译记录等项目历史仍会保留。重新打开会再次列出。归档任务也会保留历史。
2. 只清理一个项目时，先用**查看源文件备份**核对 `projects/<id>/backups/` 中的标识，保存需要的草稿和备份，再移除最近记录并完全退出。仅移走同一标识的 `projects/<id>/` 和 `build/<id>/`。确认无需恢复后再删除移出的副本。
3. 重置全部本机项目数据前，先另存编辑过的示例、草稿和备份。退出后先改名上述数据目录。Windows 发布版若需一并重置语言和主题，可改名 `%APPDATA%\Paper Lab Desktop`。核实原项目和导出文件仍在，再决定是否删除旧目录。请勿删除整个 `%APPDATA%`、仓库或论文目录。外部工具记录、同步副本和导出文件需分别处理。

**反馈问题**时请尽量使用虚构材料，只附版本、复现步骤和必要的报错片段。先遮盖账号、路径、令牌、作者信息和未公开内容，避免上传完整日志、审阅记录或数据目录。

## English

Editing, searching, PDF preview and local manuscript checks work without a model request. **Opening a project may start compilation. It does not automatically send the paper to a model.** For offline work, keep Tectonic package downloads off, use locally available resources and avoid remote tasks.

### Before opening a project

Choose a trusted folder dedicated to one paper. Opening a `.tex` or `.ltx` file scans supported files in its folder and subfolders. The build copy can include files the main document never references. Keep credentials, private data and unrelated papers outside the project.

Auto-compile is on by default. Tectonic uses local resources unless you enable **Download missing TeX packages**. Other TeX engines may run BibTeX or Biber and follow their own network settings. Paper Lab looks for tools in the distribution, common installation locations and `PATH`. Verify the source of projects, packages and executables. Compiler restrictions offer limited protection against untrusted code.

### What model requests can include

Tool detection may run `codex login status` or query Ollama for installed models. These checks require no manuscript content. GPT and Codex use the local Codex CLI. Antigravity uses `agy`. These tools can send requests to remote services. Sign-in, logging and retention depend on the tool and account settings. Ollama requests go to `http://127.0.0.1:11434`. Paper Lab filters out recognizable cloud models. Verify that the service and model run locally.

Before submitting a revision or proofreading task, expand **View files in scope**. Check the destination, files and request count. Each review dimension runs separately. Requests can include unsaved edits, relative filenames, line numbers and the reviewer profile.

- **Selection edits** include instructions and selected source, or selected PDF text and matching source. A PDF region includes mapped source lines and, by default, a cropped screenshot. You can disable screenshots in model settings. Follow-ups may include excerpts from the previous request, summary and suggestions.
- **Full revisions and reviews** can include the main document, included sections and glossary. Reviews may add guides and text from the current PDF and attached reference. Citation checks may include cited bibliography fields. Layout checks may include a summary of build diagnostics.
- **CSV / TSV excerpts are off by default.** If enabled, full revisions and data consistency checks may include excerpts from up to four files. Data already present in the manuscript or screenshots can still be sent when this option is off. Review sensitive content yourself, even with file filtering and anonymity checks.

### Selection translation

Selecting source or PDF text and opening the preview does not submit the passage. Only clicking **Translate** in the preview sends the selected text and target language to the current model, by default GPT through the local Codex CLI. Each selection is limited to 6,000 UTF-16 code units. Placeholders protect complete LaTeX equations, citations and similar structures. Translation requests exclude screenshots, other manuscript content, history and attachments, even when revision screenshots are enabled. Check the text itself for sensitive information before submitting.

The local project record keeps the original text, translation, target language, task status and model source. Open **More actions → Translation history** in the top right, or search for “Translation history” with `Ctrl+K`. PDF translations are read-only and can be copied. Replacing LaTeX text requires a saved file, an unchanged passage and your confirmation of **Replace selection**. Paper Lab backs up the file first. You can undo the replacement.

### Local storage and recovery

The Windows release stores data in `%APPDATA%\Paper Lab Desktop\local`. Development builds use `.work/desktop` in the repository. Paths below are relative to that directory. Paper Lab adds no separate encryption to these files. Consider shared accounts, cloud sync and system backups.

| Location | Possible contents |
| --- | --- |
| `recent.json` | Recent project names, absolute paths and IDs |
| `projects/<id>/` | Settings, prompts, selections, suggestions, review and translation history in `review.json`, screenshots in `images/`, unsaved drafts in `recovery.json` and backups in `backups/`. Damaged records may be preserved in files named with `corrupt` |
| `build/<id>/` | Source copies, unsaved edits, assets, PDFs, logs and source mappings |
| `samples/`, `sessions/`, `texcache-v33/` | Editable examples, temporary CLI task files and TeX resources. Task directories are normally removed but may remain after an interruption |

Paper Lab backs up affected files before saving source, applying a suggestion or undoing it. **Keep draft and quit** stores unsaved edits locally. When you reopen the project, recovery returns matching drafts to the editor and backs up conflicts with changed or missing originals. Declining recovery also backs up the pending drafts. Use **Ctrl+S** for important edits and keep a separate backup of the entire project.

### Removing history and clearing data

1. On the welcome screen, click **×** next to a **Recent projects** entry to remove the listing. Local project data, including translation history, stays on this device. Reopening the project adds the listing again. Archiving a task also keeps its history.
2. For one project, use **Show source backups** to identify the ID in `projects/<id>/backups/`. Save any drafts and backups you need, remove the recent entry and quit completely. Move aside only the matching `projects/<id>/` and `build/<id>/` folders. Delete those copies only after checking that you no longer need them.
3. To reset all local project data, save edited examples, drafts and backups elsewhere first. Quit and rename the data directory above. To reset language and theme as well in the Windows release, rename `%APPDATA%\Paper Lab Desktop` instead. Verify that your source projects and exports are intact before deleting the old directory. Leave `%APPDATA%` itself, the repository and your manuscript folders in place. Manage external tool records, synced copies and exports separately.

**When reporting a problem**, use synthetic examples where possible. Share the version, reproduction steps and only the necessary error lines. Redact account details, paths, tokens, author identities and unpublished content. Avoid posting full logs, review histories or data directories.
