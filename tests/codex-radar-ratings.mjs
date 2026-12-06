import assert from 'node:assert/strict';
import {createRadarStore,radarMarkup} from '../src/codex-radar.js';

const efforts=['ultra','max','xhigh','high','medium','low'];
const models=['astra','sol'].map(family=>({id:'gpt-6.2-'+family,name:'GPT-6.2-'+family,efforts}));
const votes=[
  ['astra','ultra',9.9,10],['astra','max',9.2,11],['astra','xhigh',8.8,40],
  ['astra','high',8.5,9],['astra','medium',8.2,12],['astra','low',7.1,20],
  ['sol','ultra',9.5,15],['sol','max',9.0,20],['sol','xhigh',8.0,30],
  ['sol','high',7.8,30],['sol','medium',7.5,20],['sol','low',0,11],
];
const payload={
  tests:{rows:models.flatMap(model=>efforts.map((effort,i)=>({model:model.id,effort,score150:98.5+i,cost_usd:1,model_elapsed_seconds:38})))},
  ratings:{models:[...votes.map(([family,effort,average,count])=>({id:`gpt-6.2-${family}-${effort}`,average,count})),
    {id:'gpt-unknown-ultra',average:99,count:1000},{id:'gpt-6.2-astra-unsupported',average:100,count:1000}]},
  speed:{items:[{model:models[0].id,outputTokS:43.3},{model:models[1].id,outputTokS:0}]},
};
const store=createRadarStore({readModels:async()=>models,readSource:async id=>payload[id],pause:async()=>{}});
await store.enter();
const snapshot=store.snapshot(),markup=radarMarkup(snapshot);
const cards=html=>[...html.matchAll(/class="radar-rating" data-rating-model="([^"]+)" data-rating-effort="([^"]+)" data-rating-count="(\d+)"[^>]*>.*?class="radar-rating-score">([\d.]+)<\/strong>/g)].map(m=>({id:m[1],effort:m[2],count:Number(m[3]),score:m[4]}));
const ranked=cards(markup);
assert.equal(ranked.length,6);
assert.deepEqual(ranked.map(r=>r.id+'-'+r.effort),[
  'gpt-6.2-sol-ultra','gpt-6.2-astra-max','gpt-6.2-sol-max','gpt-6.2-astra-xhigh','gpt-6.2-astra-medium','gpt-6.2-sol-xhigh',
]);
assert.ok(ranked.every(r=>r.count>10),'ten voters are excluded; eleven are eligible');
assert.equal(ranked[0].score,'9.5');
assert.ok(markup.indexOf('radar-ratings')<markup.indexOf('<details'));
assert.ok(!markup.includes(' title='));
for(const row of markup.match(/<div class="radar-effort-row".*?<\/div>/g))assert.equal((row.match(/class="radar-value"/g)||[]).length,3,'expanded rows contain only test score, cost and elapsed time');
assert.ok(markup.includes('98.5')&&!markup.includes('098.5'),'fixed-width score fields do not pad with zeros');
assert.ok(markup.includes('class="radar-speed-value">43.3</span>')&&!markup.includes('043.3'));

const empty={...snapshot,sources:{...snapshot.sources,ratings:{...snapshot.sources.ratings,values:{}}}};
assert.equal(cards(radarMarkup(empty)).length,0,'a short or empty eligible list is not filled with low-sample entries');
empty.sources.ratings.values['gpt-6.2-sol\u001flow']={average:0,count:11};
assert.equal(cards(radarMarkup(empty))[0].score,'0.0');
const stale={...snapshot,sources:{...snapshot.sources,ratings:{...snapshot.sources.ratings,error:'offline'}}};
const oldMarkup=radarMarkup(stale);
assert.deepEqual(cards(oldMarkup),ranked,'failed refreshes retain the old leaderboard');
assert.ok(oldMarkup.split('</header>')[0].includes('radar-source-state error')&&!oldMarkup.includes('radar-stale'));
console.log('Radar six-entry community ranking, voter threshold and compact fields checks passed');
