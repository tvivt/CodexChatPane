import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdirSync, readFileSync, writeFileSync} from 'node:fs';
import {basename, dirname, join, resolve} from 'node:path';
import {DatabaseSync} from 'node:sqlite';

const names={discussion:'讨论',issue:'状态栏卡顿',reproduce:'复现',check:'检查桌面窄窗口内的很长对话标题',later:'另一个分支',foreign:'外项目同名',unknown:'未同步',loose:'无项目'};
const fixtureRoot=resolve('.runtime/test-pane');
const isFixture=path=>dirname(path).toLowerCase()===fixtureRoot.toLowerCase()&&/^chat-tree-fixture-[a-f0-9]{32}$/.test(basename(path));
if(process.argv[2]==='--seed') {
  const root=resolve(process.argv[3]);assert.ok(isFixture(root));mkdirSync(root);
  const db=new DatabaseSync(join(root,'state_5.sqlite'));
  db.exec('CREATE TABLE threads (id TEXT PRIMARY KEY,title TEXT,name TEXT,created_at INTEGER,updated_at INTEGER,archived INTEGER,rollout_path TEXT,source TEXT,thread_source TEXT,cwd TEXT,project_id TEXT)');
  const insert=db.prepare("INSERT INTO threads VALUES (?1,?2,NULL,?3,?3,0,'','vscode','user',?4,?5)");
  const at=Math.floor(Date.now()/1000);
  for(const [id,title] of Object.entries(names))insert.run(id,title,at,root,id==='foreign'?'same-name':id==='unknown'?null:'primary');
  db.close();
  writeFileSync(join(root,'.codex-global-state.json'),JSON.stringify({'local-projects':{primary:{name:'同名',rootPaths:[root]},'same-name':{name:'同名',rootPaths:[root]}},'project-order':['primary','same-name'],'projectless-thread-ids':['loose']}));
  mkdirSync(join(root,'.codex-chat-pane'));
  const folders=['primary\u001f验证','primary\u001f验证/桌面'];
  writeFileSync(join(root,'.codex-chat-pane','folders.json'),JSON.stringify({recentIncludedChatIds:Object.keys(names),localChatFolders:folders,openChatFolders:folders,chats:{check:{folder:'验证/桌面'}}}));
  const pane=new DatabaseSync(join(root,'.codex-chat-pane','pane.sqlite'));
  pane.exec(readFileSync(new URL('../src-tauri/src/storage/schema.sql',import.meta.url),'utf8'));
  for(const name of ['usage_insert','usage_update','usage_delete','metadata_insert','metadata_update'])pane.exec(`DROP TRIGGER IF EXISTS ${name}`);
  for(const name of ['usage_log_analysis','usage_log_sources','usage_reports','usage_days','usage_metadata','usage_title_totals','usage_round_details'])pane.exec(`DROP TABLE IF EXISTS ${name}`);
  pane.exec('PRAGMA user_version=2');
  pane.prepare("INSERT INTO meta VALUES('folder_layout_extra',?)").run(JSON.stringify({recentIncludedChatIds:Object.keys(names),openChatFolders:folders}));
  for(const [i,key] of folders.entries())pane.prepare("INSERT INTO local_folders VALUES('chat',?,?)").run(key,i);
  pane.prepare("INSERT INTO chat_prefs(chat_id,folder) VALUES('check','验证/桌面')").run();
  pane.close();
  process.exit(0);
}

