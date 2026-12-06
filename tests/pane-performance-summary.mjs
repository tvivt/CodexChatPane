import {readFileSync,writeFileSync} from 'node:fs';
const mode=process.argv[2]||'after',base='.runtime/test-pane/performance-'+mode;
const data=JSON.parse(readFileSync(base+'.json')),trace=JSON.parse(readFileSync(base+'-trace.json')).traceEvents;
const marks=trace.filter(event=>event.name?.startsWith('pane-perf|'));
const main=new Set(marks.map(event=>event.pid+':'+event.tid));
const rawTasks=trace.filter(event=>event.ph==='X'&&event.name==='ThreadControllerImpl::RunTask'&&main.has(event.pid+':'+event.tid)).sort((a,b)=>a.ts-b.ts);
const work=trace.filter(event=>event.ph==='X'&&main.has(event.pid+':'+event.tid)&&['FunctionCall','Layout','UpdateLayoutTree','Paint','RunMicrotasks'].includes(event.name)&&event.dur>=50);
// Hidden WebViews post presentation-failure housekeeping; keep the UI-work subset explicit.
const tasks=rawTasks.filter(task=>work.some(event=>event.ts>=task.ts&&event.ts+event.dur<=task.ts+task.dur));
const percentile=(values,p)=>{values=values.filter(Number.isFinite).sort((a,b)=>a-b);return values.length?+values[Math.max(0,Math.ceil(values.length*p)-1)].toFixed(2):null;};
const summary=[];
for(const kind of new Set(data.samples.map(sample=>sample.kind))){
  const samples=data.samples.filter(sample=>sample.kind===kind),selected=[],chains=[],paintTimes=[];
  for(const sample of samples){
    const name=kind+'-'+sample.index,start=marks.find(mark=>mark.name==='pane-perf|'+name+'|start')?.ts,end=marks.find(mark=>mark.name==='pane-perf|'+name+'|end')?.ts;
    const current=tasks.filter(task=>task.ts>=start&&task.ts<end);selected.push(...current);
    const handled=start+(sample.queueMs+sample.handlerMs)*1000;
    const paint=trace.find(event=>event.ph==='X'&&event.name==='Paint'&&main.has(event.pid+':'+event.tid)&&event.ts>=handled&&event.ts<end);
    if(paint)paintTimes.push((paint.ts+paint.dur-start)/1000);
    let chain=null;
    for(const task of current){
      if(task.dur>=50000){chain=null;continue;}
      if(chain&&task.ts-chain.end<=2000){chain.cpu+=Math.max(0,task.ts+task.dur-Math.max(task.ts,chain.end));chain.end=Math.max(chain.end,task.ts+task.dur);chain.count++;}
      else {chain={start:task.ts,end:task.ts+task.dur,cpu:task.dur,count:1};chains.push(chain);}
    }
  }
  const top=(key)=>({p50:percentile(samples.map(sample=>sample[key]),.5),p95:percentile(samples.map(sample=>sample[key]),.95),max:percentile(samples.map(sample=>sample[key]),1)});
  summary.push({kind,samples:samples.length,queue:top('queueMs'),handler:top('handlerMs'),firstFrame:top('firstFrameMs'),rendererPaint:{samples:paintTimes.length,p50:percentile(paintTimes,.5),p95:percentile(paintTimes,.95),max:percentile(paintTimes,1)},openDispatch:top('openDispatchMs'),taskCount:selected.length,tasksOver50ms:selected.filter(task=>task.dur>=50000).length,maxTaskMs:percentile(selected.map(task=>task.dur/1000),1),shortChainsOver50ms:chains.filter(chain=>chain.count>=2&&chain.end-chain.start>=50000).length,maxShortChainMs:percentile(chains.map(chain=>(chain.end-chain.start)/1000),1),shortChainCpuOver50ms:chains.filter(chain=>chain.count>=2&&chain.cpu>=50000).length,maxShortChainCpuMs:percentile(chains.map(chain=>chain.cpu/1000),1),statusCalls:samples.reduce((sum,sample)=>sum+(sample.stats.status?.count||0),0),trees:samples.reduce((sum,sample)=>sum+(sample.stats.projectTree?.count||0),0),recent:samples.reduce((sum,sample)=>sum+(sample.stats.recent?.count||0),0)});
}
writeFileSync(base+'-summary.json',JSON.stringify({identity:data.identity,summary},null,2));for(const row of summary)console.log(JSON.stringify(row));
