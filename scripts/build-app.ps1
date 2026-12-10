$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path -Parent $PSScriptRoot
Set-Location -LiteralPath $projectRoot
$env:CARGO_HOME = Join-Path $projectRoot '.runtime/cargo-home'
$env:CARGO_TARGET_DIR = Join-Path $projectRoot '.runtime/app-target'
$env:CARGO_INCREMENTAL = '1'
$cacheDirectory = Join-Path $projectRoot '.runtime/build-cache'
New-Item -ItemType Directory -Path $cacheDirectory -Force | Out-Null

function Get-BuildHash([string[]]$Paths) {
    $entries = foreach ($path in $Paths) {
        if (Test-Path -LiteralPath $path -PathType Container) {
            Get-ChildItem -LiteralPath $path -File -Recurse -Force
        } elseif (Test-Path -LiteralPath $path -PathType Leaf) {
            Get-Item -LiteralPath $path -Force
        }
    }
    $manifest = ($entries | Sort-Object FullName -Unique | ForEach-Object {
        $_.FullName + ':' + (Get-FileHash -LiteralPath $_.FullName -Algorithm SHA256).Hash
    }) -join "`n"
    $sha256 = [Security.Cryptography.SHA256]::Create()
    try {
        return ([BitConverter]::ToString($sha256.ComputeHash([Text.Encoding]::UTF8.GetBytes($manifest)))).Replace('-', '')
    } finally {
        $sha256.Dispose()
    }
}

function Test-BuildStamp([string]$Name, [string]$Hash) {
    $path = Join-Path $cacheDirectory $Name
    return (Test-Path -LiteralPath $path -PathType Leaf) -and ([IO.File]::ReadAllText($path) -eq $Hash)
}

$dependencyFiles = @('package.json', 'package-lock.json', '.npmrc')
$dependencyHash = Get-BuildHash $dependencyFiles
$installDependencies = !(Test-BuildStamp 'dependencies.sha256' $dependencyHash) -or
    !(Test-Path -LiteralPath 'node_modules/.package-lock.json') -or
    !(Test-Path -LiteralPath 'node_modules/vite/bin/vite.js')
if ($installDependencies) {
    Write-Host '[build] Install dependencies (manifest changed or dependencies missing)'
    [IO.File]::WriteAllText((Join-Path $cacheDirectory 'dependencies.sha256'), '')
    & npm.cmd ci --no-audit --no-fund
    if ($LASTEXITCODE -ne 0) { throw "Dependency installation failed: $LASTEXITCODE" }
    [IO.File]::WriteAllText((Join-Path $cacheDirectory 'dependencies.sha256'), $dependencyHash)
} else {
    Write-Host '[build] Dependencies unchanged; reuse node_modules'
}

$frontendFiles = @('index.html', 'src', 'public') + $dependencyFiles +
    @(Get-ChildItem -LiteralPath $projectRoot -File -Force | Where-Object {
        $_.Name -like 'vite.config.*' -or $_.Name -like '.env*'
    } | ForEach-Object { $_.FullName })
$frontendHash = Get-BuildHash $frontendFiles
$outputHash = Get-BuildHash @('dist')
if ($installDependencies -or !(Test-BuildStamp 'frontend.sha256' $frontendHash) -or
    !(Test-BuildStamp 'frontend-output.sha256' $outputHash) -or !(Test-Path -LiteralPath 'dist/index.html')) {
    Write-Host '[build] Frontend'
    & npm.cmd run build
    if ($LASTEXITCODE -ne 0) { throw "Frontend build failed: $LASTEXITCODE" }
    if (!(Test-Path -LiteralPath 'dist/index.html')) { throw 'Frontend build did not produce dist/index.html' }
    [IO.File]::WriteAllText((Join-Path $cacheDirectory 'frontend.sha256'), $frontendHash)
    [IO.File]::WriteAllText((Join-Path $cacheDirectory 'frontend-output.sha256'), (Get-BuildHash @('dist')))
} else {
    Write-Host '[build] Frontend unchanged; reuse dist'
}
$env:CODEX_CHAT_PANE_FRONTEND_BUILD = (Get-FileHash -LiteralPath 'dist/index.html' -Algorithm SHA256).Hash

Write-Host '[build] Standalone desktop app (shared dependency cache, isolated output)'
& cargo build --manifest-path src-tauri/Cargo.toml --bins --features custom-protocol --release --locked --offline
if ($LASTEXITCODE -ne 0) { throw "Rust build failed: $LASTEXITCODE" }

$outputDirectory = Join-Path $projectRoot '.runtime/bin'
New-Item -ItemType Directory -Path $outputDirectory -Force | Out-Null
foreach ($binary in @('CodexChatPane.exe', 'CodexChatPaneCli.exe')) {
    $builtApp = Join-Path $env:CARGO_TARGET_DIR "release/$binary"
    $outputApp = Join-Path $outputDirectory $binary
    if (!(Test-Path -LiteralPath $outputApp) -or
        (Get-FileHash -LiteralPath $builtApp).Hash -ne (Get-FileHash -LiteralPath $outputApp).Hash) {
        Copy-Item -LiteralPath $builtApp -Destination $outputApp -Force
    }
}
Write-Host '[build] Ready: .runtime/bin/CodexChatPane.exe and CodexChatPaneCli.exe'
