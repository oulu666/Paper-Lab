# Paper Lab 1.3.0 for Windows

Paper Lab puts your LaTeX source, compiled PDF and review suggestions in the same window. You can edit, compile, run local checks and export a PDF without a model account.

## Start with the example

1. Download the Windows x64 executable or the portable ZIP from the [Paper Lab 1.3.0 release](https://github.com/oulu666/Paper-Lab/releases/tag/v1.3.0). The binaries are unsigned. Verify the download against `SHA256SUMS.txt`. If you choose the ZIP, extract the entire folder before starting `Paper Lab.exe`.
2. Select English and your preferred appearance in the top right of the start page. Click the example paper. Its three pages contain synthetic data and deliberate editing exercises.
3. Compare the 84.6% in the abstract with the 86.4% in the last row of Table 1. Double-click the text in the PDF to jump to the source. Confirm the intended value in the underlying table before editing.
4. Press `Ctrl+2` to see both views. Pause after typing to update the preview. Press `Ctrl+S` to save the source and `Ctrl+Shift+E` to export the compiled PDF.

## Open your paper

Use `Ctrl+O` for a project folder or choose **Open .tex file**. If the main file lives in a subfolder and needs files above it, open the project root first, then select the main file in **Project settings**. Press `Ctrl+N` for a new English or Chinese article.

Open trusted projects only. Opening a folder can start a build immediately. Keep unrelated documents and credentials outside that folder. The editor expects UTF-8. Large files and files in other encodings may appear as read-only. Review skipped files in project settings.

The bundled Tectonic engine can build the example and templates offline. Additional classes, fonts or packages may be needed for other documents. Include the project's local resources, opt into package downloads or select an installed XeLaTeX, LuaLaTeX or pdfLaTeX engine. If a build fails, select its status in the bottom bar and start with the first diagnostic. The previous PDF stays visible while the failed build blocks export.

PDF navigation relies on compiler positions. A complex equation or figure may map to a nearby line. Select the source directly if a region is ambiguous. Reference numbers in suggestions come from a successful build. For an unresolved number, check that the correct main file includes a matching, unique `\label{...}` for each `\ref{...}` and compile again.

## Work with suggestions

The **Run local checks** action covers compilation, overflow, terminology and citation keys. It does not generate model suggestions or authenticate research results.

- To use GPT, install the Codex CLI on this computer, sign in with `codex login`, then check the tool status in **Models and privacy**. The default GPT request specifies `gpt-6.3-astra`. Access depends on your account. You can specify an available GPT model or select Codex with a blank model field to use its configured default. Antigravity and a local Ollama service are optional.
- **Revise** works on the whole manuscript, selected source, selected PDF text or a PDF region. For a chart, hold Shift and drag. Give a specific instruction, such as “Check subject–verb agreement. Preserve quantities and LaTeX commands.”
- **Proofread** lets you choose data consistency, reasoning, references, writing and terms, layout or anonymity. You can adjust the guides, reviewer profile and glossary. Each check submits a separate job.
- Inspect the file list before confirming a remote revision or proofreading request. It can include unsaved source, excerpts from attached references, prior messages and PDF text. CSV / TSV excerpts are off by default. PDF selection images for revisions are on by default and can contain nearby text. Account usage and provider terms apply. See the accompanying privacy guide for details.
- In **Review**, compare each old and proposed passage and check the supporting evidence. Suggestions can be edited, accepted or dismissed. On the task, distinguish the model reported by the tool from a requested model. A failed model call will display an error.

## Translate a selection

1. Select one continuous passage in the LaTeX editor and click **Translate** or press `Ctrl+Shift+T`. In the PDF, select text and click **Translate** on the floating toolbar. Regions drawn with Shift+drag are for revisions only. The limit is 6,000 UTF-16 code units per selection.
2. Check the source and target language in the preview. When Paper Lab detects Chinese prose, it defaults to English. Otherwise it defaults to Simplified Chinese. You can choose Simplified Chinese, English, Japanese, Korean, French, German or Spanish.
3. Click **Translate** in the preview to send the selected text and target language to the current model. The default is GPT through the local Codex CLI. Paper Lab protects complete LaTeX equations, citations and similar structures with placeholders. It excludes screenshots, other manuscript content, history and attachments.
4. You can copy any translation. PDF translations are read-only. To update LaTeX, save the file and make sure its contents and the main document are unchanged. Choose **Replace selection** and confirm. Paper Lab backs up the file first. You can undo the replacement. If the source changed or the selection cuts through an equation or citation, select the complete sentence and translate again.

Open **More actions → Translation history** in the top right, or press `Ctrl+K` and search for “Translation history”. Each project keeps the original text, translation, target language, task status and model source on this device.

## Protect your work

Applying or reverting a suggestion writes to the source after a backup. Save any pending edits to the affected file first. A moved, ambiguous or externally edited passage needs a fresh review. Use History to undo accepted edits or restore dismissed suggestions.

A local draft is saved after a pause in typing. On reopening, choose **Restore to editor** to inspect it before saving. If the original changed, the draft is copied to the backups folder separately. **Keep backups only** preserves draft copies while loading the original files. Press `Ctrl+K` and search for “backups”. Keep an independent backup before moving computers or clearing application data.

To remove an entry from the start page, click × next to the project. This changes the recent list only. Project history and drafts remain in `%APPDATA%\Paper Lab Desktop\local`.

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