const {testTarget,testIdentity}=await import('./pane-test-target.mjs');
const root=dirname(testIdentity.dataDirectory);
assert.ok(isFixture(root),'Start a fresh isolated test Pane with -ChatTreeFixture');
const sourceFile=join(root,'state_5.sqlite'),originalSource=readFileSync(sourceFile);
const manifest=JSON.parse(readFileSync(process.env.PANE_TEST_MANIFEST,'utf8'));
const cli=join(dirname(manifest.executable),'CodexChatPaneCli.exe');
const api=(action,params,version=1)=>new Promise((resolve,reject)=>{
  const child=spawn(cli,[],{env:{...process.env,CODEX_HOME:root},windowsHide:true});
  let stdout='';child.stdout.setEncoding('utf8').on('data',value=>stdout+=value);
  child.on('error',reject).on('close',code=>{try{const reply=JSON.parse(stdout);assert.equal(code,reply.ok?0:1);resolve(reply);}catch(error){reject(error);}});
  child.stdin.end(JSON.stringify({action,params,version}));
});
const attach=(parentId,...chatIds)=>api('chat.attach',{parentId,chatIds});
const connect=async url=>{
  const socket=new WebSocket(url);
  await new Promise((resolve,reject)=>{socket.addEventListener('open',resolve,{once:true});socket.addEventListener('error',reject,{once:true});});
  let sequence=0;
  const cdp=(method,params={})=>new Promise((resolve,reject)=>{
    const id=++sequence;
    const receive=event=>{
      const data=JSON.parse(event.data);if(data.id!==id)return;socket.removeEventListener('message',receive);
      if(data.error||data.result?.exceptionDetails)reject(Error(JSON.stringify(data.error||data.result.exceptionDetails)));else resolve(data.result);
    };
    socket.addEventListener('message',receive);socket.send(JSON.stringify({id,method,params}));
  });
  return {cdp,close:()=>socket.close(),evaluate:async expression=>(await cdp('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true})).result.value};
};
const main=await connect(testTarget.webSocketDebuggerUrl);
const {cdp,evaluate}=main;
const read=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8');
const html=read('index.html').replace(/<script\b[\s\S]*?<\/script>/gi,'').replace(/<link\b[^>]*>/gi,'');
const program=['dynamic.js','i18n.js','usage.js','usage-preload.js','codex-radar.js','codex-radar-view.js','chat-navigation.js','request-speed.js','chat-tree.js','app.js']
  .map(file=>read('src/'+file).replace(/^import .*;\r?\n/gm,'').replace(/^export /gm,'')).join('\n');
const allowed=['get_tool_config','get_ui_preferences','patch_ui_preferences','get_catalog_snapshot','get_folder_layout','get_chat_tree','change_chat_tree','open_chat_tree_picker'];
const mount=()=>evaluate(`(()=>{
  window.chatTreeFrame?.remove();
  const frame=document.createElement('iframe');frame.style.cssText='position:fixed;inset:0;width:100%;height:100%;border:0;z-index:999999';document.body.append(frame);window.chatTreeFrame=frame;
  const target=frame.contentDocument;target.open();target.write(${JSON.stringify(html)});target.close();
  const style=target.createElement('style');style.textContent=${JSON.stringify(read('src/styles.css'))};target.head.append(style);
  const tauri=window.__TAURI__,allowed=new Set(${JSON.stringify(allowed)});
  const proxy=new Proxy(frame.contentWindow,{get(native,key){
    if(key==='__PANE_TEST_INSTANCE__')return undefined;
    if(key==='__TAURI__')return {core:{invoke:(name,args)=>allowed.has(name)?tauri.core.invoke(name,args):Promise.resolve(null)},event:tauri.event};
    const value=Reflect.get(native,key,native);return typeof value==='function'?value.bind(native):value;
  }});
  new Function('document','window',${JSON.stringify(`const appVersion=${JSON.stringify(JSON.parse(read('package.json')).version)};\n${program}`)})(target,proxy);
  return true;
})()`);
const inFrame=expression=>`((document)=>{return (${expression})})(window.chatTreeFrame.contentDocument)`;
const waitFor=async expression=>{
  const end=Date.now()+4000;
  while(Date.now()<end){const value=await evaluate(expression);if(value)return value;await new Promise(resolve=>setTimeout(resolve,25));}
  const summary=await evaluate(`window.chatTreeFrame?.contentDocument.body.innerText.slice(0,400)`);
  throw Error('Test view did not update: '+expression+'\n'+summary);
};
const invoke=(name,args={})=>evaluate(`window.__TAURI__.core.invoke(${JSON.stringify(name)},${JSON.stringify(args)})`);
const changeError=(action,ids,parentId,revision)=>evaluate(`window.__TAURI__.core.invoke('change_chat_tree',${JSON.stringify({action,ids,parentId,revision})}).then(()=>null,error=>error.code)`);
const pickerTarget=async()=>(await (await fetch(manifest.endpoint)).json()).find(target=>target.url.includes('chat-tree-picker=1'));
async function waitPicker(open) {
  const end=Date.now()+8000;
  while(Date.now()<end) {
    const target=await pickerTarget();
    if(Boolean(target)===open) return target;
    await new Promise(resolve=>setTimeout(resolve,25));
  }
  throw Error('Isolated picker did not '+(open?'open':'close'));
}
let picker;
const openPicker=async(scope,id,mode)=>{
  await evaluate(inFrame(`(document.querySelector(${JSON.stringify(scope+' [data-chat="'+id+'"]')}).dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,clientX:35,clientY:120})),document.querySelector('[data-menu-action="chat-tree-${mode}"]').closest('.context-submenu').querySelector('.context-submenu-trigger').click(),document.querySelector('[data-menu-action="chat-tree-${mode}"]').click(),true)`));
  if (mode==='root') return;
  const target=await waitPicker(true);
  const url=new URL(target.webSocketDebuggerUrl), mainUrl=new URL(testTarget.webSocketDebuggerUrl);
  assert.equal(url.host,mainUrl.host);
  picker=await connect(url);
  const end=Date.now()+8000;
  while(Date.now()<end) {
    if(await picker.evaluate(`window.__TAURI__?.window.getCurrentWindow().label==='chat-tree-picker' && !!document.querySelector('#target-picker[open] input')`))return;
    await new Promise(resolve=>setTimeout(resolve,25));
  }
  throw Error('Isolated picker did not load');
};
const search=query=>picker.evaluate(`((input)=>{input.value=${JSON.stringify(query)};input.dispatchEvent(new Event('input',{bubbles:true}));return true;})(document.querySelector('#target-picker input'))`);
const choose=id=>picker.evaluate(`(document.querySelector('#target-picker [data-value="${id}"]').click(), true)`);
const confirm=()=>picker.evaluate(`(document.querySelector('[data-action="confirm-chat-tree-target"]').click(), true)`);
const bounds=connection=>connection.evaluate(`(async()=>{const w=__TAURI__.window.getCurrentWindow(),p=await w.outerPosition(),s=await w.outerSize();return [p.x,p.y,s.width,s.height];})()`);
const pickerClosed=async()=>{await waitPicker(false);picker.close();};
const structure='.inline-project-chats', recent='.project-recent-list';
const hasDepth=(scope,id,depth)=>inFrame(`!!document.querySelector('${scope} [data-chat="${id}"][data-chat-depth="${depth}"]')`);
const setArchived=(id,value)=>{
  const source=new DatabaseSync(sourceFile);try{source.prepare('UPDATE threads SET archived=? WHERE id=?').run(Number(value),id);}finally{source.close();}
};
if(process.argv[2]==='--archive-restart') {
  const saved=await invoke('get_chat_tree');
  assert.equal(saved.parents.reproduce,'issue');
  await mount();
  await waitFor(hasDepth(structure,'reproduce',0));await waitFor(hasDepth(recent,'reproduce',0));
  await openPicker(structure,'reproduce','attach');await search('状态栏卡顿');
  assert.equal(await picker.evaluate(`Boolean(document.querySelector('#target-picker [data-value="issue"]'))`),false);
  await picker.evaluate(`(document.querySelector('[data-action="cancel-chat-tree-target"]').click(),true)`);await pickerClosed();
  setArchived('issue',false);await mount();
  await waitFor(hasDepth(structure,'reproduce',1));await waitFor(hasDepth(recent,'reproduce',1));
  assert.deepEqual(await invoke('get_chat_tree'),saved);
  main.close();
  console.log('Native isolated process restart: archived parent hidden, child remains at top level; restoring parent reconnects both layouts without a relationship write.');
  process.exit(0);
}
const initial=await invoke('get_chat_tree');assert.deepEqual(initial,{revision:0,parents:{}});
const openStructureChatBranches=['separate','inline'].flatMap(layout=>
  ['discussion','issue','reproduce','later'].map(id=>JSON.stringify([[layout,'primary','normal',''],id])));
await invoke('patch_ui_preferences',{patch:{projectChatLayout:'separate',openStructureChatBranches}});
await mount();
await waitFor(inFrame(`Boolean(document.querySelector('.project-chat-structure [data-chat="discussion"]'))`));
const first=await attach('discussion','issue');
assert.deepEqual(first,{version:1,ok:true,result:{parentId:'discussion',changed:['issue'],unchanged:[]}});
assert.deepEqual((await attach('discussion','issue','issue')).result,{parentId:'discussion',changed:[],unchanged:['issue']});
assert.equal((await attach('discussion','later','foreign')).error.code,'different_project');
assert.equal((await attach('issue','later','discussion')).error.code,'cycle');
assert.equal((await attach('discussion','unknown')).error.code,'membership_unknown');
assert.equal((await attach('discussion','loose')).error.code,'different_project');
assert.equal((await attach('discussion')).error.code,'invalid_params');
assert.equal((await api('chat.delete',{})).error.code,'unknown_action');
assert.equal((await api('chat.attach',{},9)).error.code,'unsupported_version');
assert.equal(await changeError('chat-tree-attach',['issue','later'],'discussion'),'target_current_parent');
assert.deepEqual(await invoke('get_chat_tree'),{revision:1,parents:{issue:'discussion'}});
await waitFor(inFrame(`document.querySelector('.project-chat-structure [data-chat="issue"]')?.dataset.chatDepth==='1'`));
// Actual UI picker and terminal write are started together against the same SQLite file.
await openPicker('.project-chat-structure','reproduce','attach');
assert.equal(await evaluate(inFrame(`document.querySelector('#target-picker').open`)),false,'picker is outside the main WebView');
assert.equal(await picker.evaluate(`Boolean(document.querySelector('#target-picker [data-value="foreign"]'))`),false);
assert.equal(await picker.evaluate(`document.activeElement===document.querySelector('#target-picker input')`),true,'picker initially focuses its search');
await search('状态栏卡顿');await choose('issue');
const mainBefore=await bounds(main), pickerBefore=await bounds(picker);
const pickerState=()=>picker.evaluate(`(()=>{const d=document.querySelector('#target-picker');return [d.querySelector('input').value,d.querySelector('[aria-pressed="true"]')?.dataset.value,d.querySelector('.chat-tree-picker-list').scrollTop,[...d.querySelectorAll('[aria-expanded]')].map(x=>[x.dataset.branchKey,x.getAttribute('aria-expanded')])];})()`);
const stateBefore=await pickerState();
const position=await picker.evaluate(`(async()=>{ const monitors=await __TAURI__.window.availableMonitors();return monitors.map(m=>m.workArea);})()`);
const other=position.find(({position,size})=>pickerBefore[0]<position.x||pickerBefore[0]>=position.x+size.width||pickerBefore[1]<position.y||pickerBefore[1]>=position.y+size.height);
const destination=other?[other.position.x+32,other.position.y+32]:[pickerBefore[0]+48,pickerBefore[1]+32];
await picker.evaluate(`__TAURI__.window.getCurrentWindow().setPosition(new __TAURI__.dpi.PhysicalPosition(${destination[0]},${destination[1]}))`);
const after=await bounds(picker);
assert.deepEqual(after.slice(0,2),destination);
assert.deepEqual(await bounds(main),mainBefore,'moving the independent native window does not move Pane');
assert.deepEqual(await pickerState(),stateBefore,'native position change retains query, selected row, scroll and disclosure');
console.log('Independent window position (native physical pixels, programmatic move):',JSON.stringify({main:mainBefore,before:pickerBefore,after,monitorCount:position.length,crossMonitor:Boolean(other)}));
assert.deepEqual(await invoke('get_chat_tree'),{revision:1,parents:{issue:'discussion'}});
const [external]=await Promise.all([attach('reproduce','check'),confirm()]);
await pickerClosed();
assert.equal(external.ok,true);
const full={check:'reproduce',issue:'discussion',reproduce:'issue'};
await waitFor(inFrame(`document.querySelector('.project-chat-structure [data-chat="check"][data-chat-depth="3"]')&&true`));
await waitFor(inFrame(`document.querySelector('.project-recent-list [data-chat="check"][data-chat-depth="3"]')&&true`));
assert.deepEqual(await invoke('get_chat_tree'),{revision:3,parents:full});
assert.deepEqual((await attach('later','discussion','issue','discussion')).result,{parentId:'later',changed:['discussion'],unchanged:['issue']});
await waitFor(inFrame(`document.querySelector('.project-chat-structure [data-chat="check"][data-chat-depth="4"]')&&true`));
await evaluate(inFrame(`(document.querySelector('.project-layout-toggle').click(), true)`));
await waitFor(inFrame(`document.querySelector('.inline-project-chats [data-chat="check"][data-chat-depth="4"]')&&true`));
await waitFor(`__TAURI__.core.invoke('get_ui_preferences').then(p=>p.projectChatLayout==='inline')`);
await cdp('Page.reload');
await waitFor(`Boolean(window.__TAURI__?.core && document.body)`);
await mount();
await waitFor(inFrame(`document.querySelector('.inline-project-chats [data-chat="check"][data-chat-depth="4"]')&&true`));
assert.deepEqual(await invoke('get_chat_tree'),{revision:4,parents:{...full,discussion:'later'}});
assert.equal(await changeError('chat-tree-attach',['check','issue'],'discussion'),'target_current_parent');
assert.deepEqual(await invoke('get_chat_tree'),{revision:4,parents:{...full,discussion:'later'}});
assert.deepEqual(readFileSync(sourceFile),originalSource,'UI and CLI only write Pane data');
setArchived('issue',true);await mount();
await waitFor(hasDepth(structure,'reproduce',0));await waitFor(hasDepth(recent,'reproduce',0));
await waitFor(hasDepth(recent,'check',1));
assert.equal(await changeError('chat-tree-attach',['check'],'issue'),'target_unavailable');
assert.deepEqual(await invoke('get_chat_tree'),{revision:4,parents:{...full,discussion:'later'}});
await openPicker(structure,'reproduce','root');
await waitFor(`__TAURI__.core.invoke('get_chat_tree').then(view=>!Object.hasOwn(view.parents,'reproduce'))`);
const detached=await invoke('get_chat_tree');
assert.equal(detached.revision,5);assert.ok(!detached.parents.reproduce);
setArchived('issue',false);await mount();
await waitFor(hasDepth(structure,'issue',2));await waitFor(hasDepth(structure,'reproduce',0));
await waitFor(hasDepth(recent,'check',1));
assert.deepEqual(await invoke('get_chat_tree'),detached,'restoring an archived ancestor honors a detach made while it was hidden');
assert.equal((await attach('issue','reproduce')).ok,true);
await waitFor(hasDepth(structure,'check',4));
if(process.env.PANE_TREE_SCREENSHOT) {
  await openPicker('.inline-project-chats','check','attach');
  await picker.cdp('Emulation.setDeviceMetricsOverride',{width:320,height:500,deviceScaleFactor:1,mobile:false});
  try {
    await search('状态栏卡顿');await choose('issue');
    const {data}=await picker.cdp('Page.captureScreenshot',{format:'png',captureBeyondViewport:true});
    writeFileSync(process.env.PANE_TREE_SCREENSHOT,Buffer.from(data,'base64'));
  } finally {await picker.cdp('Emulation.clearDeviceMetricsOverride');}
  await picker.evaluate(`(document.querySelector('[data-action="cancel-chat-tree-target"]').click(),true)`);
  await pickerClosed();
}
await openPicker('.inline-project-chats','check','attach');await search('状态栏卡顿');await choose('issue');await confirm();
await pickerClosed();
await waitFor(inFrame(`Boolean(document.querySelector('.inline-project-chats [data-chat="check"][data-chat-display-parent="issue"]'))`));
assert.deepEqual(await invoke('get_chat_tree'),{revision:7,parents:{...full,discussion:'later',check:'issue'}});
await openPicker('.inline-project-chats','issue','root');
await waitFor(inFrame(`document.querySelector('.inline-project-chats [data-chat="issue"]')?.dataset.chatDepth==='0'`));
assert.deepEqual(await invoke('get_chat_tree'),{revision:8,parents:{check:'issue',reproduce:'issue',discussion:'later'}});
const source=new DatabaseSync(sourceFile);
const prune=()=>invoke('change_chat_tree',{ids:['check'],action:'prune',parentId:''});
source.exec("UPDATE threads SET archived=1 WHERE id='check'");
assert.equal((await prune()).parents.check,'issue');
source.exec("UPDATE threads SET project_id=NULL WHERE id='check'");
assert.equal((await prune()).parents.check,'issue');
source.exec("UPDATE threads SET project_id='same-name',archived=0 WHERE id='check'");
assert.deepEqual(await prune(),{revision:9,parents:{reproduce:'issue',discussion:'later'}});
source.exec("UPDATE threads SET project_id='primary' WHERE id='check'");
source.close();
assert.equal((await attach('discussion','issue','check')).ok,true,'CLI allows mixed mounted and top-level sources');
assert.equal((await attach('reproduce','check')).ok,true);
setArchived('check',true);
const chain=await invoke('get_chat_tree');
assert.equal(await changeError('chat-tree-dissolve',['issue'],'',chain.revision-1),'tree_changed');
assert.deepEqual(await invoke('get_chat_tree'),chain,'a stale dissolve commits no edits');
const direct=await invoke('change_chat_tree',{ids:['issue','reproduce'],action:'chat-tree-dissolve',parentId:'',revision:chain.revision});
assert.deepEqual(direct.parents,{issue:'discussion',check:'reproduce',discussion:'later'},'dissolving one level preserves the child subtree and the selected branch parent');
assert.equal((await attach('issue','reproduce')).ok,true);
const ready=await invoke('get_chat_tree');
const all=await invoke('change_chat_tree',{ids:['issue'],action:'chat-tree-dissolve-all',parentId:'',revision:ready.revision});
assert.deepEqual(all.parents,{issue:'discussion',discussion:'later'},'recursive dissolution includes archived descendants');
setArchived('check',false);
assert.equal((await attach('issue','reproduce')).ok,true);
if(process.env.PANE_TREE_RESTART_ARCHIVED==='1')setArchived('issue',true);
main.close();
console.log('Chat tree CLI and Pane: atomic failures, duplicate request, overlapping UI/CLI commits, live three-view sync, persisted reload, move and detach retain the subtree.');
console.log(JSON.stringify(first));
