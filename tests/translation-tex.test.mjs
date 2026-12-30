import test from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import {pathToFileURL} from 'node:url'

const moduleURL=process.env.PAPERLAB_TEST_APP
  ?pathToFileURL(path.resolve(process.env.PAPERLAB_TEST_APP,'core/translationTex.mjs'))
  :new URL('../core/translationTex.mjs',import.meta.url)
const {protectTex,canReplaceTex}=await import(moduleURL)
const raw=String.raw
const sourceError={code:'PL_TEX_SOURCE'}
const restoreError={code:'PL_TEX_RESTORE'}
const tokens=s=>s.match(/\[\[PL\d+\]\]/g)||[]
function checkRoundTrip(input){
  const {masked,restore}=protectTex(input)
  assert.equal(restore(masked),input)
  assert.equal(restore(masked),input)
  const keys=tokens(masked)
  assert.equal(new Set(keys).size,keys.length)
  return {masked,restore}
}
function range(source,fragment){
  const start=source.indexOf(fragment)
  assert.notEqual(start,-1,fragment)
  return canReplaceTex(source,start,start+fragment.length)
}

test('T01 · Formats expose their prose while math, citation keys, numbers and comments stay literal',()=>{
  const source=' \t'+raw`\section*[Short]{Main \emph{result}} See \citep[also][pp.~5--7]{Smith,Wu} and \ref{eq:a}. \textbf{Gain} is -1.25e-4\% at $x=2$. % private note`+'\r\n  '
  const {masked,restore}=checkRoundTrip(source)
  assert.doesNotMatch(masked,/Short|cite|Smith|eq:a|Gain\}|1\.25|x=2|private note|[\\$%{}\r\n]/)
  const translate=s=>s.replace('Main','主要').replace('result','结果').replace('Gain','增益').replace('See','见')
  assert.equal(restore(translate(masked)),translate(source))
})

test('T02 · Delimited math, nested environments, code and unknown arguments are opaque',()=>{
  for(const body of [
    raw`$x_{i}+\text{price \$5}$`,raw`$$\sum_{j=1}^{8}a_j$$`,raw`\(\alpha_{1}\)`,raw`\[a+b=c\]`,
    raw`\begin{align*}a&=\begin{cases}x&y\\ z&w\end{cases}\\b&=2\end{align*}`,
    raw`\begin{equation}x\label{my:id}\end{equation}`,raw`\begin{array}{cc}1&2\end{array}`,
    raw`\verb*|$ % not { syntax}|`,raw`\lstinline[language=C]!a_b!`,raw`\mintinline{tex}|a_b|`,
    raw`\begin{verbatim}% { $ \end{verbatim}`,raw`\unknown[option={a[b]}]{arg}{more}`,
    raw`\includegraphics[width=.8\linewidth]{figure_A-1.pdf}`,raw`\url{https://example.invalid/a%20b?a=1&b=2}`,
    raw`\citep[see][p.~2]{a,b}`,raw`\label{sec:details}`,raw`\pageref{sec:details}`,raw`\cites{first}[p.~1]{second}`
  ]){
    const {masked,restore}=checkRoundTrip('Before '+body+' after')
    assert.match(masked,/^Before \[\[PL\d+\]\] after$/,body)
    assert.equal(restore(masked.replace('Before','之前')),'之前 '+body+' after')
  }
})

test('T03 · Text inside nested formatting and links can change without changing the destination',()=>{
  const s=raw`\begin{abstract}The \textbf{first \emph{idea}}. \href{https://example.invalid/a%20b}{Read more}. \textcolor[RGB]{2,3,4}{Blue}.\end{abstract}`
  const {masked,restore}=checkRoundTrip(s)
  const translate=x=>x.replace('first','第一').replace('idea','想法').replace('Read more','阅读更多').replace('Blue','蓝色')
  assert.equal(restore(translate(masked)),translate(s))
  assert.doesNotMatch(masked,/RGB|https|textcolor|abstract|emph/)
})

