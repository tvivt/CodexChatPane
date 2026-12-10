# Run with powershell -NoProfile -File tests/build-app.ps1. Uses fake npm/cargo in an isolated fixture.
$ErrorActionPreference = 'Stop'
$buildScript = Join-Path (Split-Path -Parent $PSScriptRoot) 'scripts/build-app.ps1'
$fixtureRoot = Join-Path ([IO.Path]::GetTempPath()) ('codex-pane-build-test-' + [Guid]::NewGuid().ToString('N'))
$originalLocation = Get-Location
$originalEnvironment = @{}
foreach ($name in @('CARGO_HOME', 'CARGO_TARGET_DIR', 'CARGO_INCREMENTAL', 'CODEX_CHAT_PANE_FRONTEND_BUILD')) {
    $originalEnvironment[$name] = [Environment]::GetEnvironmentVariable($name, 'Process')
}
$global:buildScriptTestCalls = @{ install = 0; frontend = 0; cargo = 0; failInstall = $false; failFrontend = $false }

function Write-FixtureFile([string]$Path, [string]$Content) {
    $fullPath = Join-Path $fixtureRoot $Path
    New-Item -ItemType Directory -Path (Split-Path -Parent $fullPath) -Force | Out-Null
    [IO.File]::WriteAllText($fullPath, $Content)
}

function npm.cmd {
    $global:LASTEXITCODE = 0
    if ($args[0] -eq 'ci') {
        $global:buildScriptTestCalls.install++
        if ($global:buildScriptTestCalls.failInstall) { $global:LASTEXITCODE = 1; return }
        Write-FixtureFile 'node_modules/.package-lock.json' '{}'
        Write-FixtureFile 'node_modules/vite/bin/vite.js' '// fake vite'
    } elseif ($args[0] -eq 'run' -and $args[1] -eq 'build') {
        $global:buildScriptTestCalls.frontend++
        if ($global:buildScriptTestCalls.failFrontend) { $global:LASTEXITCODE = 1; return }
        Write-FixtureFile 'dist/index.html' '<script src="/assets/app.js"></script>'
        Write-FixtureFile 'dist/assets/app.js' ([IO.File]::ReadAllText((Join-Path $fixtureRoot 'src/app.js')))
    } else { throw "Unexpected npm arguments: $args" }
}

function cargo {
    if ($env:CARGO_INCREMENTAL -ne '1') { throw 'Incremental compilation was not enabled' }
    $global:buildScriptTestCalls.cargo++
    Write-FixtureFile '.runtime/app-target/release/CodexChatPane.exe' 'fake executable'
    $global:LASTEXITCODE = 0
}

function Assert-Counts([int]$Install, [int]$Frontend, [int]$Cargo) {
    if ($global:buildScriptTestCalls.install -ne $Install -or
        $global:buildScriptTestCalls.frontend -ne $Frontend -or
        $global:buildScriptTestCalls.cargo -ne $Cargo) {
        throw "Unexpected calls: $($global:buildScriptTestCalls | ConvertTo-Json -Compress)"
    }
}

function Invoke-FixtureBuild { & (Join-Path $fixtureRoot 'scripts/build-app.ps1') }

try {
    Write-FixtureFile 'package.json' '{}'
    Write-FixtureFile 'package-lock.json' '{}'
    Write-FixtureFile 'index.html' '<html></html>'
    Write-FixtureFile 'src/app.js' 'v1'
    Write-FixtureFile 'scripts/placeholder' ''
    Copy-Item -LiteralPath $buildScript -Destination (Join-Path $fixtureRoot 'scripts/build-app.ps1')
    Invoke-FixtureBuild
    Assert-Counts 1 1 1
    $outputTime = (Get-Item -LiteralPath (Join-Path $fixtureRoot '.runtime/bin/CodexChatPane.exe')).LastWriteTimeUtc
    Invoke-FixtureBuild
    Assert-Counts 1 1 2
    if ((Get-Item -LiteralPath (Join-Path $fixtureRoot '.runtime/bin/CodexChatPane.exe')).LastWriteTimeUtc -ne $outputTime) {
        throw 'Unchanged executable was copied again'
    }
    Write-FixtureFile 'src-tauri/src/main.rs' '// rust-only change'
    Invoke-FixtureBuild
    Assert-Counts 1 1 3
    Write-FixtureFile 'src/app.js' 'v2'
    Invoke-FixtureBuild
    Assert-Counts 1 2 4
    Move-Item -LiteralPath (Join-Path $fixtureRoot 'dist/assets/app.js') -Destination (Join-Path $fixtureRoot 'asset-backup.js')
    Invoke-FixtureBuild
    Assert-Counts 1 3 5
    Write-FixtureFile '.env.production' 'VITE_TEST=changed'
    Invoke-FixtureBuild
    Assert-Counts 1 4 6
    Write-FixtureFile 'package-lock.json' '{"changed":true}'
    $global:buildScriptTestCalls.failInstall = $true
    $failed = $false
    try { Invoke-FixtureBuild } catch { $failed = $_.Exception.Message -like 'Dependency installation failed:*' }
    if (!$failed) { throw 'Dependency failure was not propagated' }
    Assert-Counts 2 4 6
    # Reverting the lockfile after a failed install must not reuse its old success stamp.
    Write-FixtureFile 'package-lock.json' '{}'
    $global:buildScriptTestCalls.failInstall = $false
    Invoke-FixtureBuild
    Assert-Counts 3 5 7
    Write-FixtureFile 'src/app.js' 'v3'
    $global:buildScriptTestCalls.failFrontend = $true
    $failed = $false
    try { Invoke-FixtureBuild } catch { $failed = $_.Exception.Message -like 'Frontend build failed:*' }
    if (!$failed) { throw 'Frontend failure was not propagated' }
    Assert-Counts 3 6 7
    $global:buildScriptTestCalls.failFrontend = $false
    Invoke-FixtureBuild
    Assert-Counts 3 7 8
    Move-Item -LiteralPath (Join-Path $fixtureRoot 'node_modules') -Destination (Join-Path $fixtureRoot 'node_modules-backup')
    Invoke-FixtureBuild
    Assert-Counts 4 8 9
    Write-Host "PASS: cache hits, source changes, missing artifacts/dependencies, and failure recovery. Fixture: $fixtureRoot"
} finally {
    Set-Location -LiteralPath $originalLocation.Path
    foreach ($name in $originalEnvironment.Keys) {
        [Environment]::SetEnvironmentVariable($name, $originalEnvironment[$name], 'Process')
    }
}
