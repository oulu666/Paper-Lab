#requires -Version 7
# Build a self-contained, script-free offline guide from the supplied Markdown.
param([string] $Destination = '.work/Paper Lab 使用手册.html')
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$target = [IO.Path]::GetFullPath($Destination,(Get-Location).Path)
$mark = [Convert]::ToBase64String([IO.File]::ReadAllBytes((Join-Path $root 'public/mark.svg')))
$word = [Convert]::ToBase64String([IO.File]::ReadAllBytes((Join-Path $root 'public/wordmark.svg')))
$guide = (ConvertFrom-Markdown -LiteralPath (Join-Path $root '使用说明.md')).Html
$report = (ConvertFrom-Markdown -LiteralPath (Join-Path $root '测试报告.md')).Html
if ($guide -notmatch '<h1[^>]*>Paper Lab (\d+\.\d+\.\d+) 使用说明</h1>') { throw 'Missing guide version' }
$version = $Matches[1]
$guide = ($guide -replace '<h1[^>]*>[^<]*</h1>','').Replace('<h2 id="','<h2 id="use-')
$report = ($report -replace '<h1[^>]*>[^<]*</h1>','').Replace('<h2 id="','<h2 id="qa-')
$introLink = [regex]::Match($guide,'<h2 id="([^"]+)">生成修订和校对建议</h2>').Groups[1].Value
$translateLink = [regex]::Match($guide,'<h2 id="([^"]+)">选区翻译</h2>').Groups[1].Value
$connectLink = [regex]::Match($guide,'<h2 id="([^"]+)">首次连接模型</h2>').Groups[1].Value
$screen = [Convert]::ToBase64String([IO.File]::ReadAllBytes((Join-Path $root 'docs/assets/review.png')))
$translatedScreen = [Convert]::ToBase64String([IO.File]::ReadAllBytes((Join-Path $root 'docs/assets/translation.png')))
$connectScreen = [Convert]::ToBase64String([IO.File]::ReadAllBytes((Join-Path $root 'docs/assets/connections.png')))
$connectHeading = '<h2 id="' + $connectLink + '">首次连接模型</h2>'
$guide = $guide.Replace($connectHeading, $connectHeading + '<img class="screenshot" alt="从模型连接面板选择 DeepSeek Harness 并检查账号授权" src="data:image/png;base64,' + $connectScreen + '">')
$translateHeading = '<h2 id="' + $translateLink + '">选区翻译</h2>'
$guide = $guide.Replace($translateHeading, $translateHeading + '<img class="screenshot" alt="选区翻译窗口并排显示英文原文、中文译文和公式" src="data:image/png;base64,' + $translatedScreen + '">')
$nav = ''
foreach ($part in @($guide,$report)) {
    $nav += if ($part -eq $guide) { '<h3>使用说明</h3>' } else { '<h3>测试记录</h3>' }
    foreach ($m in [regex]::Matches($part,'<h2 id="([^"]+)">([^<]+)</h2>')) {
        $nav += '<a href="#' + $m.Groups[1].Value + '">' + $m.Groups[2].Value + '</a>'
    }
}
$html = @"
<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<title>Paper Lab $version · 使用说明与测试报告</title>
<link rel="icon" href="data:image/svg+xml;base64,$mark">
<style>
:root{font:16px/1.86 'Segoe UI','Microsoft YaHei UI','Microsoft YaHei',sans-serif;color:#2b3c57;background:#f5f7fb;--blue:#224ec0;--line:#dbe3ef;--ink:#142645}
*{box-sizing:border-box}body{margin:0}a{color:var(--blue);text-underline-offset:4px}a:focus-visible{outline:3px solid #75a1fb;outline-offset:3px}header{background:#fff;border-bottom:1px solid var(--line)}
.wrap{max-width:1150px;margin:auto;padding:0 32px}header .wrap,header a{display:flex;align-items:center;gap:12px}header .wrap{height:76px;justify-content:space-between}
header img{display:block}header small{font:600 13px 'Segoe UI';letter-spacing:.07em;color:#627694}
.layout{display:grid;grid-template-columns:235px minmax(0,1fr);gap:36px;margin:34px auto 80px}
nav{position:sticky;top:15px;align-self:start;max-height:96vh;overflow:auto;padding:0 2px 22px}
nav h3{font-size:13px;letter-spacing:.07em;color:#677c9d;margin:1.6em 12px .5em}nav h3:first-child{margin-top:8px}
nav a{display:block;padding:6px 11px;color:#364c6a;text-decoration:none;border-radius:7px;font-size:14px}nav a:hover{background:#e3ebfd;color:var(--blue)}
main{min-width:0}section{background:white;border:1px solid var(--line);border-radius:15px;padding:43px 49px 54px;margin-bottom:28px}
h1,h2{color:var(--ink);line-height:1.42}h1{font-size:30px;margin:7px 0 15px;letter-spacing:.01em}h2{font-size:21px;margin:36px 0 13px;padding-top:24px;border-top:1px solid var(--line);scroll-margin-top:18px}
h2:target{color:var(--blue)}p{margin:11px 0}strong{color:var(--ink)}.tag{color:var(--blue);font:bold 14px 'Segoe UI';letter-spacing:.12em}
.intro{margin-top:20px;font-size:15px;padding:17px 20px;background:#edf4ff;border-left:3px solid #4877ec;border-radius:0 8px 8px 0}
kbd,code{font:90%/1.55 'Cascadia Mono',Consolas,'Microsoft YaHei',monospace;color:#1d478c;background:#eff4fc;border-radius:4px;padding:2px 5px;overflow-wrap:anywhere}kbd{border:1px solid #bccff5;background:white;white-space:nowrap}
ul,ol{padding-left:1.55em}li{margin:9px 0;padding-left:.25em}li::marker{color:var(--blue);font-weight:bold}
table{width:100%;border-collapse:collapse;margin:16px auto;font-size:14px;line-height:1.7}th,td{border:1px solid var(--line);text-align:left;padding:9px 13px;vertical-align:top;overflow-wrap:anywhere}th{background:#f1f5fc;color:var(--ink)}td:first-child{width:25%}tr{break-inside:avoid}
blockquote{margin:12px 0;padding:6px 20px;border-left:3px solid #809ed8;background:#f5f7fc;font-family:Georgia,serif;font-size:18px}
.screenshot{width:100%;display:block;border:1px solid var(--line);border-radius:10px;margin-top:12px}.footer{text-align:right;font-size:14px}.foot{color:#637797;font-size:13px}
@media(max-width:850px){.layout{display:block;margin-top:16px}nav{display:none}section{padding:24px}.wrap{padding:0 14px}h1{font-size:25px}th,td{padding:7px}}
@media print{body,:root{background:#fff;font-size:10pt}.layout{display:block;margin:0}.wrap{padding:0}section{padding:14px 0;border:none}section+section{break-before:page}nav,.footer{display:none}h2{break-after:avoid}header .wrap{height:62px}}
</style></head><body id="top">
<header><div class="wrap"><a href="#top" aria-label="Paper Lab 首页"><img width="37" alt="" src="data:image/svg+xml;base64,$mark"><img width="126" alt="Paper Lab" src="data:image/svg+xml;base64,$word"></a><small>Windows x64 · $version</small></div></header>
<div class="wrap layout"><nav aria-label="目录">$nav</nav><main>
<section><div class="tag">01 &nbsp; / &nbsp; PAPER LAB</div><h1>从打开论文到接受第一条修改</h1>
<div class="intro"><strong>双击 Paper Lab.exe。</strong>按 <kbd>Ctrl + O</kbd> 选取项目文件夹，或点击右侧的内置示例。写作、编译、体检和导出都能在本机完成。<a href="#$introLink">了解模型建议与提交范围</a>
<p>点击首页的“模型连接”，选中本机工具并点“用样文测试”。<a href="#$connectLink">连接 Codex、DeepSeek Harness 或本机服务</a></p>
<p>在源码中选中文字后按 <kbd>Ctrl + Shift + T</kbd>，或在 PDF 中划选文字后点击“翻译”。预览中点击“开始翻译”才会提交选文。<a href="#$translateLink">查看选区翻译、替换和历史记录</a></p></div>
<img class="screenshot" src="data:image/png;base64,$screen" alt="中文练习稿与模型返回的 75% 至 80% 修改建议对比">
<p>图中使用合成数据。按题等权的准确率为 48/60，按组平均为 75%。打开中文练习稿，可以在审阅面板中对照模型建议与原文。</p>
$guide
<div class="footer"><a href="#top">返回顶部 ↑</a></div></section>
<section id="report"><div class="tag">02 &nbsp; / &nbsp; WINDOWS x64</div><h1>发布测试报告</h1>
$report
<p class="foot">本手册可离线阅读。两份练习稿和完整测试方法见 Paper Lab 源码包。</p>
<div class="footer"><a href="#top">返回顶部 ↑</a></div></section>
</main></div></body></html>
"@
$anchors = @([regex]::Matches($html,'<h2 id="([^"]+)"') | ForEach-Object { $_.Groups[1].Value })
$links = @([regex]::Matches($nav,'<a href="#([^"]+)"') | ForEach-Object { $_.Groups[1].Value })
if (($html -match '<script') -or -not ($anchors -match '^use-') -or -not ($anchors -match '^qa-') -or
    ($anchors | Sort-Object -Unique).Count -ne $anchors.Count -or
    ($links -join '|') -ne ($anchors -join '|') -or $anchors -notcontains $introLink -or $anchors -notcontains $translateLink -or $anchors -notcontains $connectLink) {
    throw 'Unexpected handbook content or navigation'
}
[IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($target)) | Out-Null
[IO.File]::WriteAllText($target,$html,[Text.UTF8Encoding]::new($false))
Write-Output $target
