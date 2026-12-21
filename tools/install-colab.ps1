# Git and uv are required. Use -MaxwellOnly to skip native CLI registration.
# -GambitOnly is the same switch under its earlier name.
[CmdletBinding()]
param([string]$UvPath, [Alias('GambitOnly')][switch]$MaxwellOnly)

$ErrorActionPreference = 'Stop'
$origin = 'https://github.com/googlecolab/colab-mcp.git'
$revision = 'b9ab3899e0f1fa493390b1fd6d54aa2e464ecdf1'
$parent = Split-Path -Parent $PSScriptRoot
$dist = if ((Test-Path -LiteralPath (Join-Path $parent 'Maxwell\Maxwell.exe') -PathType Leaf) -or
            (Test-Path -LiteralPath (Join-Path $parent 'Gambit\Gambit.exe') -PathType Leaf)) {
    $parent
} else {
    Join-Path $parent 'dist'
}
$tools = Join-Path $dist 'tools'
$agy = Join-Path $tools 'agy.exe'
$folder = Join-Path $tools 'colab'
$source = Join-Path $folder 'source'
$runtime = Join-Path $folder 'runtime'
$server = Join-Path $runtime 'Scripts\colab-mcp.exe'
$config = Join-Path $HOME '.gemini\config\mcp_config.json'

function Test-ColabRegistration {
    if (!(Test-Path -LiteralPath $config)) { return $false }
    try {
        $settings = Get-Content -LiteralPath $config -Raw -Encoding UTF8 | ConvertFrom-Json
    } catch {
        throw 'Cannot read the Antigravity MCP configuration. No entries were changed.'
    }
    if ($settings -isnot [pscustomobject]) { throw 'Invalid Antigravity MCP configuration.' }
    $entries = $settings.mcpServers
    if ($null -eq $entries) { return $false }
    if ($entries -isnot [pscustomobject]) { throw 'Unexpected Antigravity mcpServers format.' }
    $property = $entries.PSObject.Properties['colab']
    if (!$property) { return $false }
    $entry = $property.Value
    if ($property.Name -cne 'colab' -or $entry.command -ne $server -or $entry.args.Count -or $entry.serverUrl) {
        throw 'Another Antigravity server already uses the name colab. Its settings were left unchanged.'
    }
    if ($entry.disabled) { throw 'The Colab server is disabled. Enable it in Antigravity to use it.' }
    return $true
}

if (!$MaxwellOnly -and !(Test-Path -LiteralPath $agy -PathType Leaf)) {
    throw 'Use -MaxwellOnly to set up Colab for Maxwell alone or install agy.exe in the tools folder for Antigravity registration.'
}
foreach ($item in @($dist, $tools, $folder, $source, $runtime, "$folder\python", "$folder\cache")) {
    if (Test-Path -LiteralPath $item) {
        $dir = Get-Item -LiteralPath $item -Force
        if (!$dir.PSIsContainer -or ($dir.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
            throw "Expected an ordinary directory at $item"
        }
    }
}
if (!$MaxwellOnly) { $null = Test-ColabRegistration }
if (!$UvPath) {
    $UvPath = Join-Path $folder 'bootstrap\bin\uv.exe'
    if (!(Test-Path -LiteralPath $UvPath -PathType Leaf)) {
        $UvPath = (Get-Command uv.exe -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1).Source
    }
}
if (!$UvPath -or !(Test-Path -LiteralPath $UvPath -PathType Leaf) -or [IO.Path]::GetFileName($UvPath) -ne 'uv.exe') {
    throw 'Install uv or provide -UvPath with the path to uv.exe.'
}
$UvPath = (Resolve-Path -LiteralPath $UvPath).Path
$git = (Get-Command git.exe -CommandType Application | Select-Object -First 1).Source
if (!(Test-Path -LiteralPath $folder)) { New-Item -ItemType Directory -Path $folder | Out-Null }
if (!(Test-Path -LiteralPath $source)) {
    & $git clone --no-checkout -- $origin $source
    if ($LASTEXITCODE -ne 0) { throw 'Colab source download failed.' }
    & $git -C $source checkout --detach $revision
    if ($LASTEXITCODE -ne 0) { throw 'Could not check out the pinned Colab release.' }
}
if (!(Test-Path -LiteralPath "$source\.git" -PathType Container)) {
    throw 'Existing Colab source folder is not a checkout. It was left unchanged.'
}
$remote = & $git -C $source remote get-url origin
if ($LASTEXITCODE -ne 0 -or $remote -cne $origin) { throw 'Unexpected Colab source repository.' }
$head = & $git -C $source rev-parse HEAD
if ($LASTEXITCODE -ne 0 -or $head -cne $revision) { throw 'Existing Colab checkout is at a different revision.' }
$changes = & $git -C $source status --porcelain
if ($LASTEXITCODE -ne 0 -or $changes) { throw 'Existing Colab source has local changes. It was left unchanged.' }

# Never let uv clean a pre-existing, unrelated Python environment.
if (Test-Path -LiteralPath $runtime) {
    $metadata = Join-Path $runtime 'pyvenv.cfg'
    if (!(Test-Path -LiteralPath $metadata -PathType Leaf) -or
        !(Select-String -LiteralPath $metadata -Pattern '^prompt = colab-mcp$' -Quiet) -or
        !(Select-String -LiteralPath $metadata -Pattern ('^home = ' + [regex]::Escape("$folder\python\")) -Quiet)) {
        throw 'The existing runtime is not a Maxwell Colab environment. It was left unchanged.'
    }
}

$saved = @($env:UV_PYTHON_INSTALL_DIR, $env:UV_PROJECT_ENVIRONMENT, $env:UV_CACHE_DIR)
try {
    $env:UV_PYTHON_INSTALL_DIR = Join-Path $folder 'python'
    $env:UV_PROJECT_ENVIRONMENT = $runtime
    $env:UV_CACHE_DIR = Join-Path $folder 'cache'
    $check = @()
    if (Test-Path -LiteralPath $server -PathType Leaf) { $check = @('--check') }
    & $UvPath sync --project $source --frozen --no-dev --no-editable --link-mode copy --python 3.13 --managed-python @check
    if ($LASTEXITCODE -ne 0) { throw 'Colab environment setup or verification failed.' }
} finally {
    $env:UV_PYTHON_INSTALL_DIR, $env:UV_PROJECT_ENVIRONMENT, $env:UV_CACHE_DIR = $saved
}
if (!(Test-Path -LiteralPath $server -PathType Leaf)) { throw 'Missing Colab MCP executable.' }
& "$runtime\Scripts\python.exe" -I -B -c "import sys, importlib.metadata as md; sys.exit(sys.version_info[:2] != (3, 13) or md.version('colab-mcp') != '1.0.1')"
if ($LASTEXITCODE -ne 0) { throw 'Colab MCP version verification failed.' }

if ($MaxwellOnly) {
    Write-Output 'Colab MCP 1.0.1 is ready for Maxwell. Restart Maxwell and use /colab. No provider settings were changed.'
    return
}
if (!(Test-ColabRegistration)) {
    & $agy mcp add colab -- $server
    if ($LASTEXITCODE -ne 0 -or !(Test-ColabRegistration)) { throw 'Antigravity registration failed.' }
}
Write-Output 'Colab MCP 1.0.1 is registered. Open Plugins & MCP in Maxwell to connect your notebook.'
