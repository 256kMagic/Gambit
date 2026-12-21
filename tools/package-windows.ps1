# Create a Windows x64 ZIP from a fresh local build. No network or profile access.
[CmdletBinding()]
param()
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression.FileSystem
$root = Split-Path -Parent $PSScriptRoot
$dist = Join-Path $root 'dist'
$release = Join-Path $dist 'release'
$version = (Get-Content -LiteralPath (Join-Path $root 'package.json') -Raw | ConvertFrom-Json).version
if ($version -notmatch '^\d+\.\d+\.\d+$') { throw 'Unexpected package version.' }
$name = "Maxwell-$version-Windows-x64.zip"
$zip = Join-Path $release $name
if (Test-Path -LiteralPath $zip) { throw 'This release ZIP already exists.' }
if (Test-Path -LiteralPath "$zip.sha256") { throw 'This release checksum already exists.' }
$files = [ordered]@{}
function Add-MaxwellFile([string]$Source, [string]$Entry) {
    if ($Entry -notmatch '^[a-zA-Z0-9_./-]+$' -or $Entry -match '(^/|(^|/)\.\.?(/|$))' -or $files.Contains($Entry)) {
        throw "Invalid or duplicate archive path $Entry"
    }
    $item = Get-Item -LiteralPath $Source
    if ($item.PSIsContainer) { throw "Expected a file for $Entry" }
    $p = $item
    while ($p -and $p.FullName -ne $root) {
        if ($p.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw "Linked file or directory at $Entry" }
        $p = if ($p -is [IO.DirectoryInfo]) { $p.Parent } else { $p.Directory }
    }
    if (!$p) { throw "File outside the checkout at $Entry" }
    $files.Add($Entry, $item.FullName)
}

# Explicit allowlist. Never package an existing dist tree wholesale.
$app = Join-Path $dist 'Maxwell'
$exe = Get-Item -LiteralPath (Join-Path $app 'Maxwell.exe')
if ($exe.VersionInfo.ProductVersion -ne $version) { throw 'Build Maxwell before packaging.' }
foreach ($file in @(
    'Maxwell.exe','Maxwell.ico','resources/app.asar','LICENSE','LICENSES.chromium.html','version',
    'chrome_100_percent.pak','chrome_200_percent.pak','d3dcompiler_47.dll','dxcompiler.dll','dxil.dll',
    'ffmpeg.dll','icudtl.dat','resources.pak','snapshot_blob.bin',
    'v8_context_snapshot.bin','vk_swiftshader_icd.json','vk_swiftshader.dll','vulkan-1.dll'
)) {
    Add-MaxwellFile (Join-Path $app $file) "Maxwell/$file"
}
foreach ($theme in 'dark','ink','light','plum','sage','sand') {
    Add-MaxwellFile (Join-Path $app "marks/$theme.ico") "Maxwell/marks/$theme.ico"
}
foreach ($locale in Get-ChildItem -LiteralPath (Join-Path $root 'node_modules/electron/dist/locales') -File -Filter '*.pak') {
    Add-MaxwellFile (Join-Path $app "locales/$($locale.Name)") "Maxwell/locales/$($locale.Name)"
}
if (!$files.Contains('Maxwell/locales/en-US.pak')) { throw 'Missing default locale.' }

$pty = 'tools/node_modules/node-pty'
$base = Join-Path $dist $pty
foreach ($file in 'package.json','LICENSE','deps/winpty/LICENSE') {
    Add-MaxwellFile (Join-Path $base $file) "$pty/$file"
}
foreach ($folder in 'lib','lib/shared','lib/worker') {
    foreach ($js in Get-ChildItem -LiteralPath (Join-Path $base $folder) -File -Filter '*.js') {
        if ($js.Name -notlike '*.test.js') { Add-MaxwellFile $js.FullName "$pty/$folder/$($js.Name)" }
    }
}
foreach ($file in 'conpty.node','conpty_console_list.node','pty.node','winpty-agent.exe','winpty.dll','conpty/conpty.dll','conpty/OpenConsole.exe') {
    $path = "$pty/prebuilds/win32-x64/$file"
    Add-MaxwellFile (Join-Path $dist $path) $path
}
foreach ($file in 'START-HERE.txt','tools/install-colab.ps1') {
    Add-MaxwellFile (Join-Path $root $file) $file
}
foreach ($notice in 'DOMPurify-LICENSE','DOMPurify-LICENSE-MPL','marked-LICENSE.md','term/LICENSE-addon-fit','term/LICENSE-xterm') {
    Add-MaxwellFile (Join-Path $root "vendor/$notice") "notices/$notice"
}
if (!(Test-Path -LiteralPath $release)) { New-Item -ItemType Directory -Path $release | Out-Null }
if ((Get-Item -LiteralPath $release).Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'Unexpected release folder.' }

$archive = [IO.Compression.ZipFile]::Open($zip, [IO.Compression.ZipArchiveMode]::Create)
try {
    foreach ($entry in $files.Keys) {
        $null = [IO.Compression.ZipFileExtensions]::CreateEntryFromFile($archive,$files[$entry],$entry,[IO.Compression.CompressionLevel]::Optimal)
    }
} finally { $archive.Dispose() }

$archive = [IO.Compression.ZipFile]::OpenRead($zip)
try {
    if ($archive.Entries.Count -ne $files.Count) { throw 'Incomplete archive.' }
    foreach ($entry in $archive.Entries) {
        $stream = $entry.Open()
        try { $actual = (Get-FileHash -InputStream $stream -Algorithm SHA256).Hash } finally { $stream.Dispose() }
        if ($actual -ne (Get-FileHash -LiteralPath $files[$entry.FullName] -Algorithm SHA256).Hash) {
            throw "Archive mismatch for $($entry.FullName)"
        }
    }
} finally { $archive.Dispose() }
$hash = (Get-FileHash -LiteralPath $zip -Algorithm SHA256).Hash.ToLowerInvariant()
Set-Content -LiteralPath "$zip.sha256" -Value "$hash  $name" -Encoding ascii
Write-Output "Verified $($files.Count) files in $name"
Write-Output $hash
