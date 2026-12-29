#requires -Version 5.1
# Verify the compiled launcher in a temporary directory without starting the user's workspace.
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest
$project = (Resolve-Path (Split-Path -Parent $PSScriptRoot)).Path
$manifest = Get-Content -LiteralPath (Join-Path $project '.work/last-package.json') -Raw -Encoding UTF8 | ConvertFrom-Json
if ($manifest.version -notmatch '^\d+\.\d+\.\d+$' -or $manifest.buildID -notmatch '^[0-9a-f]{14}$') { throw 'Invalid release manifest' }
$release = Join-Path $project ('release/' + $manifest.version)
$launcher = Join-Path $release 'Paper Lab.exe'
$portable = Join-Path $release 'PaperLab-Windows-x64.zip'
if ((Get-FileHash -Algorithm SHA256 -LiteralPath $launcher).Hash -ne $manifest.exeHash) { throw 'Changed launcher' }
if ((Get-FileHash -Algorithm SHA256 -LiteralPath $portable).Hash -ne $manifest.zipHash) { throw 'Changed portable ZIP' }
$assembly = [Reflection.Assembly]::LoadFile($launcher)
$method = $assembly.GetType('Launcher').GetMethod('Prepare',[Reflection.BindingFlags]'Static, NonPublic')
if ($null -eq $method) { throw 'Missing launcher preparation method' }
$trial = Join-Path ([IO.Path]::GetTempPath()) ('PaperLab-Check-' + [Guid]::NewGuid().ToString('N').Substring(0,12))
if (Test-Path -LiteralPath $trial) { throw 'Temporary directory collision' }
[void][IO.Directory]::CreateDirectory($trial)
$target = Join-Path $trial 'Paper Lab'
$expected = Join-Path $target ('v1-' + $manifest.buildID)
$progress = [System.Action[int]]{ param([int]$value) if ($value -lt 0 -or $value -gt 1000) { throw 'Invalid progress event' } }
$timings = @()
for ($i=0; $i -lt 3; $i++) {
    $stream = $assembly.GetManifestResourceStream('PaperLab.zip')
    try {
        if ($i -eq 0) {
            if ((Get-FileHash -Algorithm SHA256 -InputStream $stream).Hash -ne $manifest.zipHash) { throw 'Embedded ZIP differs' }
            $stream.Position = 0
        }
        $timer = [Diagnostics.Stopwatch]::StartNew()
        $arguments = [object[]]::new(3)
        $arguments[0] = $target.PSObject.BaseObject
        $arguments[1] = $stream.PSObject.BaseObject
        $arguments[2] = $progress.PSObject.BaseObject
        $dest = $method.Invoke($null,$arguments)
        $timer.Stop()
        $timings += [Math]::Round($timer.Elapsed.TotalMilliseconds,1)
        if ($dest -ne $expected) { throw "Unexpected release directory $dest" }
        if ([IO.File]::ReadAllText((Join-Path $dest 'ready.txt')) -ne $manifest.buildID) { throw 'Invalid completion marker' }
    } finally { $stream.Dispose() }
}
$original = $env:LOCALAPPDATA
Push-Location $project
try {
    $env:LOCALAPPDATA=$trial
    & node scripts/verify-release.mjs
    if ($LASTEXITCODE -ne 0) { throw 'Extracted portable comparison failed' }
} finally {
    $env:LOCALAPPDATA = $original
    Pop-Location
}
$report = [ordered]@{ version=$manifest.version; buildID=$manifest.buildID; preparationMs=$timings; embeddedZip=$manifest.zipHash; verified=$true }
$json = $report | ConvertTo-Json
[IO.File]::WriteAllText((Join-Path $project '.work/launcher-check.json'),$json,[Text.UTF8Encoding]::new($false))
Write-Output $json
Write-Output ('Temporary extracted copy: '+$dest)
