import {test} from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import {pathToFileURL} from 'node:url'
import {build} from 'esbuild'
import katex from 'katex'
import {loadModule,create,dataDir,readPDF} from './support.mjs'
const {compiledNotation,referenceText,projectMacros,printableMath}=await loadModule('core/notation.mjs')
const {readingParts,hasNotation,guideLines}=await loadModule('core/readable.mjs')
const raw=String.raw
const files={
 'main.tex':raw`\input{defs}
% \newcommand{\ignore}{0}
\begin{verbatim}\newcommand{\fake}{1}\end{verbatim}
\begin{document}Test\end{document}`,
 'defs.tex':raw`\newcommand{\Mean}[1]{\mathbb{E}\left[#1\right]}
\newcommand{\offset}[2][2]{#2_{#1}}
\newcommand{\sys}{\textsc{Sample}}
\def\sq#1{#1^2}
\DeclareMathOperator*{\Maxima}{max}
\newcommand{\wrapped}{\ensuremath{\Mean{X}}}`,
 'unused.tex':raw`\newcommand{\wrong}{\rho}`
}
const aux=raw`\newlabel{tab:main}{{23}{14}{Some {caption}}{table.23}{}}
\newlabel{eq:first}{{2.1}{5}{}{}{}}
\newlabel{fig:x}{{A.3}{vi}}
\bibcite{sample}{{9}{2024}{{Li et~al.}}{{Li and Wang}}}
\bibcite{num}{5}`
const defs=projectMacros(files,'main.tex'),numbers=compiledNotation(aux)
const parts=(s,ctx={defs,numbers})=>readingParts(s,ctx)
const all=ps=>ps.flatMap(p=>[p,...(p.children?all(p.children):[])])
const ofKind=(s,key)=>all(parts(s)).filter(p=>p.kind===key)
const equations=s=>ofKind(s,'math')
function renderAll(s){
 const list=equations(s)
 for(const item of list){
  const html=katex.renderToString(item.tex,{displayMode:item.block,trust:false,strict:'ignore',maxExpand:240,maxSize:32,throwOnError:true})
  assert.match(html,/class="katex"/)
  assert.doesNotMatch(html,/class="katex-error"/)
 }
 return list
}
test('71 · Read the compiled label, page and citation numbers, preserving the source keys',()=>{
 assert.deepEqual(numbers.labels['tab:main'],{number:'23',page:'14'})
 assert.equal(referenceText('pageref','fig:x',numbers),'vi')
 assert.equal(referenceText('eqref','eq:first',numbers),'(2.1)')
 assert.equal(referenceText('autoref','tab:main',numbers),'表 23')
 assert.equal(referenceText('citep','sample',numbers),'(Li et al., 2024)')
 assert.equal(referenceText('citet','sample',numbers),'Li et al. (2024)')
 assert.equal(referenceText('cite','num',numbers),'[5]')
 assert.equal(referenceText('ref','tab:main,tab:absent',numbers),null)
 assert.equal(referenceText('ref','constructor',numbers),null)
 assert.deepEqual(ofKind(raw`Table~\ref{tab:main} 与式~\eqref{eq:first}`,'ref').map(p=>p.text),['23','(2.1)'])
})

