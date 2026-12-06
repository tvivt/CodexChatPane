// The daily target receives only one lightweight version read, never test code.
import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
import {testTarget,testIdentity} from './pane-test-target.mjs';
async function connect(target){
  const socket=new WebSocket(target.webSocketDebuggerUrl);let next=0;const pending=new Map();
  await new Promise((resolve,reject)=>{socket.addEventListener('open',resolve,{once:true});socket.addEventListener('error',reject,{once:true});});
  socket.addEventListener('message',event=>{const data=JSON.parse(event.data);if(pending.has(data.id)){pending.get(data.id)(data);pending.delete(data.id);}});
  return {socket,call:(method,params)=>new Promise(resolve=>{const id=++next;pending.set(id,resolve);socket.send(JSON.stringify({id,method,params}));})};
}
const isolated=await connect(testTarget);
const dailyTabs=await(await fetch('http://127.0.0.1:18882/json/list')).json();
const daily=await connect(dailyTabs.find(tab=>!tab.url.includes('?')));
const busy=isolated.call('Runtime.evaluate',{expression:'(()=>{const start=performance.now(),at=Date.now();while(performance.now()-start<1200){}return {at,end:Date.now()};})()',returnByValue:true});
await new Promise(resolve=>setTimeout(resolve,80));
const sent=Date.now(),start=performance.now();
const version=await daily.call('Runtime.evaluate',{expression:'document.querySelector(".window-name")?.title',returnByValue:true});
const latency=performance.now()-start,interval=(await busy).result.result.value;
isolated.socket.close();daily.socket.close();
assert.ok(sent>interval.at&&sent<interval.end,'daily version read must overlap the isolated busy task');
assert.match(version.result.result.value,/CodexChatPane v/);assert.ok(latency<500,'daily version read must not queue behind the isolated 1200ms task');
const proof={testPid:testIdentity.pid,browserPids:testIdentity.browserPids,rendererPids:testIdentity.rendererPids,port:testIdentity.port,isolatedBusyMs:interval.end-interval.at,dailyVersion:version.result.result.value,dailyVersionLatencyMs:latency};
writeFileSync('.runtime/test-pane/isolation-proof.json',JSON.stringify(proof,null,2));console.log(JSON.stringify(proof));
