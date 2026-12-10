// Render current sources only inside the guarded test WebView.
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {testTarget} from './pane-test-target.mjs';
const read=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8');
const program=['dynamic.js','i18n.js','usage.js','codex-radar.js','codex-radar-view.js','chat-navigation.js','request-speed.js','chat-tree.js','app.js'].map(file=>read('src/'+file).replace(/^import .*;\r?\n/gm,'').replace(/^export /gm,'')).join('\n').replace('const nativeInvoke =','let nativeInvoke =');
const html=read('index.html').replace(/<script\b[\s\S]*?<\/script>/gi,'').replace(/<link\b[^>]*>/gi,'');
const socket=new WebSocket(testTarget.webSocketDebuggerUrl);
await new Promise((resolve,reject)=>{socket.addEventListener('open',resolve,{once:true});socket.addEventListener('error',reject,{once:true});});
let sequence=0;
const cdp=(method,params={})=>new Promise((resolve,reject)=>{const id=++sequence;const receive=e=>{const value=JSON.parse(e.data);if(value.id!==id)return;socket.removeEventListener('message',receive);value.error?reject(Error(JSON.stringify(value.error))):resolve(value.result);};socket.addEventListener('message',receive);socket.send(JSON.stringify({id,method,params}));});
const evaluate=async expression=>{const result=await cdp('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});assert.ok(!result.exceptionDetails,JSON.stringify(result.exceptionDetails));return result.result.value;};
const scenario=async()=>{
  const checks=[],check=(value,label)=>{if(!value)throw Error(label);checks.push(label);};
  setLanguage('zh');syncLiveTimers=()=>{};refreshSelectedChatMetrics=async()=>{};
  projects=[nativeProject({id:'project',name:'演示项目',path:'D:/demo',pathValid:true,count:3},0)];
  const make=(id,extra={})=>nativeChat({id,title:id,projectId:'project',projectMembership:'project',activityAt:Date.now(),updatedAt:Date.now(),executionStatus:'completed',codexUnread:false,...extra},0);
  chats=[make('父对话'),make('Side Chat',{attachedParentId:'父对话'}),make('普通子对话')];
  state.chatParents=new Map([['Side Chat','父对话'],['普通子对话','父对话']]);
  state.projectId='project';state.openProjectId='project';state.projectQuery=state.projectChatQuery=state.recentQuery='';state.chatDays=0;state.recentExcludedProjectIds=[];state.recentKeywordRules=[];state.projectChatLayout='inline';state.recentProjectMode='groups';state.showSideChats=true;
  nativeLoaded=true;render();
  check(projectRecentChats().length===3,'Side Chat initially participates in the visible range');
  state.showSideChats=false;render();
  check(projectRecentChats().map(c=>c.id).join(',').includes('普通子对话')&&!projectRecentChats().some(c=>c.attachedParentId),'hiding Side Chat keeps ordinary attached children');
  check(!projectChats('project').some(c=>c.attachedParentId),'Projects/Chats use the same Side Chat switch');
  state.mainSearchOpen=true;state.mainSearchScope='all';state.mainSearchQuery='Side';
  check(!mainSearchItems().some(item=>item.id==='Side Chat'),'search cannot reintroduce hidden Side Chat');
  state.mainSearchOpen=false;state.showSideChats=true;render();
  const display=document.querySelector('[data-action="open-chat-display"]');display.click();
  check(display.classList.contains('active'),'display button highlights while its menu is open');
  const choices=[...document.querySelectorAll('#context-menu [data-menu-action="toggle-chat-display"]')];
  check(choices[0].dataset.key==='showSideChats'&&choices.length===5,'Side Chat is the first of five display choices');
  const widths=choices.map(b=>b.querySelector('.context-menu-check').getBoundingClientRect().width);
  check(widths.every(w=>w>0&&Math.abs(w-widths[0])<.1),'all check slots reserve the same width, including disabled options');
  display.click();check(document.getElementById('context-menu').hidden&&!display.classList.contains('active'),'second display click closes and clears highlight');
  const rules=document.querySelector('[data-action="open-recent-rules"]');rules.click();
  check(document.getElementById('recent-rules-dialog').open&&rules.classList.contains('active'),'rules button highlights');
  rules.click();check(!document.getElementById('recent-rules-dialog').open&&!rules.classList.contains('active'),'rules button toggles closed');
  state.rateLimits={primary:{window_minutes:300,used_percent:8,resets_at:Date.now()/1000+1800},secondary:{window_minutes:10080,used_percent:95,resets_at:Date.now()/1000+86400}};
  render();
  for(const theme of ['dark','light']){
    document.documentElement.dataset.theme=theme;
    const rings=[...document.querySelectorAll('.status-quota .quota-ring')],numbers=[...document.querySelectorAll('.status-quota .quota-percent')];
    check(rings.length===2&&numbers.length===2,'two rings and two percentages: '+theme);
    check(rings[0].getAttribute('aria-label').startsWith('5h:')&&rings[1].getAttribute('aria-label').startsWith('W:'),'outer 5h and inner Week order: '+theme);
    check(rings.every((ring,i)=>getComputedStyle(ring).backgroundImage.includes(getComputedStyle(numbers[i]).color)),'percentage colors match their own rings: '+theme);
    check(getComputedStyle(numbers[0]).color!==getComputedStyle(numbers[1]).color,'independent green/red percentages: '+theme);
  }
  state.rateLimits={primary:{window_minutes:10080,used_percent:20,resets_at:Date.now()/1000+86400}};render();
  check(document.querySelectorAll('.status-quota .quota-ring').length===1,'a single quota keeps one ring');
  state.rateLimits={primary:{window_minutes:300,used_percent:8,resets_at:Date.now()/1000+1800},secondary:{window_minutes:10080,used_percent:95,resets_at:Date.now()/1000+86400}};render();
  document.documentElement.dataset.theme='dark';
  window.__v010Capture=document.documentElement.outerHTML;
  return checks;
};
try{
  const checks=await evaluate(`(async()=>{
    const frame=document.createElement('iframe');frame.id='v010-check';frame.style.cssText='position:fixed;inset:0;width:650px;height:650px;border:0;z-index:999999';document.body.append(frame);
    const isolated=frame.contentDocument;isolated.open();isolated.write(${JSON.stringify(html)});isolated.close();
    const style=isolated.createElement('style');style.textContent=${JSON.stringify(read('src/styles.css'))};isolated.head.append(style);
    const values=new Map(),storage={getItem:key=>values.get(key)??null,setItem:(key,value)=>values.set(key,String(value))};
    const noop=()=>0;
    const mockWindow=new Proxy(frame.contentWindow,{get(target,key){if(['__TAURI__','__TAURI_INTERNALS__'].includes(key))return undefined;const value=Reflect.get(target,key,target);return typeof value==='function'?value.bind(target):value;}});
    return await(async(document,window,localStorage,setTimeout,clearTimeout,setInterval,clearInterval,requestAnimationFrame,ResizeObserver,Event,MouseEvent,KeyboardEvent)=>{
      const appVersion='0.10.0';${program}
      return await (${scenario.toString()})();
    })(isolated,mockWindow,storage,noop,noop,noop,noop,noop,class{observe(){}disconnect(){}},frame.contentWindow.Event,frame.contentWindow.MouseEvent,frame.contentWindow.KeyboardEvent);
  })()`);
  mkdirSync(new URL('../.runtime/v010/',import.meta.url),{recursive:true});
  for(const theme of ['dark','light']){
    await evaluate(`(()=>{const f=document.getElementById('v010-check');f.style.width='320px';f.contentDocument.documentElement.dataset.theme='${theme}';})()`);
    const {data}=await cdp('Page.captureScreenshot',{format:'png',clip:{x:0,y:0,width:320,height:650,scale:1}});writeFileSync(new URL(`../.runtime/v010/layout-${theme}.png`,import.meta.url),Buffer.from(data,'base64'));
  }
  console.log(JSON.stringify(checks,null,2));
}finally{await evaluate("document.getElementById('v010-check')?.remove()").catch(()=>{});socket.close();}
