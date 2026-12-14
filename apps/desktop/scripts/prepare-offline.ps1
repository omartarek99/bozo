$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$root = Join-Path $PSScriptRoot '../src-tauri'
$cache = Join-Path $root 'target/offline-cache'
$out = Join-Path $root 'offline'
$null = New-Item -ItemType Directory -Force -Path $cache, $out

function Get-VerifiedFile($Url, $Path, $Digest) {
    if ((Test-Path -LiteralPath $Path) -and (Get-FileHash $Path).Hash -eq $Digest) { return }
    curl.exe -fsSL --retry 4 --max-time 900 -o "$Path.partial" $Url
    if ($LASTEXITCODE -ne 0 -or (Get-FileHash "$Path.partial").Hash -ne $Digest) {
        throw "Download failed verification for $Path"
    }
    Move-Item -LiteralPath "$Path.partial" -Destination $Path -Force
}

$zip = Join-Path $cache 'llama-b13171.zip'
Get-VerifiedFile 'https://github.com/ggml-org/llama.cpp/releases/download/b13171/llama-b13171-bin-win-cpu-x64.zip' $zip '5d91f747a77f5418ba825ec7f6b7a51c31fdbada720a51ad6ba3c3982525fbef'
$bin = Join-Path $cache 'b13171'
Expand-Archive -LiteralPath $zip -DestinationPath $bin -Force
Get-ChildItem $bin -File -Recurse | Where-Object { $_.Name -match '^(llama-server\.exe|(?:ggml(?:-base|-cpu-.+)?|llama(?:-common|-server-impl)?|libomp|mtmd)\.dll|.*LICENSE.*)$' } | Copy-Item -Destination $out -Force
Get-VerifiedFile 'https://raw.githubusercontent.com/ggml-org/llama.cpp/b13171/LICENSE' (Join-Path $out 'llama-LICENSE.txt') '94f29bbed6a22c35b992c5c6ebf0e7c92f13b836b90f36f461c9cf2f0f1d010d'
$registry = 'https://registry.ollama.ai/v2/library/qwen2.5/blobs/sha256:'
$model = 'c5396e06af294bd101b30dce59131a76d2b773e76950acc870eda801d3ab0515'
$license = '832dd9e00a68dd83b3c3fb9f5588dad7dcf337a0db50f7d9483f310cd292e92e'
Get-VerifiedFile "$registry$license" (Join-Path $out 'Qwen-LICENSE.txt') $license
Get-VerifiedFile "$registry$model" (Join-Path $out 'qwen.gguf') $model
# App-local VC runtime for machines without Visual Studio or a system redist.
$crt = Get-ChildItem 'C:\Program Files*\Microsoft Visual Studio\*\*\VC\Redist\MSVC\*\x64\Microsoft.VC*.CRT' -Directory |
    Sort-Object { [version]$_.Parent.Parent.Name } -Descending | Select-Object -First 1
if (!$crt) { throw 'Install the x64 MSVC redistributable files in Visual Studio Build Tools.' }
foreach ($name in 'msvcp140.dll','vcruntime140.dll','vcruntime140_1.dll') {
    Copy-Item -LiteralPath (Join-Path $crt.FullName $name) -Destination $out -Force
}
$files = Get-ChildItem $out -File
if (!(Test-Path "$out/llama-server.exe") -or ($files | Measure-Object Length -Sum).Sum -gt 450MB) {
    throw 'Missing CPU runtime or offline payload exceeds 450 MiB'
}
Write-Output ("Bundled AI payload in bytes: " + ($files | Measure-Object Length -Sum).Sum)
