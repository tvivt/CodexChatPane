import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {join,dirname} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {testTarget,testIdentity} from './pane-test-target.mjs';

const root=dirname(testIdentity.dataDirectory);
assert.match(root,/chat-tree-fixture-[a-f0-9]{32}$/,'Use a disposable chat tree fixture');
const source=readFileSync(join(root,'state_5.sqlite'));
const socket=new WebSocket(testTarget.webSocketDebuggerUrl);
await new Promise((resolve,reject)=>{socket.addEventListener('open',resolve,{once:true});socket.addEventListener('error',reject,{once:true});});
let sequence=0;
const evaluate=expression=>new Promise((resolve,reject)=>{
  const id=++sequence;
  const receive=event=>{const message=JSON.parse(event.data);if(message.id!==id)return;socket.removeEventListener('message',receive);const result=message.result;if(message.error||result?.exceptionDetails)reject(Error(JSON.stringify(message.error||result.exceptionDetails)));else resolve(result.result.value);};
  socket.addEventListener('message',receive);socket.send(JSON.stringify({id,method:'Runtime.evaluate',params:{expression,awaitPromise:true,returnByValue:true}}));
});
const invoke=(command,args={})=>evaluate(`__TAURI__.core.invoke(${JSON.stringify(command)},${JSON.stringify(args)})`);
const rejection=(command,args)=>evaluate(`__TAURI__.core.invoke(${JSON.stringify(command)},${JSON.stringify(args)}).then(()=>null,error=>String(error))`);
try {
  const prefs=await invoke('get_ui_preferences');
  await invoke('patch_ui_preferences',{patch:{...prefs,fontRow:16,recentStatus:'working'}});
  const db=new DatabaseSync(join(testIdentity.dataDirectory,'pane.sqlite'),{readOnly:true});
  const organization=['local_folders','folder_project_order','project_prefs','chat_prefs','dynamic_store','chat_parents'];
  const history=['usage_requests','usage_threads','usage_indexed_ranges','quota_samples','quota_ack','quota_notice_scan','quota_notice_seen','quota_derivations','quota_event_alias','quota_card_history','quota_card_sync','quota_log_files','quota_log_months','quota_log_range','price_history'];
  const tables=Object.fromEntries([...organization,...history].map(name=>[name,db.prepare(`SELECT * FROM ${name}`).all()]));
  const extra=JSON.parse(db.prepare("SELECT value FROM meta WHERE key='folder_layout_extra'").get().value);db.close();
  const ids=Array.from({length:5},(_,i)=>`01a21c1b-1291-7613-92c5-${i.toString(16).padStart(12,'0')}`);
  tables.chat_parents=[];
  tables.chat_prefs=ids.map((chat_id,i)=>({chat_id,folder:'',starred:1,manual_order:i,error_read_key:'',opened_at:null,recent_pin:'',last_title:`Import ${i}`}));
  const file={format:'CodexChatPane.data',version:1,tables,chatTitles:Object.fromEntries(ids.map((id,i)=>[id,`Import ${i}`])),organizationExtra:extra,organizationPreferences:{recentChatOrder:ids,recentProjectOrder:['primary']}};
  const path=join(root,'native-storage-import.json');
  const save=()=>writeFileSync(path,JSON.stringify(file));save();
  const preview=await invoke('inspect_data_import',{path});
  assert.equal(preview.missingCount,5);assert.equal(preview.sampleMissingTitles.length,3);assert.equal(preview.catalogUnavailable,false);
  writeFileSync(path,JSON.stringify(file)+' ');
  assert.match(await rejection('apply_data_import',{path,expectedHash:preview.contentHash}),/变化/);save();
  const result=await invoke('apply_data_import',{path,expectedHash:preview.contentHash});assert.ok(result.inserted>=5);assert.ok(result.backupPath.includes('before-import'));
  const after=await invoke('get_ui_preferences');assert.deepEqual(after.recentChatOrder,ids);assert.equal(after.recentStatus,'working');assert.equal(after.fontRow,16,'data import keeps tool preferences');
  const layout=await invoke('get_folder_layout');assert.equal(Object.keys(layout.chats).length,5);assert.equal(layout.chats[ids[0]].starred,true);
  file.tables.chat_parents=[{child:ids[0],parent:ids[0]}];save();assert.match(await rejection('inspect_data_import',{path}),/循环/);
  file.tables.chat_parents=[];file.tables.usage_requests=[{account:'fixture',source:'',thread_id:ids[0],response_id:'bad',turn_id:null,settled_at:1,model:'gpt-6-sol',service_tier:null,input_tokens:-1,cached_tokens:0,output_tokens:0,reasoning_tokens:null,cache_write_tokens:null}];save();
  const invalid=await invoke('inspect_data_import',{path});assert.match(await rejection('apply_data_import',{path,expectedHash:invalid.contentHash}),/CHECK constraint/);
  assert.deepEqual(await invoke('get_folder_layout'),layout,'failed transaction keeps organization');
  assert.deepEqual(readFileSync(join(root,'state_5.sqlite')),source,'Codex catalog remains untouched');
  const appSource=readFileSync(new URL('../src/app.js',import.meta.url),'utf8');
  const settings=appSource.slice(appSource.indexOf('function settingsChoice('),appSource.indexOf('function renderTitlebar('));
  const rows=await evaluate(`(()=>{
    const ui=(parts,...values)=>parts.reduce((s,p,i)=>s+p+(values[i]??''),'');
    const markup=new Function('ui','t','state','nativeInvoke','icon','language','codexMcpEnabled','FONT_STEP','formatFont','esc',${JSON.stringify(settings+'; return renderSettingsPane();')})(ui,s=>s,{fontRow:16,fontPane:14},()=>{},()=>'',()=>'zh',false,1,String,String);
    const box=document.createElement('div');box.innerHTML=markup;
    return Array.from(box.querySelectorAll('.settings-row')).filter(r=>r.querySelector('[data-action="import-config"],[data-action="import-data"]')).map(r=>({text:r.textContent,buttons:[...r.querySelectorAll('button')].map(b=>b.dataset.action)}));
  })()`);
  assert.deepEqual(rows.map(r=>r.buttons),[['import-config','export-config'],['import-data','export-data']]);assert.ok(rows[0].text.includes('配置'));assert.ok(rows[1].text.includes('数据库'));
  console.log('Storage native IPC: preferences, five missing IDs/three titles, hash binding, organization import, config preservation, backup, cycle rejection, atomic rollback and separate Import/Export settings passed.');
} finally {socket.close();}