test('72 · Undefined, duplicate, malformed and stale labels are never guessed',()=>{
 const n=compiledNotation(aux+raw`
\newlabel{tab:main}{{24}{17}}
\newlabel{tab:invalid}{{??}{8}}
\newlabel{tab:broken}{{\something{a}}{4}}
\newlabel{tab:no}{{17}{4}}
\newlabel{tab:a@cref}{{18}{4}}
\newlabel{tab:truncated}{{42}`,"LaTeX Warning: Reference 'tab:no' on page 1 undefined on input line 12.")
 for(const key of ['tab:main','tab:invalid','tab:broken','tab:no','tab:a@cref','tab:truncated'])assert.equal(referenceText('ref',key,n),null,key)
 const old=raw`Table~\ref{tab:main}`
 assert.equal(parts(old,{defs}).some(p=>p.kind==='ref'),false)
 assert.equal(parts(old,{defs}).at(-1).text,'tab:main')
})
test('73 · Unresolved placeholders stay distinct from real numbers, IDs and conversational punctuation',()=>{
 const s=raw`Table ??、表 ~??、Fig. ??、Eq. (??)、\ref{tab:missing}；Table 8，OK??；tab:main。`
 const missing=ofKind(s,'missing')
 assert.deepEqual(missing.map(p=>p.text),['表号未解析','表号未解析','图号未解析','公式编号未解析','未解析 · tab:missing'])
 assert.equal(missing.at(-1).source,raw`\ref{tab:missing}`)
 assert.ok(parts(s).some(p=>p.text?.includes('Table 8，OK??')))
 assert.ok(parts(s).some(p=>p.text==='tab:main'&&p.source.includes('23')))
 assert.equal(ofKind('$'+'5 and '+'$'+'10','math').length,0)
})
test('74 · Commands are isolated per active project, with arguments, defaults, operators and nested macros',()=>{
 assert.equal(defs.size,6)
 for(const name of ['ignore','wrong','fake'])assert.equal(defs.has(name),false)
 assert.equal(printableMath(raw`\offset{x}+\offset[4]{y}+\sq z`,defs),'x_{2}+y_{4}+z^2')
 assert.equal(printableMath(raw`\wrapped`,defs),raw`{\mathbb{E}\left[X\right]}`)
 assert.equal(renderAll(raw`$\Mean{\alpha}$ 与 $\Maxima_i\offset{a}$ 和 \wrapped`).length,3)
 assert.equal(ofKind(raw`\sys{}`,'smallcaps').length,1)
 const other=projectMacros({'main.tex':raw`\newcommand{\wrapped}{Y}`},'main.tex')
 assert.equal(printableMath(raw`\wrapped`,other),'Y')
 assert.equal(other.has('offset'),false)
})
test('75 · Inline, block, parenthesized, bracketed and multiline TeX all render offline',()=>{
 const s=raw`中文 $a_i^2$，\(\beta\)，$$\frac{1}{n}\sum_{i=1}^n x_i$$
\[\sqrt{x^2+y^2}\]
\begin{align*}
x&=\alpha+\beta\\
y&\leq\sqrt{z}\notag
\end{align*}
\begin{equation}\label{eq:z}\text{误差}\leq 1\end{equation}`
 assert.deepEqual(renderAll(s).map(p=>p.block),[false,false,true,true,true,true])
 assert.equal(hasNotation(s),true)
 assert.equal(hasNotation('Plain English，中文。'),false)
})
test('76 · TeX typography, currency and identifiers survive mixed Chinese and English',()=>{
 const s=raw`准确率为 95\%，A\&B 和 \#1，费用 \$7。 \textbf{比较 $D_J$} 与 \emph{英文}。\texttt{model\_id}，notes_v2.tex，tab:foo_bar。`
 const flat=all(parts(s)),surface=flat.map(p=>p.text||'').join('')
 assert.match(surface,/95%，A&B 和 #1，费用 \$7/)
 assert.match(surface,/model_id，notes_v2.tex，tab:foo_bar/)
 assert.equal(flat.filter(p=>p.kind==='strong'||p.kind==='em').length,2)
 assert.deepEqual(renderAll(s).map(p=>p.tex),['D_J'])
 assert.equal(renderAll(raw`比较 \lambda_2、x_i、\frac{p_i}{q_j}、\mathbb{R} 与 \geq 0。`).length,5)
})
test('77 · A malformed or untrusted snippet cannot run commands or prevent neighboring formulas from displaying',()=>{
 const restricted=[raw`\input{local}`,raw`\href{https://example.invalid}{link}`,raw`\htmlStyle{color:red}{x}`,raw`\includegraphics{file}`,raw`\def\a{X}\a`]
 for(const cmd of restricted)assert.equal(printableMath(cmd,defs),null)
 assert.equal(renderAll(raw`$x$ 和 $\href{x}{y}$ 与 $z$，后面还有未闭合的 $x`).length,2)
 const recursive=projectMacros({'a.tex':raw`\newcommand{\aaX}{\bbX}\newcommand{\bbX}{\aaX}\def\echo#1{#1#1}\def\danger{\input{file}}`},'a.tex')
 assert.equal(printableMath(raw`\aaX`,recursive),null)
 assert.equal(recursive.has('danger'),false)
 assert.equal(printableMath('x'.repeat(19000)),null)
 assert.equal(readingParts('x'.repeat(60001))[0].kind,'literal')
})
test('78 · Rendered equation references use known numbers only, and unknown labels stay recognizable',()=>{
 assert.equal(printableMath(raw`x+\eqref{eq:first}\label{eq:copy}`,defs,numbers.labels),'x+(2.1)')
 assert.match(printableMath(raw`x+\ref{tab:missing}`,defs,numbers.labels),/编号待解析/)
 const literal=String.fromCharCode(96)+'notes_v2.tex'+String.fromCharCode(96)
 assert.equal(parts(literal)[0].text,'notes_v2.tex')
 assert.equal(renderAll(raw`\begin{cases}1 & x>0 \\ 0 & x\leq0\end{cases}`).length,1)
})
let component
async function getComponent(){
 if(component)return component
 const outfile=path.join(dataDir(),'reading-test.mjs')
 await build({stdin:{resolveDir:path.resolve('ui'),loader:'tsx',contents:`
    import {renderToStaticMarkup} from 'react-dom/server'
    import {MathProvider,MathText,LiveFormula,FormulaToggle} from './MathText'
    import {Diff} from './shared'
    export function render(files,numbers,text,mode='read'){
      return renderToStaticMarkup(<MathProvider files={files} entry="main.tex" numbers={numbers}>
       {mode==='edit'?<LiveFormula text={text}/>:mode==='compare'?<Diff item={{oldText:text,newText:'$x^2$'}}/>:mode==='note'?<Diff item={{oldText:text,newText:null}}/>:<><FormulaToggle/><MathText text={text} compact={mode==='compact'}/></>}
      </MathProvider>)
    }
   `},jsx:'automatic',bundle:true,format:'esm',platform:'node',packages:'external',outfile})
 component=await import(pathToFileURL(outfile).href)
 return component
}
test('79 · Render real reading, compact title, live preview, reference and editable diff components',async()=>{
 const {render}=await getComponent()
 const q=raw`文字 $\Mean{Y}$，Table~\ref{tab:main}，Table ??`
 const html=render(files,numbers,q)
 assert.match(html,/class="katex"/);assert.match(html,/class="pl-ref"[^>]*>23</)
 assert.match(html,/表号未解析/);assert.match(html,/看源码/)
 assert.match(html,/aria-label="放大公式 /)
 assert.doesNotMatch(render(files,numbers,q,'compact'),/aria-label="放大公式 /)
 assert.match(render(files,numbers,q,'edit'),/排版预览/)
 const compare=render(files,numbers,q,'compare')
 assert.match(compare,/class="minus"/);assert.match(compare,/class="plus"/)
 assert.equal((compare.match(/class="katex"/g)||[]).length,2)
 const note=render(files,numbers,q,'note')
 assert.match(note,/pl-excerpt/);assert.doesNotMatch(note,/class="minus"/)
})
test('80 · Invalid TeX and HTML-like text stay inert, with readable original content and no error banner',async()=>{
 const {render}=await getComponent()
 const html=render(files,numbers,raw`<img src='invalid'> $\unknownXYZ{x}$ $\href{https://example.invalid}{x}$ $z$`)
 assert.match(html,/&lt;img/);assert.match(html,/pl-unparsed/);assert.match(html,/unknownXYZ/)
 assert.doesNotMatch(html,/<(?:img|iframe|script|object|a)\b|katex-error|#cc0000/i)
 assert.equal((html.match(/class="katex"/g)||[]).length,1)
})
test('81 · Offline compiler, cache and new drafts distinguish missing and restored table numbers without modifying disk source',async()=>{
 const w=create(),p=w.create(w.data,'Reference test','en')
 const src=raw`\documentclass{article}
\begin{document}
First Table~\ref{tab:a}, second Table~\ref{tab:b}.
\begin{table}[ht]\caption{First}\label{tab:a}A\end{table}
% second here
\end{document}`
 w.save({'main.tex':src})
 const first=await w.compile()
 assert.ok(first.ok,first.log?.slice(-600))
 assert.equal(first.notation.labels['tab:a'].number,'1')
 assert.equal(first.notation.labels['tab:b'],undefined)
 assert.match((await readPDF(first.bytes)).join(' '),/Table\s*\?\?/)
 const cached=await w.compile()
 assert.equal(cached.cached,true)
 assert.deepEqual(cached.notation,first.notation)
 const fixed=src.replace('% second here',raw`\begin{table}[ht]\caption{Second}\label{tab:b}B\end{table}`)
 const next=await w.compile({drafts:{'main.tex':fixed}})
 assert.ok(next.ok,next.log?.slice(-600))
 assert.equal(next.notation.labels['tab:b'].number,'2')
 assert.match((await readPDF(next.bytes)).join(' '),/second Table\s*2/)
 const stale=await w.compile()
 assert.ok(stale.ok);assert.equal(stale.notation.labels['tab:b'],undefined)
 assert.match((await readPDF(stale.bytes)).join(' '),/Table\s*\?\?/)
 assert.equal(fs.readFileSync(path.join(p.root,'main.tex'),'utf8'),src)
})
test('82 · An included chapter keeps its real section and page numbers on disk and after a cached reopen',async()=>{
 const w=create(),p=w.create(w.data,'Chapter labels','en')
 const src=raw`\documentclass{article}
\begin{document}
See section~\ref{sec:included}.
\include{chapter}
\end{document}`
 w.save({'main.tex':src})
 fs.writeFileSync(path.join(p.root,'chapter.tex'),raw`\section{Title}\label{sec:included} A chapter.`,'utf8')
 w.open(p.root)
 const fresh=await w.compile()
 assert.ok(fresh.ok,fresh.log?.slice(-600))
 assert.match((await readPDF(fresh.bytes))[0],/section\s*1/)
 assert.deepEqual(fresh.notation.labels['sec:included'],{number:'1',page:'2'})
 w.open(p.root)
 const same=await w.compile()
 assert.equal(same.cached,true)
 assert.deepEqual(same.notation,fresh.notation)
 const less=await w.compile({drafts:{'main.tex':src.replace(raw`\include{chapter}`,'')}})
 assert.ok(less.ok);assert.equal(less.notation?.labels['sec:included'],undefined)
})

test('83 · Fenced examples remain literal, inline math in backticks and extra escapes are readable',()=>{
 const tick=String.fromCharCode(96)
 const msg=[raw`\lambda_2`,'y_i',raw`\ref{tab:main}`,'Table ??','file_id'].map(x=>tick+x+tick).join(' ')
 assert.equal(renderAll(msg).length,2)
 assert.equal(ofKind(msg,'ref')[0].text,'23')
 assert.equal(ofKind(msg,'missing')[0].text,'表号未解析')
 assert.equal(ofKind(msg,'literal')[0].text,'file_id')
 const block=tick.repeat(3)+'tex\n$x_i$\n'+tick.repeat(3)
 assert.equal(equations(block).length,0)
 const doubled=raw`\\(\\lambda_2\\) 和 \\[\\frac{1}{n}\\]`
 assert.deepEqual(renderAll(doubled).map(p=>p.tex),[raw`\lambda_2`,raw`\frac{1}{n}`])
})
test('84 · Multiline guide preview keeps block delimiters and code together and tolerates unfinished text',()=>{
 const guide=raw`# Title
$$
\hat\mu=\frac{1}{n}\sum_i x_i
$$
Text.
\begin{align}
x&=1\\y&=2
\end{align}
- End`
 const lines=guideLines(guide)
 assert.equal(lines.length,5)
 assert.equal(lines.join('\n'),guide)
 assert.equal(lines.flatMap(renderAll).length,2)
 assert.equal(guideLines('$$\na\nb').length,3)
})
test('85 · Percentage ranges, indicator notation and aligned conditions retain all visible values',()=>{
 const expr=raw`$\Delta=95% \pm 1%$，$\mathbbm{1}\{y=1\}+\mathds{1}\{x=0\}$`
 const items=renderAll(expr)
 assert.equal(items[0].tex,raw`\Delta=95\% \pm 1\%`)
 assert.equal(items[1].tex,raw`\mathbb{1}\{y=1\}+\mathbb{1}\{x=0\}`)
 assert.equal(renderAll(raw`x_1 &\geq \lambda_1 \\ x_2&\leq \lambda_2`)[0].block,true)
})
test('86 · A missing reference can explain the exact key without assigning another table number',async()=>{
 const {render}=await getComponent()
 const html=render(files,numbers,raw`Table ?? 以及 Table~\ref{tab:missing}`)
 assert.match(html,/为什么没有编号/)
 assert.match(html,/\\label\{tab:missing\}/)
 assert.match(html,/未解析 · tab:missing/)
 assert.doesNotMatch(html,/class="pl-ref"|>23</)
 const compact=render(files,numbers,raw`标题 \ref{tab:missing}`,'compact')
 assert.doesNotMatch(compact,/pl-ref-note/)
})
