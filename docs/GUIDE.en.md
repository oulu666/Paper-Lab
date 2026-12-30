# Paper Lab 1.4.0 for Windows

Paper Lab puts your LaTeX source, compiled PDF and review suggestions in one window. The Windows x64 download includes the app runtime, Tectonic and a set of TeX packages. You can edit, compile, run local checks and export a PDF without installing Node.js or signing in to a model.

## Start with the example

1. Download the Windows x64 executable or portable ZIP from the [Paper Lab 1.4.0 release](https://github.com/oulu666/Paper-Lab/releases/tag/v1.4.0). The binaries are unsigned. Verify the download against `SHA256SUMS.txt`. Double-click the executable, or extract the entire ZIP and run `Paper Lab.exe`.
2. Select English and your preferred appearance in the top right of the start page. Click **Open example project**. Its three pages contain synthetic data and deliberate editing exercises.
3. Compare the 84.6% in the abstract with the 86.4% in the last row of Table 1. Double-click the text in the PDF to jump to the source. Confirm the intended value in the underlying table before editing.
4. Press `Ctrl+2` to see both views. Pause after typing to update the preview. Press `Ctrl+S` to save the source and `Ctrl+Shift+E` to export the compiled PDF.

## Connect a model

Choose **Connect a model** on the start page or **Project settings → Models & privacy** (`Ctrl+,`). Select a service and click its **setup** link to open the official installation page in your browser. After installation or sign-in, click **Refresh**. Paper Lab checks for tools, sign-in status or model lists without sending your manuscript. A detected tool may still need authorization. Enter model IDs only. Keep keys and passwords in the provider's own client.

| Tool | Setup |
| --- | --- |
| **GPT** | Paper Lab looks for a local Codex CLI, including one bundled with Codex for Windows. If needed, install the CLI, run `codex login` in PowerShell and check `codex login status`. The ChatGPT desktop app may use a separate sign-in. GPT requests `gpt-6.3-astra` by default. Enter another GPT model ID if your account requires it. |
| **Codex** | Uses the same sign-in. Leave the model ID blank to follow the CLI's configured default. |
| **DeepSeek Harness** | Install the client with its `dsh` command and sign in to DeepSeek Harness. Paper Lab calls the account provider through the local CLI. A blank ID selects `deepseek-flash`. Test the connection to verify CLI access. |
| **Ollama** | Start Ollama with a local chat model installed. Run `ollama list` to check its exact name, refresh and select the model. An empty ID uses the first available model. |
| **LM Studio / Local API** | Load a chat model and start an OpenAI-compatible server on `127.0.0.1`. Set **Local port** (default `1234`, range `1024–65535`), then click **Check port**. Pick a detected model or type its ID. |
| **Antigravity** | Install the `agy` CLI, sign in and refresh. |

For **LM Studio / Local API**, the default base URL is `http://127.0.0.1:1234/v1`. The service must accept `POST /v1/chat/completions` with a JSON Schema response format and no API key. If `GET /v1/models` is unavailable, enter the exact model ID. With no ID, Paper Lab uses the first eligible model from that list. Verify the service's routing before submitting private work. A local client or server can forward content to the cloud.

1. Click **Test with sample** to translate “The sample contains 12 sentences.” into Chinese. This optional test may use account quota. It checks for Chinese text and the number 12. It creates no translation history entry. **Cancel test** stops waiting for the result.
2. Choose **Use this connection for new projects** if you want the selected connection to apply when creating or opening a project for the first time. This is useful when setting up from the example. Previously configured projects keep their settings.
3. Click **Save settings**. Leaving the box unchecked saves just the current project and preserves any previous default for new projects.

## Open your paper

Use `Ctrl+O` for a project folder or choose **Open .tex file**. If the main file lives in a subfolder and needs files above it, open the project root first, then select the main file in **Project settings**. Press `Ctrl+N` for a new English or Chinese article.

Open trusted projects only. Opening a folder can start a build immediately. Keep unrelated documents and credentials outside that folder. The editor expects UTF-8. Large files and files in other encodings may appear as read-only. Review skipped files in project settings.

The bundled Tectonic engine can build the example and templates offline. Additional classes, fonts or packages may be needed for other documents. Include the project's local resources, opt into package downloads or select an installed XeLaTeX, LuaLaTeX or pdfLaTeX engine. If a build fails, select its status in the bottom bar and start with the first diagnostic. The previous PDF stays visible while the failed build blocks export.

PDF navigation relies on compiler positions. A complex equation or figure may map to a nearby line. Select the source directly if a region is ambiguous. Reference numbers in suggestions come from a successful build. For an unresolved number, check that the correct main file includes a matching, unique `\label{...}` for each `\ref{...}` and compile again.

## Work with suggestions

The **Run local checks** action covers compilation, overflow, terminology and citation keys. It does not generate model suggestions or authenticate research results.

- **Revise** works on the whole manuscript, selected source, selected PDF text or a PDF region. For a chart, hold Shift and drag. Give a specific instruction, such as “Check subject–verb agreement. Preserve quantities and LaTeX commands.”
- **Proofread** lets you choose data consistency, reasoning, references, writing and terms, layout or anonymity. You can adjust the guides, reviewer profile and glossary. Each check submits a separate job.
- Check **View files in scope** before submission. Requests can include unsaved source, excerpts from attached references, prior messages and PDF text. CSV / TSV excerpts are off by default. Selection screenshots for PDF revisions are on by default and can include nearby text. DeepSeek Harness and LM Studio / Local API receive text only. Check the provider's terms and the accompanying privacy guide.
- In **Review**, compare each old and proposed passage and check the supporting evidence. Suggestions can be edited, accepted or dismissed. On the task, distinguish the model reported by the tool from a requested model. A failed model call will display an error.

## Translate a selection

1. Drag across one passage in the source editor or PDF and choose **Translate** or press `Ctrl+Shift+T`. The limit is 6,000 UTF-16 code units. Shift+drag draws a region for revisions. On two-column PDFs, start inside the desired column. Paper Lab uses page layout to separate margin line numbers from the text. Check **Original** for extra text or missing numbers, especially in tables. Select the source if needed.
2. Check the language and translation provider. Detected Chinese prose defaults to English. Other text defaults to Simplified Chinese. Japanese, Korean, French, German and Spanish are also available. You can choose DeepSeek Harness for translation while keeping GPT for revisions. Paper Lab remembers the translation tool for this project. Choose the **Review tool** option to follow the current review tool again.
3. Click **Translate** inside the preview to send the passage and target language. Changing tools or languages alone sends no passage. Translation excludes screenshots, other manuscript content, history and attachments. Complete LaTeX equations, citations and other protected structures are represented by placeholders.
4. For GPT and Codex, **Quick** uses low reasoning effort and leaves review settings unchanged. **Project settings** uses the project's reasoning effort. With compatible Codex versions, PDF and plain-text translations can appear as they are generated. Wait for validation before copying or replacing. LaTeX source results appear after the protected structures are checked.
5. Closing the window lets translation continue. Use **Stop translation** to cancel. Reopening a matching selection can show the existing task or a checked result from the same project's history. **Translate again** submits a fresh request. Changes to the source file, PDF, language, model, mode or local port can prevent reuse.
6. Copy the final translation or, for editable source, save the file and choose **Replace selection → Confirm replacement**. Paper Lab checks the source file and main document, then backs up the file before applying the change. Use **Undo replacement** to revert it. PDF translations are read-only. If the selection crosses protected markup, try a complete sentence in the source.

Open **More actions → Translation history** in the top right, or press `Ctrl+K` and search for “Translation history”. Each project keeps the original text, translation, target language, task status and model source on this device.

## Protect your work

Applying or reverting a suggestion writes to the source after a backup. Save any pending edits to the affected file first. A moved, ambiguous or externally edited passage needs a fresh review. Use History to undo accepted edits or restore dismissed suggestions.

A local draft is saved after a pause in typing. On reopening, choose **Restore to editor** to inspect it before saving. If the original changed, the draft is copied to the backups folder separately. **Keep backups only** preserves draft copies while loading the original files. Press `Ctrl+K` and search for “backups”. Keep an independent backup before moving computers or clearing application data.

To remove an entry from the start page, click × next to the project. This changes the recent list only. Project history and drafts remain in `%APPDATA%\Paper Lab Desktop\local`. To reset the connection for future projects, quit Paper Lab and move `connection-default.json` out of that directory. Existing projects keep their settings. See `PRIVACY.md` for project cleanup and the separate translation preference.

## Shortcuts

| Action | Keyboard |
| --- | --- |
| Commands or files | Ctrl+K |
| New / open | Ctrl+N / Ctrl+O |
| Save / recompile | Ctrl+S / Ctrl+B |
| PDF / split / source | Ctrl+1 / Ctrl+2 / Ctrl+3 |
| Find / go to source line | Ctrl+F / Ctrl+G |
| Locate in PDF from the editor | Ctrl+Enter |
| Preview a translation of selected source or PDF text | Ctrl+Shift+T |
| Send from the revision box | Ctrl+Enter |
| Select a PDF region | Shift+drag |
| Export PDF | Ctrl+Shift+E |
| Project settings / help | Ctrl+, / F1 |

© 2026 oulu666. All rights reserved. No open-source license is granted for Paper Lab. Third-party components retain their own licenses.
