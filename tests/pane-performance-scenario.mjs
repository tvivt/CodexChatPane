export const performanceScenario=async()=>{
  const data=PERF_DATA,metric=PERF_METRIC,real=document.defaultView,delay=ms=>new Promise(resolve=>real.setTimeout(resolve,ms)),frame=()=>new Promise(resolve=>real.requestAnimationFrame(resolve));
  setTimeout=(...args)=>real.setTimeout(...args);clearTimeout=id=>real.clearTimeout(id);requestAnimationFrame=cb=>real.requestAnimationFrame(cb);syncLiveTimers=()=>{};
  const counts=new Map();for(const chat of data.chats)if(!chat.archived)counts.set(chat.projectId,(counts.get(chat.projectId)||0)+1);
  const largest=[...counts].sort((a,b)=>b[1]-a[1]),targetProject=largest[0][0],otherProject=largest[1][0],targetRaw=data.chats.find(chat=>chat.projectId===targetProject&&!chat.archived),otherRaw=data.chats.find(chat=>chat.projectId===otherProject&&!chat.archived);
  data.projects=data.projects.map(project=>project.id===targetProject?{...project,codexPinned:true}:project);
  const activeIds=[targetRaw.id,...data.chats.filter(chat=>chat.id!==targetRaw.id&&!chat.archived).slice(0,5).map(chat=>chat.id)];
  let raw=[],activity=[],stats={},spans=[],longTasks=[],opened=[],selectedAt=0,phase='';
  const wrap=(name,original)=>(...args)=>{const start=performance.now();try{return original(...args);}finally{const ms=performance.now()-start;(stats[name]??={count:0,ms:0}).count++;stats[name].ms+=ms;if(ms>=1)spans.push({name,start,end:performance.now()});}};
  render=wrap('render',render);projectTree=wrap('projectTree',projectTree);projectChatList=wrap('chatList',projectChatList);projectRecentPanel=wrap('recent',projectRecentPanel);updateMainPanels=wrap('panels',updateMainPanels);updateStatusChat=wrap('status',updateStatusChat);fitRecentHeader=wrap('measureHeader',fitRecentHeader);
  const observer=new real.PerformanceObserver(list=>longTasks.push(...list.getEntries().map(entry=>({start:entry.startTime,duration:entry.duration}))));observer.observe({entryTypes:['longtask']});
  nativeInvoke=async(command,args)=>{
    if(command==='open_chat'){const request=performance.now();opened.push({id:args.threadId,request});await delay(8);opened.at(-1).returned=performance.now();raw=raw.map(chat=>chat.id===args.threadId?{...chat,codexUnread:false}:chat);return null;}
    if(command==='get_catalog_snapshot'){await delay(2);return {state:'Ready',projects:data.projects,chats:raw,activityPending:[]};}
    if(command==='get_chat_activity'){await delay(2);return {projects:[],chats:activity};}
    if(command==='get_chat_metrics'){await delay(4);const turnId=raw.find(chat=>chat.id===args.threadId)?.turnId;return {...metric,threadId:args.threadId,latestTurnId:turnId,turns:metric.turns.map(turn=>({...turn,turnId}))};}
    return null;
  };
  setLanguage('zh');
  async function reset(kind){
    await delay(40);raw=data.chats.map(chat=>({...chat,working:false,waitingForInput:false,codexUnread:false,diagnostic:null}));
    raw=raw.map(chat=>activeIds.includes(chat.id)?{...chat,turnId:metric.latestTurnId,working:true,executionStatus:'inProgress',executionStartedAt:Date.now()-20000,executionMs:20000,generation:{turnId:metric.latestTurnId,phase:'output',since:Date.now()-1000,asOf:Date.now()}}:chat);
    projects=data.projects.map((project,index)=>nativeProject(project,index,{folders:[project.id===otherProject?'Other':'Projects']}));chats=raw.map((chat,index)=>nativeChat(chat,index,{}));
    Object.assign(state,{settingsOpen:false,mainSearchOpen:false,mainSearchQuery:'',mainSearchScope:'dynamic',projectChatLayout:'inline',projectsCollapsed:false,projectChatsCollapsed:false,projectArchiveOpen:false,projectId:otherProject,selectedChatId:otherRaw.id,selectedChatFolder:'',selectedProjectFolder:'',projectRecentLinked:kind!=='completion-unlinked',recentProjectMode:'groups',recentProjectSort:'custom',recentProjectOrder:projects.map(p=>p.id),recentChatSort:'status-asc',recentStatus:'all',recentQuery:'',recentProjectFilter:null,chatDays:kind==='large-project'||kind==='layout'?365:3,projectRecentHeight:260,projectStructureHeight:500,showDateBars:false,openProjectId:otherProject,openProjectBranch:'Other'});
    state.selectedChatIds.clear();state.selectedProjectIds.clear();state.openPinnedProjectIds=new Set([targetProject]);state.openFolders=new Set(['Other','Projects',AUTO_PROJECT_PIN_KEY,AUTO_PROJECT_FOLDER_KEY]);state.localProjectFolders=new Set(['Other','Projects']);state.localChatFolders=new Set();state.openChatFolders=new Set();state.openPinnedChatFolders=new Set();state.recentIncludedChatIds=new Set(activeIds);state.recentExcludedChatIds=new Set();
    hoveredChatId='';recentSelection=null;recentReadHolds.clear();recentStatusView={key:'',ids:[]};recentCollapsedProjects.clear();pendingLinkedFocus=[];nativeLoaded=true;nativeSourceSignature='';pendingFullRefresh=pendingCatalogRefresh=pendingHistoryRefresh=false;pendingActivityIds.clear();pendingHistoryIds.clear();clearTimeout(sourceRefreshTimer);sourceRefreshTimer=0;chatMetrics.clear();metricsRefreshKey='';render();
    await delay(50);await frame();await frame();observer.takeRecords();stats={};spans=[];longTasks=[];opened=[];selectedAt=0;
  }
  const row=id=>document.querySelector('.project-recent-list [data-chat="'+id+'"]');
  async function measure(kind,index,fn,queueDelay=0){
    phase=kind+'-'+index;performance.mark('pane-perf|'+phase+'|start');
    const queued=performance.now();let eventStart=0,eventEnd=0;
    await new Promise(resolve=>real.setTimeout(()=>{eventStart=performance.now();fn();eventEnd=performance.now();resolve();},queueDelay));
    await frame();const firstFrame=performance.now();await frame();const secondFrame=performance.now();
    await delay(60);performance.mark('pane-perf|'+phase+'|end');
    longTasks.push(...observer.takeRecords().map(entry=>({start:entry.startTime,duration:entry.duration})));
    const result={kind,index,queueMs:eventStart-queued,handlerMs:eventEnd-eventStart,firstFrameMs:firstFrame-queued,secondFrameMs:secondFrame-queued,openDispatchMs:opened.length?opened[0].request-eventStart:null,mockNativeReturnMs:opened[0]?.returned?opened[0].returned-opened[0].request:null,stats:JSON.parse(JSON.stringify(stats)),longTasks:longTasks.filter(task=>task.start>=queued),spans:spans.filter(span=>span.start>=queued),selectedId:document.querySelector('.project-recent-list .chat-row.selected')?.dataset.chat};
    if(kind.startsWith('completion')){if(result.selectedId!==targetRaw.id)throw Error('completion click lost the latest dynamic selection');if(opened.length!==1)throw Error('one click must open once');}
    if(kind==='parallel-search'){const input=document.querySelector('[data-input="main-query"]');if(input?.value!=='a'||document.activeElement!==input)throw Error('parallel refresh lost the first search character/focus');}
    return result;
  }
  const samples=[];
  for(const kind of ['hover','completion-linked','completion-unlinked','parallel-search','large-project','layout'])for(let index=0;index<8;index++){
    await reset(kind);
    if(kind==='hover'){
      const current=row(targetRaw.id),targets=[current.querySelector('.chat-work-cell'),current.querySelector('.chat-title'),current.querySelector('.chat-actions')].filter(Boolean);
      samples.push(await measure(kind,index,()=>{let previous=null;for(let i=0;i<18;i++){const target=targets[i%targets.length];target.dispatchEvent(new real.PointerEvent('pointerover',{bubbles:true,relatedTarget:previous}));if(previous)previous.dispatchEvent(new real.PointerEvent('pointerout',{bubbles:true,relatedTarget:target}));previous=target;}}));
    }else if(kind.startsWith('completion')){
      activity=[{...raw.find(chat=>chat.id===targetRaw.id),working:false,executionStatus:'completed',executionMs:20000,codexUnread:true,lastActivityAt:Date.now()}];raw=raw.map(chat=>chat.id===targetRaw.id?activity[0]:chat);pendingActivityIds.add(targetRaw.id);const completion=flushSourceRefresh();
      samples.push(await measure(kind,index,()=>row(targetRaw.id).click(),2));await completion;
    }else if(kind==='parallel-search'){
      activity=raw.filter(chat=>activeIds.includes(chat.id)).map(chat=>({...chat,executionMs:21000,generation:{...chat.generation,asOf:Date.now()}}));
      for(const chat of activity)pendingActivityIds.add(chat.id);const output=flushSourceRefresh();
      samples.push(await measure(kind,index,()=>{const list=document.querySelector('.recent-regular-list')||document.querySelector('.project-recent-list');list.scrollTop+=40;list.dispatchEvent(new real.WheelEvent('wheel',{bubbles:true,deltaY:40}));document.querySelector('[data-action="toggle-main-search"]').click();const input=document.querySelector('[data-input="main-query"]');input.value='a';input.dispatchEvent(new real.Event('input',{bubbles:true}));},2));await output;
    }else if(kind==='large-project')samples.push(await measure(kind,index,()=>document.querySelector('.project-node[data-project-entry="normal"][data-project-node="'+targetProject+'"] .project-row .row-name').click()));
    else samples.push(await measure(kind,index,()=>document.querySelector('[data-action="toggle-project-chat-layout"]').click()));
  }
  observer.disconnect();return {projects:projects.length,chats:chats.length,targetProjectChats:counts.get(targetProject),activeIds,samples};
};
