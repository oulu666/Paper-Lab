import {test} from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import {pathToFileURL} from 'node:url'
import {build} from 'esbuild'
import {dataDir,loadModule} from './support.mjs'

const {readingParts}=await loadModule('core/readable.mjs')
const {compiledNotation}=await loadModule('core/notation.mjs')
const raw=String.raw
const numbers=compiledNotation(raw`\newlabel{fig:result}{{7}{11}}
\newlabel{eq:first}{{3}{12}}`)

test('M01 · Only generated labels, hints and placeholders follow the display language',()=>{
  const input=raw`原文 公式编号未解析。\autoref{fig:result} fig:result \ref{eq:gone} Table ?? Eq. (??) $\text{[编号待解析]}+\ref{eq:gone}+\eqref{eq:first}$`
  const zh=readingParts(input,{numbers})
  const en=readingParts(input,{numbers,language:'en'})
  assert.deepEqual(en.map(p=>p.kind),zh.map(p=>p.kind))
  assert.equal(en[0].text,zh[0].text)
  assert.equal(en.find(p=>p.kind==='ref').text,'Figure 7')
  assert.equal(en.find(p=>p.kind==='identifier').source,'Compiled number 7 · page 11')
  assert.deepEqual(en.filter(p=>p.kind==='missing').map(p=>p.text),
    ['Unresolved · eq:gone','Unresolved table number','Unresolved equation number'])
  assert.equal(en.at(-1).tex,raw`\text{[编号待解析]}+\text{[unresolved]}+(3)`)
  assert.equal(en.at(-1).source,zh.at(-1).source)
  assert.deepEqual(readingParts(input,{numbers}),zh)
})

// Exercise the actual component and count only calls made during this render.
const outfile=path.join(dataDir(),'notation-ui.mjs')
await build({stdin:{resolveDir:path.resolve('ui'),loader:'tsx',contents:`
  import {renderToStaticMarkup} from 'react-dom/server'
  import katex from 'katex'
  import {MathProvider,MathText,FormulaToggle,LiveFormula} from './MathText'
  import {language,setLanguage} from './locale'
  export function render(texts,{lang='zh',files={},numbers,preview}={}){
    const original=katex.renderToString,previous=language(),calls=[]
    try{
      setLanguage(lang)
      katex.renderToString=(tex,options)=>{
        calls.push({tex,...options})
        return original(tex,options)
      }
      const html=renderToStaticMarkup(<MathProvider files={files} entry="main.tex" numbers={numbers}>
        <FormulaToggle/>{texts.map((text,i)=><MathText key={i} text={text}/>)}
        {preview&&<LiveFormula text={preview}/>}
      </MathProvider>)
      return {html,calls}
    }finally{
      katex.renderToString=original
      setLanguage(previous)
    }
  }
`},jsx:'automatic',bundle:true,format:'esm',platform:'node',packages:'external',outfile})
const {render}=await import(pathToFileURL(outfile).href)

test('M02 · Both languages explain missing references without fabricating a number',()=>{
  const text=raw`\ref{fig:absent} Table ?? $$x^2$$`
  const en=render([text],{lang:'en',numbers,preview:'$x$'}).html
  for(const s of ['Show original LaTeX','Enlarge formula','Scroll horizontally','Typeset preview','Why is the number missing?','Unresolved · fig:absent','\\label{fig:absent}'])assert.ok(en.includes(s),s)
  assert.doesNotMatch(en,/[一-鿿]|class="pl-ref"/)
  const zh=render([text],{numbers,preview:'$x$'}).html
  assert.match(zh,/看源码/)
  assert.match(zh,/为什么没有编号/)
  assert.match(zh,/表号未解析/)
  assert.match(zh,/排版预览/)
})

test('M03 · Repeated valid and invalid formulas reuse markup without combining display styles or source strings',()=>{
  const files=Object.freeze({'main.tex':raw`\newcommand{\alias}{x}`})
  const row=raw`$x$ \(x\) $\alias$ $$x$$ $\unknownXYZ{a}$ $\href{invalid}{x}$`
  const {calls,html}=render(Array(120).fill(row),{files})
  assert.deepEqual(calls.map(c=>[c.tex,c.displayMode]),[['x',false],['x',true],[raw`\unknownXYZ{a}`,false]])
  assert.ok(calls.every(c=>c.trust===false&&c.throwOnError&&c.maxExpand===240&&c.maxSize===32&&!c.globalGroup))
  assert.equal((html.match(/class="katex"/g)||[]).length,480)
  assert.equal((html.match(/pl-unparsed/g)||[]).length,120)
  assert.ok(html.includes(raw`放大查看 · $\alias$`))
  assert.doesNotMatch(html,/<(?:script|iframe|img|a)\b|katex-error/i)
  assert.equal(render(['$x$']).calls.length,1)
  assert.equal(render([raw`$\alias$`],{files:{'main.tex':raw`\newcommand{\alias}{y}`}}).calls[0].tex,'y')
})

test('M04 · Old equations are evicted by entry count and by total character budget',()=>{
  const short=Array.from({length:257},(_,i)=>'$x_{'+i+'}$')
  const large=Array.from({length:4},(_,i)=>'$'+'x+'.repeat(1400)+i+'$')
  for(const rows of [short,large]){
    const {calls,html}=render([...rows,rows.at(-1),rows[0]])
    assert.equal(calls.length,rows.length+1)
    assert.equal(calls.at(-1).tex,calls[0].tex)
    assert.equal((html.match(/class="katex"/g)||[]).length,rows.length+2)
  }
})
