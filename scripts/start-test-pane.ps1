param([int]$Port = 18984, [switch]$ChatTreeFixture)
$ErrorActionPreference = 'Stop'
$paneRoot = Split-Path -Parent $PSScriptRoot
Set-Location -LiteralPath $paneRoot
if ($Port -eq 18882 -or $Port -lt 1024 -or $Port -gt 65535) { throw 'Use a dedicated test port, never the daily Pane port' }
if (Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue) { throw "Port $Port is already occupied; no fallback is allowed" }
$testRoot = Join-Path $paneRoot '.runtime/test-pane'
$testHome = Join-Path $testRoot 'home'
if ($ChatTreeFixture) {
    $testHome = Join-Path $testRoot ('chat-tree-fixture-' + [Guid]::NewGuid().ToString('N'))
    & node tests/chat-tree-api.mjs --seed $testHome
    if ($LASTEXITCODE -ne 0) { throw 'Chat tree fixture creation failed' }
}
$testData = Join-Path $testHome '.codex-chat-pane'
$testBin = Join-Path $testRoot 'bin'
New-Item -ItemType Directory -Path $testData,$testBin -Force | Out-Null
[IO.File]::WriteAllText((Join-Path $testData 'settings.toml'), "remoteDebuggingPort = $Port`nwindowMode = 'normal'`ncodexMcpEnabled = false`n")
$env:CARGO_HOME = Join-Path $paneRoot '.runtime/cargo-home'
$env:CARGO_TARGET_DIR = Join-Path $paneRoot '.runtime/app-target'
$env:TAURI_CONFIG = '{"identifier":"com.codexchatpane.isolated-test","productName":"CodexChatPane Isolated Test"}'
& npm.cmd run build
if ($LASTEXITCODE -ne 0) { throw 'Test frontend build failed' }
& cargo build --manifest-path src-tauri/Cargo.toml --bins --features custom-protocol --release --locked --offline
if ($LASTEXITCODE -ne 0) { throw 'Test instance build failed' }
$testExe = Join-Path $testBin 'CodexChatPaneTest.exe'
Copy-Item -LiteralPath (Join-Path $env:CARGO_TARGET_DIR 'release/CodexChatPane.exe') -Destination $testExe -Force
Copy-Item -LiteralPath (Join-Path $env:CARGO_TARGET_DIR 'release/CodexChatPaneCli.exe') -Destination $testBin -Force
if ((Get-Item -LiteralPath $testExe).VersionInfo.ProductName -ne 'CodexChatPane Isolated Test') { throw 'Test configuration was not embedded; refusing to start' }
$testToken = [Guid]::NewGuid().ToString()
$testStart = New-Object Diagnostics.ProcessStartInfo
$testStart.FileName = $testExe
$testStart.WorkingDirectory = $testBin
$testStart.UseShellExecute = $false
$testStart.WindowStyle = [Diagnostics.ProcessWindowStyle]::Hidden
$testStart.EnvironmentVariables['CODEX_HOME'] = $testHome
$testStart.EnvironmentVariables['PANE_TEST_TOKEN'] = $testToken
$testStart.EnvironmentVariables['WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS'] = '--force-device-scale-factor=1'
$testProcess = [Diagnostics.Process]::Start($testStart)
$testManifest = [ordered]@{ pid=$testProcess.Id; executable=$testExe; dataDirectory=$testData; token=$testToken; port=$Port; endpoint="http://127.0.0.1:$Port/json/list"; sha256=(Get-FileHash -LiteralPath $testExe).Hash; frontendSha256=(Get-FileHash -LiteralPath 'dist/index.html').Hash; startedAt=(Get-Date).ToString('o') }
$manifestPath = Join-Path $testRoot 'instance.json'
[IO.File]::WriteAllText($manifestPath, ($testManifest | ConvertTo-Json))
$testManifest | ConvertTo-Json
Write-Host "PANE_TEST_MANIFEST=$manifestPath"
