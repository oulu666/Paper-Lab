# Paper Lab

**在同一个窗口里写 LaTeX、看 PDF、翻译选中段落、逐条核对修改建议。**

[下载 Windows x64 单文件版](https://github.com/oulu666/Paper-Lab/releases/download/v1.4.0/Paper-Lab-1.4.0-Windows-x64.exe) · [便携 ZIP](https://github.com/oulu666/Paper-Lab/releases/download/v1.4.0/PaperLab-Windows-x64.zip) · [校验值](https://github.com/oulu666/Paper-Lab/releases/download/v1.4.0/SHA256SUMS.txt) · [中文手册](使用说明.md) · [English guide](docs/GUIDE.en.md)

![Paper Lab 中的中文练习。左侧是章节，中间是 PDF，右侧是 GPT 核对分组数据后返回的真实建议与差异。](docs/assets/review.png)

上图使用仓库内的[中文练习稿](examples-zh/main.tex)。两组分别答对 36/40 和 12/20 道题。按组平均得到 75%，按题平均得到 48/60，也就是 80%。GPT 通过 Codex 返回了图中这条建议。你可以先在右侧核对计算过程和源码位置，再选择接受、编辑或忽略。

## 三步上手

1. 下载上方单文件版并双击，或完整解压 ZIP 后运行其中的 `Paper Lab.exe`。首次启动会展开本机资源。发行文件尚未签名，建议核对 [SHA-256](https://github.com/oulu666/Paper-Lab/releases/download/v1.4.0/SHA256SUMS.txt)。
2. 点击示例论文，或按 `Ctrl+O` 选择已有 LaTeX 项目根目录。按 `Ctrl+N` 可创建中文或英文模板。请只打开可信的项目。
3. 双击 PDF 定位到源码，按 `Ctrl+2` 分栏。停止输入后预览会更新。按 `Ctrl+S` 保存文件，按 `Ctrl+Shift+E` 导出当前 PDF。找不到入口时按 `Ctrl+K` 搜索命令或文件。

**离线可用。** 写作、编译、体检和导出都可以在本机进行。内置 Tectonic 和两个模板所需的 TeX 资源。特殊期刊模板可能需要额外的宏包、字体或外部 TeX 环境。

<details>
<summary>查看开始页和本机文稿体检</summary>

![首次打开 Paper Lab 的开始页，支持文件夹、主文档、新建项目和示例](docs/assets/start.png)

![示例 PDF 的编译、溢出、术语与引用检查](docs/assets/checks.png)

</details>

## 连接本机已有的工具

首页点 **模型连接**。已打开论文时，按 `Ctrl+,` 进入 **模型与隐私**。选中工具后点 **用样文测试**。测试只发送程序内置短句，可能消耗账号额度。成功后勾选 **将此连接用于新项目** 再保存，即可沿用到新建或首次打开的项目。已有项目继续使用各自的设置。

| 你已有的工具 | 如何接入 |
| --- | --- |
| GPT 或 Codex | 在本机 Codex 登录。Paper Lab 会查找命令行和 Windows 桌面版中可用的命令行入口。选 GPT 可指定模型，选 Codex 并留空 ID 沿用客户端默认值。 |
| DeepSeek Harness | 安装并登录桌面端或配置可用的 `dsh`。默认请求 `deepseek-flash`，使用 Harness 账号。 |
| Ollama | 启动服务，刷新并选择已安装的本机模型。 |
| LM Studio 或本机兼容接口 | 加载对话模型并启动服务。默认地址为 `http://127.0.0.1:1234/v1`，端口可换。需要支持免密钥的 Chat Completions 和 JSON Schema。 |
| Antigravity | 安装并登录 `agy`，刷新检测后用样文测试。 |

[安装和排错步骤](使用说明.md#首次连接模型)中列出了各工具的具体要求。设置页也可以直接打开对应的官方安装页。只需配置要用的工具，不需要给 Paper Lab 单独安装 Node.js，也不用在里面填写账号密钥。

![模型连接面板。选择 DeepSeek Harness 后，可测试内置短句并将连接用于新项目。](docs/assets/connections.png)

## 选区翻译

在源码或 PDF 里选中一段文字，点击 **翻译** 或按 `Ctrl+Shift+T`。核对原文与目标语言，点 **开始翻译**。支持简体中文、英语、日语、韩语、法语、德语和西班牙语。

![英译中示例，原文和译文并排显示，百分数、公式和引用保持一致](docs/assets/translation.png)

- 可以保留 GPT 修订，在翻译窗口单独选择 DeepSeek Harness 或本机模型。选项按项目记住，切换本身不发送文字。
- 在可识别的双栏 PDF 上按栏选择，避开连续页边行号。PDF 译文可复制。源码译文通过保护检查并由你确认后，才会备份并写回原选区，支持撤销。
- GPT 和 Codex 提供快速模式。兼容的客户端可以边翻译边预览普通文本。受保护的 LaTeX 要等校验完成。重复选择时，符合文稿、选区、语言、工具与模型等条件的已有译文可以直接复用。
- 只发送选文和翻译指令，无截图、相邻段落或历史。通过 **更多操作 → 翻译记录** 查看以前的译文。

## 选择如何审阅

| 你想做什么 | 从哪里开始 |
| --- | --- |
| 只改一句话 | 选中源码或 PDF 文字，进入修订并写下要求。按住 Shift 拖动可框选公式和图表。 |
| 系统检查整篇论文 | 在校对中按需选择数据、逻辑、引用、术语、排版和双盲检查。可修改指南、术语表与审阅视角。 |
| 核对一条建议 | 查看模型来源、理由、证据和修改前后对比。点击行号或 PDF 定位。合入时先备份，可从历史中撤销。 |
| 保留未完成的工作 | 草稿自动备份到本机。重新打开时可恢复到编辑器，遇到磁盘冲突会另存副本。 |
| 没有模型账号 | 选择本机文稿体检，检查编译、溢出、术语和引用键。也可以直接编辑与导出。 |

### 模型和隐私

- 默认通过本机已登录的 Codex CLI 请求 GPT，默认模型 ID 为 `gpt-6.3-astra`。请使用自己的账号。可在设置中更换为可用的 GPT 模型，或选择 Codex 的默认模型。本机客户端或服务可能将内容发送到云端。使用 GPT 无需 Ollama。
- 打开论文不会自动发起模型审阅。提交远程任务前请查看发送范围和预计请求次数。可能涉及未保存的源码、参考材料、上轮要求、PDF 摘录或选区截图。数据表摘录默认关闭，PDF 选区截图默认开启，可自行调整。
- 修改建议来自选定的模型。模型不可用时会显示原因。建议可能有误，接受前务必核对原文、数字和证据。请参阅[隐私及本机数据说明](docs/PRIVACY.md)。

## 测试和性能

1.4.0 的 Windows 发行包通过了 306 项自动化测试。在同一份双栏 PDF 上，16 项选区测试从 1.3.0 的 4 项通过提高到 16 项全部通过。用 GPT 翻译同一段 606 字符英文，每版各请求三次，完成耗时中位数由 26.66 秒降至 15.85 秒，新版在 9.68 秒时已显示首段预览（中位数）。模型负载和网络会影响速度。详见[逐轮读数](docs/performance/translation-1.4.0.json)和[测试报告](测试报告.md)。

下表记录 1.1.3 和 1.2.0 在同一台 Windows x64 电脑上的性能对照，使用合成论文与独立测试目录。各项耗时为多轮中位数。

| 操作 | 1.1.3 | 1.2.0 | 加速比 |
| --- | ---: | ---: | ---: |
| 1,200 条建议首次显示列表 | 823 ms | 48 ms | 17.1× |
| 300 条建议重新定位并计算行号 | 463.61 ms | 3.52 ms | 131.6× |
| 36 页未改动稿件的缓存编译 | 152.42 ms | 6.06 ms | 25.2× |
| 全新测试目录首次编译 | 10.26 s | 2.25 s | 4.6× |
| 修改正文后重新排版 | 2.04 s | 1.95 s | 1.05× |

每一行衡量的操作不同。重新定位只测内存计算，编译时间不包括窗口绘制，远程模型耗时另计。详见[测试报告](测试报告.md)、[逐轮数据](docs/performance)和[构建说明](docs/BUILD.md)。

## English

**Paper Lab is a Windows x64 workspace for LaTeX writing, PDF preview and review.** Open a trusted project, try the example or create a new manuscript. Local editing, compilation, preflight checks and PDF export work without an AI account.

From **Connect a model**, test a built-in sentence without sharing your paper. Choose GPT through Codex, Codex defaults, DeepSeek Harness, Ollama, a local OpenAI-compatible server or Antigravity. You can save the connection for new projects and choose a separate provider for translation.

Remote suggestions are opt-in. The default route uses Codex on your computer. Check the material to be sent, compare each suggestion with the original and decide what to apply. Keep independent backups of your work.

Select text in the source editor or PDF and press `Ctrl+Shift+T`. Pick a target language and click **Translate**. Compare and copy the result, or confirm a backed-up replacement in the editor. PDF translations are read-only. Find previous results under **More actions → Translation history**.

[Windows release](https://github.com/oulu666/Paper-Lab/releases/tag/v1.4.0) · [User guide](docs/GUIDE.en.md) · [Privacy](docs/PRIVACY.md#english) · [Build and test](docs/BUILD.md#english)

![Dark mode with PDF, source editor and local checks](docs/assets/workspace-en.png)

## 版权 / Copyright

© 2026 oulu666. All rights reserved.

本项目公开源码，暂未授予开源许可。第三方组件适用各自的许可证。相关声明见 [licenses](licenses) 和 Windows 发行包中的 `Third-party` 目录。

Paper Lab source is publicly visible. No open-source license is granted for Paper Lab. Third-party components retain their respective licenses.