test('T04 · Marker collisions, escapes, Unicode numbers, mixed line endings and outer spaces round-trip exactly',()=>{
  const s=' \r\n '+raw`Word [[PL1]] [[PL3]] 1,234.56 －１２.４％ +3.1e-8 42\% 3–5 \& \$ \# \_ \{ \} \~{} ~`+'\n\tTail\r\n '
  const {masked,restore}=checkRoundTrip(s)
  assert.ok(!masked.includes('[[PL1]]')&&!masked.includes('[[PL3]]'))
  assert.doesNotMatch(masked.replace(/\[\[PL\d+\]\]/g,''),/[\p{N}$%#_{}&~\\]/u)
  assert.equal(restore(masked.replace('Word','单词')),s.replace('Word','单词'))
  for(const sample of ['','\t\r\n','plain text','中文段落。','A\r\nB\nC\rD',raw`\$50 \% literal`])checkRoundTrip(sample)
})

test('T05 · Missing, duplicated, swapped, malformed and invented markers fail closed',()=>{
  const {masked,restore}=checkRoundTrip(raw`Value $x$ and \cite{key}.`)
  const [a,b]=tokens(masked)
  for(const candidate of [masked.replace(a,''),masked+a,masked.replace(a,b),masked.replace(a,'[[PL99999]]'),
    masked.replace(a,'[[ PL1 ]]'),masked.replace('PL','pl'),masked.replace(a,'SWAP').replace(b,a).replace('SWAP',b),
    masked+' [[PL01]]',null,{},false]){
    assert.throws(()=>restore(candidate),restoreError)
  }
})

test('T06 · New TeX, bare special characters, numeric changes and command extensions are rejected',()=>{
  const {masked,restore}=checkRoundTrip(raw`This \LaTeX, result is 12.5\%.`)
  for(const fragment of [raw`\input{outside}`,raw`\write18{example}`,raw`^^5c`,'$','%','&','#','_','~','{','}','[key]','1','３','²','\u0000','\u202e','\nnewline']){
    assert.throws(()=>restore(masked.replace('result',fragment)),restoreError,fragment)
  }
  assert.throws(()=>restore(masked.replace(', result','result')),restoreError)
  assert.throws(()=>restore(masked.replace(' is ',' is -')),restoreError)
})

test('T07 · Unfinished or mismatched groups, math, code and environments cannot be translated in place',()=>{
  for(const s of [null,1,'read $x',raw`\[x\)`,raw`$$a$`,raw`\textbf{oops`,raw`\citep[p.~4]{key`,raw`\ref`,
    raw`\begin{align}a\end{equation}`,raw`\end{unknown}`,raw`\begin{verbatim}abc`,raw`\verb|abc`,
    raw`\newcommand{\x}{1}`,raw`\section`,'dangling\\','text }','{text',raw`^^5c`]){
    assert.throws(()=>protectTex(s),sourceError,String(s))
  }
})

test('T08 · A selection may include whole protected spans and the body of formatting commands',()=>{
  const paragraph=raw`The \textbf{main result} cites \citep[see]{Smith} with $x+2$ and \eqref{eq:alpha}.`
  const source=raw`\documentclass[12pt]{article}
\usepackage{amsmath}
\newcommand{\example}[2][3]{\textbf{#1:#2}}
\def\twice#1{#1#1}
\begin{document}
\begin{custom}Other data\end{custom}
\section{Introduction}
`+paragraph+'\r\n% hidden comment\r\n'+raw`\begin{align}a&=b\end{align}
\end{document}`
  for(const part of ['Introduction','main result',paragraph,raw`\section{Introduction}`,raw`\citep[see]{Smith}`,raw`$x+2$`]){
    assert.ok(range(source,part),part)
  }
  for(const part of ['section','Smith','see','x+2','x+','eq:alpha','hidden comment','a&=b','article','amsmath','twice',raw`\textbf{main`,raw`cites \citep`]){
    assert.equal(range(source,part),false,part)
  }
})

test('T09 · Boundary checks reject split escapes, numbers, surrogate pairs and invalid offsets',()=>{
  const s='😀 '+raw`The value is 18.74\% and \verb|code|.`
  assert.ok(range(s,'😀'))
  assert.equal(canReplaceTex(s,0,1),false)
  assert.equal(canReplaceTex(s,1,2),false)
  for(const part of ['18','74','%','code'])assert.equal(range(s,part),false,part)
  for(const [a,b] of [[-1,1],[0,0],[4,3],[0,s.length+1],[.5,5],[0,NaN]])assert.equal(canReplaceTex(s,a,b),false)
  assert.equal(canReplaceTex(null,0,1),false)
})

test('T10 · Preserve indentation, brace spacing and line separators even if markers get padded',()=>{
  const s='  First \r\n   '+raw`\textbf{next} with \LaTeX prose.`+'  \r\n'
  const {masked,restore}=checkRoundTrip(s)
  const translated=masked.replace('First','第一句').replace('next','下一句').replace('prose','正文')
  const value=restore(translated.replaceAll(/\[\[PL\d+\]\]/g,' $& '))
  assert.ok(value.startsWith('  第一句 \r\n   '))
  assert.ok(value.endsWith('  \r\n'))
  assert.ok(value.includes(raw`\textbf{下一句}`))
  assert.ok(value.includes(raw`\LaTeX 正文`))
  assert.equal(restore(protectTex(value).masked),value)
  assert.throws(()=>restore('Other '+translated),restoreError)
  assert.throws(()=>restore(translated+' Other'),restoreError)
  assert.throws(()=>restore(translated+'\ud800'),restoreError)
})

test('T11 · Scientific signs, units and comparisons cannot be altered by editing adjacent prose',()=>{
  const s='Latency − 3.4 ms (p < 0.01), ４．５％, 95 ± 3.1 MHz.'
  const {masked,restore}=checkRoundTrip(s)
  assert.doesNotMatch(masked,/ms|MHz|<|−|．|％|±/)
  assert.equal(restore(masked.replace('Latency','延迟')),s.replace('Latency','延迟'))
  for(const changed of [s.replace('−','+'),s.replace('ms','s'),s.replace('<','>'),s.replace('．','，'),s.replace('95','96')]){
    assert.notEqual(restore(protectTex(changed).masked),changed)
  }
})

test('T12 · A custom environment definition, commented macro and preceding lines leave ordinary selections editable',()=>{
  const prefix=raw`\newenvironment{custom}{\begin{center}}{\end{center}}
\newcommand{\markit}[1]%
  {\emph{#1}}
\begin{document}
\begin{custom}Outside the selection.\end{custom}`+'\r\n'
  const line='  Paragraph with an inline $x$ and a citation \\cite{A}.'
  const s=prefix+line+'\r\n  More prose.'
  assert.ok(range(s,line))
  assert.ok(range(s,line+'\r\n'))
  assert.ok(range(s,'  More prose.'))
  assert.equal(range(s,line+'\r'),false)
  assert.equal(range(s,'\n  More prose.'),false)
  assert.equal(range(s,'markit'),false)
  assert.equal(range(s,'center'),false)
})

test('T13 · Deterministic mixtures round-trip and preserve the half-open whole-selection boundary',()=>{
  const pieces=['Words','中文','📄','3.14 ms','3 ± 5',' ','\r\n   ','\t','% comment\n','[[PL1]]',
    raw`\textbf{Hello}`,raw`\emph{ Hello }`,raw`\LaTeX{} `,raw`\textcolor{red}{Blue}`,
    raw`\cite{key}`,raw`\ref{eq:a}`,raw`\begin{align*}x&=4\end{align*}`,raw`$y$`,raw`$$z$$`,raw`\(x^2\)`,
    raw`\url{https://example.invalid/}`,raw`\%`,raw`\{`,raw`\}`,raw`\verb|$like$|`,'~','&','#','<','≤','{Body}']
  let seed=998
  const next=n=>{seed=seed*16807%2147483647;return seed%n}
  for(let i=0;i<400;i++){
    const text=Array.from({length:1+next(30)},()=>pieces[next(pieces.length)]).join('')
    checkRoundTrip(text)
    assert.ok(canReplaceTex(text,0,text.length),text)
  }
})
