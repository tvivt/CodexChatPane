import assert from 'node:assert/strict';
import {createCodexRadar} from '../src/codex-radar-view.js';
const callbacks={},calls=[];let visible=false,cycle,deferShow=null,clock=1000;
const originalNow=Date.now;Date.now=()=>clock;
let expanded='false';
const eventTarget=attribute=>({closest:selector=>selector.includes(attribute)?eventTarget(attribute):null,matches:selector=>selector.includes(attribute),getBoundingClientRect:()=>({left:10,top:10,right:30,bottom:30}),setAttribute(key,value){if(key==='aria-expanded')expanded=value;}});
const trigger=eventTarget('[data-radar-trigger]');
function surface(popup){
 const events={};
 const panel={querySelector:()=>null,querySelectorAll:()=>[],setAttribute(){},innerHTML:''};
 const document={querySelector:()=>trigger,createElement:()=>panel,getElementById:()=>({append(){}}),addEventListener:(kind,fn)=>{(events[kind]??=[]).push(fn);},documentElement:{addEventListener(){}}};
 const invoke=async(command,args)=>{
  calls.push({command,args});
  if(command==='hide_codex_radar'){visible=false;if(args?.dismiss)callbacks['codex-radar-dismissed']?.({});callbacks['codex-radar-visibility']?.({payload:false});}
  if(command==='codex_radar_visible')return visible;
  if(command==='show_codex_radar'){
   if(deferShow)return await new Promise(resolve=>{deferShow=resolve;});
   visible=true;callbacks['codex-radar-open']?.({});callbacks['codex-radar-visibility']?.({payload:true});return true;
  }
  if(command==='get_codex_radar_models')return [{id:'gpt-6-sol',name:'GPT-6-Sol',efforts:['high']}];
  if(command==='read_codex_radar_source'){
   if(args.source==='speed'){cycle?.();return {items:[{model:'gpt-6-sol',outputTokS:10}]};}
   return args.source==='tests'?{rows:[]}:{models:[]};
  }
 };
 const view=createCodexRadar({document,window:{setTimeout(){throw Error('no hover timer');},addEventListener:(kind,fn)=>{(events[kind]??=[]).push(fn);},__TAURI__:{event:{listen:async(name,fn)=>{callbacks[name]=fn;}}}},invoke,language:()=> 'zh',enabled:()=>true,popup});
 const fire=(kind,attribute,key)=>{for(const fn of events[kind]||[])fn({target:eventTarget(attribute),key,preventDefault(){},stopImmediatePropagation(){}});};
 return {view,panel,fire,events};
}
const main=surface(false),popup=surface(true),tick=async()=>{for(let i=0;i<20;i++)await Promise.resolve();};
await main.view.start();await popup.view.start();assert.match(popup.panel.innerHTML,/data-radar-close aria-label="关闭">×/);
const reads=()=>calls.filter(c=>c.command==='read_codex_radar_source').length;
for(const kind of ['pointerover','pointermove','pointerout','focusin','focusout'])main.fire(kind,'[data-radar-trigger]');
await new Promise(resolve=>setTimeout(resolve,400));assert.equal(visible,false);assert.equal(reads(),0,'hidden startup and hover beyond the old delay never request JSON');
await new Promise(resolve=>{cycle=resolve;main.fire('click','[data-radar-trigger]');});await tick();assert.equal(visible,true);assert.equal(expanded,'true');assert.equal(reads(),3);
for(const kind of ['pointerleave','pointerout','blur']){main.fire(kind,'[data-radar-trigger]');popup.fire(kind,'#codex-radar-panel');}
await tick();assert.equal(visible,true,'leaving either surface or focus keeps the popup open');
main.fire('click','[data-radar-trigger]');await tick();assert.equal(visible,false);assert.equal(expanded,'false');assert.equal(reads(),3);
main.fire('focusin','[data-radar-trigger]');main.fire('keydown','[data-radar-trigger]','Enter');await tick();assert.equal(visible,false,'focus and keydown do not duplicate native button activation');
main.fire('click','[data-radar-trigger]');await tick();assert.equal(visible,true);assert.equal(reads(),3,'native keyboard click toggles once and reuses fresh cache');
popup.fire('click','[data-radar-close]');await tick();assert.equal(visible,false);assert.equal(expanded,'false');
main.fire('click','[data-radar-trigger]');await tick();assert.equal(visible,true,'first click after × reopens without a pointer leave');
popup.fire('click','[data-radar-link]');await tick();assert.equal(calls.at(-1).command,'open_codex_radar','the link keeps its existing entry');
const before=reads();
await new Promise(resolve=>{cycle=resolve;popup.fire('click','[data-radar-refresh]');});await tick();
assert.equal(reads(),before+3,'manual refresh still reads all three JSON sources');
main.fire('click','[data-radar-trigger]');await tick();clock+=31*60*1000;
assert.equal(reads(),before+3,'closing never refreshes');
await new Promise(resolve=>{cycle=resolve;main.fire('click','[data-radar-trigger]');});await tick();assert.equal(reads(),before+6,'actual stale-cache opening refreshes once');
popup.fire('keydown','#codex-radar-panel','Escape');await tick();assert.equal(visible,false);assert.equal(expanded,'false');
deferShow=true;main.fire('click','[data-radar-trigger]');await tick();assert.equal(expanded,'true');
main.fire('click','[data-radar-trigger]');await tick();deferShow(true);deferShow=null;await tick();assert.equal(expanded,'false','late show completion cannot undo a second click closing');
assert.ok(!calls.some(call=>call.command==='set_codex_radar_hover'));
for(const surface of [main,popup])assert.ok(!['pointerover','pointerout','pointerenter','pointerleave','focusin','focusout','blur'].some(kind=>surface.events[kind]?.length),'no automatic hover/focus visibility paths remain');
Date.now=originalNow;
console.log('Radar click toggle, keyboard single activation, ×/Escape synchronization, stale/fresh cache, late completion, link and refresh checks passed');
