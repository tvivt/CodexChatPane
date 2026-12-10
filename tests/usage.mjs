import assert from 'node:assert/strict';
import {setLanguage,configureLanguagePersistence} from '../src/i18n.js';
import {createUsageView, createQuotaNoticeView, quotaNoticeMarkup, resetCardsTip, usageSortedRows, usageTrendPoints, usageCycleRanges, usageCalendarRange, usageCycleLabel, usageModelColor, usageRangeCovered} from '../src/usage.js';

const now = new Date(2026,9,23,12).getTime();
const tip = resetCardsTip({reset_credits:{availableCount:3,credits:[
  {status:'available',expiresAt:(now+2*86400000)/1000},
  {status:'available',expiresAt:(now+3600000)/1000}
]}},now);
assert.ok(tip.includes('重置卡：3 张'));
assert.ok(tip.indexOf('(-1h0m)') < tip.indexOf('(-2d0h)'));
assert.ok(tip.includes('部分卡片到期时间未知'));
assert.equal(resetCardsTip(null),'重置卡：未知');
const start = new Date(2026,9,22,10).getTime(), end = new Date(2026,9,23,10).getTime();
const cycle = {id:'1-10080',minutes:10080,startedAt:start,observedStart:start,endedAt:end,boundaryFrom:end-60000,boundaryTo:end,scheduledReset:end+86400000,resetType:'early',startResetType:'card',outcome:'unknown',remaining:60,remainingKnown:true,observedConsumed:40,incomplete:false,acknowledged:false};
const notice = quotaNoticeMarkup([cycle]);
const noticeTimeText=markup=>markup.match(/<time[^>]*>(.*?)<\/time>/)[1].replace(/<[^>]*>/g,'');
assert.ok(notice.includes('额度提前重置'));
assert.ok(quotaNoticeMarkup([{...cycle,remaining:0,remainingKnown:false}]).includes('剩余 <strong>—</strong>'),'an unobserved balance is not presented as a real zero');
const cardNotice = quotaNoticeMarkup([{...cycle,resetType:'card'}]);
assert.ok(cardNotice.includes('<strong class="quota-notice-type">重置卡重置</strong>') && !cardNotice.includes('额度提前重置'));
assert.ok(cardNotice.includes('data-quota-dismiss="1-10080"'), 'card reclassification retains the notice identity');
assert.ok(quotaNoticeMarkup([{...cycle,resetType:'card',acknowledged:true}]).includes('重置卡重置'), 'dismissed events remain available in history');
assert.equal(noticeTimeText(notice),'2026-10-23 10:00','notice header uses the actual cycle ending with its full year');
assert.ok(notice.includes('剩余 <strong>60%</strong>') && notice.includes('开始 <strong>2026-10-22 10:00</strong>'));
const longNotice=quotaNoticeMarkup([{...cycle,startedAt:end-60000-(5*24+5)*3600000}]);
assert.ok(longNotice.split('</header>')[0].includes('(5d5h)'), 'duration sits beside the ending date in the header');
const unknownNotice=quotaNoticeMarkup([{...cycle,startedAt:null}]);
assert.ok(unknownNotice.includes('开始 <strong>—</strong>') && unknownNotice.includes('(—)'), 'unobserved starts are not invented');
assert.ok(!notice.includes('来源未知') && !notice.includes('推测') && !notice.includes('已确认'));
assert.ok(notice.includes('data-quota-dismiss="1-10080"'));
assert.ok(quotaNoticeMarkup([{...cycle,resetType:'natural'}]).includes('<strong class="quota-notice-type">自然重置</strong>'));
const pendingNotice=quotaNoticeMarkup([{...cycle,resetType:'natural_pending'}]);
assert.ok(!pendingNotice.includes('尚待确认')&&!pendingNotice.includes('预计')&&!noticeTimeText(pendingNotice).includes('≈'),'pending resets use the same concise display without accuracy notes');
assert.ok(!pendingNotice.split('</header>')[0].includes('自然重置')&&pendingNotice.includes('quota-notice-period"><strong class="quota-notice-type">自然重置</strong>'),'the reset type moves to the second line');
assert.match(quotaNoticeMarkup([]), /data-quota-action="prev"[^>]*disabled.*<time.*暂无额度通知.*data-quota-action="next"[^>]*disabled.*data-quota-dismiss=.*quota-notice-footer.*data-quota-action="details"/s);
const currentYear=new Date().getFullYear();
const noticeRange=(from,to,extra={})=>noticeTimeText(quotaNoticeMarkup([{...cycle,startedAt:from,endedAt:to,...extra}]));
const localAt=(year,month,day)=>new Date(year,month-1,day,20,25,59).getTime();
assert.equal(noticeRange(localAt(currentYear,11,25),localAt(currentYear,12,2)),`${currentYear}-12-02 20:25`);
assert.equal(noticeRange(localAt(currentYear-1,12,28),localAt(currentYear,1,4)),`${currentYear}-01-04 20:25`);
assert.equal(noticeRange(localAt(currentYear-1,11,25),localAt(currentYear-1,12,2)),`${currentYear-1}-12-02 20:25`);
assert.equal(noticeRange(null,localAt(currentYear,12,2)),`${currentYear}-12-02 20:25`,'a missing cycle start does not affect its known ending');
assert.equal(noticeRange(localAt(currentYear,11,25),localAt(currentYear,12,2),{resetTimeEstimated:true}),`${currentYear}-12-02 20:25`);
const combined=quotaNoticeMarkup([{...cycle,noticeId:'3'},{...cycle,id:'2-300',minutes:300,noticeId:'3'}]);
assert.equal((combined.match(/<section>/g)||[]).length,1,'one reset affecting both windows produces one notification');
assert.ok(combined.includes('data-quota-dismiss="3"') && !combined.includes('W / 5h'), 'window labels are omitted');
assert.match(quotaNoticeMarkup([{...cycle,id:'5h-only',minutes:300}]), /暂无额度通知/);

