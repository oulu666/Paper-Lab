# Paper Lab · 隐私与本机数据 / Privacy and local data

1.4.0 · [简体中文](#zh-cn) · [English](#english)

<a name="zh-cn"></a>

## 简体中文

编辑、搜索、PDF 预览和本机文稿体检无需提交模型任务。**打开项目可能立即编译，但不会自动把论文发给模型。** 需要离线工作时，请保持 Tectonic 的宏包下载关闭，使用已备齐的本机资源，避免提交远程任务。

### 打开项目前

选择只包含这篇论文的可信文件夹。选择 `.tex` 或 `.ltx` 文件时，应用会扫描其所在目录和子目录中支持的文件。编译副本可能包含主文档未引用的文件。请把密钥、私人数据和其他稿件放在项目外。

自动编译默认开启。Tectonic 默认只用本机资源，开启“允许下载缺失的 TeX 宏包”后可联网。其他 TeX 引擎可能调用 BibTeX 或 Biber，并遵循各自的网络配置。应用会从随附文件、常见安装位置或 `PATH` 查找工具。请核实项目、宏包和可执行文件的来源。编译限制不能隔离所有不可信代码。

### 检测与试连

打开项目、切换工具或点击**刷新检测**时，Paper Lab 可能在 Windows 查询 Codex 安装位置，运行 `codex login status`，或向本机的 Ollama 和兼容接口查询模型列表。这些操作无需稿件内容。检测到客户端后，仍需确认账号和模型权限。请通过客户端登录，勿在模型 ID 栏输入密钥或密码。

点击所选工具的**安装页**会使用系统浏览器打开相应的官方站点。Paper Lab 不会在网址中附加账号、项目路径或选区。

点击**用样文测试**后，Paper Lab 才会向所选模型提交固定短句 “The sample contains 12 sentences.”，要求译成中文，并检查回复是否包含中文和数字 12。请求不包含项目名称、正文、草稿或附件，也不会写入项目任务和翻译记录。测试可能使用账号额度。取消无法撤回服务已经收到的数据。

| 连接 | 请求去向 |
| --- | --- |
| GPT / Codex | 两者都使用本机 Codex 命令行。GPT 指定模型，Codex 可沿用命令行的默认模型。 |
| DeepSeek Harness | 通过 `dsh` 的账号模式调用 DeepSeek。客户端使用自己的登录信息。Paper Lab 为每次请求建立临时配置，关闭执行工具和会话持久化，不切换到 API 密钥通道。 |
| Antigravity | 通过本机 `agy` 命令行调用。 |
| Ollama | 连接 `http://127.0.0.1:11434`，过滤可识别的云端模型。 |
| LM Studio / 本机 API | 只直连 `127.0.0.1` 上指定端口的 `/v1/models` 和 `/v1/chat/completions`。端口默认 `1234`，可设为 `1024–65535`。请求不携带 API 密钥，不跟随重定向。服务需支持 JSON Schema 输出。 |

**本机客户端或服务也可能把内容转发到云端。** 请核对所用服务、模型和账号的网络、日志与数据保留设置，再决定是否发送敏感材料。

### 提交给模型的内容

提交修订或校对前展开**查看涉及的文件**，核对目标工具、文件和调用次数。每个校对维度单独请求。请求可包含未保存的编辑、相对文件名、行号和审阅视角。

- **选区修订**会附上修改要求和所选源码，或 PDF 选中文字及对应源码。框选会包含对应源码行。默认开启的截图可能包含邻近内容，可在模型设置中关闭。DeepSeek Harness 和本机 API 只发送文字。Ollama 仅向支持图片的模型附图。追问还可携带上一轮要求、摘要和建议摘录。
- **全文修订和校对**可包含主文档、引用章节和术语表。校对还可附带指南、当前 PDF 及所选参照文献的文字摘录。引用检查可包含已引用的书目字段，排版检查可包含编译诊断摘要。
- **CSV / TSV 摘录默认关闭**。开启后，全文修订和数据一致性校对最多可附带四份文件的片段。关闭此项仍可能发送已写入正文或截图的数据。文件过滤和双盲检查都不能代替人工脱敏。

### 选区翻译

选中文字、打开预览、切换翻译工具或语言都不会向模型发送选文。点击**开始翻译**、**重新翻译**或**重试**时，应用把选文和目标语言提交给窗口中显示的工具。每次最多 6,000 个 UTF-16 代码单元。翻译不附带截图、其他文稿内容、历史或附件。PDF 阅读器会尝试分离页边行号和分栏文字。请核对**原文**，避免误发邻栏内容或敏感信息。

重新选中同一段时，应用在当前项目的本机记录中查找匹配的任务或已校验译文。匹配时无需再次提交。判断条件包括来源文件和位置或 PDF 版本和页码、原文、目标语言、工具、模型、翻译模式及适用的端口。GPT 和 Codex 的**快速**模式可以显示生成中的 PDF 或纯文本译文。临时预览只保存在内存中，校验完成后才可复制或替换。LaTeX 公式、引用等用占位符保护，待还原和检查后显示。关闭翻译窗口会让任务继续运行，若需取消请点**停止翻译**。

原文、译文、目标语言、任务状态和模型来源保存在本机项目记录中。可在右上角**更多操作 → 翻译记录**查看，或按 `Ctrl+K` 搜索“翻译记录”。PDF 译文只读，可复制。只有源文件已保存、文件内容和主文档选择均未变化，且你确认**替换选区**后，应用才会写回 LaTeX。应用先备份再替换，支持撤销。

### 本机保存与恢复

Windows 发布版的数据目录为 `%APPDATA%\Paper Lab Desktop\local`，开发版为仓库内的 `.work/desktop`。以下路径均相对此目录。应用未单独加密这些文件，请留意共享账号、云盘同步和系统备份。

| 位置 | 可能保存的内容 |
| --- | --- |
| `recent.json` | 最近项目名称、完整路径和项目标识 |
| `connection-default.json` | 勾选**将此连接用于新项目**并保存时写入所选工具、模型 ID 及适用的端口或思考水平。仅用于首次打开或新建的项目，不复制项目指南或数据授权 |
| `projects/<id>/` | `review.json` 中的设置、要求、选区、建议、审阅历史和翻译记录，`images/` 中的截图，`recovery.json` 中的未保存草稿，以及 `backups/` 中的备份。损坏的记录可能另存为带 `corrupt` 的文件 |
| `build/<id>/` | 编译用源码副本、未保存的编辑、附件、PDF、日志及定位信息 |
| `samples/`、`sessions/`、`texcache-v33/` | 可编辑的示例副本、命令行任务临时文件和 TeX 资源。任务临时目录通常会清理，异常退出后可能残留 |

Windows 发布版还会在 `%APPDATA%\Paper Lab Desktop` 下的 `localStorage` 中保存语言、主题及每个项目单独选择的翻译工具标识。选择独立的翻译工具不会更改修订或校对工具。翻译原文和结果保存在项目的 `review.json` 中。

保存源码、合入建议或撤销合入会先备份受影响的文件，再写入项目。选择**保留草稿并退出**会在本机保存未写入源码的编辑。重新打开项目时，恢复操作把匹配的草稿放回编辑器，原稿已变动或缺失的冲突稿会另存到备份。选择不恢复也会备份待恢复内容。请用 **Ctrl+S** 保存重要修改，并另行备份整个项目。

### 移除记录与清理

要恢复翻译与修订共用一个工具，请在翻译窗口选择**跟随修订**。要清除新项目默认连接，请完全退出应用，将 `connection-default.json` 移出上述数据目录。保存设置时不勾选该项会保留之前的默认值。已有项目和外部客户端的登录信息不受影响。

1. 在欢迎页的**最近项目**点条目旁的 **×**，只移除列表记录，翻译记录等项目历史仍会保留。重新打开会再次列出。归档任务也会保留历史。
2. 只清理一个项目时，先用**查看源文件备份**核对 `projects/<id>/backups/` 中的标识，保存需要的草稿和备份，再移除最近记录并完全退出。仅移走同一标识的 `projects/<id>/` 和 `build/<id>/`。确认无需恢复后再删除移出的副本。
3. 重置全部本机项目数据前，先另存编辑过的示例、草稿和备份。退出后先改名上述数据目录。Windows 发布版若需一并重置语言和主题，可改名 `%APPDATA%\Paper Lab Desktop`。核实原项目和导出文件仍在，再决定是否删除旧目录。请勿删除整个 `%APPDATA%`、仓库或论文目录。外部工具记录、同步副本和导出文件需分别处理。

**反馈问题**时请尽量使用虚构材料，只附版本、复现步骤和必要的报错片段。先遮盖账号、路径、令牌、作者信息和未公开内容，避免上传完整日志、审阅记录或数据目录。

## English

Editing, searching, PDF preview and local manuscript checks work without a model request. **Opening a project may start compilation. It does not automatically send the paper to a model.** For offline work, keep Tectonic package downloads off, use locally available resources and avoid remote tasks.

### Before opening a project

Choose a trusted folder dedicated to one paper. Opening a `.tex` or `.ltx` file scans supported files in its folder and subfolders. The build copy can include files the main document never references. Keep credentials, private data and unrelated papers outside the project.

Auto-compile is on by default. Tectonic uses local resources unless you enable **Download missing TeX packages**. Other TeX engines may run BibTeX or Biber and follow their own network settings. Paper Lab looks for tools in the distribution, common installation locations and `PATH`. Verify the source of projects, packages and executables. Compiler restrictions offer limited protection against untrusted code.

### Detection and sample tests

Opening a project, switching tools or clicking **Refresh** may trigger a Windows check for the Codex installation, `codex login status` or a model list query to Ollama or a compatible local service. These checks need no manuscript content. A detected client may still need authorization. Sign in through the client. Keep passwords and API keys out of the model ID field.

Clicking a provider’s **setup** link opens its official site in the system browser. Paper Lab does not append an account, project path or selected text to that address.

Clicking **Test with sample** asks the selected model to translate “The sample contains 12 sentences.” into Chinese. Paper Lab checks the reply for Chinese text and the number 12. The test excludes project names, manuscript content, drafts and attachments. It adds no task or translation to project history. It may use account quota. Cancelling cannot recall data the service has already received.

| Connection | Destination |
| --- | --- |
| GPT / Codex | Both use the local Codex CLI. GPT specifies a model. Codex can use the CLI's configured default. |
| DeepSeek Harness | The `dsh` CLI uses its DeepSeek account sign-in. Paper Lab creates a temporary configuration per request with execution tools and persistent session history disabled. It uses no API-key fallback. |
| Antigravity | The local `agy` CLI handles the request. |
| Ollama | Requests go to `http://127.0.0.1:11434`. Paper Lab filters out recognizable cloud models. |
| LM Studio / Local API | Paper Lab connects directly to `/v1/models` and `/v1/chat/completions` on `127.0.0.1`. The port defaults to `1234` and accepts values from `1024` to `65535`. It sends no API key and follows no redirects. The server must support JSON Schema output. |

**Local clients and services can forward content to the cloud.** Check the network, logging and retention settings for your service, model and account before submitting confidential material.

### What model requests can include

Before submitting a revision or proofreading task, expand **View files in scope**. Check the destination, files and request count. Each review dimension runs separately. Requests can include unsaved edits, relative filenames, line numbers and the reviewer profile.

- **Selection edits** include instructions and selected source, or selected PDF text and matching source. A PDF region includes mapped source lines. Screenshots are enabled by default, may include nearby content and can be disabled in model settings. DeepSeek Harness and the local API receive text only. Ollama receives screenshots only for models that support images. Follow-ups may include excerpts from the previous request, summary and suggestions.
- **Full revisions and reviews** can include the main document, included sections and glossary. Reviews may add guides and text from the current PDF and attached reference. Citation checks may include cited bibliography fields. Layout checks may include a summary of build diagnostics.
- **CSV / TSV excerpts are off by default.** If enabled, full revisions and data consistency checks may include excerpts from up to four files. Data already present in the manuscript or screenshots can still be sent when this option is off. Review sensitive content yourself, even with file filtering and anonymity checks.

### Selection translation

Selecting text, opening the preview or changing the provider or language sends no passage to a model. Clicking **Translate**, **Translate again** or **Retry** inside the preview submits the selected text and target language to the displayed provider. Each selection is limited to 6,000 UTF-16 code units. Translation requests exclude screenshots, other manuscript content, history and attachments. The PDF reader tries to separate margin line numbers and columns. Check **Original** for sensitive material or text from adjacent columns before submitting.

When you reselect a passage, Paper Lab looks for an active task or a validated result in this project's local history. A match avoids another request. Matching considers the source file and location or PDF version and page, the passage, language, provider, model, translation mode and applicable port. **Quick** mode for GPT and Codex can preview PDF and plain-text translations while they are generated. These interim previews stay in memory. Wait for validation before copying or replacing. LaTeX results appear after protected equations, citations and other placeholders are restored and checked. Closing the translation window leaves the task running. Choose **Stop translation** to cancel.

The local project record keeps the original text, translation, target language, task status and model source. Open **More actions → Translation history** in the top right, or search for “Translation history” with `Ctrl+K`. PDF translations are read-only and can be copied. Replacing LaTeX text requires a saved, unchanged source file, the same choice of main document and your confirmation of **Replace selection**. Paper Lab backs up the file first. You can undo the replacement.

### Local storage and recovery

The Windows release stores data in `%APPDATA%\Paper Lab Desktop\local`. Development builds use `.work/desktop` in the repository. Paths below are relative to that directory. Paper Lab adds no separate encryption to these files. Consider shared accounts, cloud sync and system backups.

| Location | Possible contents |
| --- | --- |
| `recent.json` | Recent project names, absolute paths and IDs |
| `connection-default.json` | Selecting **Use this connection for new projects** and saving stores the provider, model ID and applicable port or reasoning effort. Only new or previously unopened projects inherit the connection. Project guides and data permissions stay with the original project |
| `projects/<id>/` | Settings, prompts, selections, suggestions, review and translation history in `review.json`, screenshots in `images/`, unsaved drafts in `recovery.json` and backups in `backups/`. Damaged records may be preserved in files named with `corrupt` |
| `build/<id>/` | Source copies, unsaved edits, assets, PDFs, logs and source mappings |
| `samples/`, `sessions/`, `texcache-v33/` | Editable examples, temporary CLI task files and TeX resources. Task directories are normally removed but may remain after an interruption |

The Windows release also stores language, appearance and any separate translation provider ID for each project in `localStorage` under `%APPDATA%\Paper Lab Desktop`. Choosing a translation provider leaves revision and proofreading settings unchanged. The project stores passages and translations in `review.json`.

Paper Lab backs up affected files before saving source, applying a suggestion or undoing it. **Keep draft and quit** stores unsaved edits locally. When you reopen the project, recovery returns matching drafts to the editor and backs up conflicts with changed or missing originals. Declining recovery also backs up the pending drafts. Use **Ctrl+S** for important edits and keep a separate backup of the entire project.

### Removing history and clearing data

To use the review tool for translation again, choose **Review tool** in the translation window. To clear the default for new projects, quit Paper Lab and move `connection-default.json` out of the data directory. Leaving the box unchecked when saving preserves any previous default. Existing projects and external client sign-ins are unaffected.

1. On the welcome screen, click **×** next to a **Recent projects** entry to remove the listing. Local project data, including translation history, stays on this device. Reopening the project adds the listing again. Archiving a task also keeps its history.
2. For one project, use **Show source backups** to identify the ID in `projects/<id>/backups/`. Save any drafts and backups you need, remove the recent entry and quit completely. Move aside only the matching `projects/<id>/` and `build/<id>/` folders. Delete those copies only after checking that you no longer need them.
3. To reset all local project data, save edited examples, drafts and backups elsewhere first. Quit and rename the data directory above. To reset language and theme as well in the Windows release, rename `%APPDATA%\Paper Lab Desktop` instead. Verify that your source projects and exports are intact before deleting the old directory. Leave `%APPDATA%` itself, the repository and your manuscript folders in place. Manage external tool records, synced copies and exports separately.

**When reporting a problem**, use synthetic examples where possible. Share the version, reproduction steps and only the necessary error lines. Redact account details, paths, tokens, author identities and unpublished content. Avoid posting full logs, review histories or data directories.
