import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';

const manifestPath=process.env.PANE_TEST_MANIFEST;
assert.ok(manifestPath,'PANE_TEST_MANIFEST is required; daily Pane is never a test fallback');
const manifest=JSON.parse(readFileSync(manifestPath,'utf8'));
assert.equal(manifest.port,Number(manifest.port));assert.ok(manifest.port>=1024&&manifest.port!==18882&&manifest.port<=65535);
assert.equal(manifest.endpoint,`http://127.0.0.1:${manifest.port}/json/list`);
assert.ok(manifest.executable.replaceAll('\\','/').endsWith('/.runtime/test-pane/bin/CodexChatPaneTest.exe'));
const proof=JSON.parse(execFileSync('powershell',['-NoProfile','-Command',`
$m=Get-Content -Raw -LiteralPath $env:PANE_TEST_MANIFEST | ConvertFrom-Json
$main=Get-CimInstance Win32_Process -Filter "ProcessId=$($m.pid)"
$listeners=@(Get-NetTCPConnection -LocalPort $m.port -State Listen -ErrorAction Stop)
$owners=@($listeners | ForEach-Object { Get-CimInstance Win32_Process -Filter "ProcessId=$($_.OwningProcess)" })
$renderers=@(Get-CimInstance Win32_Process -Filter "Name='msedgewebview2.exe'" | Where-Object { $_.CommandLine -like '*--type=renderer*' -and $_.CommandLine.Contains($m.dataDirectory) })
[ordered]@{mainPath=$main.ExecutablePath;mainPid=$main.ProcessId;owners=@($owners | Select-Object ProcessId,ParentProcessId,CommandLine);rendererPids=@($renderers.ProcessId)} | ConvertTo-Json -Depth 4 -Compress
`],{encoding:'utf8'}));
assert.equal(proof.mainPath.toLowerCase(),manifest.executable.toLowerCase());assert.equal(proof.mainPid,manifest.pid);
assert.ok(proof.owners.length&&proof.owners.every(owner=>owner.CommandLine?.toLowerCase().replaceAll('\\','/').includes(manifest.dataDirectory.toLowerCase().replaceAll('\\','/'))),'debug port must belong to the separate test WebView user-data directory');
assert.ok(proof.rendererPids.length,'separate test renderer process must exist');
const tabs=await(await fetch(manifest.endpoint)).json();
const target=tabs.find(tab=>!tab.url.includes('?'));
assert.ok(target?.webSocketDebuggerUrl,'test main target missing');
const socket=new WebSocket(target.webSocketDebuggerUrl);
await new Promise((resolve,reject)=>{socket.addEventListener('open',resolve,{once:true});socket.addEventListener('error',reject,{once:true});});
const verified=new Promise((resolve,reject)=>{
  const timeout=setTimeout(()=>reject(Error('test identity timeout')),5000);
  socket.addEventListener('message',event=>{const data=JSON.parse(event.data);if(data.id===1){clearTimeout(timeout);resolve(data.result?.result?.value);}});
});
socket.send(JSON.stringify({id:1,method:'Runtime.evaluate',params:{expression:'window.__PANE_TEST_INSTANCE__',returnByValue:true}}));
const identity=await verified;socket.close();
assert.equal(identity?.identifier,'com.codexchatpane.isolated-test');assert.equal(identity?.pid,manifest.pid);assert.equal(identity?.token,manifest.token);assert.equal(identity?.dataDirectory.toLowerCase(),manifest.dataDirectory.toLowerCase());
export const testTarget=target;
export const testCdpEndpoint=manifest.endpoint;
export const testIdentity={...identity,port:manifest.port,browserPids:proof.owners.map(owner=>owner.ProcessId),rendererPids:proof.rendererPids};
