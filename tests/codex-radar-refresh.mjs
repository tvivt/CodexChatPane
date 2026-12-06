import assert from 'node:assert/strict';
import {createRadarStore} from '../src/codex-radar.js';

const models=[{id:'gpt-6.2-sol',name:'GPT-6.2-Sol',efforts:['ultra']}];
const payload={
  tests:{rows:[{model:models[0].id,effort:'ultra',score150:135,cost_usd:1,model_elapsed_seconds:20}]},
  ratings:{models:[{id:models[0].id+'-ultra',average:5.9,count:12}]},
  speed:{items:[{model:models[0].id,outputTokS:42}]},
};
let time=1_800_000, failure=null;
const calls=[],gaps=[];let savedCache=null;
const storage={getItem:()=>savedCache,setItem:(_,value)=>{savedCache=value;}};
const store=createRadarStore({readModels:async()=>models,readSource:async id=>{
  calls.push(id);if(id===failure||failure==='all')throw Error('HTTP 000 (curl Some(28))');return payload[id];
},storage,pause:async ms=>{gaps.push(ms);},now:()=>time});
await store.enter();
const original=store.snapshot();
assert.equal(original.refreshedAt,time);
for(const id of ['tests','ratings','speed']) {
  failure=id;time++;
  await store.refresh();
  assert.deepEqual(store.snapshot().sources[id].values,original.sources[id].values,`${id} failures keep all previous values`);
  assert.ok(store.snapshot().sources[id].error);
}
failure=null;
payload.speed={status:'warming',items:[]};
const beforeWarming=store.snapshot().sources.speed;
await store.refresh();
assert.deepEqual(store.snapshot().sources.speed.values,beforeWarming.values,'warming cannot erase known model speeds');
assert.equal(store.snapshot().sources.speed.successAt,beforeWarming.successAt,'old speeds retain their real successful time');
assert.ok(store.snapshot().sources.speed.error);
payload.speed={items:[]};await store.refresh();
assert.deepEqual(store.snapshot().sources.speed.values,beforeWarming.values,'a temporarily empty speed response keeps old speeds');

const saved={tests:original.sources.tests,ratings:original.sources.ratings,speed:{values:{},successAt:time,error:null}};
const recoveryCalls=[];
const recovery=createRadarStore({readModels:async()=>models,now:()=>time,storage:{getItem:()=>JSON.stringify(saved),setItem(){}},pause:async()=>{},
  readSource:async id=>{recoveryCalls.push(id);return id==='speed'?{items:[{model:models[0].id,outputTokS:43}]}:payload[id];},
});
await recovery.enter();
assert.deepEqual(recoveryCalls,['speed'],'legacy empty speed cache must not suppress recovery for thirty minutes');
assert.equal(recovery.snapshot().sources.speed.values[models[0].id],43);
const recoveredCount=recoveryCalls.length;await recovery.enter();
assert.equal(recoveryCalls.length,recoveredCount,'successful sources still use their normal cache');

const lastCallCount=calls.length,lastGapCount=gaps.length;
payload.speed={items:[{model:models[0].id,outputTokS:0}]};
await store.refresh();
assert.equal(store.snapshot().sources.speed.values[models[0].id],0,'a real measured zero replaces old data');
assert.deepEqual(calls.slice(lastCallCount),['tests','ratings','speed']);
assert.deepEqual(gaps.slice(lastGapCount),[500,500],'only the gaps between actual JSON requests wait');
const cachedCalls=calls.length,cachedGaps=gaps.length;await store.enter();
assert.equal(calls.length,cachedCalls);assert.equal(gaps.length,cachedGaps,'cache-only hover has no request gaps');
const beforeCachedTime=store.snapshot().refreshedAt;time++;await store.enter();
assert.equal(store.snapshot().refreshedAt,beforeCachedTime,'cached hover does not invent a refresh time');
const previousSources=store.snapshot().sources;time++;failure='all';await store.refresh();
assert.equal(store.snapshot().refreshedAt,time,'a failed manual attempt still updates the overall time');
for(const id of ['tests','ratings','speed'])assert.equal(store.snapshot().sources[id].successAt,previousSources[id].successAt,'success timestamps remain truthful');
const restarted=createRadarStore({readModels:async()=>models,readSource:async()=>{throw Error('not expected');},storage});
assert.equal(restarted.snapshot().refreshedAt,time,'overall refresh time survives restart');
time+=30*60*1000;failure=null;await store.enter();assert.equal(store.snapshot().refreshedAt,time,'automatic stale-cache refresh updates the same clock');
console.log('Radar stale-value, empty-speed recovery and request-gap checks passed');
