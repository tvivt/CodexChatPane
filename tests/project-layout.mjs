// Data isolation inside a verified, separate Pane/WebView process; never use the daily renderer.
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
const root=new URL('../',import.meta.url),read=path=>readFileSync(new URL(path,root),'utf8');
const backendReplay=process.env.PANE_BACKEND_REPLAY ? JSON.parse(readFileSync(process.env.PANE_BACKEND_REPLAY,'utf8')) : null;
const program=['dynamic.js','i18n.js','usage.js','usage-preload.js','codex-radar.js','codex-radar-view.js','chat-navigation.js','request-speed.js','chat-tree.js','app.js'].map(file=>read('src/'+file).replace(/^import .*;\r?\n/gm,'').replace(/^export /gm,'')).join('\n').replace('const nativeInvoke =','let nativeInvoke =');
const html=read('index.html').replace(/<script\b[\s\S]*?<\/script>/gi,'').replace(/<link\b[^>]*>/gi,'');
const {testTarget}=await import(new URL('tests/pane-test-target.mjs',root));
const socket=new WebSocket(testTarget.webSocketDebuggerUrl);
await new Promise((resolve,reject)=>{socket.addEventListener('open',resolve,{once:true});socket.addEventListener('error',reject,{once:true});});
const scenario=async()=>{
  for(let index=0;index<8;index++)await Promise.resolve();
  const checks=[],check=(value,label)=>{if(!value)throw new Error(label);checks.push(label);};
  const pixelLine=value=>parseFloat(value)>0&&Math.abs(parseFloat(value)-1)<1/(window.devicePixelRatio||1);
  const liveTimers=syncLiveTimers;
  setLanguage('zh');state.showRecentPinned=false;refreshSelectedChatMetrics=async()=>{};syncLiveTimers=()=>{};
  const makeProject=(id,folders=[],extra={})=>nativeProject({id,name:id,path:'D:/'+id,pathValid:true,count:2,...extra},projects.length,{folders});
  const excludeOtherProjects=(...selected)=>[...new Set([...projects.map(p=>p.id),...chats.map(c=>c.projectId)])].filter(id=>!selected.includes(id));
  projects=[makeProject('Alpha',['Folder A']),makeProject('Beta',['Folder B']),makeProject('Empty'),makeProject('NoProject',[],{synthetic:true})];
  const makeChat=(id,projectId,folder='',extra={})=>({...nativeChat({id,title:id,projectId,working:false,codexUnread:false,executionStatus:'completed',activityAt:Date.now(),lastUserMessageAt:Date.now()},0),folder,...extra});
  chats=[makeChat('Needle-a','Alpha','Nested/Child',{codexPinned:true}),makeChat('Needle-b','Beta'),makeChat('Archived-Needle','Alpha','',{sourceArchived:true,reasons:['已归档']}),makeChat('Root Alpha','Alpha'),makeChat('UserNamedFolder','Alpha','对话')];
  state.localProjectFolders=new Set(['Folder A','Folder B','Keep']);state.openFolders=new Set(['Folder A','Folder B','Keep',AUTO_PROJECT_FOLDER_KEY,AUTO_PROJECT_PIN_KEY]);
  state.localChatFolders=new Set([chatFolderKey('Alpha','Nested'),chatFolderKey('Alpha','Nested/Child'),chatFolderKey('Alpha','对话')]);
  state.openChatFolders=new Set([autoChatPinKey('Alpha'),chatFolderKey('Alpha','Nested'),chatFolderKey('Alpha','Nested/Child'),chatFolderKey('Alpha','对话')]);
  state.openPinnedChatFolders=new Set(state.openChatFolders);state.starredProjectIds=new Set(['Alpha']);
  state.projectId='Alpha';state.selectedChatId='Needle-a';state.projectChatLayout='separate';state.projectRecentLinked=true;state.projectArchiveOpen=false;state.archiveProjectIds=new Set(['Alpha','Beta']);
  state.projectQuery=state.projectChatQuery=state.recentQuery='';state.chatDays=3;state.projectsCollapsed=state.projectChatsCollapsed=false;state.showDateBars=false;nativeLoaded=true;
  render();const qs=selector=>document.querySelector(selector),all=selector=>[...document.querySelectorAll(selector)];
  check(qs('.window-name').title==='CodexChatPane v'+appVersion,'titlebar version hint comes from the current package version');
  const initialHistory=qs('.chat-history-controls'),initialButtons=[...initialHistory.querySelectorAll('button')];
  check(!initialHistory.hidden&&initialHistory.getBoundingClientRect().width>0&&initialButtons.length===2&&initialButtons.every(button=>button.disabled&&Number(getComputedStyle(button).opacity)>0&&Number(getComputedStyle(button).opacity)<1),'first launch always shows both history chevrons in the disabled gray state');
  const initialWidth=initialHistory.getBoundingClientRect().width;updateHistoryControls();check(initialHistory.getBoundingClientRect().width===initialWidth&&!initialHistory.hidden,'empty-history refresh keeps the reserved navigation width');
  initialButtons[0].dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,clientX:100,clientY:10}));check(qs('#context-menu').hidden,'right-clicking an empty history never falls back to tool import/export');
  const click=async element=>{check(!!element,'click target exists');element.click();for(let index=0;index<8;index++)await Promise.resolve();};
  const toggleGrouping=()=>click(qs('[data-action="toggle-recent-project-column"]'));
  const project=(id,entry='normal')=>all('.project-node').find(node=>node.dataset.projectNode===id&&node.dataset.projectEntry===entry);
  check(!!qs('.project-chat-structure'),'separate layout is the default');
  const scopedTree=projectTree,scopedChats=projectChatList;let scopedTreeCalls=0,scopedChatCalls=0;
  projectTree=(...args)=>{scopedTreeCalls++;return scopedTree(...args);};projectChatList=(...args)=>{scopedChatCalls++;return scopedChats(...args);};
  render(true,['.main-search-results']);projectTree=scopedTree;projectChatList=scopedChats;
  check(scopedTreeCalls===0&&scopedChatCalls===0,'search-only scope decides generation before touching either structural list');
  check(all('[data-action="toggle-main-search"]').length===1&&!qs('[data-search-scope]'),'one main search button');
  check(!!qs('.window-titlebar [data-action="toggle-main-search"]')&&!qs('.project-recent-panel [data-action="toggle-main-search"]'),'unified search lives only in the titlebar and releases the activity toolbar slot');
  state.codexRadarEnabled=true;render();
  for(const width of [320,650]){document.defaultView.frameElement.style.width=width+'px';render(true);const head=qs('.window-titlebar'),search=qs('.window-titlebar [data-action="toggle-main-search"]'),min=qs('.window-titlebar [data-window-action="minimize"]');check(qs('.window-name').textContent==='ChatPane'&&qs('[data-action="toggle-all-chats"]').nextElementSibling===search&&search.nextElementSibling.classList.contains('window-drag')&&qs('.window-actions').contains(qs('[data-radar-trigger]'))&&head.getBoundingClientRect().right>=min.getBoundingClientRect().right&&!qs('.window-titlebar [data-window-action="close"], .window-titlebar [data-window-action="toggleMaximize"]'),'new titlebar order and tray-only minimize fit without overflow: '+width);}
  document.defaultView.frameElement.style.width='320px';
  {const h=qs('.project-recent-panel > .folder-view-label');fitRecentHeader(h);const filter=h.querySelector('.project-filter-trigger');check(filter.hidden,'narrow toolbar moves the filter to overflow');const next=document.createElement('div');next.innerHTML=projectRecentPanel();updateRecentHeader(h,next.querySelector('.folder-view-label'));check(filter.hidden,'background header refresh keeps the overflow filter hidden');}
  const modeButton=()=>qs('.window-titlebar [data-action="toggle-window-pin"]');
  check(!qs('[data-action="align-chat-list"]')&&modeButton().nextElementSibling.dataset.windowAction==='minimize','window mode connects directly to minimize without a separate fit button');
  document.defaultView.frameElement.style.width='420px';state.codexRadarEnabled=false;render();
  {
    const invoke=nativeInvoke,minimum=recentWindowMinimum,previous=state.windowMode,oldTimeout=setTimeout,oldClear=clearTimeout;
    const calls=[];
    let fits=0, finishFit, nextFit;
    const fitTimer=-344;
    setTimeout=(callback,ms)=>{if(ms!==1000)return oldTimeout(callback,ms);nextFit=callback;return fitTimer;};
    clearTimeout=id=>{if(id===fitTimer)nextFit=null;else oldClear(id);};
    recentWindowMinimum=344;
    state.windowMode='normal';render();
    nativeInvoke=async(command,args)=>{
      if(command==='set_window_mode')calls.push(args.mode);
      if(command!=='align_chat_list')return;
      calls.push('fit:'+args.minWidth);
      if(++fits===2)throw '未找到可对齐的 Codex 聊天列表';
      if(fits===1)await new Promise(resolve=>{finishFit=resolve;});
    };
    await click(modeButton());syncSidebarAlignment();
    check(state.windowMode==='codex'&&calls.join(',')==='codex,fit:344'&&!nextFit,'follow mode fits immediately and does not overlap a pending measurement');
    finishFit();for(let i=0;i<8;i++)await Promise.resolve();
    nextFit();for(let i=0;i<8;i++)await Promise.resolve();
    check(state.windowMode==='codex'&&fits===2&&!!nextFit&&!document.getElementById('toast').textContent.includes('未找到可对齐的 Codex 聊天列表'),'a missing sidebar is silent and schedules another attempt');
    nextFit();for(let i=0;i<8;i++)await Promise.resolve();
    check(fits===3,'an unavailable sidebar can be found on the next probe');
    await click(modeButton());
    check(state.windowMode==='global'&&!nextFit&&calls.at(-1)==='global','leaving follow mode cancels the next probe');
    nativeInvoke=invoke;recentWindowMinimum=minimum;state.windowMode=previous;setTimeout=oldTimeout;clearTimeout=oldClear;render();
  }
  {
    const savedTheme=state.theme;
    state.settingsOpen=true;render();
    check(!qs('[data-input="theme-family"]'),'settings offer appearance modes without the retired theme picker');
    await click(qs('[data-action="set-theme"][data-theme="light"]'));
    await click(qs('[data-action="close-settings"]'));
    state.settingsOpen=true;render();
    check(qs('[data-action="set-theme"][data-theme="light"]').classList.contains('active')&&document.documentElement.dataset.theme==='light','reopening settings retains the selected light mode');
    await click(qs('[data-action="set-theme"][data-theme="system"]'));
    check(document.documentElement.dataset.theme===(document.defaultView.matchMedia('(prefers-color-scheme: light)').matches?'light':'dark'),'system appearance resolves to the current Windows/browser preference');
    state.theme=savedTheme;state.settingsOpen=false;render();
  }
  const topSearch=()=>qs('.window-titlebar [data-action="toggle-main-search"]');topSearch().focus();topSearch().dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}));await click(topSearch());check(state.mainSearchOpen&&all('[data-input="main-query"]').length===1,'one keyboard button activation opens the original unified search once');await click(topSearch());check(!state.mainSearchOpen,'the same top search button closes without creating a duplicate');
  check(!qs('.project-row .chat-status-bar'),'project color strips removed');
  check(!qs('.project-row [data-action="new-project-chat"]')&&!qs('.project-row [data-action="toggle-project-archive"]'),'separate layout project rows omit chat actions');
  check(qs('.project-structure > .folder-view-label [data-action="new-project-chat"]').dataset.id==='Alpha'&&qs('.project-structure > .folder-view-label [data-action="toggle-project-archive"]').dataset.id==='Alpha','Projects header actions target current project');
  check(all('.project-structure > .folder-view-label > button').slice(-3).map(button=>button.dataset.action).join(',')==='toggle-project-archive,new-project-chat,toggle-project-section','Projects title ends with archive, new chat, close');
  check(all('.project-chat-structure > .folder-view-label > button').length===1&&!qs('.project-structure > .folder-view-label [data-action="new-project-folder"]'),'Chats title has only close; Projects title omits folder creation');
  check(qs('.project-layout-toggle use').getAttribute('href')==='#i-layout-tree'&&!qs('.project-layout-toggle').classList.contains('active'),'separate layout offers undecorated tree destination icon');
  check(getComputedStyle(qs('.new-project-chat-button')).color!==getComputedStyle(qs('.project-layout-toggle')).color,'new chat is emphasized separately from layout toggle');
  check(!!qs('.project-chat-structure .structure-chat-row .structure-work-status .chat-work-cell'),'separate Chats uses a plain status at the end of the shared conversation row');
  const compactChatRow=qs('.project-chat-structure .chat-row');
  check(state.projectChatTimeWidth===240&&getComputedStyle(compactChatRow).gridTemplateColumns.split(' ').length===2+Number(compactChatRow.classList.contains('with-preview')),'saved 240px time width does not reserve structural space');
  check(!qs('[data-resize="project-chat-time"]'),'obsolete structural time resizer is absent');
  check(!qs('.projects-workspace .chat-status-bar, .projects-workspace .row-bar, .projects-workspace .activity-bar'),'main panel has no decorative stripe DOM');
  check(!qs('.project-chat-structure [data-chat-folder-toggle="auto:Alpha"]')&&!!qs('.project-chat-structure .project-chat-list > [data-chat="Root Alpha"]'),'root chats are directly visible with legacy automatic folder collapsed');
  check(!qs('.project-archive-panel')&&!projectArchivesShown('Alpha')&&!projectArchivesShown('Beta'),'legacy per-project archive marks do not reopen the global archive');
  const rootItems=[...qs('.project-chat-structure .project-chat-list').children];
  check(rootItems[0].hasAttribute('data-pin-folder')&&rootItems.filter(item=>item.matches('.chat-folder-section')).every(item=>rootItems.indexOf(item)<rootItems.findIndex(item=>item.matches('.chat-row'))),'root order is priority, saved custom folders, then ungrouped chats');
  check(!!all('.project-chat-structure [data-chat-folder-toggle]').find(row=>row.dataset.chatFolderToggle===chatFolderKey('Alpha','对话'))&&!!qs('.project-chat-structure [data-chat="UserNamedFolder"]'),'a user folder actually named 对话 is retained');
  const noLines=()=>all('.project-structure .folder-row, .project-structure .project-row, .project-chat-list .section-head, .project-chat-list .chat-row, .project-archive-panel .chat-row').every(row=>{const style=getComputedStyle(row);return style.borderTopWidth==='0px'&&style.borderBottomWidth==='0px';});
  check(noLines(),'separate Projects and Chats list rows and folder headers have no persistent horizontal borders');
  check(parseFloat(getComputedStyle(qs('.project-structure > .folder-view-label')).borderBottomWidth)>0&&parseFloat(getComputedStyle(qs('.project-chat-structure > .folder-view-label')).borderBottomWidth)>0,'pane title boundaries remain');
  const dropProbe=project('Alpha').firstElementChild;dropProbe.classList.add('drop-before');check(getComputedStyle(dropProbe).boxShadow!=='none','project drag insertion line remains');dropProbe.classList.remove('drop-before');
  const folderDropProbe=qs('.project-structure .folder-row');folderDropProbe.classList.add('drop-before');check(getComputedStyle(folderDropProbe,'::before').height==='3px'&&getComputedStyle(folderDropProbe).boxShadow!=='none','folder drag insertion hint remains');folderDropProbe.classList.remove('drop-before');
  check(!!folderDropProbe.querySelector('[data-tree-arrow="project-folder"] path[fill="currentColor"]')&&!!qs('.project-chat-list [data-tree-arrow="chat-folder"] path[fill="none"]'),'project folders use solid triangles and conversation folders hollow triangles');
  check(!!qs('.project-recent-list .chat-work-day')&&pixelLine(getComputedStyle(qs('.project-recent-list .chat-row:not(.recent-pinned-chat)')).borderBottomWidth),'dynamic dates and ordinary thin horizontal row lines remain');
  state.recentProjectSort='asc';state.recentProjectMode='groups';state.recentProjectColumnVisible=false;render(true);check(!!qs('.project-recent-list .recent-project-heading')&&!qs('.project-recent-list .dynamic-project-separator:not(.recent-pin-separator)'),'dynamic project headings replace cross-project separator lines');state.recentProjectSort='off';state.recentProjectMode='flat';state.recentProjectColumnVisible=true;render(true);
  const dynamicRow=qs('.project-recent-list .global-chat-row');
  check(getComputedStyle(dynamicRow).gridTemplateColumns.split(' ').length===3+Number(dynamicRow.classList.contains('with-preview')),'legacy project grid uses only arrow, project and conversation tracks');
  const cx=element=>{const rect=element.getBoundingClientRect();return rect.left+rect.width/2;};
  const projectCell=dynamicRow.querySelector('.global-chat-project'),dynamicTitle=dynamicRow.querySelector('.chat-title-line');
  check(Math.abs(projectCell.getBoundingClientRect().left-dynamicRow.querySelector('.recent-tree-slot').getBoundingClientRect().right-5)<1&&dynamicTitle.firstElementChild.matches('.recent-work-lead'),'legacy project column is preserved and status starts the conversation line');
  check(Math.abs(cx(qs('.project-recent-column-resizer.project-column'))-(projectCell.getBoundingClientRect().right+dynamicTitle.getBoundingClientRect().left)/2)<1,'project resize handle follows its real boundary after stripe removal');
  await toggleGrouping();const hiddenRow=qs('.recent-project-group .global-chat-row');
  check(!!qs('.recent-project-group')&&!hiddenRow.querySelector('.global-chat-project')&&getComputedStyle(hiddenRow).gridTemplateColumns.split(' ').length===1+Number(hiddenRow.classList.contains('with-preview'))&&hiddenRow.querySelector('.chat-work-cell').closest('.chat-title-line'),'P grouping puts projects in headings and keeps status inside the conversation line');
  check(getComputedStyle(hiddenRow).paddingInlineStart===getComputedStyle(hiddenRow.parentElement.firstElementChild).paddingInlineStart,'a top-level grouped conversation starts at the same inset as its project header');
  await toggleGrouping();
  const currentFont=state.fontRow;
  for(const font of [12,16]){state.fontRow=font;render(true);const dynamicHeight=qs('.project-recent-list .chat-row').getBoundingClientRect().height,projectHeight=qs('.project-row').getBoundingClientRect().height,folderHeight=qs('.project-structure .folder-row').getBoundingClientRect().height,chatHeight=qs('.project-chat-list .chat-row').getBoundingClientRect().height;check(Math.abs(dynamicHeight-chatHeight)<1&&Math.abs(projectHeight-folderHeight)<1,'conversation heights match across views and heading heights match each other at font '+font);}
  state.fontRow=currentFont;render(true);
  const disclosure=(id,entry='normal')=>{
    const arrow=project(id,entry).querySelector('[data-action="toggle-project-box"] [data-tree-arrow="project"]');
    return getComputedStyle(arrow).transform==='none'?'#i-chevron-right':'#i-chevron-down';
  };
  check(!qs('.project-row [data-action="toggle-project-box"]')&&getComputedStyle(project('Alpha').firstElementChild).gridTemplateColumns.split(' ').length===2,'separate projects omit every project arrow and its extra grid slot');
  check(project('Alpha').querySelector('.project-icon use').getAttribute('href')==='#i-project'&&!qs('use[href="#i-box"], use[href="#i-box-open"]'),'original project icon replaces box variants');
  toggleProjectStar(projects[0]);render(true);check(!qs('.project-structure [data-folder-key="auto:pin"]'),'last starred project removes empty priority header');
  toggleProjectStar(projects[0]);render(true);
  const projectGroupKeys=all('.project-structure > .tree > .folder-node').map(node=>projectDragFolderKey(node));
  check(!!qs('.project-structure [data-folder-key="auto:pin"]')&&projectGroupKeys.indexOf(AUTO_PROJECT_FOLDER_KEY)<projectGroupKeys.indexOf(AUTO_PROJECT_PIN_KEY),'a restored priority folder stays below 项目');
  chats[0].codexPinned=false;render(true);check(!qs('.project-chat-structure [data-pin-folder]')&&!!qs('.project-chat-structure .project-chat-list > [data-chat="Root Alpha"]'),'empty priority hides while direct root chats remain');
  await click(qs('.project-chat-structure [data-chat="Needle-a"] [data-action="toggle-chat-star"]'));
  check(!!qs('.project-chat-structure [data-pin-folder]'),'first starred chat shows priority group');
  state.projectId='Beta';render(true);check(!qs('.project-chat-structure [data-pin-folder]'),'Alpha starred chat does not create Beta priority group');
  chats[1].starred=true;render(true);check(qs('.project-chat-structure [data-pin-folder] .row-label > .count').textContent.trim()==='1','Beta priority counts only Beta chat');
  chats[1].starred=false;render(true);check(!qs('.project-chat-structure [data-pin-folder]'),'last Beta star removes its priority group');
  state.projectId='Alpha';chats[0].starred=false;chats[0].codexPinned=true;render(true);
  check(qs('.project-chat-structure [data-pin-folder] .row-label > .count').textContent.trim()==='1','Alpha pinned membership remains independent');
  check(!!qs('.project-chat-list .chat-row[draggable="true"]')&&!qs('[data-drag-chat-folder]'),'structural chats can move into folders; folder titles are not drag sources');
  const synthetic=qs('.special-project .project-icon').getBoundingClientRect(),folder=qs('.project-structure .folder-row > .folder-icon').getBoundingClientRect();
  check(synthetic.left<folder.left,'separate standalone project does not reserve folder-arrow space');
  const menuFor=node=>{node.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,clientX:40,clientY:100}));return all('#context-menu button[data-menu-action]');};
  const menuItem=(items,label)=>items.find(item=>item.textContent===label);
  const submitMenu=async(button,name)=>{await click(button);const request=appDialogRequest;closeAppDialog();request.onSubmit(name);for(let index=0;index<8;index++)await Promise.resolve();};
  menuFor(qs('.project-chat-structure [data-chat="Needle-a"]'));
  check(all('#context-menu > .context-submenu').map(item=>item.querySelector('.context-submenu-trigger span').textContent).join(',')==='对话,对话文件夹,对话树,动态区','conversation context menu uses the four ordered groups');
  check(!qs('#context-menu [data-menu-action="locate"], #context-menu [data-menu-action="directory"]')&&all('#context-menu [role="menuitemradio"] span:last-child').map(item=>item.textContent).join(',')==='自动,始终加入,移出','conversation menu omits project/directory and preserves activity options');
  for (const pinned of [false,true]) {
    state.showRecentPinned=pinned;render(true);
    const area=pinned?'.recent-pinned-items':'.recent-regular-list';
    menuFor(qs(`${area} [data-chat="Needle-a"]`));
    check(!qs('#context-menu [data-menu-action="chat-folder-new"], #context-menu [data-targetaction="folder"]')&&!!qs('#context-menu [data-menu-action="recent-auto"]')&&!!qs('#context-menu [data-codexaction="rename"]'),'activity menu keeps chat actions without folders in '+area);
    hideContextMenu();
  }
  state.showRecentPinned=false;render(true);
  state.selectedChatIds=new Set(['Needle-a','Needle-b']);menuFor(qs('.project-chat-structure [data-chat="Needle-a"]'));check(qs('#context-menu [data-menu-action="chat-folder-new"]').getAttribute('aria-disabled')==='true'&&qs('#context-menu [data-targetaction="folder"]').getAttribute('aria-disabled')==='true','cross-project multiselection preserves creation and movement restrictions');state.selectedChatIds.clear();
  menuFor(project('Alpha').firstElementChild);check(!!qs('#context-menu [data-menu-action="directory"]'),'project context menu retains open directory');hideContextMenu();
  state.localProjectFolders.add('Folder A/Child');state.openFolders.add('Folder A/Child');render();
  const projectFolder=path=>all('.project-structure .folder-node').find(node=>node.dataset.folder===path)?.firstElementChild;
  let menu=menuFor(projectFolder('Folder A/Child'));
  check(menuItem(menu,'新建项目文件夹').dataset.parent==='Folder A'&&menuItem(menu,'新建项目子文件夹').dataset.parent==='Folder A/Child','nested project menu distinguishes sibling and child parents');
  await submitMenu(menuItem(menu,'新建项目文件夹'),'Peer');check(state.localProjectFolders.has('Folder A/Peer'),'project sibling creation targets same level');
  menu=menuFor(projectFolder('Folder A/Child'));await submitMenu(menuItem(menu,'新建项目子文件夹'),'Grand');check(state.localProjectFolders.has('Folder A/Child/Grand'),'project subfolder creation targets inside clicked folder');
  menu=menuFor(qs('.project-structure [data-folder-key="auto:pin"]'));check(!menuItem(menu,'新建项目子文件夹'),'virtual project priority has no subfolder entry');hideContextMenu();
  const chatFolder=(path,container='.project-chat-structure')=>all(container+' [data-chat-folder-toggle]').find(row=>row.dataset.chatFolderToggle===chatFolderKey('Alpha',path));
  menu=menuFor(chatFolder('Nested/Child'));
  check(menuItem(menu,'新建对话文件夹').dataset.parent==='Nested'&&menuItem(menu,'新建对话子文件夹').dataset.parent==='Nested/Child'&&menuItem(menu,'新建对话文件夹').dataset.projectid==='Alpha','chat menu scopes sibling and child to owning project');
  state.projectId='Beta';await submitMenu(menuItem(menu,'新建对话文件夹'),'Peer');check(state.localChatFolders.has(chatFolderKey('Alpha','Nested/Peer'))&&!state.localChatFolders.has(chatFolderKey('Beta','Nested/Peer')),'chat sibling creation keeps context project when selection changes');
  state.projectId='Alpha';render();menu=menuFor(chatFolder('Nested/Child'));await submitMenu(menuItem(menu,'新建对话子文件夹'),'Grand');check(state.localChatFolders.has(chatFolderKey('Alpha','Nested/Child/Grand')),'chat subfolder creation targets clicked folder');
  menu=menuFor(qs('.project-chat-structure [data-pin-folder] .chat-folder-head'));check(!menuItem(menu,'新建对话子文件夹'),'virtual chat priority has no subfolder entry');hideContextMenu();
  const badgeValues=row=>['waiting-input','unread','working'].map(tone=>Number(row.querySelector('.project-count-badge.'+tone)?.textContent.replace(/\D/g,'')||0));
  const badgeSamples=[makeChat('badge-wait','Alpha','Nested/Child',{waitingForInput:true,working:true}),makeChat('badge-unread','Alpha','Nested/Child',{codexUnread:true,attentionAt:Date.now()}),makeChat('badge-work','Alpha','Nested/Child',{working:true})];
  chats.push(...badgeSamples);projects[0].folders=['Folder A','Folder A/Child'];render(true);
  const projectParent=projectFolder('Folder A'),chatParent=chatFolder('Nested');
  check(JSON.stringify(badgeValues(projectParent))==='[1,1,1]'&&JSON.stringify(badgeValues(chatParent))==='[1,1,1]','nested folder status summaries deduplicate chats appearing through multiple project paths');
  check(chatParent.querySelector('.row-label > .count').textContent==='0'&&projectParent.querySelector('.row-label > .count').textContent==='2','folder original direct-chat and project-entry count meanings are preserved');
  const adjacent=row=>{const count=row.querySelector('.row-label > .count'),badges=row.querySelector('.row-label > .project-status-end');return !!count&&!!badges&&count.nextElementSibling===badges&&Math.abs(badges.getBoundingClientRect().left-count.getBoundingClientRect().right-5)<1;};
  check(adjacent(projectParent)&&adjacent(chatParent)&&adjacent(project('Alpha').firstElementChild),'project and folder badges immediately follow counts with matching spacing');
  await click(projectParent.querySelector('.folder-disclosure'));
  await click(chatParent.querySelector('.folder-disclosure'));
  for(const sample of badgeSamples){sample.waitingForInput=false;sample.working=false;sample.codexUnread=false;sample.attentionAt=0;}
  render(true);check(projectParent===projectFolder('Folder A')&&!projectParent.querySelector('.project-count-badge')&&chatParent===chatFolder('Nested')&&!chatParent.querySelector('.project-count-badge'),'collapsed folder headers update in place and clear zero statuses');
  await click(projectParent.querySelector('.folder-disclosure'));
  await click(chatParent.querySelector('.folder-disclosure'));
  chats=chats.filter(chat=>!badgeSamples.some(sample=>sample.id===chat.id));projects[0].folders=['Folder A'];render();
  const layout=qs('.layout'),title=qs('.window-titlebar'),tree=qs('.project-structure .tree');
  await click(qs('[data-action="toggle-project-chat-layout"]'));
  check(!qs('.project-chat-structure')&&!!project('Alpha').querySelector('.inline-project-chats'),'inline opens selected chat');
  check(!qs('.project-row [data-action="new-project-chat"], .project-row [data-action="toggle-project-archive"]')&&all('.new-project-chat-button').length===1,'tree mode keeps a single Projects-header action pair');
  check(qs('.project-layout-toggle use').getAttribute('href')==='#i-layout-split','tree layout offers split-window destination icon');
  const center=element=>{const rect=element.getBoundingClientRect();return rect.left+rect.width/2;};
  const parentIcon=()=>projectFolder('Folder A').querySelector('.folder-icon'),childArrow=()=>project('Alpha').querySelector('[data-action="toggle-project-box"]');
  const afterGap=center(childArrow())-center(parentIcon());
  check(Math.abs(afterGap)<1,'compact 16px parent-child arrow/icon slot centers align');
  check(Math.abs(center(projectFolder('Folder A/Child').querySelector('.folder-disclosure'))-center(parentIcon()))<1,'nested project folder arrow aligns with parent icon');
  check(Math.abs(center(project('Alpha').querySelector('.inline-project-chats .chat-folder-head .folder-disclosure'))-center(project('Alpha').querySelector('.project-icon')))<1,'project child chat-folder arrow aligns with project icon');
  const nested=chatFolder('Nested','.inline-project-chats'),child=chatFolder('Nested/Child','.inline-project-chats'),grand=chatFolder('Nested/Child/Grand','.inline-project-chats');
  check(Math.abs(center(child.querySelector('.folder-disclosure'))-center(nested.querySelector('.folder-disclosure'))-16)<1&&Math.abs(center(grand.querySelector('.folder-disclosure'))-center(child.querySelector('.folder-disclosure'))-16)<1,'chat folders use one 16px step at each level without repeated absolute indentation');
  const inline=project('Alpha').querySelector('.inline-project-chats');
  const inlineStyle=getComputedStyle(inline),listStyle=getComputedStyle(inline.firstElementChild),headStyle=getComputedStyle(inline.querySelector('.chat-folder-head'));
  check(inlineStyle.borderLeftWidth==='0px'&&headStyle.borderTopWidth==='0px'&&headStyle.borderBottomWidth==='0px','inline chat area has no frame lines');
  check(listStyle.paddingBottom==='0px','inline chat list has no inherited 44px bottom padding');
  check(layout===qs('.layout')&&title===qs('.window-titlebar')&&tree===qs('.project-structure .tree'),'layout switch reuses main DOM');
  const originalIcon=project('Alpha').querySelector('.project-icon use').getAttribute('href');
  await click(project('Alpha').querySelector('[data-action="toggle-project-box"]'));
  check(disclosure('Alpha')==='#i-chevron-right'&&!project('Alpha').querySelector('.inline-project-chats'),'project arrow closes ordinary entry');
  await click(project('Alpha').querySelector('[data-action="toggle-project-box"]'));
  check(disclosure('Alpha')==='#i-chevron-down'&&project('Alpha').querySelector('.project-icon use').getAttribute('href')===originalIcon,'project arrow opens entry without changing project icon');
  await click(project('Alpha','pin').firstElementChild);
  check(!!project('Alpha','pin').querySelector('.inline-project-chats')&&!!project('Alpha').querySelector('.inline-project-chats'),'normal and pinned boxes both open');
  check(disclosure('Alpha')==='#i-chevron-down'&&disclosure('Alpha','pin')==='#i-chevron-down','each open project entry arrow points down');
  for(const entry of ['normal','pin']){
    const root=project('Alpha',entry).querySelector('.project-chat-list'),sections=[...root.children].filter(item=>item.matches('.chat-folder-section'));
    check(!root.querySelector('[data-chat-folder-toggle="auto:Alpha"]')&&!!root.querySelector(':scope > [data-chat="Root Alpha"]')&&sections.filter(item=>!item.hasAttribute('data-pin-folder')).map(item=>chatFolderName(item.firstElementChild.dataset.chatFolderToggle)).join(',')==='Nested,对话','tree '+entry+' keeps custom folder order and direct root chats without virtual layer');
    const rootChat=root.querySelector(':scope > [data-chat="Root Alpha"]');
    check(rootChat.querySelector('.chat-branch-spacer:empty')&&rootChat.querySelector('.chat-title-line').lastElementChild.matches('.structure-work-status'),'tree '+entry+' root leaf keeps its status at the end');
    const nestedItems=[...root.querySelector('[data-drop-folder="Nested/Child"]').children].slice(1);check(nestedItems[0].matches('.chat-folder-section')&&nestedItems.at(-1).matches('.chat-row'),'tree '+entry+' nested folders precede direct chat members');
  }
  const moving=makeChat('Move-out','Alpha','Nested/Child');chats.push(moving);state.selectedChatId=moving.id;render();
  await click(project('Alpha').querySelector('[data-chat="Move-out"] [data-action="move-chat-out"]'));
  check(moving.folder===''&&moving.projectId==='Alpha'&&!!project('Alpha').querySelector('.project-chat-list > [data-chat="Move-out"].selected')&&!!project('Alpha','pin').querySelector('.project-chat-list > [data-chat="Move-out"].selected'),'move-out preserves project assignment and selection while showing the chat directly at both roots');
  chats=chats.filter(chat=>chat.id!==moving.id);state.selectedChatId='Needle-a';render();
  check(Math.abs(center(project('Alpha','pin').querySelector('[data-action="toggle-project-box"]'))-center(qs('.project-structure [data-folder-key="auto:pin"]').querySelector('.folder-icon')))<1,'pinned child arrow aligns with priority-folder icon');
  menu=menuFor(chatFolder('Nested/Child','.project-node[data-project-entry="pin"]'));
  check(menuItem(menu,'新建对话文件夹').dataset.parent==='Nested'&&menuItem(menu,'新建对话子文件夹').dataset.parent==='Nested/Child'&&menuItem(menu,'新建对话文件夹').dataset.entry==='pin','pinned tree chat menu preserves sibling/child path and entry scope');
  state.projectId='Beta';await submitMenu(menuItem(menu,'新建对话文件夹'),'TreePeer');check(state.localChatFolders.has(chatFolderKey('Alpha','Nested/TreePeer'))&&!state.localChatFolders.has(chatFolderKey('Beta','Nested/TreePeer')),'tree menu creates in owning project even when another project is current');
  state.projectId='Alpha';render();
  await click(project('Alpha','pin').querySelector('[data-action="toggle-project-box"]'));
  check(disclosure('Alpha','pin')==='#i-chevron-right'&&disclosure('Alpha')==='#i-chevron-down'&&!project('Alpha','pin').querySelector('.inline-project-chats')&&!!project('Alpha').querySelector('.inline-project-chats'),'pinned arrow closes only its own project copy');
  await click(project('Alpha','pin').querySelector('[data-action="toggle-project-box"]'));
  chats[0].codexPinned=false;render(true);check(!project('Alpha').querySelector('[data-pin-folder]')&&!project('Alpha','pin').querySelector('[data-pin-folder]'),'empty chat priority hides in both project copies');
  chats[0].starred=true;render(true);check(!!project('Alpha').querySelector('[data-pin-folder]')&&!!project('Alpha','pin').querySelector('[data-pin-folder]'),'first chat star restores priority in both copies');
  chats[0].starred=false;chats[0].codexPinned=true;render(true);check(noLines(),'inline nested folders, project and chat rows have no horizontal borders');
  const aligned=(entry)=>{
    const node=project('Alpha',entry).querySelector('.inline-project-chats');
    chats.push(makeChat('NoState-'+entry,'Alpha','Nested/Child'));
    chats[0].working=true;chats[0].executionStatus='inProgress';render(true);
    const group=node.querySelector('[data-drop-folder="Nested/Child"]');
    const active=group.querySelector('[data-chat="Needle-a"]'),idle=group.querySelector('[data-chat="NoState-'+entry+'"]');
    check(!!active.querySelector('.chat-title-line .structure-work-status .chat-work-status')&&!idle.querySelector('.structure-work-status .chat-work-status'),'inline '+entry+' shows plain status only when present');
    check(adjacent(project('Alpha',entry).firstElementChild)&&adjacent(chatFolder('Nested','.project-node[data-project-entry="'+entry+'"]')),'inline '+entry+' project and folder badges follow their counts');
    check(!!node.querySelector('.chat-work-cell,.chat-work-day,.chat-work-time'),'inline '+entry+' includes the shared time cell');
    check(!node.querySelector('.chat-status-bar')&&getComputedStyle(active).gridTemplateColumns.split(' ').length===2+Number(active.classList.contains('with-preview'))&&active.querySelector('.chat-title-line').lastElementChild.matches('.structure-work-status'),'inline '+entry+' keeps active state at the end when the stripe is off');
    check(Math.abs(active.querySelector('.chat-title').getBoundingClientRect().left-idle.querySelector('.chat-title').getBoundingClientRect().left)<1,'inline '+entry+' idle status does not shift the starting position of the title');
    check(!!qs('.project-recent-list [data-chat="Needle-a"] .chat-work-time'),'dynamic running duration remains');
    chats=chats.filter(chat=>chat.id!=='NoState-'+entry);chats[0].working=false;chats[0].executionStatus='completed';render(true);
  };
  aligned('normal');aligned('pin');
  const pinned=project('Alpha','pin').querySelector('.inline-project-chats');
  const pinnedFolder=pinned.querySelector('[data-chat-folder-toggle]');const pinnedKey=pinnedFolder.dataset.chatFolderToggle;
  await click(pinnedFolder);check(!state.openPinnedChatFolders.has(pinnedKey)&&state.openChatFolders.has(pinnedKey),'chat folders expand independently');
  await click(project('Beta').firstElementChild);
  check(!project('Alpha').querySelector('.inline-project-chats')&&!!project('Beta').querySelector('.inline-project-chats')&&!!project('Alpha','pin').querySelector('.inline-project-chats'),'ordinary box is exclusive; pinned remains open');
  await click(project('Beta').firstElementChild);await click(project('Alpha').firstElementChild);
  check(state.openChatFolders.has(chatFolderKey('Alpha','Nested/Child')),'closing box retains internal folder state');
  await click(qs('.project-recent-list [data-chat="Root Alpha"]'));
  check(!!project('Alpha').querySelector('.project-chat-list > [data-chat="Root Alpha"].selected')&&!state.openChatFolders.has(autoChatFolderKey('Alpha')),'linked root chat locates directly without reopening a removed virtual folder');
  state.selectedChatId='Needle-a';render();
  state.selectedProjectFolder='Keep';state.selectedProjectIds=new Set(['Beta']);
  await click(qs('.project-recent-list [data-chat="Needle-a"]'));
  check(state.selectedProjectIds.size===0&&!state.selectedProjectFolder&&state.selectedChatId==='Needle-a'&&state.projectId==='Alpha','linked dynamic click clears stale project selection');
  check(project('Alpha').firstElementChild.classList.contains('selected')&&!!project('Alpha').querySelector('[data-chat="Needle-a"].selected'),'linked normal project and chat highlighted');
  check(state.openPinnedProjectIds.has('Alpha')&&!state.openPinnedChatFolders.has(pinnedKey)&&state.openFolders.has('Keep'),'linkage preserves PIN and other branches');
  const beforeBrowse=()=>JSON.stringify([state.projectId,state.selectedChatId,state.openProjectId,state.openProjectBranch,[...state.openFolders],[...state.openChatFolders],[...state.openPinnedProjectIds]]);
  state.projectRecentLinked=false;const unlinked=beforeBrowse();await click(qs('.project-recent-list [data-chat="Needle-b"]'));check(beforeBrowse()===unlinked,'unlinked dynamic click preserves browsing');
  await click(qs('[data-action="toggle-main-search"]'));const input=qs('[data-input="main-query"]');input.focus();
  check(qs('.window-titlebar [data-action="toggle-main-search"]').getAttribute('aria-pressed')==='true'&&qs('.window-titlebar [data-action="toggle-main-search"]').classList.contains('active'),'titlebar search updates activation during a scoped render');
  input.value='Needle';input.setSelectionRange(1,5,'backward');input.dispatchEvent(new Event('input',{bubbles:true}));
  check(document.activeElement===input&&input.selectionStart===1&&input.selectionEnd===5,'search input preserves selection');
  render(true);check(document.activeElement===input&&input.selectionStart===1&&input.selectionEnd===5&&input.selectionDirection==='backward','background preserves unified search selection');
  check(beforeBrowse()===unlinked,'typing preserves browsing');
  for(const scope of ['dynamic','project','chat','all']){
    await click(qs('[data-picker="main-search-scope"] .picker-trigger'));
    await click(qs('[data-picker="main-search-scope"] [data-value="'+scope+'"]'));
    check(beforeBrowse()===unlinked,'scope '+scope+' preserves browsing');
    const ids=mainSearchItems().filter(item=>item.kind==='chat').map(item=>item.id);check(ids.length===new Set(ids).size,'scope '+scope+' deduplicates chat IDs');
    check(!ids.includes('Archived-Needle'),'archive excluded in scope '+scope);
  }
  state.mainSearchScope='chat';render(true,['.project-recent-panel','.main-search-results']);
  const results=all('.search-result');check(results.length===2,'keyboard fixture has exactly two search results');
  const key=(target,value)=>target.dispatchEvent(new KeyboardEvent('keydown',{key:value,bubbles:true}));
  input.focus();key(input,'ArrowUp');check(document.activeElement===results[1],'Up from search input selects last result');
  key(results[1],'ArrowDown');check(document.activeElement===results[0],'Down from last result wraps to first');
  key(results[0],'ArrowUp');check(document.activeElement===results[1],'Up from first result wraps to last');
  input.focus();key(input,'ArrowDown');check(document.activeElement===results[0],'Down from search input selects first result');
  input.focus();input.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));check(beforeBrowse()===unlinked&&!state.mainSearchOpen,'Escape preserves browsing');
  check(qs('.window-titlebar [data-action="toggle-main-search"]').getAttribute('aria-pressed')==='false'&&!qs('.window-titlebar [data-action="toggle-main-search"]').classList.contains('active'),'Escape clears the titlebar search activation');
  await click(qs('[data-action="toggle-main-search"]'));state.mainSearchScope='chat';state.mainSearchQuery='Needle-b';render(true,['.project-recent-panel','.main-search-results']);
  await click(qs('.search-result'));
  check(state.projectId==='Beta'&&state.selectedChatId==='Needle-b'&&!!project('Beta').querySelector('[data-chat="Needle-b"].selected')&&!state.mainSearchOpen,'explicit search hit locates with linkage disabled');
  state.projectId='Alpha';render();await click(qs('.project-structure > .folder-view-label [data-action="toggle-project-archive"]'));
  state.mainSearchOpen=true;state.mainSearchQuery='Archived-Needle';state.mainSearchScope='chat';render(true,['.project-recent-panel','.main-search-results']);
  check(mainSearchItems().length===1,'archive visibility applies to global search');await click(qs('.search-result'));
  check(!!qs('.project-archive-panel [data-chat="Archived-Needle"].selected')&&!qs('.inline-archive'),'tree archive search uses the shared archive view');
  menuFor(qs('.project-archive-panel [data-chat="Archived-Needle"]'));check(qs('#context-menu [data-codexaction="archive"]').textContent==='恢复对话'&&!!qs('#context-menu [data-menu-action="chat-preview"]')&&qs('#context-menu').querySelectorAll('[data-menu-action]').length===2,'archived chat retains only its original restore and preview actions');hideContextMenu();
  await click(project('Beta').firstElementChild);check(state.projectArchiveOpen&&!!qs('.project-archive-panel')&&!qs('.project-archive-panel [data-chat]')&&qs('.project-structure [data-action="toggle-project-archive"]').getAttribute('aria-pressed')==='true','actual project click keeps global archive open with empty Beta content');
  await click(project('Alpha').firstElementChild);check(!!qs('.project-archive-panel [data-chat="Archived-Needle"]'),'returning to Alpha replaces archive content without changing the shared switch');
  const archiveCount=()=>qs('.project-structure .archive-chat-count').textContent;
  const archivedNeedle=chats.find(chat=>chat.id==='Archived-Needle');
  const originalArchiveCount=Number(archiveCount());
  for(const archived of [false,true]){
    const before={...archivedNeedle};archivedNeedle.sourceArchived=archived;
    refreshSourceChatViews([{before,chat:archivedNeedle}]);
    check(archiveCount()===String(originalArchiveCount-1+Number(archived))&&archiveCount()===qs('.project-archive-panel .count').textContent,'archive button and open project list count follow source changes');
  }
  await click(project('Beta').firstElementChild);check(archiveCount()==='0','archive count follows selected project');await click(project('Alpha').firstElementChild);
  check(noLines(),'archived inline rows and internal archive heading also have no lines');
  await click(project('Empty').firstElementChild);check(project('Empty').textContent.includes('暂无对话')&&qs('.project-structure > .folder-view-label [data-action="new-project-chat"]').dataset.id==='Empty','empty project supports browsing and header creation');
  project('Empty').querySelector('.project-chat-list').dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,clientX:30,clientY:100}));
  check(qs('#context-menu').textContent.includes('新建对话文件夹')&&qs('#context-menu [data-menu-action="chat-folder-new"]').dataset.projectid==='Empty','empty context menu creates folder in its own project');hideContextMenu();
  const calls=[];nativeInvoke=async(command,args)=>{calls.push([command,args]);return null;};
  await click(qs('.project-structure > .folder-view-label [data-action="new-project-chat"]'));
  check(calls.some(([command,args])=>command==='new_chat'&&args.projectId==='Empty'),'new chat calls native entry with the clicked project');
  nativeInvoke=null;
  state.selectedChatId='Needle-b';revealChatInStructure(chats[1]);render();
  const normalRow=project('Beta').firstElementChild,pinRow=project('Alpha','pin').firstElementChild,chatRowNode=project('Beta').querySelector('[data-chat="Needle-b"]');
  const timerCount=scheduled.filter(ms=>ms===160).length;chats[1].working=true;chats[1].executionStatus='inProgress';render(true);
  check(normalRow===project('Beta').firstElementChild&&pinRow===project('Alpha','pin').firstElementChild&&chatRowNode===project('Beta').querySelector('[data-chat="Needle-b"]'),'background refresh reuses inline rows and PIN rows');
  check(scheduled.filter(ms=>ms===160).length===timerCount,'background does not persist folders');
  check(!!project('Beta').querySelector('.project-count-badge.working'),'background updates project activity');
  await click(qs('[data-action="toggle-project-chat-layout"]'));check(!!qs('.project-chat-structure [data-chat="Needle-b"].selected'),'returning to separate layout locates selected chat');
  check(!qs('.project-row [data-action="new-project-chat"]')&&!qs('.project-chat-structure [data-action="new-project-chat"]')&&qs('.project-structure > .folder-view-label [data-action="new-project-chat"]').dataset.id==='Beta','both layouts keep only Projects-header actions');
  check(!!qs('.project-chat-structure .structure-work-status .chat-work-status')&&!!qs('.project-chat-structure .chat-work-time'),'separate working row shows status and duration');
  chats.push(makeChat('NoState-separate','Beta'));render(true);
  const separateRows=qs('.project-chat-structure .project-chat-list');
  const activeSeparate=separateRows.querySelector('[data-chat="Needle-b"]'),idleSeparate=separateRows.querySelector('[data-chat="NoState-separate"]');
  check(!idleSeparate.querySelector('.structure-work-status .chat-work-status')&&Math.abs(activeSeparate.querySelector('.chat-title').getBoundingClientRect().left-idleSeparate.querySelector('.chat-title').getBoundingClientRect().left)<1,'separate idle row keeps the title start');
  chats=chats.filter(chat=>chat.id!=='NoState-separate');render(true);
  state.projectsCollapsed=true;render();
  const headerArchive=()=>qs('.project-structure > .folder-view-label [data-action="toggle-project-archive"]');
  check(headerArchive().getAttribute('aria-pressed')==='true'&&!!qs('.project-archive-panel')&&!qs('.project-archive-panel [data-chat="Archived-Needle"]'),'switching from open Alpha archive keeps global view open with Beta empty content');
  await click(headerArchive());check(!state.projectArchiveOpen&&!qs('.project-archive-panel'),'closing archive in Beta closes the global switch');
  state.projectId='Alpha';render();check(!qs('.project-archive-panel')&&headerArchive().getAttribute('aria-pressed')==='false','returning to Alpha stays closed despite old per-project mark');state.projectId='Beta';render();
  await click(headerArchive());check(state.projectArchiveOpen&&headerArchive().classList.contains('active')&&!!qs('.project-archive-panel'),'global archive opens with Projects collapsed');
  nativeInvoke=async(command,args)=>{calls.push([command,args]);return null;};
  await click(qs('.project-structure > .folder-view-label [data-action="new-project-chat"]'));nativeInvoke=null;
  check(calls.some(([command,args])=>command==='new_chat'&&args.projectId==='Beta'),'header new chat targets current project with Projects collapsed');
  check(qs('.project-structure').classList.contains('section-collapsed')&&!qs('.project-structure .tree'),'Projects close only collapses Projects and keeps its restore header');
  const closeChats=qs('.project-chat-structure [data-action="toggle-project-section"][data-kind="chat"]');
  check(closeChats.title==='关闭 Chats，在项目下展开','Chats close explains its tree destination');
  await click(closeChats);check(state.projectChatLayout==='inline'&&!state.projectsCollapsed&&state.projectId==='Beta'&&state.selectedChatId==='Needle-b'&&!qs('.project-chat-structure')&&!!project('Beta').querySelector('[data-chat="Needle-b"].selected'),'Chats close restores collapsed Projects and locates selected chat in tree');
  await click(qs('.project-layout-toggle'));check(state.projectChatLayout==='separate'&&!state.projectChatsCollapsed&&!!qs('.project-chat-structure'),'switching back restores real Chats instead of a collapsed title');
  await click(qs('.project-structure [data-action="toggle-project-section"][data-kind="project"]'));
  await click(qs('.project-structure .section-restore'));check(!state.projectsCollapsed&&!!qs('.project-structure .tree'),'original Projects restore entry remains functional');
  state.projectId='Alpha';render();const archiveView=qs('.project-archive-panel');check(!!archiveView,'shared archive is open for Alpha');
  await click(qs('.project-layout-toggle'));check(archiveView===qs('.project-archive-panel')&&!!qs('.project-archive-panel [data-chat="Archived-Needle"]')&&getComputedStyle(qs('.projects-workspace')).gridTemplateRows.split(' ').length===3,'tree mode reuses the same archive panel and allocates its grid row');
  await click(qs('.project-layout-toggle'));check(archiveView===qs('.project-archive-panel'),'separate mode reuses shared archive DOM and state');state.projectId='Beta';render();
  state.projectsCollapsed=false;render();
  savePreferences();const prefs=JSON.parse(localStorage.getItem(PREFERENCES_KEY));
  check(prefs.projectChatLayout==='separate'&&prefs.openPinnedProjectIds.includes('Alpha')&&prefs.openChatFolders.includes(chatFolderKey('Alpha','Nested/Child')),'layout and both expansion states persist');
  check(validateConfiguration(configurationPayload()),'new layout configuration exports and validates');
  createChatFolder('Nested','Created','Alpha','pin');
  check(state.localChatFolders.has(chatFolderKey('Alpha','Nested/Created'))&&!state.openPinnedChatFolders.has(chatFolderKey('Alpha','Nested/Created'))&&!state.localChatFolders.has(chatFolderKey('Beta','Nested/Created')),'folder creation uses context project rather than selected project');
  applyChatFolderRename(chatFolderKey('Alpha','Nested'),'Renamed');
  check(state.openChatFolders.has(chatFolderKey('Alpha','Renamed/Child'))&&state.openPinnedChatFolders.has(chatFolderKey('Alpha','Renamed/Child'))&&!state.openPinnedChatFolders.has(chatFolderKey('Alpha','Renamed/Created')),'folder rename shares data and preserves each expanded or folded state');
  check(!folderMoveTarget('Renamed','Renamed/Child'),'folder move rejects descendants');
  state.projectChatLayout='inline';state.openProjectId='Empty';state.openProjectBranch=AUTO_PROJECT_FOLDER_KEY;render();
  const source=project('Empty').firstElementChild;
  check(source.dataset.projectFolder==='','ungrouped drag uses actual empty folder rather than display branch key');
  const savedTimeout=setTimeout,savedClear=clearTimeout;let now=0,id=0;const clock=new Map();
  setTimeout=(callback,ms)=>{const key=++id;clock.set(key,{at:now+ms,callback});return key;};clearTimeout=key=>clock.delete(key);
  const advance=ms=>{now+=ms;for(const [key,timer] of [...clock])if(timer.at<=now){clock.delete(key);timer.callback();}};
  const fire=(node,type,props={})=>{const event=new Event(type,{bubbles:true,cancelable:true});for(const [key,value] of Object.entries(props))Object.defineProperty(event,key,{value});node.dispatchEvent(event);return event;};
  const transfer={setData(){},effectAllowed:'',dropEffect:''};
  fire(source,'pointerdown',{button:0,clientX:20,clientY:20});advance(280);fire(source,'dragstart',{dataTransfer:transfer});
  check(draggedProjectIds.includes('Empty'),'project row still arms through pointerdown and hold');
  state.openFolders.delete('Folder B');render(true);const target=all('.folder-node').find(node=>node.dataset.folder==='Folder B').firstElementChild;
  fire(target,'dragover',{dataTransfer:transfer});advance(499);check(!state.openFolders.has('Folder B'),'quick project hover leaves folder collapsed');advance(1);check(state.openFolders.has('Folder B'),'500ms hover expands project target');
  fire(target,'drop',{dataTransfer:transfer});for(let index=0;index<8;index++)await Promise.resolve();
  check(projectFolders(byProject('Empty')).includes('Folder B')&&state.openFolders.has('Folder B'),'project cross-group drop persists and keeps target open');
  check(!!project('Empty').querySelector('.inline-project-chats'),'open project follows its moved branch');
  fire(qs('.chat-folder-head'),'dragstart',{dataTransfer:transfer});check(!draggedFolder,'chat folder cannot become drag source');
  endDrag();
  const folderButton=()=>projectFolder('Folder B').querySelector('.folder-disclosure');
  const folderState=(open)=>folderButton().getAttribute('aria-expanded')===String(open)&&
    (getComputedStyle(folderButton().querySelector('.tree-object-arrow')).transform!=='none')===open&&
    Boolean(projectFolder('Folder B').nextElementSibling)===open;
  check(folderState(true),'project drag opened the folder and its arrow points down');
  await click(folderButton());check(folderState(false),'clicking to collapse removes its children and points the same arrow right');
  fire(folderButton(),'keydown',{key:'ArrowRight'});check(folderState(true),'keyboard expansion restores children and the down arrow');
  const savedFolderOrder=new Set(state.localProjectFolders);
  const rootKeys=()=>all('.project-structure .tree > .folder-node[data-folder]').map(node=>projectDragFolderKey(node));
  const dropOn=(row,type,after=false)=>{
    row.scrollIntoView({block:'nearest'});const rect=row.getBoundingClientRect();
    return fire(row,type,{clientX:rect.left+20,clientY:after?rect.bottom-3:rect.top+3,dataTransfer:transfer});
  };
  const folderB=projectFolder('Folder B'),folderA=projectFolder('Folder A');
  check(folderB.draggable&&!folderB.querySelector('[data-action="nudge-folder"]'),'ordinary folder is draggable without the move buttons');
  fire(folderB,'dragstart',{dataTransfer:transfer});
  check(dropOn(folderA,'dragover').defaultPrevented&&folderA.classList.contains('drop-before'),'dragging over the top half previews a before line');
  dropOn(folderA,'drop');
  check(rootKeys().indexOf('Folder B')<rootKeys().indexOf('Folder A')&&
    JSON.parse(localStorage.getItem(FOLDERS_KEY)).localProjectFolders.indexOf('Folder B')<JSON.parse(localStorage.getItem(FOLDERS_KEY)).localProjectFolders.indexOf('Folder A'),
    'folder drop updates visual order and persists the new sibling order');
  check(projectFolders(byProject('Empty')).includes('Folder B')&&folderState(true),'reordering keeps the folder open and preserves membership');
  fire(projectFolder('Folder A'),'dragstart',{dataTransfer:transfer});
  check(dropOn(projectFolder('Folder B'),'dragover',true).defaultPrevented&&projectFolder('Folder B').parentElement.classList.contains('drop-after'),
    'an after line appears below the whole expanded target branch');
  fire(projectFolder('Folder A'),'keydown',{key:'Escape'});
  check(!draggedFolder&&rootKeys().indexOf('Folder B')<rootKeys().indexOf('Folder A'),'Escape clears the folder drag without changing order');
  fire(projectFolder('Folder B'),'dragstart',{dataTransfer:transfer});
  const fixedFolder=qs('.project-structure [data-folder-key="auto:projects"]');
  const fixedProject=project('NoProject');
  check(!dropOn(fixedFolder,'dragover').defaultPrevented&&!fixedFolder.draggable&&!fixedProject.firstElementChild.draggable&&fixedProject.nextElementSibling===fixedFolder.parentElement,
    'neither fixed entry is draggable and there is no insertion point above them');
  endDrag();
  state.localProjectFolders=savedFolderOrder;saveFolders();render();
  setTimeout=savedTimeout;clearTimeout=savedClear;
  for(const width of [320,420]){
    document.defaultView.frameElement.style.width=width+'px';render();
    const structure=qs('.project-structure'),box=structure.getBoundingClientRect();
    check(all('.project-row').every(row=>row.getBoundingClientRect().right<=box.right+1),'project rows fit '+width+'px pane');
    check(Math.abs(center(project('Alpha').querySelector('[data-action="toggle-project-box"]'))-center(projectFolder('Folder A').querySelector('.folder-icon')))<1,'parent-child slot centers stay aligned at '+width+'px');
  }
  const barsSetting=async enabled=>{
    state.settingsOpen=true;render();const button=()=>qs('[data-action="toggle-date-bars"]');
    if(state.showDateBars!==enabled)await click(button());
    check(toolConfig().showDateBars===enabled&&button().classList.contains('active')===enabled&&button().getAttribute('aria-pressed')===String(enabled),'date bar switch reflects and saves the selected state');
    state.settingsOpen=false;render();
  };
  state.recentProjectMode='flat';
  for(const layout of ['inline','separate']){
    state.projectChatLayout=layout;state.projectId='Alpha';state.openProjectId='Alpha';state.openProjectBranch='Folder A';state.openPinnedProjectIds.add('Alpha');render();
    const rowSelector=layout==='inline'?'.project-node[data-project-node="Alpha"] .inline-project-chats [data-chat="Needle-a"]':'.project-chat-structure [data-chat="Needle-a"]';
    const positions=()=>all(rowSelector).map(row=>row.querySelector('.chat-title').getBoundingClientRect().left);
    const hiddenPositions=positions();
    await barsSetting(true);
    check(positions().every((left,index)=>Math.abs(left-hiddenPositions[index]-4)<1),layout+' date stripe adds only its 2px width and 2px gap');
    check(all(rowSelector).every(row=>row.querySelector('.chat-status-bar').nextElementSibling.matches('.chat-star-button')),'structural stripe stays directly before Star in '+layout);
    check(!qs('.project-row .chat-status-bar, .folder-row .chat-status-bar, .chat-folder-head .chat-status-bar'),'project and folder headings never gain stripes');
    const row=qs('.project-recent-list .chat-row'),cell=row.querySelector('.global-chat-project'),title=row.querySelector('.chat-title-line');
    check(!!row.querySelector('.chat-status-bar')&&Math.abs(cx(qs('.project-recent-column-resizer.project-column'))-(cell.getBoundingClientRect().right+title.getBoundingClientRect().left)/2)<1,'the project resize handle ends before the conversation line in '+layout);
    check(getComputedStyle(row.querySelector('.chat-status-bar')).backgroundColor!=='rgba(0, 0, 0, 0)','date stripe retains its date/manual tone');
    await barsSetting(false);check(!qs('.projects-workspace .chat-status-bar')&&positions().every((left,index)=>Math.abs(left-hiddenPositions[index])<1),layout+' disabling stripes removes DOM, column and extra gap');
  }
  state.mainSearchOpen=true;state.mainSearchQuery='Needle';render();
  for(const width of [320,420,650])for(const font of [12,16]){
    document.defaultView.frameElement.style.width=width+'px';state.fontRow=font;render();
    const bar=qs('.unified-search-bar'),input=bar.querySelector('[data-input="main-query"]'),pickerNode=bar.querySelector('.picker'),close=bar.querySelector('[data-action="close-main-search"]');
    check(input.getBoundingClientRect().right<=pickerNode.getBoundingClientRect().left&&pickerNode.getBoundingClientRect().right<=close.getBoundingClientRect().left,'compact search order input, scope, close at '+width+'/'+font);
    check(bar.getBoundingClientRect().height<=30&&pickerNode.getBoundingClientRect().width<60,'compact search bar and two-character scope at '+width+'/'+font);
    const searchBox=bar.getBoundingClientRect(),titleBox=qs('.window-titlebar').getBoundingClientRect(),resultsBox=qs('.main-search-results').getBoundingClientRect();
    check(Math.abs(searchBox.top-titleBox.bottom)<=2&&searchBox.left<=cx(topSearch())&&searchBox.right>=cx(topSearch()),'search opens below icon '+width+'/'+font+' '+JSON.stringify({search:[searchBox.left,searchBox.right,searchBox.top],titleBottom:titleBox.bottom,icon:cx(topSearch()),anchor:qs('#app').style.getPropertyValue('--main-search-left'),cssLeft:getComputedStyle(bar).left}));
    check(resultsBox.top>=searchBox.bottom&&resultsBox.top-searchBox.bottom<=8,'search results follow the relocated search bar without an empty toolbar gap at '+width+'/'+font);
    await click(pickerNode.querySelector('.picker-trigger'));
    const menu=qs('[data-picker="main-search-scope"] .picker-menu'),box=menu.getBoundingClientRect();
    check(!menu.hidden&&box.left>=0&&box.right<=width&&getComputedStyle(menu).backgroundColor===getComputedStyle(bar).backgroundColor,'themed scope menu stays within narrow window at '+width+'/'+font);
    const testFrame=document.defaultView.frameElement;testFrame.style.left='0';testFrame.style.visibility='visible';
    check(menu.contains(document.elementFromPoint(box.left+box.width/2,box.bottom-8)),'scope menu remains above the relocated results at '+width+'/'+font);
    testFrame.style.left='-6000px';testFrame.style.visibility='hidden';
    document.activeElement.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));check(menu.hidden&&state.mainSearchOpen,'Escape closes scope menu before search');
  }
  await click(qs('[data-action="close-main-search"]'));check(!state.mainSearchOpen&&!qs('.unified-search-bar'),'compact close button remains usable');
  state.projectId='Alpha';state.openProjectId='Alpha';state.openProjectBranch='Folder A';state.openPinnedProjectIds=new Set(['Alpha']);state.starredProjectIds.add('Alpha');state.projectArchiveOpen=false;
  state.localChatFolders=new Set(['LineFolder','LineFolder/Child'].map(folder=>chatFolderKey('Alpha',folder)));
  state.openChatFolders=new Set([...state.localChatFolders,autoChatPinKey('Alpha')]);state.openPinnedChatFolders=new Set(state.openChatFolders);
  chats=[makeChat('Root1','Alpha','',{codexPinned:true}),makeChat('Root2','Alpha','',{codexPinned:true,working:true}),makeChat('Folder1','Alpha','LineFolder'),makeChat('Folder2','Alpha','LineFolder'),makeChat('Child1','Alpha','LineFolder/Child'),makeChat('Child2','Alpha','LineFolder/Child',{working:true})];
  for(const layout of ['inline','separate'])for(const bars of [false,true]){
    state.projectChatLayout=layout;state.showDateBars=bars;render();
    const lists=all(layout==='inline'?'.inline-project-chats .project-chat-list':'.project-chat-structure .project-chat-list');
    check(lists.length===(layout==='inline'?2:1),'line fixtures cover ordinary and PIN project entries in '+layout);
    let separators=0;
    for(const list of lists)for(const row of list.querySelectorAll('.chat-row')){
      const style=getComputedStyle(row,'::after'),adjacent=row.previousElementSibling?.matches('.chat-row'),drawn=style.content!=='none'&&style.content!=='normal';
      check(drawn===(layout==='inline'||!!adjacent),'separator follows tree-wide or independent sibling rule: '+layout+'/'+bars+'/'+row.dataset.chat);
      if(drawn&&layout==='separate')check(getComputedStyle(row).contentVisibility==='visible','independent nested separator is not paint-clipped');
      // Force layout for offscreen test rows that Chromium may otherwise skip.
      row.style.contentVisibility='visible';
      if(drawn){
        separators++;
        const rect=row.getBoundingClientRect(),start=rect.left+parseFloat(style.left),end=rect.right-parseFloat(style.right),tree=list.closest('.tree'),expected=layout==='inline'?tree.getBoundingClientRect().left:list.getBoundingClientRect().left,expectedEnd=layout==='inline'?tree.getBoundingClientRect().left+tree.clientWidth:rect.right;
        check(Math.abs(start-expected)<1&&Math.abs(end-expectedEnd)<1&&style.height==='1px'&&style.top==='0px','separator extent matches whole tree or independent list edge: '+layout+'/'+bars+'/'+row.dataset.chat+' '+JSON.stringify({start,expected,end,expectedEnd}));
      }
      const status=row.querySelector('.structure-work-status');
      check(status&&row.querySelector('.chat-title-line').lastElementChild===status&&!status.querySelector('.recent-work-lead'),
        'plain status is at the row end: '+layout+'/'+row.dataset.chat);
    }
    check(separators===(layout==='inline'?16:4),'all inline tree chat boundaries or independent sibling pairs get one line in '+layout);
    check(all('.chat-folder-head, .project-row, .folder-row').every(row=>getComputedStyle(row).borderTopWidth==='0px'&&getComputedStyle(row).borderBottomWidth==='0px'),'folder and project boundaries remain without persistent lines');
  }
  // Dynamic project groups use only the filtered, retained activity result.
  state.projectChatLayout='inline';state.projectId='Alpha';state.selectedChatId='Group-a';state.recentProjectMode='flat';state.recentProjectColumnVisible=true;state.recentProjectSort='asc';state.recentChatSort='custom';state.recentChatOrder=['Group-a2','Group-b','Group-none','Group-a3','Group-a','Group-a4'];state.recentStatus='all';state.recentExcludedProjectIds=[];state.recentQuery='';state.chatDays=3;state.showDateBars=false;state.recentIncludedChatIds.clear();state.recentExcludedChatIds.clear();recentCollapsedProjects.clear();suppressChatOpen=false;
  chats=[makeChat('Group-a','Alpha','',{title:'Zulu',codexUnread:true,attentionAt:Date.now()}),makeChat('Group-a2','Alpha','',{title:'Alpha',working:true}),makeChat('Group-b','Beta','',{title:'Bravo'}),makeChat('Group-none','NoProject','',{title:'Charlie',codexUnread:true,attentionAt:Date.now()})];
  chats.push({...chats[0]});render();
  const treeBefore=qs('.project-structure .tree'),chatsBefore=qs('.inline-project-chats'),selectionBefore=[state.projectId,state.selectedChatId],openBefore=JSON.stringify([...state.openFolders]);
  const group=id=>all('.recent-regular-list .recent-project-group').find(node=>node.dataset.recentProjectGroup===id),heading=id=>group(id)?.firstElementChild,total=id=>heading(id)?.querySelector('.count').textContent.trim(),groupIds=()=>all('.recent-regular-list .recent-project-group').map(node=>node.dataset.recentProjectGroup);
  await toggleGrouping();
  check(groupIds().length===3&&total('Alpha')==='2'&&total('NoProject')==='1','P groups by project ID after deduplication, including projectless chats');
  check(heading('NoProject').querySelector('.row-name').textContent==='无项目对话'&&!qs('.recent-project-heading .folder-icon')&&!qs('.project-recent-list .global-chat-project'),'group heading names replace repeated project cells and folder icons');
  check(all('.recent-project-heading').every(node=>node.getAttribute('aria-expanded')==='true')&&!qs('.project-recent-list .dynamic-project-separator'),'all groups initially open and replace cross-project lines');
  const groupCalls=[];nativeInvoke=async(command,args)=>{if(command==='open_chat')groupCalls.push(args.threadId);return null;};
  await click(heading('Alpha'));
  const closedHeader=heading('Alpha');check(closedHeader.getAttribute('aria-expanded')==='false'&&!group('Alpha').querySelector('.chat-row')&&total('Alpha')==='2','heading click folds only its members, preserving totals');
  check(!groupCalls.length&&JSON.stringify([state.projectId,state.selectedChatId])===JSON.stringify(selectionBefore)&&treeBefore===qs('.project-structure .tree')&&chatsBefore===qs('.inline-project-chats')&&openBefore===JSON.stringify([...state.openFolders]),'group click never opens Codex or changes tree nodes, selection or expansion');nativeInvoke=null;
  chats=chats.filter((chat,index,rows)=>rows.findIndex(item=>item.id===chat.id)===index);chats[0].codexUnread=false;chats[0].attentionAt=0;chats[1].working=false;
  chats.push(makeChat('Group-a3','Alpha','',{title:'Middle',working:true}));render(true);
  check(heading('Alpha')===closedHeader&&total('Alpha')==='3'&&closedHeader.getAttribute('aria-expanded')==='false'&&!group('Alpha').querySelector('.unread')&&group('Alpha').querySelector('.working .project-badge-value').textContent==='1','folded group receives new members and live counts without reopening or replacing its heading');
  await toggleGrouping();
  check(!qs('.recent-project-group')&&all('.project-recent-list .chat-row').map(row=>row.dataset.chat).join(',')==='Group-a2,Group-b,Group-none,Group-a3,Group-a','flat N sorting crosses projects even with a saved project sort');
  await toggleGrouping();check(heading('Alpha').getAttribute('aria-expanded')==='false','P switching retains each manually folded group');
  chats[0].codexUnread=true;chats[0].attentionAt=Date.now();render(true);
  await click(qs('[data-action="filter-recent-status"][data-status="unread"]'));await click(heading('Alpha'));
  const retained=group('Alpha').querySelector('[data-chat="Group-a"]');chats[0].codexUnread=false;chats[0].attentionAt=0;render(true);
  check(group('Alpha').querySelector('[data-chat="Group-a"]')===retained&&total('Alpha')==='1'&&!group('Alpha').querySelector(':scope > .project-status-end .unread'),'read transition retains its row and group total while clearing the live unread badge');
  chats.push(makeChat('Group-a4','Alpha','',{title:'New unread',codexUnread:true,attentionAt:Date.now()}));render(true);check(total('Alpha')==='2','newly matching unread member joins the retained result');
  const topUnread=qs('[data-action="filter-recent-status"][data-status="unread"] .recent-count').textContent;
  await click(heading('Alpha'));check(qs('[data-action="filter-recent-status"][data-status="unread"] .recent-count').textContent===topUnread,'folding never changes top status filter counts');
  await click(qs('[data-action="filter-recent-status"][data-status="all"]'));await click(qs('[data-action="filter-recent-status"][data-status="unread"]'));
  check(total('Alpha')==='1','leaving and reentering the status filter recomputes group membership');
  state.recentExcludedProjectIds=excludeOtherProjects('Alpha');render(true);check(groupIds().join(',')==='Alpha','project filter excludes other groups entirely');
  state.chatDays=0;state.recentIncludedChatIds=new Set(['Group-a4']);render(true);check(groupIds().includes('Alpha')&&projectRecentBaseChats().some(chat=>chat.id==='Group-a4'),'zero days includes old groups and manually included rows');
  state.recentExcludedProjectIds=[];state.chatDays=3;state.recentIncludedChatIds.clear();state.recentStatus='all';recentCollapsedProjects.clear();render(true);
  const dragSource=heading('Beta'),dragTarget=heading('Alpha'),dragRect=dragTarget.getBoundingClientRect();
  fire(dragSource,'pointerdown',{button:0,clientX:20,clientY:20});fire(dragSource,'dragstart',{dataTransfer:transfer});check(draggedRecentProject?.id==='Beta','group heading is the project drag source');
  fire(dragTarget,'dragover',{dataTransfer:transfer,clientY:dragRect.top+1});fire(dragTarget,'drop',{dataTransfer:transfer,clientY:dragRect.top+1});for(let index=0;index<8;index++)await Promise.resolve();
  const persistedGroups=JSON.parse(localStorage.getItem(PREFERENCES_KEY)).recentProjectOrder;
  check(state.recentProjectSort==='custom'&&groupIds().indexOf('Beta')<groupIds().indexOf('Alpha')&&persistedGroups.indexOf('Beta')<persistedGroups.indexOf('Alpha'),'project-header drop keeps its before-target order and persists it');
  const beforeDropClick=heading('Alpha').getAttribute('aria-expanded');await click(heading('Alpha'));check(heading('Alpha').getAttribute('aria-expanded')===beforeDropClick,'click immediately after dragging does not fold a group');suppressChatOpen=false;
  state.recentChatSort='custom';render(true);const customRows=all('[data-recent-project-group="Alpha"] [data-chat-sort-field]'),otherRow=group('Beta').querySelector('.chat-row');
  press={source:customRows[0],held:true,pointer:false,native:false,x:0,y:0};fire(customRows[0],'dragstart',{dataTransfer:transfer});
  check(!customChatDropTarget({target:otherRow,clientY:otherRow.getBoundingClientRect().top+1}),'grouped custom chat dragging rejects a different project');
  const nextRect=customRows[1].getBoundingClientRect();fire(customRows[1],'drop',{dataTransfer:transfer,clientY:nextRect.bottom-1});for(let index=0;index<8;index++)await Promise.resolve();
  check(state.recentChatOrder.indexOf(customRows[0].dataset.chat)>state.recentChatOrder.indexOf(customRows[1].dataset.chat),'grouped custom chat order still accepts within-project drops');suppressChatOpen=false;
  await click(heading('Beta'));const cancelSource=heading('Beta');
  fire(cancelSource,'pointerdown',{button:0,clientX:20,clientY:20});fire(cancelSource,'dragstart',{dataTransfer:transfer});fire(cancelSource,'keydown',{key:'Escape'});
  check(!draggedRecentProject&&recentCollapsedProjects.has('Beta')&&heading('Beta').getAttribute('aria-expanded')==='false','canceling project drag preserves the manually collapsed group');suppressChatOpen=false;
  recentCollapsedProjects.delete('Beta');state.projectRecentLinked=true;render(true);
  nativeInvoke=async(command,args)=>{if(command==='open_chat')groupCalls.push(args.threadId);return null;};await click(group('Beta').querySelector('[data-chat="Group-b"]'));nativeInvoke=null;
  check(groupCalls.at(-1)==='Group-b'&&state.projectId==='Beta'&&state.selectedChatId==='Group-b'&&!!project('Beta').querySelector('[data-chat="Group-b"].selected'),'a grouped chat still opens Codex and follows the ordinary Projects/Chats linkage');state.projectRecentLinked=false;
  for(const width of [320,420])for(const font of [12,16]){document.defaultView.frameElement.style.width=width+'px';state.fontRow=font;byProject('Alpha').name='A very long project title for compact group headers';render(true);const head=heading('Alpha'),box=head.getBoundingClientRect();check(head.querySelector('.row-name').getBoundingClientRect().right<=head.querySelector('.count').getBoundingClientRect().left&&head.querySelector('.row-label').getBoundingClientRect().right<=box.right,'narrow project heading title and badges fit '+width+'/'+font);}
  // Match the selected project + first selected projectless chat from the reported screenshot.
  state.recentProjectMode='flat';state.recentProjectColumnVisible=true;state.selectedChatId='Group-none';suppressChatOpen=false;render();await click(project('NoProject').firstElementChild);
  const parentSelected=project('NoProject').firstElementChild,childSelected=project('NoProject').querySelector('.chat-row.selected');childSelected.style.contentVisibility='visible';
  const selectedStyle=getComputedStyle(childSelected),paint=getComputedStyle(childSelected,'::before'),parentRect=parentSelected.getBoundingClientRect(),childRect=childSelected.getBoundingClientRect();
  const paintTop=childRect.top+parseFloat(paint.top),paintBottom=childRect.bottom-parseFloat(paint.bottom);
  check(parentSelected.classList.contains('selected')&&Math.abs(paintTop-(parentRect.bottom-parseFloat(getComputedStyle(parentSelected,'::before').bottom))-2)<.1&&paintBottom<childRect.bottom,'project and first selected chat keep both states but expose an actual 2px vertical paint gap');
  check(selectedStyle.backgroundColor==='rgba(0, 0, 0, 0)'&&paint.backgroundColor===getComputedStyle(parentSelected,'::before').backgroundColor&&['borderTopLeftRadius','borderTopRightRadius','borderBottomLeftRadius','borderBottomRightRadius'].every(key=>paint[key]==='5px')&&parseFloat(paint.top)===1&&parseFloat(paint.bottom)===1,'selection is painted on an inset rounded layer, leaving real background at all four outer corners');
  check(Math.abs(childRect.height-qs('.project-recent-list .chat-row').getBoundingClientRect().height)<1&&parseFloat(paint.left)===-5&&parseFloat(paint.right)===0,'selection keeps the conversation height and click box');
  state.projectChatLayout='separate';render();check(getComputedStyle(qs('.project-chat-structure .chat-row.selected'),'::before').top==='1px'&&getComputedStyle(qs('.project-recent-list .chat-row.selected'),'::before').borderBottomLeftRadius==='5px','independent Chats and activity reuse the same inset rounded selection');
  const probe=document.createElement('div');probe.innerHTML=projectActivityBadges({waiting:1,unread:12,working:2});document.body.append(probe);state.fontRow=11.5;render(true);
  for(const badge of probe.querySelectorAll('.project-count-badge')){const before=badge.cloneNode(true);before.style.cssText='height:16px;min-height:16px;padding:0 5px;font-size:10px';before.querySelector('.project-badge-value').style.cssText='font-size:10px;line-height:12px';probe.append(before);const shrink=before.getBoundingClientRect().width-badge.getBoundingClientRect().width;check(shrink>=1&&shrink<=2.5&&before.getBoundingClientRect().height-badge.getBoundingClientRect().height===1,'badge capsule shrinks only slightly for one- and two-digit values');before.remove();}
  for(const font of [12,16]){state.fontRow=font;render(true);for(const badge of probe.querySelectorAll('.project-count-badge')){const value=badge.querySelector('.project-badge-value');check(Math.abs(parseFloat(getComputedStyle(badge).fontSize)-parseFloat(getComputedStyle(value).fontSize)-1)<.01&&badge.firstElementChild.getBoundingClientRect().width===11&&value.getBoundingClientRect().width>0&&value.getBoundingClientRect().height<=badge.getBoundingClientRect().height,'only badge digits shrink relative to adaptive font, keeping original icons and uncropped content at '+font);}}probe.remove();
  // Latest four P modes share project order, while both global modes share row order.
  byProject('Alpha').name='Alpha';byProject('Beta').name='Beta';recentCollapsedProjects.clear();recentStatusView={key:'',ids:[]};
  state.recentExcludedProjectIds=excludeOtherProjects('Alpha','Beta');state.recentStatus='all';state.chatDays=3;state.recentProjectSort='custom';state.recentProjectOrder=['Beta','Alpha'];state.recentProjectMode='groups';state.recentProjectColumnVisible=false;state.recentChatSort='status-asc';state.recentChatOrder=['Mode-b2','Mode-a2','Mode-b1','Mode-a1'];state.projectId='Alpha';state.selectedChatId='Mode-a1';suppressChatOpen=false;
  chats=[makeChat('Mode-a1','Alpha','',{codexUnread:true,attentionAt:40}),makeChat('Mode-b1','Beta','',{codexUnread:true,attentionAt:30}),makeChat('Mode-a2','Alpha','',{codexUnread:true,attentionAt:20}),makeChat('Mode-b2','Beta','',{codexUnread:true,attentionAt:10})];recentStatusOrder.clear();render();
  const idsNow=()=>all('.recent-regular-list .chat-row').map(row=>row.dataset.chat),pButton=()=>qs('[data-action="toggle-recent-project-column"]'),sButton=()=>qs('[data-action="toggle-recent-chat-sort"]');
  for(const mode of ['groups','blocks','flat','hidden']){
    state.recentProjectMode=mode;render(true);
    check(state.recentProjectMode===mode&&getComputedStyle(pButton()).width==='24px'&&pButton().querySelectorAll('button,input,a').length===0,'P has one fixed-width click area in '+mode);
    check(pButton().textContent.trim()==='P'&&sButton().textContent.trim()==='S'&&pButton().classList.contains('active')===(mode==='groups'),'P and S use plain letter buttons and the grouping state is visible '+mode);
    check(pButton().getAttribute('aria-label')===pButton().title&&pButton().title.includes('点击'),'P accessibility names current and next mode in '+mode);
    const days=sButton().previousElementSibling,rules=days.previousElementSibling,divider=rules.previousElementSibling;
    check(!qs('[data-action="toggle-recent-project-sort"]')&&!qs('[data-field="recentChatSort"]')&&sButton().textContent==='S'&&days.matches('.recent-days-button')&&rules.dataset.action==='open-recent-rules'&&divider.matches('.recent-calendar-divider')&&divider.previousElementSibling.dataset.action==='toggle-recent-pinned','toolbar order is Pin, divider, rules, calendar, S, P and filter');
    const organized=['groups','blocks'].includes(mode),statusOrder=organized?['Mode-b1','Mode-b2','Mode-a1','Mode-a2']:['Mode-a1','Mode-b1','Mode-a2','Mode-b2'];
    check(idsNow().join(',')===statusOrder.join(','),'S status order is applied inside projects or globally in '+mode);
    check(mode==='groups'?!!qs('.recent-project-heading')&&!qs('.project-recent-list .global-chat-project'):!qs('.recent-project-heading')&&!!qs('.project-recent-list .global-chat-project')===(mode!=='hidden'),'project column and collapsible headings match '+mode);
    check(all('.project-recent-list .dynamic-project-separator').length===(mode==='blocks'?1:0),'only project blocks use between-project separators in '+mode);
    if(mode==='blocks'){const line=qs('.project-recent-list .dynamic-project-separator');check(getComputedStyle(line).height==='1px'&&getComputedStyle(line).marginTop==='1px'&&getComputedStyle(line).marginBottom==='1px'&&getComputedStyle(line.previousElementSibling.lastElementChild).borderBottomWidth==='0px','project blocks reuse the original visually broader group separator without doubling an ordinary row line');}
    const projectOrder=[...state.recentProjectOrder],manual=[...state.recentChatOrder],filter=[...state.recentExcludedProjectIds];
    await click(sButton());const manualOrder=organized?['Mode-b2','Mode-b1','Mode-a2','Mode-a1']:manual;
    check(state.recentChatSort==='custom'&&!sButton().classList.contains('active')&&idsNow().join(',')===manualOrder.join(','),'S manual order uses existing ranks without reseeding in '+mode);
    check(JSON.stringify(state.recentProjectOrder)===JSON.stringify(projectOrder)&&JSON.stringify(state.recentExcludedProjectIds)===JSON.stringify(filter),'S never changes project order or independent filter in '+mode);
    await click(sButton());check(state.recentChatSort==='status-asc'&&sButton().classList.contains('active')&&idsNow().join(',')===statusOrder.join(','),'S returns to original status/time order in '+mode);
    await click(sButton());check(JSON.stringify(state.recentChatOrder)===JSON.stringify(manual),'returning to manual preserves saved chat ranks in '+mode);await click(sButton());
    if(mode==='groups'){await click(heading('Beta'));check(total('Beta')==='2'&&heading('Beta').getAttribute('aria-expanded')==='false','project group counts survive manual folding');}
    await click(pButton());check(state.recentProjectMode===(mode==='groups'?'hidden':'groups')&&JSON.stringify(state.recentProjectOrder)===JSON.stringify(projectOrder)&&JSON.stringify(state.recentExcludedProjectIds)===JSON.stringify(filter),'P toggles only the public modes and preserves order and filter');
  }
  check(state.recentProjectMode==='groups'&&heading('Beta').getAttribute('aria-expanded')==='false','switching back to groups retains manual group folding');
  state.recentProjectMode='flat';state.recentProjectColumnVisible=true;state.recentStatus='unread';render(true);chats[0].codexUnread=false;chats[0].attentionAt=0;render(true);
  const retainedIds=idsNow(),retainedNodes=all('.project-recent-list .chat-row'),selectedBefore=[state.projectId,state.selectedChatId];state.recentProjectMode='hidden';render(true);
  check(idsNow().join(',')===retainedIds.join(',')&&retainedNodes.every((node,index)=>node===all('.project-recent-list .chat-row')[index])&&JSON.stringify(selectedBefore)===JSON.stringify([state.projectId,state.selectedChatId]),'internal visibility transition retains read rows, nodes, order and selection');
  check(!qs('.project-recent-list .global-chat-project, .project-recent-list .dynamic-project-separator')&&getComputedStyle(qs('.project-recent-list .chat-row')).gridTemplateColumns.split(' ').length===1+Number(qs('.project-recent-list .chat-row').classList.contains('with-preview')),'flat global mode keeps only one conversation content column');
  state.recentProjectMode='flat';state.recentProjectColumnVisible=true;render(true);check(idsNow().join(',')===retainedIds.join(',')&&!qs('.dynamic-project-separator'),'reverse visibility-only transition also keeps interleaved global order');
  state.recentProjectMode='blocks';state.recentProjectColumnVisible=true;state.recentStatus='all';state.recentChatSort='custom';render(true);
  const direct=qs('.project-recent-list [data-chat="Mode-b2"]'),scheduledBefore=scheduled.length;fire(direct,'pointerover');fire(direct,'pointerenter');direct.classList.add('drag-ready');check(getComputedStyle(direct).cursor==='default'&&scheduled.length===scheduledBefore,'hover and old drag-ready styling never show grab or add a cursor timer');direct.classList.remove('drag-ready');
  fire(direct,'pointerdown',{button:0,clientX:20,clientY:20});check(press.held&&holdTimer===null,'recent manual chat dragging does not wait for a hover or hold timer');fire(direct,'dragstart',{dataTransfer:transfer});check(!!draggedCustomChat&&getComputedStyle(direct).cursor==='default','direct dragging starts immediately and keeps an ordinary cursor');fire(direct,'dragend',{dataTransfer:transfer});check(!draggedCustomChat&&getComputedStyle(direct).cursor==='default','drag end restores the ordinary cursor');suppressChatOpen=false;
  state.recentProjectMode='groups';state.recentProjectColumnVisible=false;state.recentChatSort='status-asc';recentCollapsedProjects.clear();render(true);const headDirect=heading('Beta');fire(headDirect,'pointerdown',{button:0,clientX:20,clientY:20});fire(headDirect,'dragstart',{dataTransfer:transfer});check(draggedRecentProject?.id==='Beta'&&getComputedStyle(headDirect).cursor==='default','group-header dragging is immediate without a grabbing cursor');fire(headDirect,'keydown',{key:'Escape'});check(!draggedRecentProject&&getComputedStyle(headDirect).cursor==='default','canceling the group drag keeps ordinary cursor semantics');suppressChatOpen=false;
  const sample=document.createElement('canvas').getContext('2d'),rgba=color=>{sample.clearRect(0,0,1,1);sample.fillStyle=color;sample.fillRect(0,0,1,1);return [...sample.getImageData(0,0,1,1).data].slice(0,3);},luminance=color=>rgba(color).map(n=>{const v=n/255;return v<=.04045?v/12.92:((v+.055)/1.055)**2.4;}).reduce((sum,v,index)=>sum+v*[.2126,.7152,.0722][index],0),contrast=(a,b)=>{const x=luminance(a),y=luminance(b);return(Math.max(x,y)+.05)/(Math.min(x,y)+.05);};
  state.projectChatLayout='separate';
  for(const theme of ['light','dark']){
    state.theme=theme;render(true);
    const head=heading('Alpha'),style=getComputedStyle(head),arrow=getComputedStyle(head.querySelector('.icon'));
    const name=getComputedStyle(head.querySelector('.row-name')),count=getComputedStyle(head.querySelector('.count'));
    const root=getComputedStyle(document.documentElement),listBg=root.getPropertyValue('--drawer').trim();
    check(style.borderBottomWidth==='0px'&&style.backgroundColor==='rgba(0, 0, 0, 0)'&&arrow.backgroundColor==='rgba(0, 0, 0, 0)','project heading and expanded disclosure have transparent backgrounds: '+theme);
    const nameColor=theme==='light'?(head.classList.contains('has-working')?'rgb(105, 65, 185)':'rgb(19, 120, 106)'):(head.classList.contains('has-status')?'rgb(70, 222, 208)':'rgb(176, 220, 165)');
    check(name.color===nameColor&&name.fontWeight==='600'&&count.fontWeight==='400'&&contrast(name.color,listBg)>=4.5&&contrast(count.color,listBg)>=4.5&&contrast(arrow.color,listBg)>=3,'project status color, muted count, and legible arrow in '+theme);
    for(const title of all(':is(.project-structure,.project-chat-structure) > .folder-view-label > strong')){
      const blue=getComputedStyle(title).color;
      check(blue===(theme==='dark'?'rgb(163, 206, 255)':'rgb(38, 79, 200)')&&contrast(blue,getComputedStyle(title.parentElement).backgroundColor)>=4.5,'blue '+title.textContent+' label contrast in '+theme);
    }
  }
  state.theme='dark';render(true);
  const adjacentGroups=all('.recent-regular-list > .recent-project-group');
  check(adjacentGroups.length>1&&adjacentGroups.slice(1).every((group,i)=>Math.abs(group.getBoundingClientRect().top-adjacentGroups[i].getBoundingClientRect().bottom-4)<1),'project groups keep their 4px spacing');
  const firstGroupLine=group=>getComputedStyle(group,'::before');
  const fixedArrow=button=>{
    const direction=button.getAttribute('aria-expanded')==='true'?'down':'right';
    const id=button.querySelector('.icon use')?.getAttribute('href');
    if(id!=='#i-disclosure-'+direction)return false;
    const style=getComputedStyle(qs(id+' path'));
    return style.vectorEffect==='non-scaling-stroke'&&parseFloat(style.strokeWidth)===1.7;
  };
  check(['none','normal'].includes(firstGroupLine(adjacentGroups[0]).content)&&adjacentGroups.slice(1).every(group=>firstGroupLine(group).height==='2px'&&firstGroupLine(group).top==='-3px'),'a single 2px divider sits inside each gap, with none above the first heading');
  check(adjacentGroups.slice(0,-1).every(group=>getComputedStyle(group.lastElementChild).borderBottomColor==='rgba(0, 0, 0, 0)'),'the previous last chat border does not double the project divider');
  for(const width of [320,420])for(const font of [12,16]){
    document.defaultView.frameElement.style.width=width+'px';state.fontRow=font;render(true);
    for(const mode of ['groups','hidden']){
      check(state.recentProjectMode===mode&&getComputedStyle(pButton()).width==='24px','two-state P retains fixed width at '+width+'/'+font+'/'+mode);
      if(mode==='groups'){
        check(qs('.recent-project-heading').getBoundingClientRect().height===qs('.project-recent-list .chat-row').getBoundingClientRect().height,'project headings match the chat row height at '+width+'/'+font);
        check(all('.recent-project-heading').every(button=>button.querySelector('[data-tree-arrow="project"]')?.getBoundingClientRect().width===16),'project headings use the project dovetail at '+width+'/'+font);
      }
      if(!pButton().hidden)check(pButton().getBoundingClientRect().width===24,'visible P uses one stable click box');
      await click(pButton());
    }
  }
  state.projectId='Alpha';state.projectChatLayout='inline';state.openProjectId='Alpha';state.openProjectBranch='Folder A';state.openPinnedProjectIds.add('Alpha');state.openFolders.add('Folder A');state.openFolders.add(AUTO_PROJECT_PIN_KEY);state.openFolders.add(AUTO_PROJECT_FOLDER_KEY);
  state.localProjectFolders.add('TreeGroup');state.localProjectFolders.add('TreeGroup/Nested');state.openFolders.add('TreeGroup');
  chats[0].codexPinned=true;chats[2].codexPinned=true;chats.push(makeChat('Tree-child-1','Alpha','LineFolder/Child'),makeChat('Tree-child-2','Alpha','LineFolder/Child'),makeChat('Tree-direct','Alpha','LineFolder'));
  const verifyTreeLines=label=>{
    const tree=qs('.project-structure .tree'),box=tree.getBoundingClientRect(),rows=[...tree.querySelectorAll('.folder-row,.project-row,.chat-folder-head,.chat-row')];
    let count=0;
    rows.forEach((row,index)=>{const style=getComputedStyle(row),line=getComputedStyle(row,'::after'),drawn=!['none','normal'].includes(line.content);check(drawn===(index>0),'exactly one tree boundary after each visible row except the first: '+label+'/'+index);
      check(style.borderTopWidth==='0px'&&style.borderBottomWidth==='0px','no doubled border under tree boundary: '+label+'/'+index);
      if(drawn){const rect=row.getBoundingClientRect(),left=rect.left+parseFloat(style.borderLeftWidth)+parseFloat(line.left),right=rect.right-parseFloat(style.borderRightWidth)-parseFloat(line.right);count++;check(Math.abs(left-box.left)<1&&Math.abs(right-(box.left+tree.clientWidth))<1&&line.height==='1px'&&line.top==='0px','tree boundary spans viewport independently of indentation: '+label+'/'+index+' '+JSON.stringify({left,expected:box.left,right,expectedRight:box.left+tree.clientWidth}));}
    });check(count===Math.max(0,rows.length-1),'tree has n-1 single boundaries: '+label);return rows.length;
  };
  for(const width of [320,420])for(const layout of ['inline','separate']){
    document.defaultView.frameElement.style.width=width+'px';state.projectChatLayout=layout;render();const expandedCount=verifyTreeLines(width+'/'+layout+'/expanded');
    const afterHint=qs('.project-structure .tree .folder-row');afterHint.classList.add('drop-after');check(getComputedStyle(afterHint,'::after').height==='3px'&&getComputedStyle(afterHint).boxShadow!=='none','full-width tree separators leave the original after-drop hint intact');afterHint.classList.remove('drop-after');
    const chatTree=qs('.project-structure .tree'),folder=chatTree.querySelector('[data-drag-folder="Folder A"]');await click(folder.querySelector('[data-action="toggle-project-folder"]'));const collapsedCount=verifyTreeLines(width+'/'+layout+'/collapsed');check(collapsedCount<expandedCount,'folded subtree removes only its own row boundaries');await click(chatTree.querySelector('[data-drag-folder="Folder A"] [data-action="toggle-project-folder"]'));verifyTreeLines(width+'/'+layout+'/reopened');
    if(layout==='separate'){const independent=qs('.project-chat-structure .project-chat-list');for(const row of independent.querySelectorAll('.chat-row'))check(!['none','normal'].includes(getComputedStyle(row,'::after').content)===!!row.previousElementSibling?.matches('.chat-row'),'independent Chats keeps its existing same-parent-only separators');}
  }
  state.projectChatLayout='inline';state.theme='dark';render();
  // Five queues change only on tier transitions; point-read release is the only deferred entry.
  const attentionLoad=loadNativeSnapshot,attentionMetrics=loadSelectedChatMetrics,attentionNow=Date.now;loadNativeSnapshot=async()=>{};loadSelectedChatMetrics=async()=>{};
  for(const mode of ['groups','blocks','flat','hidden'])for(const sort of ['status-asc','custom']){
    projects=[makeProject('Alpha'),makeProject('Beta')];const issue={kind:'other',severity:'error',message:'Needs attention',at:100,source:'fixture'};
    chats=[makeChat('Attention-wait','Alpha','',{waitingForInput:true,working:true,regionEnteredAt:100}),makeChat('Attention-error','Alpha','',{diagnostic:issue,errorSeen:false,regionEnteredAt:400}),makeChat('Attention-unread','Alpha','',{codexUnread:true,regionEnteredAt:300}),makeChat('Attention-read1','Alpha','',{lastActivityAt:Date.now()-500}),makeChat('Attention-work','Alpha','',{working:true,regionEnteredAt:200}),makeChat('Attention-read2','Alpha','',{lastActivityAt:Date.now()-600}),makeChat('Attention-mixed','Beta','',{waitingForInput:true,diagnostic:issue,errorSeen:false,regionEnteredAt:50}),makeChat('Attention-bread','Beta')];
    Object.assign(state,{recentProjectMode:mode,recentProjectSort:'custom',recentProjectOrder:['Beta','Alpha'],recentChatSort:sort,recentChatOrder:chats.map(c=>c.id).reverse(),recentExcludedProjectIds:[],recentStatus:'all',recentQuery:'',projectRecentLinked:false,selectedChatId:'',selectedChatFolder:'',chatDays:3});state.selectedChatIds.clear();recentSelection=null;recentReadHolds.clear();recentStatusOrder.clear();recentStatusView={key:'',ids:[]};recentCollapsedProjects.clear();render(true);
    let eventAt=Date.now();Date.now=()=>eventAt;
    const organized=['groups','blocks'].includes(mode),alpha=()=>idsNow().filter(id=>chats.find(c=>c.id===id).projectId==='Alpha'),ordinary=()=>alpha().filter(id=>['Attention-read1','Attention-work','Attention-read2'].includes(id)),initial=ordinary().join(','),manual=idsNow().join(','),update=async(id,patch)=>{
      eventAt+=10;
      const previous=chats.find(c=>c.id===id),raw={...previous,...patch};
      if(recentAttentionRank(raw)!==recentAttentionRank(previous)){
        raw.lastActivityAt=eventAt;raw.activityAt=eventAt;
        if(!previous.working&&raw.working)raw.executionStartedAt=eventAt;
        if(!previous.waitingForInput&&raw.waitingForInput)raw.waitingForInputAt=eventAt;
        if(previous.codexUnread!==true&&raw.codexUnread===true)raw.executionStatus='completed';
        if(patch.diagnostic)raw.diagnostic={...patch.diagnostic,at:eventAt};
      }
      nativeInvoke=async command=>command==='get_chat_activity'?{projects:[],chats:[raw]}:null;pendingFullRefresh=pendingCatalogRefresh=pendingHistoryRefresh=false;pendingActivityIds.clear();pendingHistoryIds.clear();pendingActivityIds.add(id);await flushSourceRefresh();
    };
    if(sort!=='custom'){
      check(alpha().slice(0,4).join(',')==='Attention-wait,Attention-error,Attention-unread,Attention-work','S priority is waiting, unhandled error, unread, working, read: '+mode);
      if(!organized)check(idsNow().indexOf('Attention-mixed')<idsNow().indexOf('Attention-error'),'waiting plus unhandled error sorts as waiting while its icon/filter still classifies error');
      check(chatRegion(chats.find(c=>c.id==='Attention-mixed'))==='error','sorting does not redefine mixed-state icons or counts');
    }
    await update('Attention-read1',{working:true,activityAt:Date.now()+1000,regionEnteredAt:900});await update('Attention-work',{working:false,activityAt:Date.now()+2000,regionEnteredAt:1000});await update('Attention-read2',{activityAt:Date.now()+3000,executionMs:99999});
    check(sort==='custom'?idsNow().join(',')===manual:ordinary()[0]==='Attention-read1'&&ordinary()[1]==='Attention-work','read/work tier changes enter the new tier at its top: '+mode+'/'+sort+' '+initial+' -> '+ordinary());
    const sameTier=idsNow().join(',');await update('Attention-read1',{activityAt:Date.now()+9000,executionMs:88888,regionEnteredAt:9900});await update('Attention-work',{lastActivityAt:Date.now()+8000});await update('Attention-read1',{executionMs:88888});render(true,['.project-recent-panel']);check(idsNow().join(',')===sameTier,'activity, output duration, repeated snapshots and renders never reorder an unchanged tier');
    await update('Attention-mixed',{waitingForInput:false});if(sort!=='custom'&&!organized)check(idsNow().indexOf('Attention-mixed')>idsNow().indexOf('Attention-wait')&&idsNow().indexOf('Attention-mixed')<idsNow().indexOf('Attention-unread'),'answering a mixed-state conversation leaves its still-unhandled error in the error tier');
    await update('Attention-read2',{waitingForInput:true});if(sort!=='custom')check(alpha()[0]==='Attention-read2','new pending work moves above ordinary rows');
    nativeInvoke=async()=>null;await click(qs('.project-recent-list [data-chat="Attention-read2"]'));await update('Attention-read2',{waitingForInput:false,working:false});
    if(sort!=='custom')check(ordinary()[1]==='Attention-read2'&&!recentReadHolds.size,'handled waiting items enter read immediately even when highlighted; only unread point-reads may hold '+JSON.stringify(ordinary().map(id=>[id,recentStatusOrder.get(id)])));
    nativeInvoke=async()=>null;await click(qs('.project-recent-list [data-chat="Attention-unread"]'));await update('Attention-unread',{codexUnread:false});
    check(qs('[data-status="unread"] .recent-count').textContent.trim()==='0'&&chatRegion(chats.find(c=>c.id==='Attention-unread'))==='read','point-read counts and icon update immediately while order is held');
    if(sort!=='custom')check(recentReadHolds.get('Attention-unread')?.read&&alpha().indexOf('Attention-unread')<alpha().indexOf('Attention-read1'),'A point-read stays at its old unread position while highlighted');
    const beforeLeave=idsNow().join(',');qs('.project-recent-list [data-chat="Attention-unread"]').dispatchEvent(new MouseEvent('pointerout',{bubbles:true,relatedTarget:document.body}));render(true,['.project-recent-panel']);check(idsNow().join(',')===beforeLeave,'pointer leave is not a selection change and never releases the point-read position');
    await update('Attention-work',{working:true});await update('Attention-work',{working:false});
    nativeInvoke=async()=>null;await click(qs('.project-recent-list [data-chat="Attention-read2"]'));
    const readRows=()=>alpha().filter(id=>recentAttentionRank(chats.find(c=>c.id===id))===4);
    if(sort!=='custom')check(readRows().slice(0,3).join(',')==='Attention-unread,Attention-work,Attention-read2'&&!recentReadHolds.size,'after D enters read, selecting already-read C releases A above D without promoting C');
    const afterRelease=idsNow().join(',');nativeInvoke=async()=>null;await click(qs('.project-recent-list [data-chat="Attention-read2"]'));await update('Attention-unread',{codexUnread:false});check(idsNow().join(',')===afterRelease,'repeat read clicks and late duplicate acknowledgements do not reinsert C or A');
    await update('Attention-unread',{codexUnread:true});nativeInvoke=async()=>null;await click(qs('.project-recent-list [data-chat="Attention-unread"]'));await update('Attention-work',{working:true});await update('Attention-work',{working:false});nativeInvoke=async()=>null;await click(qs('.project-recent-list [data-chat="Attention-read2"]'));await update('Attention-unread',{codexUnread:false});
    if(sort!=='custom')check(readRows().slice(0,3).join(',')==='Attention-unread,Attention-work,Attention-read2'&&!recentReadHolds.size&&qs('.project-recent-list [data-chat="Attention-read2"]').classList.contains('selected'),'a late A acknowledgement after selecting C enters read once without restoring the hold or highlight');
    await update('Attention-unread',{codexUnread:true});nativeInvoke=async()=>null;await click(qs('.project-recent-list [data-chat="Attention-unread"]'));await update('Attention-unread',{codexUnread:false});await update('Attention-read2',{codexUnread:true});await update('Attention-unread',{codexUnread:true});
    if(sort!=='custom')check(alpha().indexOf('Attention-unread')<alpha().indexOf('Attention-read2')&&!recentReadHolds.has('Attention-unread'),'a held read returning to unread is a real new tier entry above B, not its old displayed unread tier');
    await update('Attention-read2',{codexUnread:false});await update('Attention-read2',{codexUnread:true});const reentered=idsNow().join(',');await update('Attention-unread',{codexUnread:true});
    if(sort!=='custom')check(idsNow().join(',')===reentered&&alpha().indexOf('Attention-read2')<alpha().indexOf('Attention-unread'),'a repeated unread snapshot never reenters the tier after another conversation arrives');
    nativeInvoke=async()=>null;await click(qs('.project-recent-list [data-chat="Attention-work"]'));check(recentAttentionRank(chats.find(c=>c.id==='Attention-unread'))===2&&!recentReadHolds.has('Attention-unread')&&idsNow().join(',')===reentered,'selecting another read row cannot revive the old hold or return newly-unread A to read');
    await update('Attention-unread',{codexUnread:false});await update('Attention-read2',{codexUnread:false});nativeInvoke=async()=>null;await click(qs('.project-recent-list [data-chat="Attention-read2"]'));
    await update('Attention-read2',{waitingForInput:true});await update('Attention-read2',{waitingForInput:false,working:false});
    if(sort!=='custom')check(readRows()[0]==='Attention-read2'&&!recentReadHolds.has('Attention-read2'),'new waiting work while selected completes into read without inventing a point-read hold');
    await update('Attention-unread',{codexUnread:true});nativeInvoke=async()=>null;await click(qs('.project-recent-list [data-chat="Attention-unread"]'));await update('Attention-unread',{codexUnread:false});await update('Attention-unread',{working:true,turnId:'new-work'});
    if(sort!=='custom')check(!recentReadHolds.has('Attention-unread')&&alpha().indexOf('Attention-unread')<alpha().indexOf('Attention-read1'),'new work cancels the held read and enters the working tier at its top');
    await update('Attention-unread',{waitingForInput:true,diagnostic:issue});await update('Attention-unread',{waitingForInput:false});
    if(sort!=='custom')check(alpha()[0]==='Attention-wait'&&alpha()[1]==='Attention-unread','waiting plus error takes waiting first, then enters error at its top after answering');
    nativeInvoke=async()=>null;await click(qs('.project-recent-list [data-chat="Attention-unread"]'));await update('Attention-unread',{working:false});
    if(sort!=='custom')check(!recentReadHolds.has('Attention-unread')&&recentAttentionRank(chats.find(c=>c.id==='Attention-unread'))===4&&readRows()[0]==='Attention-unread','handling an error enters read immediately without borrowing the unread point-read exception');
    await update('Attention-unread',{diagnostic:null,codexUnread:true,working:true});
    if(sort!=='custom')check(alpha().indexOf('Attention-unread')<alpha().indexOf('Attention-read1')&&chatRegion(chats.find(c=>c.id==='Attention-unread'))==='working','working plus unread takes the unread sort tier without changing the working icon/filter classification');
    if(sort==='custom')check(idsNow().join(',')===manual,'S off preserves manual order through every transition and click');
    state.recentStatus='waiting';render(true,['.project-recent-panel']);await update('Attention-read2',{waitingForInput:true});
    check(idsNow().includes('Attention-read2')&&idsNow().includes('Attention-wait'),'new waiting members join a specific filter');
    nativeInvoke=async()=>null;await click(qs('.project-recent-list [data-chat="Attention-wait"]'));await update('Attention-wait',{waitingForInput:false});
    nativeInvoke=async()=>null;await click(qs('.project-recent-list [data-chat="Attention-read2"]'));
    check(idsNow().includes('Attention-wait')&&!recentReadHolds.has('Attention-wait'),'release of a processed waiting position does not remove retained filter membership');
    if(sort!=='custom')check(idsNow()[0]==='Attention-read2','the remaining real waiting item sorts above the released ordinary member');
    state.recentStatus='all';render(true,['.project-recent-panel']);state.recentStatus='waiting';render(true,['.project-recent-panel']);
    check(!idsNow().includes('Attention-wait')&&idsNow().join(',')==='Attention-read2','leaving and reentering the filter recomputes true waiting membership');
    state.recentStatus='all';state.recentChatSort='status-asc';render(true,['.project-recent-panel']);const queuedOrder=idsNow().join(',');state.recentChatSort='custom';state.recentChatOrder=chats.map(c=>c.id).reverse();render(true,['.project-recent-panel']);
    await click(sButton());check(state.recentChatSort==='status-asc'&&idsNow().join(',')===queuedOrder,'turning S back on reuses tier entry order without treating existing members as new arrivals');
  }
  Date.now=attentionNow;nativeInvoke=null;loadNativeSnapshot=attentionLoad;loadSelectedChatMetrics=attentionMetrics;
  for(const mode of ['hidden','flat','blocks','groups'])for(const sort of ['status-asc','custom']){
    state.recentProjectMode=mode;state.recentProjectColumnVisible=['flat','blocks'].includes(mode);state.recentProjectOrder=['Beta','Alpha'];state.recentProjectSort='custom';state.recentChatSort=sort;state.recentStatus='all';state.recentExcludedProjectIds=excludeOtherProjects('Alpha','Beta');recentCollapsedProjects.clear();recentStatusView={key:'',ids:[]};
    chats=[makeChat('Live-unread','Alpha','',{codexUnread:true,attentionAt:Date.now(),regionEnteredAt:50}),makeChat('Live-work1','Beta','',{working:true,executionStatus:'inProgress',regionEnteredAt:30}),makeChat('Live-read','Alpha'),makeChat('Live-work2','Alpha'),...Array.from({length:18},(_,index)=>makeChat('Live-read-'+index,index%2?'Alpha':'Beta'))];
    state.recentChatOrder=[...chats].reverse().map(chat=>chat.id);recentStatusOrder.clear();render(true);const manualBefore=idsNow();
    const refreshLive=async(id,patch,offset)=>{const chat=chats.find(chat=>chat.id===id),stamp=Date.now()+offset;nativeInvoke=async command=>command==='get_chat_activity'?{projects:[],chats:[{id,title:chat.title,projectId:chat.projectId,createdAt:stamp-1000,updatedAt:stamp,lastUserMessageAt:stamp,activityAt:stamp,activitySynced:true,executionStatus:patch.working?'inProgress':'completed',codexUnread:false,waitingForInput:false,archived:false,...patch}]}:null;pendingFullRefresh=pendingCatalogRefresh=pendingHistoryRefresh=false;pendingActivityIds.clear();pendingHistoryIds.clear();pendingActivityIds.add(id);await flushSourceRefresh();nativeInvoke=null;};
    await refreshLive('Live-work2',{working:true},1000);
    check(idsNow().join(',')===projectRecentChats().map(chat=>chat.id).join(','),'all-filter final DOM follows refreshed status/manual order after read to working: '+mode+'/'+sort+' actual='+idsNow());
    const count=key=>Number(qs('[data-action="filter-recent-status"][data-status="'+key+'"] .recent-count').textContent);
    check(count('all')===22&&count('unread')===1&&count('working')===2&&count('read')===19&&count('error')===0&&count('waiting')===0,'all-filter live counts match one unread, two working and nineteen read');
    if(sort==='status-asc')check(idsNow().indexOf('Live-work2')<idsNow().indexOf('Live-read')&&(['groups','blocks'].includes(mode)||idsNow().indexOf('Live-work2')<idsNow().indexOf('Live-work1')),'new work enters the working tier at its top inside its project or globally');
    if(sort==='custom')check(idsNow().join(',')===manualBefore.join(','),'working state never reorders a manual list');
    await refreshLive('Live-work2',{working:false},2000);check(idsNow().join(',')===projectRecentChats().map(chat=>chat.id).join(',')&&count('working')===1&&count('read')===20,'completion enters read with matching final DOM and counts: '+mode+'/'+sort);const afterCompletion=idsNow().join(',');
    await refreshLive('Live-read',{working:false},5000);check(idsNow().join(',')===projectRecentChats().map(chat=>chat.id).join(','),'same-status time changes update final DOM under S while preserving manual order: '+mode+'/'+sort);
    if(sort==='status-asc')check(idsNow().join(',')===afterCompletion,'read activity timestamps do not reorder an unchanged tier under S');
  }
  for(const view of ['all','unread'])for(const mode of ['blocks','groups','flat','hidden'])for(const sort of ['status-asc','custom']){
    state.recentProjectMode=mode;state.recentProjectColumnVisible=['blocks','flat'].includes(mode);state.recentProjectSort='custom';state.recentProjectOrder=['Beta','Alpha'];state.recentChatSort=sort;state.recentChatOrder=['Reassign-a1','Reassign-b1','Reassign-a2','Reassign-b2'];state.recentStatus=view;recentCollapsedProjects.clear();recentStatusView={key:'',ids:[]};
    const reassigned=(id,projectId,time)=>makeChat(id,projectId,'',{working:view==='all',codexUnread:view==='unread',attentionAt:view==='unread'?time:0,executionStartedAt:time});
    chats=[reassigned('Reassign-b1','Beta',40),reassigned('Reassign-b2','Beta',30),reassigned('Reassign-a1','Alpha',20),reassigned('Reassign-a2','Alpha',10)];recentStatusOrder.clear();render(true);
    let before=idsNow(),oldNodes=all('.project-recent-list .chat-row');
    if(view==='unread'){chats[0].codexUnread=false;chats[0].attentionAt=0;render(true);check(idsNow().includes('Reassign-b1'),'specific unread view retains read membership without freezing unclicked row order');before=idsNow();oldNodes=all('.project-recent-list .chat-row');}
    chats[0].projectId='Alpha';render(true);
    if(['groups','blocks'].includes(mode)){
      const expected=sort==='custom'?['Reassign-b2','Reassign-a1','Reassign-b1','Reassign-a2']:view==='unread'?['Reassign-b2','Reassign-a1','Reassign-a2','Reassign-b1']:['Reassign-b2','Reassign-b1','Reassign-a1','Reassign-a2'];
      check(idsNow().join(',')===expected.join(','),'project reassignment re-buckets retained rows by saved project order and S semantics: '+mode+'/'+sort+' actual='+idsNow());
      if(mode==='groups'){check(groupIds().join(',')==='Beta,Alpha'&&total('Beta')==='1'&&total('Alpha')==='3','reassigned groups retain saved order and current member totals');recentCollapsedProjects.add('Beta');render(true);chats[0].projectId='Beta';render(true);check(heading('Beta').getAttribute('aria-expanded')==='false'&&total('Beta')==='2'&&!group('Beta').querySelector('.chat-row'),'reassigning a retained member back into a folded group updates its total without reopening');}
      else check(all('.dynamic-project-separator').length===1,'project reassignment keeps one contiguous block per project');
    } else check(idsNow().join(',')===before.join(',')&&oldNodes.every((row,index)=>row===all('.project-recent-list .chat-row')[index]),'global modes do not reorder or replace rows after project reassignment: '+mode+'/'+sort);
  }
  // Independent activation underlines and keyboard focus survive partial and full redraws.
  document.defaultView.frameElement.style.width='650px';state.fontRow=14;state.recentStatus='all';state.recentChatSort='status-asc';
  const funnel=()=>qs('.project-filter-trigger'),underline=node=>getComputedStyle(node,'::after').content!=='none',letterCenter=node=>{const r=node.getBoundingClientRect();return r.top+r.height/2;};
  for(const mode of ['groups','blocks','flat','hidden'])for(const filtered of [false,true]){
    state.recentProjectMode=mode;state.recentProjectColumnVisible=['blocks','flat'].includes(mode);state.recentExcludedProjectIds=filtered?excludeOtherProjects('Alpha'):[];render(true);
    const s=sButton().querySelector('.recent-control-letter'),p=pButton().querySelector('.recent-control-letter'),ss=getComputedStyle(s),ps=getComputedStyle(p),tools=qs('.recent-project-tools');
    check(ss.fontFamily===ps.fontFamily&&ss.fontSize===ps.fontSize&&ss.fontWeight===ps.fontWeight&&Math.abs(letterCenter(s)-letterCenter(p))<.1,'S and P use the same letter metrics and vertical center: '+mode+'/'+filtered);
    check(getComputedStyle(tools).backgroundImage==='none'&&underline(pButton())===(mode==='groups')&&underline(funnel())===filtered&&underline(sButton()),'S/P/filter activation underlines are independent: '+mode+'/'+filtered);
    check(Math.abs(funnel().getBoundingClientRect().left-pButton().getBoundingClientRect().right-1)<.1&&Math.abs(pButton().getBoundingClientRect().left-sButton().getBoundingClientRect().right-1)<.1&&pButton().getBoundingClientRect().width===24&&funnel().getBoundingClientRect().width===20&&sButton().getBoundingClientRect().width===20,'C/P/filter keep separate 20/24/20px boxes and 1px gaps');
    for(const button of [sButton(),pButton(),funnel()])if(underline(button)){const style=getComputedStyle(button,'::after');check(style.width==='14px'&&Math.abs(parseFloat(style.left)+parseFloat(getComputedStyle(button).borderLeftWidth)-button.getBoundingClientRect().width/2)<.1&&style.transform==='matrix(1, 0, 0, 1, -7, 0)','each activation underline stays 14px and centered independently: '+JSON.stringify({button:button.outerHTML,width:style.width,left:style.left,transform:style.transform,box:button.getBoundingClientRect().width}));}
    fire(pButton(),'pointerdown',{button:0,clientX:0,clientY:0});pButton().focus();await click(pButton());
    check(document.documentElement.dataset.uiInput==='pointer'&&getComputedStyle(pButton()).outlineStyle==='none','pointer mode changes do not retain a blue focus frame');
    fire(pButton(),'keydown',{key:'Tab'});pButton().focus();check(pixelLine(getComputedStyle(pButton()).outlineWidth)&&getComputedStyle(pButton()).outlineStyle!=='none','keyboard focus remains a thin independent outline: '+JSON.stringify({mode:state.recentProjectMode,ui:document.documentElement.dataset.uiInput,width:getComputedStyle(pButton()).outlineWidth,style:getComputedStyle(pButton()).outlineStyle,focused:document.activeElement?.outerHTML,hidden:pButton().hidden,focus:pButton().matches(':focus'),hasFocus:document.hasFocus(),sheet:document.styleSheets.length,matching:pButton().matches(':root[data-ui-input="keyboard"] .project-recent-panel > .folder-view-label :is(button,summary):focus')}));
  }
  for(const input of ['pointer','keyboard']){
    fire(pButton(),input==='pointer'?'pointerdown':'keydown',input==='pointer'?{button:0,clientX:0,clientY:0}:{key:'Tab'});pButton().focus();
    setLanguage('en');render(true);
    check(document.activeElement===pButton()&&(input==='pointer'?getComputedStyle(pButton()).outlineStyle==='none':pixelLine(getComputedStyle(pButton()).outlineWidth)),'language rebuild restores focus with the original input modality: '+input);
    setLanguage('zh');render(true);
  }
  // Ancestors are paint hints for one selected entry, never real folder selections.
  projects=[makeProject('Shared',['Left/Child','Right/Child'],{codexPinned:true}),makeProject('Other',['Elsewhere']),makeProject('RootProject')];
  chats=[makeChat('Shared-chat','Shared'),makeChat('Other-chat','Other')];state.localProjectFolders=new Set(['Left','Left/Child','Right','Right/Child','Elsewhere']);state.openFolders=new Set([...state.localProjectFolders,AUTO_PROJECT_PIN_KEY,AUTO_PROJECT_FOLDER_KEY]);state.selectedProjectIds.clear();state.selectedProjectFolder='';state.projectId='Other';state.projectTreeLocation=null;state.projectsCollapsed=false;state.projectRecentHeight=150;
  const branchRow=(branch,entry='normal')=>all('.project-node').find(node=>node.dataset.projectNode==='Shared'&&node.dataset.projectBranch===branch&&node.dataset.projectEntry===entry)?.firstElementChild;
  const hinted=()=>all('.project-structure .project-ancestor-selected').map(row=>row.dataset.dragFolder||row.dataset.folderKey).sort().join(',');
  for(const layout of ['inline','separate'])for(const theme of ['dark','light'])for(const width of [320,650]){
    state.projectChatLayout=layout;state.theme=theme;document.defaultView.frameElement.style.width=width+'px';state.selectedProjectIds.clear();state.selectedProjectFolder='';render();
    await click(branchRow('Left/Child'));
    check(hinted()==='Left,Left/Child'&&state.selectedProjectFolder===''&&!state.selectedProjectIds.size,'selected project paints only its nested branch without selecting folders: '+layout+'/'+theme+'/'+width);
    const selectedPaint=getComputedStyle(branchRow('Left/Child'),'::before').backgroundColor;
    check(all('.project-ancestor-selected').every(row=>getComputedStyle(row,'::before').backgroundColor===selectedPaint)&&!branchRow('Right/Child').classList.contains('selected')&&!branchRow('','pin').classList.contains('selected'),'ancestor background exactly matches the selected project; other copies remain unselected');
    for(const row of [...all('.project-ancestor-selected'),branchRow('Left/Child')]){
      const layer=getComputedStyle(row,'::before');check(getComputedStyle(row).backgroundColor==='rgba(0, 0, 0, 0)'&&layer.top==='1px'&&layer.bottom==='1px'&&['borderTopLeftRadius','borderTopRightRadius','borderBottomLeftRadius','borderBottomRightRadius'].every(key=>layer[key]==='5px'),'project and ancestor selection layers keep 1px insets and four 5px corners');
    }
    const childRow=branchRow('Left/Child'),folderRow=childRow.closest('.folder-node').firstElementChild;
    check(Math.abs((childRow.getBoundingClientRect().top+1)-(folderRow.getBoundingClientRect().bottom-1)-2)<.1,'adjacent parent folder and selected project reveal a 2px paint gap without changing row boxes');
    const elsewhere=all('[data-drag-folder]').find(row=>row.dataset.dragFolder==='Elsewhere').querySelector('[data-action="toggle-project-folder"]');
    await click(elsewhere);check(hinted()==='Left,Left/Child'&&state.projectId==='Shared','opening or closing another branch alone does not change the selected path');
    await click(branchRow('Right/Child'));check(hinted()==='Right,Right/Child'&&!branchRow('Left/Child').classList.contains('selected'),'switching project copies clears the previous branch immediately');
    await click(branchRow('','pin'));check(hinted()===AUTO_PROJECT_PIN_KEY&&branchRow('','pin').classList.contains('selected')&&!branchRow('Right/Child').classList.contains('selected'),'PIN selection paints only PIN and its selected copy');
    revealProjectInStructure(byProject('Shared'));render(true);check(hinted()==='Right,Right/Child'&&!branchRow('','pin').classList.contains('selected'),'linked reveal returns to the normal path and clears PIN hint');
    const realFolder=all('[data-drag-folder]').find(row=>row.dataset.dragFolder==='Left');await click(realFolder);
    check(state.selectedProjectFolder==='Left'&&realFolder.classList.contains('selected')&&!hinted(),'direct folder selection retains its existing state rather than an ancestor hint');
    fire(branchRow('Right/Child'),'click',{ctrlKey:true});for(let i=0;i<8;i++)await Promise.resolve();
    check(state.selectedProjectIds.has('Shared')&&!hinted(),'project multiselection remains real selection and does not add path hints');
  }
  state.selectedProjectIds.clear();state.selectedProjectFolder='';state.projectId='Shared';state.projectTreeLocation={id:'Shared',branch:'Left/Child'};state.openProjectId='Shared';state.openProjectBranch='Left/Child';state.openPinnedProjectIds.add('Shared');state.localChatFolders=new Set([chatFolderKey('Shared','FocusFolder')]);state.openChatFolders=new Set();state.openPinnedChatFolders=new Set();
  state.projectChatLayout='inline';state.projectId='Other';state.projectTreeLocation={id:'Other',branch:'Elsewhere'};render();
  for(const entry of ['normal','pin']){const previousSelection=JSON.stringify([state.projectId,state.selectedProjectFolder,[...state.selectedProjectIds],state.projectTreeLocation]);await click(branchRow(entry==='pin'?'':'Left/Child',entry).querySelector('.folder-disclosure'));check(JSON.stringify([state.projectId,state.selectedProjectFolder,[...state.selectedProjectIds],state.projectTreeLocation])===previousSelection,'project disclosure only toggles its own box without switching the current selection: '+entry);}
  state.projectId='Shared';state.projectTreeLocation={id:'Shared',branch:'Left/Child'};
  const focusRow=button=>button.closest('.project-row,.folder-row,.chat-folder-head'),focusLine=button=>getComputedStyle(focusRow(button).querySelector('.row-name'),'::after');
  for(const layout of ['inline','separate'])for(const theme of ['dark','light']){
    state.projectChatLayout=layout;state.theme=theme;render();
    const targets=[()=>all('[data-drag-folder]').find(row=>row.dataset.dragFolder==='Left').querySelector('.folder-disclosure'),()=>qs('.project-chat-list[data-chat-entry="normal"] [data-chat-folder-toggle] > .folder-disclosure')];
    if(layout==='inline')targets.push(()=>branchRow('Left/Child').querySelector('.folder-disclosure'),()=>qs('.inline-project-chats[data-chat-entry="pin"] [data-chat-folder-toggle] > .folder-disclosure'));
    for(const target of targets){
      state.openFolders.add('Left');state.openFolders.add('Left/Child');state.openProjectId='Shared';state.openProjectBranch='Left/Child';state.openPinnedProjectIds.add('Shared');render(true);
      let button=target();fire(button,'pointerdown',{button:0,clientX:0,clientY:0});button.focus();await click(button);button=target();
      check(getComputedStyle(button).outlineStyle==='none'&&focusLine(button).content==='none','mouse disclosure activation has no blue frame or keyboard line: '+layout+'/'+theme);
      fire(button,'keydown',{key:'Tab'});button.focus();const line=focusLine(button);
      check(getComputedStyle(button).outlineStyle==='none'&&line.content!=='none'&&line.width==='18px'&&line.height==='2px','Tab-focused disclosure shows a short line under its own row name: '+layout+'/'+theme);
      const before=button.title;fire(button,'keydown',{key:'Enter'});await click(button);button=target();
      check(button.title!==before&&document.activeElement===button&&focusLine(button).content!=='none','one keyboard button activation toggles once and retains its row focus');
      const next=all('[data-drag-folder]').find(row=>row.dataset.dragFolder==='Elsewhere').querySelector('.folder-disclosure');fire(button,'keydown',{key:'Tab'});next.focus();
      check(focusLine(button).content==='none'&&focusLine(next).content!=='none','moving Tab focus removes the previous name line immediately');
      fire(next,'keydown',{key:'Tab',shiftKey:true});button.focus();check(focusLine(next).content==='none'&&focusLine(button).content!=='none','Shift+Tab focus transfer restores only the target row underline');
      if(button.dataset.action==='toggle-project-folder'){fire(button,'keydown',{key:'ArrowRight'});check(state.openFolders.has(button.dataset.folderKey),'keyboard right arrow expands the focused project folder');fire(target(),'keydown',{key:'ArrowLeft'});check(!state.openFolders.has(button.dataset.folderKey),'keyboard left arrow collapses the focused project folder');fire(target(),'keydown',{key:'ArrowRight'});}
      if(button.dataset.action==='toggle-chat-folder'){const entry=button.closest('[data-chat-entry]').dataset.chatEntry;fire(button,'keydown',{key:'ArrowRight'});check(chatFolderSet(entry).has(button.dataset.folderKey),'keyboard right arrow expands the correct chat-folder copy');fire(target(),'keydown',{key:'ArrowLeft'});check(!chatFolderSet(entry).has(button.dataset.folderKey),'keyboard left arrow collapses only the focused chat-folder copy');}
      sButton().focus();check(focusLine(target()).content==='none','moving focus outside the tree clears its name line');
    }
  }
  // Three simultaneously selected levels share the right edge, not the left edge.
  byProject('Shared').folders=['Left','Right'];state.localProjectFolders=new Set(['Left','Right','Elsewhere']);state.localChatFolders=new Set();
  for(const theme of ['dark','light'])for(const entry of ['normal','pin']){
    state.theme=theme;state.projectChatLayout='inline';state.projectId='Shared';state.projectTreeLocation={id:'Shared',branch:'Left',entry};state.openProjectId='Shared';state.openProjectBranch='Left';state.openPinnedProjectIds.add('Shared');state.selectedChatId='Shared-chat';state.selectedChatIds.clear();state.selectedChatFolder='';state.openFolders.add('Left');state.openFolders.add(AUTO_PROJECT_PIN_KEY);render();
    const node=all('.project-node').find(node=>node.dataset.projectNode==='Shared'&&node.dataset.projectEntry===entry&&(entry==='pin'||node.dataset.projectBranch==='Left')),projectRow=node.firstElementChild,chat=node.querySelector('.chat-row.selected'),folder=entry==='pin'?node.parentElement.firstElementChild:projectRow.closest('.folder-node').firstElementChild,tree=node.closest('.tree'),base=tree.getBoundingClientRect().left;
    const paintBounds=row=>{const rect=row.getBoundingClientRect(),style=getComputedStyle(row),paint=getComputedStyle(row,'::before');return {left:rect.left+parseFloat(style.borderLeftWidth)+parseFloat(paint.left)-base,right:rect.right-parseFloat(style.borderRightWidth)-parseFloat(paint.right),top:rect.top+parseFloat(paint.top),bottom:rect.bottom-parseFloat(paint.bottom)};};
    const bounds=[folder,projectRow,chat].map(paintBounds),expected=[0,16,32];
    check(bounds.every((paint,index)=>Math.abs(paint.left-expected[index])<.1),'selection left edges use actual displayed depth once: '+entry+'/'+theme+' '+JSON.stringify(bounds));
    check(Math.max(...bounds.map(p=>p.right))-Math.min(...bounds.map(p=>p.right))<.1,'selected folder/project/chat keep aligned right paint edges: '+JSON.stringify(bounds));
    check(Math.abs(bounds[1].top-bounds[0].bottom-2)<.1&&Math.abs(bounds[2].top-bounds[1].bottom-2)<.1,'three selected levels preserve visible 2px vertical gaps');
  }
  // Structural time ordering and folder moves share the production click/drag paths.
  const previousLoad=loadNativeSnapshot,previousMetrics=loadSelectedChatMetrics;loadNativeSnapshot=async()=>{};loadSelectedChatMetrics=async()=>{};
  setTimeout=(callback,ms)=>{const key=++id;clock.set(key,{at:now+ms,callback});return key;};clearTimeout=key=>clock.delete(key);
  for(const layout of ['inline','separate']){
    endDrag();advance(1000);const openedCalls=[],savedLayouts=[];nativeInvoke=async(command,args)=>{if(command==='open_chat')openedCalls.push(args.threadId);if(command==='save_folder_layout')savedLayouts.push(JSON.parse(JSON.stringify(args.layout)));return null;};
    projects=[makeProject('MoveA',[],{codexPinned:true}),makeProject('MoveB')];
    chats=[makeChat('D-new','MoveA','',{timelineAt:300,lastUserMessageAt:300,codexPinned:true}),makeChat('D-old','MoveA','',{timelineAt:100,lastUserMessageAt:100,starred:true}),makeChat('D-working','MoveA','',{timelineAt:50,lastUserMessageAt:50,working:true}),makeChat('D-mid','MoveA','Source',{timelineAt:200,lastUserMessageAt:200}),makeChat('D-existing','MoveA','Inbox',{timelineAt:250,lastUserMessageAt:250}),makeChat('D-foreign','MoveB','Foreign',{timelineAt:400,lastUserMessageAt:400})]
      .map(chat=>({...chat,activityAt:chat.timelineAt,lastInputAt:chat.timelineAt}));
    state.localChatFolders=new Set(['Inbox','Inbox/Child','Source','Keep'].map(path=>chatFolderKey('MoveA',path)).concat(chatFolderKey('MoveB','Foreign')));state.openChatFolders=new Set([chatFolderKey('MoveA','Source'),chatFolderKey('MoveA','Keep'),autoChatPinKey('MoveA')]);state.openPinnedChatFolders=new Set(state.openChatFolders);state.openFolders=new Set([AUTO_PROJECT_FOLDER_KEY,AUTO_PROJECT_PIN_KEY]);state.projectId='MoveA';state.projectChatLayout=layout;state.projectsCollapsed=false;state.openProjectId='MoveA';state.openProjectBranch=AUTO_PROJECT_FOLDER_KEY;state.openPinnedProjectIds=new Set(['MoveA']);state.projectTreeLocation=null;state.selectedProjectIds.clear();state.selectedProjectFolder='';state.selectedChatIds.clear();state.selectedChatId='';state.selectedChatFolder='';suppressChatOpen=false;render();
    const list=()=>qs(layout==='inline'?'.project-node[data-project-entry="normal"] [data-project-id="MoveA"].project-chat-list':'.project-chat-structure .project-chat-list'),row=id=>list().querySelector('[data-chat="'+id+'"]'),head=path=>list().querySelector('[data-drop-folder="'+path+'"] > .chat-folder-head'),rootIds=()=>[...list().children].filter(node=>node.matches('.chat-row')).map(node=>node.dataset.chat),tick=async()=>{for(let i=0;i<8;i++)await Promise.resolve();};
    check(rootIds().join(',')==='D-new,D-old,D-working'&&list().firstElementChild.hasAttribute('data-pin-folder'),'PIN/STAR stays first, folders precede root rows, then activity descends: '+layout);
    chats.find(c=>c.id==='D-working').working=false;chats.find(c=>c.id==='D-old').codexUnread=true;render(true);check(rootIds().join(',')==='D-new,D-old,D-working','read and work status alone never reorder structural rows');
    const oldRow=chats.find(c=>c.id==='D-old');
    oldRow.openedAt=600;render(true);check(rootIds().join(',')==='D-new,D-old,D-working','clicking does not change the recorded structural update time');
    oldRow.timelineAt=500;render(true);check(rootIds().join(',')==='D-old,D-new,D-working','later assistant or tool activity reorders structural rows');
    oldRow.timelineAt=100;oldRow.lastUserMessageAt=500;render(true);check(rootIds().join(',')==='D-old,D-new,D-working','a later actual user message reorders same-layer rows');
    oldRow.lastUserMessageAt=100;render(true);
    const select=async(id,mods)=>{fire(row(id),'pointerdown',{button:0,...mods});fire(row(id),'click',mods);await tick();};
    await select('D-new',{ctrlKey:true});await select('D-old',{ctrlKey:true});await select('D-new',{ctrlKey:true});check([...state.selectedChatIds].join(',')==='D-old','Ctrl incrementally adds and removes ID selections');await select('D-old',{ctrlKey:true});await select('D-old',{ctrlKey:true});await select('D-working',{shiftKey:true});
    check([...state.selectedChatIds].join(',')==='D-old,D-working'&&state.selectedChatId===''&&state.projectId==='MoveA'&&!openedCalls.length,'Shift range selection stays in Pane and never opens or changes the current chat');
    check(!list().querySelector('[data-action="toggle-row-check"]')&&row('D-old').classList.contains('structure-chat-row'),'multiselection only uses row backgrounds');
    if(layout==='inline'){
      const pinList=()=>qs('.project-node[data-project-entry="pin"] .project-chat-list');state.selectedChatIds.clear();state.chatSelectionAnchor='';render(true);
      const pinOld=()=>[...pinList().children].find(node=>node.dataset.chat==='D-old'),pinWorking=()=>[...pinList().children].find(node=>node.dataset.chat==='D-working');fire(pinOld(),'click',{ctrlKey:true});await tick();fire(pinWorking(),'click',{shiftKey:true});await tick();check([...state.selectedChatIds].join(',')==='D-old,D-working','range selection also works inside the pinned project copy without filtering out its whole list');
    }
    check(getComputedStyle(row('D-old')).userSelect==='none'&&getComputedStyle(row('D-old').querySelector('.chat-title')).userSelect==='none'&&!document.getSelection().toString(),'structural row text cannot acquire a browser mult-line selection');
    const start=id=>{fire(row(id),'pointerdown',{button:0,clientX:0,clientY:0});fire(row(id),'dragstart',{dataTransfer:transfer});};
    start('D-new');check(draggedChatIds.join(',')==='D-new','dragging an unselected row moves only that ID');fire(head('Inbox'),'drop',{dataTransfer:transfer});await tick();advance(120);
    check(chats.find(c=>c.id==='D-new').folder==='Inbox'&&chats.find(c=>c.id==='D-old').folder===''&&chats.find(c=>c.id==='D-new').codexPinned&&chats.find(c=>c.id==='D-old').starred,'direct drop on a folded title moves only the source and preserves Pin/Star');
    advance(200);await tick();check(savedLayouts.at(-1).chats['D-new'].folder==='Inbox','folder assignment persists through native layout save after single-row drop');
    start('D-old');check(draggedChatIds.length===2,'dragging a selected row uses the complete selected ID set');fire(head('Inbox'),'dragover',{dataTransfer:transfer});advance(499);check(!state.openChatFolders.has(chatFolderKey('MoveA','Inbox')),'quick chat drag hover stays folded');advance(1);check(state.openChatFolders.has(chatFolderKey('MoveA','Inbox')),'500ms chat drag hover temporarily opens the title');
    fire(head('Inbox/Child'),'dragover',{dataTransfer:transfer});advance(500);check(state.openChatFolders.has(chatFolderKey('MoveA','Inbox/Child'))&&state.openChatFolders.has(chatFolderKey('MoveA','Inbox')),'entering the child keeps the parent temporarily open');fire(head('Inbox/Child'),'drop',{dataTransfer:transfer});await tick();
    check(['D-old','D-working'].every(id=>chats.find(c=>c.id===id).folder==='Inbox/Child')&&state.openChatFolders.has(chatFolderKey('MoveA','Inbox/Child'))&&state.openChatFolders.has(chatFolderKey('MoveA','Inbox')),'batch drop moves both and keeps the successful temporary branch visible');
    const child=list().querySelector('[data-drop-folder="Inbox/Child"]');check([...child.children].filter(node=>node.matches('.chat-row')).map(node=>node.dataset.chat).join(',')==='D-old,D-working','moved conversations are sorted by activity rather than drag order');
    advance(200);await tick();const savedMove=savedLayouts.at(-1);check(savedMove.chats['D-old'].folder==='Inbox/Child'&&savedMove.chats['D-working'].folder==='Inbox/Child'&&nativeChat({id:'D-old',projectId:'MoveA'},0,savedMove.chats['D-old']).folder==='Inbox/Child','batch folders survive native storage reload');
    const stable=JSON.stringify(chats.map(c=>[c.id,c.folder]));advance(120);start('D-old');check(!chatMoveTarget({target:head('Inbox/Child')}),'original-directory drop is not a move');fire(head('Inbox/Child'),'drop',{dataTransfer:transfer});endDrag();advance(120);check(JSON.stringify(chats.map(c=>[c.id,c.folder]))===stable,'original-directory drop leaves the entire batch unchanged');
    state.selectedChatIds=new Set(['D-old','D-working']);render(true);start('D-old');chats.find(c=>c.id==='D-working').projectId='MoveB';fire(head('Inbox'),'drop',{dataTransfer:transfer});endDrag();advance(120);chats.find(c=>c.id==='D-working').projectId='MoveA';check(JSON.stringify(chats.map(c=>[c.id,c.folder]))===stable,'project ownership changing after drag start is revalidated before any move');
    state.selectedChatIds=new Set(['D-old','D-foreign']);render(true);start('D-old');fire(head('Inbox'),'dragover',{dataTransfer:transfer});check(!chatMoveTarget({target:head('Inbox')})&&!qs('.chat-folder-section.drop-target'),'mixed-project batch cannot preview a valid drop');fire(head('Inbox'),'drop',{dataTransfer:transfer});endDrag();advance(120);check(JSON.stringify(chats.map(c=>[c.id,c.folder]))===stable,'any foreign project ID rejects the entire batch');
    state.selectedChatIds.clear();state.openChatFolders.delete(chatFolderKey('MoveA','Inbox'));state.openChatFolders.delete(chatFolderKey('MoveA','Inbox/Child'));render(true);start('D-mid');fire(head('Inbox'),'dragover',{dataTransfer:transfer});advance(500);fire(head('Inbox/Child'),'dragover',{dataTransfer:transfer});advance(500);fire(head('Inbox/Child'),'dragleave',{relatedTarget:head('Keep')});
    check(!state.openChatFolders.has(chatFolderKey('MoveA','Inbox'))&&!state.openChatFolders.has(chatFolderKey('MoveA','Inbox/Child'))&&state.openChatFolders.has(chatFolderKey('MoveA','Keep')),'leaving the branch closes only drag-opened descendants, keeping original open folders');
    fire(head('Inbox'),'dragover',{dataTransfer:transfer});advance(499);fire(row('D-mid'),'keydown',{key:'Escape'});advance(1000);check(!draggedChatIds.length&&!chatDragHoverTimer&&!chatDragExpanded.size&&!state.openChatFolders.has(chatFolderKey('MoveA','Inbox'))&&JSON.stringify(chats.map(c=>[c.id,c.folder]))===stable,'cancel clears pending expansion and changes no membership');
    start('D-mid');state.projectId='MoveB';state.openProjectId='MoveB';state.openProjectBranch=AUTO_PROJECT_FOLDER_KEY;render(true);const foreign=qs('.project-chat-list[data-project-id="MoveB"] [data-drop-folder="Foreign"] > .chat-folder-head');fire(foreign,'drop',{dataTransfer:transfer});endDrag();advance(120);check(JSON.stringify(chats.map(c=>[c.id,c.folder]))===stable,'same-project validation rejects a foreign target project');
    state.projectId='MoveA';state.openProjectId='MoveA';render(true);start('D-mid');fire(list(),'drop',{dataTransfer:transfer});endDrag();advance(120);check(JSON.stringify(chats.map(c=>[c.id,c.folder]))===stable,'blank list and invalid drop do not move anything');
    check(!openedCalls.length,'selection and drag/drop never call Codex open');await click(row('D-mid'));check(openedCalls.join(',')==='D-mid','ordinary click still opens the conversation once');
  }
  endDrag();clock.clear();setTimeout=savedTimeout;clearTimeout=savedClear;nativeInvoke=null;loadNativeSnapshot=previousLoad;loadSelectedChatMetrics=previousMetrics;
  state.theme='dark';state.projectTreeLocation=null;state.selectedProjectIds.clear();state.selectedProjectFolder='';document.defaultView.frameElement.style.width='650px';
  // Structural order uses received input, including receipts without a user message or turn.
  const inputInvoke=nativeInvoke,inputTree=projectTree,inputList=projectChatList;
  for(const layout of ['inline','separate'])for(const inputSort of ['status-asc','custom']){
    const at=value=>Date.parse('2026-11-29T'+value+'+08:00'),raw=(id,user,input,extra={})=>({id,title:id,projectId:'Input',working:false,codexUnread:false,executionStatus:null,turnId:null,lastUserMessageAt:user,lastInputAt:input,lastActivityAt:Math.max(user,input),activityAt:user,...extra});
    projects=[makeProject('Input',[],{codexPinned:true}),makeProject('OtherInput')];
    const source=[raw('Input-discuss',at('12:00:00'),at('18:16:29.511'),{codexPinned:true}),raw('Input-review',0,at('18:16:29.033')),raw('Input-execute',at('12:55:06'),at('18:09:28')),raw('Input-skills',at('15:31:17'),at('15:31:17')),raw('Input-tie',0,at('18:16:29.033')),raw('Input-missing-a',0,0),raw('Input-missing-b',0,0)];
    source.push(raw('Input-folder-first',0,at('18:00:00')),raw('Input-folder-last',0,at('17:00:00')));
    chats=source.map((item,index)=>nativeChat(item,index));chats.find(c=>c.id==='Input-review').starred=true;for(const chat of chats.filter(c=>c.id.startsWith('Input-folder-')))chat.folder='Nested/Child';
    Object.assign(state,{projectId:'Input',selectedChatId:'',selectedChatFolder:'',selectedProjectFolder:'',projectChatLayout:layout,openProjectId:'Input',openProjectBranch:AUTO_PROJECT_FOLDER_KEY,recentProjectMode:'flat',recentChatSort:inputSort,recentChatOrder:chats.map(c=>c.id).reverse(),recentStatus:'all',recentExcludedProjectIds:[],recentQuery:'',chatDays:3});state.selectedChatIds.clear();state.selectedProjectIds.clear();state.openFolders=new Set([AUTO_PROJECT_FOLDER_KEY,AUTO_PROJECT_PIN_KEY]);state.openPinnedProjectIds=new Set(['Input']);state.localChatFolders=new Set([chatFolderKey('Input','Nested'),chatFolderKey('Input','Nested/Child')]);state.openChatFolders=new Set([autoChatPinKey('Input'),...state.localChatFolders]);state.openPinnedChatFolders=new Set(state.openChatFolders);recentStatusView={key:'',ids:[]};render();
    const lists=()=>all('.project-chat-list[data-project-id="Input"]'),roots=list=>[...list.children].filter(el=>el.matches('.chat-row')).map(el=>el.dataset.chat),expected='Input-discuss,Input-review,Input-tie,Input-execute,Input-skills,Input-missing-a,Input-missing-b';
    check(lists().every(list=>roots(list).join(',')===expected),'received inputs sort with milliseconds, known first and stable ties/missing values: '+layout);
    check(chats.find(c=>c.id==='Input-review').lastUserMessageAt===null&&chats.find(c=>c.id==='Input-review').turnId===null,'receipt-only receiver retains no direct user timestamp or turn');
    const treeNode=qs('.project-structure .tree'),other=qs('.project-row[data-project="OtherInput"]'),dynamicBefore=idsNow().join(','),existing=lists().map(list=>list.querySelector('[data-chat="Input-skills"]'));let treeCount=0,listCount=0;
    projectTree=(...args)=>{treeCount++;return inputTree(...args);};projectChatList=(...args)=>{listCount++;return inputList(...args);};
    const update=async(id,input)=>{nativeInvoke=async command=>command==='get_chat_activity'?{projects:[],chats:[{...source.find(c=>c.id===id),lastInputAt:input}]}:null;pendingFullRefresh=pendingCatalogRefresh=pendingHistoryRefresh=false;pendingActivityIds.clear();pendingHistoryIds.clear();pendingActivityIds.add(id);await flushSourceRefresh();};
    await update('Input-skills',at('18:16:29.800'));check(lists().every(list=>roots(list)[0]==='Input-skills'),'receipt alone incrementally reorders the structural list in '+layout);
    await update('Input-review',at('18:16:30.001'));check(lists().every(list=>roots(list)[0]==='Input-review'&&list.querySelector('[data-pin-folder] .chat-row').dataset.chat==='Input-discuss'),'no-user/no-turn receipt reorders normal rows while Codex pin remains before starred in priority copies');
    await update('Input-folder-last',at('18:16:30.005'));check(lists().every(list=>list.querySelector('[data-drop-folder="Nested/Child"] > .chat-row').dataset.chat==='Input-folder-last'&&roots(list)[0]==='Input-review'),'receipt reorders only siblings inside a nested folder, keeping root and priority placement');
    check(treeCount===0&&listCount>0&&qs('.project-structure .tree')===treeNode&&qs('.project-row[data-project="OtherInput"]')===other&&existing.every(row=>row.isConnected),'input-only refresh regenerates affected chat lists, retaining tree and row nodes');
    check(idsNow().join(',')===dynamicBefore&&chats.find(c=>c.id==='Input-skills').lastUserMessageAt===at('15:31:17')&&chats.find(c=>c.id==='Input-review').lastActivityAt===at('18:16:29.033'),'input sorting changes neither direct user/activity dates nor dynamic S/manual order');
    projectTree=inputTree;projectChatList=inputList;
  }
  nativeInvoke=inputInvoke;
  // Dynamic selection is immediate and independent of the lower browsing selection when unlinked.
  const selectionLoad=loadNativeSnapshot,selectionMetrics=loadSelectedChatMetrics;loadNativeSnapshot=async()=>{};loadSelectedChatMetrics=async()=>{};
  for(const layout of ['inline','separate'])for(const mode of ['groups','flat']){
    projects=[makeProject('Browse',['Keep']),makeProject('Target',['Other'])];chats=[makeChat('Browse-A','Browse'),makeChat('Target-B','Target','',{codexUnread:true}),makeChat('Target-C','Target','',{codexUnread:true})];
    Object.assign(state,{projectId:'Browse',selectedChatId:'Browse-A',selectedChatFolder:'',selectedProjectFolder:'',projectChatLayout:layout,openProjectId:'Browse',openProjectBranch:'Keep',projectRecentLinked:false,recentStatus:'all',recentChatSort:'status-asc',recentProjectMode:mode,recentExcludedProjectIds:[],recentQuery:'',mainSearchOpen:false});state.selectedChatIds.clear();state.selectedProjectIds.clear();state.openFolders=new Set(['Keep','Other',AUTO_PROJECT_FOLDER_KEY]);state.localProjectFolders=new Set(['Keep','Other']);recentStatusView={key:'',ids:[]};render();
    const tree=qs('.project-structure .tree'),lower=qs('.project-chat-list'),expanded=[...state.openFolders].join(','),calls=[],replies=[];tree.scrollTop=4;const scroll=tree.scrollTop;
    nativeInvoke=(command,args)=>command==='open_chat'?new Promise(resolve=>{calls.push(args.threadId);replies.push(resolve);}):Promise.resolve(null);
    qs('.project-recent-list [data-chat="Target-B"]').click();
    check(qs('.project-recent-list [data-chat="Target-B"]').classList.contains('selected'),'unlinked B highlights synchronously before native reply: '+layout+'/'+mode);
    qs('.project-recent-list [data-chat="Target-C"]').click();
    check(qs('.project-recent-list [data-chat="Target-C"]').classList.contains('selected')&&!qs('.project-recent-list [data-chat="Target-B"]').classList.contains('selected'),'newer C selection supersedes B before either reply');
    for(let n=0;n<8;n++)await Promise.resolve();replies.shift()();for(let n=0;n<16;n++)await Promise.resolve();replies.shift()();for(let n=0;n<16;n++)await Promise.resolve();
    render(true,['.project-recent-panel']);
    check(calls.join(',')==='Target-B,Target-C'&&qs('.project-recent-list [data-chat="Target-C"]').classList.contains('selected'),'late earlier reply preserves C and opens each target once');
    check(state.projectId==='Browse'&&state.selectedChatId==='Browse-A'&&qs('.project-chat-list')===lower&&qs('.project-structure .tree')===tree&&tree.scrollTop===scroll&&[...state.openFolders].join(',')===expanded,'unlinked clicks preserve lower selection, nodes, expansion and scroll');
    const catalog={state:'Ready',projects:projects.map(p=>({...p})),chats:chats.map(c=>({...c,codexUnread:false,archived:c.sourceArchived})),activityPending:[]},originalTree=projectTree;let catalogTreeCalls=0;
    projectTree=(...args)=>{catalogTreeCalls++;return originalTree(...args);};nativeInvoke=async command=>command==='get_catalog_snapshot'?catalog:null;nativeSourceSignature='';await selectionLoad();projectTree=originalTree;
    check(catalogTreeCalls===0&&qs('.project-structure .tree')===tree&&qs('.project-chat-list')===lower&&qs('.project-recent-list [data-chat="Target-C"]').classList.contains('selected'),'read acknowledgement catalog patches status without regenerating the tree or restoring an old highlight');
    check(qs('.project-chat-list [data-chat="Browse-A"]').classList.contains('selected'),'lower A stays selected after late read/catalog refresh');
  }
  const closedQueue=queueLinkedFocus;let hiddenTargets=[];
  queueLinkedFocus=(container,kind,id)=>{if(state.projectsCollapsed&&(kind==='project'||state.projectChatLayout==='inline'))hiddenTargets.push({container,kind,id});closedQueue(container,kind,id);};
  for(const layout of ['inline','separate'])for(const mode of ['flat','groups']){
    projects=[makeProject('ClosedAlpha',['Closed A']),makeProject('ClosedBeta',['Closed B'])];chats=[makeChat('Closed-A','ClosedAlpha'),makeChat('Closed-B','ClosedBeta')];
    Object.assign(state,{projectChatLayout:layout,projectsCollapsed:false,projectChatsCollapsed:false,projectArchiveOpen:false,projectId:'ClosedAlpha',selectedChatId:'Closed-A',selectedChatFolder:'',selectedProjectFolder:'',openProjectId:'ClosedAlpha',openProjectBranch:'Closed A',recentProjectMode:mode,recentExcludedProjectIds:[],recentStatus:'all',recentQuery:'',projectRecentLinked:true,mainSearchOpen:false,mainSearchQuery:'',mainSearchScope:'chat',chatDays:3});state.selectedChatIds.clear();state.selectedProjectIds.clear();state.openFolders=new Set(['Closed A',AUTO_PROJECT_FOLDER_KEY]);state.openPinnedProjectIds.clear();recentSelection=null;recentReadHolds.clear();recentStatusView={key:'',ids:[]};recentCollapsedProjects.clear();render();
    const closedCalls=[];nativeInvoke=async(command,args)=>{if(command==='open_chat')closedCalls.push(args.threadId);return null;};
    await click(qs('.project-structure [data-action="toggle-project-section"][data-kind="project"]'));hiddenTargets=[];
    await click(qs('.project-recent-list [data-chat="Closed-B"]'));
    check(state.projectsCollapsed&&qs('.project-structure').classList.contains('section-collapsed')&&!qs('.project-structure .tree')&&closedCalls.join(',')==='Closed-B'&&qs('.project-recent-list [data-chat="Closed-B"]').classList.contains('selected'),'linked dynamic click opens Codex and highlights B without reopening closed Projects: '+layout+'/'+mode);
    check(layout==='inline'?!qs('.project-chat-structure')&&!qs('.inline-project-chats'):qs('.project-chat-structure [data-chat="Closed-B"].selected')?.getBoundingClientRect().height>0,'closed inline P/C stays hidden while a visible independent Chats still follows');
    check(!qs('[data-action="toggle-project-recent-link"]')&&state.projectRecentLinked&&state.projectsCollapsed,'always-on linking preserves the closed panel');
    await click(qs('.project-recent-list [data-chat="Closed-A"]'));await click(qs('.project-recent-list [data-chat="Closed-B"]'));await chatNavigation.back();
    check(state.projectsCollapsed&&closedCalls.at(-1)==='Closed-A'&&!hiddenTargets.length,'history linking preserves closure and never queues focus/scroll into hidden panels');
    nativeInvoke=async command=>command==='get_chat_activity'?{projects:[],chats:[{...chats[0],codexUnread:false}]}:null;pendingFullRefresh=pendingCatalogRefresh=pendingHistoryRefresh=false;pendingActivityIds.clear();pendingHistoryIds.clear();pendingActivityIds.add('Closed-A');await flushSourceRefresh();
    check(state.projectsCollapsed&&!qs('.project-structure .tree'),'background/read acknowledgement refresh keeps Projects closed');
    await click(qs('.project-structure .section-restore'));check(!state.projectsCollapsed&&!!qs('.project-structure .tree'),'explicit Projects restore still opens the panel');
    await click(qs('.project-structure [data-action="toggle-project-section"][data-kind="project"]'));await click(topSearch());const closedInput=qs('[data-input="main-query"]');closedInput.value='Closed-B';closedInput.dispatchEvent(new Event('input',{bubbles:true}));await click(qs('.search-result[data-id="Closed-B"]'));
    check(!state.projectsCollapsed&&!!qs('.project-structure .tree')&&state.selectedChatId==='Closed-B','explicit search-result navigation can reopen Projects and locate its target');
  }
  queueLinkedFocus=closedQueue;
  nativeInvoke=null;loadNativeSnapshot=selectionLoad;loadSelectedChatMetrics=selectionMetrics;
  // Only the currently highlighted user-opened read row may retain its old S key.
  const holdLoad=loadNativeSnapshot,holdMetrics=loadSelectedChatMetrics;loadNativeSnapshot=async()=>{};loadSelectedChatMetrics=async()=>{};
  for(const mode of ['groups','blocks','flat','hidden'])for(const sort of ['status-asc','custom'])for(const filter of ['all','unread'])for(const ack of ['early','late'])for(const linked of [false,true]){
    projects=[makeProject('Alpha'),makeProject('Beta')];chats=[makeChat('Hold-A','Alpha','',{codexUnread:true,attentionAt:3000,lastUserMessageAt:100,turnId:'a'}),makeChat('Hold-B','Alpha','',{codexUnread:true,attentionAt:2000,lastUserMessageAt:200,turnId:'b'}),makeChat('Hold-C','Alpha','',{working:true,executionStartedAt:1000,lastUserMessageAt:300,turnId:'c'}),makeChat('Hold-D','Alpha','',{lastUserMessageAt:900,turnId:'d'}),makeChat('Hold-E','Beta','',{lastUserMessageAt:800,turnId:'e'})];
    state.recentProjectMode=mode;state.recentProjectColumnVisible=['blocks','flat'].includes(mode);state.recentProjectSort='custom';state.recentProjectOrder=['Beta','Alpha'];state.recentChatSort=sort;state.recentChatOrder=chats.map(c=>c.id);state.recentStatus=filter;state.recentExcludedProjectIds=[];state.recentQuery='';state.chatDays=3;state.projectRecentLinked=linked;recentReadHolds.clear();recentStatusOrder.clear();recentReadViewKey='';recentStatusView={key:'',ids:[]};recentCollapsedProjects.clear();suppressChatOpen=false;render();
    const order=()=>idsNow().filter(id=>id!=='Hold-E'),rawUpdate=async(id,patch)=>{
      const raw={...chats.find(chat=>chat.id===id),...patch};nativeInvoke=async(command)=>command==='get_chat_activity'?{chats:[raw],projects:[]}:null;pendingFullRefresh=pendingCatalogRefresh=pendingHistoryRefresh=false;pendingActivityIds.clear();pendingHistoryIds.clear();pendingActivityIds.add(id);await flushSourceRefresh();
    };
    nativeInvoke=async()=>null;await click(qs('.project-recent-list [data-chat="Hold-A"]'));if(ack==='early')await rawUpdate('Hold-A',{codexUnread:false});
    check(order()[0]==='Hold-A'&&(ack==='late'||chatRegion(chats[0])==='read'&&qs('[data-status="unread"] .recent-count').textContent.trim()==='1'),'highlighted A keeps its old position while real unread count follows the acknowledgement: '+mode+'/'+sort+'/'+filter+'/'+ack);
    await rawUpdate('Hold-C',filter==='all'?{waitingForInput:true}:{working:false,codexUnread:true});
    check(sort==='custom'?order().indexOf('Hold-A')<order().indexOf('Hold-C'):order()[0]==='Hold-C'&&order()[1]==='Hold-A','other conversation C moves or joins normally while read A keeps its old key: '+mode+'/'+sort+'/'+filter+' '+order());
    nativeInvoke=async()=>null;await click(qs('.project-recent-list [data-chat="Hold-B"]'));
    check(!recentReadHolds.has('Hold-A'),'selecting B releases A in that same click update, before B acknowledgement');
    if(ack==='early')check(sort==='custom'||order().indexOf('Hold-B')<order().indexOf('Hold-A'),'already-read A moves immediately on selecting B');
    else await rawUpdate('Hold-A',{codexUnread:false});
    await rawUpdate('Hold-B',{codexUnread:false});
    check(!recentReadHolds.has('Hold-A')&&recentReadHolds.size===(sort==='custom'?0:1)&&chatRegion(chats.find(c=>c.id==='Hold-B'))==='read','selecting B releases A and keeps at most B as the sole held row');
    check(sort==='custom'||order().indexOf('Hold-B')<order().indexOf('Hold-A'),'released read A sorts by its real state without losing specific-filter membership');
    check(qs('.project-recent-list [data-chat="Hold-B"]').classList.contains('selected')&&!qs('.project-recent-list [data-chat="Hold-A"]').classList.contains('selected'),'late read acknowledgement cannot restore A highlight or its hold');
    const stable=order().join(',');await rawUpdate('Hold-B',{executionMs:12345});await rawUpdate('Hold-B',{executionMs:12345});check(order().join(',')===stable,'duration-only and repeated snapshots do not release retained positions');
    await rawUpdate('Hold-A',{working:true,executionStatus:'inProgress',turnId:'a-new',lastUserMessageAt:1000});
    check(!recentReadHolds.has('Hold-A')&&(sort==='custom'||order().indexOf('Hold-B')<order().indexOf('Hold-A')),'A starting a new request releases its own retained key and sorts normally');
    await rawUpdate('Hold-B',{working:true,executionStatus:'inProgress',turnId:'b-new'});check(!recentReadHolds.has('Hold-B'),'highlighted B starting real new work releases its held position');
    await click(sButton());check(!recentReadHolds.size&&(!recentReadHolds.has('Hold-B')),'changing S clears all temporary keys');
    await click(qs('[data-action="filter-recent-status"][data-status="unread"]'));await click(qs('[data-action="filter-recent-status"][data-status="all"]'));check(!recentReadHolds.size,'changing the status filter recomputes membership and positions');
  }
  nativeInvoke=null;loadNativeSnapshot=holdLoad;loadSelectedChatMetrics=holdMetrics;recentReadHolds.clear();
  // Scalar source updates and status changes must not regenerate unrelated structures.
  projects=[makeProject('PerfA',['PerfFolder'],{codexPinned:true}),makeProject('PerfB',['Other'])];
  chats=[makeChat('Perf-live','PerfA','Inner',{working:true,executionStatus:'inProgress',turnId:'perf-turn'}),makeChat('Perf-static','PerfB')];
  state.projectId='PerfA';state.projectChatLayout='inline';state.openProjectId='PerfA';state.openProjectBranch='PerfFolder';state.openPinnedProjectIds=new Set(['PerfA']);state.openFolders=new Set(['PerfFolder','Other',AUTO_PROJECT_PIN_KEY]);state.localProjectFolders=new Set(['PerfFolder','Other']);state.localChatFolders=new Set([chatFolderKey('PerfA','Inner')]);state.openChatFolders=new Set([chatFolderKey('PerfA','Inner')]);state.openPinnedChatFolders=new Set(state.openChatFolders);state.recentStatus='all';state.recentExcludedProjectIds=[];state.recentChatSort='status-asc';state.recentProjectMode='groups';state.selectedChatIds.clear();state.selectedChatId='Perf-live';state.mainSearchOpen=false;render();
  const perfTree=projectTree,perfList=projectChatList,perfRecent=projectRecentPanel,perfFit=fitRecentHeader;
  let treeCalls=0,listCalls=0,recentCalls=0,fitCalls=0;
  projectTree=(...args)=>{treeCalls++;return perfTree(...args);};projectChatList=(...args)=>{listCalls++;return perfList(...args);};projectRecentPanel=(...args)=>{recentCalls++;return perfRecent(...args);};fitRecentHeader=(...args)=>{fitCalls++;return perfFit(...args);};
  const staticRow=qs('.project-row[data-project="PerfB"]'),liveRows=all('.project-chat-list [data-chat="Perf-live"]'),treeScroll=qs('.project-structure .tree');treeScroll.scrollTop=10;
  let live=chats[0],before={...live};live.executionMs+=100;live.generation={phase:'output',asOf:Date.now()};refreshSourceChatViews([{before,chat:live}]);
  check(treeCalls===0&&listCalls===0&&recentCalls===0&&fitCalls===0,'time and speed-only source values generate no pane, tree, list or header measurement');
  before={...live};live.working=false;live.executionStatus='completed';live.codexUnread=true;refreshSourceChatViews([{before,chat:live}]);
  check(treeCalls===0&&listCalls===0&&recentCalls===1&&fitCalls===0,'status-only source update generates dynamic results but neither structural lists nor toolbar measurements');
  check(qs('.project-row[data-project="PerfB"]')===staticRow&&liveRows.every(row=>row.isConnected)&&all('.project-chat-list [data-chat="Perf-live"]').every(row=>row.querySelector('.structure-work-status .attention')),'status patch retains structural nodes and updates normal/PIN chat copies');
  check(all('.project-row[data-project="PerfA"]').every(row=>row.querySelector('.project-count-badge.unread'))&&qs('[data-drag-folder="PerfFolder"] .project-count-badge.unread'),'status counts update project copies and folded-capable ancestor headers');
  const inputSearch=qs('[data-action="toggle-main-search"]');await click(inputSearch);const retainedInput=qs('[data-input="main-query"]');retainedInput.value='Perf';retainedInput.focus();retainedInput.setSelectionRange(1,4,'backward');state.mainSearchQuery='Perf';render(true,['.main-search-results']);
  check(document.activeElement===retainedInput&&retainedInput.selectionStart===1&&retainedInput.selectionEnd===4&&retainedInput.selectionDirection==='backward'&&qs('.project-structure .tree')===treeScroll,'scoped result updates retain focus, full selection direction and unrelated scroll container');
  projectTree=perfTree;projectChatList=perfList;projectRecentPanel=perfRecent;fitRecentHeader=perfFit;state.mainSearchOpen=false;state.mainSearchQuery='';
  for(const width of [320,650])for(const mode of ['groups','blocks','flat','hidden']){
    document.defaultView.frameElement.style.width=width+'px';state.recentProjectMode=mode;state.projectRecentTimeWidth=42;state.projectRecentProjectWidth=60;state.showDateBars=false;render();
    const first=()=>qs('.project-recent-list .chat-row'),titleLeft=()=>first().querySelector('.chat-title').getBoundingClientRect().left,withoutBar=titleLeft(),projectLeft=first().querySelector('.global-chat-project')?.getBoundingClientRect().left;
    state.showDateBars=true;render(true);const row=first(),bar=row.querySelector('.chat-status-bar'),project=row.querySelector('.global-chat-project');
    check(bar.parentElement.matches('.chat-title-line')&&bar.nextElementSibling.matches('.chat-star-button'),'date stripe is inside the title group immediately before Star: '+mode+'/'+width);
    check(Math.abs(titleLeft()-withoutBar-(row.classList.contains('recent-tree-row')?4:5))<1&&(!project||Math.abs(project.getBoundingClientRect().left-projectLeft)<1),'date stripe adds only its own track and gap, leaving project column fixed: '+mode+'/'+width);
    const projectHandle=qs('[data-resize="project-recent-project"]');
    check(!qs('[data-resize="project-recent-time"]'),'time width is automatic in every mode');
    if(project)check(Math.abs(cx(projectHandle)-(project.getBoundingClientRect().right+row.querySelector('.chat-title-line').getBoundingClientRect().left)/2)<1,'project drag handle sits between project and conversation line');
    else check(getComputedStyle(projectHandle).display==='none','hidden project mode has no project drag handle');
    check(!qs('.recent-project-heading .chat-status-bar'),'project group heading never gains a chat stripe');
    state.showDateBars=false;render(true);check(!first().querySelector('.chat-status-bar')&&Math.abs(titleLeft()-withoutBar)<1,'turning stripes off returns the complete title width: '+mode+'/'+width);
  }
  state.projectRecentTimeWidth=state.projectRecentProjectWidth=0;
  const previousMetricsView=metricsView,dateLabel=document.createElement('span');dateLabel.setAttribute('data-metrics-last-activity','');document.body.append(dateLabel);
  metricsView={threadId:'date-current',data:{threadId:'date-current',lastActivityAt:100},parents:[{threadId:'date-parent',data:{threadId:'date-parent',lastActivityAt:50}}]};
  updateMetricsActivityDates([['date-current',200],['date-parent',150],['other',999]]);
  check(metricsView.data.lastActivityAt===200&&metricsView.parents[0].data.lastActivityAt===150&&dateLabel.textContent===metricsTime(200),'detail activity date patches current and cached parent views without rereading metrics');
  updateMetricsActivityDates([['date-current',180]]);check(metricsView.data.lastActivityAt===200,'late old activity notifications cannot roll the detail date backward');
  metricsView=previousMetricsView;dateLabel.remove();
  const layoutRecentPanel=projectRecentPanel,layoutRecentNode=qs('.project-recent-panel');let layoutRecentCalls=0;
  projectRecentPanel=(...args)=>{layoutRecentCalls++;return layoutRecentPanel(...args);};
  await click(qs('[data-action="toggle-project-chat-layout"]'));await click(qs('[data-action="toggle-project-chat-layout"]'));
  check(layoutRecentCalls===0&&qs('.project-recent-panel')===layoutRecentNode,'layout switches update structural panels without regenerating the unchanged dynamic panel');projectRecentPanel=layoutRecentPanel;
  const focusRaf=requestAnimationFrame;
  for(const focusLayout of ['inline','separate']){
    projects=[makeProject('FocusA',['Focus'],{codexPinned:true}),makeProject('FocusB',['Focus'],{codexPinned:true})];chats=[makeChat('focus-a','FocusA'),makeChat('focus-b','FocusB')];
    Object.assign(state,{projectId:'FocusA',selectedChatId:'focus-a',selectedChatFolder:'',selectedProjectFolder:'',projectChatLayout:focusLayout,openProjectId:'FocusA',openProjectBranch:'Focus',projectTreeLocation:{id:'FocusA',branch:'Focus',entry:'normal'},mainSearchOpen:false,recentExcludedProjectIds:[],recentStatus:'all'});state.selectedChatIds.clear();state.selectedProjectIds.clear();state.openFolders=new Set(['Focus',AUTO_PROJECT_PIN_KEY]);state.openPinnedProjectIds=new Set();state.localProjectFolders=new Set(['Focus']);recentSelection=null;pendingLinkedFocus=[];render();
    const frames=[],scrolled=[],focused=[];requestAnimationFrame=callback=>{frames.push(callback);return frames.length;};
    const projectSelector='.project-structure',chatSelector=focusLayout==='inline'?'.project-node[data-project-entry="normal"] .project-chat-list':'.project-chat-structure';
    const instrument=(id,kind)=>{const candidates=all((kind==='project'?projectSelector:chatSelector)+' [data-'+kind+'="'+id+'"]'),element=candidates.find(row=>row.classList.contains('selected'))||candidates[0],area=element.closest('.scroll').getBoundingClientRect();element.getBoundingClientRect=()=>({...area,top:area.bottom+20,bottom:area.bottom+40});element.scrollIntoView=()=>scrolled.push(id);const realFocus=element.focus.bind(element);element.focus=options=>{focused.push(id);realFocus(options);};};
    instrument('FocusA','project');instrument('focus-a','chat');queueLinkedFocus(projectSelector,'project','FocusA');queueLinkedFocus(chatSelector,'chat','focus-a');render(true,[]);while(frames.length)frames.shift()();
    check(scrolled.join(',')===(focusLayout==='inline'?'focus-a':'FocusA,focus-a'),'linked navigation scrolls once per viewport, preferring the concrete chat in a shared tree: '+focusLayout);
    scrolled.length=focused.length=0;queueLinkedFocus(projectSelector,'project','FocusA');queueLinkedFocus(chatSelector,'chat','focus-a');render(true,[]);
    state.projectId='FocusB';state.selectedChatId='focus-b';state.openProjectId='FocusB';queueLinkedFocus(projectSelector,'project','FocusB');queueLinkedFocus(chatSelector,'chat','focus-b');render(true,['.project-structure','.project-chat-structure']);instrument('FocusB','project');instrument('focus-b','chat');
    frames.shift()();check(!focused.length&&!scrolled.length,'an older queued navigation cannot scroll/focus after a new target wins');while(frames.length)frames.shift()();check(focused.at(-1)==='focus-b'&&!pendingLinkedFocus.length,'the latest queued target remains navigable without reviving the old target');
    queueLinkedFocus(chatSelector,'chat','focus-b');render(true,[]);frames.shift()();const duringDrag=frames.shift(),beforeDragFocus=focused.length,beforeDragScroll=scrolled.length;draggedChatIds=['focus-b'];duringDrag();draggedChatIds=[];check(focused.length===beforeDragFocus&&scrolled.length===beforeDragScroll,'deferred positioning yields to a newly started drag');
    queueLinkedFocus(chatSelector,'chat','focus-b');render(true,[]);frames.shift()();const afterTab=frames.shift(),tabTarget=qs('[data-action="toggle-recent-chat-sort"]');tabTarget.focus();afterTab();check(document.activeElement===tabTarget,'deferred positioning does not steal a newer keyboard focus on a toolbar button');
    queueLinkedFocus(chatSelector,'chat','focus-b');render(true,[]);frames.shift()();const navigation=frames.shift();await click(qs('[data-action="toggle-main-search"]'));while(frames.length)frames.shift()();const input=qs('[data-input="main-query"]');input.focus();navigation();check(document.activeElement===input,'deferred linked focus never steals a newly opened search input');
    requestAnimationFrame=focusRaf;state.mainSearchOpen=false;pendingLinkedFocus=[];render(true);
  }
  const fastLoad=loadNativeSnapshot,fastMetrics=loadSelectedChatMetrics,fastNative=nativeInvoke,fastTree=projectTree,fastList=projectChatList;
  loadNativeSnapshot=async()=>{};loadSelectedChatMetrics=async()=>{};nativeInvoke=async()=>null;
  state.projectChatLayout='inline';state.projectId='FocusA';state.selectedChatId='focus-a';state.openProjectId='FocusA';state.openProjectBranch='Focus';state.projectRecentLinked=true;byProject('FocusB').codexPinned=true;state.openFolders.add(AUTO_PROJECT_PIN_KEY);state.openPinnedProjectIds.add('FocusB');render();let fastTrees=0,fastPins=0;
  projectTree=(...args)=>{fastTrees++;return fastTree(...args);};projectChatList=(...args)=>{if(args[1]==='pin')fastPins++;return fastList(...args);};await click(qs('.project-recent-list [data-chat="focus-b"]'));
  check(fastTrees===0&&fastPins===0&&state.selectedChatId==='focus-b'&&!!qs('.project-node[data-project-entry="normal"][data-project-node="FocusB"] .chat-row.selected'),'linked click reuses the visible project tree and the unchanged open PIN copy');
  projectTree=fastTree;projectChatList=fastList;loadNativeSnapshot=fastLoad;loadSelectedChatMetrics=fastMetrics;nativeInvoke=fastNative;
  const hoverStatus=updateStatusChat;let hoverUpdates=0;updateStatusChat=(...args)=>{hoverUpdates++;return hoverStatus(...args);};hoveredChatId='';
  const hoverRow=qs('.project-recent-list .chat-row'),hoverTitle=hoverRow.querySelector('.chat-title'),hoverLead=hoverRow.querySelector('.chat-work-cell');
  hoverTitle.dispatchEvent(new PointerEvent('pointerover',{bubbles:true,relatedTarget:null}));
  hoverTitle.dispatchEvent(new PointerEvent('pointerout',{bubbles:true,relatedTarget:hoverLead}));hoverLead.dispatchEvent(new PointerEvent('pointerover',{bubbles:true,relatedTarget:hoverTitle}));
  check(hoverUpdates===1&&hoveredChatId===hoverRow.dataset.chat,'moving inside one unchanged logical chat hover updates the footer once');
  hoverLead.dispatchEvent(new PointerEvent('pointerout',{bubbles:true,relatedTarget:document.body}));check(hoverUpdates===2&&hoveredChatId==='','genuine row exit still restores the selected footer');updateStatusChat=hoverStatus;
  const batchRead=readChatMetrics,batchStatus=updateStatusChat,batchRaf=requestAnimationFrame,batchFrames=[];let batchCalls=0;
  chats=[0,1,2].map(index=>makeChat('metric-batch-'+index,'Batch','',{working:true,executionStatus:'inProgress',turnId:'batch-turn-'+index}));state.selectedChatId='';hoveredChatId='';runningMetricsKeys.clear();
  readChatMetrics=async id=>({threadId:id,turns:[],activities:[]});updateStatusChat=(...args)=>{batchCalls++;return batchStatus(...args);};requestAnimationFrame=callback=>{batchFrames.push(callback);return batchFrames.length;};
  await refreshRunningChatMetrics();check(batchCalls===0&&batchFrames.length===1,'parallel metrics settlements merge into one footer frame');batchFrames.shift()();check(batchCalls===1,'the merged footer update uses all completed metrics');
  readChatMetrics=batchRead;updateStatusChat=batchStatus;requestAnimationFrame=batchRaf;
  // Natural-day expiry must outrank both point-read holds and specific-filter retained membership.
  const naturalSaved={state:{...state},projects,chats,Date,setTimeout,clearTimeout,calendarDay,invoke:nativeInvoke,load:loadNativeSnapshot,metrics:loadSelectedChatMetrics,hidden:Object.getOwnPropertyDescriptor(document,'hidden')};
  let naturalNow=new Date(2026,10,29,12).getTime(),naturalHidden=false,naturalTimerId=0;const naturalTimers=new Map();
  Date=class extends naturalSaved.Date{constructor(...args){super(...(args.length?args:[naturalNow]));}static now(){return naturalNow;}};
  setTimeout=(callback,ms)=>{const id=++naturalTimerId;naturalTimers.set(id,{callback,ms});return id;};clearTimeout=id=>naturalTimers.delete(id);
  Object.defineProperty(document,'hidden',{configurable:true,get:()=>naturalHidden});loadNativeSnapshot=async()=>{};loadSelectedChatMetrics=async()=>{};
  try{
    for(const mode of ['groups','blocks','flat','hidden'])for(const filter of ['all','unread']){
      naturalNow=new Date(2026,10,29,12).getTime();naturalHidden=false;naturalTimers.clear();calendarDateTimer=0;calendarDay=null;
      projects=[makeProject('CalendarA'),makeProject('CalendarB')];
      const calendarChat=(id,projectId,at)=>makeChat(id,projectId,'',{lastActivityAt:at,timelineAt:at,dayOffset:activityDayOffset(at),codexUnread:true});
      chats=[calendarChat('Calendar-auto','CalendarA',new Date(2026,10,27).getTime()),calendarChat('Calendar-manual','CalendarA',new Date(2026,10,27).getTime()),calendarChat('Calendar-today','CalendarB',new Date(2026,10,29,23).getTime()),calendarChat('Calendar-old','CalendarB',new Date(2026,10,26,23,59).getTime()),calendarChat('Calendar-future-auto','CalendarB',new Date(2026,10,30).getTime()),calendarChat('Calendar-future-manual','CalendarA',new Date(2026,11,8).getTime()),calendarChat('Calendar-future-excluded','CalendarA',new Date(2026,11,8).getTime()),{...calendarChat('Calendar-future-archived','CalendarA',new Date(2026,11,8).getTime()),sourceArchived:true}];
      Object.assign(state,{projectId:'CalendarA',projectChatLayout:'inline',openProjectId:'CalendarA',openProjectBranch:AUTO_PROJECT_FOLDER_KEY,projectRecentLinked:false,recentProjectMode:mode,recentExcludedProjectIds:[],recentQuery:'',recentChatSort:'status-asc',recentProjectSort:'custom',recentProjectOrder:['CalendarA','CalendarB'],recentStatus:filter,chatDays:3,recentIncludedChatIds:new Set(['Calendar-manual','Calendar-future-manual','Calendar-future-excluded','Calendar-future-archived']),recentExcludedChatIds:new Set(['Calendar-future-excluded']),mainSearchOpen:false});recentReadHolds.clear();recentStatusView={key:'',ids:[]};recentCollapsedProjects.clear();render();
      check(idsNow().length===4&&!idsNow().includes('Calendar-old')&&!idsNow().includes('Calendar-future-auto')&&!idsNow().includes('Calendar-future-excluded')&&!idsNow().includes('Calendar-future-archived'),'3 D respects both local-day bounds and preserves only eligible manual exceptions: '+mode+'/'+filter);
      check(qs('[data-status="all"] .recent-count').textContent.trim()==='4'&&qs('[data-status="unread"] .recent-count').textContent.trim()==='4','3 D counts exclude future automatic rows');
      state.chatDays=1;render(true,['.project-recent-panel']);check(idsNow().length===3&&idsNow().includes('Calendar-today')&&!idsNow().includes('Calendar-future-auto')&&qs('[data-status="all"] .recent-count').textContent.trim()==='3','1 D includes later today and manual entries, not tomorrow, with matching counts');state.chatDays=3;render(true,['.project-recent-panel']);
      nativeInvoke=async()=>null;await click(qs('.project-recent-list [data-chat="Calendar-auto"]'));const before={...chats[0]};chats[0].codexUnread=false;refreshSourceChatViews([{before,chat:chats[0]}]);
      check(idsNow().includes('Calendar-auto')&&recentReadHolds.has('Calendar-auto'),'actual click and read confirmation retain the row before midnight');
      nativeInvoke=null;naturalNow=new Date(2026,10,30,0,0,0,20).getTime();const midnight=naturalTimers.get(calendarDateTimer);check(!!midnight,'one midnight callback exists');
      if(mode==='groups'&&filter==='all'){resizeSession={handle:qs('[data-resize="project-recent-project"]')};midnight.callback();check(idsNow().includes('Calendar-auto')&&calendarDateTimer===0,'midnight waits for the active column resize without polling');endResize();}
      else if(mode==='groups'&&filter==='unread'){draggedRecentProject='CalendarA';midnight.callback();check(idsNow().includes('Calendar-auto')&&calendarDateTimer===0,'midnight keeps an active drag attached without retry polling');endDrag();}
      else midnight.callback();
      check(idsNow().sort().join(',')===['Calendar-manual','Calendar-today','Calendar-future-auto','Calendar-future-manual'].sort().join(',')&&!recentReadHolds.has('Calendar-auto')&&!recentStatusView.ids.includes('Calendar-auto'),'midnight evicts stale held rows and admits a formerly future day only after it becomes today: '+mode+'/'+filter);
      check(qs('[data-status="all"] .recent-count').textContent.trim()==='4'&&qs('[data-status="unread"] .recent-count').textContent.trim()==='4','midnight updates total and live status counts');
      if(mode==='groups')check(heading('CalendarA').querySelector('.count').textContent==='2'&&heading('CalendarB').querySelector('.count').textContent==='2','project group counts match remaining automatic/manual rows');
      naturalNow=new Date(2026,10,29,12).getTime();refreshRecentWindow();check(!idsNow().includes('Calendar-future-auto')&&qs('[data-status="all"] .recent-count').textContent.trim()==='4'&&qs('[data-status="unread"] .recent-count').textContent.trim()==='3','clock rollback removes future automatic rows and recomputes real counts');naturalNow=new Date(2026,10,30,0,0,0,20).getTime();refreshRecentWindow();
      naturalHidden=true;document.dispatchEvent(new document.defaultView.Event('visibilitychange'));naturalNow=new Date(2026,11,5,12).getTime();naturalHidden=false;document.dispatchEvent(new document.defaultView.Event('visibilitychange'));
      check(idsNow().sort().join(',')===['Calendar-manual','Calendar-future-manual'].sort().join(',')&&qs('[data-status="all"] .recent-count').textContent.trim()==='2','showing after sleeping/hidden midnights keeps eligible manual exceptions and synchronizes counts');
    }
  }finally{
    Date=naturalSaved.Date;setTimeout=naturalSaved.setTimeout;clearTimeout=naturalSaved.clearTimeout;calendarDateTimer=0;calendarDay=naturalSaved.calendarDay;nativeInvoke=naturalSaved.invoke;loadNativeSnapshot=naturalSaved.load;loadSelectedChatMetrics=naturalSaved.metrics;Object.assign(state,naturalSaved.state);projects=naturalSaved.projects;chats=naturalSaved.chats;if(naturalSaved.hidden)Object.defineProperty(document,'hidden',naturalSaved.hidden);else delete document.hidden;render();
  }
  // A late history receipt must not replace a newer explicit conversation selection.
  const navSaved={invoke:nativeInvoke,load:loadNativeSnapshot,metrics:loadSelectedChatMetrics};
  const selectedDynamicId=()=>all('.project-recent-list .chat-row.selected').map(row=>row.dataset.chat).join(',');
  const checkSelectedTitle=id=>check(selectedDynamicId()===id&&all('.project-recent-list .chat-row').every(row=>row.getAttribute('aria-selected')===String(row.dataset.chat===id))&&qs('.project-recent-list [data-chat="'+id+'"] .chat-title').textContent===chats.find(chat=>chat.id===id).title,'selected class, aria-selected, data-chat and the actual title agree: '+id);
  try{for(const sort of ['status-asc','custom'])for(const layout of ['inline','separate'])for(const linked of [true,false])for(const direction of ['back','forward']){
    projects=[makeProject('HistoryHome'),makeProject('HistoryOther')];chats=[makeChat('History-A','HistoryHome'),makeChat('History-B','HistoryOther'),makeChat('History-C','HistoryHome')];
    Object.assign(state,{projectId:'HistoryHome',projectChatLayout:layout,openProjectId:'HistoryHome',openProjectBranch:AUTO_PROJECT_FOLDER_KEY,selectedChatId:'History-C',selectedChatFolder:'',selectedProjectFolder:'',projectRecentLinked:linked,recentProjectMode:layout==='inline'?'flat':'groups',recentExcludedProjectIds:[],recentStatus:'all',recentChatSort:sort,recentChatOrder:['History-C','History-B','History-A'],showRecentPinned:false,chatDays:3});state.selectedChatIds.clear();state.selectedProjectIds.clear();state.recentIncludedChatIds.clear();state.recentExcludedChatIds.clear();recentSelection=null;recentStatusView={key:'',ids:[]};recentCollapsedProjects.clear();loadNativeSnapshot=async()=>{};loadSelectedChatMetrics=async()=>{};
    let release,delayed=false;nativeInvoke=async(command,args)=>command==='open_chat'&&delayed&&args.threadId==='History-B'?new Promise(resolve=>{release=resolve;}):null;
    for(const id of ['History-A','History-B','History-C'])await chatNavigation.open(id);if(direction==='forward'){await chatNavigation.back();await chatNavigation.back();}render();const originalSelection=state.selectedChatId,originalProject=state.projectId,originalOpen=state.openProjectId;pendingLinkedFocus=[];delayed=true;const oldNavigation=chatNavigation[direction]();check(typeof release==='function','history request reached the delayed native call');await click(qs('.project-recent-list [data-chat="History-A"]'));release(null);await oldNavigation;for(let n=0;n<32;n++)await Promise.resolve();
    check(state.selectedChatId===(linked?'History-A':originalSelection)&&state.projectId===originalProject&&(!linked?state.openProjectId===originalOpen:true)&&!pendingLinkedFocus.some(item=>JSON.stringify(item).includes('History-B')),'late history receipt preserves the newer selection and schedules no obsolete linked target: '+sort+'/'+layout+'/'+linked+'/'+direction);checkSelectedTitle('History-A');
    const moving=chats.find(chat=>chat.id==='History-C'),previous={...moving};moving.waitingForInput=true;refreshSourceChatViews([{before:previous,chat:moving}]);if(sort==='custom'){state.recentChatOrder.reverse();render(true,['.project-recent-panel']);}checkSelectedTitle('History-A');
    delayed=false;await chatNavigation.open('History-C');await chatNavigation.back();check(state.selectedChatId==='History-A','normal history navigation still selects its target after the stale request');
  }}finally{nativeInvoke=navSaved.invoke;loadNativeSnapshot=navSaved.load;loadSelectedChatMetrics=navSaved.metrics;}
  // Only a direct creation receipt can associate a new row with this particular request.
  const createSaved={invoke:nativeInvoke,load:loadNativeSnapshot,metrics:loadSelectedChatMetrics};
  try{for(const sort of ['status-asc','custom'])for(const linked of [true,false])for(const scenario of ['confirmed','unconfirmed','change-before-receipt','change-before-catalog']){
    const now=Date.now(),raw=id=>({id,title:id+' correct title',projectId:'CreateHome',createdAt:now,updatedAt:now,lastActivityAt:now,lastInputAt:now,lastUserMessageAt:now,activityAt:now,codexUnread:false,working:false,archived:false,executionStatus:'completed',activitySynced:true});let rows=[raw('Create-A'),raw('Create-C')],creationRelease;
    Object.assign(state,{projectChatLayout:'inline',projectId:'CreateHome',openProjectId:'CreateHome',openProjectBranch:AUTO_PROJECT_FOLDER_KEY,projectRecentLinked:linked,recentProjectMode:'flat',recentExcludedProjectIds:[],recentStatus:'all',recentChatSort:sort,recentChatOrder:['Create-C','Create-A'],recentQuery:'',showRecentPinned:false,chatDays:3,projectsCollapsed:false,projectChatsCollapsed:false,selectedChatFolder:'',selectedProjectFolder:'',mainSearchOpen:false});state.selectedChatIds.clear();state.selectedProjectIds.clear();state.recentIncludedChatIds.clear();state.recentExcludedChatIds.clear();recentSelection=null;recentStatusView={key:'',ids:[]};catalogObservedAt=null;catalogChatIds.clear();nativeLoaded=false;nativeSourceSignature='';pendingNewChat=null;loadSelectedChatMetrics=async()=>{};loadNativeSnapshot=createSaved.load;
    nativeInvoke=async(command,args)=>{if(command==='new_chat')return new Promise(resolve=>{creationRelease=resolve;});if(command==='get_catalog_snapshot'||command==='get_snapshot')return {state:'Ready',projects:[{id:'CreateHome',name:'CreateHome',path:'D:/CreateHome',pathValid:true,count:rows.length}],chats:rows.map(row=>({...row})),activityPending:[]};if(command==='get_folder_layout')return {projects:{},chats:{}};if(command==='get_chat_activity')return {projects:[],chats:[]};return null;};
    await loadNativeSnapshot();state.selectedChatId='Create-A';render();const creating=requestNewChat(byProject('CreateHome'));check(typeof creationRelease==='function','new-chat request awaits its own native result');
    if(scenario==='change-before-receipt')await click(qs('.project-recent-list [data-chat="Create-C"]'));
    creationRelease(scenario==='unconfirmed'?null:{threadId:'Create-B'});await creating;
    if(scenario!=='change-before-receipt')checkSelectedTitle('Create-A');
    rows.unshift(raw('Unrelated-newest'));await loadNativeSnapshot();check(!selectedDynamicId().includes('Unrelated-newest'),'unrelated same-project/newest catalog rows are never guessed as this creation');
    if(scenario==='change-before-catalog')await click(qs('.project-recent-list [data-chat="Create-C"]'));
    rows.push(raw('Create-B'));await loadNativeSnapshot();
    const expected=scenario==='confirmed'?'Create-B':scenario==='unconfirmed'?'Create-A':'Create-C';checkSelectedTitle(expected);
    check(state.selectedChatId===(linked?expected:'Create-A')&&(!pendingNewChat||scenario==='unconfirmed'),'creation confirmation obeys the latest explicit selection and link-off browsing position: '+sort+'/'+linked+'/'+scenario);
    const moved=chats.find(chat=>chat.id==='Create-B'),previous={...moved};moved.waitingForInput=true;refreshSourceChatViews([{before:previous,chat:moved}]);if(sort==='custom'){state.recentChatOrder.reverse();render(true,['.project-recent-panel']);}checkSelectedTitle(expected);
  }}finally{nativeInvoke=createSaved.invoke;loadNativeSnapshot=createSaved.load;loadSelectedChatMetrics=createSaved.metrics;pendingNewChat=null;}
  // Defaults, real creation evidence and complete Pin order use the production catalog path.
  const defaultSaved={Date,invoke:nativeInvoke,metrics:loadSelectedChatMetrics,mcp:codexMcpEnabled};
  let defaultNow=Date.now();Date=class extends defaultSaved.Date{static now(){return defaultNow;}};loadSelectedChatMetrics=async()=>{};codexMcpEnabled=true;
  const uuidAt=at=>{const hex=at.toString(16).padStart(12,'0');return `${hex.slice(0,8)}-${hex.slice(8)}-7000-8000-000000000001`;};
  const dragRecent=(id,targetId,after=true,pins=false)=>{
    const area=pins?'.recent-pinned-items ':'.recent-regular-list ';
    const source=qs(area+'[data-chat="'+id+'"]'),target=qs(area+'[data-chat="'+targetId+'"]'),box=target.getBoundingClientRect(),y=after?box.bottom-1:box.top+1;
    fire(source,'pointerdown',{button:0,clientX:20,clientY:source.getBoundingClientRect().top+2});fire(source,'dragstart',{dataTransfer:transfer});check(!!draggedCustomChat,'manual conversation drag starts');fire(target,'dragover',{dataTransfer:transfer,clientX:20,clientY:y});fire(target,'drop',{dataTransfer:transfer,clientX:20,clientY:y});fire(source,'dragend',{dataTransfer:transfer});suppressChatOpen=false;
  };
  try{for(const layout of ['inline','separate'])for(const mode of ['groups','blocks','flat','hidden']){
    const base=Math.floor(defaultSaved.Date.now()/1000)*1000+500;defaultNow=base;
    const a=uuidAt(base-6000),b=uuidAt(base-5000),pin=uuidAt(base-4000),fresh=uuidAt(base+100),old=uuidAt(base-100),next=uuidAt(base+300);
    const raw=(id,projectId,born,pinned=false)=>({id,title:'Test '+id,projectId,createdAt:Math.floor(born/1000)*1000,updatedAt:base,lastUserMessageAt:base,lastInputAt:base,lastActivityAt:base,activityAt:base,codexPinned:pinned,codexUnread:false,working:false,waitingForInput:false,archived:false,executionStatus:'completed',activitySynced:true});
    let rows=[raw(b,'DefaultBeta',base-5000),raw(a,'DefaultAlpha',base-6000),raw(pin,'DefaultAlpha',base-4000,true)],activity=[];
    const outer=chatFolderKey('DefaultAlpha','Outer'),inner=chatFolderKey('DefaultAlpha','Outer/Inner'),pinKey=autoChatPinKey('DefaultAlpha');
    const folderData={localProjectFolders:[],localChatFolders:[outer,inner],projects:{},chats:{[pin]:{folder:'Outer/Inner'}}};folderPreferences={...folderData};
    Object.assign(state,{projectChatLayout:layout,projectId:'DefaultAlpha',selectedChatId:'',selectedChatFolder:'',selectedProjectFolder:'',projectsCollapsed:false,projectChatsCollapsed:false,projectArchiveOpen:false,mainSearchOpen:false,mainSearchQuery:'',projectRecentLinked:false,recentProjectMode:mode,recentProjectColumnVisible:['flat','blocks'].includes(mode),recentProjectSort:'custom',recentProjectOrder:['DefaultBeta','DefaultAlpha'],recentChatSort:'custom',recentChatOrder:[],recentPinnedChatOrder:[],showRecentPinned:true,recentStatus:'all',recentExcludedProjectIds:[],recentQuery:'',chatDays:3,openProjectId:'DefaultAlpha',openProjectBranch:AUTO_PROJECT_FOLDER_KEY,projectRecentHeight:350});
    state.recentCatalogThrough=0;state.openFolders=new Set([AUTO_PROJECT_FOLDER_KEY,AUTO_PROJECT_PIN_KEY]);state.openChatFolders=new Set();state.openPinnedChatFolders=new Set();state.openPinnedProjectIds=new Set(['DefaultAlpha']);state.localProjectFolders=new Set();state.localChatFolders=new Set([outer,inner]);state.selectedChatIds.clear();state.selectedProjectIds.clear();state.recentIncludedChatIds.clear();state.recentExcludedChatIds.clear();recentSelection=null;recentReadHolds.clear();recentStatusOrder.clear();recentCollapsedProjects.clear();recentStatusView={key:'',ids:[]};nativeLoaded=false;nativeSourceSignature='';catalogObservedAt=null;catalogChatIds.clear();
    nativeInvoke=async(command,args)=>{
      if(command==='get_folder_layout')return folderData;
      if(command==='get_catalog_snapshot'||command==='get_snapshot')return {state:'Ready',projects:[{id:'DefaultAlpha',name:'DefaultAlpha',path:'D:/Alpha',pathValid:true,codexPinned:true,count:rows.filter(row=>row.projectId==='DefaultAlpha').length},{id:'DefaultBeta',name:'DefaultBeta',path:'D:/Beta',pathValid:true,count:rows.filter(row=>row.projectId==='DefaultBeta').length}],chats:rows.map(row=>({...row})),activityPending:[]};
      if(command==='get_chat_activity')return {projects:[],chats:activity};
      if(command==='run_codex_action'){rows=rows.map(row=>row.id===args.threadId?{...row,codexPinned:args.enabled}:row);return null;}
      return null;
    };
    const load=async()=>{pendingFullRefresh=pendingCatalogRefresh=pendingHistoryRefresh=false;pendingActivityIds.clear();pendingHistoryIds.clear();await loadNativeSnapshot();};await load();
    check(!state.openChatFolders.size&&!state.openPinnedChatFolders.size&&state.recentChatOrder.join(',')===[b,a,pin].join(','),'cold catalog leaves all conversation folders/PIN collapsed and does not promote startup rows: '+layout+'/'+mode+' '+JSON.stringify({open:[...state.openChatFolders],pinOpen:[...state.openPinnedChatFolders],order:state.recentChatOrder,expected:[b,a,pin]}));
    check(!qs('.project-chat-list .chat-folder-section[data-pin-folder] .chat-row')&&!qs('.project-chat-list [data-chat-folder-toggle="'+inner+'"]'),'collapsed PIN and parent folders actually hide their children');
    const normalList=()=>layout==='inline'?project('DefaultAlpha').querySelector('.project-chat-list'):qs('.project-chat-structure .project-chat-list');
    await click(normalList().querySelector('[data-action="toggle-chat-folder"][data-folder-key="'+outer+'"]'));await click(normalList().querySelector('[data-action="toggle-chat-folder"][data-folder-key="'+pinKey+'"]'));await load();
    check(state.openChatFolders.has(outer)&&state.openChatFolders.has(pinKey)&&!state.openChatFolders.has(inner)&&!state.openPinnedChatFolders.size,'manual folder/PIN expansion survives a catalog refresh without opening a descendant or duplicate');
    createChatFolder('','Created','DefaultAlpha');check(state.localChatFolders.has(chatFolderKey('DefaultAlpha','Created'))&&!state.openChatFolders.has(chatFolderKey('DefaultAlpha','Created')),'new conversation folders start folded');
    toggleChatStar(chats.find(chat=>chat.id===b));check(!state.openChatFolders.has(autoChatPinKey('DefaultBeta')),'Star does not open PIN / STAR');await runCodexChatAction(chats.find(chat=>chat.id===b),'pin');check(!state.openChatFolders.has(autoChatPinKey('DefaultBeta'))&&state.openChatFolders.has(pinKey),'joining Pin does not open its folder or close another manual folder');await runCodexChatAction(chats.find(chat=>chat.id===b),'pin');
    await click(normalList().querySelector('[data-action="toggle-chat-folder"][data-folder-key="'+pinKey+'"]'));state.openChatFolders.delete(outer);state.openChatFolders.delete(inner);render(true);state.projectRecentLinked=true;await click(qs('.project-recent-list [data-chat="'+pin+'"]'));
    check(state.openChatFolders.has(outer)&&state.openChatFolders.has(inner)&&!state.openChatFolders.has(pinKey)&&!state.openPinnedChatFolders.size,'dynamic linkage expands only the target normal ancestors, not its PIN duplicate');
    const opened=[...state.openChatFolders].join(',');await click(qs('.project-recent-list [data-chat="'+b+'"]'));check([...state.openChatFolders].join(',')===opened,'root conversation linkage adds no conversation-folder expansion');state.projectRecentLinked=false;
    const ordinary=()=>all('.project-recent-list .chat-row:not(.recent-pinned-chat)').map(row=>row.dataset.chat),pinned=()=>all('[data-recent-pin-list] .chat-row').map(row=>row.dataset.chat),before=ordinary();defaultNow=base+200;rows.unshift(raw(fresh,'DefaultAlpha',base+100));await load();
    check(ordinary().filter(id=>id!==fresh).join(',')===before.join(',')&&(['groups','blocks'].includes(mode)?ordinary().filter(id=>chats.find(c=>c.id===id).projectId==='DefaultAlpha')[0]:ordinary()[0])===fresh,'genuine new conversation is first in its own ordinary group while other manual positions and project order remain: '+layout+'/'+mode);
    check(pinned().join(',')===pin&&all('.project-recent-list .chat-row').map(row=>row.dataset.chat)[0]===pin,'ordinary newborn never crosses the separate Pin region');
    dragRecent(fresh,a);const draggedOrder=[...state.recentChatOrder];await load();rows=rows.map(row=>row.id===a?{...row,lastInputAt:defaultNow+1,lastActivityAt:defaultNow+1,working:true,executionStatus:'inProgress'}:row);await load();
    check(state.recentChatOrder.join(',')===draggedOrder.join(',')&&ordinary().indexOf(a)<ordinary().indexOf(fresh),'dragged newborn is not promoted again by duplicate catalog, new input or work');
    rows.unshift(raw(old,'DefaultAlpha',base-100));await load();check(ordinary().indexOf(old)>ordinary().indexOf(fresh),'an unseen old row from before the first catalog, including the same creation second, appends rather than masquerading as new');
    if(mode==='groups')await click(heading('DefaultAlpha'));defaultNow=base+400;rows.unshift(raw(next,'DefaultAlpha',base+300));await load();
    if(mode==='groups'){check(heading('DefaultAlpha').getAttribute('aria-expanded')==='false'&&!group('DefaultAlpha').querySelector('.chat-row'),'new creation updates a folded project group without expanding it');await click(heading('DefaultAlpha'));}
    check(ordinary().filter(id=>chats.find(c=>c.id===id).projectId==='DefaultAlpha')[0]===next,'the next genuine creation enters its own group first');
    state.recentExcludedProjectIds=excludeOtherProjects('DefaultBeta');defaultNow=base+600;const filteredBirth=uuidAt(base+500);rows.unshift(raw(filteredBirth,'DefaultAlpha',base+500));await load();check(!idsNow().includes(filteredBirth),'creation does not bypass an explicit project filter');state.recentExcludedProjectIds=[];render(true,['.project-recent-panel']);const filteredOrder=[...state.recentChatOrder];state.recentExcludedProjectIds=excludeOtherProjects('DefaultBeta');render(true,['.project-recent-panel']);state.recentExcludedProjectIds=[];render(true,['.project-recent-panel']);check(state.recentChatOrder.join(',')===filteredOrder.join(',')&&state.recentProjectOrder.join(',')==='DefaultBeta,DefaultAlpha','filter reentry never re-promotes or reorders a birth and keeps project order');
    await runCodexChatAction(chats.find(chat=>chat.id===b),'pin');await runCodexChatAction(chats.find(chat=>chat.id===old),'pin');
    const organizedPins=['groups','blocks'].includes(mode);
    check(pinned().join(',')===[old,b,pin].join(','),'new Pin enters the top of its independent manual order');
    check(!pinned().includes(a)&&!!qs('.recent-pin-separator')&&[old,b,pin].every(id=>ordinary().includes(id)),'eligible Pins have a copy in both areas');
    const savedProjects=[...state.recentProjectOrder],beforeC=[...state.recentPinnedChatOrder];await click(sButton());
    check(state.recentChatSort==='status-asc'&&all('[data-recent-pin-list] .chat-row').every(row=>row.draggable)&&pinned().join(',')===beforeC.join(','),'C only changes the lower list');
    await click(sButton());dragRecent(b,pin,true,true);
    check(state.recentPinnedChatOrder.join(',')===[old,pin,b].join(',')&&state.recentProjectOrder.join(',')===savedProjects.join(','),'cross-project Pin drag works in every P mode and never edits project order');
    state.recentExcludedProjectIds=excludeOtherProjects('DefaultAlpha');render(true,['.project-recent-panel']);dragRecent(pin,old,false,true);
    check(pinned().join(',')===[pin,old,b].join(','),'a lower project filter never hides a member of the Pin order');
    state.recentExcludedProjectIds=[];render(true,['.project-recent-panel']);
    const pinOrder=[...state.recentPinnedChatOrder],pinnedDisplay=pinned().join(',');await click(sButton());
    for(let index=0;index<4;index++){await click(pButton());check(all('[data-recent-pin-list] .global-chat-project').length===3&&!qs('[data-recent-pin-list] .recent-project-heading'),'P leaves the flat Pin list intact');}
    const manualBefore=[...state.recentChatOrder],olderBirth=uuidAt(base+700),newerBirth=uuidAt(base+800),lateHistory=uuidAt(base-50);
    const sameSortScope=id=>!organizedPins||chats.find(chat=>chat.id===id).projectId==='DefaultAlpha';
    defaultNow=base+900;
    const lateRaw={...raw(lateHistory,'DefaultAlpha',base-50),lastActivityAt:base-50,lastInputAt:base-50};
    rows.unshift(raw(newerBirth,'DefaultAlpha',base+800),raw(olderBirth,'DefaultAlpha',base+700),lateRaw);await load();
    const statusRows=ordinary().filter(sameSortScope);
    check(statusRows.slice(0,3).join(',')===[a,newerBirth,olderBirth].join(',')&&statusRows.at(-1)===lateHistory,'catalog births enter the top of their tier newest first, without promoting late history: '+layout+'/'+mode);
    check(state.recentChatOrder.join(',')===[newerBirth,olderBirth,...manualBefore].join(','),'status mode records births for manual order without moving saved rows');
    await click(sButton());
    check(state.recentChatSort==='custom'&&pinned().join(',')===pinnedDisplay&&ordinary().filter(sameSortScope).slice(0,2).join(',')===[newerBirth,olderBirth].join(','),'returning to manual keeps the births first in scope and preserves Pin order');
    if(layout==='inline'&&mode==='flat'){
      const savedControls=state.allChatsControls,allBirth=uuidAt(base+1100),toggleAll=()=>click(qs('[data-action="toggle-all-chats"]'));
      state.allChatsControls=recentControls({...state,recentChatSort:'status-asc'});await toggleAll();
      defaultNow=base+1200;rows.unshift(raw(allBirth,'DefaultAlpha',base+1100));await load();
      check(state.recentChatSort==='status-asc'&&ordinary().slice(0,2).join(',')===[a,allBirth].join(','),'All Chats uses the same newest-first status tier');
      await toggleAll();state.allChatsControls=savedControls;
      check(state.recentChatSort==='custom'&&ordinary()[0]===allBirth,'creation in All Chats is first when returning to the independently configured manual view');
    }
    state.chatDays=0;defaultNow=base+4*86400000;refreshRecentWindow();check(pinned().length===3&&ordinary().length===rows.length,'0 days includes old conversations in the two independent areas');
    state.pinnedChatDays=1;render(true,['.project-recent-panel']);check(!pinned().length&&qs('.recent-pin-heading .count').textContent==='0'&&ordinary().length===rows.length,'empty Pin date range leaves its heading and regular rows');
    state.pinnedChatDays=0;render(true,['.project-recent-panel']);
    await click(sButton());await click(qs('[data-action="filter-recent-status"][data-status="unread"]'));rows=rows.map(row=>row.id===pin?{...row,codexUnread:true}:row);await load();check(pinned().join(',')===pinnedDisplay&&qs('[data-status="unread"] .recent-count').textContent.trim()==='1','unread filter and count only affect the lower list');
    await click(qs('[data-recent-pin-list] [data-chat="'+pin+'"]'));rows=rows.map(row=>row.id===pin?{...row,codexUnread:false}:row);await load();check(pinned().join(',')===pinnedDisplay&&qs('[data-status="unread"] .recent-count').textContent.trim()==='0','both copies use the actual read state');
    await click(qs('[data-action="filter-recent-status"][data-status="all"]'));await click(sButton());
    state.recentExcludedChatIds.add(b);render(true,['.project-recent-panel']);check(!ordinary().includes(b)&&pinned().includes(b),'manual exclusion only affects the lower copy');state.recentExcludedChatIds.clear();
    rows=rows.map(row=>row.id===old?{...row,archived:true}:row);await load();check(!ordinary().includes(old)&&!pinned().includes(old),'archive removes both copies');rows=rows.map(row=>row.id===old?{...row,archived:false}:row);await load();
    await runCodexChatAction(chats.find(chat=>chat.id===b),'pin');check(ordinary().includes(b)&&!pinned().includes(b)&&!state.recentPinnedChatOrder.includes(b),'unpin removes only the upper copy');
    savePreferences();const persisted=JSON.parse(localStorage.getItem(PREFERENCES_KEY)),expectedPins=[...state.recentPinnedChatOrder],expectedNormal=[...state.recentChatOrder];state.recentPinnedChatOrder=[...persisted.recentPinnedChatOrder];state.recentChatOrder=[...persisted.recentChatOrder];nativeLoaded=false;nativeSourceSignature='';catalogObservedAt=null;catalogChatIds.clear();await load();check(state.recentPinnedChatOrder.join(',')===expectedPins.join(',')&&state.recentChatOrder.join(',')===expectedNormal.join(','),'saved complete Pin/manual order survives a cold catalog reload without newborn promotion');
  }}finally{Date=defaultSaved.Date;nativeInvoke=defaultSaved.invoke;loadSelectedChatMetrics=defaultSaved.metrics;codexMcpEnabled=defaultSaved.mcp;}
  // Pins and the filtered activity list are independent projections of the same chats.
  const togglePinArea=async()=>{render();await click(qs('.project-recent-panel [data-action="toggle-recent-pinned"]'));};
  for(const mode of ['groups','blocks','flat','hidden'])for(const sort of ['custom','status-asc']){
    projects=[makeProject('PinA'),makeProject('PinB')];const now=Date.now();
    chats=[makeChat('pin-old','PinA','',{codexPinned:true,timelineAt:now-4*86400000,lastActivityAt:now-4*86400000,codexUnread:true}),makeChat('pin-a','PinA','',{codexPinned:true,codexUnread:true}),makeChat('pin-b','PinB','',{codexPinned:true,codexUnread:true}),makeChat('normal-a','PinA','',{working:true})];
    Object.assign(state,{showRecentPinned:false,projectId:'PinA',projectChatLayout:'separate',openProjectId:'PinA',openProjectBranch:AUTO_PROJECT_FOLDER_KEY,recentProjectMode:mode,recentExcludedProjectIds:[],recentQuery:'',recentStatus:'all',recentChatSort:sort,recentProjectSort:'custom',recentProjectOrder:['PinB','PinA'],recentChatOrder:['normal-a','pin-a','pin-b','pin-old'],recentPinnedChatOrder:['pin-b','pin-old','pin-a'],projectRecentLinked:false,chatDays:3,mainSearchOpen:false,selectedChatId:''});recentSelection=null;recentReadHolds.clear();recentStatusView={key:'',ids:[]};recentCollapsedProjects.clear();state.recentIncludedChatIds.clear();state.recentExcludedChatIds.clear();state.selectedChatIds.clear();render();
    const beforeIds=idsNow(),savedPins=[...state.recentPinnedChatOrder],structuralPin=qs('.project-chat-list [data-pin-folder]');
    check(!qs('[data-recent-pin-list]')&&!idsNow().includes('pin-old')&&idsNow().length===3,'disabled Pin area uses the ordinary D/project/P/S list: '+mode+'/'+sort);
    check(!qs('.project-recent-list [data-chat="pin-a"] .codex-action-pin'),'the lower copy has no inline Pin button');
    await togglePinArea();check(state.showRecentPinned&&JSON.parse(localStorage.getItem(PREFERENCES_KEY)).showRecentPinned===true,'toolbar action enables and persists the optional Pin area');
    check(all('[data-recent-pin-list] [data-chat]').length===3&&!!qs('.recent-pin-separator')&&!!qs('.recent-pin-heading')&&!qs('[data-recent-pin-list] .recent-project-heading'),'the default Pin range includes all three Pins in one list');
    state.recentExcludedProjectIds=excludeOtherProjects('PinA');render(true,['.project-recent-panel']);check(all('[data-recent-pin-list] [data-chat]').map(r=>r.dataset.chat).join(',')==='pin-b,pin-old,pin-a'&&!idsNow().includes('pin-b'),'the lower project filter only hides the lower copy');
    state.recentStatus='unread';render(true,['.project-recent-panel']);check(idsNow().join(',')==='pin-a'&&!!qs('.recent-pin-separator'),'the lower unread filter leaves upper membership alone');
    const held=chats.find(c=>c.id==='pin-a');state.selectedChatId=held.id;const previous={...held};held.codexUnread=false;refreshSourceChatViews([{before:previous,chat:held}]);check(idsNow().includes('pin-a')&&qs('[data-status="unread"] .recent-count').textContent.trim()==='0','point-read Pin remains in the selected status result while its count clears');
    state.recentStatus='all';state.recentExcludedProjectIds=[];render(true,['.project-recent-panel']);state.chatDays=0;refreshRecentWindow();check(idsNow().includes('pin-old'),'0 days includes an older Pin in the lower list');
    state.chatDays=3;state.recentIncludedChatIds.add('pin-old');refreshRecentWindow();check(idsNow().includes('pin-old'),'always-include exempts the lower copy from its date limit');
    state.recentExcludedChatIds.add('pin-old');refreshRecentWindow();check(!idsNow().includes('pin-old')&&!!qs('.recent-pinned-items [data-chat="pin-old"]'),'explicit removal overrides always-include in the lower list only');
    state.recentExcludedChatIds.clear();const oldPin=chats[0];oldPin.sourceArchived=true;refreshRecentWindow();check(!idsNow().includes('pin-old')&&!qs('.recent-pinned-items [data-chat="pin-old"]'),'archive excludes both copies');oldPin.sourceArchived=false;
    state.recentIncludedChatIds.clear();render(true,['.project-recent-panel']);state.recentExcludedProjectIds=excludeOtherProjects('PinA');state.recentStatus='working';render(true,['.project-recent-panel']);check(idsNow().join(',')==='normal-a'&&!!qs('[data-recent-pin-list]'),'a working-only view keeps its separate Pin list');
    state.recentStatus='all';state.recentExcludedProjectIds=[];held.codexUnread=true;render(true,['.project-recent-panel']);await togglePinArea();check(!state.showRecentPinned&&JSON.parse(localStorage.getItem(PREFERENCES_KEY)).showRecentPinned===false&&idsNow().join(',')===beforeIds.join(','),'switching off restores ordinary sorting rather than retaining Pin positions');
    check(state.recentPinnedChatOrder.join(',')===savedPins.join(',')&&Boolean(qs('.project-chat-list [data-pin-folder]'))===Boolean(structuralPin),'switches/filters preserve complete Pin order and structural PIN / STAR');
    if(sort==='custom'&&['flat','hidden'].includes(mode)){dragRecent('pin-a','normal-a',false);check(state.recentChatOrder.indexOf('pin-a')<state.recentChatOrder.indexOf('normal-a')&&state.recentPinnedChatOrder.join(',')===savedPins.join(','),'disabled Pin rows drag as ordinary rows without editing the Pin order');}
  }
  const activityPinButton=()=>qs('.recent-project-tools [data-action="toggle-recent-pinned"]');
  const upper=()=>qs('.recent-pinned-items'),lower=()=>qs('.recent-regular-list'),pinHead=()=>qs('.recent-pin-heading');
  const bulkRows=['PinA','PinB'].flatMap(id=>Array.from({length:16},(_,index)=>makeChat(id+'-bulk-'+index,id,'',{codexPinned:index<8,working:index===1||index===9,codexUnread:index===2||index===10,waitingForInput:index===3||index===11})));
  chats=bulkRows;
  Object.assign(state,{showRecentPinned:false,projectRecentHeight:285,recentProjectMode:'groups',recentChatSort:'custom',recentProjectOrder:['PinB','PinA'],recentPinnedProjectOrder:['PinA','PinB'],recentChatOrder:bulkRows.filter(chat=>!chat.codexPinned).map(chat=>chat.id),recentPinnedChatOrder:bulkRows.filter(chat=>chat.codexPinned).map(chat=>chat.id),showDateBars:true});
  recentCollapsedProjects.clear();recentStatusOrder.clear();recentStatusView={key:'',ids:[]};recentReadHolds.clear();
  document.defaultView.frameElement.style.width='320px';render();
  const calendarDivider=activityPinButton().nextElementSibling,rules=calendarDivider.nextElementSibling,calendar=rules.nextElementSibling;
  check(!activityPinButton().hidden&&!calendar.hidden&&calendarDivider.matches('.recent-calendar-divider')&&calendarDivider.getBoundingClientRect().width===1&&rules.dataset.action==='open-recent-rules'&&calendar.dataset.dayScope==='global'&&calendar.nextElementSibling===sButton()&&sButton().textContent==='S'&&getComputedStyle(activityPinButton().parentElement).gap==='1px','320px toolbar keeps rules directly to the left of the calendar');
  await click(activityPinButton());
  const pinDays=()=>qs('.recent-pin-header [data-day-scope="pinned"]');
  const pinClose=()=>qs('.recent-pin-header .recent-pin-close');
  const pinCount=pinHead().querySelector('.count');
  check(activityPinButton().getAttribute('aria-pressed')==='true'&&pinCount.textContent==='16'&&pinHead().offsetHeight===heading('PinA').offsetHeight,'toolbar switch opens a full-row-height pinned header with a filtered count');
  check(pinDays().getBoundingClientRect().left===pinCount.getBoundingClientRect().right&&getComputedStyle(pinDays()).color===getComputedStyle(calendar).color&&!pinHead().querySelector('use[href="#i-pin"]'),'the pinned calendar sits immediately after the count, matches the toolbar color and replaces the header pin glyph');
  const headX=pinHead().getBoundingClientRect().top;
  const upperRow=upper().querySelector('.chat-row'),upperY=upperRow.getBoundingClientRect().top;
  const lowerRow=lower().querySelector('.chat-row'),lowerY=lowerRow.getBoundingClientRect().top;
  const rowX=(row,selector)=>row.querySelector(selector).getBoundingClientRect().left;
  check(upper().scrollHeight>upper().clientHeight&&lower().scrollHeight>lower().clientHeight&&upper().clientHeight>0&&lower().clientHeight>upper().clientHeight,'large Pin list is capped and leaves room for ordinary chats');
  check(rowX(upperRow,'.chat-work-cell')===rowX(lowerRow,'.chat-work-cell')&&!upper().querySelector('.recent-project-heading'),'both areas keep a status column and only the lower area uses project groups');
  lower().scrollTop=65;
  check(lower().scrollTop>0&&lowerRow.getBoundingClientRect().top<lowerY&&pinHead().getBoundingClientRect().top===headX&&upperRow.getBoundingClientRect().top===upperY,'ordinary scrolling leaves the pinned header and rows fixed');
  upper().scrollTop=55;
  const scrolledLower=lower().scrollTop;
  check(upper().scrollTop>0&&upperRow.getBoundingClientRect().top<upperY&&lower().scrollTop===scrolledLower&&pinHead().getBoundingClientRect().top===headX,'pinned items scroll independently under their fixed header');
  await click(heading('PinA'));check(heading('PinA').getAttribute('aria-expanded')==='false'&&upper().querySelector('[data-chat="PinA-bulk-0"]'),'folding a lower project leaves its pinned copies visible');
  await click(pinHead());check(!upper()&&pinHead().getAttribute('aria-expanded')==='false'&&!!pinDays()&&!!pinClose(),'collapsing Pins leaves the heading, calendar and close button visible');
  const additionalPin=makeChat('PinA-new','PinA','',{codexPinned:true});chats.push(additionalPin);syncRecentPinOrder();render(true,['.project-recent-panel']);
  await click(pButton());for(let index=0;index<3;index++)await click(pButton());
  check(!upper()&&pinHead().querySelector('.count').textContent==='17','new pinned member and mode changes update count without reopening the area');
  await click(pinHead());check(upper().scrollTop>0&&heading('PinA').getAttribute('aria-expanded')==='false','reopening Pin restores its own scroll and leaves lower project folds alone');
  await click(heading('PinA'));
  upper().scrollTop=0;lower().scrollTop=0;
  dragRecent('PinB-bulk-0','PinA-new',false,true);
  check(state.recentPinnedChatOrder[0]==='PinB-bulk-0'&&state.recentProjectOrder.join(',')==='PinB,PinA','manual upper drag saves only the upper order');
  await click(sButton());
  check(upper().querySelector('.chat-row').dataset.chat==='PinB-bulk-0'&&lower().querySelector('.chat-row').dataset.chat!=='PinB-bulk-0','C changes lower urgency without reordering Pins');
  const pinFrame=document.defaultView.frameElement,pinFrameVisibility=pinFrame.style.visibility,pinFrameLeft=pinFrame.style.left;
  pinFrame.style.visibility='visible';pinFrame.style.left='0';
  const closeRect=pinClose().getBoundingClientRect();
  check(closeRect.right===pinHead().parentElement.getBoundingClientRect().right&&document.elementFromPoint(closeRect.right-8,closeRect.top+8)?.closest('button')===pinClose(),'320px pinned heading can be closed at its right edge without hitting the collapse control');
  check(!upper().querySelector('.codex-action-pin')&&!lower().querySelector('.codex-action-pin'),'neither area has inline Pin buttons');
  pinFrame.style.visibility=pinFrameVisibility;pinFrame.style.left=pinFrameLeft;
  const orderBeforePinClose=state.recentPinnedChatOrder.join(',');
  await click(pinClose());check(!pinHead()&&activityPinButton().getAttribute('aria-pressed')==='false'&&JSON.parse(localStorage.getItem(PREFERENCES_KEY)).showRecentPinned===false&&idsNow().length===33,'close hides the section, saves the toolbar state and preserves the ordinary rows');
  await click(activityPinButton());check(!!pinHead()&&state.recentPinnedChatOrder.join(',')===orderBeforePinClose,'the toolbar reopens the section with the same pinned chats in the same order');
  const pinFilterInvoke=nativeInvoke, readOpened=[];
  for(const readId of ['PinFilter-ordinary','PinFilter-pinned']){
    chats=['PinFilter-ordinary','PinFilter-pinned','PinFilter-other'].map(id=>makeChat(id,'PinA','',{codexUnread:true,codexPinned:id==='PinFilter-pinned'}));
    Object.assign(state,{showRecentPinned:true,recentProjectMode:'flat',recentChatSort:'status-asc',recentStatus:'unread',selectedChatId:'',projectRecentLinked:false});
    recentSelection=null;recentReadHolds.clear();recentStatusView={key:'',ids:[]};render();
    nativeInvoke=async(command,args)=>{
      if(command==='open_chat')readOpened.push(args.threadId);
      if(command==='get_chat_activity')return {projects:[],chats:[{...chats.find(chat=>chat.id===readId),codexUnread:false}]};
      return null;
    };
    const readRow=()=>qs('.recent-regular-list [data-chat="'+readId+'"]');
    await click(readRow());queueSourceRefresh({threads:[readId]});await flushSourceRefresh();
    const retained=()=>readRow()?.classList.contains('selected')&&recentStatusView.ids.includes(readId)&&qs('[data-status="unread"] .recent-count').textContent.trim()==='2';
    check(retained()&&recentReadHolds.has(readId),'point-read row remains selected with the current unread count');
    await click(activityPinButton());
    check(retained()&&!!readRow().closest('.recent-regular-list'),'toolbar Pin toggle retains membership and selection in the same unread filter');
    check(recentReadHolds.has(readId),'display toggle keeps the lower sort hold');
    await togglePinArea();
    check(retained()&&Boolean(upper().querySelector('[data-chat="'+readId+'"]'))===(readId==='PinFilter-pinned'),'Pin toggle restores the upper copy and preserves the lower unread result');
    await click(qs('[data-status="all"]'));await click(qs('[data-status="unread"]'));
    check(!readRow(),'leaving and reentering unread resets the retained membership');
  }
  nativeInvoke=pinFilterInvoke;
  check(readOpened.join(',')==='PinFilter-ordinary,PinFilter-pinned','changing the display of either point-read row issues no additional open');
  const blockDragInvoke=nativeInvoke;
  const dragProjectHandle=(handle)=>{fire(handle,'pointerdown',{button:0,clientX:20,clientY:20});fire(handle,'dragstart',{dataTransfer:transfer});};
  const dragProjectOver=(target,y)=>fire(target,'dragover',{dataTransfer:transfer,clientX:20,clientY:y});
  const finishProjectDrop=(target,y)=>fire(target,'drop',{dataTransfer:transfer,clientX:20,clientY:y});
  const blocksIn=area=>[...area().querySelectorAll('.recent-project-block')];
  const blockIds=area=>blocksIn(area).map(block=>block.dataset.recentProjectBlock).join(',');
  const projectHandle=block=>block.lastElementChild.querySelector('.global-chat-project');
  for(const sort of ['status-asc','custom']){
    projects=['BlockA','BlockB','BlockHidden'].map(id=>makeProject(id));
    chats=projects.flatMap(({id})=>Array.from({length:3},(_,index)=>makeChat(id+'-row-'+index,id,'',{codexPinned:index===0})));
    Object.assign(state,{projectId:'BlockB',showRecentPinned:true,recentProjectMode:'blocks',recentChatSort:sort,recentExcludedProjectIds:excludeOtherProjects('BlockA','BlockB'),recentStatus:'all',recentProjectOrder:['BlockA','BlockHidden','BlockB'],recentPinnedProjectOrder:['BlockA','BlockHidden','BlockB']});
    recentSelection=null;recentCollapsedProjects.clear();recentStatusView={key:'',ids:[]};state.projectRecentHeight=520;render();
    const affiliations=JSON.stringify(chats.map(({id,projectId,codexPinned})=>[id,projectId,codexPinned]));
    const [a,b]=blocksIn(lower),source=projectHandle(a),savedPins=state.recentPinnedChatOrder.slice();
    check(source.draggable&&source.closest('.chat-row')!==a.firstElementChild,'P blocks expose a project handle on a non-first row: '+sort);
    dragProjectHandle(source);
    const tail=b.lastElementChild,tailY=tail.getBoundingClientRect().bottom-1;
    dragProjectOver(tail,tailY);
    check(draggedRecentProject?.id==='BlockA'&&!draggedCustomChat&&b.classList.contains('drop-after')&&!tail.classList.contains('drop-after')&&getComputedStyle(b,'::after').bottom==='0px','lower target half marks the bottom of the whole block');
    finishProjectDrop(tail,tailY);
    await click(source);
    check(blockIds(lower)==='BlockB,BlockA'&&!blockIds(upper)&&state.projectId==='BlockB','successful drop moves only the lower project block and suppresses the trailing click');
    suppressChatOpen=false;
    const [first,second]=blocksIn(lower),top=first.firstElementChild,topY=top.getBoundingClientRect().top+1;
    dragProjectHandle(projectHandle(second));dragProjectOver(top,topY);
    check(first.classList.contains('drop-before')&&getComputedStyle(first,'::before').top==='0px','upper target half marks the top of the whole block');
    fire(document.body,'pointercancel');fire(document.body,'keydown',{key:'Escape'});
    check(!draggedRecentProject&&!qs('.recent-project-block.drop-before, [data-recent-project].dragging')&&blockIds(lower)==='BlockB,BlockA','cancel clears the block preview and leaves order unchanged');
    suppressChatOpen=false;
    check(!upper().querySelector('[data-recent-project]')&&state.recentProjectOrder.includes('BlockHidden'),'upper rows have no project drag handle and hidden project order is retained');
    await click(projectHandle(blocksIn(lower)[1]));check(state.projectId==='BlockA','single-click project name still follows the original select action');
    if(sort==='custom'){
      const block=blocksIn(lower)[1],moved=block.lastElementChild,target=block.firstElementChild;
      const from=moved.querySelector('.chat-title'),y=target.getBoundingClientRect().top+1;
      dragProjectHandle(from);check(!draggedRecentProject&&draggedCustomChat?.id===moved.dataset.chat,'C manual title drag remains a conversation drag');
      dragProjectOver(target,y);finishProjectDrop(target,y);suppressChatOpen=false;
      check(blocksIn(lower)[1].firstElementChild.dataset.chat===moved.dataset.chat&&blockIds(lower)==='BlockB,BlockA','manual conversation order only changes within its current block');
    }
    await click(pButton());
    check(state.recentProjectMode==='groups'&&groupIds().join(',')==='BlockB,BlockA','P grouped mode inherits the block order');
    await click(heading('BlockA'));const closed=heading('BlockA'),target=heading('BlockB'),y=target.getBoundingClientRect().top+1;
    dragProjectHandle(closed);dragProjectOver(target,y);finishProjectDrop(target,y);suppressChatOpen=false;
    check(groupIds().join(',')==='BlockA,BlockB'&&heading('BlockA').getAttribute('aria-expanded')==='false','collapsed group header still drags while staying collapsed');
    const savedBlockOrder=JSON.parse(localStorage.getItem(PREFERENCES_KEY));
    state.recentProjectOrder=savedBlockOrder.recentProjectOrder;state.recentPinnedProjectOrder=savedBlockOrder.recentPinnedProjectOrder;
    state.recentProjectMode='blocks';render(true);
    check(blockIds(lower)==='BlockA,BlockB'&&state.recentPinnedChatOrder.join(',')===savedPins.join(',')&&JSON.stringify(chats.map(({id,projectId,codexPinned})=>[id,projectId,codexPinned]))===affiliations,'lower project order is independent of Pin order, project and Pin state');
  }
  nativeInvoke=blockDragInvoke;
  const dragView=document.defaultView.frameElement;
  const startAt=(handle,y)=>{fire(handle,'pointerdown',{button:0,clientX:20,clientY:y});fire(handle,'dragstart',{dataTransfer:transfer,clientX:20,clientY:y});};
  const scrollProjectIds=['ScrollA','ScrollB','ScrollC','ScrollD'];
  const scrollDragInvoke=nativeInvoke;let scrollDragOpens=0;
  nativeInvoke=async command=>{if(command==='open_chat')scrollDragOpens++;return null;};
  for(const mode of ['blocks','groups'])for(const pinned of [false])for(const direction of [-1,1]){
    projects=scrollProjectIds.map(id=>makeProject(id));
    chats=projects.flatMap(({id},projectIndex)=>Array.from({length:[42,80,42,5][projectIndex]},(_,index)=>makeChat(id+'-'+index,id,'',{codexPinned:pinned})));
    chats.push(makeChat('Other-area','ScrollA','',{codexPinned:!pinned}));
    Object.assign(state,{showRecentPinned:true,recentProjectMode:mode,recentChatSort:pinned?'custom':'status-asc',recentExcludedProjectIds:[],recentStatus:'all',recentProjectOrder:scrollProjectIds.slice(),recentPinnedProjectOrder:scrollProjectIds.slice(),projectRecentHeight:580});
    recentCollapsedProjects.clear();recentStatusView={key:'',ids:[]};render();
    const list=pinned?upper():lower(),other=pinned?lower():upper(),otherScroll=other.scrollTop;
    const areaGroups=()=>[...list.querySelectorAll(mode==='blocks'?'.recent-project-block':'.recent-project-group')];
    const groups=areaGroups(),source=groups[direction>0?0:2],target=groups[1];
    const handle=mode==='blocks'?source.children[23].querySelector('[data-recent-project]'):source.firstElementChild;
    const view=list.getBoundingClientRect(),rowHeight=source.querySelector('.chat-row').offsetHeight;
    list.scrollTop+=handle.getBoundingClientRect().top-view.top-Math.max(rowHeight+8,Math.round(view.height*.4));
    const y=(handle.getBoundingClientRect().top+handle.getBoundingClientRect().bottom)/2,startScroll=list.scrollTop,nextY=y+direction*(rowHeight+2);
    const initialTarget=target.getBoundingClientRect(),wantedEdge=direction>0?initialTarget.bottom:initialTarget.top;
    const wantedScroll=Math.max(0,Math.min(list.scrollHeight-list.clientHeight,startScroll+wantedEdge-Math.max(view.top+3,Math.min(view.bottom-3,nextY))));
    startAt(handle,y);dragProjectOver(handle,nextY);
    const side=direction>0?'after':'before',edge=direction>0?target.getBoundingClientRect().bottom:target.getBoundingClientRect().top;
    check(target.classList.contains('drop-'+side)&&edge>=view.top-1&&edge<=view.bottom+1&&Math.abs(list.scrollTop-startScroll)>rowHeight&&other.scrollTop===otherScroll,'long adjacent project scrolls its actual boundary into view: '+mode+'/'+pinned+'/'+direction);
    check(Math.abs(list.scrollTop-wantedScroll)<=1,'long hop aligns the line with the pointer within the scroll limits');
    const snap=list.scrollTop;
    dragProjectOver(handle,nextY);dragProjectOver(handle,nextY);
    check(list.scrollTop===snap&&target.classList.contains('drop-'+side),'unchanged pointer events cannot advance a project gap after scrolling');
    let finalY=nextY;
    if(mode==='blocks'&&!pinned&&direction>0){
      finalY=nextY+rowHeight+2;dragProjectOver(handle,finalY);
      check(groups[2].classList.contains('drop-after')&&!groups[3].classList.contains('drop-after'),'one more row of motion crosses exactly one more project');
    }
    finishProjectDrop(handle,finalY);suppressChatOpen=false;
    const expected=finalY!==nextY?'ScrollB,ScrollC,ScrollA,ScrollD':direction>0?'ScrollB,ScrollA,ScrollC,ScrollD':'ScrollA,ScrollC,ScrollB,ScrollD';
    check(areaGroups().map(group=>group.dataset.recentProjectBlock||group.dataset.recentProjectGroup).join(',')===expected,'project drop follows the visible hopped boundary');
  }
  dragView.style.visibility='visible';
  for(const pinned of [false]){
    projects=['RunnerTUI','SKILL','Next'].map(id=>makeProject(id));
    chats=projects.flatMap(({id})=>Array.from({length:id==='SKILL'?2:1},(_,index)=>makeChat(id+'-short-'+index,id,'',{codexPinned:pinned})));
    chats.push(makeChat('Other-short-area','Next','',{codexPinned:!pinned}));
    Object.assign(state,{showRecentPinned:true,recentProjectMode:'blocks',recentChatSort:pinned?'custom':'status-asc',recentExcludedProjectIds:[],recentProjectOrder:['RunnerTUI','SKILL','Next'],recentPinnedProjectOrder:['RunnerTUI','SKILL','Next'],projectRecentHeight:580});
    render();
    const area=pinned?upper:lower,other=pinned?lower:upper;
    const [runner,skill,next]=blocksIn(area),separator=skill.nextElementSibling;
    for(const row of area().querySelectorAll('.chat-row'))row.style.contentVisibility='visible';
    const handle=projectHandle(runner),handleBox=handle.getBoundingClientRect(),x=(handleBox.left+handleBox.right)/2,origin=handleBox.top+4;
    const sepBox=separator.getBoundingClientRect(),y=(sepBox.top+sepBox.bottom)/2,otherBefore=blockIds(other);
    const fireAt=(name,clientY)=>fire(document.elementFromPoint(x,clientY),name,{button:0,clientX:x,clientY});
    check(document.elementFromPoint(x,origin)?.closest('[data-recent-project]')===handle&&document.elementFromPoint(x,y)===separator,'real DOM hits the RunnerTUI label and the boundary below the two-line SKILL block: '+[document.elementFromPoint(x,origin)?.getAttribute('class'),document.elementFromPoint(x,y)?.getAttribute('class')]);
    fireAt('pointerdown',origin);fireAt('pointermove',y);
    check(next.classList.contains('drop-before')&&Math.abs(next.getBoundingClientRect().top-y)<=3,'the visible SKILL/Next boundary owns the blue line directly below the pointer');
    fireAt('pointerup',next.getBoundingClientRect().bottom-3);suppressChatOpen=false;
    check(blockIds(area)==='SKILL,RunnerTUI,Next'&&blockIds(other)===otherBefore,'release uses the last visible short-block line and leaves the other area unchanged');
  }
  for(const mode of ['blocks','groups'])for(const pinned of [false])for(const [index,direction] of [[0,1],[1,-1],[1,1],[3,-1]]){
    projects=scrollProjectIds.map(id=>makeProject(id));
    chats=projects.flatMap(({id},i)=>Array.from({length:i===1?80:42},(_,row)=>makeChat(id+'-back-'+row,id,'',{codexPinned:pinned})));
    chats.push(makeChat('Other-return-area','ScrollA','',{codexPinned:!pinned}));
    const field=pinned?'recentPinnedProjectOrder':'recentProjectOrder',saved=[scrollProjectIds[0],'Hidden-project',...scrollProjectIds.slice(1)];
    Object.assign(state,{showRecentPinned:true,recentProjectMode:mode,recentChatSort:pinned?'custom':'status-asc',recentExcludedProjectIds:[],recentStatus:'all',projectRecentHeight:580,[field]:saved.slice()});
    recentCollapsedProjects.clear();render();
    const list=pinned?upper():lower(),selector=mode==='blocks'?'.recent-project-block':'.recent-project-group';
    const items=[...list.children].filter(node=>node.matches(selector)),source=items[index];
    const handle=mode==='blocks'?source.children[23].querySelector('[data-recent-project]'):source.firstElementChild;
    for(const row of list.querySelectorAll('.chat-row'))row.style.contentVisibility='visible';
    const view=list.getBoundingClientRect(),step=source.querySelector('.chat-row').offsetHeight+2;
    list.scrollTop+=handle.getBoundingClientRect().top-(view.top+view.height/2);
    const handleRect=handle.getBoundingClientRect(),x=handleRect.left+Math.min(12,handleRect.width/2),y=handleRect.top+5;
    const at=(name,clientY)=>fire(document.elementFromPoint(x,clientY),name,{button:0,clientX:x,clientY});
    at('pointerdown',y);at('pointermove',y+direction*step);
    check(items[index+direction].matches(direction>0?'.drop-after':'.drop-before'),'first gesture hops to the neighboring project');
    const away=list.scrollTop;
    at('pointermove',y);
    const side=direction>0?'after':'before';
    const rect=source.getBoundingClientRect(),edge=side==='after'?rect.bottom:rect.top;
    check(source.classList.contains('drop-'+side)&&list.scrollTop!==away&&edge>=view.top-1&&edge<=view.bottom+1&&Math.abs(edge-y)<=2,'reversing shows the original gap under the pointer: '+mode+'/'+pinned+'/'+index+'/'+direction);
    at('pointermove',y);
    check(source.classList.contains('drop-'+side),'stationary pointer retains the original line');
    if(index===1){
      at('pointermove',y-direction*step);
      check(items[index-direction].matches(direction>0?'.drop-before':'.drop-after'),'one further step can cross the starting position in the opposite direction');
      at('pointercancel',y-direction*step);
    }else at('pointerup',y);
    suppressChatOpen=false;
    check(state[field].join(',')===saved.join(',')&&!list.querySelector('.drop-before,.drop-after'),'drop at the original gap or cancel preserves the complete order');
  }
  for(const side of ['before','after']){
    const foldedIds=['FoldDragA','FoldDragLong','FoldDragC','FoldDragD'];
    projects=foldedIds.map(id=>makeProject(id));
    chats=projects.flatMap(({id},index)=>Array.from({length:[36,80,1,1][index]},(_,row)=>makeChat(id+'-'+row,id)));
    Object.assign(state,{showRecentPinned:false,recentProjectMode:'groups',recentChatSort:'status-asc',recentExcludedProjectIds:[],recentStatus:'all',recentProjectOrder:foldedIds.slice(),projectRecentHeight:420});
    recentCollapsedProjects.clear();recentCollapsedProjects.add(foldedIds[2]);recentCollapsedProjects.add(foldedIds[3]);render();
    lower().scrollTop=0;
    const source=heading(foldedIds[0]),origin=source.getBoundingClientRect().top+5,rowHeight=group(foldedIds[0]).querySelector('.chat-row').offsetHeight;
    const emitPointer=(name,y)=>fire(document.elementFromPoint(20,y),name,{button:0,clientX:20,clientY:y});
    emitPointer('pointerdown',origin);emitPointer('pointermove',origin+rowHeight+2);emitPointer('pointermove',origin+2*(rowHeight+2));
    const folded=heading(foldedIds[2]);
    check(group(foldedIds[2]).classList.contains('drop-after'),'two downward row steps hop past the long group to the folded group boundary');
    const rect=folded.getBoundingClientRect(),foldedY=side==='before'?rect.top+3:rect.bottom-3;
    check(document.elementFromPoint(20,foldedY)?.closest('.recent-project-heading')===folded,'pointer actually hits the requested folded group half');
    emitPointer('pointermove',foldedY);
    check(folded.classList.contains('drop-'+side)&&!group(foldedIds[3]).classList.contains('drop-after'),'folded group takes its direct '+side+' landing after a long-group hop');
    emitPointer('pointermove',foldedY);
    check(folded.classList.contains('drop-'+side),'stationary pointer retains the direct folded preview');
    emitPointer('pointerup',foldedY);suppressChatOpen=false;
    check(groupIds().join(',')===(side==='before'?[foldedIds[1],foldedIds[0],foldedIds[2],foldedIds[3]]:[foldedIds[1],foldedIds[2],foldedIds[0],foldedIds[3]]).join(','),'pointerup applies the folded '+side+' preview');
  }
  for(const pinned of [false])for(const retained of [false,true]){
    const ids=['OriginalLong','HiddenRead','OriginalFoldB','OriginalFoldC'];
    projects=ids.map(id=>makeProject(id));
    chats=projects.flatMap(({id},index)=>Array.from({length:index===0?36:1},(_,row)=>makeChat(id+'-'+row,id,'',{codexPinned:pinned,codexUnread:index!==1||retained})));
    const field=pinned?'recentPinnedProjectOrder':'recentProjectOrder';
    Object.assign(state,{showRecentPinned:true,recentProjectMode:'groups',recentChatSort:'status-asc',recentExcludedProjectIds:[],recentStatus:'unread',projectRecentHeight:420,[field]:ids.slice()});
    const collapsed=recentCollapsedProjects;
    collapsed.clear();collapsed.add(ids[2]);collapsed.add(ids[3]);
    recentStatusView={key:'',ids:[]};render();
    if(retained){chats.find(chat=>chat.projectId===ids[1]).codexUnread=false;render(true,['.project-recent-panel']);}
    const list=pinned?upper():lower();
    const visible=()=>[...list.querySelectorAll('.recent-project-group')].map(node=>node.dataset.recentProjectGroup);
    check(visible().join(',')===(retained?ids:ids.filter(id=>id!==ids[1])).join(','),'status filter distinguishes a retained read project from a hidden read project');
    list.scrollTop=0;
    const header=id=>list.querySelector('.recent-project-heading[data-recent-project="'+id+'"]');
    const source=header(ids[0]),folded=header(ids[2]),y=source.getBoundingClientRect().top+4,step=source.parentElement.querySelector('.chat-row').offsetHeight+2;
    const emit=(type,clientY)=>fire(document.elementFromPoint(20,clientY),type,{button:0,clientX:20,clientY});
    const saved=localStorage.getItem(PREFERENCES_KEY);
    emit('pointerdown',y);emit('pointermove',y+step);
    if(retained)emit('pointermove',y+step*2);
    const back=folded.getBoundingClientRect().top+3;
    check(document.elementFromPoint(20,back)?.closest('.recent-project-heading')===folded,'return gesture hits the folded project header after the long scroll');
    emit('pointermove',back);
    check(folded.classList.contains('drop-before'),'direct header hit shows the insertion line before the folded project');
    emit('pointerup',back);suppressChatOpen=false;
    const expected=retained?[ids[1],ids[0],ids[2],ids[3]]:ids;
    check(state[field].join(',')===expected.join(','),'drop is a no-op only when the intervening read project is actually hidden: '+pinned+'/'+retained+'/'+state[field].join(','));
    if(!retained)check(localStorage.getItem(PREFERENCES_KEY)===saved,'dropping on the same visible gap does not rewrite preferences');
  }
  state.recentStatus='all';
  projects=scrollProjectIds.map(id=>makeProject(id));
  {
    const parents=state.chatParents;
    state.chatParents=new Map([['drop-child','drop-first'],['drop-child-moving','drop-first']]);
    chats=[['drop-first','ScrollA'],['drop-child','ScrollA'],['drop-child-moving','ScrollA'],['drop-moving','ScrollA'],['drop-other','ScrollB']]
      .map(([id,projectId])=>makeChat(id,projectId,'',{projectMembership:projectId}));
    const original=chats.map(chat=>chat.id);
    const rows=()=>[...lower().querySelectorAll('[data-recent-project-group="ScrollA"] > .chat-row')];
    const emit=(name,y)=>fire(document.elementFromPoint(20,y),name,{button:0,clientX:20,clientY:y});
    const pressRow=row=>fire(row.querySelector('.chat-title'),'pointerdown',{button:0,clientX:20,clientY:row.getBoundingClientRect().top+3});
    for(const area of ['heading','row']){
      Object.assign(state,{showRecentPinned:false,recentProjectMode:'groups',recentChatSort:'custom',recentChatOrder:original.slice(),recentProjectOrder:scrollProjectIds.slice()});
      recentCollapsedProjects.clear();render();lower().scrollTop=0;
      const [first,child,,moving]=rows(),head=heading('ScrollA');
      const headerY=head.getBoundingClientRect().bottom-2;
      if(area==='heading'){
        pressRow(child);
        emit('pointermove',headerY);
        check(draggedCustomChat?.id==='drop-child'&&!lower().querySelector('.drop-before, .drop-after'),'project heading rejects a nested chat from a different level');
        fire(document.body,'pointercancel');suppressChatOpen=false;
      }
      pressRow(moving);
      if(area==='heading'){
        const otherY=heading('ScrollB').getBoundingClientRect().bottom-2;
        emit('pointermove',otherY);
        check(draggedCustomChat?.id==='drop-moving'&&!lower().querySelector('.drop-before, .drop-after'),'project heading rejects chats from another project');
      }
      const y=area==='heading'?headerY:first.getBoundingClientRect().top+3;
      const hit=document.elementFromPoint(20,y);
      check(hit.closest(area==='heading'?'.recent-project-heading':'.chat-row')===(area==='heading'?head:first),'pointer hits the intended project heading edge or first chat upper half');
      emit('pointermove',y);
      check(first.classList.contains('drop-before'),'project heading edge or first chat upper half draws the line before the first branch');
      emit('pointerup',y);suppressChatOpen=false;
      check(rows().map(row=>row.dataset.chat).join(',')==='drop-moving,drop-first,drop-child,drop-child-moving'
        && state.recentChatOrder[0]==='drop-moving','dropping before the first branch persists the new first chat without changing its descendants');
    }
    for(const area of ['parent','row']){
      state.recentChatOrder=original.slice();render();lower().scrollTop=0;
      const [parent,first,moving,other]=rows();
      pressRow(moving);
      if(area==='parent'){
        emit('pointermove',other.getBoundingClientRect().bottom-2);
        check(draggedCustomChat?.id==='drop-child-moving'&&!lower().querySelector('.drop-before, .drop-after'),'a different root edge is not a child drop target');
        emit('pointermove',parent.getBoundingClientRect().top+3);
        check(!lower().querySelector('.drop-before, .drop-after'),'the upper part of the parent row is not a child drop target');
      }
      const y=area==='parent'?parent.getBoundingClientRect().bottom-2:first.getBoundingClientRect().top+3;
      check(document.elementFromPoint(20,y).closest('.chat-row')===(area==='parent'?parent:first),'pointer hits the parent edge or first child upper half');
      emit('pointermove',y);
      check(first.classList.contains('drop-before'),'both child drop positions draw the line before the first child');
      emit('pointerup',y);suppressChatOpen=false;
      check(rows().map(row=>row.dataset.chat).join(',')==='drop-first,drop-child-moving,drop-child,drop-moving'
        && state.chatParents.get('drop-child-moving')==='drop-first','dropping at the first child changes only the sibling order');
    }
    state.chatParents=parents;
  }
  const savedDragFrame=requestAnimationFrame;
  try{for(const pinned of [false,true]){
    chats=Array.from({length:64},(_,index)=>makeChat('edge-chat-'+index,'ScrollA','',{codexPinned:pinned}));
    chats.push(makeChat('Other-edge-chat','ScrollB','',{codexPinned:!pinned}));
    Object.assign(state,{showRecentPinned:true,recentProjectMode:'hidden',recentChatSort:'custom',recentChatOrder:chats.map(chat=>chat.id),recentPinnedChatOrder:chats.filter(chat=>chat.codexPinned).map(chat=>chat.id)});render();
    const list=pinned?upper():lower(),other=pinned?lower():upper();list.scrollTop=100;
    const view=list.getBoundingClientRect(),source=[...list.children].find(row=>{const box=row.getBoundingClientRect();return box.top>=view.top+40&&box.bottom<view.bottom;});
    const sourceId=source.dataset.chat,title=source.querySelector('.chat-title');
    const scheduledScroll=[];let frames=0;
    requestAnimationFrame=callback=>{if(callback===scrollRecentChatDrag)scheduledScroll.push(callback);return ++frames;};
    const at=y=>document.elementFromPoint(20,y);
    const drive=y=>dragProjectOver(at(y),y);
    const runFrame=()=>{const frame=scheduledScroll.shift();check(!!frame,'edge drag schedules a scroll frame');frame();};
    startAt(title,title.getBoundingClientRect().top+3);
    drive(view.bottom-24);const slow=draggedCustomChat.scrollStep;
    const edgeY=view.bottom-2;drive(edgeY);
    check(draggedCustomChat.scrollStep>slow&&slow>0,'drag scroll gets faster near the bottom edge');
    const before=list.scrollTop,otherBefore=other.scrollTop;
    for(let index=0;index<5;index++)runFrame();
    const marker=list.querySelector('.drop-before, .drop-after');
    check(list.scrollTop>before+30&&other.scrollTop===otherBefore&&marker?.dataset.chat!==sourceId,'stationary edge keeps scrolling and moves the single-row insertion marker');
    drive(view.top+2);const down=list.scrollTop;runFrame();
    check(list.scrollTop<down,'top edge scrolls upward');
    drive((view.top+view.bottom)/2);check(!recentChatScrollFrame,'returning to the center stops the scroll loop');scheduledScroll.length=0;
    drive(edgeY);runFrame();
    if(pinned){fire(document.body,'keydown',{key:'Escape'});check(!recentChatScrollFrame&&!draggedCustomChat&&!list.querySelector('.drop-before, .drop-after'),'cancel stops pending edge scroll and clears its marker');}
    else{
      const row=list.querySelector('.drop-before, .drop-after'),mode=row.classList.contains('drop-after')?'after':'before';
      finishProjectDrop(at(edgeY),edgeY);
      const order=state.recentChatOrder;
      check(!recentChatScrollFrame&&order.indexOf(sourceId)-order.indexOf(row.dataset.chat)===(mode==='after'?1:-1),'drop stops scroll and uses the latest visible row marker');
    }
    suppressChatOpen=false;requestAnimationFrame=savedDragFrame;
  }}finally{requestAnimationFrame=savedDragFrame;dragView.style.visibility='hidden';nativeInvoke=scrollDragInvoke;}
  check(!scrollDragOpens,'long project and edge-scroll gestures never open a conversation');
  const ruleSavedInvoke=nativeInvoke;
  projects=[makeProject('Rules')];
  const ruleChat=(id,title,extra={})=>makeChat(id,'Rules','',{title,...extra});
  chats=[ruleChat('rule-pin','接口检查',{codexPinned:true}),ruleChat('rule-normal','内部接口手册'),ruleChat('rule-zero','检查调用'),ruleChat('rule-many','检查服务调用'),ruleChat('rule-prefix','准备检查服务调用'),ruleChat('rule-literal','Log [V] A+🚀'),ruleChat('rule-two','Log [V] A+AB'),ruleChat('rule-manual','检查其他调用')];
  Object.assign(state,{projectId:'Rules',projectChatLayout:'separate',showRecentPinned:true,recentProjectMode:'groups',recentExcludedProjectIds:[],recentStatus:'all',recentStarOnly:false,recentKeywordRules:[],recentExcludedChatIds:new Set(['rule-manual'])});
  recentCollapsedProjects.clear();recentStatusView={key:'',ids:[]};render();
  const ruleDialog=()=>qs('#recent-rules-dialog'),ruleEditor=()=>ruleDialog().querySelector('[data-recent-keyword-editor]');
  const ruleAction=(action,index)=>ruleDialog().querySelector('[data-action="'+action+'"]'+(index===undefined?'':'[data-index="'+index+'"]'));
  const saveKeyword=(pattern,mode)=>{const form=ruleEditor();form.elements.pattern.value=pattern;if(mode)form.elements.mode.value=mode;fire(form.elements.pattern,'keydown',{key:'Enter'});};
  await click(qs('[data-action="open-recent-rules"]'));
  const addRule=()=>click(ruleAction('add-recent-keyword-rule'));
  check(ruleAction('add-recent-keyword-rule').previousElementSibling.dataset.ruleTab==='exclude','keyword funnel-plus sits next to the Exclude tab');
  await click(ruleDialog().querySelector('[data-rule-tab="exclude"]'));
  const exclude=ruleDialog().querySelector('[data-rule-tab="exclude"]');
  const includeRuleTab=ruleDialog().querySelector('[data-rule-tab="include"]'),addButton=ruleAction('add-recent-keyword-rule');
  check(exclude.getBoundingClientRect().width===includeRuleTab.getBoundingClientRect().width&&getComputedStyle(exclude).borderBottomWidth==='2px'&&getComputedStyle(addButton).borderBottomWidth!=='2px','Exclude keeps the original full tab underline and the plus is a separate hit target');
  await addRule();const keywordInput=ruleEditor().elements.pattern;
  check(ruleEditor().elements.mode.value==='contains'&&document.activeElement===keywordInput,'contains is the default and the compact input opens focused');
  saveKeyword('   ');check(ruleEditor()&&state.recentKeywordRules.length===0,'blank patterns never become rules');
  keywordInput.value='接口';fire(keywordInput,'compositionstart');fire(keywordInput,'keydown',{key:'Enter',isComposing:true});
  check(!state.recentKeywordRules.length&&keywordInput.value==='接口','IME confirmation never submits the rule');
  fire(keywordInput,'compositionend');
  saveKeyword('接口');
  check(ruleEditor().elements.pattern===keywordInput&&!keywordInput.value&&document.activeElement===keywordInput,'Enter adds the rule and clears the same focused input');
  check(!idsNow().includes('rule-pin')&&!idsNow().includes('rule-normal')&&upper().querySelector('[data-chat="rule-pin"]')&&total('Rules')==='5'&&qs('.project-chat-list [data-chat="rule-normal"]'),'contains removes lower matches without changing the upper Pin or structural rows');
  await click(ruleAction('edit-recent-keyword-rule',0));saveKeyword('接口检查','whole');
  check(idsNow().includes('rule-normal')&&!idsNow().includes('rule-pin'),'editing to exact whole title restores other contain matches');
  saveKeyword('查?用','contains');
  check(!idsNow().includes('rule-zero')&&idsNow().includes('rule-many'),'contains also interprets wildcards within the title');
  await click(ruleAction('delete-recent-keyword-rule',1));
  saveKeyword('检查*调用','whole');
  saveKeyword('log [v] a+?','whole');
  check(!idsNow().includes('rule-zero')&&!idsNow().includes('rule-many')&&!idsNow().includes('rule-literal')&&idsNow().includes('rule-prefix')&&idsNow().includes('rule-two'),'whole-title wildcard matches zero or many and one Unicode character; punctuation is literal and English is case-insensitive');
  check(JSON.parse(localStorage.getItem(PREFERENCES_KEY)).recentKeywordRules.map(rule=>rule.pattern).join(',')==='接口检查,检查*调用,log [v] a+?'&&[...state.recentExcludedChatIds].join(',')==='rule-manual','rules are saved without writing manual exclusions for matched chats');
  await click(ruleAction('cancel-recent-keyword-rule'));await addRule();
  check(ruleEditor().querySelectorAll('.recent-keyword-row').length===3&&!ruleEditor().elements.pattern.value&&ruleEditor().elements.mode.value==='contains','reopening restores the saved rows and defaults the empty input to contains');
  const renamed=ruleChat('rule-pin','接口修复',{codexPinned:true});
  nativeInvoke=async command=>command==='get_chat_activity'?{chats:[renamed],projects:[]}:null;
  queueSourceRefresh({threads:['rule-pin']});await flushSourceRefresh();check(idsNow().includes('rule-pin')&&!!pinHead(),'renaming to a nonmatching title restores the real Pin');
  chats.push(ruleChat('rule-new','检查新调用'));render(true,['.project-recent-panel']);check(!idsNow().includes('rule-new'),'new matching conversations obey existing rules');
  await click(ruleAction('delete-recent-keyword-rule',1));
  check(idsNow().includes('rule-zero')&&idsNow().includes('rule-new')&&!idsNow().includes('rule-manual')&&!idsNow().includes('rule-literal'),'deletion restores eligible chats without removing manual and other keyword exclusions');
  ruleDialog().close();nativeInvoke=ruleSavedInvoke;state.recentKeywordRules=[];state.recentExcludedChatIds.clear();state.showRecentPinned=false;
  state.showRecentPinned=false;
  document.defaultView.frameElement.style.width='420px';
  state.showRecentPinned=true;
  // Verified request tiers decorate titles without changing their text or sorting.
  const tierGeometryStyle=document.createElement('style');tierGeometryStyle.textContent='.projects-workspace .chat-row {content-visibility:visible}';document.head.append(tierGeometryStyle);
  projects=[makeProject('TierProject',[],{codexPinned:true})];
  const tierTitle='Long conversation title '.repeat(20);
  chats=[makeChat('tier-fast','TierProject','',{title:tierTitle,codexPinned:true,serviceTier:'priority'}),makeChat('tier-standard','TierProject','',{serviceTier:'default'}),makeChat('tier-unknown','TierProject')];
  const cacheTier=(id,turn,tier)=>recentTierCache.set(id,{turn,tier});
  Object.assign(state,{projectId:'TierProject',openProjectId:'TierProject',openProjectBranch:AUTO_PROJECT_FOLDER_KEY,projectTreeLocation:{id:'TierProject',branch:AUTO_PROJECT_FOLDER_KEY,entry:'normal'},recentStatus:'all',recentExcludedProjectIds:[],recentQuery:'',recentChatSort:'custom',recentChatOrder:chats.map(c=>c.id),recentPinnedChatOrder:['tier-fast'],chatDays:3,projectRecentLinked:false,projectsCollapsed:false,projectChatsCollapsed:false,mainSearchOpen:false});
  state.recentIncludedChatIds.clear();state.recentExcludedChatIds.clear();state.selectedChatIds.clear();state.selectedProjectIds.clear();state.openFolders=new Set([AUTO_PROJECT_FOLDER_KEY,AUTO_PROJECT_PIN_KEY]);state.openPinnedProjectIds=new Set(['TierProject']);state.openChatFolders=new Set([autoChatPinKey('TierProject')]);state.openPinnedChatFolders=new Set([autoChatPinKey('TierProject')]);recentStatusView={key:'',ids:[]};recentCollapsedProjects.clear();
  render();
  const settingOnlyRow=qs('.project-recent-list [data-chat="tier-fast"]');
  check(settingOnlyRow&&!settingOnlyRow.querySelector('.chat-speed-tier'),'settings without a verified request cannot show a tier');
  chats[0].turnId='tier-turn';
  recentPinnedCollapsed=false;
  for(const layout of ['inline','separate'])for(const mode of ['groups','blocks','flat','hidden'])for(const width of [320,650]){
    state.projectChatLayout=layout;state.recentProjectMode=mode;document.defaultView.frameElement.style.width=width+'px';cacheTier('tier-fast','tier-turn','priority');render();
    const copies=()=>all('.project-recent-list [data-chat="tier-fast"]');
    const copiesInStructure=all('.project-chat-list [data-chat="tier-fast"]');
    check(copies().length===2&&copiesInStructure.length>1&&[...copies(),...copiesInStructure].every(row=>row.querySelectorAll('.chat-speed-tier use').length===1&&row.querySelector('.chat-title').textContent===tierTitle),'Fast mark appears in both dynamic and structural copies: '+layout+'/'+mode+'/'+width);
    for(const row of copies()) {const title=row.querySelector('.chat-title'),mark=row.querySelector('.chat-speed-tier'),line=mark.parentElement;check(mark.getBoundingClientRect().right<=line.getBoundingClientRect().right+1&&title.scrollWidth>title.clientWidth&&getComputedStyle(title).textOverflow==='ellipsis'&&mark.getBoundingClientRect().width>0,'long title truncates text while retaining its lightning mark');}
    const stableRows=copies(),fastWidth=stableRows[0].querySelector('.chat-speed-tier').getBoundingClientRect().width;
    const updateTier=tier=>{cacheTier('tier-fast','tier-turn',tier);render(true,['.project-recent-panel']);};
    updateTier('ultrafast');
    const doubleMark=copies()[0].querySelector('.chat-speed-tier');
    check(doubleMark?.querySelectorAll('svg').length===1&&doubleMark.querySelector('use')?.getAttribute('href')==='#i-lightning-double'&&doubleMark.getAttribute('aria-label')==='Ultrafast'&&doubleMark.getBoundingClientRect().width===fastWidth&&stableRows.every(row=>row.isConnected),'Ultrafast uses one double-lightning icon at Fast width without replacing the row');
    for(const tier of ['default',null,'unknown']){updateTier(tier);check(copies().every(row=>!row.querySelector('.chat-speed-tier')),'standard or unknown request removes the mark and its complete reserved space');}
    chats[0].title='Short';updateTier('fast');
    for(const row of copies()){const title=row.querySelector('.chat-title'),mark=row.querySelector('.chat-speed-tier'),titleBox=title.getBoundingClientRect(),markBox=mark.getBoundingClientRect();check(Math.abs(markBox.left-titleBox.right-2)<1,'short-title lightning immediately follows the actual title: '+layout+'/'+mode+'/'+width);}
    chats[0].title=tierTitle;
  }
  const tierLuminance=hex=>{const channels=hex.trim().replace('#','').match(/../g).map(v=>parseInt(v,16)/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4);return channels[0]*.2126+channels[1]*.7152+channels[2]*.0722;};
  for(const theme of ['dark','light']){state.theme=theme;render();const expected=theme==='dark'?'rgb(242, 213, 123)':'rgb(145, 98, 0)',ink=tierLuminance(theme==='dark'?'#f2d57b':'#916200'),style=getComputedStyle(document.documentElement);check(all('[data-chat="tier-fast"] .chat-speed-tier').length>=4&&all('[data-chat="tier-fast"] .chat-speed-tier').every(mark=>getComputedStyle(mark).color===expected&&getComputedStyle(mark.querySelector('.icon')).strokeWidth==='1.6px'),'both dynamic copies use the yellow thin-line tier mark: '+theme);for(const background of ['--drawer','--selected']){const bg=tierLuminance(style.getPropertyValue(background)),contrast=(Math.max(ink,bg)+.05)/(Math.min(ink,bg)+.05);check(contrast>=3,'tier mark contrast stays readable on normal/selected background: '+theme+'/'+background+' '+contrast);}}state.theme='dark';
  document.defaultView.frameElement.style.width='420px';
  tierGeometryStyle.remove();
  const priorTitleInvoke=nativeInvoke,priorTierReady=recentTiersReady,priorTitleTimeout=setTimeout,priorTitleClear=clearTimeout;
  clearTimeout(titleTotalsTimer);titleTotalsTimer=0;hoveredTitle=null;
  const titleTimers=new Map();
  let nextTitleTimer=0;
  setTimeout=(callback,ms)=>{if(ms!==220)return priorTitleTimeout(callback,ms);const id=++nextTitleTimer;titleTimers.set(id,callback);return id;};
  clearTimeout=id=>{if(!titleTimers.delete(id))priorTitleClear(id);};
  const runTitleTimers=()=>{for(const [id,callback] of titleTimers){titleTimers.delete(id);callback();}};
  recentTiersReady=false;
  const titleReads=[], totalsReads=[];
  nativeInvoke=async(command,args)=>{
    if(command==='get_chat_service_tiers'){titleReads.push(args);return [];}
    if(command==='get_chat_title_totals')return new Promise(resolve=>totalsReads.push({id:args.threadId,resolve}));
    return null;
  };
  const titleNodes=id=>all('[data-chat-title-tip="'+id+'"]'),tipId='tier-fast';
  const pointTitle=(node,type)=>node.dispatchEvent(new PointerEvent(type,{bubbles:true}));
  const waitTip=(ms=0)=>new Promise(resolve=>document.defaultView.setTimeout(resolve,ms));
  state.projectChatLayout='inline';state.recentProjectMode='flat';state.showChatModels=true;
  chats[0].generation={turnId:'tier-turn',config:{model:'GPT-5.4',effort:'high'}};
  render();
  check(!titleReads.length&&!totalsReads.length,'rendering the tree and dynamic list does not load title details or usage');
  const treeTitle=qs('.project-chat-list [data-chat-title-tip="tier-fast"]');
  pointTitle(treeTitle,'pointerover');
  pointTitle(treeTitle,'pointerout');runTitleTimers();
  check(!titleReads.length&&!totalsReads.length,'quick title hover requests neither model configuration nor usage');
  pointTitle(treeTitle,'pointerover');
  runTitleTimers();await waitTip();
  check(!titleReads.length&&totalsReads.length===1&&totalsReads[0].id===tipId,'sustained structural hover only reads that chat’s cumulative usage');
  totalsReads[0].resolve({threadId:tipId,turnCount:18,totalTokens:1240000,outputTokens:48000,cacheHitRate:.963,apiUsd:1.28});
  await waitTip();
  const expectedTitle=('[fast] '+tierTitle).slice(0,56)+'…\n18轮 · 总1.24M / 出48K · 缓存96.3% · API≈$1.28';
  for(const layout of ['inline','separate']){
    state.projectChatLayout=layout;render();
    check(titleNodes(tipId).length>=3&&titleNodes(tipId).every(node=>node.title===expectedTitle&&node.textContent===tierTitle),'all copies show only title and usage regardless of where the model appears: '+layout);
    check(titleNodes(tipId).every(node=>{
      const model=node.parentElement.querySelector('.chat-turn-model');
      if(!node.closest('.project-recent-list'))return !model;
      const style=getComputedStyle(model),status=getComputedStyle(node.parentElement.querySelector('.chat-work-cell'));
      return model.textContent==='5.4·h'&&style.fontSize===status.fontSize&&style.fontWeight==='400'&&style.textAlign==='right';
    }),'only dynamic copies show the compact model in the status size and regular weight: '+layout);
  }
  const displayOption=async key=>{
    await click(qs('[data-action="open-chat-display"]'));
    const item=qs('#context-menu [data-key="'+key+'"]');
    check(item?.getAttribute('role')==='menuitemcheckbox'&&item.getAttribute('aria-checked')===String(state[key]),'display menu reports the saved switch: '+key);
    await click(item);
  };
  await displayOption('showChatModels');
  check(titleNodes(tipId).every(node=>!node.parentElement.querySelector('.chat-turn-model')&&node.title===expectedTitle),'disabling the suffix leaves the same two-line tip in every view');
  for(const [key,selector] of [['showChatStars','.chat-star-button'],['showDateBars','.chat-status-bar']]){
    const original=state[key];
    if(!original)await displayOption(key);
    check(titleNodes(tipId).every(node=>!!node.parentElement.querySelector(selector)),'enabling '+key+' applies to all conversation copies');
    await displayOption(key);
    check(titleNodes(tipId).every(node=>!node.parentElement.querySelector(selector)),'disabling '+key+' removes it across all copies');
    if(original)await displayOption(key);
  }
  const tipChat=chats.find(chat=>chat.id===tipId),originalTipTitle=tipChat.title;
  tipChat.title='很长的对话标题'.repeat(20)+'😀';
  updateChatTitleTips(tipChat);
  check(titleNodes(tipId).every(node=>node.title==='[fast] '+tipChat.title.slice(0,24)+'…\n'+expectedTitle.split('\n')[1]),'long Chinese titles keep a single line and retain the usage line');
  check(chatTitleTip({id:'ending',title:'短标题\n第二行'})==='[ding] 短标题 第二行'&&chatTipLine('😀'.repeat(40))==='😀'.repeat(28)+'…','multiline titles stay on one line and emoji remain complete');
  tipChat.title=originalTipTitle;updateChatTitleTips(tipChat);
  const tipParent=state.chatParents.get(tipId);
  state.chatParents.set(tipId,'tooltip-parent');
  updateChatTitleTips(tipChat);
  check(titleNodes(tipId).every(node=>node.title===expectedTitle&&node.title.split('\n').length===2),'mounted conversations keep exactly two tooltip lines');
  if(tipParent)state.chatParents.set(tipId,tipParent);else state.chatParents.delete(tipId);
  pointTitle(titleNodes(tipId)[0],'pointerout');
  chats[0].turnId='late-title-turn';render();pointTitle(titleNodes(tipId)[0],'pointerover');
  runTitleTimers();await waitTip();
  pointTitle(titleNodes(tipId)[0],'pointerout');
  chats[0].turnId='new-title-turn';render();pointTitle(titleNodes(tipId)[0],'pointerover');
  cacheTier(tipId,'new-title-turn','ultrafast');
  runTitleTimers();await waitTip();
  check(totalsReads.length===2&&titleNodes(tipId).every(node=>node.title===expectedTitle),'the next turn retains the last good total while an older read is pending');
  totalsReads[1].resolve({threadId:tipId,turnCount:99});
  await waitTip();
  check(totalsReads.length===3&&titleNodes(tipId).every(node=>node.title===expectedTitle),'a stale total is ignored and the active turn is requested');
  totalsReads[2].resolve({threadId:tipId,turnCount:19,totalTokens:0,outputTokens:0,cacheHitRate:0,apiUsd:null});
  await waitTip();
  check(titleNodes(tipId).every(node=>node.title.split('\n').length===2&&node.title.endsWith('\n19轮 · 总0 / 出0 · 缓存0.0% · API —')),'zero counts and missing prices remain distinct without a speed line');
  pointTitle(titleNodes(tipId)[0],'pointerout');
  setLanguage('en');render();
  check(titleNodes(tipId).every(node=>node.title.split('\n').length===2&&node.title.endsWith('\n19 turns · Total 0 / Out 0 · Cache 0.0% · API —')),'English tooltips keep the same two-line layout');
  const secondTitle=titleNodes('tier-standard')[0],secondBefore=secondTitle.title;
  pointTitle(secondTitle,'pointerover');runTitleTimers();await waitTip();
  totalsReads[3].resolve({threadId:tipId,turnCount:99});
  await waitTip();pointTitle(secondTitle,'pointerout');
  check(secondTitle.title===secondBefore&&titleNodes(tipId).every(node=>!node.title.includes('99 turns')),'a total for a different conversation cannot change either tooltip');
  setLanguage('zh');
  check(!titleReads.length,'tooltip hovers do not request model or tier data for the tip');
  if(recentTotalsTimer)clearTimeout(recentTotalsTimer);
  recentTotalsTimer=0;recentTotalsDirty=false;
  chatTitleDetails.clear();chatTitleTotals.clear();
  const totalFixture=await (async()=>{
    const start=performance.now(),reads=[];
    const settled={threadId:'title-eligible',turnCount:2,totalTokens:4000,outputTokens:600,cacheHitRate:.75,apiUsd:.2};
    projects=[makeProject('Totals'),makeProject('Outside')];
    const old=Date.now()-10*86400000;
    chats=[makeChat('title-eligible','Totals','',{turnId:'a',starred:false}),
      makeChat('title-pin','Totals','',{turnId:'b',codexPinned:true}),
      makeChat('title-manual','Totals','',{turnId:'c',timelineAt:old}),
      makeChat('title-keyword','Totals','',{name:'gone',title:'remove-me'}),
      makeChat('title-excluded','Totals'),
      makeChat('title-old','Totals','',{timelineAt:old}),
      makeChat('title-outside','Outside','',{turnId:'d'})];
    const choose=(id)=>chats.find(chat=>chat.id===id);
    state.recentIncludedChatIds=new Set(['title-manual']);
    state.recentExcludedChatIds=new Set(['title-excluded']);
    Object.assign(state,{recentProjectMode:'groups',recentStarOnly:true,recentStatus:'working',recentExcludedProjectIds:excludeOtherProjects('Totals'),
      recentKeywordRules:[{pattern:'remove-me',mode:'whole'}],chatDays:3,showRecentPinned:true});
    recentCollapsedProjects.add('Totals');
    nativeInvoke=async(command,args)=>{
      if(command==='get_chat_title_totals'){reads.push(args.threadId);return {...settled,threadId:args.threadId};}
      return [];
    };
    recentTiersReady=true;
    const flush=async()=>{
      if(recentTotalsTimer)clearTimeout(recentTotalsTimer);
      await refreshRecentTitleTotals();
    };
    render();
    check(reads.length===0,'render never waits on dynamic background cumulative totals');
    await flush();
    check(reads.slice().sort().join()==='title-eligible,title-manual,title-pin','background covers all basic members across current star/status, Pin and manual scope without reading other projects/expired/removed rows');
    Object.assign(choose('title-eligible'),{title:'renamed',codexUnread:false,folder:'Moved',activityAt:Date.now()});
    scheduleRecentTitleTotals();await flush();
    check(reads.length===3,'rename, read status, folder moves, output clock changes and duplicate scheduling do not recompute totals');
    choose('title-eligible').metricsRevision='request-complete';
    check(chatTitleUsageTip(choose('title-eligible')).includes('API≈$0.20'),'previous valid totals remain while an updated request is pending');
    scheduleRecentTitleTotals();await flush();
    check(reads.slice(3).join()==='title-eligible','a settled request recomputes only its chat');
    state.recentExcludedProjectIds=excludeOtherProjects('Outside');scheduleRecentTitleTotals();await flush();
    check(reads.slice(4).join()==='title-outside','expanding/changing the basic scope only fills the new chat');
    choose('title-eligible').metricsRevision='new-outside-scope';scheduleRecentTitleTotals();await flush();
    check(reads.length===5,'out-of-range chats no longer update automatically');
    await refreshChatTitleTotals(choose('title-eligible'));
    check(reads.slice(5).join()==='title-eligible','structure hover still computes a single out-of-scope chat');
    state.recentKeywordRules=[];
    return {milliseconds:Math.round((performance.now()-start)*10)/10,reads:reads.length};
  })();
  check(totalFixture.reads===6,'Isolated title-totals scope, cache and hover used six mock reads in '+totalFixture.milliseconds+' ms');
  chatTitleDetails.clear();chatTitleTotals.clear();state.showChatModels=true;nativeInvoke=priorTitleInvoke;recentTiersReady=priorTierReady;setTimeout=priorTitleTimeout;clearTimeout=priorTitleClear;
  // Star intersects the current filters before the status view retains any rows.
  projects=[makeProject('StarProject'),makeProject('OtherProject')];
  const starNow=Date.now();
  chats=[makeChat('star-working','StarProject','',{starred:true,working:true}),makeChat('star-unread','StarProject','',{starred:true,codexUnread:true}),makeChat('pin-working','StarProject','',{codexPinned:true,working:true}),makeChat('plain-unread','StarProject','',{codexUnread:true}),makeChat('other-star','OtherProject','',{starred:true,working:true}),makeChat('old-star','StarProject','',{starred:true,timelineAt:starNow-4*86400000,lastActivityAt:starNow-4*86400000})];
  Object.assign(state,{recentStarOnly:false,showRecentPinned:true,recentStatus:'all',recentExcludedProjectIds:excludeOtherProjects('StarProject'),recentProjectMode:'groups',recentChatSort:'status-asc',recentQuery:'',chatDays:3});
  state.recentIncludedChatIds.clear();state.recentExcludedChatIds.clear();recentStatusView={key:'',ids:[]};recentCollapsedProjects.clear();
  document.defaultView.frameElement.style.width='320px';render();
  const starToggle=()=>qs('[data-action="toggle-recent-star"]');
  const statusButton=status=>qs('[data-action="filter-recent-status"][data-status="'+status+'"]');
  const starIds=(...ids)=>idsNow().sort().join(',')===ids.sort().join(',');
  check(starToggle().nextElementSibling===statusButton('all')&&starToggle().getAttribute('aria-pressed')==='false','Star sits immediately left of All and defaults off');
  const starStyle=()=>{const style=getComputedStyle(starToggle().querySelector('.icon'));return [style.color,style.fill];};
  const darkStar=starStyle();check(darkStar.join()===['rgb(242, 213, 123)','rgb(242, 213, 123)'].join(),'dark inactive Star is filled yellow');
  const starHeader=starToggle().closest('.folder-view-label');fitRecentHeader(starHeader);
  check(!starToggle().hidden&&starToggle().getBoundingClientRect().width>0&&starToggle().getBoundingClientRect().right<=statusButton('all').getBoundingClientRect().left,'Star and All retain separate visible hit areas at 320px');
  await click(starToggle());
  check(starStyle().join()===darkStar.join()&&getComputedStyle(starToggle(),'::after').content!=='none','active Star keeps the same fill and adds the underline');
  state.theme='light';render(true);check(starStyle().every(value=>value==='rgb(145, 98, 0)'),'light active Star is solid deep gold');state.theme='dark';render(true);
  check(starIds('star-working','star-unread')&&qs('[data-recent-pin-list] [data-chat="pin-working"]')&&total('StarProject')==='2'&&statusButton('all').getAttribute('aria-pressed')==='true'&&statusButton('all').querySelector('.recent-count').textContent==='2'&&statusButton('working').querySelector('.recent-count').textContent==='1','Star + All intersects lower date and project scope without filtering the Pin section');
  await click(statusButton('working'));
  check(starIds('star-working')&&total('StarProject')==='1'&&starToggle().getAttribute('aria-pressed')==='true','Star + Working shows only the intersection and retains Star');
  await click(starToggle());
  check(starIds('pin-working','star-working')&&statusButton('working').getAttribute('aria-pressed')==='true'&&statusButton('working').querySelector('.recent-count').textContent==='2','disabling Star restores the same Working scope without changing status');
  await click(statusButton('unread'));
  for(const chat of chats.filter(chat=>chat.codexUnread)){
    const before={...chat};chat.codexUnread=false;refreshSourceChatViews([{before,chat}]);
  }
  check(starIds('star-unread','plain-unread'),'unchanged status view retains rows that became read');
  await click(starToggle());
  check(starIds('star-unread')&&statusButton('unread').querySelector('.recent-count').textContent==='0','eligible read row stays while Star removes unstarred retained rows');
  await click(starToggle());
  await click(statusButton('all'));
  const starInvoke=nativeInvoke, priorMcp=codexMcpEnabled, starChatId='star-working';
  const rawStarChat=()=>chats.find(chat=>chat.id===starChatId);
  let mockStarRowPin=rawStarChat().codexPinned,starRowOpens=0;
  const nativePinCalls=[];
  nativeInvoke=async(command,args)=>{
    if(command==='open_chat')starRowOpens++;
    if(command==='run_codex_action'){nativePinCalls.push(args);mockStarRowPin=args.enabled;}
    if(command==='get_catalog_snapshot')return {state:'Ready',projects,chats:chats.map(chat=>({...chat,codexPinned:chat.id===starChatId?mockStarRowPin:chat.codexPinned})),activityPending:[]};
    return null;
  };
  codexMcpEnabled=true;
  Object.assign(state,{projectId:'StarProject',openProjectId:'StarProject',openProjectBranch:AUTO_PROJECT_FOLDER_KEY,projectTreeLocation:{id:'StarProject',branch:AUTO_PROJECT_FOLDER_KEY,entry:'normal'},selectedChatId:'plain-unread',recentProjectMode:'flat'});
  state.openFolders.add(AUTO_PROJECT_FOLDER_KEY);
  const starRows=()=>all('.chat-row[data-chat="'+starChatId+'"]');
  const frontStar=row=>row.querySelector('.chat-star-button');
  const starRow=()=>qs('.recent-regular-list [data-chat="'+starChatId+'"]');
  for(const layout of ['inline','separate']){
    state.projectChatLayout=layout;state.showDateBars=layout==='inline';rawStarChat().title=tierTitle;rawStarChat().turnId='star-turn';cacheTier(starChatId,'star-turn','priority');render();
    const offsets=new Map(starRows().map(row=>[row.closest('.project-recent-list')!==null,row.querySelector('.chat-title').getBoundingClientRect().left-frontStar(row).getBoundingClientRect().left]));
    const checkIcons=(starred,expectedPin)=>{
      check(starRows().length>=2&&rawStarChat().codexPinned===expectedPin,'pinned state and both row locations are preserved: '+layout);
      for(const row of starRows()){
        const button=frontStar(row),glyph=button.querySelector('.icon'),title=row.querySelector('.chat-title');
        const style=getComputedStyle(glyph),buttonBox=button.getBoundingClientRect();
        check(row.querySelectorAll('.chat-star-button').length===1&&!row.querySelector('.structure-chat-icon')&&button.nextElementSibling===title&&button.getAttribute('aria-pressed')===String(starred)&&button.getAttribute('aria-label')===(starred?'取消星标':'加星'),'one labelled Star directly precedes the title');
        check(getComputedStyle(button).opacity==='1'&&(starred?style.fill===style.color:style.fill==='none'),'unhovered row shows the matching solid or outline star');
        check(Math.abs(buttonBox.left+offsets.get(row.closest('.project-recent-list')!==null)-title.getBoundingClientRect().left)<1&&Math.abs((buttonBox.top+buttonBox.bottom-title.getBoundingClientRect().top-title.getBoundingClientRect().bottom)/2)<1,'title starts at a fixed position relative to the centered Star in each layout');
        const stripe=row.querySelector('.chat-status-bar');
        check(!stripe||stripe.getBoundingClientRect().right<=buttonBox.left,'optional date stripe remains before the Star');
      }
      const mark=starRow().querySelector('.chat-speed-tier'),title=mark?.previousElementSibling;
      check(title?.matches('.chat-title')&&title.scrollWidth>title.clientWidth&&mark.getBoundingClientRect().right<=mark.parentElement.getBoundingClientRect().right+1,'long dynamic title preserves the Star and trailing lightning');
    };
    const pinControl=()=>{menuFor(starRow());return qs('#context-menu [data-codexaction="pin"]');};
    checkIcons(true,false);
    await click(frontStar(starRow()));checkIcons(false,false);
    await click(pinControl());checkIcons(false,true);
    await click(frontStar(starRow()));checkIcons(true,true);
    await click(pinControl());checkIcons(true,false);
  }
  check(starRowOpens===0&&state.selectedChatId==='plain-unread'&&nativePinCalls.map(call=>call.enabled).join()==='true,false,true,false','clicking Star never opens a chat or invokes Pin; Pin alone changes the Codex action');
  await click(starToggle());check(!!starRow(),'newly starred row is eligible for the toolbar filter');
  await click(frontStar(starRow()));check(!starRow()&&starToggle().getAttribute('aria-pressed')==='true','unstar removes the row from an active Star filter');
  await click(starToggle());
  nativeInvoke=starInvoke;codexMcpEnabled=priorMcp;
  document.defaultView.frameElement.style.width='420px';
  // A slow badge response must be independent of the startup paint and only ask for listed IDs.
  const originalTierInvoke=nativeInvoke, tierRequests=[],modelReads=[],startupStructure={projectChatLayout:state.projectChatLayout,projectsCollapsed:state.projectsCollapsed};
  recentTierCache.clear();recentTierDirty.clear();recentTiersReady=false;
  const startupNow=Date.now(),startupChat=(id,lastActivityAt)=>({id,title:id,projectId:'Startup',turnId:id+'-turn',createdAt:startupNow-86400000,updatedAt:startupNow,lastActivityAt,working:false,archived:false,codexUnread:false});
  const catalogRows=[startupChat('startup-active',0),startupChat('startup-old',0)];
  const activityRows=[{...catalogRows[0],lastActivityAt:startupNow,working:true,executionStartedAt:startupNow},{...catalogRows[1],lastActivityAt:startupNow-4*86400000}];
  Object.assign(state,{projectId:'Startup',recentExcludedProjectIds:[],recentProjectMode:'flat',recentStatus:'all',chatDays:3,projectChatLayout:'inline',projectsCollapsed:true,showRecentPinned:false});
  let tierReply,tierReject;
  nativeInvoke=async(command,args)=>{
    if(command==='get_catalog_snapshot')return {state:'Ready',projects:[{id:'Startup',name:'Startup',count:2,pathValid:true}],chats:catalogRows,activityPending:[]};
    if(command==='get_chat_activity')return {chats:activityRows,projects:[]};
    if(command==='get_chat_service_tiers' && args.includeTurnDetails){
      const rows=activityRows.filter(row=>args.threadIds.includes(row.id));
      modelReads.push(...rows.map(row=>row.turnId));
      return rows.map(row=>[row.id,row.turnId,null,row.turnId==='startup-active-turn'?{model:'GPT-6.2-sol',effort:'xhigh'}:null]);
    }
    if(command==='get_chat_service_tiers'){tierRequests.push([...args.threadIds]);return new Promise((resolve,reject)=>{tierReply=resolve;tierReject=reject;});}
    return null;
  };
  const start=performance.now();
  await loadNativeSnapshot();const catalogMs=performance.now()-start;
  check(!idsNow().length&&!tierRequests.length,'catalog without dates does not fabricate dynamic membership or start tier reads');
  await flushSourceRefresh();await new Promise(resolve=>document.defaultView.setTimeout(resolve,0));const listMs=performance.now()-start;
  check(starIds('startup-active')&&qs('.project-recent-list [data-chat="startup-active"] .working')&&!qs('.chat-speed-tier')&&tierRequests.length===1&&tierRequests[0].join()==='startup-active','operator can use the activity row before its deferred model and tier arrive '+JSON.stringify(tierRequests));
  const modelLabel=()=>qs('.project-recent-list [data-chat="startup-active"] .chat-turn-model')?.textContent;
  tierReply([['startup-active','startup-active-turn','priority',{model:'GPT-6.2-sol',effort:'xhigh'}]]);await new Promise(resolve=>document.defaultView.setTimeout(resolve,0));const tierMs=performance.now()-start;
  check(qs('.project-recent-list .chat-speed-tier')&&!qs('.project-chat-list .chat-speed-tier'),'only the dynamic copy gains the lightning');
  check(modelLabel()==='6.2-S·x','visible chat receives the model and abbreviated effort without hovering');
  const startupFrame=document.defaultView.frameElement,startupWidth=startupFrame.style.width;
  startupFrame.style.width='320px';
  const label=qs('.project-recent-list [data-chat="startup-active"] .chat-turn-model');
  check(label.getBoundingClientRect().right<=label.parentElement.getBoundingClientRect().right&&label.getBoundingClientRect().width>0&&getComputedStyle(label).color!==getComputedStyle(label.previousElementSibling).color,'model label stays visible with a subdued color in a 320px pane');
  startupFrame.style.width=startupWidth;
  state.chatDays=7;render(true,['.project-recent-panel']);
  check(tierRequests.length===2&&tierRequests[1].join()==='startup-old','expanding days requests only the newly listed ID and reuses the cached first ID');
  tierReply([['startup-old','startup-old-turn','ultrafast',{model:'gpt-6.1-sol',effort:'high'}]]);await new Promise(resolve=>document.defaultView.setTimeout(resolve,0));
  check(qs('.project-recent-list [data-chat="startup-old"] .chat-speed-tier use')?.getAttribute('href')==='#i-lightning-double','a newly listed ID receives its own tier');
  const startupActive=activityRows[0], tierMark=()=>qs('.project-recent-list [data-chat="startup-active"] .chat-speed-tier');
  const tierName=()=>tierMark()?.getAttribute('aria-label');
  const changeTurn=async turnId=>{
    activityRows[0]={...startupActive,turnId};
    queueSourceRefresh({threads:['startup-active']});
    await flushSourceRefresh();
  };
  await changeTurn('delayed-turn');
  check(tierName()==='Fast'&&tierRequests.length===3,'a new turn keeps the last confirmed lightning while its lookup is pending');
  await changeTurn('current-turn');
  check(tierName()==='Fast'&&tierRequests.length===3,'a newer turn keeps the badge while waiting for the already pending lookup');
  tierReply([['startup-active','delayed-turn','default',{model:'gpt-obsolete',effort:'low'}]]);await new Promise(resolve=>document.defaultView.setTimeout(resolve,0));
  check(tierName()==='Fast'&&modelLabel()==='6.2-S·x'&&tierRequests.length===4&&tierRequests[3].join()==='startup-active','a stale reply changes neither the model nor the badge and automatically requests the current turn');
  tierReply([['startup-active','current-turn','ultrafast',{model:'gpt-6.2-astra',effort:'high'}]]);await new Promise(resolve=>document.defaultView.setTimeout(resolve,0));
  check(tierMark()?.querySelector('use')?.getAttribute('href')==='#i-lightning-double'&&tierRequests.length===4,'the current turn renders the correct lightning once');
  activityRows[0]={...activityRows[0],generation:{turnId:'current-turn',at:startupNow+53,config:{model:'gpt-6.2-astra',effort:'high'}}};
  queueSourceRefresh({threads:['startup-active']});await flushSourceRefresh();
  check(modelLabel()==='6.2-A·h'&&modelReads.filter(turn=>turn==='current-turn').length===1,'configuration recorded at +53ms updates from activity without another model read');
  activityRows[0]={...activityRows[0],serviceTier:'priority',model:'unsent'};
  queueSourceRefresh({threads:['startup-active']});
  await flushSourceRefresh();
  check(tierMark()?.getAttribute('aria-label')==='Ultrafast'&&modelLabel()==='6.2-A·h'&&tierRequests.length===4,'changing settings without sending keeps the confirmed model, effort and lightning');
  await changeTurn('next-fast-turn');
  check(tierName()==='Ultrafast'&&tierRequests.length===5,'the new turn keeps Ultrafast until there is a confirmed tier');
  tierReply([['startup-active','next-fast-turn',null]]);
  await new Promise(resolve=>document.defaultView.setTimeout(resolve,0));
  check(tierName()==='Ultrafast'&&tierRequests.length===5,'an unknown tier reply retains the badge without retrying by itself');
  activityRows[0]={...activityRows[0],metricsRevision:'output-in-between'};
  queueSourceRefresh({threads:['startup-active']});
  await flushSourceRefresh();
  check(tierRequests.length===6&&modelLabel()==='6.2-A·h'&&modelReads.filter(turn=>turn==='next-fast-turn').length===1,'ordinary output leaves the last model untouched and does not repeat an unresolved model read');
  activityRows[0]={...activityRows[0],generation:{turnId:'next-fast-turn',at:startupNow+52000,config:{model:'gpt-6.1-sol',effort:'xhigh'}}};
  queueSourceRefresh({threads:['startup-active']});await flushSourceRefresh();
  check(modelLabel()==='6.1-S·x'&&modelReads.filter(turn=>turn==='next-fast-turn').length===1,'configuration recorded at +52s updates while the tier lookup is still pending');
  tierReply([['startup-active','next-fast-turn','priority',{model:'gpt-6.1-sol'}]]);
  await new Promise(resolve=>document.defaultView.setTimeout(resolve,0));
  check(tierMark()?.getAttribute('aria-label')==='Fast','the newly sent turn displays its own tier');
  check(modelLabel()==='6.1-S·x','lightning changes never replace the confirmed model or effort');
  for(const unavailable of ['empty','error']){
    const previous=tierRequests.length;
    await changeTurn(unavailable+'-turn');
    if(unavailable==='empty')tierReply([]);else tierReject(new Error('tier lookup unavailable'));
    await new Promise(resolve=>document.defaultView.setTimeout(resolve,0));
    check(tierName()==='Fast'&&tierRequests.length===previous+1,'an '+unavailable+' tier lookup keeps the confirmed badge and does not auto-retry');
  }
  await changeTurn('standard-turn');
  check(tierName()==='Fast','Fast remains until the Standard turn is confirmed');
  tierReply([['startup-active','standard-turn','default']]);
  await new Promise(resolve=>document.defaultView.setTimeout(resolve,0));
  check(!tierMark(),'a confirmed Standard turn clears the badge');
  await changeTurn('after-standard-turn');
  tierReply([['startup-active','after-standard-turn',null]]);
  await new Promise(resolve=>document.defaultView.setTimeout(resolve,0));
  check(!tierMark(),'an unresolved turn after confirmed Standard never brings an older lightning back');
  activityRows[0]=startupActive;
  checks.push('Isolated DOM / mock native responses: catalog '+catalogMs.toFixed(1)+'ms, working row without mark '+listMs.toFixed(1)+'ms, mark '+tierMs.toFixed(1)+'ms');
  recentTiersReady=false;recentTierCache.clear();recentTierDirty.clear();nativeInvoke=originalTierInvoke;Object.assign(state,startupStructure);

  // Compare the same on-screen membership with and without early startup rows.
  const profileInvoke=nativeInvoke;
  for(const mode of ['before','cold','warm']){
    const first={...activityRows[0],title:'First confirmed'},last={...startupChat('startup-receipt',startupNow),turnId:null,title:'Last received input',lastInputAt:startupNow};
    Object.assign(state,{chatDays:3,recentStatus:'all',recentExcludedProjectIds:[],projectRecentMode:'flat',projectRecentLinked:false});
    nativeLoaded=false;nativeSourceSignature='';startupRecentPending=true;recentTiersReady=false;pendingHistoryRefresh=false;pendingActivityIds.clear();pendingHistoryIds.clear();
    const opened=[];let requests=0;
    nativeInvoke=async(command,args)=>{
      if(command==='get_catalog_snapshot')return {state:'Ready',projects:[{id:'Startup',name:'Startup',count:2,pathValid:true}],chats:[mode==='before'?{...first,lastActivityAt:0,working:false}:first,mode==='warm'?last:{...last,lastActivityAt:0}],activityPending:[]};
      if(command==='get_chat_activity'){
        requests++;
        return {chats:mode==='warm'||requests>1?[]:[first,last],projects:[],startupMore:mode==='cold'&&requests===1};
      }
      if(command==='open_chat')opened.push(args.threadId);
      return null;
    };
    const origin=performance.now();
    await loadNativeSnapshot();
    if(mode==='before') {check(!idsNow().length,'baseline has no real activity until the first full response');await flushSourceRefresh();}
    const firstRow=qs('.project-recent-list [data-chat="startup-active"]');check(firstRow?.getBoundingClientRect().width>0,'first verified working row is laid out');
    const firstShown=performance.now()-origin;
    await click(firstRow);
    const firstClick=performance.now()-origin;
    if(mode!=='before')await flushSourceRefresh();
    check(starIds('startup-active','startup-receipt'),'final dynamic membership matches between startup strategies');
    const lastShown=performance.now()-origin;
    await click(qs('.project-recent-list [data-chat="startup-receipt"]'));
    check(opened.includes('startup-active')&&opened.includes('startup-receipt'),'both startup rows passed the real click-handler path');
    checks.push('Startup comparison mock native '+mode+': first DOM '+firstShown.toFixed(1)+'ms / click '+firstClick.toFixed(1)+'ms, final DOM '+lastShown.toFixed(1)+'ms / click '+(performance.now()-origin).toFixed(1)+'ms');
    if(mode==='cold'&&pendingHistoryRefresh)await flushSourceRefresh();
  }
  recentTiersReady=false;recentTierCache.clear();recentTierDirty.clear();nativeInvoke=profileInvoke;
  const speedA=makeChat('speed-A','Startup','',{working:true,executionStatus:'inProgress',turnId:'a-2',executionStartedAt:4000});
  const speedB=makeChat('speed-B','Startup','',{working:true,executionStatus:'inProgress',turnId:'b-1',executionStartedAt:4000});
  const speedTurn=(turnId,fields={})=>({turnId,metrics:{},latestRequest:null,...fields});
  const oldSpeed=speedTurn('a-1',{recentRequestSpeed:38,observedEndAt:3500,latestRequest:{cacheHitRate:.80,outputTokens:76}});
  const previousTurnSpeed={speed:38,endedAt:3500};
  const newSpeed=speedTurn('a-2',{previousTurnSpeed,observedStartAt:4100});
  const measuredSpeed={...newSpeed,recentRequestSpeed:45,latestRequest:{cacheHitRate:.99,outputTokens:45}};
  const speedResponse=(threadId,turn)=>({threadId,asOf:6000,latestTurnId:turn.turnId,turns:[turn]});
  const speedReads=[];
  nativeInvoke=async(command,args)=>command==='get_chat_metrics'?new Promise(resolve=>speedReads.push({args,resolve})):null;
  const startSpeed=chat=>{state.selectedChatId=chat.id;return loadSelectedChatMetrics(chat.id,true);};
  const replySpeed=async(chat,turn)=>{const done=startSpeed(chat);const read=speedReads.at(-1);check(read.args.threadId===chat.id,'selected speed requests the correct chat');read.resolve(speedResponse(chat.id,turn));await done;updateStatusChat();};
  const statusValues=()=>qs('.status-metrics .status-values');
  chats=[speedA,speedB];chatMetrics.clear();render();
  await replySpeed(speedA,newSpeed);
  check(statusValues().textContent==='—·38t/s·—'&&statusValues().title.includes('上一轮')&&runningMetricsText().includes('—'),'only the selected display uses the previous 38; cache, tokens and Σ stay unknown');
  speedA.turnId=null;
  await replySpeed(speedA,oldSpeed);
  check(statusValues().textContent==='—·38t/s·—'&&statusValues().title.includes('上一轮')&&qs('.status-metrics').dataset.turnId==='','pending turn with a proven older snapshot labels its speed as previous');
  await replySpeed(speedA,measuredSpeed);
  check(statusValues().textContent==='—·38t/s·—'&&runningMetricsText().includes('—'),'before the turn ID arrives, an already measured new turn still provides only its confirmed predecessor');
  speedA.turnId='a-2';
  await replySpeed(speedA,measuredSpeed);
  check(statusValues().textContent==='—·45t/s·99.00%'&&!statusValues().title.includes('上一轮')&&runningMetricsText().includes('45 t/s'),'first own settlement replaces 38 with 45 immediately in the selected display');
  speedA.turnId='a-1';
  const staleTurn=startSpeed(speedA), staleRead=speedReads.at(-1);
  speedA.turnId='a-2';
  const reselection=loadSelectedChatMetrics(speedA.id);
  speedReads.at(-1).resolve(speedResponse(speedA.id,measuredSpeed));await reselection;
  staleRead.resolve(speedResponse(speedA.id,oldSpeed));await staleTurn;updateStatusChat();
  check(statusValues().textContent==='—·45t/s·99.00%'&&!statusValues().title.includes('上一轮'),'late old-turn reply after a current result leaves current speed and cache intact');
  const lateOld=startSpeed(speedA), lateRead=speedReads.at(-1);
  await replySpeed(speedB,speedTurn('b-1'));
  lateRead.resolve(speedResponse(speedA.id,oldSpeed));await lateOld;updateStatusChat();
  check(statusValues().textContent==='—·—·—'&&qs('.status-metrics').dataset.id===speedB.id,'first turn has no fallback and a late response for A cannot replace B');
  speedA.turnId='a-3';
  await replySpeed(speedA,speedTurn('a-3'));
  check(statusValues().textContent==='—·—·—','a predecessor without samples never skips back to a measured cached turn');
  {
  const makeWorker=(id,parentId)=>({id,parentId,title:id,turnId:id+'-turn',working:true,metricsRevision:'1'});
  const agent=makeWorker('Agent One',speedA.id),nested=makeWorker('Agent Nested',agent.id),unknown=makeWorker('Agent Unknown',speedB.id);
  const parentTitle='Parent conversation '.repeat(20).trimEnd();
  speedA.turnId='a-2';speedA.title=parentTitle;
  Object.assign(state,{selectedChatId:'',projectId:'Startup',recentStatus:'all',recentStarOnly:false,recentExcludedProjectIds:[],chatDays:3,recentProjectMode:'flat',showRecentPinned:true});
  document.defaultView.frameElement.style.width='320px';
  let workers=[];
  speedAgentIds=new Set([agent.id,nested.id,unknown.id]);
  const workerSpeeds=new Map([[speedA.id,45],[agent.id,12],[nested.id,0]]);
  const workerReads=[];
  nativeInvoke=async(command,args)=>{
    if(command==='get_chat_activity')return {chats:[],projects:[],speedAgents:workers};
    if(command==='get_chat_service_tiers')return [[speedA.id,speedA.turnId,'ultrafast']];
    if(command==='get_chat_metrics'){
      workerReads.push(args.threadId);
      return speedResponse(args.threadId,speedTurn(args.turnId,{recentRequestSpeed:workerSpeeds.get(args.threadId)}));
    }
    return null;
  };
  const updateWorkers=async()=>{
    queueSourceRefresh({threads:[agent.id],history:true});
    await flushSourceRefresh();
    await refreshRunningChatMetrics();
    updateStatusChat();
  };
  const sigma=()=>qs('.status-metrics-total'),workerTip=()=>qs('#running-metrics-tip');
  const line=id=>qs('.project-recent-list .chat-row[data-chat="'+id+'"] .chat-title-line');
  const count=id=>line(id)?.querySelector('.chat-agent-count')?.textContent;
  render();await updateWorkers();
  const stableLine=line(speedA.id);
  check(!!stableLine&&!count(speedA.id)&&sigma().textContent==='Σ(2) 45 t/s','zero child agents reserve no title suffix or Σ separator');
  workers=[agent,nested,agent,unknown];await updateWorkers();
  check(line(speedA.id)===stableLine&&count(speedA.id)==='|2'&&count(speedB.id)==='|1','child-only refresh keeps the existing row and assigns the counts to distinct parents');
  recentTiersReady=true;await refreshRecentTiers();recentTiersReady=false;
  check(stableLine.querySelector('.chat-agent-count').nextElementSibling?.matches('.chat-speed-tier'),'a delayed lightning lookup inserts its icon after the existing agent count');
  check(sigma().textContent==='Σ(2|3) 57 t/s'&&workerReads.filter(id=>id===agent.id).length===1,'Σ includes both active conversations and three unique agents, and sums 45+12+0: '+sigma().textContent+' / '+workerReads.join(','));
  check(workerTip().textContent.includes(parentTitle+'45.0t/sAgent One12.0t/sAgent Nested0.0t/s')&&workerTip().textContent.includes(speedB.title+'—Agent Unknown—')&&workerTip().querySelectorAll('.running-metrics-title')[2].style.paddingInlineStart==='24px','Σ details nest each child with its own speed and show a missing sample');
  check(!qs('[data-chat="Agent One"]')&&sigma().getBoundingClientRect().right<=qs('.status-chat').getBoundingClientRect().right+1,'agents stay out of the main list and Σ fits at 320px');
  for(const pinned of [false,true])for(const mode of ['groups','blocks','flat','hidden']){
    speedA.codexPinned=pinned;state.recentProjectMode=mode;render();
    const titleLine=line(speedA.id),label=titleLine.querySelector('.chat-title'),suffix=label.nextElementSibling,flash=suffix?.nextElementSibling;
    check(suffix?.textContent==='|2'&&flash?.matches('.chat-speed-tier')&&label.title.split('\n')[0]===chatTitleTip(speedA)&&all('.project-chat-list [data-chat="'+speedA.id+'"]').every(row=>row.querySelector('.chat-agent-count')?.textContent==='|2'),'dynamic and structural titles share the agent count: '+pinned+'/'+mode);
    check(label.scrollWidth>label.clientWidth&&flash.getBoundingClientRect().right<=titleLine.getBoundingClientRect().right+1&&parseFloat(getComputedStyle(suffix).fontSize)<parseFloat(getComputedStyle(label).fontSize),'long titles leave room for both the smaller suffix and lightning at 320px');
  }
  speedA.working=false;speedB.working=false;
  workers=[{...agent,working:false},nested,unknown];
  await updateWorkers();
  check(sigma().textContent==='Σ(0|2) 0 t/s'&&count(speedA.id)==='|1'&&count(speedB.id)==='|1'&&workerTip().textContent.includes(parentTitle+'Agent OneAgent Nested0.0t/s'),'ended parent still shows its live nested count and a measured child zero is valid');
  workers=[unknown];await updateWorkers();
  check(sigma().textContent==='Σ(0|1) —'&&!count(speedA.id)&&count(speedB.id)==='|1'&&line(speedA.id).querySelector('.chat-title').nextElementSibling?.matches('.chat-speed-tier'),'only an active unknown child leaves the sum unknown; a zero suffix has no slot before the lightning');
  workers=[];await updateWorkers();
  check(sigma().textContent==='Σ(0) 0 t/s'&&!workerTip().textContent&&!count(speedB.id),'when the last child ends the counts, total and tooltip clear together');
  speedAgentIds.clear();document.defaultView.frameElement.style.width='420px';
  }
  nativeInvoke=profileInvoke;chatMetrics.clear();
  {
    const before=nativeInvoke,now=Date.now();
    const rawProject=(id,name)=>({id,name,path:'D:/'+id,pathValid:true,count:1});
    const rawChat=(projectId,working=false,lastActivityAt=now)=>({id:'filter-'+projectId,projectId,title:projectId,working,
      executionStatus:working?'inProgress':'completed',lastActivityAt,activityAt:lastActivityAt,lastUserMessageAt:lastActivityAt});
    const oldProject='legacy-unchecked', first='legacy-selected', running='new-live', closed='new-offline';
    let catalog=[rawProject(first,'First'),rawProject(oldProject,'Same')],rows=[rawChat(first),rawChat(oldProject,true)];
    nativeInvoke=async command=>command==='get_catalog_snapshot'?{state:'Ready',projects:catalog,chats:rows}
      :command==='get_chat_activity'?{chats:[],projects:[]}:null;
    const picks=()=>all('[data-picker="recent-project"] [data-action="pick-project"]');
    const choice=id=>picks().find(node=>node.dataset.value===id);
    const checked=id=>choice(id)?.getAttribute('aria-selected');
    const visible=id=>idsNow().includes('filter-'+id);
    const refresh=async()=>{queueSourceRefresh({catalog:true});await flushSourceRefresh();};
    const restart=async preferences=>{
      state.recentExcludedProjectIds=loadRecentProjectExclusions(preferences);
      nativeLoaded=false;nativeSourceSignature='';projects=[];chats=[];
      recentStatusView={key:'',ids:[]};
      await loadNativeSnapshot();
    };
    const saved=()=>JSON.parse(localStorage.getItem(PREFERENCES_KEY));
    Object.assign(state,{recentStatus:'all',recentStarOnly:false,recentQuery:'',chatDays:3,showRecentPinned:false,recentProjectMode:'flat'});
    state.recentIncludedChatIds.clear();state.recentExcludedChatIds.clear();
    await restart({projectFilterVersion:2,recentProjectFilter:[first],recentProjectOrder:[first,oldProject]});
    check(checked(first)==='true'&&checked(oldProject)==='false'&&!visible(oldProject),'legacy partial selection preserves previously seen unchecked projects');
    catalog.push(rawProject(running,'Same'));rows.push(rawChat(running,true));await refresh();
    check(checked(running)==='true'&&checked(oldProject)==='false'&&visible(running),'a same-named new project is checked during a catalog refresh');
    await click(choice(running));
    check(!visible(running)&&saved().recentExcludedProjectIds.includes(running),'unchecking a project immediately removes its rows and saves its ID');
    catalog=catalog.map(p=>p.id===running?{...p,name:'Renamed'}:p);
    rows=rows.map(row=>row.projectId===running?rawChat(running,true,now-8*86400000):row);await refresh();
    check(checked(running)==='false'&&!visible(running),'an out-of-date project remains available in the picker with its saved check state');
    await click(choice(first));await click(choice(first));
    check(saved().recentExcludedProjectIds.includes(running),'toggling the remaining visible project does not erase a hidden exclusion');
    const beforeRestart=saved();
    catalog.push(rawProject(closed,'Offline'));rows=rows.map(row=>row.projectId===running?rawChat(running,true):row);rows.push(rawChat(closed));
    await restart(beforeRestart);
    check(checked(running)==='false'&&choice(running).textContent.includes('Renamed')&&checked(closed)==='true'&&visible(closed),'restart preserves an exclusion across rename and admits a project created while closed');
    await click(choice(running));await restart(saved());
    check(checked(running)==='true'&&visible(running)&&!visible(oldProject),'rechecking survives restart without clearing other exclusions');
    await click(qs('[data-action="filter-recent-status"][data-status="working"]'));
    check(visible(running)&&!visible(closed)&&!visible(oldProject),'project ticks combine with the existing status filter');
    rows=rows.map(row=>row.projectId===running?rawChat(running,true,now-8*86400000):row);await refresh();
    check(!visible(running)&&!visible(closed)&&!visible(oldProject),'project ticks do not bypass the current date filter');
    nativeInvoke=before;
  }
  {
    const oldInvoke=nativeInvoke, oldRevision=chatTreeRevision;
    const p='TreeProject', other='SameNameOther';
    projects=[makeProject(p,[],{name:'同名'}),makeProject(other,[],{name:'同名'})];
    const treeChat=(id,title,folder='',extra={})=>makeChat(id,p,folder,{title,projectMembership:p,...extra});
    const [a,b,c,d,e]=['discussion','issue','reproduce','check','next'];
    const base=Date.now();
    chats=[treeChat(a,'讨论','',{lastInputAt:base-5000}),treeChat(b,'状态栏卡顿','',{lastInputAt:base-4000}),
      treeChat(c,'复现','',{lastInputAt:base-3000}),treeChat(d,'检查桌面窄窗口内的很长对话标题','验证/桌面',{lastInputAt:base-2000,working:true,waitingForInput:true,starred:true}),
      treeChat(e,'下一个独立分支','',{lastInputAt:base-1000}),makeChat('foreign',other,'',{projectMembership:other}),treeChat('unknown','尚未同步','',{projectMembership:null})];
    const resolution={};let rev=0, committed={}, opens=0, mutations=0;
    nativeInvoke=async(command,args)=>{
      if(command==='open_chat')opens++;
      if(command==='open_chat_tree_picker')return mountChatTreePicker(args.offer);
      if(command!=='change_chat_tree')return null;
      mutations++;
      const ids=[...args.ids,...(args.parentId?[args.parentId]:[])];
      if(ids.some(id=>(resolution[id]??chats.find(chat=>chat.id===id)?.projectMembership)!==p))throw {code:'different_project'};
      const selection=chatBranchSelection(args.ids);
      if(!selection)throw {code:'membership_unknown'};
      if(args.parentId&&chatTreeDescendants(selection.roots,state.chatParents).has(args.parentId))throw {code:'cycle'};
      if(args.parentId&&selection.roots.some(id=>state.chatParents.get(id)===args.parentId))throw {code:'target_current_parent'};
      let roots=selection.roots;
      if(args.action.startsWith('chat-tree-dissolve')){
        if(args.revision!==rev)throw {code:'tree_changed'};
        roots=[...state.chatParents].filter(([,parent])=>selection.roots.includes(parent)).map(([id])=>id);
        if(args.action==='chat-tree-dissolve-all')roots=chatTreeDescendants(roots,state.chatParents);
      }
      for(const id of roots) {
        if(args.parentId)committed[id]=args.parentId;else delete committed[id];
      }
      return {revision:++rev,parents:{...committed}};
    };
    chatTreeRevision=-1;state.chatParents=new Map();state.collapsedChatBranches.clear();
    state.projectId=p;state.selectedChatId=a;state.recentSelectedChatId=a;state.selectedChatIds.clear();
    state.projectChatLayout='separate';state.projectsCollapsed=state.projectChatsCollapsed=false;
    state.recentProjectMode='flat';state.recentChatSort='custom';state.showRecentPinned=false;
    state.recentChatOrder=[a,b,c,d,e];state.recentStatus='all';state.chatDays=3;state.recentExcludedProjectIds=[];
    state.recentKeywordRules=[];state.recentIncludedChatIds.clear();state.recentExcludedChatIds.clear();state.recentStarOnly=false;
    state.localChatFolders=new Set([chatFolderKey(p,'验证'),chatFolderKey(p,'验证/桌面')]);
    state.openChatFolders=new Set(state.localChatFolders);
    recentStatusView={key:'',ids:[]};recentCollapsedProjects.clear();recentReadHolds.clear();render();
    const recent='.project-recent-list',structure='.project-chat-structure';
    const row=(scope,id)=>qs(scope+' [data-chat="'+id+'"]');
    const depth=(scope,id)=>all(scope+' [data-chat="'+id+'"]').map(item=>item.dataset.chatDepth).sort((a,b)=>Number(b)-Number(a))[0];
    const button=(scope,id)=>row(scope,id)?.querySelector('[data-action="toggle-chat-branch"]');
    const treeMenu=(scope,id)=>{
      menuFor(row(scope,id));
      const submenu=all('#context-menu .context-submenu').filter(group=>group.querySelector('.context-submenu-trigger span').textContent==='对话树');
      check(submenu.length===1&&[...submenu[0].querySelectorAll('[data-menu-action]')].map(item=>item.textContent).join(',')==='挂载到…,移到顶层,解散子对话','three exact tree actions in one submenu '+scope);
      return submenu[0];
    };
    const chooseAction=async(scope,id,mode)=>{
      const submenu=treeMenu(scope,id);await click(submenu.querySelector('.context-submenu-trigger'));
      await click(submenu.querySelector('[data-menu-action="chat-tree-'+mode+'"]'));
    };
    const search=value=>{const input=qs('#target-picker input');input.value=value;fire(input,'input');};
    const target=id=>qs('#target-picker [data-action="select-chat-tree-target"][data-value="'+id+'"]');
    const confirm=()=>qs('#target-picker [data-action="confirm-chat-tree-target"]');
    const pick=async(parent)=>{
      if(!target(parent))search(chats.find(chat=>chat.id===parent).title);
      const before=mutations;await click(target(parent));
      check(!confirm().disabled&&mutations===before&&qs('#target-picker').open,'picking a title waits for explicit confirmation');
      await click(confirm());
    };
    const setParent=async(scope,id,parent)=>{await chooseAction(scope,id,'attach');await pick(parent);};
    await chooseAction(structure,b,'attach');
    const root=qs('.chat-tree-project-root'),rootArrow=root.querySelector('button');
    check(root.querySelector('.project-icon use').getAttribute('href')===project(p).querySelector('.project-icon use').getAttribute('href')&&root.textContent.trim()==='同名'&&!root.querySelector('[data-action="select-chat-tree-target"]')&&rootArrow.getAttribute('aria-expanded')==='true','project root uses the real name and Projects icon and cannot be selected');
    check(!target('foreign')&&!target('unknown')&&target(b).disabled&&confirm().disabled,'picker rejects same-name foreign project, unknown membership, and self');
    await click(rootArrow);
    check(!target(a)&&confirm().disabled,'root arrow collapses the tree without choosing anything');
    await click(qs('.chat-tree-project-root button'));
    await pick(a);
    await setParent(recent,c,b);await setParent(recent,d,c);
    check(mutations===3&&opens===0&&state.selectedChatId===a&&Object.entries(committed).length===3,'real right-click/picker events update shared relations only');
    check(depth(structure,b)===undefined,'selecting a parent does not automatically reveal its children');
    await click(button(structure,a));await click(button(structure,b));await click(button(structure,c));
    const recentDepths=[a,b,c,d].map(id=>depth(recent,id)).join(','),structureDepths=[a,b,c,d].map(id=>depth(structure,id)).join(',');
    check(recentDepths==='0,1,2,3'&&structureDepths==='0,1,2,3','four levels agree in dynamic and Chats');
    const parentChat=chats.find(chat=>chat.id===a), leafChat=chats.find(chat=>chat.id===d), parentRow=row(recent,a);
    parentChat.turnId='tree-parent-fast';
    const parentTitle=parentRow.querySelector('.chat-title');
    const parentBadges=()=>parentRow.querySelector('.chat-branch-badges');
    check(parentTitle.nextElementSibling===parentBadges()&&parentBadges().querySelector('.waiting-input .project-badge-value').textContent==='1','expanded parent shows matching descendant state after its title');
    const treeInvoke=nativeInvoke;
    nativeInvoke=async(command,args)=>command==='get_chat_service_tiers'?[[a,parentChat.turnId,'priority']]:treeInvoke(command,args);
    recentTiersReady=true;await refreshRecentTiers();
    nativeInvoke=treeInvoke;
    check(parentRow.querySelector('.chat-speed-tier')?.nextElementSibling===parentBadges(),'a late lightning mark lands before descendant badges');
    const activeLeaf={...leafChat};
    Object.assign(leafChat,{working:false,waitingForInput:false});
    refreshSourceChatViews([{before:activeLeaf,chat:leafChat}]);
    check(parentBadges().getClientRects().length===0&&parentRow.querySelector('.chat-title')===parentTitle,'descendant badges update in place and occupy no space when counts clear');
    const idleLeaf={...leafChat};Object.assign(leafChat,activeLeaf);
    refreshSourceChatViews([{before:idleLeaf,chat:leafChat}]);
    const showBars=state.showDateBars;
    const originalTimeWidth=state.projectRecentTimeWidth,originalProjectWidth=state.projectRecentProjectWidth,originalFont=state.fontRow;
    state.projectRecentTimeWidth=47;state.projectRecentProjectWidth=82;
    const elapsed=executionClockNow-64_000, ordinaryWork=treeChat('ordinary-work','普通对话','',{working:true,executionStartedAt:elapsed});
    const siblingLeaf=treeChat('same-depth-leaf','同层叶子','');
    chats.push(ordinaryWork,siblingLeaf);
    state.chatParents.set(siblingLeaf.id,a);
    Object.assign(chats.find(chat=>chat.id===d),{turnId:'branch-turn',executionStartedAt:elapsed,waitingForInput:false});recentTierCache.set(d,{turn:'branch-turn',tier:'priority'});
    for (const allChats of [false,true]) for (const pinned of [false,true]) for (const mode of ['flat','blocks','groups','hidden']) for (const font of [12,16]) for(const bars of [false,true]) {
      state.allChatsOpen=allChats;
      state.fontRow=font;
      state.showRecentPinned=pinned;state.recentProjectMode=mode;state.showDateBars=bars;
      for (const chat of chats)if(chat.projectId===p)chat.codexPinned=pinned;
      const area='.recent-regular-list';
      document.defaultView.frameElement.style.width='320px';render(true);
      if(pinned)check([a,b,c,d].every(id=>{const pin=row('.recent-pinned-items',id);return pin&&!pin.querySelector('.recent-tree-slot button')&&!pin.hasAttribute('data-chat-depth');}),'the Pin section displays mounted chats as independent rows');
      const parent=row(area,a), middle=row(area,b), leaf=row(area,d), gx=(row,key)=>row.querySelector(key).getBoundingClientRect().left;
      const plain=row(area,ordinaryWork.id);
      plain.style.contentVisibility=leaf.style.contentVisibility='visible';
      const aligned=mode==='groups'||mode==='hidden',work=leaf.querySelector('.recent-work-lead'), star=leaf.querySelector('.chat-star-button');
      const arrowDelta=gx(middle,'.recent-tree-slot')-gx(parent,'.recent-tree-slot');
      check(arrowDelta===(aligned?12:0)&&!!middle.querySelector('.recent-tree-slot button')&&!leaf.querySelector('.recent-tree-slot button'),'arrow slots follow the whole conversation line only in visible P modes '+pinned+'/'+mode);
      if(!allChats&&!pinned&&mode==='groups'&&!bars){
        const slot=parent.querySelector('.recent-tree-slot'),arrow=slot.querySelector('.icon');
        check(slot.getBoundingClientRect().width===font&&arrow.getBoundingClientRect().width===font&&fixedArrow(slot.querySelector('button'))&&fixedArrow(middle.querySelector('.chat-branch-disclosure')),'root and child use the same arrow and size: '+font);
      }
      check(!leaf.querySelector('.global-chat-project')?.textContent&&(aligned?work.previousElementSibling?.matches('.recent-tree-slot'):!work.previousElementSibling),'mounted rows omit project text and place status directly after the arrow slot '+pinned+'/'+mode);
      const stripe=leaf.querySelector('.chat-status-bar');
      check(bars?stripe.parentElement===star.parentElement&&stripe.nextElementSibling===star&&stripe.getBoundingClientRect().right<=star.getBoundingClientRect().left:!stripe,'child stripe travels directly before Star and vanishes when disabled '+allChats+'/'+pinned+'/'+mode+'/'+bars);
      check(leaf.querySelector('.chat-title').getBoundingClientRect().left>middle.querySelector('.chat-title').getBoundingClientRect().left&&middle.querySelector('.chat-title').getBoundingClientRect().left>parent.querySelector('.chat-title').getBoundingClientRect().left,'successive tree depth indents the title '+allChats+'/'+pinned+'/'+mode);
      if(aligned&&bars){
        const sibling=row(area,siblingLeaf.id);
        check(middle.querySelector('.chat-branch-disclosure')&&sibling.querySelector('.chat-branch-spacer:empty')&&
          Math.abs(gx(middle,'.chat-status-bar')-gx(sibling,'.chat-status-bar'))<1,
          'same-depth branch and leaf align stripes '+allChats+'/'+pinned+'/'+mode);
      }
      check(leaf.querySelectorAll('.chat-work-cell').length===1&&middle.querySelectorAll('.chat-work-cell').length===1&&!!middle.querySelector('.chat-work-day')&&!!work.querySelector('.chat-work-status.timed')&&work.getBoundingClientRect().right<=star.getBoundingClientRect().left,'date or working status appears exactly once before the title '+pinned+'/'+mode);
      const time=work.querySelector('.chat-work-time'), range=document.createRange();range.selectNodeContents(time);
      const statusBox=work.querySelector('.chat-work-status').getBoundingClientRect(), timeBox=time.getBoundingClientRect();
      const plainCell=plain.querySelector('.chat-work-cell'), childCell=work.querySelector('.chat-work-cell');
      const cellStyle=getComputedStyle(childCell),plainStyle=getComputedStyle(plainCell);
      const differences=['display','gridTemplateRows','font','color','padding'].filter(property=>cellStyle[property]!==plainStyle[property]);
      const sameMarkup=childCell.isEqualNode(plainCell);
      check(sameMarkup&&!differences.length&&cellStyle.width===plainStyle.width,'mounted and ordinary working cells share markup, font and width: '+JSON.stringify({pinned,mode,font,sameMarkup,differences,width:cellStyle.width,plainWidth:plainStyle.width}));
      check(statusBox.bottom<=timeBox.top&&Math.abs(cx(time)-cx(work.querySelector('.chat-work-status')))<1,'mounted status is centered over elapsed time');
      check([middle,leaf].every(row=>row.getBoundingClientRect().height===parent.getBoundingClientRect().height),'all mounted depths use the normal row height at '+pinned+'/'+mode+'/'+font);
      check(time.textContent.trim()&&range.getBoundingClientRect().right<=work.getBoundingClientRect().right+1,'the actual running duration fits in the mounted row '+pinned+'/'+mode+' text='+JSON.stringify(time.textContent)+' timeRight='+range.getBoundingClientRect().right+' workRight='+work.getBoundingClientRect().right+' workWidth='+work.getBoundingClientRect().width+' timeDisplay='+getComputedStyle(time).display+' lineWidth='+leaf.querySelector('.chat-title-line').getBoundingClientRect().width);
      const mark=leaf.querySelector('.chat-speed-tier'), title=leaf.querySelector('.chat-title');
      check(Math.abs(title.getBoundingClientRect().left-star.getBoundingClientRect().right-2)<1,'mounted title starts 2px after its star button');
      const parentLine=parent.querySelector('.chat-title-line'),parentStar=parentLine.querySelector('.chat-star-button');
      check(parentStar.getBoundingClientRect().width===star.getBoundingClientRect().width,'parent and child retain the same Star hit width');
      check(mark?.previousElementSibling===title&&title.getBoundingClientRect().width>=12&&mark.getBoundingClientRect().right<=leaf.getBoundingClientRect().right,'mounted title and its lightning have visible space at 320px '+pinned+'/'+mode+' titleWidth='+title.getBoundingClientRect().width);
      if(mode==='flat'||mode==='blocks')check(gx(parent,'.global-chat-project')===gx(leaf,'.global-chat-project'),'the blank project column retains its original alignment');
    }
    const hasWeight=(item,selector,weight)=>getComputedStyle(item.querySelector(selector)).fontWeight===weight;
    check(['.recent-regular-list','.recent-pinned-items'].every(scope=>
      hasWeight(row(scope,a),'.chat-title','600')&&hasWeight(row(scope,d),'.chat-title','400')&&
      hasWeight(row(scope,d),'.chat-work-time','400')),'mounted title and time stay regular in both list copies with bold enabled');
    state.allChatsOpen=false;
    chats=chats.filter(chat=>chat!==ordinaryWork&&chat!==siblingLeaf);
    state.chatParents.delete(siblingLeaf.id);
    chats.find(chat=>chat.id===d).waitingForInput=true;
    for (const chat of chats)chat.codexPinned=false;
    state.recentProjectMode='flat';state.showRecentPinned=false;state.showDateBars=showBars;state.fontRow=originalFont;
    state.projectRecentTimeWidth=originalTimeWidth;state.projectRecentProjectWidth=originalProjectWidth;
    document.defaultView.frameElement.style.width='420px';render(true);
    const copies=all(structure+' [data-chat="'+d+'"]');
    check(copies.length===2&&copies.some(item=>item.dataset.chatDepth==='0')&&copies.some(item=>item.querySelector('.chat-branch-origin')?.textContent==='验证/桌面')&&copies.every(item=>hasWeight(item,'.chat-title','400')),'both structural copies of a cross-folder child stay regular, including the linked copy with origin');
    await click(button(recent,a));
    check(!row(recent,b)&&!!row(structure,b)&&button(recent,a).getAttribute('aria-expanded')==='false'&&badgeValues(row(recent,a))[0]===1,'folded dynamic branch keeps descendant reminder without folding Chats');
    button(recent,a).focus();fire(button(recent,a),'keydown',{key:'ArrowRight'});
    check(!!row(recent,b)&&document.activeElement===button(recent,a),'keyboard disclosure opens and retains its focus');
    fire(button(recent,a),'keydown',{key:'ArrowLeft'});
    const prefs=JSON.parse(localStorage.getItem(PREFERENCES_KEY));
    check(prefs.collapsedChatBranches.includes(row(recent,a).dataset.chatBranch)&&!prefs.chatParents,'entry collapse persists separately from authoritative relationships');
    state.projectChatLayout='inline';state.openProjectId=p;state.openProjectBranch='';render();
    const inline='.inline-project-chats';
    check(depth(inline,b)==='1'&&depth(inline,c)===undefined,'inline defaults to direct children without inheriting separate Chats manual expansion');
    await click(button(inline,b));await click(button(inline,c));
    check(depth(inline,c)==='2','inline keeps its own explicitly expanded relationship');
    const originalTreeChats=chats, recencySibling=treeChat('recent-sibling','同级分支');
    const treeTimes={[a]:1000,[b]:1000,[c]:1000,[d]:3000,[e]:4000,[recencySibling.id]:3500};
    chats=[...chats,recencySibling].map(chat=>chat.id in treeTimes?{
      ...chat,activityAt:base+treeTimes[chat.id],timelineAt:base+treeTimes[chat.id],
      lastInputAt:base-5000,lastUserMessageAt:base-5000,...(chat.id===a?{working:true}:{})
    }:chat);
    state.chatParents.set(recencySibling.id,a);
    for(const [layout,scope] of [['separate',structure],['inline',inline]]){
      state.projectChatLayout=layout;render();
      const order=level=>all(scope+' .project-chat-list > [data-chat-depth="'+level+'"]').map(item=>item.dataset.chat).join(',');
      check(order(0).startsWith(e+','+a)&&order(1).startsWith(recencySibling.id+','+b),'Chats starts each sibling list by subtree update '+layout);
      const badgeInPlace=()=>{
        const parent=row(scope,a),title=parent.querySelector('.chat-title');
        const badge=parent.querySelector('.chat-branch-badges'),gap=badge?.getBoundingClientRect().left-badge?.previousElementSibling.getBoundingClientRect().right;
        return !!parent.querySelector('.chat-branch-disclosure + .recent-work-lead .chat-work-status')
          &&badge?.matches('.chat-branch-badges')&&badge.querySelector('.waiting-input .project-badge-value')?.textContent==='1'
          &&!badge.querySelector('.working .project-badge-value')&&gap>=0&&gap<=8;
      };
      check(badgeInPlace(),'parent own status follows the arrow and descendant badge sits beside the title '+layout);
      await click(button(scope,a));
      check(button(scope,a).getAttribute('aria-expanded')==='false'&&badgeInPlace()&&order(0).startsWith(e+','+a),'closing the branch retains its badge and sort position '+layout);
      const current=chats.find(chat=>chat.id===d), newer={...current,activityAt:base+6000,timelineAt:base+6000};
      const index=chats.indexOf(current);chats[index]=newer;
      refreshSourceChatViews([{before:current,chat:newer}]);
      check(order(0).startsWith(a+','+e)&&button(scope,a).getAttribute('aria-expanded')==='false','refresh promotes a closed ancestor from a deep descendant update '+layout);
      await click(button(scope,a));
      check(order(1).startsWith(b+','+recencySibling.id)&&badgeInPlace(),'the same update promotes the nested branch and keeps inline badges '+layout);
      chats[index]=current;
    }
    chats=originalTreeChats;state.chatParents.delete(recencySibling.id);render();
    state.selectedChatIds=new Set([a,b]);treeMenu(inline,a);
    check(qs('#context-menu [data-menu-action="chat-tree-attach"]').getAttribute('aria-disabled')==='false','inline multi-selection classifies only outer roots');hideContextMenu();
    state.selectedChatIds=new Set([b,e]);treeMenu(inline,b);
    check(qs('#context-menu [data-menu-action="chat-tree-attach"]').getAttribute('aria-disabled')==='false','mixed mounted and top-level roots use the same attach operation');hideContextMenu();state.selectedChatIds.clear();
    const sibling=treeChat('tree-twin',chats.find(chat=>chat.id===d).title);
    chats.push(sibling,treeChat('tree-destination','另一个合法目标'));await moveChatBranch([sibling.id],'chat-tree-attach',e);
    await click(button(inline,e));
    state.selectedChatIds=new Set([b,sibling.id]);await chooseAction(inline,b,'attach');
    check(target(a)?.disabled&&target(e)?.disabled&&!target('tree-destination')?.disabled&&!!target('tree-destination'),'moving branches with different parents excludes all current parents and leaves another target enabled');
    await click(qs('#target-picker [data-action="cancel-chat-tree-target"]'));state.selectedChatIds.clear();
    await chooseAction(inline,b,'attach');
    check(confirm().textContent==='挂载','existing children use the same picker and confirmation');
    await click(qs('.chat-tree-project-root button'));search('检查桌面');
    check(qs('.chat-tree-project-root button').getAttribute('aria-expanded')==='true'&&!!target(sibling.id)&&!target(d)&&!!target(e),'search opens the matching ancestor path and hides an illegal same-name descendant');
    search('');check(!target(e)&&qs('.chat-tree-project-root button').getAttribute('aria-expanded')==='false','clearing search restores the browser collapse state');
    const foldedRoot=qs('.chat-tree-project-root button');foldedRoot.focus();fire(foldedRoot,'keydown',{key:'ArrowRight'});
    check(qs('.chat-tree-project-root button').getAttribute('aria-expanded')==='true'&&document.activeElement===qs('.chat-tree-project-root button'),'keyboard opens the project root and keeps focus on its arrow');
    state.selectedChatIds.add(b);fire(qs('#target-picker input'),'keydown',{key:'Escape'});
    check(!qs('#target-picker').open&&state.selectedChatIds.has(b),'Escape cancels the picker without clearing the underlying selection');state.selectedChatIds.clear();
    state.showDateBars=true;
    await chooseAction(inline,'tree-twin','attach');search('检查桌面');
    check(!!target(d)&&!!target(a)&&!!target(b)&&!!target(c)&&!target('tree-twin'),'the other same-name hit retains its full ancestor path');
    document.defaultView.frameElement.style.width='320px';
    const pickerTitle=target(d).querySelector('.chat-title'),pickerStar=target(d).querySelector('.chat-star-button');
    check(getComputedStyle(pickerTitle).textOverflow==='ellipsis'&&target(d).title===chats.find(chat=>chat.id===d).title&&target(d).getBoundingClientRect().right<=qs('#target-picker').getBoundingClientRect().right,'320px picker keeps a deep long title inside the list and preserves its full tooltip');
    check(pickerStar.classList.contains('active')&&!pickerStar.dataset.action&&pickerStar.previousElementSibling?.classList.contains('chat-status-bar')&&pickerTitle.nextElementSibling?.classList.contains('chat-speed-tier')&&!target(d).closest('.chat-row').querySelector('.chat-work-cell,.global-chat-project'),'picker reuses the stripe, passive star, title and lightning without the status or project cells');
    const baseHeight=row(recent,e).getBoundingClientRect().height;
    check(Math.abs(target(d).closest('.chat-row').getBoundingClientRect().height-baseHeight)<1,'picker rows use the regular conversation row height');
    const pickerRow=target(d).closest('.chat-row'), lightning=pickerTitle.nextElementSibling;
    const originalPickerTitle=pickerTitle.textContent;
    for(const width of [320,420]){
      document.defaultView.frameElement.style.width=width+'px';
      const style=getComputedStyle(pickerRow);
      const contentRight=pickerRow.getBoundingClientRect().right-parseFloat(style.paddingRight);
      check(Math.abs(target(d).getBoundingClientRect().right-contentRight)<1,'picker title reaches the row content edge at '+width);
      pickerTitle.textContent='查找 CodexRadar 入口';
      check(pickerTitle.scrollWidth<=pickerTitle.clientWidth,'picker shows a title that fits without ellipsis at '+width);
      pickerTitle.textContent=originalPickerTitle.repeat(5);
      check(pickerTitle.scrollWidth>pickerTitle.clientWidth&&Math.abs(lightning.getBoundingClientRect().right-contentRight)<1,'long picker title leaves room for the lightning at '+width);
      lightning.remove();
      check(pickerTitle.scrollWidth>pickerTitle.clientWidth&&Math.abs(pickerTitle.getBoundingClientRect().right-contentRight)<1,'long picker title reclaims the lightning space at '+width);
      target(d).append(lightning);
      pickerTitle.textContent=originalPickerTitle;
    }
    document.defaultView.frameElement.style.width='420px';
    await click(qs('#target-picker [data-action="cancel-chat-tree-target"]'));
    state.showDateBars=showBars;
    chats=chats.filter(chat=>chat.id!==sibling.id&&chat.id!=='tree-destination');delete committed[sibling.id];applyChatTree({revision:++rev,parents:{...committed}});
    const oldBranch=treeChat('tree-old-branch','旧的分支','',{lastInputAt:base});
    chats.push(oldBranch);await moveChatBranch([oldBranch.id],'chat-tree-attach',b);
    state.chatDays=1;for(const chat of chats)chat.timelineAt=base-2*86400000;
    state.recentIncludedChatIds.add(d);state.recentExcludedChatIds.add(oldBranch.id);state.recentStarOnly=true;state.recentStatus='error';
    await chooseAction(inline,e,'attach');
    const pickerRows=()=>all('#target-picker .chat-tree-target-title').map(item=>item.dataset.value);
    const dividerDepths=()=>all('#target-picker .chat-tree-priority-divider').map(item=>item.dataset.chatDepth);
    check(pickerRows().join(',')===[a,e].join(',')&&dividerDepths().join(',')==='1','a recent descendant promotes the whole branch ahead of newer nonrecent roots, independent of star/status: '+JSON.stringify({rows:pickerRows(),dividers:dividerDepths(),eligible:projectRecentScopeChats().map(chat=>chat.id)}));
    await click(qs('#target-picker [data-branch-key="'+a+'"]'));
    await click(qs('#target-picker [data-branch-key="'+b+'"]'));
    check(pickerRows().join(',')===[a,b,c,oldBranch.id,e].join(',')&&dividerDepths().join(',')==='3,1','each expanded sibling list splits independently and preserves actual ancestor paths');
    for(const line of all('#target-picker .chat-tree-priority-divider')){
      const content=line.querySelector('.chat-title-line'),style=getComputedStyle(content),rule=getComputedStyle(content,'::before');
      check(Math.abs(parseFloat(rule.width)-(content.clientWidth-parseFloat(style.paddingInlineStart)))<1,'picker divider extends from the current indentation to the content right edge');
    }
    search('旧的分支');
    check(pickerRows().join(',')===[a,b,oldBranch.id].join(',')&&!dividerDepths().length,'a search-only segment has no divider');
    await click(qs('#target-picker [data-action="cancel-chat-tree-target"]'));
    const manualBefore=state.recentChatOrder;
    const noOrderOlder=treeChat('picker-no-order-old','旧输入','',{lastInputAt:base-10000,lastUserMessageAt:0});
    const noOrderNewer=treeChat('picker-no-order-new','新输入','',{lastInputAt:base+10000,lastUserMessageAt:0});
    chats.push(noOrderOlder,noOrderNewer);
    state.recentChatOrder=[e,a,oldBranch.id,b,c,d];
    state.chatDays=3;state.recentIncludedChatIds.clear();state.recentExcludedChatIds.delete(oldBranch.id);state.recentStarOnly=false;state.recentStatus='all';
    for(const id of [e,b]){
      await chooseAction(inline,id,'attach');
      check(pickerRows().join(',')===[e,a,noOrderNewer.id,noOrderOlder.id].join(','),'picker roots honor saved dynamic order and then newest input, independent of source order: '+id);
      await click(qs('#target-picker [data-branch-key="'+a+'"]'));
      await click(qs('#target-picker [data-branch-key="'+b+'"]'));
      check(pickerRows().join(',')===[e,a,b,oldBranch.id,c,noOrderNewer.id,noOrderOlder.id].join(','),'nested siblings use their saved relative order and preserve real ancestry: '+id);
      await click(qs('#target-picker [data-action="cancel-chat-tree-target"]'));
    }
    state.recentChatOrder=manualBefore;
    chats=chats.filter(chat=>chat!==noOrderOlder&&chat!==noOrderNewer);
    chats=chats.filter(chat=>chat!==oldBranch);delete committed[oldBranch.id];applyChatTree({revision:++rev,parents:{...committed}});
    state.chatDays=3;state.recentIncludedChatIds.clear();state.recentStarOnly=false;state.recentStatus='all';render(true);
    await click(button(recent,a));
    for(const mode of ['groups','blocks','flat','hidden']){
      state.recentProjectMode=mode;
      for(const sort of ['status-asc','custom']){
        state.recentChatSort=sort;state.recentStatus='waiting';recentStatusView={key:'',ids:[]};render(true);
        check(idsNow().sort().join(',')===[a,b,c,d].sort().join(',')&&depth(recent,d)==='3'&&qs('[data-status="waiting"] .recent-count').textContent==='1','a matching deep descendant retains its whole eligible branch in '+mode+' '+sort);
      }
    }
    state.recentStatus='all';state.recentChatSort='custom';state.recentProjectMode='flat';state.showRecentPinned=true;
    chats.find(chat=>chat.id===b).codexPinned=true;recentStatusView={key:'',ids:[]};render(true);
    check(!upper().querySelector('[data-chat="'+b+'"] [data-action="toggle-chat-branch"]')&&depth('.recent-regular-list',c)==='2'&&depth('.recent-regular-list',d)==='3','the upper Pin is a flat copy and the lower tree keeps its direct edges');
    state.showRecentPinned=false;chats.find(chat=>chat.id===b).codexPinned=false;
    chats.find(chat=>chat.id===b).sourceArchived=true;recentStatusView={key:'',ids:[]};render(true);
    check([recent,inline].every(scope=>!row(scope,b)&&depth(scope,c)==='0'&&depth(scope,d)==='1')&&state.chatParents.get(c)===b,'archiving a middle chat promotes the descendant in dynamic and structure without clearing the relation');
    await chooseAction(inline,e,'attach');search('检查桌面');
    check(pickerRows().join(',')===[c,d].join(',')&&!target(b),'picker search excludes archived ancestors and retains the visible descendant branch');
    await click(qs('#target-picker [data-action="cancel-chat-tree-target"]'));
    chats.find(chat=>chat.id===b).sourceArchived=false;recentStatusView={key:'',ids:[]};render(true);
    check([recent,inline].every(scope=>depth(scope,b)==='1'&&depth(scope,c)==='2'&&depth(scope,d)==='3'),'restoring the middle chat reconnects its saved branch');
    for(const [layout,scope] of [['inline',inline],['separate',structure]]) {
      state.projectChatLayout=layout;render(true);
      const copies=all(scope+' [data-chat="'+d+'"]');
      const statusChat=chats.find(chat=>chat.id===c);
      statusChat.working=true;render(true);
      const line=row(scope,c).querySelector('.chat-title-line'), status=line.querySelector('.recent-work-lead'),star=line.querySelector('.chat-star-button');
      const stripe=line.querySelector('.chat-status-bar');
      check(line.querySelector('.chat-branch-disclosure').nextElementSibling===status&&status.nextElementSibling===(stripe||star)&&(!stripe||stripe.nextElementSibling===star),'structure starts with arrow, status, optional stripe and Star '+layout);
      check(!!row(scope,b).querySelector('.chat-work-day')&&!!row(scope,b).querySelector('.chat-branch-disclosure')&&copies.every(row=>!row.querySelector('.chat-branch-disclosure')),'idle branch shows its date and active leaf has no disclosure button '+layout);
      statusChat.working=false;
    }
    state.projectChatLayout='inline';render(true);
    resolution[e]=other;const before=JSON.stringify(committed);
    check(!await moveChatBranch([c,e],'chat-tree-attach',a)&&JSON.stringify(committed)===before,'latest membership change rejects the entire selected batch');delete resolution[e];
    check(!await moveChatBranch([a],'chat-tree-attach',d)&&!chatBranchSelection([c,'foreign']),'cycle and mixed project are invalid');
    state.selectedChatIds=new Set([b,d]);await setParent(recent,b,e);state.selectedChatIds.clear();
    check(committed[b]===e&&committed[c]===b&&committed[d]===c,'moving selected ancestor with its selected descendant carries exactly one subtree');
    await chooseAction(recent,b,'root');check(!committed[b]&&committed[c]===b&&committed[d]===c,'Detach removes the selected edge and retains the whole subtree');
    applyChatTree({revision:rev-1,parents:{[b]:e}});check(!state.chatParents.has(b),'late view cannot overwrite a later commit');
    await setParent(recent,b,a);
    const dissolveDialog=()=>qs('#folder-editor');
    const submitDissolve=value=>click(dissolveDialog().querySelector('button[value="'+value+'"]'));
    await chooseAction(recent,c,'dissolve');
    check(!dissolveDialog().open&&!committed[d]&&committed[c]===b,'one level dissolves directly and leaves the selected root attached');
    await setParent(recent,d,c);
    chats.find(chat=>chat.id===d).sourceArchived=true;render(true);
    await chooseAction(recent,b,'dissolve');
    check(dissolveDialog().open&&dissolveDialog().textContent.includes('2 条对话（含 1 条归档对话）')&&document.activeElement.value==='submit','deep confirmation includes archived children and defaults to direct children');
    await submitDissolve('submit');
    check(!committed[c]&&committed[d]===c&&committed[b]===a,'direct children go to project top with their descendants intact');
    await setParent(recent,c,b);
    await chooseAction(recent,b,'dissolve');await submitDissolve('alternate');
    check(!committed[c]&&!committed[d]&&committed[b]===a,'all levels dissolve even an archived child and keep the selected root attached');
    chats.find(chat=>chat.id===d).sourceArchived=false;render(true);
    await setParent(recent,c,b);await setParent(recent,d,c);
    const regular='.recent-regular-list';
    state.recentChatOrder=[e,a,b,c,d];state.recentChatSort='status-asc';recentStatusView={key:'',ids:[]};render(true);
    check(idsNow()[0]===a,'status order uses the highest real descendant tier');
    state.recentChatSort='custom';recentStatusView={key:'',ids:[]};render(true);
    check(idsNow().slice(0,5).join(',')===[e,a,b,c,d].join(','),'manual order uses branch root and preserves descendants');
    const source=row(regular,e),tail=row(regular,d),clientY=tail.getBoundingClientRect().bottom-1;
    press={source,held:true,pointer:false,native:false,x:0,y:0};fire(source,'dragstart',{dataTransfer:transfer});
    fire(tail,'dragover',{dataTransfer:transfer,clientY});
    check(draggedCustomChat.preview.id===a&&tail.classList.contains('drop-after'),'manual root insertion line is anchored at the target subtree tail');
    fire(tail,'drop',{dataTransfer:transfer,clientY});
    check(idsNow().slice(0,5).join(',')===[a,b,c,d,e].join(',')&&!moveCustomChat('recentChatSort',e,a,'after')&&!moveCustomChat('recentChatSort',e,c,'after'),'whole branch sorts with no change on same position or unrelated sibling drop');
    suppressChatOpen=false;
    const cancel=row(regular,a),existing=state.recentChatOrder.slice();
    press={source:cancel,held:true,pointer:false,native:false,x:0,y:0};fire(cancel,'dragstart',{dataTransfer:transfer});
    fire(cancel,'keydown',{key:'Escape'});
    check(!draggedCustomChat&&state.recentChatOrder.join(',')===existing.join(',')&&opens===0,'canceling a branch drag changes neither order nor selected chat');
    suppressChatOpen=false;
    document.defaultView.frameElement.style.width='320px';render(true);
    const leaf=row(recent,d),title=leaf.querySelector('.chat-title-line');
    check(leaf.dataset.chatDepth==='3'&&title.getBoundingClientRect().right<=leaf.getBoundingClientRect().right+1&&title.getBoundingClientRect().width>40,'320px keeps later depth inside the title column');
    if(window.captureRecentTree){
      byProject(other).name='Stocks';byProject(p).name='CodexChatPane';
      const stockTool=makeProject('StockToolNew');projects.push(stockTool);
      Object.assign(chats.find(chat=>chat.id==='foreign'),{title:'调研新闻聚合与价格数据网站'});
      chats.push(makeChat('stock-tool-visual',stockTool.id,'',{title:'讨论｜主题页面'}));
      Object.assign(chats.find(chat=>chat.id===d),{title:'执行｜codex更新带来的问题',waitingForInput:false,executionStartedAt:executionClockNow-528_000});
      state.theme='dark';state.recentProjectMode='groups';state.recentProjectOrder=[other,p,stockTool.id];
      state.projectRecentTimeWidth=47;state.projectRecentHeight=380;state.projectStructureHeight=110;state.projectChatLayout='separate';
      render(true);window.captureRecentTree(document.documentElement.outerHTML,'tree-layout');
    }
    document.defaultView.frameElement.style.width='420px';
    state.chatParents=new Map();state.collapsedChatBranches.clear();nativeInvoke=oldInvoke;chatTreeRevision=oldRevision;recentTierCache.delete(a);recentTierCache.delete(d);
  }
  {
    const p='DefaultBranches',oldInvoke=nativeInvoke,oldMetrics=loadSelectedChatMetrics,oldRevision=chatTreeRevision;
    const ids=['branch-a','branch-b','branch-c','branch-d','branch-x','branch-y'];
    projects=[makeProject(p)];
    chats=ids.map(id=>makeChat(id,p,'',{projectMembership:p,title:id}));
    state.chatParents=new Map([[ids[1],ids[0]],[ids[2],ids[1]],[ids[3],ids[2]],[ids[5],ids[4]]]);
    const originalParents=new Map(state.chatParents);
    state.localProjectFolders=new Set();state.localChatFolders=new Set();state.openFolders=new Set([AUTO_PROJECT_FOLDER_KEY]);
    state.selectedProjectIds.clear();state.selectedChatIds.clear();state.selectedProjectFolder=state.selectedChatFolder='';
    state.recentChatOrder=ids;state.recentProjectMode='flat';state.recentChatSort='custom';state.recentStatus='all';state.recentStarOnly=false;state.recentKeywordRules=[];state.recentQuery=state.projectQuery=state.projectChatQuery='';state.recentExcludedProjectIds=[];state.showRecentPinned=false;
    const opens=[];nativeInvoke=async(command,args)=>{if(command==='open_chat')opens.push(args.threadId);return null;};loadSelectedChatMetrics=async()=>{};
    for(const mode of ['separate','inline']){
      state.chatParents=new Map(originalParents);
      Object.assign(state,{projectId:p,selectedChatId:ids[1],projectChatLayout:mode,openProjectId:p,openProjectBranch:'',projectsCollapsed:false,projectChatsCollapsed:false,projectRecentLinked:false});
      recentSelection=null;state.openStructureChatBranches.clear();state.collapsedChatBranches.clear();structureAutomaticSelections.clear();render();
      const scope=mode==='inline'?'.inline-project-chats':'.project-chat-structure';
      const row=id=>qs(scope+' [data-chat="'+id+'"]'),arrow=id=>row(id)?.querySelector('[data-action="toggle-chat-branch"]');
      const visible=()=>all(scope+' [data-chat]').map(el=>el.dataset.chat).join(',');
      check(!!row(ids[0])&&!!row(ids[1])&&!!row(ids[2])&&!row(ids[3])&&!row(ids[5])&&!state.openStructureChatBranches.size,'fresh '+mode+' opens the selected ancestors and exactly one child level');
      await click(row(ids[4]));
      check(!row(ids[1])&&!!row(ids[5])&&state.selectedChatId===ids[4],'changing selection retracts only the old automatic branch in '+mode);
      await click(arrow(ids[0]));await click(arrow(ids[1]));
      check(!!row(ids[2])&&!row(ids[3])&&state.openStructureChatBranches.size===2,'manual disclosure is independent of automatic selection in '+mode);
      const before=visible(),beforeChat={...chats[1]};chats[1].working=true;chats[1].executionStatus='inProgress';refreshSourceChatViews([{before:beforeChat,chat:chats[1]}]);
      check(visible()===before&&arrow(ids[1]).getAttribute('aria-expanded')==='true','background working updates preserve manual and automatic branches in '+mode);
      await click(qs('.project-recent-list [data-chat="'+ids[3]+'"]'));
      check(state.selectedChatId===ids[4]&&visible()===before&&row(ids[4]).classList.contains('selected'),'unlinked dynamic selection keeps the P/C selection and disclosure in '+mode);
      state.projectRecentLinked=true;await click(qs('.project-recent-list [data-chat="'+ids[3]+'"]'));
      check(state.selectedChatId===ids[3]&&!!row(ids[3])&&row(ids[3]).classList.contains('selected'),'linked leaf selection exposes its full necessary ancestor chain in '+mode);
      await click(row(ids[4]));
      check(!!row(ids[1])&&!!row(ids[2])&&!row(ids[3])&&arrow(ids[2]).getAttribute('aria-expanded')==='false','reselection retires automatic expansion but retains manual branches in '+mode);
      await click(arrow(ids[4]));render(true);
      check(!row(ids[5])&&arrow(ids[4]).getAttribute('aria-expanded')==='false','explicit closing of the selected branch survives refresh in '+mode);
      fire(arrow(ids[4]),'keydown',{key:'ArrowRight'});
      const preferences=JSON.parse(localStorage.getItem(PREFERENCES_KEY));
      check(preferences.openStructureChatBranches.length===3&&!!row(ids[5]),'keyboard expansion and manual branches persist without automatic keys in '+mode);
      state.openStructureChatBranches=new Set(preferences.openStructureChatBranches);state.collapsedChatBranches=new Set(preferences.collapsedChatBranches);structureAutomaticSelections.clear();render();
      check(!!row(ids[1])&&!!row(ids[2])&&!!row(ids[5])&&!row(ids[3]),'restored manual preferences retain only deliberately expanded branches in '+mode);
      await click(row(ids[0]));await click(arrow(ids[4]));await click(arrow(ids[0]));
      const closedKey=arrow(ids[0]).dataset.branchKey,updatedTree={revision:chatTreeRevision+1,parents:{...Object.fromEntries(originalParents),[ids[0]]:ids[4]}};
      nativeInvoke=async(command,args)=>command==='get_chat_tree'?updatedTree:oldInvoke?.(command,args);
      await refreshChatTree();
      check(state.selectedChatId===ids[0]&&!!row(ids[0])&&!row(ids[1])&&arrow(ids[4]).getAttribute('aria-expanded')==='true'&&arrow(ids[0]).getAttribute('aria-expanded')==='false'&&state.collapsedChatBranches.has(closedKey),'background tree event exposes the selected row but preserves its manual closure in '+mode);
      check(JSON.parse(localStorage.getItem(PREFERENCES_KEY)).collapsedChatBranches.includes(closedKey),'background reparenting retains the persisted manual closure in '+mode);
      await refreshChatTree();
      check(!row(ids[1])&&state.collapsedChatBranches.has(closedKey),'repeated tree snapshot does not reopen the selected branch in '+mode);
      state.selectedChatId=ids[1];render(true);
      check(!!row(ids[1])&&row(ids[1]).classList.contains('selected')&&!state.collapsedChatBranches.has(closedKey),'actual reselection can reopen a necessary ancestor in '+mode);
      nativeInvoke=async(command,args)=>{if(command==='open_chat')opens.push(args.threadId);return null;};
    }
    state.chatParents=new Map();state.openStructureChatBranches.clear();state.collapsedChatBranches.clear();structureAutomaticSelections.clear();chatTreeRevision=oldRevision;nativeInvoke=oldInvoke;loadSelectedChatMetrics=oldMetrics;
  }
  {
    const p='StatusTree',oldInvoke=nativeInvoke;
    const [talk,execute,review,other,otherChild,solo]=['status-discuss','status-execute','status-review','status-other','status-other-child','status-solo'];
    projects=[makeProject(p)];
    const member=(id,title,extra={})=>makeChat(id,p,'',{title,projectMembership:p,starred:true,...extra});
    const run=member(execute,'执行',{working:true,executionStatus:'inProgress'});
    chats=[member(talk,'讨论'),run,member(review,'检查'),member(other,'另一棵树'),member(otherChild,'另一个子对话'),member(solo,'独立对话')];
    state.chatParents=new Map([[execute,talk],[review,talk],[otherChild,other]]);
    Object.assign(state,{projectId:p,projectChatLayout:'separate',projectRecentLinked:false,selectedChatId:'',recentProjectMode:'groups',recentChatSort:'status-asc',recentStatus:'all',recentStarOnly:false,showRecentPinned:false,chatDays:3,recentQuery:'',recentExcludedProjectIds:[],recentKeywordRules:[]});
    state.selectedChatIds.clear();state.recentIncludedChatIds.clear();state.recentExcludedChatIds.clear();recentReadHolds.clear();recentSelection=null;
    recentCollapsedProjects.clear();recentStatusView={key:'',ids:[]};suppressChatOpen=false;render(true);
    const originalRun={...run};
    Object.assign(run,{waitingForInput:true,working:true,executionStatus:'inProgress'});render(true,['.project-recent-panel']);
    check(!!qs('.project-recent-list [data-chat="'+execute+'"] .waiting-input'),'an ongoing unanswered conversation displays its question mark');
    Object.assign(run,{waitingForInput:false,working:false,executionStatus:'completed',codexUnread:true});render(true,['.project-recent-panel']);
    check(!qs('.project-recent-list [data-chat="'+execute+'"] .waiting-input')&&!!qs('.project-recent-list [data-chat="'+execute+'"] .attention'),'a completed unread conversation displays its red unread dot after the question closes');
    Object.assign(run,originalRun);render(true,['.project-recent-panel']);
    const status=key=>click(qs('[data-action="filter-recent-status"][data-status="'+key+'"]'));
    const count=key=>Number(qs('[data-status="'+key+'"] .recent-count').textContent);
    const row=id=>qs('.project-recent-list [data-chat="'+id+'"]');
    const treeVisible=()=>idsNow().sort().join(',')===[talk,execute,review].sort().join(',');
    await status('working');
    check(treeVisible()&&count('working')===1&&row(execute).querySelector('.chat-work-status.working')&&row(review).querySelector('.chat-work-day'),'only 执行 is working; 讨论 and 检查 keep their own states, and the other tree and standalone row are excluded');
    await click(row(talk).querySelector('.chat-branch-disclosure'));
    await status('all');await status('working');
    check(idsNow().join(',')===talk&&count('working')===1&&row(talk).querySelector('.chat-branch-disclosure').getAttribute('aria-expanded')==='false','changing status never opens a collapsed tree');
    await click(row(talk).querySelector('.chat-branch-disclosure'));
    state.showRecentPinned=true;chats.find(chat=>chat.id===talk).codexPinned=true;render(true);
    check(treeVisible()&&row(talk).closest('.recent-pinned-items')&&row(execute).closest('.recent-regular-list')&&count('working')===1,'a cross-area match includes eligible rows only in their existing areas');
    state.showRecentPinned=false;chats.find(chat=>chat.id===talk).codexPinned=false;
    state.recentStarOnly=true;render(true);check(treeVisible(),'all starred members remain in their tree');
    const discussion=chats.find(chat=>chat.id===talk),inspection=chats.find(chat=>chat.id===review);
    run.starred=discussion.starred=false;render(true);
    check(treeVisible()&&count('working')===1&&!row(execute).querySelector('.chat-star-button.active'),'a starred sibling and an unstarred worker can satisfy the filters for the same tree');
    inspection.starred=false;render(true);
    check(!idsNow().length&&count('working')===0,'removing the last star removes the whole tree');
    inspection.starred=true;state.recentExcludedChatIds.add(review);render(true);
    check(!idsNow().length,'an explicitly excluded star cannot admit its tree');
    state.recentExcludedChatIds.delete(review);discussion.starred=true;
    run.starred=true;render(true);check(treeVisible(),'restoring the matching star restores the eligible tree');
    state.recentExcludedChatIds.add(review);render(true);
    check(!row(review)&&!!row(talk)&&!!row(execute)&&count('working')===1,'an excluded sibling cannot be brought back by a working match');
    state.recentExcludedChatIds.clear();
    state.recentExcludedChatIds.add(execute);render(true);
    check(!idsNow().length&&count('working')===0,'manually excluding the sole match removes the entire tree');
    state.recentExcludedChatIds.clear();
    run.working=false;run.executionStatus='completed';run.codexUnread=true;
    chats.find(chat=>chat.id===solo).working=true;render(true);
    await status('all');await status('working');
    check(idsNow().join(',')===solo&&count('working')===1,'a standalone match remains independent of both trees');
    await status('unread');
    check(treeVisible()&&count('unread')===1,'one unread descendant admits all three eligible members');
    const opened=[];
    nativeInvoke=async(command,args)=>{
      if(command==='open_chat')opened.push(args.threadId);
      if(command==='get_chat_activity')return {projects:[],chats:[{...run,codexUnread:false}]};
      return null;
    };
    await click(row(execute));queueSourceRefresh({threads:[execute]});await flushSourceRefresh();
    check(treeVisible()&&count('unread')===0&&row(execute).classList.contains('selected')&&opened.join(',')===execute,'point-read retains the tree until refiltering with no synthetic unread count');
    await status('all');await status('unread');
    check(!idsNow().length,'leaving and reentering the filter releases the retained tree');
    state.chatParents=new Map();state.collapsedChatBranches.clear();state.recentStarOnly=false;nativeInvoke=oldInvoke;
  }
  {
    const oldInvoke=nativeInvoke,notice=document.getElementById('quota-reset-notice'),calls=[];
    const event={id:'20',minutes:10080,endedAt:new Date(2026,0,4,20,25).getTime(),startedAt:new Date(2025,11,28,20,25).getTime(),remaining:50,acknowledged:true};
    nativeInvoke=async(command)=>{calls.push(command);return command==='get_quota_notices'?{account:'fixture',cycles:[{...event,id:'10',endedAt:event.endedAt-60000,resetType:'natural'},{...event,resetType:'card'}]}:null;};
    quotaNoticeView.invalidate();await refreshQuotaNotices();
    check(notice.hidden,'history stays closed before an explicit click');
    document.defaultView.frameElement.style.width='320px';await click(qs('.status-quota'));
    const head=notice.querySelector('.quota-notice-head'), controls=[...head.children];
    check(controls.map(el=>el.tagName==='BUTTON'?(el.dataset.quotaAction||'close'):el.tagName).join(',')==='prev,DIV,next,close'&&controls[2].disabled&&!controls[0].disabled&&!calls.includes('open_usage_window'),'status quota orders previous, ending date and duration, reset type, next, close');
    check(controls.every((el,i)=>controls.slice(i+1).every(other=>{const a=el.getBoundingClientRect(),b=other.getBoundingClientRect();return a.right<=b.left||b.right<=a.left||a.bottom<=b.top||b.bottom<=a.top;}))&&controls.at(-1).getBoundingClientRect().right<=head.getBoundingClientRect().right,'all six notice controls fit without overlap at 320px');
    check(Math.abs(controls.at(-1).getBoundingClientRect().right-head.getBoundingClientRect().right)<1&&notice.querySelector('footer [data-quota-action="details"]'),'close stays at the header right edge and Details moves into its footer');
    const time=head.querySelector('time');
    check(time.textContent==='2026-01-04 20:25'&&time.getBoundingClientRect().right<=controls[1].getBoundingClientRect().right,'the full ending date fits within the narrow header');
    await click(notice.querySelector('[data-quota-action="prev"]'));
    check(notice.querySelector('.quota-notice-type').textContent==='自然重置'&&notice.querySelector('[data-quota-action="prev"]').disabled,'previous notice reaches the older end');
    check(notice.querySelector('time').textContent==='2026-01-04 20:24','paging changes the type and end time to the selected record');
    await click(notice.querySelector('[data-quota-action="details"]'));
    check(calls.filter(command=>command==='open_usage_window').length===1,'only Details opens the existing usage window');
    await click(notice.querySelector('[data-quota-dismiss]'));check(notice.hidden,'closing a notice hides it');
    await click(qs('.status-quota'));check(notice.querySelector('.quota-notice-type').textContent==='重置卡重置','clicking status quota reopens the newest dismissed notice');
    quotaNoticeView.invalidate();nativeInvoke=oldInvoke;document.defaultView.frameElement.style.width='420px';
  }
  {
    const notice=document.getElementById('quota-reset-notice'),frame=document.defaultView.frameElement,frameBorder=frame.style.border;
    frame.style.border='0';
    const year=new Date().getFullYear(),at=(y,m,d)=>new Date(y,m-1,d,20,25).getTime();
    const records=[
      {id:'old',startedAt:at(year-1,1,1),endedAt:at(year-1,1,8),resetType:'natural',models:6},
      {id:'cross',startedAt:at(year-1,12,28),endedAt:at(year,1,4),resetType:'card',models:12},
      {id:'six',startedAt:at(year,11,1),endedAt:at(year,11,8),resetType:'early',models:6},
      {id:'one',startedAt:at(year,11,9),endedAt:at(year,11,16),resetType:'natural',models:1},
      {id:'pending',startedAt:at(year,11,17),endedAt:at(year,11,24),resetType:'natural_pending',models:8},
    ].map(record=>({...record,minutes:10080,remaining:50,acknowledged:true}));
    const report=count=>{
      const totals={input:10000,output:1000,cached:9000,reasoning:100,requests:1,costUsd:.01,unpricedRequests:0};
      const rows=Array.from({length:count},(_,index)=>({key:String(index),label:'GPT-6.2 '+(index+1),totals:{...totals,input:(index+1)*193070000,output:(index+1)*580070,costUsd:index%2?55.7049:272.1187}}));
      return {indexed:true,warnings:[],totals:rows.reduce((sum,row)=>Object.fromEntries(Object.keys(totals).map(key=>[key,sum[key]+row.totals[key]])),Object.fromEntries(Object.keys(totals).map(key=>[key,0]))),rows};
    };
    const tick=()=>new Promise(resolve=>document.defaultView.setTimeout(resolve,0));
    for(const locale of ['zh','en'])for(const width of [650,430,320]){
      setLanguage(locale);render(true);
      frame.style.width=width+'px';frame.style.left='0';frame.style.visibility='visible';
      let finish;
      const view=createQuotaNoticeView({element:()=>notice,invoke:async(command,args)=>{
        if(command==='get_quota_notices')return {account:'size-fixture',cycles:records};
        if(command==='get_usage_consumption'){
          const record=records.find(record=>record.startedAt===args.query.from);
          if(args.refresh&&record.id==='pending')return new Promise(resolve=>{finish=resolve;});
          return report(record.models);
        }
      }});
      const act=event=>{
        const button=event.target.closest('button');
        if(!button)return;
        event.stopPropagation();
        if(button.dataset.quotaAction==='prev')void view.step(-1);
        if(button.dataset.quotaAction==='next')void view.step(1);
      };
      notice.addEventListener('click',act);
      await view.refresh(false);await view.open();await tick();
      const rect=()=>notice.getBoundingClientRect();
      const arrow=action=>notice.querySelector('[data-quota-action="'+action+'"]');
      const position=action=>{const r=arrow(action).getBoundingClientRect();return [r.left+r.width/2,r.top+r.height/2];};
      const positions={prev:position('prev'),next:position('next')},headerHeight=notice.querySelector('header').getBoundingClientRect().height;
      const stable=()=>{
        check(rect().width===Math.min(480,width-24)&&rect().height===320,'notice keeps its fixed desktop or narrow dimensions at '+locale+'/'+width);
        check(['prev','next'].every(action=>position(action).every((value,index)=>Math.abs(value-positions[action][index])<.1))&&notice.querySelector('header').getBoundingClientRect().height===headerHeight,'both arrows and header stay at the same coordinates at '+width);
        const label=notice.querySelector('.quota-notice-type'),details=notice.querySelector('[data-quota-action="details"]'),close=notice.querySelector('[data-quota-dismiss]');
        check(label.closest('.quota-notice-period')&&label.getBoundingClientRect().right<=notice.querySelector('.quota-notice-body').getBoundingClientRect().right+1&&details.scrollWidth<=details.clientWidth&&!notice.textContent.includes('尚待确认')&&!notice.textContent.includes('unconfirmed'),'full reset type fits the second line without an accuracy note at '+locale+'/'+width+': '+label.textContent);
        const right=notice.querySelector('header').getBoundingClientRect().right;
        check(Math.abs(close.getBoundingClientRect().right-right)<1&&Math.abs(details.getBoundingClientRect().right-right)<1&&details.getBoundingClientRect().bottom>notice.querySelector('.quota-notice-body').getBoundingClientRect().bottom,'close stays top-right and Details stays bottom-right in '+locale+'/'+width+': '+JSON.stringify({right,close:close.getBoundingClientRect().toJSON(),details:details.getBoundingClientRect().toJSON(),body:notice.querySelector('.quota-notice-body').getBoundingClientRect().toJSON()}));
        const normal=getComputedStyle(notice).color;
        check(getComputedStyle(notice.querySelector('time')).color===normal&&[...notice.querySelectorAll('.quota-notice-period')].every(line=>getComputedStyle(line).color===normal),'end time and first-use line use the main text color');
        check(Number(getComputedStyle(notice.querySelector('time')).fontWeight)>=600&&[...notice.querySelector('.quota-notice-period').children].every(el=>Number(getComputedStyle(el).fontWeight)>=600),'ending date and the entire second line including labels are bold');
        check(notice.querySelector('.quota-notice-period').getBoundingClientRect().top-notice.querySelector('time').getBoundingClientRect().bottom<=10,'the second line follows the ending date without an empty line');
        const columns=[...notice.querySelector('.quota-notice-columns').children].map(el=>el.getBoundingClientRect());
        check(columns.length===5&&[...notice.querySelectorAll('.quota-notice-model .quota-notice-model-head')].every(row=>[...row.children].length===5&&[...row.children].every((el,index)=>Math.abs(el.getBoundingClientRect().right-columns[index].right)<.1)),'model rows and total share all five column boundaries at '+locale+'/'+width);
        check(notice.querySelector('.quota-notice-columns').textContent.includes(locale==='en'?'Token share':'Token 占比')&&!notice.querySelector('.quota-notice-model small'),'cache rate and Token share have explicit headers with no small-print token breakdown');
        check([...notice.querySelectorAll('.quota-notice-model-head')].every(row=>row.getBoundingClientRect().right<=notice.getBoundingClientRect().right-12),'model columns stay within the notification');
        if(width===650)check(Math.abs(columns[0].width-120)<1&&columns.slice(1).every(column=>column.width>=50),'the model column is 120px and leaves usable numeric columns');
        check(!notice.textContent.includes('≈'),'notice amounts omit the approximate sign');
      };
      const body=()=>notice.querySelector('.quota-notice-body');
      stable();
      if(width===650)check(body().scrollHeight<=body().clientHeight+1&&notice.querySelectorAll('.quota-notice-model').length===9,'eight models plus total fit without scrolling at 480 by 320: '+JSON.stringify({scroll:body().scrollHeight,height:body().clientHeight,rows:notice.querySelectorAll('.quota-notice-model').length,heights:[...notice.querySelectorAll('.quota-notice-model')].map(row=>row.getBoundingClientRect().height)}));
      finish(report(24));await tick();stable();
      check(notice.querySelectorAll('.quota-notice-model').length===25&&body().scrollHeight>body().clientHeight,'asynchronous extra models scroll only in the body');
      body().scrollTop=body().scrollHeight;stable();
      const clickFixed=async action=>{
        const [x,y]=positions[action],target=document.elementFromPoint(x,y);
        check(target===arrow(action),'unchanged pointer coordinate still hits '+action+' at '+width);
        target.click();await tick();stable();
      };
      for(const record of [...records].slice(0,-1).reverse()){
        await clickFixed('prev');
        check(notice.querySelector('[data-quota-dismiss]').dataset.quotaDismiss===record.id,'the same previous-arrow coordinate selects '+record.id);
        if(width===650&&record.models<=6)check(body().scrollHeight<=body().clientHeight+1,'up to six model rows remain fully visible for '+record.id);
      }
      check(arrow('prev').disabled,'the first arrow is disabled in its original position');
      for(const record of records.slice(1)){
        await clickFixed('next');
        check(notice.querySelector('[data-quota-dismiss]').dataset.quotaDismiss===record.id,'the same next-arrow coordinate selects '+record.id);
      }
      check(arrow('next').disabled,'the last arrow is disabled in its original position');
      frame.style.height='300px';
      await new Promise(resolve=>document.defaultView.requestAnimationFrame(resolve));
      check(rect().height===250&&rect().top>=12,'a short viewport shrinks the notice into its available height: '+JSON.stringify({height:rect().height,top:rect().top,frame:frame.getBoundingClientRect().height,viewport:document.defaultView.innerHeight}));
      frame.style.height='900px';
      notice.removeEventListener('click',act);view.close();
      frame.style.left='-6000px';frame.style.visibility='hidden';
    }
    frame.style.width='320px';setLanguage('zh');render(true);
    const ongoing={id:'current-week',minutes:10080,startedAt:Date.now()-25*3600000,endedAt:null,remaining:35};
    const view=createQuotaNoticeView({element:()=>notice,invoke:async command=>command==='get_quota_notices'?{account:'ongoing-fixture',cycles:[records[0]],current:ongoing}:report(8)});
    frame.style.left='0';frame.style.visibility='visible';
    const act=event=>{const button=event.target.closest('button');if(!button)return;event.stopPropagation();if(button.dataset.quotaAction==='prev')void view.step(-1);if(button.dataset.quotaAction==='next')void view.step(1);};
    notice.addEventListener('click',act);
    await view.refresh(true);check(notice.hidden,'current-period data does not trigger a reset announcement');
    await view.open();await tick();
    check(notice.querySelector('time').textContent==='进行中'&&notice.querySelector('.quota-notice-date').textContent.includes('(1d1h)')&&notice.querySelector('.quota-notice-type').textContent==='进行中','ongoing period shows elapsed time and its own reset-type label');
    check(notice.querySelectorAll('.quota-notice-model').length===9&&!notice.querySelector('[data-quota-action="prev"]').disabled&&notice.querySelector('[data-quota-action="next"]').disabled,'current-period models and paging controls render at narrow width');
    const prev=notice.querySelector('[data-quota-action="prev"]').getBoundingClientRect(),next=notice.querySelector('[data-quota-action="next"]').getBoundingClientRect();
    notice.querySelector('[data-quota-action="prev"]').click();await tick();
    check(notice.querySelector('time').textContent!== '进行中'&&notice.querySelector('.quota-notice-type').textContent==='自然重置','the previous arrow browses the completed period');
    notice.querySelector('[data-quota-action="next"]').click();await tick();
    check(notice.querySelector('time').textContent==='进行中'&&notice.querySelector('[data-quota-action="prev"]').getBoundingClientRect().y===prev.y&&notice.querySelector('[data-quota-action="next"]').getBoundingClientRect().x===next.x,'paging back to the current period keeps arrow coordinates');
    notice.removeEventListener('click',act);view.close();
    frame.style.left='-6000px';frame.style.visibility='hidden';
    frame.style.width='420px';frame.style.border=frameBorder;setLanguage('zh');render(true);
  }
  // Stable visual fixture: an unbadged group, a badged group, then two folded headings.
  state.chatDays=3;state.recentStatus='all';state.recentIncludedChatIds.clear();state.recentExcludedChatIds.clear();
  state.codexRadarEnabled=true;
  {
    const p='NativeOps',other='MoveTarget',oldInvoke=nativeInvoke,oldLoad=loadNativeSnapshot,oldMetrics=loadSelectedChatMetrics,oldMcp=codexMcpEnabled;
    projects=[makeProject(p),makeProject(other)];
    chats=[...Array.from({length:70},(_,i)=>makeChat('ops-'+i,p,'',{title:i===0?'实际右键目标':'对话 '+i,starred:true,codexUnread:true,projectMembership:p})),makeChat('all-only',other,'',{title:'Outside recent window',lastActivityAt:1,timelineAt:1,activityAt:1,starred:true,codexUnread:true,projectMembership:other})];
    state.chatParents=new Map([['ops-1','ops-0']]);state.localProjectFolders=new Set();state.localChatFolders=new Set([chatFolderKey(p,'Inbox')]);state.openFolders=new Set([AUTO_PROJECT_FOLDER_KEY]);
    state.selectedProjectIds.clear();state.selectedChatIds.clear();state.selectedProjectFolder=state.selectedChatFolder='';state.recentIncludedChatIds.clear();state.recentExcludedChatIds.clear();
    Object.assign(state,{projectId:p,selectedChatId:'ops-0',openProjectId:p,openProjectBranch:'',projectRecentLinked:false,projectsCollapsed:false,projectChatsCollapsed:false,recentProjectMode:'flat',recentChatSort:'custom',recentStatus:'unread',recentStarOnly:true,chatDays:3,recentQuery:'',projectQuery:'',projectChatQuery:'',chatQuery:'',chatProjectFilter:null,mainSearchOpen:false,mainSearchQuery:'',showRecentPinned:false,recentKeywordRules:[],recentExcludedProjectIds:[],settingsOpen:false});
    let serverRows=chats.map(chat=>({...chat})),serverProjects=projects.map(project=>({...project})),fail=false,pending=null,reads=0,opens=0;const calls=[];
    nativeInvoke=async(command,args)=>{
      if(command==='open_chat'){opens++;return null;}
      if(command==='run_codex_action'){
        calls.push({command,args});await new Promise((resolve,reject)=>{pending={resolve,reject};});
        if(fail)throw Error('Codex 授权取消或失败');
        if(args.action==='delete')serverRows=serverRows.filter(chat=>chat.id!==args.threadId);
        if(args.action==='move-project')serverRows=serverRows.map(chat=>chat.id===args.threadId?{...chat,projectId:args.projectId||'synthetic:uncategorized',projectMembership:args.projectId||'synthetic:uncategorized'}:chat);
      }else if(command==='run_project_pin'){calls.push({command,args});serverProjects=serverProjects.map(project=>project.id===args.projectId?{...project,codexPinned:args.enabled}:project);}
      return null;
    };
    loadNativeSnapshot=async()=>{reads++;chats=serverRows.map(chat=>({...chat}));projects=serverProjects.map(project=>({...project}));};loadSelectedChatMetrics=async()=>{};codexMcpEnabled=true;
    const settle=async()=>{const request=pending;pending=null;request.resolve();for(let i=0;i<20;i++)await Promise.resolve();};
    const clipboard=[],oldWrite=navigator.clipboard.writeText;navigator.clipboard.writeText=async text=>{clipboard.push(text);};
    state.recentStatus='all';state.recentStarOnly=false;const target=chats.find(chat=>chat.id==='ops-2');target.diagnostic={kind:'network',severity:'error',message:'原始诊断 <target>\n第二行',source:'test'};
    for(const mode of ['inline','separate'])for(const area of ['structure','regular','pinned','all']){
      state.projectChatLayout=mode;state.showRecentPinned=area==='pinned';target.codexPinned=area==='pinned';state.allChatsOpen=area==='all';render();
      const selector=area==='structure'?(mode==='inline'?'.inline-project-chats':'.project-chat-structure'):area==='pinned'?'.recent-pinned-items':'.recent-regular-list';
      const row=()=>qs(selector+' [data-chat="ops-2"]');
      menuFor(row());
      const [rename,link,title,conversationMenu]=qs('#context-menu').children;
      check(rename?.dataset.id===target.id&&[rename,link,title].map(item=>item.textContent).join(',')==='重命名,复制链接,复制标题','first three actions target the right-clicked chat in the requested order '+mode+'/'+area);
      const pinEntry=conversationMenu.querySelector('[data-codexaction="pin"]');
      check(conversationMenu.querySelector('.context-submenu-trigger span').textContent==='对话'&&pinEntry?.textContent===(area==='pinned'?'取消置顶':'置顶')&&pinEntry.nextElementSibling?.dataset.codexaction==='archive'&&!row().querySelector('.codex-action-pin'),'conversation submenu follows the direct actions and places Pin immediately above Archive '+mode+'/'+area);
      hideContextMenu();
      for(const [label,value] of [['复制标题',target.title],['复制链接','codex://threads/ops-2'],['复制诊断信息',diagnosticTooltip(target)]]){
        menuFor(row());const copy=all('#context-menu [data-menu-action="copy"]').find(button=>button.textContent===label);check(!!copy&&((copy.parentElement.id==='context-menu')===(label!=='复制诊断信息'))&&!all('#context-menu button').some(button=>button.textContent==='复制 ID'),'title/link are direct top-level actions without Copy ID '+mode+'/'+area+'/'+label);await click(copy);check(clipboard.at(-1)===value,'production copy click uses the actual right-click target '+mode+'/'+area+'/'+label);
      }
      menuFor(row());for(const [action,label] of [['chat-preview','对话预览'],['chat-metrics','对话详情']]){const entries=all('#context-menu [data-menu-action="'+action+'"]');check(entries.length===1&&entries[0].parentElement.id==='context-menu'&&entries[0].textContent===label&&entries[0].dataset.id===target.id,'one first-level entry uses the actual target '+mode+'/'+area+'/'+action);}hideContextMenu();
    }
    state.allChatsOpen=false;
    const previewAction=showConversationPreview,detailAction=openChatMetrics,menuHits=[];
    showConversationPreview=async id=>menuHits.push('preview:'+id);openChatMetrics=async id=>menuHits.push('details:'+id);
    displayMenu(itemMenu(target,projects.find(project=>project.id===p),'project-chat',['ops-1',target.id]),30,30);
    check(qs('#context-menu').firstElementChild.getAttribute('aria-disabled')==='true'&&!qs('#context-menu > [data-menu-action="copy"]'),'multiple selection keeps rename disabled and copy actions hidden');
    for(const action of ['chat-preview','chat-metrics']){const entry=qs('#context-menu > [data-menu-action="'+action+'"]');check(entry.getAttribute('aria-disabled')==='true','multiple selection keeps the original single-chat limit '+action);await click(entry);}
    check(menuHits.length===0,'disabled multi-chat preview/details do not dispatch actions');hideContextMenu();
    displayMenu(itemMenu({...target,sourceArchived:true},projects.find(project=>project.id===p),'project-chat'),30,30);
    check(all('#context-menu > [data-menu-action]').map(entry=>entry.textContent).join(',')==='恢复对话,对话预览','archived menu still offers only restore and preview');hideContextMenu();
    for(const width of [320,650])for(const height of [180,260,420]){
      document.defaultView.frameElement.style.width=width+'px';document.defaultView.frameElement.style.height=height+'px';
      for(const action of ['chat-preview','chat-metrics']){
        displayMenu(itemMenu(target,projects.find(project=>project.id===p),'project-chat',[],'',false),width-8,height-8);
        const group=all('#context-menu > .context-submenu').find(group=>group.querySelector('.context-submenu-trigger').textContent.includes('对话')&&!group.querySelector('.context-submenu-trigger').textContent.includes('文件夹')&&!group.querySelector('.context-submenu-trigger').textContent.includes('树'));
        const root=qs('#context-menu');group.scrollIntoView({block:'nearest'});await click(group.querySelector('.context-submenu-trigger'));
        const popup=group.querySelector('.context-submenu-popup'),bounds=popup.getBoundingClientRect(),rootBounds=root.getBoundingClientRect();
        check(bounds.left>=5&&bounds.top>=5&&bounds.right<=width-5&&bounds.bottom<=height-5&&rootBounds.bottom<=height-5,'root and left-opening submenu stay inside a narrow/short viewport '+width+'/'+height);
        check(bounds.left<rootBounds.left&&bounds.right>=group.getBoundingClientRect().left,'left-opening submenu meets its parent item without a mouse gap '+width+'/'+height);
        if(window.captureMenuOnly&&width===320&&height===260&&action==='chat-metrics')window.captureRecentTree?.(`<!doctype html><html ${[...document.documentElement.attributes].map(a=>a.name+'="'+a.value+'"').join(' ')}><head><style>${document.querySelector('style').textContent}</style></head><body>${document.body.innerHTML}</body></html>`);
        if(height===180)check(popup.scrollHeight>popup.clientHeight&&getComputedStyle(popup).overflowY==='auto','too-tall submenu owns its scroll range');
        const item=root.querySelector(':scope > [data-menu-action="'+action+'"]');check(!!item&&!popup.querySelector('[data-menu-action="'+action+'"]'),'preview/details exist only at the first menu level');item.scrollIntoView({block:'nearest'});
        const r=item.getBoundingClientRect(),x=(r.left+r.right)/2,y=(r.top+r.bottom)/2;
        check(document.elementFromPoint(x,y)?.closest('[data-menu-action]')===item,'first-level preview/details remain hit-testable after menu scrolling '+width+'/'+height+'/'+action);
        await click(item);check(menuHits.at(-1)===(action==='chat-preview'?'preview:':'details:')+target.id,'reachable menu item dispatches its real right-click target');
      }
    }
    showConversationPreview=previewAction;openChatMetrics=detailAction;
    document.defaultView.frameElement.style.width='420px';document.defaultView.frameElement.style.height='900px';
    const savedPreview=state.previewEnabled,settingWrites=[],settingsInvoke=nativeInvoke;
    nativeInvoke=async(command,args)=>{if(command==='save_tool_config')settingWrites.push(args.config);return settingsInvoke(command,args);};
    state.settingsOpen=true;state.previewEnabled=true;state.showChatModels=true;codexMcpEnabled=true;render();
    const choice=action=>qs('.settings-workspace [data-action="'+action+'"]');
    const pressed=(action,enabled)=>choice(action).classList.contains('active')===enabled&&choice(action).getAttribute('aria-pressed')===String(enabled);
    const fontBold=()=>choice('toggle-font-row-bold');
    document.defaultView.frameElement.style.width='320px';
    const sizeBoxes=all('.settings-fonts .font-step-value').map(item=>item.getBoundingClientRect());
    check(pressed('toggle-font-row-bold',true)&&sizeBoxes[0].left===sizeBoxes[1].left&&fontBold().getBoundingClientRect().right<=fontBold().nextElementSibling.getBoundingClientRect().left,'the bold button precedes the aligned font-size controls at 320px');
    for(const enabled of [false,true]){
      await click(fontBold());render();
      check(pressed('toggle-font-row-bold',enabled)&&settingWrites.at(-1).fontRowBold===enabled&&
        document.documentElement.style.getPropertyValue('--font-row-weight')===(enabled?'600':'400'),'list bold applies and saves its explicit value: '+enabled);
    }
    document.defaultView.frameElement.style.width='420px';
    check(!qs('.settings-workspace [data-action="toggle-recent-pinned"]')&&!qs('.settings-workspace').textContent.includes('导入将覆盖工具分组、排序和布局；不会修改 Codex 数据。'),'removed Pin setting/import note leave the toolbar switch and import action intact');
    for(const enabled of [false,true]){
      await click(choice('toggle-chat-models'));
      check(pressed('toggle-chat-models',enabled)&&JSON.parse(localStorage.getItem(PREFERENCES_KEY)).showChatModels===enabled,'model toggle reflects and saves '+enabled);
    }
    for(const enabled of [false,true]){
      await click(choice('toggle-conversation-preview'));
      check(state.previewEnabled===enabled&&pressed('toggle-conversation-preview',enabled)&&settingWrites.at(-1).previewEnabled===enabled,'preview toggle reflects and saves '+enabled);
    }
    await click(choice('toggle-codex-mcp'));check(pressed('toggle-codex-mcp',false)&&settingWrites.at(-1).codexMcpEnabled===false&&!qs('#folder-editor').open,'turning MCP off clears highlighting and saves without prompting');
    await click(choice('toggle-codex-mcp'));check(!codexMcpEnabled&&qs('#folder-editor').open,'MCP enable retains its existing consent boundary');await click(qs('#folder-editor [value="cancel"]'));check(pressed('toggle-codex-mcp',false),'cancelled consent keeps MCP disabled');
    await click(choice('toggle-codex-mcp'));await click(qs('#folder-editor [value="submit"]'));check(codexMcpEnabled&&settingWrites.at(-1).codexMcpEnabled===true&&pressed('toggle-codex-mcp',true),'confirmed MCP enable saves and highlights the same toggle');
    state.settingsOpen=false;state.previewEnabled=savedPreview;nativeInvoke=settingsInvoke;render();
    check(opens===0&&state.selectedChatId==='ops-0','copying never opens or selects the right-click target');target.diagnostic=null;target.codexPinned=false;state.recentStatus='unread';state.recentStarOnly=true;state.showRecentPinned=false;render();
    await click(qs('[data-action="app-menu"]'));check(!qs('#context-menu').hidden&&all('#context-menu [data-menu-action]').map(button=>button.textContent).join(',')==='设置','app menu only contains Settings');await click(qs('[data-action="app-menu"]'));check(qs('#context-menu').hidden,'same app icon closes its menu');
    await click(qs('[data-action="app-menu"]'));await click(qs('[data-menu-action="app-settings"]'));check(state.settingsOpen&&!!qs('.settings-workspace'),'app menu opens existing settings');await click(qs('[data-action="close-settings"]'));
    const originalWindowAction=windowAction,windowActions=[];windowAction=async action=>windowActions.push(action);await click(qs('.window-titlebar [data-window-action="minimize"]'));check(windowActions.join(',')==='minimize','only the main minimize action is dispatched');windowAction=originalWindowAction;navigator.clipboard.writeText=oldWrite;
    for(const mode of ['separate','inline']){
      state.projectChatLayout=mode;render();
      const scope=mode==='inline'?'.inline-project-chats':'.project-chat-structure',row=qs(scope+' [data-chat="ops-0"]'),line=row.querySelector('.chat-title-line');
      check(!line.querySelector('.structure-chat-icon')&&line.querySelector('.chat-star-button').nextElementSibling.classList.contains('chat-title'),'Star directly precedes title after removing the bubble in '+mode);
      menuFor(row);const groups=all('#context-menu > .context-submenu');
      check(groups.map(item=>item.querySelector('.context-submenu-trigger span').textContent).join(',')==='对话,对话文件夹,对话树,动态区','shared chat menu group order in '+mode);
      check([...groups[0].querySelectorAll('[data-menu-action]')].slice(0,5).map(item=>item.textContent).join(',')==='移动到项目…,移出项目,置顶,归档,删除'&&!groups[0].querySelector('[data-codexaction="rename"], [data-menu-action="chat-preview"], [data-menu-action="chat-metrics"]'),'remaining chat operations keep their order without duplicate top-level actions in '+mode);
      const danger=document.createElement('span');danger.style.color='var(--danger)';document.body.append(danger);
      check(getComputedStyle(groups[0].querySelector('[data-codexaction="delete"]')).color===getComputedStyle(danger).color,'delete uses the actual theme danger color in '+mode);danger.remove();hideContextMenu();
      const viewport=qs(scope+' .scroll')||qs('.project-structure .scroll');viewport.scrollTop=130;const top=viewport.scrollTop;check(top>0,'fixture has a real scroll range in '+mode);
      const folds=[...state.openChatFolders].join(','),selection=state.selectedChatId;await click(qs('[data-action="toggle-all-chats"]'));
      check(state.allChatsOpen&&qs('[data-action="toggle-all-chats"]').getAttribute('aria-pressed')==='true'&&!!qs('.all-chats-workspace [data-chat="all-only"]')&&!qs('.navigation-tabs'),'one button exposes all chats, including outside activity scope, in '+mode);
      check(all('[data-action="toggle-main-search"]').length===1&&!qs('.all-chats-workspace [data-action="toggle-search"]'),'all chats reuses the unique titlebar search');
      state.recentExcludedProjectIds=[p];render(true);await click(qs('[data-action="toggle-all-chats"]'));
      check(!state.allChatsOpen&&state.recentStatus==='unread'&&state.recentStarOnly&&state.chatDays===3&&state.selectedChatId===selection&&[...state.openChatFolders].join(',')===folds&&viewport.isConnected&&viewport.scrollTop===top,'return restores filters, disclosure, selection and actual scroll in '+mode);
      state.chatProjectFilter=null;
    }
    const projectMenu=()=>{menuFor(project(p).querySelector('.project-row'));return qs('#context-menu');};
    let pm=projectMenu();check(pm.firstElementChild.dataset.menuAction==='codex-project-pin'&&pm.children[1].dataset.menuAction==='new'&&!pm.querySelector('[data-menu-action="toggle-project-star"]')&&pm.textContent.includes('打开路径')&&pm.textContent.includes('项目文件夹'),'project menu starts with Pin and New chat and keeps grouped folder/path actions');
    const wasStarred=projectStarred(byProject(p)),wasPinned=!!byProject(p).codexPinned;
    await click(pm.querySelector('[data-menu-action="codex-project-pin"]'));check(!!byProject(p).codexPinned!==wasPinned&&projectStarred(byProject(p))===wasStarred,'project Pin uses its independent native action');
    pm=projectMenu();await click(pm.querySelector('[data-menu-action="codex-project-pin"]'));calls.length=0;
    state.projectChatLayout='inline';render();await click(qs('[data-action="toggle-all-chats"]'));await click(qs('[data-action="toggle-main-search"]'));
    state.mainSearchScope='chat';const query=qs('[data-input="main-query"]');query.value='Outside recent window';fire(query,'input');
    check(!!qs('.search-result[data-id="all-only"]'),'unified search remains usable from all chats');
    await click(qs('.search-result[data-id="all-only"]'));check(!state.allChatsOpen&&state.projectId===other&&state.selectedChatId==='all-only','an explicit search hit returns to the normal layout and locates its chat');
    Object.assign(state,{projectId:p,selectedChatId:'ops-0',openProjectId:p,openProjectBranch:'',mainSearchOpen:false});render();
    const row=()=>qs('.inline-project-chats [data-chat="ops-0"]'),deleteButton=()=>{menuFor(row());return qs('#context-menu [data-codexaction="delete"]');};
    await click(deleteButton());const dialog=qs('#folder-editor');
    check(dialog.open&&dialog.textContent.includes('永久删除对话？')&&dialog.textContent.includes('实际右键目标')&&!dialog.textContent.includes('无法撤销')&&document.activeElement===dialog.querySelector('footer [value="cancel"]'),'permanent deletion shows the real title and focuses Cancel without the removed explanation');
    await click(dialog.querySelector('footer [value="cancel"]'));check(!dialog.open&&!calls.length&&!!row(),'cancel does not call native deletion or remove the chat');
    await click(deleteButton());fire(dialog,'cancel');check(!dialog.open&&!calls.length&&!!row(),'Escape/cancel closes the dialog without deletion');
    reads=0;fail=true;await click(deleteButton());await click(dialog.querySelector('[value="submit"]'));check(!!pending&&!!row(),'the row remains while native authorization is pending');await settle();check(!!row()&&reads===0&&calls.at(-1).args.threadId==='ops-0','native cancellation/failure retains the actual right-click target');
    fail=false;menuFor(row());await click(qs('#context-menu [data-targetaction="codex-project"]'));
    check(!!qs('#target-picker [data-value="MoveTarget"]')&&!qs('#target-picker [data-value="NativeOps"]'),'native project picker offers legal destination projects');
    await click(qs('#target-picker [data-value="MoveTarget"]'));check(chats.find(chat=>chat.id==='ops-0').projectId===p,'project membership does not change before native confirmation');await settle();
    check(chats.find(chat=>chat.id==='ops-0').projectId===other&&calls.at(-1).args.projectId===other&&reads===1,'successful native move is reflected only by catalog read-back');
    const removal=runCodexChatAction(chats.find(chat=>chat.id==='ops-0'),'move-project');await settle();await removal;
    check(chats.find(chat=>chat.id==='ops-0').projectMembership==='synthetic:uncategorized'&&calls.at(-1).args.projectId===null,'moving out uses native null membership and refreshed catalog');
    const deletion=runCodexChatAction(chats.find(chat=>chat.id==='ops-0'),'delete');check(chats.some(chat=>chat.id==='ops-0'),'successful delete also waits for native acknowledgement');await settle();await deletion;
    check(!chats.some(chat=>chat.id==='ops-0')&&calls.at(-1).args.threadId==='ops-0','confirmed deletion removes only the actual target after read-back');
    await chatNavigation.open('ops-3');await chatNavigation.open('ops-4');await chatNavigation.back();
    await click(qs('[data-action="history-forward"]'));check(state.selectedChatId==='ops-4','forward reopens the next clicked conversation');await click(qs('[data-action="history-back"]'));check(state.selectedChatId==='ops-3','back reopens the preceding clicked conversation');
    check(qs('[data-action="history-back"] use').getAttribute('href')==='#i-chevron-left'&&qs('[data-action="history-forward"] use').getAttribute('href')==='#i-chevron-right'&&getComputedStyle(qs('[data-action="history-back"] .icon')).width==='14px','history uses the shared thin 14px chevrons');
    await chatNavigation.open('ops-1');await chatNavigation.open('ops-3');await chatNavigation.open('ops-4');
    const navigationIds=chatNavigation.snapshot().ids,historyTitle=chats.find(chat=>chat.id==='ops-1'),originalTitle=historyTitle.title;historyTitle.title='历史长标题'.repeat(50);
    menuFor(qs('[data-action="history-back"]'));
    let historyItems=all('#context-menu > [data-menu-action="history-go"]'),historyBox=qs('#context-menu').getBoundingClientRect(),arrowBox=qs('[data-action="history-back"]').getBoundingClientRect();
    check(historyItems[0].dataset.offset==='-1'&&historyItems[1].dataset.offset==='-2'&&historyItems[1].textContent===historyTitle.title&&historyItems[1].title===historyTitle.title,'Back right-click lists preceding conversations nearest first with full-title tips');
    check(historyBox.top>=arrowBox.bottom&&historyBox.bottom<=window.innerHeight-5&&qs('#context-menu').scrollWidth<=qs('#context-menu').clientWidth,'history opens below its arrow, scrolls within the viewport, and clips long labels');
    let historyOpens=opens;await click(historyItems[1]);check(state.selectedChatId==='ops-1'&&opens===historyOpens+1&&chatNavigation.snapshot().ids.join(',')===navigationIds.join(','),'choosing an older entry opens only that conversation and preserves the forward history');historyTitle.title=originalTitle;
    menuFor(qs('[data-action="history-forward"]'));historyItems=all('#context-menu > [data-menu-action="history-go"]');
    check(historyItems[0].dataset.offset==='1'&&historyItems[1].dataset.offset==='2','Forward right-click lists following conversations nearest first');
    historyOpens=opens;await click(historyItems[1]);check(state.selectedChatId==='ops-4'&&opens===historyOpens+1&&qs('[data-action="history-forward"]').disabled&&!qs('.chat-history-controls').hidden,'forward menu jumps once and leaves the unavailable direction visible but disabled');
    for(const selector of ['[data-action="history-forward"]','.window-name','.window-drag','[data-action="app-menu"]','[data-action="toggle-main-search"]','[data-action="toggle-window-pin"]']){menuFor(qs(selector));check(qs('#context-menu').hidden,'unavailable arrow or other titlebar right-click has no configuration menu: '+selector);}
    const frame=document.defaultView.frameElement,dragAction=windowAction,gestures=[];windowAction=async action=>gestures.push(action);
    for(const lang of ['zh','en'])for(const width of [320,650]){
      setLanguage(lang);frame.style.width=width+'px';render();const bar=qs('.window-titlebar'),buttons=[...bar.querySelectorAll('button')],boxes=buttons.map(button=>button.getBoundingClientRect());
      check(!qs('.chat-history-controls').hidden&&boxes.every(box=>box.left>=0&&box.right<=width)&&boxes.every((box,index)=>!index||box.left>=boxes[index-1].right),'visible navigation and all topbar buttons stay separate and within '+width+'/'+lang);
      check(qs('.window-drag').getBoundingClientRect().width>=12&&qs('.window-name').scrollWidth<=qs('.window-name').clientWidth,'ChatPane wordmark and a usable drag region remain at '+width+'/'+lang);
    }
    fire(qs('.window-name'),'mousedown',{button:0,detail:1});fire(qs('.window-drag'),'mousedown',{button:0,detail:1});fire(qs('[data-action="app-menu"]'),'mousedown',{button:0,detail:1});await click(qs('[data-window-action="minimize"]'));check(gestures.join(',')==='startDragging,startDragging,minimize','title and blank area drag, while menu and minimize remain independent');
    windowAction=dragAction;frame.style.width='420px';setLanguage('zh');
    nativeInvoke=oldInvoke;loadNativeSnapshot=oldLoad;loadSelectedChatMetrics=oldMetrics;codexMcpEnabled=oldMcp;
    state.recentStarOnly=false;state.recentStatus='all';state.mainSearchOpen=false;state.mainSearchQuery='';
  }
  {
    const invoke=nativeInvoke,load=loadNativeSnapshot,metrics=loadSelectedChatMetrics,now=Date.now(),old=now-20*86400000,p='AllScopeA',q='AllScopeB';
    projects=[makeProject(p),makeProject(q)];
    const row=(id,project=p,extra={})=>makeChat(id,project,'',{projectMembership:project,starred:true,turnId:id+'-turn',lastActivityAt:old,timelineAt:old,lastInputAt:old,working:true,executionStatus:'inProgress',...extra});
    chats=[row('all-current',p,{lastActivityAt:now,timelineAt:now}),row('all-excluded'),row('all-keyword',p,{title:'排除项'}),row('all-unstarred',p,{starred:false}),row('all-other',q),row('all-archived',p,{sourceArchived:true}),row('all-parent',p,{working:false,executionStatus:'completed',lastActivityAt:now,timelineAt:now}),row('all-child'),row('all-pin',p,{codexPinned:true}),row('all-current-excluded',p,{lastActivityAt:now,timelineAt:now}),row('all-unread',p,{working:false,executionStatus:'completed',codexUnread:true}),row('all-unread-other',p,{working:false,executionStatus:'completed',codexUnread:true}),row('normal-unread',p,{working:false,executionStatus:'completed',codexUnread:true,lastActivityAt:now,timelineAt:now})];
    state.chatParents=new Map([['all-child','all-parent']]);state.recentChatOrder=chats.map(chat=>chat.id);state.selectedChatIds.clear();state.selectedProjectIds.clear();state.localProjectFolders.clear();state.localChatFolders.clear();state.openFolders=new Set([AUTO_PROJECT_FOLDER_KEY]);
    Object.assign(state,{projectId:p,selectedChatId:'all-current',openProjectId:p,openProjectBranch:'',projectChatLayout:'inline',projectRecentLinked:false,chatDays:3,recentStatus:'working',recentStarOnly:true,recentQuery:'',recentExcludedProjectIds:[q],recentKeywordRules:[{pattern:'排除项',mode:'contains'}],showRecentPinned:true,mainSearchOpen:false,mainSearchQuery:'',projectArchiveOpen:false,chatsLowerPanel:'',recentProjectMode:'groups',recentChatSort:'status-asc'});
    state.recentIncludedChatIds.clear();state.recentExcludedChatIds=new Set(['all-excluded','all-current-excluded']);recentCollapsedProjects.clear();recentPinnedCollapsed=false;
    state.allChatsControls=recentControls({recentStatus:'working',recentStarOnly:true,recentExcludedProjectIds:[q],recentProjectMode:'groups',recentChatSort:'status-asc',showRecentPinned:true});
    let updateRows=[],totalReads=0,openCalls=0;
    nativeInvoke=async(command,args)=>{
      if(command==='get_chat_activity')return {chats:updateRows,projects:[]};
      if(command==='get_chat_title_totals'){totalReads++;return null;}
      if(command==='get_chat_service_tiers')return args.threadIds.map(id=>[id,chats.find(chat=>chat.id===id)?.turnId,null]);
      if(command==='open_chat')openCalls++;
      return null;
    };loadNativeSnapshot=async()=>{};loadSelectedChatMetrics=async()=>{};nativeLoaded=true;pendingActivityIds.clear();pendingHistoryIds.clear();pendingFullRefresh=pendingCatalogRefresh=pendingHistoryRefresh=false;
    render();const normalCount=()=>Number(qs('[data-status="working"] .recent-count').textContent);
    check(normalCount()===2&&idsNow().sort().join(',')==='all-child,all-current,all-parent'&&upper().querySelector('[data-chat="all-pin"]'),'the lower date-qualified tree and upper all-date Pin coexist');
    await click(qs('.recent-regular-list [data-recent-project="'+p+'"]'));check(recentCollapsedProjects.has(p),'normal view fixture stores a manual folded group');
    await click(qs('[data-action="toggle-all-chats"]'));
    const allCalendar=qs('[data-day-scope="global"]');
    check(state.chatDays===3&&allCalendar.textContent.trim()==='0'&&allCalendar.previousElementSibling.matches('[data-action="open-recent-rules"]:disabled')&&qs('.recent-project-new'),'all chats shares the toolbar with disabled rules and an independent 0-day calendar');
    await click(allCalendar);
    let allDaysInput=qs('.recent-days-editor input[name="prompt-value"]');
    allDaysInput.value='1';fire(allDaysInput,'input');await click(qs('.recent-days-editor [value="submit"]'));
    check(state.chatDays===3&&state.allChatsDates.chatDays===1&&!projectRecentBaseChats().some(chat=>chat.id==='all-pin'),'a saved all-chats range filters that view without updating the dynamic range');
    await click(qs('[data-day-scope="global"]'));
    allDaysInput=qs('.recent-days-editor input[name="prompt-value"]');
    allDaysInput.value='0';fire(allDaysInput,'input');await click(qs('.recent-days-editor [value="submit"]'));
    await click(qs('.recent-regular-list [data-recent-project="'+p+'"]'));
    const expected=['all-current','all-excluded','all-keyword','all-parent','all-child','all-pin','all-current-excluded'].sort();
    for(const mode of ['groups','blocks','flat','hidden'])for(const sort of ['status-asc','custom']){
      state.recentProjectMode=mode;state.recentChatSort=sort;render();
      const ids=idsNow();
      check([...ids].sort().join(',')===expected.join(',')&&new Set(ids).size===ids.length&&normalCount()===6,'all-date scope and counts '+mode+'/'+sort+' '+JSON.stringify({ids,working:normalCount(),folded:[...state.collapsedChatBranches],groupFolds:[...recentCollapsedProjects]}));
      check(!!qs('.recent-pinned-items [data-chat="all-pin"]')&&!!qs('.recent-regular-list [data-chat="all-pin"]'),'all-date view keeps one copy in each area: '+mode+'/'+sort);
    }
    recentTotalsDirty=true;await refreshRecentTitleTotals();check(totalReads===0,'entering all chats does not start a full-history totals scan');
    state.recentProjectMode='groups';render();
    if(window.captureRecentTree&&!window.captureMenuOnly){const frame=document.defaultView.frameElement,width=frame.style.width;frame.style.width='320px';render();window.captureRecentTree(document.documentElement.outerHTML);frame.style.width=width;render();}
    state.recentProjectMode='flat';state.recentChatSort='custom';await click(qs('[data-status="all"]'));const pinOrder=[...state.recentPinnedChatOrder];
    const source=qs('.recent-regular-list [data-chat="all-keyword"]'),target=qs('.recent-regular-list [data-chat="all-current"]'),bounds=target.getBoundingClientRect(),y=bounds.top+1;
    fire(source,'pointerdown',{button:0,clientX:20,clientY:source.getBoundingClientRect().top+2});fire(source,'dragstart',{dataTransfer:transfer});check(!!draggedCustomChat,'all-chats manual row drag uses the production dynamic handler');fire(target,'dragover',{dataTransfer:transfer,clientX:20,clientY:y});fire(target,'drop',{dataTransfer:transfer,clientX:20,clientY:y});fire(source,'dragend',{dataTransfer:transfer});suppressChatOpen=false;
    check(state.recentChatOrder.indexOf('all-keyword')<state.recentChatOrder.indexOf('all-current')&&state.recentPinnedChatOrder.join(',')===pinOrder.join(','),'all-chats manual drop preserves separate pinned order');
    state.recentChatSort='status-asc';render();await click(qs('[data-status="unread"]'));await click(qs('.project-recent-list [data-chat="all-unread"]'));
    const current=chats.find(chat=>chat.id==='all-unread');updateRows=[{...current,lastActivityAt:current.timelineAt,archived:false,codexUnread:false}];queueSourceRefresh({threads:[current.id]});await flushSourceRefresh();
    check(!!qs('.project-recent-list [data-chat="all-unread"].selected')&&Number(qs('[data-status="unread"] .recent-count').textContent)===2&&openCalls===1,'production all-chats click and source refresh retain the read row with true unread count');
    await click(qs('[data-action="toggle-all-chats"]'));
    check(!state.allChatsOpen&&state.recentStatus==='working'&&state.recentProjectMode==='groups'&&state.recentChatSort==='status-asc'&&state.recentStarOnly&&state.recentExcludedProjectIds.join(',')===q&&state.selectedChatId==='all-current'&&recentCollapsedProjects.has(p)&&normalCount()===2,'return restores original filters, ordering mode, selection and manual folded group');
    check(chats.find(chat=>chat.id==='all-unread').codexUnread===false&&state.recentChatOrder.indexOf('all-keyword')<state.recentChatOrder.indexOf('all-current'),'actual read and manual order operations survive returning to the original view');
    await click(qs('[data-status="unread"]'));if(recentCollapsedProjects.has(p))await click(qs('.recent-regular-list [data-recent-project="'+p+'"]'));await click(qs('.project-recent-list [data-chat="normal-unread"]'));
    const normal=chats.find(chat=>chat.id==='normal-unread');updateRows=[{...normal,lastActivityAt:normal.timelineAt,archived:false,codexUnread:false}];queueSourceRefresh({threads:[normal.id]});await flushSourceRefresh();check(!!qs('.project-recent-list [data-chat="normal-unread"].selected'),'normal view read-retention fixture is active');
    await click(qs('[data-action="toggle-all-chats"]'));await click(qs('[data-action="toggle-all-chats"]'));check(!!qs('.project-recent-list [data-chat="normal-unread"].selected')&&Number(qs('[data-status="unread"] .recent-count').textContent)===0,'return restores normal status-member and selected-read retention without falsifying counters');
    nativeInvoke=invoke;loadNativeSnapshot=load;loadSelectedChatMetrics=metrics;state.recentExcludedChatIds.clear();state.recentKeywordRules=[];state.recentExcludedProjectIds=[];state.recentStatus='all';state.recentStarOnly=false;state.showRecentPinned=false;recentCollapsedProjects.clear();
  }
  {
    const p='ControlsA',q='ControlsB',invoke=nativeInvoke;
    projects=[makeProject(p),makeProject(q)];
    chats=[makeChat('controls-pin',p,'',{codexPinned:true,starred:true}),makeChat('controls-work',p,'',{working:true,starred:true}),makeChat('controls-read',q,'',{starred:true}),makeChat('controls-other',q,'',{working:true})];
    state.chatParents.clear();state.allChatsControls=recentControls();
    Object.assign(state,{allChatsOpen:false,projectId:p,selectedChatId:'',recentStatus:'working',recentStarOnly:false,recentExcludedProjectIds:[q],recentProjectMode:'groups',recentProjectColumnVisible:false,recentChatSort:'custom',recentProjectSort:'custom',showRecentPinned:true,recentQuery:'',chatDays:3,settingsOpen:false,projectArchiveOpen:false});
    state.recentIncludedChatIds.clear();state.recentExcludedChatIds.clear();state.recentKeywordRules=[];state.selectedChatIds.clear();recentReadHolds.clear();recentStatusView={key:'',ids:[]};recentSelection=null;
    nativeInvoke=async()=>null;render();
    const controls=()=>JSON.stringify(recentControls(state)),normal=controls(),flags=JSON.stringify(chats.map(chat=>[chat.id,chat.starred,chat.codexPinned]));
    const button=name=>qs('.project-recent-panel [data-action="'+name+'"]'),pick=id=>qs('[data-picker="recent-project"] [data-action="pick-project"][data-value="'+id+'"]');
    await click(qs('[data-action="toggle-all-chats"]'));
    check(state.recentChatSort==='status-asc'&&state.recentProjectMode==='hidden'&&state.recentStatus==='all'&&!state.recentStarOnly&&!state.showRecentPinned&&!state.recentExcludedProjectIds.length&&button('toggle-recent-chat-sort').classList.contains('active'),'first all-chats visit defaults to flat without project columns and keeps independent controls');
    await click(button('toggle-recent-chat-sort'));await click(button('toggle-recent-project-column'));await click(button('toggle-recent-pinned'));await click(button('toggle-recent-star'));await click(qs('[data-status="read"]'));
    await click(qs('[data-picker="recent-project"] > button'));await click(pick(p));
    const allControls=controls(),stored=JSON.parse(localStorage.getItem(PREFERENCES_KEY));
    check(state.recentChatSort==='custom'&&state.recentProjectMode==='groups'&&state.recentStatus==='read'&&state.recentStarOnly&&state.showRecentPinned&&state.recentExcludedProjectIds.join(',')===p,'production toolbar buttons update only the all-chats choices');
    check(JSON.stringify(recentControls(stored))===normal&&JSON.stringify(stored.allChatsControls)===allControls,'saving or shutting down in all chats writes both independent records without overwriting the dynamic view');
    const exported=configurationDocument();validateConfiguration({version:1,data:documentToStorage(exported)});
    check(JSON.stringify(recentControls(exported.layout))===normal&&JSON.stringify(exported.layout.allChatsControls)===allControls,'configuration export/import preserves both control records while all chats is active');
    await click(qs('[data-action="toggle-all-chats"]'));check(controls()===normal,'return restores every original dynamic button');
    await click(button('toggle-recent-chat-sort'));await click(button('toggle-recent-project-column'));await click(button('toggle-recent-pinned'));await click(button('toggle-recent-star'));await click(qs('[data-status="all"]'));
    await click(qs('[data-picker="recent-project"] > button'));await click(pick(q));
    const changedNormal=controls();check(changedNormal!==normal&&JSON.stringify(state.allChatsControls)===allControls,'changing dynamic buttons leaves the remembered all-chats values untouched');
    await click(qs('[data-action="toggle-all-chats"]'));check(controls()===allControls,'reentering all chats restores its own choices rather than the latest dynamic choices');
    const row=chats.find(chat=>chat.id==='controls-read'),before={...row};row.working=true;refreshSourceChatViews([{before,chat:row}]);
    check(controls()===allControls&&JSON.stringify(chats.map(chat=>[chat.id,chat.starred,chat.codexPinned]))===flags,'background status updates and view controls do not change the other profile or actual Star/Pin data');
    await click(qs('[data-action="toggle-all-chats"]'));check(controls()===changedNormal,'return after a background update still restores the latest dynamic record');
    state.recentStatus='all';state.recentStarOnly=false;state.recentExcludedProjectIds=[];state.recentChatSort='status-asc';state.showRecentPinned=false;state.allChatsControls=recentControls();nativeInvoke=invoke;
  }
  {
    const clock=Date.now,invoke=nativeInvoke,load=loadNativeSnapshot,metrics=loadSelectedChatMetrics;
    let now=new Date(2026,11,4,12).getTime();Date.now=()=>now;
    const p='DateTree',q='DateOther',old=new Date(2026,10,1,12).getTime(),edge=new Date(2026,11,2).getTime();
    const dated=(id,time=old,extra={},project=p)=>makeChat(id,project,'',{projectMembership:project,timelineAt:time,lastActivityAt:time,lastInputAt:time,starred:true,...extra});
    projects=[makeProject(p),makeProject(q)];
    chats=[dated('date-parent'),dated('date-child',edge,{working:true,executionStatus:'inProgress'}),dated('date-sibling'),dated('date-old-alone'),dated('date-future',new Date(2026,11,20).getTime()),dated('date-other',old,{},q),dated('date-excluded-parent'),dated('date-excluded-seed',edge),dated('date-keyword-parent'),dated('date-keyword-seed',edge,{title:'date-drop'}),dated('date-archived-parent'),dated('date-archived-seed',edge,{sourceArchived:true})];
    state.chatParents=new Map([['date-child','date-parent'],['date-sibling','date-parent'],['date-other','date-parent'],['date-excluded-seed','date-excluded-parent'],['date-keyword-seed','date-keyword-parent'],['date-archived-seed','date-archived-parent']]);
    Object.assign(state,{allChatsOpen:false,projectId:p,selectedChatId:'',projectRecentLinked:false,chatDays:3,recentStatus:'all',recentStarOnly:false,recentQuery:'',recentProjectMode:'groups',recentChatSort:'status-asc',recentProjectSort:'custom',recentProjectOrder:[p,q],showRecentPinned:false,recentExcludedProjectIds:[],recentKeywordRules:[{pattern:'date-drop',mode:'whole'}],mainSearchOpen:false,projectArchiveOpen:false,chatsLowerPanel:'',settingsOpen:false});
    state.recentIncludedChatIds.clear();state.recentExcludedChatIds=new Set(['date-excluded-seed']);state.selectedChatIds.clear();state.collapsedChatBranches.clear();recentCollapsedProjects.clear();recentPinnedCollapsed=false;recentReadHolds.clear();recentStatusView={key:'',ids:[]};recentSelection=null;
    nativeInvoke=async(command)=>command==='get_chat_activity'?{chats:[{...chats.find(chat=>chat.id==='date-child'),codexUnread:false}],projects:[]}:null;loadNativeSnapshot=async()=>{};loadSelectedChatMetrics=async()=>{};
    const baseIds=()=>projectRecentBaseChats(false).map(chat=>chat.id).sort().join(','),mainIds='date-child,date-parent,date-sibling';
    check(baseIds()===mainIds,'3 D includes old parent and sibling from a recent child, but excluded/keyword/archived seeds and cross-project saved edges cannot trigger them');
    render();
    const dayInput=()=>qs('.recent-days-editor input');
    const setDayDraft=value=>{dayInput().value=String(value);fire(dayInput(),'input');};
    const confirmDays=(value)=>{setDayDraft(value);fire(dayInput(),'keydown',{key:'Enter'});};
    const dayButton=(scope,id='')=>qs(`[data-day-scope="${scope}"][data-project-id="${id}"]`);
    await click(dayButton('global'));setDayDraft(1);
    check(all('[data-calendar-preset]').map(button=>button.dataset.calendarPreset).join(',')==='0,1,3,7'&&!qs('.recent-calendar-presets [value="follow"]'),'the global calendar shows just the four numeric presets and custom input');
    check(baseIds()===mainIds,'typing a global draft leaves the list unchanged');
    fire(dayInput(),'keydown',{key:'Escape'});
    check(!qs('#folder-editor').open&&state.chatDays===3,'Esc cancels a calendar draft');
    await click(dayButton('global'));
    await click(qs('[data-calendar-date="2026-12-02"]'));
    await click(qs('[data-calendar-date="2026-12-04"]'));
    check(state.chatDays===3&&baseIds()===mainIds,'mouse calendar selection is a draft until applied');
    await click(qs('.recent-days-editor button[value="submit"]'));
    check(state.chatDays.join(',')==='2026-12-02,2026-12-04'&&dayButton('global').textContent.trim()==='3'&&dayButton('global').title.includes('2026-12-02'),'a fixed date range includes both ends and its button shows the inclusive count');
    await click(dayButton('global'));
    check(all('.recent-calendar-grid [aria-pressed="true"]').length===3,'opening a saved interval selects its original dates');
    await click(qs('[data-calendar-preset="3"]'));await click(qs('.recent-days-editor button[value="submit"]'));
    const projectDaysMenu=target=>{menuFor(target);return qs('#context-menu:not([hidden]) [data-menu-action="recent-project-days"]');};
    const editProjectDays=()=>click(projectDaysMenu(heading(p)));
    menuFor(heading(p));
    const hideProject=qs('#context-menu > [data-menu-action="recent-project-hide"]');
    check(hideProject?.textContent==='隐藏项目'&&hideProject.dataset.projectid===p&&hideProject.nextElementSibling.dataset.menuAction==='recent-project-days','group menu puts Hide project before Project days');
    check(hideProject.nextElementSibling.nextElementSibling?.dataset.menuAction==='directory'&&hideProject.nextElementSibling.nextElementSibling.dataset.id===p&&hideProject.nextElementSibling.nextElementSibling.querySelector('use')?.getAttribute('href')==='#i-folder-open','group menu opens the matching project path with a folder icon');
    check(hideProject.firstChild.matches('svg')&&hideProject.firstChild.innerHTML===qs('.recent-filter-icon').innerHTML,'Hide project starts with the same funnel as the activity toolbar');
    check(hideProject.firstChild.getBoundingClientRect().width===hideProject.nextElementSibling.querySelector('svg').getBoundingClientRect().width,'the funnel and calendar occupy equal menu space');
    await click(hideProject);
    check(!heading(p)&&!qs('.recent-regular-list [data-chat="date-parent"]')&&JSON.parse(localStorage.getItem(PREFERENCES_KEY)).recentExcludedProjectIds.includes(p),'hiding a group updates and saves the existing project filter');
    await click(qs('[data-picker="recent-project"] > button'));
    const restoreProject=qs('[data-picker="recent-project"] [data-value="'+p+'"]');
    check(restoreProject?.getAttribute('aria-selected')==='false','the project filter shows the hidden project as deselected');
    await click(restoreProject);
    check(!!heading(p)&&!state.recentExcludedProjectIds.includes(p),'checking the project again restores its group');
    closePicker();
    check(!dayButton('project',p),'the group calendar is hidden when its rule follows the global rule');
    await editProjectDays();await click(qs('[data-calendar-date="2026-12-02"]'));await click(qs('[data-calendar-date="2026-12-04"]'));await click(qs('.recent-days-editor button[value="submit"]'));
    check(dayButton('project',p)?.textContent.trim()==='3'&&getComputedStyle(dayButton('project',p)).color===getComputedStyle(dayButton('global')).color,'a same-length fixed override is distinct and its calendar uses the global calendar color');
    await editProjectDays();confirmDays(3);
    check(state.recentProjectDays[p]===3&&!dayButton('project',p)&&heading(p).getAttribute('aria-expanded')==='true','an explicit value equal to the global one remains saved while the group calendar is hidden');
    await click(dayButton('global'));confirmDays(1);
    check(state.chatDays===1&&baseIds()===mainIds&&dayButton('project',p).textContent.trim()==='3','changing global days skips an explicit same-value project setting');
    await click(qs('[data-picker="recent-project"] > button'));
    const dateHiddenProject=qs('[data-picker="recent-project"] [data-value="'+q+'"]');
    await click(projectDaysMenu(dateHiddenProject));confirmDays(0);
    check(baseIds().includes('date-other')&&state.recentProjectDays[q]===0,'existing project filter can recover a project with no date-qualified rows');
    for(const mode of ['groups','blocks','flat','hidden']){
      state.recentProjectMode=mode;render();
      const row=qs('.recent-regular-list [data-chat="date-parent"]');
      check(!projectDaysMenu(row)&&qs('#context-menu:not([hidden]) [data-menu-action="recent-include"]'),'conversation menus keep the other activity rules but omit project days: '+mode);
      const projectTarget=mode==='groups'?heading(p):row.querySelector('.global-chat-project');
      if(projectTarget){
        const item=projectDaysMenu(projectTarget);
        check(item?.dataset.projectid===p&&item.textContent.trim()==='项目天数'&&item.querySelector('use')?.getAttribute('href')==='#i-calendar'&&getComputedStyle(item).display==='flex'&&getComputedStyle(item).whiteSpace==='nowrap','project heading or column offers one icon-and-text date row: '+mode);
      }
      hideContextMenu();
    }
    state.recentProjectMode='groups';render();
    await editProjectDays();
    check(dayInput().nextElementSibling.matches('button[value="follow"]')&&dayInput().nextElementSibling.textContent.trim()==='全局','project calendar has Global just after the custom field');
    await click(qs('.recent-days-editor button[value="follow"]'));
    check(!Object.hasOwn(state.recentProjectDays,p)&&!baseIds().includes('date-child'),'follow removes the override and immediately applies global days');
    await click(dayButton('project',q));
    await click(qs('.recent-days-editor button[value="follow"]'));
    await click(dayButton('global'));confirmDays(3);
    const requests=[];const priorDayInvoke=nativeInvoke;nativeInvoke=async(command,args)=>{if(command==='new_chat')requests.push(args);return null;};
    state.projectId=q;
    await click(group(p).querySelector('.recent-project-new'));
    check(requests.length===1&&requests[0].projectId===p&&heading(p).getAttribute('aria-expanded')==='true','group New targets its own project and does not toggle the heading');
    nativeInvoke=priorDayInvoke;
    const oldPin=chats.find(chat=>chat.id==='date-sibling');oldPin.codexPinned=true;state.showRecentPinned=true;state.pinnedChatDays=null;render();
    check(!upper()&&Number(pinHead().querySelector('.count').textContent)===0&&dayButton('pinned').title.includes('跟随全局')&&dayButton('pinned').textContent.trim()==='3','the inherited Pin rule hides an old Pin but leaves the zero-count header and calendar');
    await click(dayButton('global'));confirmDays(0);
    check(!!upper()?.querySelector(`[data-chat="${oldPin.id}"]`)&&state.pinnedChatDays===null&&dayButton('pinned').textContent.trim()==='0','changing the global rule updates inherited Pin days and membership');
    await click(dayButton('global'));confirmDays(3);
    await click(dayButton('pinned'));
    check(dayInput().nextElementSibling.matches('button[value="follow"][aria-pressed="true"]')&&pinHead().getAttribute('aria-expanded')==='true','the Pin calendar opens without folding its header and highlights the inherited value after the input');
    await click(qs('.recent-days-editor button[value="submit"]'));
    check(state.pinnedChatDays===null,'applying an unchanged inherited calendar leaves it inherited');
    await click(dayButton('pinned'));confirmDays(1);
    check(!upper()&&pinHead().querySelector('.count').textContent==='0'&&idsNow().includes(oldPin.id)&&state.pinnedChatDays===1,'empty dated Pins keep a usable calendar and do not change the lower tree');
    await click(dayButton('pinned'));await click(qs('.recent-calendar-presets [value="follow"]'));
    check(state.pinnedChatDays===null&&JSON.parse(localStorage.getItem(PREFERENCES_KEY)).pinnedChatDays===null&&dayButton('pinned').textContent.trim()==='3','using Global clears the Pin override and persists inheritance');
    await click(dayButton('pinned'));confirmDays(0);oldPin.codexPinned=false;
    state.showRecentPinned=false;
    for(const mode of ['groups','blocks','flat','hidden'])for(const sort of ['status-asc','custom'])for(const pins of [false,true]){
      state.recentProjectMode=mode;state.recentChatSort=sort;state.showRecentPinned=pins;chats.find(chat=>chat.id==='date-sibling').codexPinned=pins;render();
      const shown=idsNow();
      check(shown.sort().join(',')===mainIds&&new Set(shown).size===3&&qs('[data-status="all"] .recent-count').textContent==='3'&&qs('[data-status="working"] .recent-count').textContent==='1','date-tree expansion keeps true ID counts and Pin ownership '+mode+'/'+sort+'/'+pins);
      if(pins)check(!!qs('.recent-pinned-items [data-chat="date-sibling"]')&&!!qs('.recent-regular-list [data-chat="date-sibling"]'),'independent Pin copy leaves the companion in the lower tree');
      if(mode==='groups')check(all('.recent-project-group > .project-status-end .project-count-badge.working .project-badge-value').reduce((sum,node)=>sum+Number(node.textContent),0)===1,'project headers count the single real worker, not its accompanying tree');
    }
    state.recentProjectMode='groups';state.recentChatSort='status-asc';state.showRecentPinned=false;chats.find(chat=>chat.id==='date-sibling').codexPinned=false;render();
    const disclosure=()=>qs('.recent-regular-list [data-chat="date-parent"] [data-action="toggle-chat-branch"]');
    await click(disclosure());const folded=disclosure().dataset.branchKey;
    refreshRecentWindow();check(state.collapsedChatBranches.has(folded)&&disclosure().getAttribute('aria-expanded')==='false'&&!qs('.recent-regular-list [data-chat="date-child"]')&&qs('[data-status="working"] .recent-count').textContent==='1','date refresh preserves manual folding and counts hidden descendants');
    await click(disclosure());
    const child=chats.find(chat=>chat.id==='date-child');child.timelineAt=child.lastActivityAt=old;
    chats.push(dated('date-deep'),dated('date-leaf',edge));state.chatParents.set('date-deep','date-child');state.chatParents.set('date-leaf','date-deep');refreshRecentWindow();
    const deepIds='date-child,date-deep,date-leaf,date-parent,date-sibling';
    check(baseIds()===deepIds&&all('.project-recent-list [data-chat]').length===5,'a fourth-level date hit brings back ancestors, siblings and other branches');
    child.title='date-drop';refreshRecentWindow();
    check(baseIds()==='date-deep,date-leaf,date-parent,date-sibling'&&!qs('.project-recent-list [data-chat="date-child"]')&&qs('.project-recent-list [data-chat="date-deep"]').dataset.chatDisplayParent==='','excluded middle nodes stay hidden without inventing a grandparent display edge');
    child.title=child.id;
    state.recentExcludedChatIds.add('date-leaf');refreshRecentWindow();check(baseIds()===''&&!qs('.project-recent-list [data-chat]'),'excluding the only qualifying date seed removes an entirely stale tree');state.recentExcludedChatIds.delete('date-leaf');
    const leaf=chats.find(chat=>chat.id==='date-leaf');leaf.timelineAt=leaf.lastActivityAt=new Date(2026,11,5).getTime();check(baseIds()==='','a future day cannot trigger automatic tree admission');leaf.timelineAt=leaf.lastActivityAt=edge;
    state.recentIncludedChatIds.add('date-old-alone');state.chatDays=0;refreshRecentWindow();check(baseIds().includes('date-other')&&baseIds().includes('date-old-alone')&&!baseIds().includes('date-keyword-seed'),'0 includes old eligible rows and keeps keyword exclusions');
    state.recentIncludedChatIds.add('date-parent');state.recentExcludedChatIds.add('date-parent');check(!baseIds().split(',').includes('date-parent'),'explicit exclusion wins even at 0 days');state.recentExcludedChatIds.delete('date-parent');
    state.chatDays=3;state.recentIncludedChatIds.clear();leaf.timelineAt=leaf.lastActivityAt=old;state.recentIncludedChatIds.add('date-parent');check(baseIds()===deepIds,'an existing always-include reason can sustain the otherwise expired tree when D is nonzero');state.recentIncludedChatIds.clear();leaf.timelineAt=leaf.lastActivityAt=edge;
    state.chatDays=1;check(baseIds()==='','1 D rejects the stale tree until one eligible member reaches today');leaf.timelineAt=leaf.lastActivityAt=new Date(2026,11,4).getTime();check(baseIds()===deepIds,'1 D admits a tree from a local-midnight member');state.chatDays=3;leaf.timelineAt=leaf.lastActivityAt=edge;
    state.recentStarOnly=true;chats.find(chat=>chat.id==='date-sibling').starred=false;render();check(!!qs('.project-recent-list [data-chat="date-sibling"]')&&all('.project-recent-list [data-chat]').length===5,'Star keeps eligible unstarred siblings in a matching date-admitted tree');state.recentStarOnly=false;
    state.recentExcludedProjectIds=[p];render();check(!qs('.project-recent-list [data-chat]'),'project filter remains an independent constraint');state.recentExcludedProjectIds=[];
    state.recentStatus='working';render();check(all('.project-recent-list [data-chat]').length===5&&qs('[data-status="working"] .recent-count').textContent==='1','whole-tree working filter keeps companions while counting one actual worker');
    state.allChatsOpen=true;render();check(projectRecentBaseChats().length===chats.filter(chat=>!chat.sourceArchived).length&&projectRecentBaseChats().some(chat=>chat.id==='date-keyword-seed')&&projectRecentBaseChats().some(chat=>chat.id==='date-excluded-seed'),'all chats remains all-date and bypasses dynamic keyword/manual exclusions');state.allChatsOpen=false;
    child.working=false;child.executionStatus='completed';child.codexUnread=true;state.recentStatus='unread';state.selectedChatId='';recentStatusView={key:'',ids:[]};recentReadHolds.clear();render();
    await click(qs('.project-recent-list [data-chat="date-child"]'));queueSourceRefresh({threads:[child.id]});await flushSourceRefresh();
    check(!chats.find(chat=>chat.id===child.id).codexUnread&&all('.project-recent-list [data-chat]').length===5&&qs('[data-status="unread"] .recent-count').textContent==='0','point-read retention still shows the date-qualified tree with the true unread count');
    await click(disclosure());const retainedFold=disclosure().dataset.branchKey;
    now=new Date(2026,11,5).getTime();refreshRecentWindow();
    check(baseIds()===''&&!qs('.project-recent-list [data-chat]')&&qs('[data-status="all"] .recent-count').textContent==='0'&&!recentReadHolds.has(child.id)&&state.collapsedChatBranches.has(retainedFold),'the final Dec 2 hit expires at Dec 5 local midnight, clearing the whole tree and read hold without changing folds');
    state.recentIncludedChatIds.add('date-leaf');state.recentStatus='all';refreshRecentWindow();check(baseIds()===deepIds&&disclosure().getAttribute('aria-expanded')==='false','always-include keeps the expired tree, still folded');
    chats=[dated('lower-other',old,{},q),dated('anchor',old,{codexPinned:true}),dated('finish'),dated('upper-other',old,{codexPinned:true},q),dated('pin-finish',old,{codexPinned:true})];
    Object.assign(state,{chatDays:0,showRecentPinned:true,recentChatSort:'custom',recentChatOrder:chats.map(chat=>chat.id),recentPinnedChatOrder:['anchor','pin-finish','upper-other']});
    nativeInvoke=async()=>null;
    const areaRow=(area,id)=>qs(`${area} [data-chat="${id}"]`);
    for(const mode of ['flat','hidden']){
      state.recentProjectMode=mode;render();
      const regular=id=>areaRow('.recent-regular-list',id), pin=id=>areaRow('.recent-pinned-items',id);
      await click(regular('lower-other'));
      await click(regular('anchor'));
      fire(regular('finish'),'click',{shiftKey:true});
      check([...state.selectedChatIds].join(',')==='anchor,finish','lower Shift skips duplicate Pins: '+mode);
      await click(pin('pin-finish'));
      fire(pin('anchor'),'click',{shiftKey:true});
      check([...state.selectedChatIds].join(',')==='anchor,pin-finish'&&!projectDaysMenu(pin('anchor')),'upper Shift follows its own visible order and its chat menu omits project days: '+mode);
      hideContextMenu();
      fire(regular('lower-other'),'click',{ctrlKey:true});
      check(state.selectedChatIds.size===3&&state.selectedChatIds.has('lower-other'),'explicit Ctrl can still span both areas: '+mode);
    }
    state.selectedChatIds.clear();
    state.recentIncludedChatIds.clear();state.recentExcludedChatIds.clear();state.recentKeywordRules=[];state.recentExcludedProjectIds=[];state.recentStatus='all';state.chatDays=3;state.showRecentPinned=false;state.recentStarOnly=false;state.allChatsOpen=false;state.chatParents.clear();state.collapsedChatBranches.clear();recentReadHolds.clear();recentStatusView={key:'',ids:[]};Date.now=clock;nativeInvoke=invoke;loadNativeSnapshot=load;loadSelectedChatMetrics=metrics;
  }
  {
    const projectIds=['ScrollBefore','ScrollMiddle','ScrollLast'];
    const frame=document.defaultView.frameElement,originalLeft=frame.style.left,originalVisibility=frame.style.visibility;
    frame.style.left='0';frame.style.visibility='visible';
    projects=projectIds.map(id=>makeProject(id));
    const makeRows=count=>projectIds.flatMap(id=>Array.from({length:count},(_,index)=>makeChat(id+'-'+index,id,'',{codexPinned:index<2})));
    Object.assign(state,{chatDays:0,pinnedChatDays:0,recentProjectMode:'groups',recentStatus:'all',recentChatSort:'custom',recentProjectOrder:projectIds,recentProjectDays:{},showRecentPinned:true,projectRecentHeight:410});
    for(const allChats of [false,true]){
      chats=makeRows(48);state.allChatsOpen=allChats;recentCollapsedProjects.clear();render();
      const position=id=>heading(id).getBoundingClientRect().top;
      const list=qs('.recent-regular-list'),y=list.getBoundingClientRect().top+55;
      list.scrollTop+=position('ScrollMiddle')-y;
      const pinnedScroll=qs('.recent-pinned-items').scrollTop;
      for(const expanded of ['false','true']){
        const hit=document.elementFromPoint(heading('ScrollMiddle').getBoundingClientRect().left+8,y+8);
        check(hit?.closest('.recent-project-heading')?.dataset.id==='ScrollMiddle','same physical point stays on the same group');
        await click(hit);
        check(heading('ScrollMiddle').getAttribute('aria-expanded')===expanded&&Math.abs(position('ScrollMiddle')-y)<1,'middle group keeps its screen Y on collapse and expand: '+allChats);
      }
      list.scrollTop+=position('ScrollLast')-y;
      await click(heading('ScrollLast'));
      check(Math.abs(list.scrollTop-(list.scrollHeight-list.clientHeight))<1&&qs('.recent-pinned-items').scrollTop===pinnedScroll,'the last long group clamps at the natural bottom without scrolling Pins');
      chats=makeRows(1);recentCollapsedProjects.clear();render();
      await click(heading('ScrollMiddle'));await click(heading('ScrollMiddle'));
      check(qs('.recent-regular-list').scrollTop===0,'a list shorter than its viewport never gains scroll padding');
    }
    state.allChatsOpen=false;state.chatDays=3;state.showRecentPinned=false;recentCollapsedProjects.clear();
    frame.style.left=originalLeft;frame.style.visibility=originalVisibility;
  }
  {
    const clock=Date.now,now=new Date(2026,10,30,13).getTime(),p='InputColors';Date.now=()=>now;
    const tones=['red','orange','gold','green','cyan','blue','violet','taupe','old','old'];
    const labels=['不足30分钟','30～59分钟','1～2小时','2～4小时','4～8小时','8～24小时','24～48小时','48～72小时','72小时及更早','输入时间未知'];
    const times=[...[20,45,90,150,360,960,2160,3600,4320].map(age=>now-age*60000),0];
    projects=[makeProject(p,[],{codexPinned:true})];chats=times.map((lastInputAt,i)=>makeChat('color-'+i,p,'',{lastInputAt,lastActivityAt:now,timelineAt:now,codexPinned:i===0,working:i===0,title:labels[i]}));
    Object.assign(state,{projectId:p,selectedChatId:'color-5',openProjectId:p,openProjectBranch:'',recentProjectMode:'groups',recentChatSort:'custom',recentChatOrder:chats.map(chat=>chat.id),recentStatus:'all',recentStarOnly:false,chatDays:3,showRecentPinned:true,showDateBars:true,projectRecentHeight:565,projectRecentLinked:true,projectQuery:'',projectChatQuery:'',recentQuery:''});
    recentSelection=null;
    state.chatParents.clear();state.localProjectFolders.clear();state.localChatFolders.clear();state.selectedProjectIds.clear();state.selectedChatIds.clear();state.openFolders=new Set([AUTO_PROJECT_FOLDER_KEY,AUTO_PROJECT_PIN_KEY]);state.openPinnedProjectIds=new Set([p]);state.openChatFolders.add(autoChatPinKey(p));state.openPinnedChatFolders.add(autoChatPinKey(p));
    const normalHeading=()=>qs('.recent-regular-list .recent-project-heading'),pinHeading=()=>qs('.recent-pin-heading');
    const headColor=head=>getComputedStyle(head.querySelector('.row-name')).color;
    for(const mode of ['inline','separate'])for(const theme of ['dark','light']){
      state.projectChatLayout=mode;state.theme=theme;render();const colors=[];
      for(let i=0;i<times.length;i++){
        const copies=all('[data-chat="color-'+i+'"] .chat-status-bar'),color=getComputedStyle(copies[0]).backgroundColor;
        check(copies.length>=2&&copies.every(bar=>{
          const row=bar.closest('.chat-row'),visibility=row.style.contentVisibility;
          row.style.contentVisibility='visible';
          const width=bar.getBoundingClientRect().width;
          row.style.contentVisibility=visibility;
          return bar.classList.contains('input-'+tones[i])&&width===2&&getComputedStyle(bar).backgroundColor===color;
        }),'input tone and 2px width match every rendered copy: '+mode+'/'+theme+'/'+tones[i]);colors.push(color);
      }
      check(new Set(colors).size===9&&colors[8]===colors[9],'eight different colors with the same gray for expired and unknown inputs in '+mode+'/'+theme);
      check(qs('.project-recent-list [data-chat="color-5"].selected .chat-status-bar')?.classList.contains('input-blue')&&!!qs('.project-recent-list [data-chat="color-4"]:not(.selected) .input-cyan'),'selected and ordinary rows keep their respective tones in '+mode+'/'+theme);
      const luminance=color=>color.match(/\d+/g).slice(0,3).map(Number).map(channel=>{
        const level=channel/255;
        return level<=0.04045?level/12.92:((level+0.055)/1.055)**2.4;
      }).reduce((sum,channel,index)=>sum+channel*[0.2126,0.7152,0.0722][index],0);
      const swatch=document.createElement('span');document.body.append(swatch);
      const contrast=(a,b)=>(Math.max(a,b)+.05)/(Math.min(a,b)+.05);
      for(const variable of ['--selected','--drawer']){
        swatch.style.color='var('+variable+')';
        const back=luminance(getComputedStyle(swatch).color);
        check(colors.every(value=>contrast(back,luminance(value))>=3),'each saturated stripe contrasts with '+variable+' in '+mode+'/'+theme);
      }
      swatch.remove();
      if(theme==='light'){
        const palette=getComputedStyle(document.documentElement);
        check(palette.getPropertyValue('--drawer').trim()==='#ffffff'&&palette.getPropertyValue('--selected').trim()==='#e8f1ff','light list and selected background use the approved palette');
        check(getComputedStyle(normalHeading().parentElement.querySelector(':scope > .project-status-end .project-count-badge.working')).backgroundColor==='rgb(240, 233, 255)'&&headColor(normalHeading())==='rgb(105, 65, 185)','the lower project uses the real running status of its pinned copy');
        const elapsed=qs('.project-recent-list .chat-work-status.working + .chat-work-time');
        check(elapsed&&getComputedStyle(elapsed).color==='rgb(105, 65, 185)','light running duration uses the same purple as its working indicator');
      }
      check(!pinHeading().classList.contains('has-working')&&normalHeading().classList.contains('has-working'),'only the lower project heading uses activity color in '+theme);
      const pinCalendar=pinHeading().nextElementSibling;
      check(getComputedStyle(pinHeading().querySelector('.row-name')).fontWeight==='700'&&parseFloat(getComputedStyle(pinHeading()).fontSize)>parseFloat(getComputedStyle(normalHeading()).fontSize)&&headColor(pinHeading())===(theme==='light'?'rgb(36, 87, 197)':'rgb(122, 162, 247)')&&getComputedStyle(pinCalendar).color===getComputedStyle(qs('.recent-project-tools .recent-days-button')).color,'Pin heading is prominent and the calendar retains the matching theme green in '+mode+'/'+theme);
      if(mode==='inline'&&theme==='dark'&&!window.captureAllOnly)window.captureRecentTree?.(document.documentElement.outerHTML);
      const observer=new document.defaultView.MutationObserver(()=>{});
      observer.observe(qs('#app'),{subtree:true,childList:true,attributes:true,characterData:true});
      updateChatInputBars(now+16*60000);
      const mutations=observer.takeRecords();observer.disconnect();
      check(mutations.length>0&&mutations.every(record=>record.attributeName==='class'&&record.target.matches('.chat-status-bar'))&&all('[data-chat="color-0"] .chat-status-bar').every(bar=>bar.classList.contains('input-orange')),'crossing an elapsed threshold changes only stripe classes: '+mode+'/'+theme);
      state.showDateBars=false;render();check(!qs('.chat-status-bar')&&!qs('.chat-row.with-date-bar'),'input stripes off remove DOM and tracks in '+mode+'/'+theme);state.showDateBars=true;
    }
    const toggleAll=()=>click(qs('[data-action="toggle-all-chats"]')),savedControls=state.allChatsControls;
    const updateStatus=(index,status)=>{
      const before=chats[index],chat={...before,working:false,waitingForInput:false,codexUnread:false,errorSeen:false,diagnostic:null,...status};chats[index]=chat;
      refreshSourceChatViews([{before,chat}]);
    };
    const highlight=headColor(normalHeading()),fixedPinColor=headColor(pinHeading()),ordered=idsNow().join(','),diagnostic={kind:'other',severity:'error',message:'Fixture error'};
    updateStatus(0,{});
    const idle=headColor(normalHeading());
    const statuses=[['working',{working:true}],['waiting',{waitingForInput:true}],['unread',{codexUnread:true}],['error',{diagnostic}]];
    await click(normalHeading());await click(pinHeading());
    state.allChatsControls=recentControls(state);
    for(const view of ['Dynamic','All Chats']){
      if(view==='All Chats')await toggleAll();
      for(const [name,status] of statuses){
        updateStatus(0,status);updateStatus(1,status);
        check([normalHeading(),pinHeading()].every(head=>head.getAttribute('aria-expanded')==='false')&&headColor(normalHeading())===(name==='working'?highlight:idle)&&headColor(pinHeading())===fixedPinColor,view+' only the lower project heading responds to running chats: '+name);
      }
      updateStatus(0,{diagnostic,errorSeen:true});updateStatus(1,{});
      check(headColor(normalHeading())===idle&&headColor(pinHeading())===fixedPinColor,view+' project heading returns to the idle color');
    }
    await toggleAll();state.allChatsControls=savedControls;
    if(normalHeading().getAttribute('aria-expanded')==='false')await click(normalHeading());
    if(pinHeading().getAttribute('aria-expanded')==='false')await click(pinHeading());
    check(all('.recent-regular-list .chat-row').map(row=>row.dataset.chat).join(',')===ordered,'group coloring does not change manual row order');
    const invoke=nativeInvoke,load=loadNativeSnapshot,metrics=loadSelectedChatMetrics;
    const receiver='color-7',current=()=>chats.find(chat=>chat.id===receiver),bars=()=>all('[data-chat="'+receiver+'"] .chat-status-bar');
    let opens=0,receipt=null;
    nativeInvoke=async command=>{if(command==='open_chat')opens++;if(command==='get_chat_activity')return {projects:[],chats:receipt?[receipt]:[]};return null;};
    loadNativeSnapshot=async()=>{};loadSelectedChatMetrics=async()=>{};render();
    await click(qs('.project-recent-list [data-chat="'+receiver+'"]'));
    check(opens===1&&current().lastInputAt===times[7]&&bars().every(bar=>bar.classList.contains('input-taupe')),'opening a chat leaves the old input time and stripe');
    const unchanged=qs('.project-recent-list [data-chat="color-9"] .chat-status-bar').className;
    receipt={...current(),lastInputAt:now-5*60000};pendingActivityIds.clear();pendingHistoryIds.clear();pendingFullRefresh=pendingCatalogRefresh=pendingHistoryRefresh=false;
    queueSourceRefresh({threads:[receiver]});await flushSourceRefresh();
    check(current().lastInputAt===receipt.lastInputAt&&current().lastUserMessageAt===receipt.lastUserMessageAt&&bars().length>=2&&bars().every(bar=>bar.classList.contains('input-red'))&&qs('.project-recent-list [data-chat="color-9"] .chat-status-bar').className===unchanged,'confirmed receipt refresh recolors the receiver across views without marking another chat as newly active');
    nativeInvoke=invoke;loadNativeSnapshot=load;loadSelectedChatMetrics=metrics;
    Date.now=clock;state.theme='dark';state.showRecentPinned=false;state.showDateBars=false;state.chatDays=3;
  }
  projects=[makeProject('StockToolNew'),makeProject('ActiveProject'),makeProject('FoldedOne'),makeProject('FoldedTwo')];
  chats=[...Array.from({length:6},(_,i)=>makeChat('Stock-'+i,'StockToolNew','',{title:'Ordinary conversation '+(i+1)})),makeChat('Active-work','ActiveProject','',{working:true}),makeChat('Active-unread','ActiveProject','',{codexUnread:true,attentionAt:Date.now()}),makeChat('Folded-a','FoldedOne'),makeChat('Folded-b','FoldedTwo')];
  state.projectId='StockToolNew';state.selectedChatId='Stock-1';state.recentProjectMode='groups';state.recentProjectColumnVisible=false;state.recentExcludedProjectIds=[];state.recentProjectOrder=projects.map(p=>p.id);state.projectRecentHeight=600;state.projectChatLayout='inline';recentCollapsedProjects.clear();recentCollapsedProjects.add('FoldedOne');recentCollapsedProjects.add('FoldedTwo');recentStatusView={key:'',ids:[]};render();
  check(total('StockToolNew')==='6'&&!group('StockToolNew').querySelector(':scope > .project-status-end')&&group('ActiveProject').querySelector(':scope > .project-status-end')&&heading('FoldedOne').getAttribute('aria-expanded')==='false'&&heading('FoldedTwo').getAttribute('aria-expanded')==='false','render fixture includes six-member plain header, state badges and consecutive folded headers');
  if(!window.captureAllOnly&&window.captureRecentTree){
    const now=Date.now();
    ['讨论｜主题页面','执行｜前端布局','检查｜列表颜色','设计表格筛选','调整模型用量','验证窗口对齐'].forEach((title,index)=>{
      Object.assign(chats[index],{title,lastInputAt:now-[20,45,90,240,960,3000][index]*60000,starred:index===0});
    });
    Object.assign(chats[6],{title:'同步侧栏状态',lastInputAt:now-10*60000,executionMs:147000});
    state.projectRecentHeight=420;state.projectChatLayout='separate';state.projectsCollapsed=false;state.projectChatsCollapsed=false;
    state.showRecentPinned=true;recentPinnedCollapsed=false;chats[1].codexPinned=true;
    state.recentProjectDays.StockToolNew=7;
    state.chatParents=new Map([['Stock-1','Stock-0']]);state.showDateBars=true;state.codexRadarEnabled=true;render();
    check(!!qs('[data-chat="Stock-1"].selected .chat-status-bar')&&!!qs('[data-chat="Active-work"] .working-indicator'),'theme capture contains a selected child with a stripe and a working row');
    window.captureRecentTree(document.documentElement.outerHTML);
  }
  {
    const clock=Date.now,end=new Date(2026,11,4,16,42).getTime(),start=end-162_000;
    const frame=document.defaultView.frameElement, priorWidth=frame.style.width, priorFont=state.fontRow;
    frame.style.width='320px';state.fontRow=16;state.projectRecentTimeWidth=0;applyFontSize();
    let now=end;Date.now=()=>now;
    const id='two-line-time',projectId='StatusTime';projects=[makeProject(projectId)];
    let raw={id,title:'两行状态',projectId,codexPinned:true,codexUnread:true,working:false,executionStatus:'completed',activityAt:end,lastActivityAt:end,turnId:'finished',turnStartedAt:start,turnEndedAt:end,executionMs:162_000,activitySynced:true};
    chats=[nativeChat(raw,0)];
    Object.assign(state,{allChatsOpen:false,showRecentPinned:true,chatDays:0,pinnedChatDays:0,recentProjectDays:{},recentStatus:'all',recentStarOnly:false,recentExcludedProjectIds:[],recentKeywordRules:[],recentProjectMode:'hidden',projectRecentLinked:false,projectRecentHeight:350,selectedChatId:''});
    recentCollapsedProjects.clear();recentPinnedCollapsed=false;state.chatParents.clear();state.selectedChatIds.clear();state.recentExcludedChatIds.clear();
    const opened=[];
    nativeInvoke=async(command,args)=>{if(command==='open_chat')opened.push(args.threadId);return command==='get_chat_activity'?{chats:[raw],projects:[]}:null;};
    const copies=()=>all('.project-recent-list [data-chat="'+id+'"] .chat-work-cell');
    const times=expected=>copies().every(cell=>{
      const elapsed=cell.querySelector('.chat-work-time');
      return expected===null ? !elapsed : elapsed?.textContent===expected&&getComputedStyle(elapsed,'::before').content==='none'&&getComputedStyle(elapsed,'::after').content==='none';
    });
    const tops=expected=>copies().every(cell=>cell.querySelector('.chat-work-day')?.textContent===expected);
    const completionFits=()=>copies().every(cell=>{
      cell.closest('.chat-row').style.contentVisibility='visible';
      const top=cell.querySelector('.chat-work-completion'),text=document.createRange();
      text.selectNodeContents(top);
      return text.getBoundingClientRect().width<=top.getBoundingClientRect().width;
    });
    const refresh=async fields=>{raw={...raw,...fields};queueSourceRefresh({threads:[id]});await flushSourceRefresh();};
    render();
    check(copies().length===2&&copies().every(cell=>cell.querySelector('.attention'))&&times('2m42s'),'completion in both dynamic copies shows red dot above 2m42s');
    const cell=copies()[0];cell.closest('.chat-row').style.contentVisibility='visible';
    check(cell.querySelector('.attention').getBoundingClientRect().bottom<=cell.querySelector('.chat-work-time').getBoundingClientRect().top,'unread dot and elapsed label occupy separate rows');
    const timeFits=()=>copies().every(cell=>{
      cell.closest('.chat-row').style.contentVisibility='visible';
      const timer=cell.querySelector('.chat-work-time'),box=timer.getBoundingClientRect();
      const text=document.createRange();text.selectNodeContents(timer);
      return box.width>=text.getBoundingClientRect().width&&box.right<=cell.getBoundingClientRect().right;
    });
    await refresh({executionMs:3_599_000});
    check(times('59m59s')&&timeFits(),'the default columns fit the full elapsed text for unread completions');
    await click(qs('.recent-regular-list [data-chat="'+id+'"]'));
    now+=60_000;
    await refresh({codexUnread:false,activityAt:now,lastActivityAt:now});
    check(opened.join()===id&&tops('16:42')&&times(null),'confirmed read shows only the actual completion time despite later activity');
    const styledTimes=()=>copies().every(cell=>{
      const top=cell.querySelector('.chat-work-completion'),style=getComputedStyle(top);
      const bounds=cell.getBoundingClientRect(),label=top.getBoundingClientRect();
      return style.fontWeight==='600'&&getComputedStyle(cell.closest('.chat-row').querySelector('.chat-title')).fontWeight==='600'&&
        style.fontFamily.includes('Mono')&&Math.abs((bounds.top+bounds.bottom)-(label.top+label.bottom))<1;
    });
    check(completionFits()&&styledTimes(),'at 320px and 16px font the full semibold completion time is centered and the title is semibold');
    for(const [day,label] of [[5,'1D'],[6,'2D'],[7,'3D']]){
      now=new Date(2026,11,day,0,0).getTime();refreshRecentWindow();
      check(tops(label)&&times(null)&&completionFits()&&styledTimes(),'the full semibold relative completion date remains centered: '+label);
    }
    const wideTime=copies()[0].getBoundingClientRect().width;
    state.projectRecentTimeWidth=32;render();
    check(copies().every(cell=>Math.abs(cell.getBoundingClientRect().width-wideTime)<1)&&completionFits(),'old saved widths do not change either 6ch status slot');
    state.fontRow=11.5;render();check(copies()[0].getBoundingClientRect().width<wideTime&&completionFits(),'the time column adapts to a smaller list font');
    const recentNow=now;now=new Date(2027,0,15,0,0).getTime();setLanguage('en');state.fontRow=20;render();
    check(tops('42D')&&completionFits()&&copies()[0].getBoundingClientRect().width>wideTime,'the actual day difference crosses the year boundary and fits at the larger font');
    now=recentNow;setLanguage('zh');
    state.fontRow=16;
    state.projectRecentTimeWidth=0;render();
    await refresh({turnId:'new',working:true,executionStatus:'inProgress',executionStartedAt:now,turnStartedAt:now,turnEndedAt:null,executionMs:null,activityAt:now,lastActivityAt:now});
    updateWorkingClocks(now+3_599_000);
    check(times('59m59s')&&timeFits(),'the default columns also fit the full live duration');
    updateWorkingClocks(now+7000);
    check(copies().every(cell=>cell.querySelector('.working-indicator'))&&times('7s'),'new turn uses its own elapsed time in both copies');
    await refresh({waitingForInput:true});updateWorkingClocks(now+8000);
    check(copies().every(cell=>cell.querySelector('.waiting-input'))&&times('8s'),'waiting changes the glyph without restarting the current clock');
    await refresh({waitingForInput:false});
    const peer={...raw,id:'peer-working',title:'另一条工作中',turnId:'peer-turn'};
    chats.push(nativeChat(peer,1));state.recentProjectMode='groups';state.showRecentPinned=false;render();
    nativeInvoke=async command=>command==='get_chat_activity'?{chats:[raw,peer],projects:[]}:null;
    const workCounts=()=>[qs('[data-status="working"] .recent-count')?.textContent,qs('.recent-project-group > .project-status-end .working .project-badge-value')?.textContent].join(',');
    for(const second of [9,10]){
      queueSourceRefresh({threads:[id,peer.id]});await flushSourceRefresh();updateWorkingClocks(now+second*1000);
      check(workCounts()==='2,2'&&times(second+'s')&&qs('[data-chat="peer-working"] .chat-work-time')?.textContent===second+'s','retained running snapshots preserve both clocks and both work counts');
    }
    await refresh({working:false,executionStatus:'completed',turnEndedAt:now+10000,executionMs:10000});
    check(workCounts()==='1,1'&&times(null)&&qs('[data-chat="peer-working"] .chat-work-time')?.textContent==='10s','a terminal snapshot only clears the finished chat and leaves the other clock running');
    state.logLevel='debug';receivedWatchBatches=null;recentTiersReady=true;
    const debug=[],activityBatches=[];let failLookup=true,emptyLookup=false,activityFailures=0;
    nativeInvoke=async (command,args)=>{
      if(command==='log_preview_event'&&args?.scope){debug.push({scope:args.scope,...JSON.parse(args.message)});return;}
      if(command==='get_chat_activity'){
        activityBatches.push(args.batchId);
        if (activityFailures>0) { activityFailures--; throw Error('privacy-fixture-activity'); }
        return {chats:[{...raw,turnId:activityBatches.length===1?'log-test':'retry-test'}],projects:[]};
      }
      if(command==='get_chat_service_tiers'){
        if(failLookup)throw Error('privacy-fixture-never-log');
        if(emptyLookup)return [];
        return args.threadIds.map(chatId=>[chatId,chats.find(chat=>chat.id===chatId)?.turnId,null]);
      }
      return null;
    };
    queueSourceRefresh({threads:[id],watchBatch:161});queueSourceRefresh({threads:[id],watchBatch:162});
    await flushSourceRefresh();
    for(let i=0;i<12;i++)await Promise.resolve();
    const received=debug.find(item=>item.stage==='received');
    check(received?.watch.first===161&&received.watch.last===162&&received.watch.count===2&&received.batch===activityBatches[0]&&debug.some(item=>item.stage==='applied'&&item.batch===received.batch),'watch batches stitch to the same activity request and applied UI result');
    check(debug.filter(item=>item.result==='ipc_failed').length===1,'visible tier IPC failure is logged once');
    await refreshRecentTiers();
    failLookup=false;await refreshRecentTiers();
    check(debug.some(item=>item.result==='ipc_recovered'&&item.failedAttempts>=2)&&debug.some(item=>item.result==='no_tier'&&item.rows.some(row=>row.chat===id&&row.turn==='log-test'))&&!JSON.stringify(debug).includes('privacy-fixture'),'valid unknown tiers differ from bridge failures and recovery without recording the raw errors');
    emptyLookup=true;activityFailures=2;
    queueSourceRefresh({threads:[id],watchBatch:171});
    await flushSourceRefresh();await flushSourceRefresh();await flushSourceRefresh();
    for(let i=0;i<12;i++)await Promise.resolve();
    const failedRefresh=debug.filter(item=>item.stage==='ipc_failed');
    const appliedRetry=debug.find(item=>item.stage==='applied'&&item.retryOf);
    check(failedRefresh.length===1&&appliedRetry?.retryOf===failedRefresh[0].batch&&appliedRetry.watch.first===171&&appliedRetry.failedAttempts===2&&appliedRetry.batch===activityBatches.at(-1),'automatic activity retries retain the original watch and failed batch until the UI applies the update');
    await refreshRecentTiers();await refreshRecentTiers();
    check(debug.filter(item=>item.result==='no_tier'&&item.rows.some(row=>row.chat===id&&row.turn==='retry-test'&&row.reason==='reply_omitted')).length===1,'an empty tier reply has a distinct, deduplicated debug record');
    state.logLevel='info';
    Date.now=clock;frame.style.width=priorWidth;state.fontRow=priorFont;applyFontSize();
  }
  if (backendReplay) {
    const clock=Date.now;
    let now=1796529772000;
    Date.now=()=>now;
    try {
      projects=backendReplay.projects.map((raw,index)=>nativeProject(raw,index));
      chats=backendReplay.catalog.map((raw,index)=>nativeChat(raw,index));
      Object.assign(state,{allChatsOpen:false,showRecentPinned:false,chatDays:0,recentProjectDays:{},recentStatus:'all',
        recentStarOnly:false,recentExcludedProjectIds:[],recentKeywordRules:[],recentProjectMode:'groups',projectRecentHeight:380,
        selectedChatId:'',projectId:chats[0].projectId});
      state.chatParents.clear();state.recentExcludedChatIds.clear();recentCollapsedProjects.clear();
      pendingActivityIds.clear();pendingHistoryIds.clear();pendingFullRefresh=pendingCatalogRefresh=pendingHistoryRefresh=false;
      nativeLoaded=true;startupRecentPending=false;
      const starts=new Map(backendReplay.frames[0].chats.map(row=>[row.id,row.executionStartedAt]));
      for(const [index,update] of backendReplay.frames.entries()) {
        nativeInvoke=async command=>command==='get_chat_activity'?update:null;
        if(index===0)render(true);
        queueSourceRefresh({threads:[...starts.keys()],history:true});
        await flushSourceRefresh();
        now+=1000;updateWorkingClocks(now);
        const rows=all('.recent-regular-list .chat-row').filter(row=>row.querySelector('.working-indicator'));
        const count=index===3?2:3;
        const toolbar=qs('[data-status="working"] .recent-count');
        const group=qs('.recent-project-group > .project-status-end .working .project-badge-value');
        check(rows.length===count&&toolbar?.textContent===String(count)&&group?.textContent===String(count),'native backend replay frame '+index+' renders consistent row, project and toolbar work counts: '+JSON.stringify({rows:rows.map(row=>row.dataset.chat),top:toolbar?.textContent,project:group?.textContent,shown:all('.recent-regular-list .chat-row').map(row=>row.dataset.chat),chats:chats.map(chat=>[chat.id,chat.working]),syncError:state.syncError,probePending:pendingBackendProbe,history:pendingHistoryRefresh}));
        check(rows.every(row=>{
          const timer=row.querySelector('.chat-work-time'),start=starts.get(row.dataset.chat);
          return Number(timer?.dataset.executionStart)===start&&timer.textContent===formatExecutionSlot(now-start);
        }),'native backend replay frame '+index+' keeps the original clock for every running row');
      }
      const earlierTimers=syncLiveTimers;
      syncLiveTimers=liveTimers;
      try {
        const pending=backendReplay.pending;
        chats=pending.catalog.map((raw,index)=>nativeChat(raw,index));
        backendRecoveryPending=false;pendingBackendProbe=false;activityCheckTimer=0;
        let reply=pending.opened;
        const requests=[];
        nativeInvoke=async (command,args)=>{
          if(command==='get_chat_activity'){requests.push(args.threadIds);return reply;}
          return null;
        };
        const runScheduledRefresh=async after=>{
          const job=timerCallbacks.slice(after).find(entry=>entry.callback===flushSourceRefresh);
          check(!!job,'the normal scheduler queued an activity refresh');
          await job.callback();
        };
        const cell=()=>qs('.recent-regular-list [data-chat="47d33"] .chat-work-cell');
        const total=()=>qs('[data-status="working"] .recent-count')?.textContent;
        const group=()=>qs('.recent-project-group > .project-status-end .working .project-badge-value')?.textContent;
        now=1796530365000;
        render(true);
        let mark=timerCallbacks.length;
        queueSourceRefresh({threads:['47d33'],history:true});
        await runScheduledRefresh(mark);
        check(total()==='0'&&!cell().querySelector('.working-indicator')&&backendRecoveryPending,'the observed 12:12:42 turn stays pending without reliable backend evidence');
        const tick=timerCallbacks.slice(mark).find(entry=>entry.callback===queueLiveActivity);
        check(!!tick,'a pending turn schedules the normal activity tick even with no counted working rows');
        reply=pending.recovered;
        now=1796530846000;
        mark=timerCallbacks.length;
        tick.callback();
        await runScheduledRefresh(mark);
        updateWorkingClocks(now);
        const timer=cell().querySelector('.chat-work-time');
        check(requests.at(-1).length===0&&!backendRecoveryPending&&total()==='1'&&group()==='1'&&cell().querySelector('.working-indicator')
          &&Number(timer?.dataset.executionStart)===1796530362000&&timer.textContent===formatExecutionSlot(484000),
          'a timer-driven request without any target update restores the row and both work counts with the original 12:12:42 clock');
        reply=pending.done;
        now=1796530901000;
        mark=timerCallbacks.length;
        queueSourceRefresh({threads:['47d33'],history:true});
        await runScheduledRefresh(mark);
        check(total()==='0'&&!group()&&!cell().querySelector('[data-execution-start]')&&!backendRecoveryPending,
          'the recorded 12:21:41 terminal event stops the clock and clears both work counts');
      } finally { syncLiveTimers=earlierTimers; }
    } finally { Date.now=clock; }
  }
  {
    const oldInvoke=nativeInvoke,oldQueue=queueSourceRefresh,oldConsent=codexMcpEnabled;
    const calls=[],refreshes=[],parent='Bulk-parent',child='Bulk-child',late='Bulk-late';
    const unread=(id,folder='')=>makeChat(id,'Bulk',folder,{codexUnread:true,attentionAt:Date.now(),turnId:id+':turn',projectMembership:'Bulk'});
    const rows=[unread(parent),unread(child,'Folded'),...Array.from({length:18},(_,i)=>unread('Bulk '+i))];
    projects=[makeProject('Bulk',['Bulk projects']),makeProject('Outside')];
    chats=[...rows,makeChat(late,'Bulk'),{...unread('Bulk working'),working:true},unread('Bulk hidden'),makeChat('Outside','Outside','',{codexUnread:true})];
    rows[1].starred=true;
    state.projectId='Bulk';state.selectedChatId=parent;state.selectedChatIds.clear();
    state.allChatsOpen=false;state.chatDays=0;state.recentProjectMode='groups';state.recentStatus='all';state.recentStarOnly=false;state.recentQuery='';suppressChatOpen=false;
    state.recentExcludedProjectIds=excludeOtherProjects('Bulk');state.recentExcludedChatIds=new Set(['Bulk hidden']);
    state.chatParents=new Map([[child,parent]]);state.collapsedChatBranches.clear();
    state.localProjectFolders=new Set(['Bulk projects']);state.openFolders=new Set(['Bulk projects',AUTO_PROJECT_FOLDER_KEY]);
    state.localChatFolders=new Set([chatFolderKey('Bulk','Folded')]);state.recycledChatFolders.clear();
    state.openChatFolders.clear();state.openPinnedChatFolders.clear();state.projectChatLayout='separate';
    state.projectArchiveOpen=false;state.projectsCollapsed=state.projectChatsCollapsed=false;state.showRecentPinned=false;
    recentCollapsedProjects.clear();recentCollapsedProjects.add('Bulk');
    document.defaultView.frameElement.style.width='320px';
    let failChild=true;
    nativeInvoke=async(command,args)=>{
      calls.push([command,args]);
      if(command==='mark_codex_threads_read'){
        const ids=args.targets.map(target=>target.threadId);
        for(const chat of chats)if(ids.includes(chat.id)&&(!failChild||chat.id!==child)){
          chat.codexUnread=false;chat.attentionAt=0;
        }
        render(true);
        return failChild&&ids.includes(child)?[[child,'fixture denied']]:[];
      }
    };
    codexMcpEnabled=true;
    queueSourceRefresh=change=>refreshes.push(change);
    try {
      render(true);
      const projectBadge=()=>qs('.recent-project-group[data-recent-project-group="Bulk"] > .project-status-end [data-action="bulk-read-menu"]');
      const parentBadge=()=>qs('.recent-regular-list [data-chat="Bulk-parent"] [data-action="bulk-read-menu"]');
      const readMenu=()=>qs('[data-menu-action="bulk-read"]');
      const ids=badge=>JSON.parse(badge.dataset.unreadIds);
      check(projectBadge()?.textContent==='20'&&ids(projectBadge()).length===20&&!qs('.recent-regular-list [data-chat="Bulk child"]'),'folded project badge captures exactly twenty shown-scope unread rows');
      projectBadge().dispatchEvent(new MouseEvent('click',{bubbles:true,detail:1,clientX:310,clientY:155}));
      const menuBounds=qs('#context-menu').getBoundingClientRect();
      check(readMenu()?.textContent==='全部标为已读（20）'&&menuBounds.right<=314.5&&menuBounds.bottom<=155&&calls.every(([cmd])=>cmd!=='mark_codex_threads_read'),'narrow bulk menu opens above the pointer and waits for the item');
      await click(qs('.window-name'));check(qs('#context-menu').hidden,'outside click cancels without sending the batch');
      await click(projectBadge());
      const newest=chats.find(chat=>chat.id===late);newest.codexUnread=true;newest.attentionAt=Date.now()+500;
      render(true);
      check(projectBadge().textContent==='21','new unread updates the visual badge while the pending menu still has the original scope');
      await click(readMenu());
      const writes=()=>calls.filter(([cmd])=>cmd==='mark_codex_threads_read');
      check(writes().length===1&&new Set(writes()[0][1].targets.map(target=>target.threadId)).size===20&&writes()[0][1].targets.every(target=>target.threadId!==late&&target.turnId===target.threadId+':turn')&&projectBadge().textContent==='2','partial read confirms only original IDs and sends their captured turn IDs, keeping the new unread and denied row');
      check(qs('#toast')?.textContent.includes('fixture denied')||document.body.textContent.includes('fixture denied'),'partial read shows the actual error');
      check(state.selectedChatId===parent&&recentCollapsedProjects.has('Bulk')&&state.recentStatus==='all'&&!calls.some(([cmd])=>cmd==='open_chat')&&refreshes.some(change=>change.catalog),'marking read preserves selection, filter and collapse and requests catalog readback');
      await click(heading('Bulk'));
      check(parentBadge()?.textContent==='1'&&ids(parentBadge()).join()===child,'a parent badge includes its unread descendant across folders and excludes the parent');
      const folderBadges=all('.project-chat-structure .chat-folder-head [data-action="bulk-read-menu"]');
      check(folderBadges.length===2&&folderBadges.every(badge=>ids(badge).join()===child),'separate Chats folder and PIN/STAR duplicate use the same descendant ID');
      failChild=false;
      await click(parentBadge());await click(readMenu());
      check(writes().at(-1)[1].targets.map(target=>target.threadId).join()===child&&!parentBadge()&&projectBadge().textContent==='1'&&!all('.project-chat-structure .chat-folder-head [data-action="bulk-read-menu"]').length,'single-branch read updates every duplicate without touching other unread');
      heading('Bulk').dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,clientX:70,clientY:80}));
      check(!!qs('[data-menu-action="recent-project-days"]'),'project group right-click still offers project days');
    } finally {
      nativeInvoke=oldInvoke;queueSourceRefresh=oldQueue;codexMcpEnabled=oldConsent;
    }
  }
  return checks;
};
const expression=`(async()=>{
  const frame=document.createElement('iframe');frame.style.cssText='position:fixed;left:-6000px;width:420px;height:900px;visibility:hidden';document.body.append(frame);
  const isolated=frame.contentDocument;isolated.open();isolated.write(${JSON.stringify(html)});isolated.close();
  const style=isolated.createElement('style');style.textContent=${JSON.stringify(read('src/styles.css'))};isolated.head.append(style);
  const storage=new Map([['CodexChatPane.preferences-v1',JSON.stringify({projectChatTimeWidth:240,chatFolderOpenVersion:2,openChatFolders:[],openPinnedChatFolders:[]})]]),localStorage={getItem:key=>storage.get(key)??null,setItem:(key,value)=>storage.set(key,String(value)),removeItem:key=>storage.delete(key)};
  const scheduled=[],timerCallbacks=[],noop=(callback,ms)=>{if(Number.isFinite(ms)){scheduled.push(ms);if(backendReplayRecording)timerCallbacks.push({callback,ms});}return 0;};
  const backendReplayRecording=${Boolean(backendReplay)};
  const capture=${Boolean(process.env.PANE_RECENT_TREE_SCREENSHOT)} ? html=>{window.__recentTreeScreenshot=html;} : undefined;
  const mockWindow=new Proxy(frame.contentWindow,{get(target,key){if(key==='captureRecentTree')return capture;if(key==='captureMenuOnly')return ${Boolean(process.env.PANE_CAPTURE_MENU)};if(key==='captureAllOnly')return ${Boolean(process.env.PANE_CAPTURE_ALL_CHATS||process.env.PANE_CAPTURE_MENU)};if(['__TAURI__','__TAURI_INTERNALS__'].includes(key))return undefined;if(['setTimeout','setInterval','requestAnimationFrame','clearTimeout','clearInterval'].includes(key))return noop;const value=Reflect.get(target,key,target);return typeof value==='function'?value.bind(target):value;}});
  try{return await(async(document,window,localStorage,setTimeout,clearTimeout,setInterval,clearInterval,requestAnimationFrame,ResizeObserver,Event,MouseEvent,KeyboardEvent,Date)=>{
    const appVersion=${JSON.stringify(JSON.parse(read('package.json')).version)};
    const backendReplay=${JSON.stringify(backendReplay)};
    const navigator={clipboard:{writeText:async()=>{}}};
    ${program}
    return await (${scenario.toString()})();
  })(isolated,mockWindow,localStorage,noop,noop,noop,noop,noop,class{observe(){}disconnect(){}},frame.contentWindow.Event,frame.contentWindow.MouseEvent,frame.contentWindow.KeyboardEvent,frame.contentWindow.Date);}
  finally{frame.remove();}
})()`;
const focusEmulation=enabled=>new Promise(resolve=>{const id=enabled?2:3;const receive=event=>{const value=JSON.parse(event.data);if(value.id===id){socket.removeEventListener('message',receive);resolve(value);}};socket.addEventListener('message',receive);socket.send(JSON.stringify({id,method:'Emulation.setFocusEmulationEnabled',params:{enabled}}));});
const focusResult=await focusEmulation(true);assert.ok(!focusResult.error,JSON.stringify(focusResult.error));
const response=await new Promise(resolve=>{socket.addEventListener('message',event=>{const value=JSON.parse(event.data);if(value.id===1)resolve(value);});socket.send(JSON.stringify({id:1,method:'Runtime.evaluate',params:{expression,awaitPromise:true,returnByValue:true}}));});
await focusEmulation(false);
assert.ok(!response.result.exceptionDetails,JSON.stringify(response.result.exceptionDetails));
if(process.env.PANE_RECENT_TREE_SCREENSHOT){
  let sequence=20;
  const cdp=(method,params={})=>new Promise((resolve,reject)=>{const id=++sequence;const receive=event=>{const msg=JSON.parse(event.data);if(msg.id!==id)return;socket.removeEventListener('message',receive);msg.error?reject(Error(JSON.stringify(msg.error))):resolve(msg.result);};socket.addEventListener('message',receive);socket.send(JSON.stringify({id,method,params}));});
  await cdp('Emulation.setDeviceMetricsOverride',{width:320,height:process.env.PANE_CAPTURE_MENU?260:650,deviceScaleFactor:1,mobile:false});
  try {
    await cdp('Runtime.evaluate',{expression:`(()=>{const frame=document.createElement('iframe');frame.id='recent-tree-capture';frame.style.cssText='position:fixed;inset:0;width:100%;height:100%;border:0;z-index:999999';document.body.append(frame);frame.contentDocument.open();frame.contentDocument.write(window.__recentTreeScreenshot);frame.contentDocument.close();})()`});
    if(process.env.PANE_CAPTURE_MENU){
      const {result}=await cdp('Runtime.evaluate',{expression:`(()=>{const doc=document.getElementById('recent-tree-capture').contentDocument;doc.querySelectorAll('.context-submenu.open').forEach(node=>node.classList.remove('open'));const group=[...doc.querySelectorAll('.context-submenu')].find(group=>group.querySelector('.context-submenu-trigger span').textContent==='对话'),a=group.getBoundingClientRect(),b=group.querySelector('.context-submenu-popup').getBoundingClientRect();return {x:(a.left+a.right)/2,y:(a.top+a.bottom)/2,left:a.left,endX:b.right-4};})()`,returnByValue:true});
      const p=result.value;
      for(const x of [p.x,p.left+1,p.left-1,p.endX])await cdp('Input.dispatchMouseEvent',{type:'mouseMoved',x,y:p.y});
      const visible=await cdp('Runtime.evaluate',{expression:`(async()=>{await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));const d=document.getElementById('recent-tree-capture').contentDocument,p=[...d.querySelectorAll('.context-submenu-popup')].find(p=>p.querySelector('[data-codexaction="delete"]'));return getComputedStyle(p).visibility==='visible'&&getComputedStyle(p).opacity==='1'&&p.contains(d.elementFromPoint(${p.endX},${p.y}));})()`,awaitPromise:true,returnByValue:true});
      assert.equal(visible.result.value,true,'real CDP mouse movement enters the left-opening submenu without closing it');
    }
    const {data}=await cdp('Page.captureScreenshot',{format:'png',captureBeyondViewport:true});
    writeFileSync(process.env.PANE_RECENT_TREE_SCREENSHOT,Buffer.from(data,'base64'));
    if(process.env.PANE_INPUT_LIGHT_SCREENSHOT){
      await cdp('Runtime.evaluate',{expression:`document.getElementById('recent-tree-capture').contentDocument.documentElement.dataset.theme='light'`});
      const {data:light}=await cdp('Page.captureScreenshot',{format:'png',captureBeyondViewport:true});
      writeFileSync(process.env.PANE_INPUT_LIGHT_SCREENSHOT,Buffer.from(light,'base64'));
    }
  } finally {
    await cdp('Runtime.evaluate',{expression:`document.getElementById('recent-tree-capture')?.remove();delete window.__recentTreeScreenshot`});
    await cdp('Emulation.clearDeviceMetricsOverride');
  }
}
socket.close();
console.log(JSON.stringify(response.result.result.value,null,2));