const earlier={...cycle,id:'old',startedAt:start-2*86400000,observedStart:start-2*86400000,endedAt:start-86400000,startResetType:null,resetType:null};
const current={...cycle,id:'live',startedAt:end,observedStart:end,endedAt:null,startResetType:'early'};
const short={...current,id:'short',minutes:300};
const allCycles=[current,cycle,earlier,short];
assert.equal(usageCycleLabel(cycle,true,now),'2026年 10-22 10:00 - 10-23 10:00 (1d0h)');
assert.equal(usageCycleLabel({...cycle,resetType:'natural_pending'},true,now),'2026年 10-22 10:00 - 预计 10-23 10:00 (预计 1d0h)');
assert.equal(usageCycleLabel(current,true,end+5*3600000),'2026年 10-23 10:00 进行中 (0d5h)');
assert.equal(usageCycleLabel({...cycle,startedAt:new Date(2025,11,31,12).getTime(),endedAt:new Date(2026,0,2,12).getTime(),boundaryFrom:null},true,now),'2025年 12-31 12:00 - 01-02 12:00 (2d0h)');
assert.equal(usageCycleLabel({...cycle,startedAt:null},true,now),'本期：截至 10月23日 10:00 · 额度记录始于 10月22日 10:00','an observed prefix cannot invent a duration since first use');
assert.equal(usageCycleLabel({...cycle,startedAt:null,endedAt:null},true,now),'计费周期待确认 · 额度记录始于 10月22日 10:00');
assert.equal(usageCycleLabel({startedAt:null,endedAt:null},true,now),'计费周期待确认');
configureLanguagePersistence(false);
setLanguage('en');
assert.equal(usageCycleLabel({...cycle,startedAt:null,endedAt:null},true,now),'Billing period unconfirmed · Quota records since Oct 22 10:00');
setLanguage('zh');
configureLanguagePersistence(true);
const actualPeriod={...cycle,startedAt:new Date(2026,10,6,21,3,20).getTime(),endedAt:new Date(2026,10,7,2,47,34,232).getTime(),resetType:'card',remaining:59};
assert.equal(usageCycleLabel(actualPeriod,true,now),'2026年 11-06 21:03 - 11-07 02:47 (0d5h)');
assert.equal(usageCycleLabel({...current,startedAt:new Date(2026,10,26,20,25).getTime()},true,new Date(2026,10,28,20,25).getTime()),'2026年 11-26 20:25 进行中 (2d0h)');
const afterIdle={...current,startedAt:actualPeriod.endedAt+35768};
assert.deepEqual(usageCycleRanges([actualPeriod,afterIdle],['all']),[{from:actualPeriod.startedAt,to:actualPeriod.endedAt},{from:afterIdle.startedAt,to:null}],'selection retains the idle gap between closing and first use');
assert.deepEqual(usageCycleRanges(allCycles,['old','current']),[{from:earlier.startedAt,to:earlier.endedAt},{from:end,to:null}]);
assert.deepEqual(usageCycleRanges(allCycles,['all']),[{from:earlier.startedAt,to:earlier.endedAt},{from:start,to:null}],'adjacent selected ranges merge, gaps do not');
assert.deepEqual(usageCycleRanges(allCycles,['short']),[],'5h cycles never enter W statistics');
assert.ok(usageRangeCovered([{from:start,to:end},{from:end,to:null}],{from:start,to:null}),'merged periods reuse adjacent indexed ranges');
assert.ok(!usageRangeCovered([{from:start,to:end-1},{from:end,to:null}],{from:start,to:null}),'a real indexing gap stays unknown');
assert.equal(usageCalendarRange('week','2026-10-23').from,new Date(2026,9,19).getTime());
assert.equal(usageCalendarRange('week','2026-10-23').to,new Date(2026,9,26).getTime());
assert.equal(usageCalendarRange('month','2026-10-23').to,new Date(2026,10,1).getTime());
assert.deepEqual(usageCalendarRange('all','invalid'),{from:null,to:null});
assert.throws(()=>usageCalendarRange('day','invalid'));
const totals={input:100,cached:90,output:10,reasoning:5,requests:1,conversations:1,subagentRequests:0,costUsd:.01,mainUsd:.01,subagentUsd:0,unpricedRequests:0,estimatedRequests:0};
const row={key:'p',label:'<Project>',project:'A&B',models:['gpt-6.1-sol'],totals,modelTotals:[{model:'gpt-6.1-sol',totals}]};
const sample={totals,rows:[row],projects:[{key:'p',label:'A&B'},{key:'',label:'无项目对话'}],models:['gpt-6.1-sol'],modelTotals:row.modelTotals,trend:[],warnings:[],priceDate:'2026-10-23',undatedRequests:0,totalRows:1};
const pricedNotice=quotaNoticeMarkup([cycle],new Map([[cycle.id,{data:sample}]]));
assert.ok(pricedNotice.includes('&lt;Project&gt;') && !pricedNotice.includes('><Project><'), 'model labels are escaped');
assert.ok(pricedNotice.includes('>110</span>') && pricedNotice.includes('$0.0100') && !pricedNotice.includes('≈') && !pricedNotice.includes('110 Token'), 'tokens are input plus output, their unit appears only in the heading, and API amounts omit the approximate sign');
const shortModels=quotaNoticeMarkup([cycle],new Map([[cycle.id,{data:{...sample,rows:[{...row,key:'a',label:'gpt-6-astra'},{...row,key:'b',label:'GPT-6.1-sol'},{...row,key:'c',label:'local-gpt-model'}]}}]]));
assert.ok(shortModels.includes('title="gpt-6-astra">6-astra</span>')&&shortModels.includes('title="GPT-6.1-sol">6.1-sol</span>')&&shortModels.includes('>local-gpt-model</span>'),'only the leading GPT prefix is hidden and the original model stays in its tooltip');
assert.ok(!pricedNotice.includes('<small>')&&pricedNotice.includes('>缓存率</span><span>Token 占比</span>')&&pricedNotice.includes('>90.0%</span>'), 'cache rate gets its own column and small-print breakdown is removed');
assert.ok(pricedNotice.includes('>100.0%</span>') && pricedNotice.includes('输入 token：100'), 'model share and exact counts remain available');
const otherTotals={...totals,input:50,cached:0,output:40,reasoning:20,costUsd:.02};
const mixedNotice=quotaNoticeMarkup([cycle],new Map([[cycle.id,{data:{...sample,totals:{...totals,input:150,output:50,cached:90,reasoning:25,costUsd:.03},rows:[row,{...row,key:'other',label:'Other',totals:otherTotals}]}}]]));
assert.ok(mixedNotice.includes('55.0%') && mixedNotice.includes('45.0%'), 'model percentages use input plus output across the cycle');
assert.match(mixedNotice,/quota-notice-total.*>60.0%<\/span>/s,'the total cache rate uses cumulative cached input divided by cumulative input');
assert.match(mixedNotice,/quota-notice-total.*>100.0%<\/span>/s,'the total uses the same share column');
const unpricedNotice=quotaNoticeMarkup([cycle],new Map([[cycle.id,{data:{...sample,totals:{...totals,unpricedRequests:1}}}]]));
assert.ok(unpricedNotice.includes('quota-notice-total') && unpricedNotice.includes('>—</span>'), 'unknown prices are not shown as free');
const unpricedDetails=quotaNoticeMarkup([cycle],new Map([[cycle.id,{data:{...sample,unpricedModels:[{label:'unknown<model>',key:'ultrafast'},{label:'other',key:'priority'}]}}]]));
assert.ok(unpricedDetails.includes('unknown&lt;model&gt; · Ultrafast')&&unpricedDetails.includes('other · Fast'),'unpriced models and speeds appear below the table with escaped labels');
{
  const current={...cycle,id:'current-week',startedAt:Date.now()-25*3600000,endedAt:null,resetType:null,remaining:35};
  const markup=quotaNoticeMarkup([cycle,current]);
  assert.equal(noticeTimeText(markup),'进行中');
  assert.ok(markup.includes('(1d1h)')&&markup.includes('quota-notice-type">进行中')&&!markup.includes('重置前剩余'),'current-period header uses elapsed time and its own ongoing label');
  assert.ok(markup.includes('data-quota-action="refresh-current"')&&!quotaNoticeMarkup([cycle]).includes('refresh-current'),'only an ongoing cycle offers a refresh action');
  assert.ok(quotaNoticeMarkup([{...current,startedAt:null}]).includes('(—)'),'missing starts keep an unknown elapsed time');
  const element={innerHTML:'',hidden:true},calls=[];
  let report=sample,account='current-account',savedCurrent=current;
  const view=createQuotaNoticeView({element:()=>element,invoke:async(command,args)=>{
    calls.push({command,args});
    if(command==='get_quota_notices')return {account,cycles:[{...cycle,acknowledged:true}],current:savedCurrent};
    if(command==='get_usage_consumption')return report;
    throw Error('ongoing periods must never be acknowledged as reset notifications');
  }});
  await view.refresh(true);assert.ok(element.hidden,'an ongoing period does not create an automatic reset popup');
  await view.open();await new Promise(setImmediate);
  assert.equal(noticeTimeText(element.innerHTML),'进行中');
  assert.ok(element.innerHTML.includes('$0.0100'));
  assert.doesNotMatch(element.innerHTML, /data-quota-action="refresh-current"[^>]*disabled/, 'completed calculations re-enable the actual refresh button');
  assert.deepEqual(calls.filter(call=>call.command==='get_usage_consumption').map(call=>call.args.query.to),[null,null],'the current model report uses an open-ended period');
  await view.step(-1);assert.equal(noticeTimeText(element.innerHTML),'2026-10-23 10:00','previous reaches the latest completed reset');
  report={...sample,totals:{...totals,costUsd:.02}};
  await view.step(1);await new Promise(setImmediate);
  assert.ok(element.innerHTML.includes('$0.0200'),'returning to the current period refreshes its model consumption');
  report={...sample,totals:{...totals,costUsd:.03}};
  await view.refresh(true);await new Promise(setImmediate);
  assert.ok(element.innerHTML.includes('$0.0200'),'quota percentage refreshes reuse current totals until the page is opened again');
  calls.length=0;await view.refreshCurrent();await new Promise(setImmediate);
  assert.ok(calls.some(call=>call.command==='get_quota_notices'),'manual refresh reloads the current cycle');
  assert.ok(calls.some(call=>call.args?.manual===true),'manual recomputation bypasses failed-job backoff');
  assert.ok(calls.some(call=>call.command==='get_usage_consumption'&&call.args.refresh===true),'manual cycle refresh requests a full usage recomputation');
  assert.ok(element.innerHTML.includes('$0.0300'),'manual refresh replaces the saved current-cycle report with the recomputed result');
  view.close();await view.refresh(true);assert.ok(element.hidden,'ongoing periods stay closed after a manual dismissal');
  account='another-account';savedCurrent=null;await view.refresh();await view.open();
  assert.ok(!element.innerHTML.includes('current-week')&&!element.innerHTML.includes('$0.0300'),'account changes discard the previous current-period report');
}
{
  const element={innerHTML:'',hidden:true},calls=[];
  let current={...cycle,id:'revised-current',startedAt:start,endedAt:null};
  let missing=false,finish;
  const empty={...sample,indexed:false,rows:[],totals:{...totals,input:0,output:0,cached:0,reasoning:0,requests:0,costUsd:0}};
  const view=createQuotaNoticeView({element:()=>element,invoke:async(command,args)=>{
    if(command==='get_quota_notices')return {account:'correction',cycles:[],current};
    assert.equal(command,'get_usage_consumption');
    calls.push(args);
    if(!missing)return {...sample,indexed:true};
    return args.refresh?new Promise(resolve=>{finish=resolve;}):empty;
  }});
  const total=()=>element.innerHTML.split('quota-notice-total')[1];
  await view.refresh(false);await view.open();await new Promise(setImmediate);
  let amount=.01;
  for(const delta of [-1424,5000]){
    missing=true;calls.length=0;
    current={...current,startedAt:current.startedAt+delta};
    await view.refresh(false);await new Promise(setImmediate);
    assert.deepEqual(calls.map(call=>[call.query.from,call.query.to,call.refresh]),[[current.startedAt,null,false],[current.startedAt,null,true]],'a corrected ongoing boundary immediately indexes the new full range after a cache miss');
    assert.equal(total().includes('$'+amount.toFixed(4)),delta<0,'only an applicable subset of the same ongoing period can remain visible while updating');
    amount+=.01;finish({...sample,indexed:true,totals:{...totals,costUsd:amount}});await new Promise(setImmediate);
    assert.ok(total().includes('$'+amount.toFixed(4)),'the corrected current-period total replaces the prior value');
  }
  calls.length=0;current={...current,startedAt:null,observedStart:start};
  await view.refresh(false);await new Promise(setImmediate);
  assert.equal(calls.length,0,'a missing current-period start never queries from first observation');
  assert.ok(element.innerHTML.includes('开始 <strong>—</strong>')&&!total().includes('$'),'missing starts clear prior totals rather than presenting partial usage as a whole period');
  current={...current,startedAt:start-1424};
  await view.refresh(false);await new Promise(setImmediate);
  assert.deepEqual(calls.map(call=>call.refresh),[false,true],'a newly confirmed start immediately requests the whole current period');
  current={...current,startedAt:null};await view.refresh(false);
  finish({...sample,indexed:true,totals:{...totals,costUsd:.99}});await new Promise(setImmediate);
  assert.ok(!total().includes('$'),'a late known-range response cannot repopulate an unknown current period');
}
{
  const exactTotals={...totals,input:1200,output:34};
  const exact=quotaNoticeMarkup([cycle],new Map([[cycle.id,{data:{...sample,totals:exactTotals,rows:[{...row,totals:exactTotals}]}}]]));
  assert.equal((exact.match(/title="总 Token：1,234\n/g)||[]).length,2,'model and total Token tooltips both include the exact input-plus-output total');
}
{
  const element={innerHTML:'',hidden:true},calls=[],seen=new Set(),pending=[];
  let account='alpha';
  let cycles=[{...cycle,id:'10',endedAt:end-1000,resetType:'natural'},{...cycle,id:'20',resetType:'natural_pending'},{...cycle,id:'30',endedAt:end+1000,resetType:'card'},{...cycle,id:'40',minutes:300,endedAt:end+2000,resetType:'natural'}];
  const invoke=async(command,args)=>{
    calls.push({command,args});
    if(command==='get_quota_notices')return {account,cycles:cycles.map(c=>({...c,acknowledged:seen.has(account+':'+c.id)}))};
    if(command==='mark_quota_notices_seen'){for(const id of args.eventIds)seen.add(args.account+':'+id);return;}
    if(!args.refresh)return {...sample,indexed:true};
    return new Promise(resolve=>pending.push(resolve));
  };
  let view=createQuotaNoticeView({element:()=>element,invoke});
  await view.refresh(false);assert.ok(element.hidden,'startup waits for catch-up before automatically showing old or partial events');
  await view.refresh();await new Promise(setImmediate);
  assert.equal(calls.filter(x=>x.command==='get_usage_consumption').length,3,'missed Week periods are saved in the background without recalculating complete reports');
  assert.deepEqual(calls.filter(x=>x.command==='get_usage_consumption').map(x=>[x.args.query.from,x.args.query.to]),
    [[start,end-1000],[start,end],[start,end+1000]],'only real Week periods are prepared; a newer five-hour reset does not create a popup');
  assert.ok(element.innerHTML.includes('重置卡重置')&&element.innerHTML.includes('$0.0100'));
  assert.match(element.innerHTML,/data-quota-action="prev"[^>]*>‹.*data-quota-action="next"[^>]*disabled.*data-quota-dismiss="30".*quota-notice-footer.*data-quota-action="details"/s);
  assert.deepEqual([...seen],['alpha:10','alpha:20','alpha:30'],'the recovered batch is marked once after presenting its newest row');
  view.step(-1);assert.ok(element.innerHTML.includes('quota-notice-type">自然重置')&&!element.innerHTML.includes('尚待确认')&&!noticeTimeText(element.innerHTML).includes('≈'));
  view.step(-1);assert.match(element.innerHTML,/data-quota-action="prev"[^>]*disabled.*data-quota-dismiss="10"/);
  view.step(-1);assert.ok(element.innerHTML.includes('data-quota-dismiss="10"'));
  view.step(1);view.close();assert.ok(element.hidden);
  cycles=cycles.map(c=>c.id==='20'?{...c,resetType:'card',endedAt:end-1}:c);
  await view.refresh();assert.ok(element.hidden,'a late type or time correction keeps the original notice dismissed');
  pending[0]?.(sample);await new Promise(setImmediate);assert.ok(element.hidden,'late usage cannot reopen the notice');
  view=createQuotaNoticeView({element:()=>element,invoke});await view.refresh();assert.ok(element.hidden,'seen history stays closed after restart');
  view.open();assert.ok(element.innerHTML.includes('data-quota-dismiss="30"'));view.step(-1);
  assert.ok(element.innerHTML.includes('重置卡重置')&&noticeTimeText(element.innerHTML)==='2026-10-23 09:59','manual history displays the corrected cycle ending');
  account='beta';cycles=[];view.invalidate();await view.refresh();view.open();
  assert.ok(element.innerHTML.includes('暂无额度通知')&&element.innerHTML.includes('data-quota-action="details"'),'empty current-account history still links to details');
}
{
  const older={...cycle,id:'1',endedAt:end-1000},newest={...cycle,id:'2'};
  const element={innerHTML:'',hidden:true}, seen=new Set(), writes=[];
  let account='alpha', cycles=[older];
  const create=()=>createQuotaNoticeView({element:()=>element,invoke:async(command,args)=>{
    if(command==='get_quota_notices')return {account,cycles:cycles.map(c=>({...c,acknowledged:seen.has(account+':'+c.id)}))};
    if(command==='mark_quota_notices_seen')return new Promise((resolve,reject)=>writes.push({args,commit(){
      for(const id of args.eventIds)seen.add(args.account+':'+id);resolve();
    },reject}));
    return sample;
  }});
  let view=create();
  await view.refresh(false);
  const open=view.open();await new Promise(setImmediate);
  assert.ok(element.hidden,'an unconfirmed save must not count as a displayed manual notice');
  assert.deepEqual(writes[0].args,{account:'alpha',eventIds:['1']});
  writes[0].commit();await open;
  assert.ok(element.innerHTML.includes('data-quota-dismiss="1"'));
  view.close();view=create();await view.refresh(true);
  assert.ok(element.hidden,'manual open then close then exit needs no further poll to prevent a restart popup');
  await view.open();assert.ok(!element.hidden,'persisted history is still manually accessible');
  view.close();

  account='beta';cycles=[older,newest];seen.add('beta:2');
  await view.refresh(false);await view.open();
  const step=view.step(-1);await new Promise(setImmediate);
  assert.ok(element.innerHTML.includes('data-quota-dismiss="2"'),'older unseen notification is only displayed after the write');
  writes[1].reject(Error('disk busy'));await assert.rejects(step,/disk busy/);
  const retry=view.step(-1);await new Promise(setImmediate);
  assert.deepEqual(writes[2].args,{account:'beta',eventIds:['1']});
  writes[2].commit();await retry;
  assert.ok(element.innerHTML.includes('data-quota-dismiss="1"'));
  view.close();view=create();await view.refresh(true);
  assert.ok(element.hidden,'an unseen notification reached by paging is durable without another refresh');

  account='gamma';cycles=[older];await view.refresh(false);
  const stale=view.open();await new Promise(setImmediate);
  view.close();view.invalidate();account='delta';cycles=[];await view.refresh(false);
  writes[3].commit();await stale;
  assert.ok(element.hidden,'late durable completion cannot reopen the popup after an account change');
  assert.equal(seen.has('delta:1'),false);
}
{
  const element={innerHTML:'',hidden:true};
  const empty={...sample,indexed:false,rows:[],totals:{...totals,input:0,cached:0,output:0,reasoning:0,requests:0,costUsd:0}};
  const view=createQuotaNoticeView({element:()=>element,invoke:async command=>command==='get_quota_notices'?{account:'alpha',cycles:[cycle]}:empty});
  await view.refresh();await new Promise(setImmediate);
  assert.ok(element.innerHTML.includes('>—</span>')&&!element.innerHTML.includes('$0.0000'),'an unindexed empty notification stays unknown rather than reporting zero');
}
{
  const element={innerHTML:'',hidden:true};
  const calls=[];
  const noticeView=createQuotaNoticeView({element:()=>element,invoke:async command=>{
    calls.push(command);
    if(command==='get_quota_notices')return {account:null,cycles:[]};
    throw Error('test preview must not index consumption');
  }});
  assert.ok(noticeView.preview({cycle:{...cycle,acknowledged:true},report:sample}));
  assert.ok(element.innerHTML.includes('剩余 <strong>60%</strong>') && element.innerHTML.includes('$0.0100'));
  await noticeView.refresh();
  assert.ok(!element.hidden,'normal polling does not replace a test preview');
  noticeView.close();
  assert.ok(element.hidden,'closing the test preview only clears in-memory display');
  assert.deepEqual(calls,['get_quota_notices']);
}
{
  const element={innerHTML:'',hidden:true},calls=[];
  let revised=cycle;
  const view=createQuotaNoticeView({element:()=>element,invoke:async(command,args)=>{
    if(command==='get_quota_notices')return {account:'alpha',cycles:[revised]};
    if(command==='mark_quota_notices_seen')return;
    calls.push(args);return {...sample,indexed:true};
  }});
  await view.refresh();await new Promise(setImmediate);
  const firstCalls=calls.length;
  revised={...cycle,endedAt:end-1,boundaryFrom:end-60000};
  await view.refresh();await new Promise(setImmediate);
  assert.equal(calls.length,firstCalls+1,'a revised adopted boundary regroups only the affected cached report');
  assert.deepEqual(calls.at(-1),{query:{from:start,to:end-1,group:'model',limit:200},refresh:false});
  assert.equal(noticeTimeText(element.innerHTML),'2026-10-23 09:59','the same adopted boundary drives notification time and the actual query');
}
const childTotals={...totals,input:200,cached:180,output:20,reasoning:10,subagentRequests:1,costUsd:.02,mainUsd:0,subagentUsd:.02};
const familyTotals={...totals,input:300,cached:270,output:30,reasoning:15,requests:2,subagentRequests:1,costUsd:.03,subagentUsd:.02};
const chatSample={...sample,totals:familyTotals,rows:[{...row,key:'chat-1',threadId:'chat-1',label:'<Chat title>',totals:familyTotals}]};
const agentSample={...sample,totals:childTotals,rows:[{...row,key:'child',threadId:'child',label:'<Agent title>',isSubagent:true,totals:childTotals}]};
const roundSample={...sample,rows:[{...row,key:'chat-1/1',roundNumber:1,label:'<First question>',at:start,completedAt:end,status:'completed'}]};
const sorted=[row,{...row,key:'other',label:'Other',totals:{...totals,costUsd:1,cached:20}}];
assert.equal(usageSortedRows(sorted)[0].key,'other');
assert.equal(usageSortedRows(sorted,'cached')[0].key,'p');
assert.equal(sorted[0].key,'p');
const hour=new Date(2026,9,21).getTime(),dayMs=86400000;
const points=usageTrendPoints({trend:[{at:hour,totals,modelTotals:row.modelTotals},{at:hour+2*dayMs,totals,modelTotals:row.modelTotals}]},{from:hour,to:hour+3*dayMs,ranges:[{from:hour,to:hour+dayMs},{from:hour+2*dayMs,to:hour+3*dayMs}]},hour+3*dayMs);
assert.equal(points.length,3);
assert.equal(points[1].totals.requests,0);
assert.equal(points[1].excluded,true,'unselected gaps are distinguished from zero usage');
assert.equal(points.reduce((n,p)=>n+p.totals.costUsd,0),.02);
assert.deepEqual(points[0].modelTotals,row.modelTotals);
assert.equal(usageModelColor('gpt-6.1-sol'),usageModelColor('gpt-6.1-sol'),'colors are deterministic across reports');
assert.notEqual(usageModelColor('gpt-6.1-sol'),usageModelColor('gpt-6-astra'));
assert.equal(usageTrendPoints({trend:[{at:hour,totals}]},{from:hour,to:hour+366*dayMs},hour+366*dayMs).length,366,'long ranges retain one bar per local day');

const previousDocument=globalThis.document,previousObserver=globalThis.IntersectionObserver,handlers=new Map(),calls=[];
const dialog={innerHTML:'',show(){this.open=true;},addEventListener(name,callback){handlers.set(name,callback);}};
globalThis.document={getElementById:id=>id==='usage-dialog'?dialog:null};
const click=(action,extra={})=>handlers.get('click')({preventDefault(){},target:{closest:()=>({dataset:{usageAction:action,...extra}})}});
const change=(field,value,checked=false)=>handlers.get('change')({target:{dataset:{usageInput:field},value,checked}});
try{
  let failRounds=false,unpricedSubagent=false,quotaCycles=allCycles;
  const view=createUsageView({invoke:async(command,args)=>{
    calls.push({command,args});
    if(command==='get_quota_history')return {cycles:quotaCycles,observedSince:earlier.startedAt};
    if(command==='get_live_rate_limits')return {};
    if(command==='open_chat_metrics_window')return {};
    if(args?.query?.group==='chat'){
      const selected=args.query.agent==='subagent'?childTotals:args.query.agent==='main'?totals:familyTotals;
      return {...chatSample,totals:selected,rows:[{...chatSample.rows[0],totals:selected}]};
    }
    if(args?.query?.group==='round'){if(failRounds)throw Error('Round unavailable');return roundSample;}
    if(args?.query?.group==='agent')return agentSample;
    if(unpricedSubagent){
      const selected={...familyTotals,costUsd:.01,subagentUsd:0,unpricedRequests:1,subagentUnpricedRequests:1};
      return {...sample,totals:selected,rows:[{...row,totals:selected}]};
    }
    return sample;
  },nativeWindow:{}});
  await view.open();
  assert.ok(dialog.open);
  assert.ok(dialog.innerHTML.indexOf('data-usage-action="resets"')<dialog.innerHTML.indexOf('data-usage-action="consumption"'),'reset history is the first tab');
  assert.ok(dialog.innerHTML.includes('Week 额度重置历史'),'quota details opens on reset history by default');
  assert.ok(dialog.innerHTML.includes('<th>总 Token</th><th>API 等价</th><th>详情</th>'),'cycle cost appears immediately before details');
  const resetRow=id=>dialog.innerHTML.match(new RegExp(`<tr data-usage-cycle="${id}">(.*?)</tr>`))?.[1];
  assert.ok(resetRow(cycle.id).includes('<td>提前重置</td>')&&!resetRow(cycle.id).includes('<td>重置卡</td>'),'a historical row labels the event that ended it');
  assert.ok(resetRow('current').includes('<td>进行中</td>'),'the current period remains ongoing');
  assert.ok(resetRow('old').includes('<td>未知</td>'),'a missing closing classification remains unknown');
  assert.equal(calls.filter(c=>c.command==='get_usage_consumption').length,0,'opening reset history does not load a hidden consumption summary');
  await click('consumption');
  assert.equal(calls.at(-1).args.query.group,'project');
  assert.deepEqual(calls.at(-1).args.query.ranges,[{from:end,to:null}]);
  assert.equal(calls.filter(c=>c.args?.refresh).length,1);
  quotaCycles=allCycles.map(c=>c.id===current.id?{...c,startedAt:end+355}:c.id===cycle.id?{...c,endedAt:end+355}:c);
  await view.historyChanged();
  assert.deepEqual(calls.at(-1).args.query.ranges,[{from:end+355,to:null}],'late evidence refreshes the selected range with its exact millisecond boundary');
  assert.equal(calls.at(-1).args.refresh,false,'boundary revisions regroup the existing cache without forced reindexing');
  quotaCycles=allCycles;await view.historyChanged();
  assert.ok(dialog.innerHTML.includes('&lt;Project&gt;')&&!dialog.innerHTML.includes('><Project><'));
  assert.ok(!dialog.innerHTML.includes('data-usage-action="expand-chat"'),'project summary does not load chat rounds');
  assert.ok(!dialog.innerHTML.includes('data-usage-cycle="short"'));
  assert.equal(calls.filter(c=>c.args?.query?.group==='round').length,0);
  await click('group',{key:'chat'});
  assert.ok(dialog.innerHTML.includes('&lt;Chat title&gt;') && !dialog.innerHTML.includes('Agent title'),'subagents stay inside their parent chat');
  assert.ok(dialog.innerHTML.includes('主对话 ≈$0.0100') && dialog.innerHTML.includes('子代理 ≈$0.0200'),'source composition remains in compact tips');
  assert.equal(calls.filter(c=>c.args?.query?.group==='round').length,0,'chat titles do not require round log reads');
  await click('expand-chat',{id:'chat-1'});
  const ownCall=calls.findLast(c=>c.args?.query?.group==='round');
  assert.equal(ownCall.args.query.sourceThreadId,'chat-1');
  assert.equal(ownCall.args.query.agent,'main');
  assert.equal(ownCall.args.query.threadId,'chat-1');
  assert.equal(calls.at(-1).args.query.group,'agent');
  assert.equal(calls.at(-1).args.query.threadId,'chat-1');
  assert.equal(calls.at(-1).args.query.agent,'subagent');
  assert.equal(calls.at(-1).args.refresh,false);
  assert.deepEqual(calls.at(-1).args.query.ranges,[{from:end,to:null}]);
  assert.ok(dialog.innerHTML.includes('&lt;First question&gt;') && dialog.innerHTML.includes('中途打断继续合并'));
  assert.ok(dialog.innerHTML.includes('&lt;Agent title&gt;') && dialog.innerHTML.includes('子代理明细'));
  const afterExpand=calls.length;
  await click('expand-chat',{id:'chat-1'});await click('expand-chat',{id:'chat-1'});
  assert.equal(calls.length,afterExpand,'reopening a chat reuses its loaded round report');
  await click('filter',{field:'fastOnly',key:'true'});
  assert.ok(!dialog.innerHTML.includes('usage-round-table'));
  await click('expand-chat',{id:'chat-1'});
  assert.equal(calls.at(-1).args.query.threadId,'chat-1');
  assert.equal(calls.at(-1).args.query.fastOnly,true);
  await click('agent-details',{id:'child'});
  assert.equal(calls.at(-1).command,'open_chat_metrics_window');
  assert.equal(calls.at(-1).args.threadId,'child');
  await click('filter',{field:'agent',key:'subagent'});
  const beforeAgents=calls.length;
  await click('expand-chat',{id:'chat-1'});
  assert.equal(calls.length,beforeAgents+1);
  assert.equal(calls.at(-1).args.query.group,'agent','subagent-only filters never read the main chat log');
  assert.ok(!dialog.innerHTML.includes('本对话轮次（仅主对话自身）'));
  await click('filter',{field:'agent',key:'main'});
  const beforeMain=calls.length;
  await click('expand-chat',{id:'chat-1'});
  assert.equal(calls.length,beforeMain+1);
  assert.equal(calls.at(-1).args.query.group,'round');
  assert.ok(!dialog.innerHTML.includes('子代理明细'));
  await click('clear');failRounds=true;
  await click('expand-chat',{id:'chat-1'});
  assert.ok(dialog.innerHTML.includes('Round unavailable') && dialog.innerHTML.includes('&lt;Agent title&gt;'),'a failed round read preserves cached subagent usage');
  failRounds=false;await click('retry-chat',{id:'chat-1'});
  assert.ok(!dialog.innerHTML.includes('Round unavailable') && dialog.innerHTML.includes('&lt;First question&gt;'));
  for(const key of ['model','project','day']){
    await click('group',{key});
    assert.ok(dialog.innerHTML.includes('主对话 ') && dialog.innerHTML.includes('子代理 '));
  }
  unpricedSubagent=true;await click('group',{key:'model'});
  assert.ok(dialog.innerHTML.includes('子代理 —'),'unpriced subagent usage is never displayed as free');
  unpricedSubagent=false;
  await click('clear');await click('group',{key:'project'});
  const beforeFilter=calls.length;
  await click('filter',{field:'projectId',key:'p'});
  assert.equal(calls.length,beforeFilter+1,'horizontal filters only read cached aggregates');
  assert.equal(calls.at(-1).args.query.projectId,'p');
  await click('filter',{field:'fastOnly',key:'true'});
  await click('filter',{field:'agent',key:'subagent'});
  assert.equal(calls.at(-1).args.query.fastOnly,true);
  assert.equal(calls.at(-1).args.query.agent,'subagent');
  await click('group',{key:'model'});
  assert.equal(calls.at(-1).args.query.group,'model');
  await click('cycle-picker');await change('all-cycles','',false);await change('cycle-item','old',true);await change('cycle-item','current',true);
  const beforeApply=calls.length;
  await click('apply-cycles');
  assert.deepEqual(calls.at(-1).args.query.ranges,[{from:earlier.startedAt,to:earlier.endedAt},{from:end,to:null}]);
  assert.equal(calls.filter((c,i)=>i>=beforeApply&&c.args?.refresh).length,1,'only the newly selected old cycle is indexed');
  const oldCycleIndex=calls.slice(beforeApply).find(c=>c.args?.refresh);
  assert.equal(oldCycleIndex.args.query.from,earlier.startedAt);
  assert.equal(oldCycleIndex.args.query.to,earlier.endedAt,'indexing does not widen over unselected periods');
  await click('cycle-picker');await change('all-cycles','',true);const cancelCalls=calls.length;await click('cancel-cycles');assert.equal(calls.length,cancelCalls);
  await click('mode',{key:'calendar'});
  assert.equal(calls.at(-1).args.query.ranges,undefined,'calendar mode ignores cycle selection');
  await change('anchor','2026-10-23');await click('unit',{key:'week'});
  assert.equal(calls.at(-1).args.query.from,new Date(2026,9,19).getTime());
  assert.equal(calls.at(-1).args.query.to,new Date(2026,9,26).getTime());
  await click('mode',{key:'cycles'});
  assert.deepEqual(calls.at(-1).args.query.ranges,[{from:earlier.startedAt,to:earlier.endedAt},{from:end,to:null}],'cycle choices survive a mode switch');
  await click('cycle-picker');await change('all-cycles','',true);await click('apply-cycles');
  assert.notEqual(calls.at(-1).args.query.from,null,'all recorded cycles are bounded by known records');
  await click('mode',{key:'calendar'});
  assert.equal(calls.at(-1).args.query.from,new Date(2026,9,19).getTime(),'calendar choices also survive');
  await click('unit',{key:'month'});await change('anchor','2026-10');
  const monthStart=calls.at(-1).args.query.from;
  await click('previous');assert.equal(calls.at(-1).args.query.to,monthStart);
  const indexed=calls.filter(c=>c.args?.refresh).length;
  await click('next');assert.equal(calls.filter(c=>c.args?.refresh).length,indexed,'returning to a cached month skips log indexing');
  await click('unit',{key:'all'});
  assert.equal(calls.at(-1).args.query.from,null);assert.equal(calls.at(-1).args.query.to,null);
  await click('filter',{field:'projectId',key:''});assert.equal(calls.at(-1).args.query.projectId,'','no project is distinct from all projects');
  await click('clear');assert.equal(calls.at(-1).args.query.projectId,undefined);
  const beforeReset=calls.length;await click('resets');assert.equal(calls.length,beforeReset);
  assert.ok(dialog.innerHTML.includes('Week 额度重置历史')&&!dialog.innerHTML.includes('data-usage-cycle="short"'));
  assert.ok(!dialog.innerHTML.includes('结束情况')&&!dialog.innerHTML.includes('～'),'reset rows show one compact period without the reset observation range');
  assert.ok(dialog.innerHTML.includes('2026年 10-22 10:00 - 10-23 10:00 (1d0h)'));
  await click('expand-reset',{id:cycle.id});
  assert.equal(calls.at(-1).args.query.group,'model');
  assert.equal(calls.at(-1).args.query.from,start);
  assert.equal(calls.at(-1).args.query.to,end);
  assert.ok(dialog.innerHTML.includes('usage-reset-model-table') && dialog.innerHTML.includes('总 Token') && dialog.innerHTML.includes('>110</td>'));
  assert.ok(dialog.innerHTML.includes('>100.0%</td>') && dialog.innerHTML.includes('>90.0%</span>'));
  const afterResetReport=calls.length;
  await click('expand-reset',{id:cycle.id});await click('expand-reset',{id:cycle.id});
  assert.equal(calls.length,afterResetReport,'reopening a reset cycle reuses its model report');
  await click('cycle',{id:cycle.id});assert.deepEqual(calls.at(-1).args.query.ranges,[{from:start,to:end}]);
  await click('cycle-picker');
  assert.ok(dialog.innerHTML.includes('class="usage-cycle-label" data-usage-action="select-cycle"'),'period text has a separate single-select action');
  assert.ok(dialog.innerHTML.includes('2026年 10-22 10:00 - 10-23 10:00 (1d0h)'),'picker period rows include duration');
  assert.ok(!dialog.innerHTML.includes('<small>提前重置</small>'),'picker omits reset types so each period occupies one line');
  const beforeCheck=calls.length;await change('cycle-item','old',true);
  assert.equal(calls.length,beforeCheck,'checkboxes only edit the multiple-period selection');
  await click('select-cycle',{id:'current'});
  assert.deepEqual(calls.at(-1).args.query.ranges,[{from:end,to:null}],'clicking period text immediately replaces the selection with that period');
  assert.ok(!dialog.innerHTML.includes('<section class="usage-popover usage-cycle-picker"'),'single-select closes the picker');

  const histories=[];
  const next=createUsageView({invoke:async(command,args)=>command==='get_quota_history'?(args?.importLogs?{cycles:[]}:new Promise(resolve=>histories.push(resolve))):{...sample,rows:[]},nativeWindow:{}});
  const oldOpening=next.open(),switching=next.invalidate();
  histories[1]({cycles:[],observedSince:null});await switching;
  histories[0]({cycles:allCycles,observedSince:start});await oldOpening;
  assert.ok(!dialog.innerHTML.includes('当前 W 周期'),'old-account cycles cannot reappear after invalidation');

  const priceCalls=[];
  let amount=1;
  const priced=createUsageView({invoke:async(command,args)=>{
    if(command==='get_quota_history')return {cycles:allCycles};
    priceCalls.push(args);
    return {...sample,indexed:true,priceObserved:true,totals:{...totals,costUsd:amount},
      rows:[{...row,totals:{...totals,costUsd:amount}}]};
  },nativeWindow:{}});
  await priced.open();
  await click('consumption');
  assert.ok(dialog.innerHTML.includes('≈$1.0000'));
  amount=2;priceCalls.length=0;
  await priced.pricesChanged();
  assert.ok(dialog.innerHTML.includes('≈$2.0000')&&dialog.innerHTML.includes('部分价格按首次观测时间生效'));
  assert.ok(priceCalls.length===1&&!priceCalls[0].refresh,'price changes reuse the indexed usage without refreshing logs');
  await click('resets');await click('expand-reset',{id:cycle.id});
  amount=3;priceCalls.length=0;
  await priced.pricesChanged();
  assert.ok(dialog.innerHTML.includes('≈$3.0000'),'the open cycle recalculates its API estimate');
  assert.ok(priceCalls.length>0&&priceCalls.every(call=>!call.refresh),'cycle repricing only reads indexed usage');

  const pending=[];
  const lazy=createUsageView({invoke:async(command,args)=>{
    if(command==='get_quota_history')return {cycles:allCycles};
    if(args?.query?.group==='round')return new Promise(resolve=>pending.push(resolve));
    return args?.query?.group==='chat'?chatSample:sample;
  },nativeWindow:{}});
  await lazy.open();await click('consumption');await click('group',{key:'chat'});
  const stale=click('expand-chat',{id:'chat-1'});
  await click('filter',{field:'model',key:'another-model'});
  pending[0]({...roundSample,rows:[{...roundSample.rows[0],label:'STALE FILTER ROUND'}]});
  await stale;
  assert.ok(!dialog.innerHTML.includes('STALE FILTER ROUND'),'old filter results cannot return');
  const oldAccount=click('expand-chat',{id:'chat-1'});
  await lazy.invalidate();
  await click('consumption');await click('group',{key:'chat'});
  pending[1]({...roundSample,rows:[{...roundSample.rows[0],label:'STALE ACCOUNT ROUND'}]});
  await oldAccount;
  assert.ok(!dialog.innerHTML.includes('STALE ACCOUNT ROUND'),'old account round results cannot return');

  const resetPending=[];
  const resetView=createUsageView({invoke:async(command,args)=>{
    if(command==='get_quota_history')return {cycles:allCycles};
    if(args?.refresh)return new Promise(resolve=>resetPending.push(resolve));
    return sample;
  },nativeWindow:{}});
  await resetView.open();await click('resets');
  const oldReset=click('expand-reset',{id:cycle.id});
  await new Promise(setImmediate);
  await resetView.invalidate();
  resetPending[0]({...sample,rows:[{...row,label:'STALE ACCOUNT MODEL'}]});await oldReset;
  await click('resets');const newReset=click('expand-reset',{id:cycle.id});
  await new Promise(setImmediate);
  assert.equal(resetPending.length,2,'a reset report from the old account is discarded');
  resetPending[1](sample);await newReset;
  assert.ok(!dialog.innerHTML.includes('STALE ACCOUNT MODEL'));

  const updateCalls=[],waitUpdates=()=>new Promise(resolve=>setTimeout(resolve,350));
  const updating=createUsageView({invoke:async(command,args)=>{
    updateCalls.push({command,args});
    if(command==='get_quota_history')return {cycles:allCycles};
    return {...sample,indexed:true};
  },nativeWindow:{close(){}}});
  const targeted=since=>updateCalls.slice(since).filter(c=>c.args?.refresh&&c.args.query.threadIds);
  await updating.open();await click('consumption');
  for(const [action,extra] of [['group',{key:'day'}],['filter',{field:'projectId',key:'p'}]]){
    const since=updateCalls.length;
    updating.changed({threads:['changed-thread']});
    await click(action,extra);await waitUpdates();
    assert.equal(targeted(since).length,0,`${action} does not recalculate cycle usage on conversation events`);
    assert.equal(updateCalls.slice(since).filter(c=>c.args?.refresh).length,0,'display changes reuse stored results');
  }
  await click('select-cycle',{id:'old'});await click('select-cycle',{id:'current'});
  let since=updateCalls.length;
  updating.changed({threads:['changed-range']});await click('select-cycle',{id:'old'});await waitUpdates();
  assert.equal(targeted(since).length,0,'selecting a stored completed period does not stream conversation updates');
  assert.equal(updateCalls.slice(since).filter(c=>c.args?.refresh).length,0,'covered periods use persisted requests and reports');

  since=updateCalls.length;
  updating.changed({threads:['while-closed']});await click('close');await waitUpdates();
  assert.equal(targeted(since).length,0,'closing cancels the delayed queue');
  await updating.open();await waitUpdates();
  assert.equal(targeted(since).length,0,'reopening does not replay per-message cycle refreshes');
  since=updateCalls.length;
  updating.changed({threads:['while-reset-hidden']});await click('resets');await waitUpdates();
  assert.equal(targeted(since).length,0,'a reset tab without visible or expanded rows has no Token consumer');
  await click('consumption');await waitUpdates();
  assert.equal(targeted(since).length,0,'entering details uses its normal range calculation, not per-thread streaming');

  since=updateCalls.length;
  updating.changed({threads:['old-account-queued']});await updating.invalidate();await click('consumption');await waitUpdates();
  assert.equal(targeted(since).length,0,'account invalidation discards queued IDs');
  updating.changed({threads:['old-account-running']});await waitUpdates();
  await updating.invalidate();await click('consumption');
  updating.changed({threads:['new-account']});await new Promise(setImmediate);await waitUpdates();
  assert.ok(!dialog.innerHTML.includes('STALE ACCOUNT UPDATE'),'old-account source results cannot return');
  assert.deepEqual(targeted(since),[],'neither account starts per-conversation cycle polling');
  await click('close');

  const dashboardCalls=[];
  let refreshedFamily=false;
  const familyUpdating=createUsageView({invoke:async(command,args)=>{
    if(command==='get_quota_history')return {cycles:allCycles};
    if(args?.query?.group==='chat')return chatSample;
    if(args?.query?.group==='round')return roundSample;
    if(args?.query?.group==='agent')return {...agentSample,rows:[{...agentSample.rows[0],label:refreshedFamily?'Updated worker':'Old worker'}]};
    return sample;
  },nativeWindow:{close(){}}});
  await familyUpdating.open();await click('consumption');await click('group',{key:'chat'});await click('expand-chat',{id:'chat-1'});
  assert.ok(dialog.innerHTML.includes('Old worker'));
  refreshedFamily=true;familyUpdating.changed({threads:['chat-1']});await waitUpdates();
  assert.ok(dialog.innerHTML.includes('Old worker')&&!dialog.innerHTML.includes('Updated worker'),'expanded cycle details remain stable until an explicit entry or refresh');
  await click('close');

  const dashboardModels=Array.from({length:7},(_,i)=>({model:`model-${i}`,totals:{...totals,input:(i+1)*100,output:(i+1)*10,cached:i===0?100:0,costUsd:i===6?0:(7-i)*.01,unpricedRequests:i===6?1:0}}));
  const dashboardTotals=dashboardModels.reduce((sum,m)=>{for(const key of ['input','output','cached','reasoning','costUsd','unpricedRequests'])sum[key]+=m.totals[key];return sum;},{...totals,input:0,output:0,cached:0,reasoning:0,costUsd:0,unpricedRequests:0,requests:7,subagentRequests:1});
  const dashboardRow={...row,totals:dashboardTotals,modelTotals:dashboardModels};
  const dashboardReport={...sample,totals:dashboardTotals,rows:[dashboardRow],modelTotals:dashboardModels,trend:[{at:new Date(2026,9,23).getTime(),totals:dashboardTotals,modelTotals:dashboardModels}]};
  const dashboard=createUsageView({invoke:async(command,args)=>{
    dashboardCalls.push({command,args});
    if(command==='get_quota_history')return {cycles:allCycles};
    if(args?.query.group==='round')return {...roundSample,rows:[{...roundSample.rows[0],partial:true,usageRecorded:false,totals:{...totals,input:0,output:0,requests:0}}]};
    if(args?.query.group==='agent')return agentSample;
    if(args?.query.group==='chat')return {...dashboardReport,rows:[{...dashboardRow,key:'chat-1',threadId:'chat-1',label:'Chat'}]};
    if(args?.query.group==='day')return {...dashboardReport,rows:[{...dashboardRow,key:'2026-10-23',label:'2026-10-23'}]};
    return dashboardReport;
  },nativeWindow:{}});
  await dashboard.open();await click('consumption');
  const overviewMarkup=()=>dialog.innerHTML.match(/usage-overview-table[\s\S]*?<tbody>([\s\S]*?)<\/tbody>/)[1];
  assert.equal((overviewMarkup().match(/usage-model-name/g)||[]).length,5,'the overview shows the five most expensive models by default');
  assert.ok(!overviewMarkup().includes('model-5')&&overviewMarkup().includes('model-0'));
  assert.ok(overviewMarkup().includes('3.6%'),'overall cache rate uses summed cached input divided by summed input rather than averaging model rates');
  const beforeDisplaySwitch=dashboardCalls.length;
  await click('overview-models');
  assert.equal((overviewMarkup().match(/usage-model-name/g)||[]).length,7,'other models can be expanded without changing the total');
  assert.match(dialog.innerHTML,/data-key="tokens"\s+aria-pressed="true"/,'the trend defaults to Token');
  assert.ok(dialog.innerHTML.includes('含未计价请求，金额不完整'));
  assert.ok(dialog.innerHTML.includes('model-6 · — (金额占比 —)'),'an entirely unpriced model has no fabricated money share');
  assert.ok(dialog.innerHTML.includes('3,080 Token'),'Token excludes additional cache and reasoning counts');
  const modelHeight=()=>Number(dialog.innerHTML.match(/data-model="model-0"[^>]*height:([\d.]+)%/)[1]);
  assert.ok(Math.abs(modelHeight()-110/3080*100)<.00001,'Token stack height follows input plus output');
  const color=usageModelColor('model-0');
  assert.ok(dialog.innerHTML.includes(`background:${color}`));
  await click('trend-metric',{key:'cost'});
  assert.ok(Math.abs(modelHeight()-.07/.27*100)<.00001,'money mode changes stack height to priced API amounts');
  assert.ok(dialog.innerHTML.includes('usage-unpriced-marker'),'unpriced money is marked instead of drawn as a zero-dollar model');
  assert.ok(dialog.innerHTML.includes(`background:${color}`),'model colors stay fixed across trend modes');
  await click('expand-group',{id:'p'});
  assert.equal((dialog.innerHTML.match(/class="usage-model-row"/g)||[]).length,7,'project rows expand into model totals');
  assert.equal(dashboardCalls.length,beforeDisplaySwitch,'model overview, trend and summary expansion reuse the current report');
  assert.ok(!dialog.innerHTML.includes('data-field="model"')&&!dialog.innerHTML.includes('data-key="model" aria-pressed='),'models are a breakdown rather than a filter or standalone group button');
  await click('group',{key:'day'});const beforeDayExpand=dashboardCalls.length;
  await click('expand-group',{id:'2026-10-23'});
  assert.equal((dialog.innerHTML.match(/class="usage-model-row"/g)||[]).length,7,'date rows use the same model breakdown');
  assert.equal(dashboardCalls.length,beforeDayExpand);
  await click('group',{key:'chat'});await click('expand-chat',{id:'chat-1'});
  assert.ok(dialog.innerHTML.includes('模型构成')&&dialog.innerHTML.includes('usage-model-table'));
  assert.ok(dialog.innerHTML.includes('部分消耗')&&dialog.innerHTML.includes('用量未记录'),'missing usage and partial windows stay visible without fabricated zero values');

  const backfillCalls=[],cursor=start-30*86400000,olderCursor=cursor-31*86400000;
  const many=Array.from({length:28},(_,i)=>({...cycle,id:`page-${i}`,startedAt:start-i*86400000,observedStart:start-i*86400000,endedAt:end-i*86400000}));
  let finishImport,finishOldest;
  const backfill=createUsageView({invoke:async(command,args)=>{
    backfillCalls.push({command,args});
    if(command==='get_quota_history'){
      if(!args?.importLogs)return {cycles:[current,cycle],historyBefore:cursor};
      if(args.before==null)return new Promise(resolve=>{finishImport=resolve;});
      if(args.before===cursor)return {cycles:[...many,current],historyBefore:olderCursor,warnings:['Local history']};
      return new Promise(resolve=>{finishOldest=resolve;});
    }
    return sample;
  },nativeWindow:{}});
  const opening=backfill.open();await new Promise(setImmediate);
  assert.deepEqual(backfillCalls[0],{command:'get_quota_history',args:undefined},'opening reads local history before importing logs');
  await click('resets');
  assert.ok(dialog.innerHTML.includes('data-usage-cycle="current"')&&dialog.innerHTML.includes(`data-usage-cycle="${cycle.id}"`),'cached periods render while the current month is still being checked');
  finishImport({cycles:[current,cycle],historyBefore:cursor});await opening;
  assert.equal(backfillCalls.filter(c=>c.command==='get_quota_history'&&c.args?.before===cursor).length,1,'insufficient history scans the next month');
  const rowIds=()=>[...dialog.innerHTML.matchAll(/<tr data-usage-cycle="([^"]+)"/g)].map(m=>m[1]);
  assert.deepEqual(rowIds(),['current',...many.slice(0,5).map(c=>c.id)],'current is first and does not consume one of the five historical slots');
  assert.ok(!backfillCalls.some(c=>c.args?.before===olderCursor),'five complete recent periods stop discovery without scanning the full history');
  const tokensBefore=backfillCalls.filter(c=>c.command==='get_usage_consumption').length;
  await click('expand-reset',{id:many[0].id});
  const afterDetail=backfillCalls.filter(c=>c.command==='get_usage_consumption').length;
  await click('older-history');
  assert.equal(rowIds().length,16,'load more appends ten ended periods from existing data');
  assert.ok(dialog.innerHTML.includes('aria-expanded="true"'),'appending preserves expanded details');
  await click('older-history');assert.equal(rowIds().length,26,'each later page adds another ten cached periods');
  assert.equal(backfillCalls.filter(c=>c.command==='get_usage_consumption').length,afterDetail,'pagination never indexes every historical period');
  assert.ok(afterDetail>tokensBefore);
  await click('consumption');
  await click('cycle-picker');
  assert.ok(dialog.innerHTML.includes('value="page-12"'),'the picker reuses the already loaded history');
  await change('all-cycles','',true);
  const allLoading=click('apply-cycles');await new Promise(setImmediate);
  assert.equal(typeof finishOldest,'function','explicit all-period selection discovers older months before calculating the union');
  const ancient={...earlier,id:'ancient',startedAt:olderCursor-86400000,observedStart:olderCursor-86400000,endedAt:olderCursor};
  finishOldest({cycles:[current,...many,ancient],historyBefore:null,warnings:['Local history']});await allLoading;
  assert.equal(backfillCalls.at(-1).args.query.from,ancient.startedAt,'all periods includes records beyond the visible page');
  await click('resets');
  assert.ok(dialog.innerHTML.includes('Local history'),'coverage warnings survive discovery');

  const oldest={...earlier,id:'oldest',startedAt:earlier.startedAt-2*86400000,observedStart:earlier.startedAt-2*86400000,endedAt:earlier.startedAt-86400000};
  const visible=new Set(['current',cycle.id,earlier.id]),observers=[];
  globalThis.IntersectionObserver=class {
    constructor(callback){this.callback=callback;this.rows=[];observers.push(this);}
    observe(row){this.rows.push(row);if(this.scheduled)return;this.scheduled=true;queueMicrotask(()=>{if(!this.closed)this.callback(this.rows.map(target=>({target,isIntersecting:visible.has(target.dataset.usageCycle)})));});}
    disconnect(){this.closed=true;}
  };
  const content={scrollTop:0};
  dialog.querySelector=selector=>selector==='.usage-content'?content:null;
  dialog.querySelectorAll=()=>[...dialog.innerHTML.matchAll(/<tr data-usage-cycle="([^"]+)"/g)].map(match=>({dataset:{usageCycle:match[1]}}));
  const automatic=[],automaticCalls=[];
  const automaticView=createUsageView({invoke:async(command,args)=>{
    if(command==='get_quota_history')return {cycles:[current,cycle,earlier,oldest]};
    if(args?.refresh&&args.query.from!==end){automaticCalls.push(args);return new Promise(resolve=>automatic.push(resolve));}
    return sample;
  },nativeWindow:{close(){}}});
  const tick=()=>new Promise(setImmediate);
  await automaticView.open();await click('resets');await tick();
  assert.equal(automatic.length,1,'visible historical totals begin loading without expanding details, one period at a time');
  assert.equal(automaticCalls[0].query.from,start);
  assert.ok(!dialog.innerHTML.includes('usage-reset-model-table'),'automatic totals preserve collapsed details');
  assert.equal(automaticCalls[0].query.group,'project','automatic totals do not request model details');
  const expandingVisible=click('expand-reset',{id:cycle.id});await tick();
  assert.equal(automatic.length,1,'expanding an in-flight visible period shares its existing Token index');
  automatic[0](sample);await expandingVisible;await tick();
  assert.equal(automatic.length,2,'the next visible period starts after the preceding one finishes');
  assert.equal(automaticCalls[1].query.from,earlier.startedAt);
  automatic[1](sample);await tick();
  assert.equal(automatic.length,2,'offscreen historical periods are not indexed');
  assert.ok(dialog.innerHTML.includes('title="110">110</td>'),'loaded totals are displayed directly in collapsed rows');
  const loadedCycle=dialog.innerHTML.match(new RegExp(`<tr data-usage-cycle="${cycle.id}">(.*?)</tr>`,'s'))?.[1];
  assert.ok(loadedCycle?.includes('≈$0.0100'),'cycle costs reuse lazily loaded totals');
  assert.ok(dialog.innerHTML.includes('<td colspan="6">'),'expanded details span the new cost column');
  visible.clear();visible.add('oldest');
  const activeObserver=observers.at(-1);
  activeObserver.callback(activeObserver.rows.map(target=>({target,isIntersecting:visible.has(target.dataset.usageCycle)})));
  await tick();assert.equal(automatic.length,3,'scrolling a historical period into view loads its total');
  automatic[2](sample);await tick();
  await click('consumption');await click('resets');await tick();
  assert.equal(automatic.length,3,'returning to reset history reuses loaded totals');
  visible.clear();visible.add('current');visible.add(cycle.id);visible.add(earlier.id);
  await automaticView.invalidate();await click('resets');await tick();
  const atClose=automatic.length;
  await click('close');automatic.at(-1)(sample);await tick();
  assert.equal(automatic.length,atClose,'closing stops queued historical work after the active read settles');
  observers.at(-1).disconnect();
  globalThis.IntersectionObserver=undefined;
  const pendingCycle={...cycle,id:'pending',resetType:'natural_pending',incomplete:true};
  const incompleteNatural={...earlier,resetType:'natural',incomplete:true};
  const pendingView=createUsageView({invoke:async(command)=>command==='get_quota_history'?{cycles:[current,pendingCycle,incompleteNatural]}:sample,nativeWindow:{close(){}}});
  await pendingView.open();
  const pendingRow=dialog.innerHTML.match(/<tr data-usage-cycle="pending">(.*?)<\/tr>/)?.[1];
  assert.ok(pendingRow.includes('<td>自然重置</td>')&&pendingRow.includes('预计 '));
  const naturalRow=dialog.innerHTML.match(/<tr data-usage-cycle="old">(.*?)<\/tr>/)?.[1];
  assert.ok(naturalRow.includes('<td>自然重置</td>')&&!naturalRow.includes('待确认'),'incomplete coverage does not imply an unconfirmed end');
  await click('expand-reset',{id:'pending'});
  assert.ok(dialog.innerHTML.includes('重置方式 自然重置')&&!dialog.innerHTML.includes('自然重置(待确认)')&&dialog.innerHTML.includes('预计结束 ')&&dialog.innerHTML.includes('预计周期 '),'method has a simple label while estimated time/duration remain explicit');
  await click('cycle',{id:'pending'});
  assert.ok(dialog.innerHTML.includes('含待确认周期，按预计截止统计'),'consumption does not present an estimated range as a confirmed end');
  await click('close');
}finally{globalThis.document=previousDocument;globalThis.IntersectionObserver=previousObserver;}

{
  const prior=globalThis.document,listeners=new Map(),dialog={innerHTML:'',show(){},addEventListener(name,fn){listeners.set(name,fn);}};
  globalThis.document={getElementById:()=>dialog};
  const requests=[];
  const five={...cycle,id:'five',minutes:300,startedAt:end-2*3600000,endedAt:end+3*3600000};
  const view=createUsageView({invoke:async(command,args)=>{
    if(command==='get_quota_history')return {cycles:[cycle,five]};
    if(command==='get_reset_cards')return {cards:[{id:'card',status:'available',grantedAt:start,expiresAt:end}],events:[{id:'use',kind:'used',at:end-1000}]};
    requests.push(args);return {...sample,indexed:true};
  },nativeWindow:{}});
  const click=async(action,extra={})=>listeners.get('click')({preventDefault(){},target:{closest:()=>({dataset:{usageAction:action,...extra}})}});
  try{
    await view.open();await click('expand-reset',{id:cycle.id});
    assert.ok(dialog.innerHTML.includes('5h 周期明细'));
    await click('expand-five',{id:`five:${cycle.id}:five`,from:String(five.startedAt),to:String(end)});
    assert.ok(requests.some(r=>r.query.from===five.startedAt&&r.query.to===end),'5h usage is clipped to its parent Week instead of being counted twice');
    await click('cards');
    assert.ok(dialog.innerHTML.indexOf('data-usage-action="cards"')>dialog.innerHTML.indexOf('data-usage-action="consumption"'),'reset cards are the last tab');
    assert.ok(dialog.innerHTML.includes('<th>ID</th>')&&dialog.innerHTML.includes('收到时间')&&dialog.innerHTML.includes('到期时间')&&dialog.innerHTML.includes('是否使用'),'the single reset-card table shows its saved fields');
    assert.ok(!dialog.innerHTML.includes('使用与发放记录'),'the obsolete card-event table is removed');
  }finally{globalThis.document=prior;}
}
