import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import './usage.mjs';
import './usage-preload.mjs';
import { chatForest } from '../src/chat-tree.js';
import { createDesktopFollowGate } from '../src/chat-navigation.js';

{
  const app=readFileSync(new URL('../src/app.js',import.meta.url),'utf8');
  const source=app.slice(app.indexOf('const padWorkDate ='),app.indexOf('function chatLeadShowsDuration'));
  let now=new Date(2026,11,8,18,0).getTime();
  class Clock extends Date {constructor(...args){super(...(args.length?args:[now]));} static now(){return now;}}
  const context=vm.createContext({Date:Clock,localDayNumber:at=>{const d=new Date(at);return Date.UTC(d.getFullYear(),d.getMonth(),d.getDate())/86400000;}});
  vm.runInContext(source,context);
  const label=(y,m,d,h=12)=>context.workCellDateLabel(new Date(y,m-1,d,h).getTime());
  assert.equal(label(2026,12,8,9),'09:00');assert.equal(label(2026,12,7),'1D');
  assert.equal(label(2026,11,9),'29D');assert.equal(label(2026,11,8),'1mo');
  assert.equal(label(2025,12,9),'11mo');assert.equal(label(2025,12,8),'1yr');
  now=new Date(2027,1,28,12).getTime();assert.equal(label(2027,1,31),'1mo');
}

{
  const app = readFileSync(new URL('../src/app.js', import.meta.url), 'utf8');
  const start = app.indexOf('function locateFollowedChat(');
  const follow = app.slice(start, app.indexOf("\ndocument.addEventListener('visibilitychange'", start));
  const chat = (id,projectId) => ({id,projectId,projectMembership:projectId});
  const chats = [chat('a','one')], scrolled = [], calls = [];
  const key = (view,id) => JSON.stringify([view,id]);
  const parents = new Map([['b','middle'],['middle','root']]);
  const folds = new Set([key('recent','root'),key('recent','middle'),key('recent','unrelated')]);
  const state = {selectedChatIds:new Set(),selectedProjectIds:new Set(),recentKeywordRules:['keep'],
    recentProjectMode:'groups',chatParents:parents,collapsedChatBranches:folds};
  const recentCollapsedProjects = new Set(['two','unrelated']);
  const projects = new Map([['a','one']]);
  let target = ['event-1','a'], next;
  let pinned = [], structured = '', structureAvailable = false;
  const document = {
    hidden:false,
    addEventListener(){},
    querySelector:area=>area==='.recent-regular-list'||area==='.recent-pinned-list'||
      area==='.project-structure .scroll'&&structureAvailable ? {clientHeight:120} : null,
    querySelectorAll(selector) {
      const [,area,id] = selector.match(/^([^ ]+) .+data-chat="([^"]+)"/);
      const project = projects.get(id);
      const ancestorsOpen = id!=='b'||!folds.has(key('recent','root'))&&!folds.has(key('recent','middle'));
      const shown = area==='.recent-regular-list'&&project&&!recentCollapsedProjects.has(project)&&ancestorsOpen ||
        area==='.recent-pinned-items'&&!ctx.recentPinnedCollapsed&&pinned.some(item=>item.id===id) ||
        area==='.project-chat-list'&&structured===id;
      if (!shown) return [];
      const viewport={clientHeight:120,clientTop:1,getBoundingClientRect:()=>({top:100}),
        get scrollTop(){return 40;},set scrollTop(value){scrolled.push([area,id,Math.max(0,Math.min(300,value))]);}};
      return [{getClientRects:()=>[{}],closest:()=>viewport,getBoundingClientRect:()=>({top:id==='edge'?450:216,height:30})}];
    }
  };
  let clock=200, notifyLog;
  const desktopFollow=createDesktopFollowGate(()=>clock);
  const ctx = {
    nativeInvoke:async command=>{ calls.push(command);return target; }, document, chats, state, Date:{now:()=>clock},
    window:{__TAURI__:{event:{listen:async(_event,listener)=>{notifyLog=listener;}}}},
    recentSelectedId:()=>state.selectedChatId, CSS:{escape:id=>id}, sourceRefreshBlocked:()=>false,
    desktopFollow, chatNavigation:{invalidate(){}}, recentReadHolds:new Map(), pendingLinkedFocus:[], linkedFocusGeneration:0,
    recentStatusView:{projects}, recentCollapsedProjects, recentPinnedCollapsed:true, chatTreeRevision:1,
    chatForest, chatBranchKey:key, pinnedRecentChats:()=>pinned, effectiveReasons:()=>[],
    byProject:id=>({id}),filteredProjectFolderProjects:()=>[{id:'two'}],
    revealProjectInStructure:(_project,follow)=>assert.equal(follow,true),
    expandChatPath:item=>{ structured=item.id; },
    render(){}, refreshSelectedChatMetrics(){}, clearTimeout(){}, setTimeout:callback=>{ next=callback; }
  };
  vm.runInNewContext(follow+`\nfollowCodexSelection();`,ctx);
  await new Promise(setImmediate);
  assert.deepEqual([state.projectId,state.selectedChatId], ['one','a']);
  target=['event-2','b'];await next();
  assert.equal(state.selectedChatId,'a','a target missing from the catalog leaves selection intact');
  chats.push(chat('b','two'),chat('middle','two'),chat('root','two'));
  await next();
  assert.equal(state.selectedChatId,'b');
  assert.ok(recentCollapsedProjects.has('two'),'a filtered target does not expand the project');
  for(const id of ['b','middle','root']) projects.set(id,'two');
  pinned=[{...chat('b','two'),codexPinned:true}];
  await next();await next();
  assert.deepEqual([state.projectId,state.selectedChatId],['two','b']);
  assert.deepEqual([...recentCollapsedProjects],['unrelated']);
  assert.deepEqual([...folds],[key('recent','unrelated')]);
  assert.equal(ctx.recentPinnedCollapsed,true,'the regular path takes priority over a pinned duplicate');
  target=null;await next();
  assert.equal(state.selectedChatId,'b','an ambiguous or unavailable source keeps the existing selection');
  target=['event-3','a'];await next();
  target=['duplicate-a','a'];await next();
  assert.deepEqual(scrolled,[['.recent-regular-list','a',110],['.recent-regular-list','b',110],['.recent-regular-list','a',110]],'initial adoption and genuine changes scroll once, while repeated desktop IDs never scroll again');
  const edge={...chat('edge','three'),codexPinned:true};chats.push(edge);pinned.push(edge);
  target=['event-4','edge'];await next();
  assert.deepEqual(scrolled.at(-1),['.recent-pinned-items','edge',300],'pinned-only target expands its section and clamps at the bottom');
  const lower=chat('lower','two');chats.push(lower);structureAvailable=true;
  Object.assign(state,{projectRecentLinked:true,projectChatLayout:'inline',projectQuery:'keep'});
  target=['event-5','lower'];await next();
  assert.deepEqual(scrolled.at(-1),['.project-chat-list','lower',110],'a linked structural path can reveal a filtered dynamic target');
  assert.equal(state.projectQuery,'keep');
  assert.deepEqual(state.recentKeywordRules,['keep']);
  const scrollCount=scrolled.length;
  desktopFollow.request('b');state.selectedChatId='b';
  target=['7:199000000','lower'];await next();
  assert.equal(state.selectedChatId,'b','an older desktop observation cannot undo a pending Pane selection');
  clock=201;desktopFollow.request('a');state.selectedChatId='a';
  target=['7:202000000','b'];await next();
  assert.equal(state.selectedChatId,'a','a late acknowledgement for the first Pane click preserves the second');
  target=['7:203000000','a'];await next();
  assert.equal(scrolled.length,scrollCount,'matching Pane acknowledgements never scroll');
  desktopFollow.request('b');state.selectedChatId='b';
  target=['7:204000000','edge'];await next();
  assert.equal(state.selectedChatId,'edge','an unrelated new desktop selection still follows during a pending request');
  target=['7:205000000','b'];await next();
  assert.equal(state.selectedChatId,'edge','that request’s delayed acknowledgement does not undo the desktop selection');
  assert.deepEqual([...new Set(calls)],['get_codex_chat_selection'],'a followed selection never opens Codex');
  const count=calls.length;document.hidden=true;await next();
  assert.equal(calls.length,count,'hidden Pane does not query the desktop');
  document.hidden=false;clock+=200;notifyLog();
  assert.equal(calls.length,count+1,'the first file notification after a quiet period queries immediately');
  notifyLog();notifyLog();
  assert.equal(calls.length,count+1,'notifications during a read coalesce');
  await new Promise(setImmediate);
}

const tauriConf = JSON.parse(readFileSync(new URL('../src-tauri/tauri.conf.json', import.meta.url), 'utf8'));
const appVersion = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version;
const rust = readFileSync(new URL('../src-tauri/src/lib.rs', import.meta.url), 'utf8');
assert.equal(tauriConf.app.windows.length, 0, 'Rust creates windows so they can share the CODEX_HOME data directory');
assert.ok(rust.includes('source::codex_home()?.join(".codex-chat-pane")'), 'app data lives under CODEX_HOME/.codex-chat-pane');
assert.equal((rust.match(/\.data_directory\(/g) || []).length, 5, 'main and auxiliary windows share the app data directory');
assert.match(rust, /#\[tauri::command\]\s+async fn open_conversation_preview_window\(/, 'Windows WebView creation must run in an async command to avoid deadlock');
assert.match(rust, /#\[tauri::command\]\s+async fn open_chat_metrics_window\(/);
assert.match(rust, /#\[tauri::command\]\s+async fn open_chat_tree_picker\(/);
assert.ok(rust.includes('format!("index.html?metrics={}"'), 'metrics uses a separate window route');
assert.match(rust,/matches!\(\s*window.label\(\),\s*"conversation-preview" \| "chat-metrics" \| "usage-history" \| CHAT_TREE_PICKER_LABEL\s*\)/, 'closing auxiliary windows must not mark the main pane as user-closed');
assert.ok(JSON.parse(readFileSync(new URL('../src-tauri/capabilities/default.json',import.meta.url),'utf8')).windows.includes('chat-metrics'));
assert.ok(JSON.parse(readFileSync(new URL('../src-tauri/capabilities/default.json',import.meta.url),'utf8')).windows.includes('codex-radar'));
assert.ok(rust.includes('.drag_and_drop(false)'), 'Windows HTML5 folder drag requires native file-drop intercept off');
assert.ok(!rust.includes('fn open_dots('),'the canceled Dot command is removed');
assert.match(rust,/WebviewWindowBuilder::new\(app, "main"[\s\S]*?\.decorations\(false\)\s*\.shadow\(false\)/,'main has no shadow-mode nonclient top strip');
const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8') + readFileSync(new URL('../src/styles.css', import.meta.url), 'utf8');
assert.ok(html.includes('.chat-row.drag-ready'), 'grab cursor waits for a hold');
assert.ok(html.includes('.chat-row:hover .chat-actions .icon-button'), 'hover still reveals the folder action');
assert.ok(html.includes('.chat-row .chat-star-button.active { color:var(--star); }'), 'active chat stars use the theme star color');
assert.ok(!/\[draggable[^\]]*\][^\{]*\{[^}]*cursor:\s*grab/.test(html), 'rows do not show grab on hover');
assert.match(html, /--row-status:\s*6ch/, 'chat status indent uses a fixed Chinese width');
assert.match(html, /:root\s*\{[^}]*--text:\s*#fff;[^}]*--selected-text:\s*#fff;/, 'Tokyo Night normal and selected text are white');
assert.match(html, /--project:\s*#7aa2f7;/, 'Tokyo Night project color stays blue');
assert.doesNotMatch(html, /--project:\s*#fff;/, 'project color is not overwritten to white');
assert.match(html, /#app\s*\{[^}]*grid-template-rows:\s*var\(--tab-height\)/, 'titlebar owns the tab row');
assert.ok(html.includes('.chat-row .chat-star-button.active .icon { fill:currentColor; }') && html.includes('.project-row .project-pin-button.active:not(.processing) .icon { fill:currentColor; }'), 'active chat Star and project Pin icons are filled');
assert.ok(html.includes('.chat-row .chat-star-button.active::after { display:none; }'), 'active chat Star has no underline');
assert.match(html, /\.folder-row \{[^}]*color: var\(--project\)/, 'folder names use the project color token');
assert.match(html, /body\.preview-window #chat-preview \{[^}]*top:0; right:0; width:100%; height:100%/, 'conversation preview fills its webview window');
assert.ok(html.includes('.conversation-preview-head[data-window-drag]'), 'preview titlebar is draggable');
assert.match(html, /body\.metrics-window \.project-chooser\.chat-metrics-dialog \{[^}]*width:100%; height:100%/, 'details fills its own window');
assert.match(html, /\.status-sent \{ flex:0 0 auto;/, 'metrics do not shrink the left timing text');
assert.doesNotMatch(html, /\.status-metrics \{[^}]*margin-left:auto;/, 'phase and metrics stay adjacent');
assert.match(html, /\.status-chat \{[^}]*gap:8px;/, 'aggregate follows the selected request compactly');
assert.match(rust, /"chat-metrics", url\)[\s\S]*?\.resizable\(true\)\s*\.decorations\(false\)/, 'details has no system titlebar');
assert.ok(!html.includes('.status-chat { max-width:45%; }'), 'narrow pane can use the space freed by compact quotas');
assert.match(html, /\.row-bar\.time-today,\s*\.chat-status-bar\.time-today\s*\{\s*background:var\(--danger\)/, 'today bars use the today color');
assert.match(html, /\.row-bar\.time-old,\s*\.chat-status-bar\.time-old\s*\{\s*background:var\(--activity-old\)/, 'old bars use gray');
assert.ok(html.includes('.chat-status-bar.manual-include { background:var(--local); }'), 'manual include uses a solid purple bar');
assert.ok(html.includes('.chat-status-bar.manual-exclude { background:repeating-linear-gradient(135deg,var(--local)'), 'manual exclude uses a purple striped bar');
assert.match(html, /\.activity-bar \{[^}]*background: var\(--time-color\)/, 'activity bars use date colors');
assert.ok(html.includes(':root[data-date-bars="off"] .row-bar'), 'date bars have a hide setting');
assert.ok(html.includes('.chat-folder-head { color:var(--project); font-size:var(--font-row); font-weight:700; }'), 'Chats folders match chat row text size and stay bold');
assert.match(html, /--row-height: max\(30px, calc\(var\(--font-row\) \+ 18\.5px\)\)/, 'folder, project and chat rows share a responsive minimum height');
assert.match(html, /\.tree-row, \.folder-row \{[^}]*height: var\(--row-height\)/s, 'project and folder rows lock to --row-height');
assert.match(html, /\.chat-row:not\(\.timeline-row\):not\(\.compact-timeline-row\) \{[^}]*height: var\(--row-height\)/s, 'folder-view chat rows lock to --row-height');
assert.ok(html.includes('.auto-folder > .folder-row .row-name'), 'auto 项目/对话 folder names use the purple local color');
assert.match(html, /\.folder-editor \{ width:min\(260px,90vw\); height:fit-content/, 'folder editor stays compact instead of filling the viewport');
assert.ok(!html.includes('id="close-prompt"') && !html.includes('.close-remember'), 'close action has no choice dialog');
assert.match(html, /\.project-picker-menu \{[^}]*font-size:11px/, 'project filter menus use 11px on both tabs');
assert.match(html, /\.recent-days-button \{[^}]*align-items:center;[^}]*gap:3px;[^}]*font-variant-numeric:tabular-nums/,'all day controls use the same compact calendar and count');
assert.match(html, /\.recent-days-button:focus-visible \{ outline:1px solid var\(--focus\)/,'calendar controls have a visible keyboard focus');
assert.ok(html.includes('.settings-workspace') && html.includes('id="i-settings"'), 'settings page and gear icon exist');
assert.ok(html.includes('.folder-row.drop-before::before') && html.includes('.folder-row.drop-after::after'), 'folder reorder uses an edge insertion line');
assert.match(html, /\.tree-row\.project-row \{ grid-template-columns: 13px minmax/, 'separate project rows reserve only the compact project icon');
assert.ok(html.includes('.chat-work-cell { box-sizing:content-box; width:var(--chat-lead,var(--row-status));') && html.includes('padding:0 2px; display:grid; grid-template-rows:15px 15px;'), 'chat indent uses a fixed lead column with compact padding');
assert.ok(html.includes('text-align:center; color:var(--text); font-family:var(--font-mono);') && html.includes('.chat-work-time { width:var(--chat-lead,var(--row-status)); font:600 9px/15px var(--font-mono);'), 'dates use the same readable font and elapsed time is bold');
assert.match(html, /\.tree-row\.project-row\.with-disclosure\.has-check \{ grid-template-columns: 13px 13px 13px/, 'tree multi-select reserves compact checkbox, disclosure and icon');
assert.match(html, /\.project-recent-panel\s*\{[^}]*--recent-tree-slot:max\(14px,calc\(var\(--font-row\)/);
assert.match(html, /\.chat-title-line > \.recent-work-lead\s*\{[^}]*flex:0 0 max\(calc\(6ch \+ 5px\)[^}]*font:600 8\.8px\/10px var\(--font-mono\)/);
assert.ok(!html.includes('.project-recent-column-resizer.time-column') && html.includes('.project-recent-column-resizer.project-column'), 'only the project column has a vertical resize handle in the dynamic pane');
assert.ok(html.includes('.project-recent-column-resizer::before { content:""; position:absolute; inset:0 3px; background:transparent; opacity:0; }'), '3 Days column lines stay hidden until hovered');
assert.ok(html.includes('.project-recent-list .global-chat-row.recent-tree-row.without-type { grid-template-columns:minmax(0,1fr); }') && html.includes('.project-recent-panel.project-column-hidden .project-recent-column-resizer.project-column { display:none; }'), 'visible P modes use one conversation column');
assert.ok(html.includes('.chat-column-resizer.time-column') && html.includes('.chat-column-resizer.project-column'), 'Chats columns have vertical resize handles');
assert.match(html, /:root\[data-theme="light"\]\s*\{[^}]*--drawer: #ffffff;[^}]*--text: #1f2937;[^}]*--selected: #e8f1ff;/, 'the light palette uses a white list, dark text, and the approved blue selection');
assert.ok(html.includes('.folder-view-label {') && html.includes('background:var(--section-bar);') && !html.includes('color-mix(in srgb,var(--popup) 82%,#000); font-size:var(--font-pane)'), 'section bars use theme-aware --section-bar instead of mixing light backgrounds with black');
assert.ok(!html.includes(':root[data-theme-family][data-theme="light"] .icon-button { color: var(--focus); }'), 'light mode preserves icon hierarchy instead of painting every button with --focus');
const script = ['dynamic.js','i18n.js','usage.js','usage-preload.js','codex-radar.js','codex-radar-view.js','chat-navigation.js','request-speed.js','chat-tree.js','app.js'].map(file => readFileSync(new URL('../src/' + file, import.meta.url),'utf8').replace(/^import .*;\r?\n/gm,'').replace(/^export /gm,'')).join('\n').replace('const nativeInvoke =', 'let nativeInvoke =').replace('const isPreviewWindow =', 'let isPreviewWindow =').replace('const isMetricsWindow =', 'let isMetricsWindow =').replace('const isAuxiliaryWindow =', 'let isAuxiliaryWindow =');
assert.ok(!script.includes("if (nativeInvoke) void nativeInvoke('set_window_mode',{mode:state.windowMode}).catch(() => {});"), 'startup does not race the loaded window mode');
assert.ok(script.includes("PREVIEW_WINDOW_LABEL = 'conversation-preview'"), 'preview uses a separate webview window');
assert.ok(script.includes("nativeInvoke('open_conversation_preview_window'"), 'native preview creation shares the CODEX_HOME webview data');
assert.ok(rust.includes('format!("index.html?preview={}"'), 'preview webview opens the preview route');
assert.ok(script.includes('data-action="toggle-preview-details"'), 'preview header has total fold controls');
assert.ok(script.includes("class=\"preview-question") && script.includes("data-preview-key"), 'preview uses stable question disclosures');
assert.match(html, /\.preview-question summary:focus-visible/, 'outline has a keyboard focus indicator');
assert.match(html,/\.preview-question-title \{[^}]*white-space:pre-wrap/,'the full multiline prompt is visible');
assert.ok(script.includes("nativeInvoke('set_always_on_top',{enabled})"),'pin controls the preview window itself');
assert.ok(!script.includes('setInterval(() => { void loadNativeSnapshot(); }, 1000);'), 'active polling does not reload the full catalog');
const fixtures = readFileSync(new URL('./fixtures.js', import.meta.url), 'utf8');
const app = { innerHTML: '',dataset:{} };
const toast = { className:'', title:'', innerHTML:'', classList:{add(){},remove(){}} };
const handlers = new Map();
const intervals = [];
const timeouts = [];
const windowCalls = [];
const savedLocal = new Map();
const legacyStorage = new Map([
  ['codex-chat-pane.preferences-v1', JSON.stringify({chatDays:0,projectChatLayout:'separate',recentChatSort:'status-asc',recentProjectColumnVisible:true,projectRecentLinked:false})],
  ['codex-chat-pane.folders-v1', JSON.stringify({localProjectFolders:['Legacy']})],
  ['codex-chat-pane.dynamic-v1', JSON.stringify({groups:{projects:[{id:'legacy',name:'Legacy'}],chats:[]},members:{projects:{},chats:{}},views:{}})],
  ['codex-chat-pane.language', 'en'],
  ['codex-chat-pane.codex-mcp-consent', 'disabled'],
]);
for (const [key,value] of legacyStorage) savedLocal.set(key,value);
let maximized = false;
let windowSize = {width:720,height:900};
const reportedGeometry = {outer:null,scale:1,monitors:[{position:{x:0,y:0},size:{width:1920,height:1080},scaleFactor:1}]};
let windowPosition = {x:0,y:0};
const nativeWindow = {
  minimize: async () => windowCalls.push('minimize'),
  toggleMaximize: async () => { windowCalls.push('toggleMaximize'); maximized = !maximized; },
  close: async () => windowCalls.push('close'),
  startDragging: async () => windowCalls.push('startDragging'),
  isMaximized: async () => maximized,
  onResized: async () => () => {},
  onFocusChanged: async callback => { handlers.set('native-window-focus', [callback]); return () => {}; },
  outerPosition: async () => windowPosition,
  outerSize: async () => reportedGeometry.outer || windowSize,
  innerSize: async () => windowSize,
  scaleFactor: async () => reportedGeometry.scale,
  setSize: async size => { windowSize = {width:size.width*reportedGeometry.scale,height:size.height*reportedGeometry.scale}; windowCalls.push(`size:${size.width}`); },
  setPosition: async position => {
    assert.ok(position instanceof PhysicalPosition, 'restored position uses physical desktop coordinates');
    const monitor = reportedGeometry.monitors.find(m => position.x >= m.position.x && position.x < m.position.x+m.size.width && position.y >= m.position.y && position.y < m.position.y+m.size.height);
    const scale = monitor?.scaleFactor || reportedGeometry.scale;
    windowSize = {width:windowSize.width/reportedGeometry.scale*scale,height:windowSize.height/reportedGeometry.scale*scale};
    reportedGeometry.scale = scale;
    windowPosition = {x:position.x,y:position.y}; windowCalls.push(`position:${position.x},${position.y}`);
  },
};
class LogicalSize { constructor(width,height) { this.width=width; this.height=height; } }
class PhysicalPosition { constructor(x,y) { this.x=x; this.y=y; } }
const context = vm.createContext({
  appVersion,
  crypto,
  URLSearchParams,
  location: { search: '' },
  window: { innerWidth:800, innerHeight:600, screen:{availWidth:1920,availHeight:1080}, __TAURI__: { window: { getCurrentWindow: () => nativeWindow, availableMonitors:async () => reportedGeometry.monitors }, dpi:{LogicalSize,PhysicalPosition} } },
  localStorage: { getItem: key => savedLocal.get(key) || null, setItem: (key,value) => savedLocal.set(key,value) },
  document: {
    documentElement: { dataset: {}, style: { setProperty(name, value) { this[name] = value; } } },
    getElementById: id => id === 'toast' ? toast : app,
    addEventListener: (type, callback) => handlers.set(type, [...(handlers.get(type) || []), callback]),
    querySelectorAll: () => [],
    querySelector: () => null,
  },
  setInterval: (callback, milliseconds) => intervals.push({ callback, milliseconds }),
  setTimeout: (callback, milliseconds) => timeouts.push({ callback, milliseconds }),
  clearTimeout: () => {},
  clearInterval: id => { if (intervals[id-1]) intervals[id-1].cancelled = true; },
  requestAnimationFrame: () => {},
  reportedGeometry,
  windowCalls,
  assert,
  handlers,
  intervals,
  timeouts,
  toast,
});
const metricsCommands = [], metricsEvents = new Map(), metricsWindowCalls = [];
const standaloneDialog = {innerHTML:'',open:false,setAttribute(){},show(){this.open=true;},close(){this.open=false;},showModal(){throw new Error('details is a standalone window');}};
const standaloneContext = vm.createContext({
  ...context,
  window:{location:{search:'?metrics=standalone'},__TAURI__:{
    core:{invoke:async (command,args) => {
      metricsCommands.push(command);
      if (command === 'get_ui_preferences') return {recentProjectMode:'groups'};
      if (command === 'get_tool_config') return {language:'zh',theme:'dark',windowMode:'codex',codexMcpEnabled:false};
      if (command === 'get_chat_metrics') return {threadId:args.threadId,title:args.threadId,turns:[],tools:[],subagents:[],warnings:[],summary:{},complete:true};
      throw new Error('unexpected standalone command: '+command);
    }},
    window:{getCurrentWindow:() => ({onFocusChanged:async () => () => {},close:async () => metricsWindowCalls.push('close')})},
    event:{listen:async (name,callback) => {metricsEvents.set(name,callback);return () => {};}}
  }},
  document:{...context.document,body:{classList:{add(){}}},getElementById:id => id === 'chat-metrics-dialog' ? standaloneDialog : {innerHTML:''},addEventListener:(name,callback) => metricsEvents.set(name,callback)},
});
vm.runInContext(script,standaloneContext);
await new Promise(setImmediate);
assert.equal(vm.runInContext('metricsView.threadId',standaloneContext),'standalone');
assert.equal(vm.runInContext('metricsView.scope',standaloneContext),'');
assert.ok(standaloneDialog.innerHTML.includes('data-window-drag') && standaloneDialog.innerHTML.includes('data-window-action="minimize"') && standaloneDialog.innerHTML.includes('data-window-action="toggleMaximize"'), 'details keeps draggable header and window controls');
assert.deepEqual(metricsCommands,['get_ui_preferences','get_tool_config','get_chat_metrics'],'standalone startup reads preferences, config and requested thread only');
metricsEvents.get('visibilitychange')();
assert.equal(metricsCommands.length,3,'details visibility does not poll catalog, quota or metrics');
metricsEvents.get('chat-metrics-open')({payload:'another-thread'});
await new Promise(setImmediate);
assert.equal(vm.runInContext('metricsView.threadId',standaloneContext),'another-thread','reused window switches to the requested conversation');
vm.runInContext('closeChatMetrics()',standaloneContext);
assert.deepEqual(metricsWindowCalls,['close'],'closing details closes its own native window');
vm.runInContext(script, context);
vm.runInContext(`{
  const now=new Date(2026,10,30,13).getTime(),minute=60000;
  const tones=['red','orange','gold','green','cyan','blue','violet','taupe','old'];
  for(const [index,minutes] of [30,60,120,240,480,1440,2880,4320].entries()){
    const boundary=now-minutes*minute;
    assert.equal(chatInputTone(boundary+minute,now),'input-'+tones[index],'one minute before '+minutes+' minutes');
    for(const at of [boundary,boundary-minute])assert.equal(chatInputTone(at,now),'input-'+tones[index+1],'at or one minute after '+minutes+' minutes');
  }
  for(const value of [null,undefined,0,NaN,Infinity,now+1])assert.equal(chatInputTone(value,now),'input-old','missing/future input has no invented recent date');
  const midnight=new Date(2026,10,30).getTime();
  for(const [minutes,tone] of [[20,'red'],[45,'orange'],[150,'green'],[360,'cyan'],[960,'blue'],[2160,'violet'],[3600,'taupe'],[4500,'old']]){
    const at=midnight-minutes*minute;
    for(const after of [-1,0,1])assert.equal(chatInputTone(at,midnight+after),'input-'+tone,'midnight alone keeps the band');
  }
  const before={id:'input',lastInputAt:now-20*minute,lastUserMessageAt:now-80*minute,lastActivityAt:now};
  assert.equal(chatInputTone(before.lastUserMessageAt,now),'input-gold');
  assert.equal(chatInputTone(before.lastInputAt,now),'input-red','confirmed receiving input can be later than direct user input');
  assert.equal(chatStatusBar(before),chatStatusBar({...before,lastActivityAt:now+minute,activityAt:now+minute,codexUnread:false,executionStatus:'completed',openedAt:now+minute}),'open/read/output/completion cannot advance the input stripe');
}`,context);
const filterInitialization=script.slice(0,script.indexOf("for (const field of ['openFolders', 'openChatFolders'"));
for (const [preferences,expected] of [
  [{chatProjectFilter:[],recentProjectFilter:[],recentProjectOrder:['old-project']},[null,[]]],
  [{chatProjectFilter:['old-project'],recentProjectFilter:'old-project',recentProjectOrder:['old-project','not-selected']},[['old-project'],['not-selected']]],
  [{projectFilterVersion:2,chatProjectFilter:[],recentProjectFilter:[],recentProjectOrder:['old-project'],recentPinnedProjectOrder:['pinned-project']},[[],['old-project','pinned-project']]],
  [{recentProjectFilter:[],recentProjectOrder:['old-project'],recentExcludedProjectIds:['explicit','explicit']},[null,['explicit']]],
]) {
  const reloaded=vm.createContext({...context,localStorage:{getItem:key=>key==='CodexChatPane.preferences-v1'?JSON.stringify(preferences):null,setItem(){}}});
  vm.runInContext(filterInitialization,reloaded);
  assert.deepEqual(JSON.parse(vm.runInContext('JSON.stringify([state.chatProjectFilter,state.recentExcludedProjectIds])',reloaded)),expected,'project filter migration preserves known choices and prefers new exclusions');
}
{
  const saved={recentProjectSort:'custom',recentProjectOrder:['p2','p1','p2']};
  const reloaded=vm.createContext({...context,localStorage:{getItem:key=>key==='CodexChatPane.preferences-v1'?JSON.stringify(saved):null,setItem(){}}});
  vm.runInContext(script.slice(0,script.indexOf('const preferenceValue =')),reloaded);
  assert.equal(vm.runInContext('state.recentProjectSort',reloaded),'custom');
  assert.deepEqual(JSON.parse(vm.runInContext('JSON.stringify(state.recentProjectOrder)',reloaded)),['p2','p1'],'custom project order survives restart and removes duplicate IDs');
}
for (const preferences of [
  {},
  {recentProjectMode:'blocks'},
  {projectChatLayout:'separate',projectsCollapsed:true,recentProjectMode:'flat',recentChatSort:'status-asc',projectRecentLinked:false},
  {projectChatLayout:'inline',openProjectId:'p1',openProjectBranch:'Folder',openPinnedProjectIds:['p1'],openChatFolders:['auto:p1','p1\u001fOne'],openPinnedChatFolders:['p1\u001fTwo'],archiveProjectIds:['p2'],chatFolderOpenVersion:2,recentPinnedChatOrder:['pin-2','pin-1','pin-2'],recentChatOrder:['new','old'],showRecentPinned:true},
  {showRecentPinned:false},
  {chatDays:7,pinnedChatDays:0},
  {chatDays:7,pinnedChatDays:null},
  {recentKeywordRules:[{pattern:'接口',mode:'contains'},{pattern:'检查*调用',mode:'whole'},{pattern:' ',mode:'contains'},{pattern:'ignored',mode:'invalid'}]},
]) {
  const reloaded=vm.createContext({...context,localStorage:{getItem:key=>key==='CodexChatPane.preferences-v1'?JSON.stringify(preferences):null,setItem(){}}});
  vm.runInContext(script.slice(0,script.indexOf('const preferenceValue =')),reloaded);
  assert.equal(vm.runInContext('state.projectChatLayout',reloaded),preferences.projectChatLayout ?? 'inline','first run puts chats inside Projects; saved layouts survive restart');
  assert.equal(vm.runInContext('state.projectsCollapsed',reloaded),preferences.projectsCollapsed ?? false,'Projects is open by default and honors the saved preference');
  assert.equal(vm.runInContext('state.projectRecentLinked',reloaded),true,'link is always on, including saved preferences from the old toggle');
  assert.equal(vm.runInContext('state.recentChatSort',reloaded),preferences.recentChatSort ?? 'custom','dynamic C defaults to manual');
  assert.equal(vm.runInContext('state.recentProjectMode',reloaded),preferences.recentProjectMode==='hidden'?'hidden':'groups','dynamic P restores a supported mode and defaults to project headings');
  assert.equal(vm.runInContext('state.recentProjectColumnVisible',reloaded),false,'neither visible P mode uses a separate project column');
  assert.equal(vm.runInContext('state.showRecentPinned',reloaded),preferences.showRecentPinned===true,'new/missing preferences default Pin area off; explicit on/off survives restart');
  assert.equal(vm.runInContext('pinnedRecentDays()',reloaded),preferences.pinnedChatDays ?? (preferences.chatDays ?? 3),'Pin days follow global by default; a saved 0 remains unlimited');
  assert.deepEqual(JSON.parse(vm.runInContext('JSON.stringify(state.recentKeywordRules)',reloaded)),preferences.recentKeywordRules?.slice(0,2)||[],'valid keyword rules survive restart and invalid or blank entries are ignored');
  if (preferences.openProjectId) {
    for (const field of ['openProjectId','openProjectBranch','chatFolderOpenVersion']) assert.equal(vm.runInContext('state.'+field,reloaded),preferences[field]);
    for (const field of ['openPinnedProjectIds','openChatFolders','openPinnedChatFolders','archiveProjectIds','recentPinnedChatOrder','recentChatOrder']) assert.deepEqual(JSON.parse(vm.runInContext('JSON.stringify([...state.'+field+'])',reloaded)),[...new Set(preferences[field])],field+' survives restart');
  } else {
    assert.equal(vm.runInContext('state.openChatFolders.size+state.openPinnedChatFolders.size',reloaded),0,'new preference state defaults both conversation-folder copies to collapsed');
  }
}
{
  const key='CodexChatPane.preferences-v1',values=new Map();
  const initialization=script.slice(0,script.indexOf('if (!nativeInvoke && !isAuxiliaryWindow && !Array.isArray(savedPreferences.recentExcludedProjectIds)'));
  const storage={getItem:key=>values.get(key)||null,setItem:(key,value)=>values.set(key,value)};
  const controls=vm.createContext({...context,localStorage:storage});vm.runInContext(initialization,controls);
  assert.equal(vm.runInContext('state.allChatsControls.recentChatSort',controls),'status-asc');assert.equal(vm.runInContext('state.allChatsControls.recentProjectMode',controls),'hidden','missing all-chats preferences default to status sort and flat layout');
  const normal={recentStatus:'waiting',recentStarOnly:true,recentExcludedProjectIds:['normal-excluded'],recentProjectMode:'groups',recentChatSort:'custom',recentProjectSort:'custom',showRecentPinned:false};
  const all={recentStatus:'working',recentStarOnly:false,recentExcludedProjectIds:['all-excluded'],recentProjectMode:'hidden',recentChatSort:'status-asc',recentProjectSort:'off',showRecentPinned:true};
  vm.runInContext(`Object.assign(state,${JSON.stringify(normal)});state.recentProjectColumnVisible=false;savePreferences();allChatsReturn={values:{...recentControls(state),recentProjectColumnVisible:false}};Object.assign(state,${JSON.stringify(all)});state.allChatsOpen=true;savePreferences();`,controls);
  const saved=JSON.parse(values.get(key));
  assert.deepEqual(Object.fromEntries(Object.keys(normal).map(field=>[field,saved[field]])),normal,'saving while all chats is active preserves every dynamic button value');
  assert.deepEqual(saved.allChatsControls,all,'the active all-chats button values have their own persisted record');
  const restarted=vm.createContext({...context,localStorage:storage});vm.runInContext(initialization,restarted);
  assert.deepEqual(JSON.parse(vm.runInContext('JSON.stringify(recentControls(state))',restarted)),normal,'restart restores the dynamic control record even if shutdown occurred in all chats');
  assert.deepEqual(JSON.parse(vm.runInContext('JSON.stringify(state.allChatsControls)',restarted)),all,'restart also restores the separate all-chats record');
  vm.runInContext('savePreferences()',restarted);assert.deepEqual(JSON.parse(values.get(key)).allChatsControls,all,'saving the normal view does not overwrite the all-chats record');
  assert.throws(()=>vm.runInContext(`validateConfiguration({version:1,data:{[PREFERENCES_KEY]:JSON.stringify({allChatsControls:{recentProjectMode:'invalid'}})}})`,context),'import rejects invalid nested control values');
  assert.throws(()=>vm.runInContext(`validateConfiguration({version:1,data:{[PREFERENCES_KEY]:JSON.stringify({recentStatus:'invalid'})}})`,context),'import rejects an invalid remembered dynamic status');
}
assert.equal(vm.runInContext("catalogCreatedAt({id:'017f22e2-79b0-7cc3-98c4-dc0c0c07398f',createdAt:1645557742000})",context),1645557742000,'RFC 9562 UUIDv7 creation vector matches its catalog second');
assert.equal(vm.runInContext("catalogCreatedAt({id:'017f22e2-79ff-7cc3-98c4-dc0c0c07398f',createdAt:1645557742000})",context),1645557742079,'matching UUIDv7 supplies subsecond startup precision');
assert.equal(vm.runInContext("catalogCreatedAt({id:'017f22e2-79ff-7cc3-98c4-dc0c0c07398f',createdAt:1600000000000})",context),1600000000000,'mismatched UUID time never overrides the catalog creation field');
assert.equal(vm.runInContext("catalogCreatedAt({id:'legacy',createdAt:1645557742123})",context),1645557742123,'legacy identifiers retain available creation precision');
for (const [key,value] of legacyStorage) {
  assert.ok(savedLocal.has(key.replace('codex-chat-pane.', 'CodexChatPane.')), `legacy storage key ${key} migrates before startup reads`);
  assert.equal(savedLocal.get(key), value, 'migration retains the old value for rollback');
}
assert.equal(vm.runInContext('state.chatDays',context), 0, 'old day filter survives startup');
assert.equal(vm.runInContext("state.localProjectFolders.has('Legacy')",context), true, 'old folder list survives startup');
assert.equal(vm.runInContext('dynamic.snapshot().groups.projects[0]?.name',context), 'Legacy', 'old dynamic group survives startup');
assert.equal(vm.runInContext('language()',context), 'en', 'old language survives module initialization');
vm.runInContext("state.chatDays = 3; state.localProjectFolders.clear(); dynamic.replace({groups:{projects:[],chats:[]},members:{projects:{},chats:{}},views:{}}); setLanguage('zh');", context);
assert.ok(!app.innerHTML.includes('StockTool'), 'production starts without demo data');
for (const [preferences,mode,sort] of [
  [{recentProjectColumnVisible:false,recentChatSort:'name-desc',recentChatOrder:['kept']},'groups','status-asc'],
  [{recentProjectColumnVisible:true,recentChatSort:'custom',recentChatOrder:['kept']},'groups','custom'],
  ...['groups','blocks','flat','hidden'].map(mode=>[{recentProjectMode:mode,recentProjectColumnVisible:mode==='groups',recentChatSort:'custom',recentChatOrder:['kept']},mode==='hidden'?'hidden':'groups','custom'])
]) {
  const reloaded=vm.createContext({...context,localStorage:{getItem:key=>key==='CodexChatPane.preferences-v1'?JSON.stringify(preferences):null,setItem(){}}});
  vm.runInContext(script.slice(0,script.indexOf('const preferenceValue =')),reloaded);
  assert.equal(vm.runInContext('state.recentProjectMode',reloaded),mode,'new mode wins over the legacy project-column flag');
  assert.equal(vm.runInContext('state.recentChatSort',reloaded),sort,'legacy name sorting becomes status order while custom order survives');
  assert.equal(vm.runInContext('state.recentChatOrder[0]',reloaded),'kept');
}
for (const showDateBars of [true,false]) {
  const reloaded=vm.createContext({...context,localStorage:{getItem:key=>key==='CodexChatPane.preferences-v1'?JSON.stringify({showDateBars}):null,setItem(){}}});
  vm.runInContext(script.slice(0,script.indexOf('const preferenceValue =')),reloaded);
  assert.equal(vm.runInContext('state.showDateBars',reloaded),showDateBars,'saved date-bar switch survives reopen');
}
{
  const reloaded=vm.createContext({...context,localStorage:{getItem:key=>key==='CodexChatPane.preferences-v1'?JSON.stringify({projectChatLayout:'inline',projectChatsCollapsed:true}):null,setItem(){}}});
  vm.runInContext(script.slice(0,script.indexOf('const preferenceValue =')),reloaded);
  assert.equal(vm.runInContext('state.projectChatLayout',reloaded),'inline','tree layout survives restart');
  assert.equal(vm.runInContext('state.projectChatsCollapsed',reloaded),false,'legacy collapsed Chats preference cannot leave an empty title on restart');
}
vm.runInContext(fixtures + `\nprojects = makeProjects(); chats = makeChats(projects); state.projectId = 'stock'; state.sourceState = 'Ready';`, context);
vm.runInContext(`
  assert.equal(configWindowMode({windowPinned:true}), 'global', 'legacy pinned config migrates to global mode');
  assert.equal(configWindowMode({windowMode:'codex',windowPinned:true}), 'codex', 'explicit window mode wins over legacy pin');
  assert.equal(state.tab,'project','Projects is the startup tab');
  assert.equal(document.documentElement.dataset.dateBars, 'on');
  assert.ok(!renderTitlebar().includes('navigation-tabs') && !renderTitlebar().includes('data-tab='), 'main titlebar hides Projects and Chats tabs');
  assert.ok(renderTitlebar().includes('CodexChatPane v' + appVersion + '"') && !renderTitlebar().includes('class="window-version"'), 'the runtime package version is in the app-name tooltip');
  assert.ok(!renderProjectPane().includes('navigation-tabs') && !renderChatPane().includes('navigation-tabs'), 'workspace panes do not duplicate the titlebar tabs');
  const fixture = { id: 'fixture', projectId: 'stock', title: 'Fixture', activityAt: 100, lastUserMessageAt: 100, createdAt: 1, updatedAt: 100, executionStatus: 'inProgress', working: true, codexPinned: true, codexUnread: false };
  let chat = nativeChat(fixture, 0, null);
  const oldChat = {...chat,activitySynced:false,executionStatus:null,executionStartedAt:null,executionMs:null,working:false,codexUnread:false,attentionAt:0};
  assert.equal(chatWorkStatus(oldChat),'','unsynchronized ordinary rows leave their status slot empty');
  assert.equal(chatRegion(oldChat),'read');
  const oldUnread={...oldChat,codexUnread:true};
  assert.equal(chatRegion(oldUnread),'unread');
  assert.ok(chatWorkStatus(oldUnread).includes('attention')&&chatWorkCell(oldUnread,true).includes('attention'),'missing turn timing never hides a real unread marker');
  assert.ok(!chatWorkCell(oldUnread,true).includes('chat-work-time'),'missing timing does not display zero elapsed time');
  assert.ok(chatWorkStatus({...oldChat,waitingForInput:true}).includes('waiting-input'));
  assert.ok(chatWorkStatus({...oldChat,working:true}).includes('working-indicator'));
  assert.ok(chatWorkStatus({...oldChat,diagnostic:{kind:'other',severity:'error',message:'failure',at:1}}).includes('diagnostic-icon'));
  toast.innerHTML = ''; timeouts.length = 0;
  showToast('opened','normal');
  assert.equal(toast.innerHTML, '', 'normal operation notifications stay hidden');
  showToast('warning title','warning body','warning');
  assert.ok(toast.className.includes('warning') && toast.innerHTML.includes('data-toast-action="copy"') && toast.innerHTML.includes('data-toast-action="close"'), 'warning notifications stay actionable');
  showToast('error title','error body','error');
  assert.ok(toast.className.includes('error') && toast.innerHTML.includes('data-toast-action="copy"') && toast.innerHTML.includes('data-toast-action="close"'), 'error notifications stay actionable');
  assert.equal(timeouts.length, 0, 'warning and error notifications do not auto-dismiss');
  const tipChat={...chat,id:'01a216de-584d-7332-ab96-ed30a191a8b5',title:'Original title'};
  assert.equal(chatTitleTip(tipChat),'[a8b5] Original title');
  assert.equal(chatTitleTip({...tipChat,id:'thread-000a'}),'[000a] Original title');
  assert.equal(chatTitleTip({...tipChat,id:'thread-a00B'}),'[a00B] Original title');
  for(const markup of [chatRow(tipChat),globalChatRow(tipChat),globalChatRow(tipChat,true)]) {
    assert.ok(markup.includes('title="[a8b5] Original title'));
    assert.ok(markup.includes('>Original title<')&&!markup.includes('>[a8b5] Original title<'),'visible titles remain unchanged');
  }
  assert.ok(!renderTitlebar().includes('data-radar-trigger'),'default configuration leaves no optional-feature icon or placeholder');
  assert.ok(!JSON.stringify(toolConfig()).includes('codexRadarEnabled'),'default serialized config does not advertise an off switch');
  assert.ok(!renderSettingsPane().includes('codexRadarEnabled')&&!renderSettingsPane().includes('Codex Radar')&&!renderSettingsPane().includes('Codex 雷达'),'settings do not expose the hidden option');
  state.codexRadarEnabled=true;
  assert.equal(toolConfig().codexRadarEnabled,true,'normal settings saves preserve an explicit enable');
  const topbar=renderTitlebar();
  assert.ok(!renderProjectPane().includes('<strong>Projects</strong><span class="count">'));
  assert.ok(topbar.includes('window-name')&&topbar.includes('>ChatPane<'));
  assert.ok(topbar.includes('CodexChatPane v'+appVersion),'actual version stays in the app-name tooltip');
  assert.ok(!topbar.includes('open-dots'),'the canceled Dot entry is removed');
  const actions=['app-menu','toggle-all-chats','toggle-main-search','history-back','history-forward','data-radar-trigger','toggle-window-pin','data-window-action="minimize"'];
  for(let i=1;i<actions.length;i++)assert.ok(topbar.indexOf(actions[i-1])<topbar.indexOf(actions[i]));
  assert.ok(!topbar.slice(topbar.indexOf('history-back'),topbar.indexOf('history-forward')).includes('window-controls-separator'));
  assert.equal((topbar.match(/window-controls-separator/g)||[]).length,3);
  assert.ok(topbar.indexOf('toggle-all-chats')<topbar.indexOf('toggle-main-search'),'all-chats toggle precedes the search button');
  assert.ok(topbar.indexOf('window-actions')<topbar.indexOf('chat-history-controls'),'history starts the group on the right');
  assert.ok(!topbar.includes('data-window-action="toggleMaximize"')&&!topbar.includes('data-window-action="close"')&&!topbar.includes('toggle-settings'),'main titlebar has only tray minimize and the app menu');
  assert.match(topbar,/data-action="history-back"[^>]*disabled/);
  assert.match(topbar,/data-action="history-forward"[^>]*disabled/);
  state.codexRadarEnabled=false;
  assert.ok(!renderTitlebar().includes('data-radar-trigger'));
  const savedChatsForRefresh = chats;
  chats = [chat]; pendingActivityIds.clear(); pendingHistoryIds.clear(); pendingFullRefresh = false; pendingCatalogRefresh = false; pendingHistoryRefresh = false; timeouts.length = 0;
  queueSourceRefresh({history:true});
  assert.equal(timeouts.length, 1, 'history writes queue a status summary check without a full scan');
  queueLiveActivity();
  assert.equal(timeouts.length, 1, 'the status tick coalesces with the pending summary check');
  assert.equal(pendingFullRefresh, false);
  const previousWorkingForRefresh = chat.working;
  chat.working = false; pendingActivityIds.clear(); sourceRefreshTimer = 0; timeouts.length = 0;
  queueSourceRefresh({history:true});
  assert.equal(pendingFullRefresh, false, 'idle history writes never escalate to a full scan');
  assert.equal(pendingActivityIds.size, 0, 'history writes do not query all cached chats');
  document.hidden = true; sourceRefreshTimer = 0; timeouts.length = 0;
  queueSourceRefresh({threads:[chat.id, 'new-thread']});
  assert.equal(timeouts.length, 0, 'hidden windows retain dirty IDs without refreshing');
  assert.equal(pendingCatalogRefresh, true, 'an unknown rollout discovers its catalog row');
  assert.ok(pendingActivityIds.has(chat.id) && pendingActivityIds.has('new-thread'));
  document.hidden = false;
  chat.working = previousWorkingForRefresh;
  chats = savedChatsForRefresh; pendingActivityIds.clear(); pendingHistoryIds.clear(); pendingHistoryRefresh = false; pendingCatalogRefresh = false; sourceRefreshTimer = 0; timeouts.length = 0;
  assert.ok(effectiveReasons(nativeChat({...fixture, archived:true},0,{...chat,archiveOverride:false})).includes('已归档'), 'Codex archive must override stale local restore');
  assert.ok(!effectiveReasons(nativeChat({...fixture, archived:false},0,{...chat,sourceArchived:true,reasons:['已归档']})).includes('已归档'), 'Codex unarchive returns the chat to the normal list');
  assert.ok(!/\stitle=/.test(chatRow(chat).split('>')[0]), 'row preview must survive refresh, not use a native title');
  assert.equal(chat.codexPinned, true);
  assert.ok(!chatRow(chat).includes('codex-action-pin')&&!chatRow({...chat,codexPinned:false}).includes('codex-action-pin'),'structural rows omit the Pin button in either state');
  assert.ok(!chatRow(chat).includes('data-codexaction="rename"'), 'rename belongs in the context menu only');
  assert.ok(!chatRow({...chat, sourceArchived:false}).includes('data-codexaction="archive"'), 'active chats archive through the context menu');
  const archivedRow = chatRow({...chat, sourceArchived:true});
  assert.ok(archivedRow.includes('data-codexaction="archive"') && archivedRow.includes('#i-restore'), 'archived chats retain a restore button');
  assert.ok(archivedRow.indexOf('codex-action-archive') < archivedRow.indexOf('class="chat-title"'), 'restore stays before the chat title');
  assert.ok(!chatRow(chat).match(/chat-actions[\s\S]*codex-action-archive/));
  assert.ok(chatRow(chat).includes('structure-work-status')&&chatRow(chat).includes('chat-status-bar'),'structural rows render stripe and plain trailing status');
  state.showDateBars=false;
  assert.ok(!chatRow(chat).includes('chat-status-bar')&&!globalChatRow(chat).includes('chat-status-bar'),'disabled date bars remove their main-panel DOM');
  state.showDateBars=true;
  assert.ok(chatRow(chat).includes('structure-work-status') && chatRow(chat).includes('chat-work-time'),'structural rows show duration');
  assert.ok(!chatRow(chat).includes('chat-preview-icon') && !chatRow(chat).includes('with-preview'), 'disabled preview removes both the icon and its grid column');
  state.previewEnabled = true;
  assert.ok(chatRow(chat).includes('with-preview') && chatRow(chat).lastIndexOf('chat-preview-icon') > chatRow(chat).lastIndexOf('chat-actions'));
  assert.ok(chatRow(chat).includes('data-action="toggle-chat-star"'));
  const structuralTitle=chatRow(chat);
  assert.ok(!structuralTitle.includes('structure-chat-icon')&&structuralTitle.indexOf('chat-star-button')<structuralTitle.indexOf('class="chat-title"'),'structural rows place Star directly before the title without a display-only bubble');
  const activeActions = chatRow({...chat, starred:true, codexPinned:true});
  assert.ok(activeActions.includes('chat-star-button active'), 'the active Star control stays present');
  chat = nativeChat({ ...fixture, activityAt: 150, updatedAt: 200 }, 0, chat);
  chat = nativeChat({ ...fixture, executionStatus: 'completed', working: false, activityAt: 300, codexUnread: true }, 0, chat);
  assert.equal(chatRegion(chat), 'unread');
  chat.openedAt = 400;
  chat = nativeChat({ ...fixture, executionStatus: 'completed', working: false, activityAt: 300, codexUnread: true }, 0, chat);
  assert.equal(chatRegion(chat), 'unread', 'tool clicks must not override Codex unread');
  const interruptedUnread = nativeChat({ ...fixture, executionStatus: 'interrupted', working: false, activityAt: 301, codexUnread: true }, 0, chat);
  assert.equal(interruptedUnread.attentionAt, 0, 'unread interrupted chats are not labelled as completed');
  assert.ok(chatWorkCell(interruptedUnread, true).includes('attention')&&!chatWorkCell(interruptedUnread,true).includes('chat-work-time'), 'non-completed unread chats retain their unread marker without inventing elapsed time');
  chat = nativeChat({ ...fixture, executionStatus: 'completed', working: false, activityAt: 300 }, 0, chat);
  assert.equal(chatRegion(chat), 'read');
  chat = nativeChat({ ...fixture, executionStatus: 'completed', working: false, activityAt: 300 }, 0, chat);
  assert.equal(chat.attentionAt, 0, 'refresh must not revive an acknowledged completion');
  chat = nativeChat({ ...fixture, executionStatus: 'failed', working: false, activityAt: 500, codexUnread: true }, 0, chat);
  assert.equal(chat.error, true);
  chat = nativeChat({ ...fixture, activityAt: 600, codexUnread: true }, 0, chat);
  assert.equal(chatRegion(chat), 'working', 'a new run clears an old failure');
  assert.equal(nativeChat({ ...fixture, working: false, executionStatus: 'completed', codexUnread: null }, 0, null).codexUnread, null, 'missing source is unknown, not read');

  const project = projects.find(p => p.id === 'stock');
  const example = chats.find(c => c.projectId === project.id && !c.error);
  const healthyProjectIcon = projectStateIcon({...project, path:'C:\\Projects\\Skill', pathValid:true, error:''});
  assert.ok(healthyProjectIcon.includes('project-icon-tip') && healthyProjectIcon.includes('C:\\Projects\\Skill'), 'project icon tip shows the folder path');
  const projectRowTip=projectRow({...project,path:'C:\\Projects\\Skill',pathValid:true},0);
  assert.ok(projectRowTip.includes('class="project-icon-tip" title="" aria-hidden="true"')&&!projectRowTip.includes('data-tip='),'P project icon has no tooltip');
  assert.ok(projectRowTip.includes('class="row-name" title="C:\\Projects\\Skill"'),'P project name shows its filesystem path');
  const brokenProjectIcon = projectStateIcon({...project, path:'C:\\Missing', pathValid:false, error:'无法访问项目路径：C:\\Missing（拒绝访问）'});
  assert.ok(brokenProjectIcon.includes('#i-alert') && brokenProjectIcon.includes('拒绝访问'), 'project icon tip shows the actual error');
  const otherProjectError = projectStateIcon({...project, path:'C:\\Projects\\Skill', pathValid:true, error:'项目配置读取失败'});
  assert.ok(otherProjectError.includes('#i-alert') && otherProjectError.includes('项目配置读取失败'), 'other project errors keep their reason');
  state.globalTimelineIncludesArchived = false;
  state.globalTimelineIncludesArchived = true;
  assert.ok(!globalChatRow(example).includes('#i-chat-x'), 'removed projects are not a product state');

  assert.ok(renderProjectPane().includes('project-chat-structure'));
  assert.equal(formatExecutionTime(59000), '59s');
  assert.equal(formatExecutionTime(60000), '1m0s');
  assert.equal(formatExecutionTime(3600000), '1h0m');
  assert.equal(formatExecutionTime(86400000), '1d0h');
  assert.equal(formatExecutionTime(68000), '1m8s');
  assert.equal(formatExecutionSlot(5000), '5s');
  assert.equal(formatExecutionSlot(152000), '2m32s');
  assert.equal(formatExecutionSlot(10920000), '3h2m');
  assert.equal(formatExecutionSlot(266400000), '3d2h');
  const finishedTimer = {...example, working:false, codexUnread:true, executionStatus:'completed', executionMs:12000, timelineAt:new Date(2026, 9, 1, 20, 16).getTime(), time:'20:16'};
  const finishedRow=globalChatRow(finishedTimer,true);
  assert.ok(!finishedRow.includes('20:16')&&finishedRow.includes('chat-work-time">12s</span>'),'activity rows show duration rather than clock time');
  assert.ok(!globalChatRow({...finishedTimer,executionMs:null},true).includes('chat-work-time'),'unknown duration has no time label');
  const unreadDone = {...example, working:false, executionStatus:'completed', executionMs:5000, codexUnread:true, attentionAt:Date.now(), lastUserMessageAt:Date.now()};
  assert.ok(globalChatRow(unreadDone).includes('chat-work-time">5s</span>'), 'dynamic completed chats keep execution time in the lead');
  assert.ok(chatRow(unreadDone).includes('chat-work-time">5s</span>'),'structural completed chats share the completion duration');
  const readNow = {...example, working:false, executionStatus:'completed', executionMs:5000, codexUnread:false, attentionAt:0, lastUserMessageAt:Date.now(),timelineAt:Date.now()};
  const daysAgoAt = n => { const now = new Date(); return new Date(now.getFullYear(), now.getMonth(), now.getDate() - n, 15, 4).getTime(); };
  const dated = (at) => ({...readNow, lastUserMessageAt:at, completedAt:at, activityAt:at, timelineAt:at});
  const nowLocal = new Date(), month = (nowLocal.getMonth()+6)%12;
  const statusDate = year => new Date(year,month,12,19,49).getTime();
  const monthDayTime = String(month+1).padStart(2,'0')+'-12 19:49';
  assert.equal(statusLocalTime(statusDate(nowLocal.getFullYear())),monthDayTime);
  assert.equal(statusLocalTime(statusDate(nowLocal.getFullYear()-1)),(nowLocal.getFullYear()-1)+'-'+monthDayTime);
  assert.ok(statusLocalTime(nowLocal.getTime()).startsWith('今天 '));
  nowLocal.setDate(nowLocal.getDate()-1);
  assert.ok(statusLocalTime(nowLocal.getTime()).startsWith('昨天 '));
  assert.ok(globalChatRow(readNow).includes('chat-work-day">'+new Date(readNow.timelineAt).toTimeString().slice(0,5)+'</span>'), 'today uses local time');
  assert.ok(chatRow(readNow).includes('chat-work-day">'+new Date(readNow.timelineAt).toTimeString().slice(0,5)+'</span>'),'structural rows use the same date source');
  assert.ok(globalChatRow(readNow).includes('chat-work-cell date-cell'));
  const pausedAt=new Date();pausedAt.setHours(11,56,0,0);
  const paused={...readNow,executionStatus:'interrupted',turnStartedAt:pausedAt.getTime(),turnEndedAt:pausedAt.getTime()+120000};
  assert.ok(chatWorkCell(paused,true).includes('>11:56</span>'),'a paused turn shows its own start time');
  assert.ok(chatWorkCell({...paused,turnStartedAt:daysAgoAt(1)},true).includes('>1D</span>'),'an older paused turn keeps its original day');
  assert.ok(!chatWorkCell(readNow,true).includes('chat-work-time'), 'dynamic read rows display a date without the available final duration');
  assert.ok(!globalChatRow(readNow).includes('chat-work-time">5s</span>'), 'clicked chats do not keep execution time in the lead');
  for(const days of [1,2,4,7,20])assert.ok(globalChatRow(dated(daysAgoAt(days))).includes('chat-work-day">'+days+'D</span>'),'status uses local day difference within a month');
  setLanguage('en');
  for(const days of [1,2,20])assert.ok(globalChatRow(dated(daysAgoAt(days))).includes('chat-work-day">'+days+'D</span>'),'language changes do not affect the status label');
  assert.equal(displayWidth('今天'), 4);
  assert.equal(displayWidth('2 Days'), 6);
  applyChatLeadWidth();
  assert.equal(document.documentElement.style['--chat-lead'], '10ch', 'English chat lead width is fixed');
  setLanguage('zh');
  applyChatLeadWidth();
  assert.equal(document.documentElement.style['--chat-lead'], '6ch', 'Chinese chat lead width is fixed');

  const counts = folderActivityCounts({attention: 2, working: 3, errors: 1}, 12).replace(/<[^>]*>/g, '');
  assert.equal(counts, '2 | 3 | 12');
  assert.equal(folderActivityCounts({}, 0), '0');
  const chatMenu = itemMenu(example, project, '');
  assert.ok(chatMenu.indexOf('>对话</span>')>=0&&chatMenu.indexOf('>对话</span>')<chatMenu.indexOf('>对话文件夹</span>'),'conversation actions are the first submenu');
  assert.ok(chatMenu.indexOf('data-codexaction="pin"')>=0&&chatMenu.indexOf('data-codexaction="pin"')<chatMenu.indexOf('data-codexaction="archive"'),'Pin precedes Archive');
  assert.ok(itemMenu({...example,codexPinned:true},project,'').includes('>取消置顶</button>'));
  const menuButtons=chatMenu.split('</button>');
  assert.ok(menuButtons[0].includes('data-codexaction="rename"')&&menuButtons[1].endsWith('>复制链接')&&menuButtons[2].endsWith('>复制标题'),'Rename, Copy link, and Copy title are the first three actions');
  assert.ok(chatMenu.includes('data-codexaction="archive"'));
  assert.ok(chatMenu.includes('动态区') && chatMenu.includes('>自动<') && chatMenu.includes('>始终加入<') && chatMenu.includes('>移出<') && chatMenu.includes('移动到对话文件夹') && chatMenu.includes('>归档<'));
  assert.ok(chatMenu.includes('context-submenu-popup') && chatMenu.includes('data-menu-action="recent-auto"') && chatMenu.includes('data-menu-action="recent-include"') && chatMenu.includes('data-menu-action="recent-exclude"'));
  const recentPanelMarkup = projectRecentPanel();
  assert.ok(recentPanelMarkup.includes('data-action="open-recent-rules"'), 'activity rules have a toolbar button');
  assert.ok(recentRulesDialogMarkup().includes('role="tablist"') && recentRulesDialogMarkup().includes('data-rule-tab="include"') && recentRulesDialogMarkup().includes('data-rule-tab="exclude"'), 'activity rules dialog has include and exclude tabs');
  assert.ok(!chatMenu.includes('在 Codex 打开') && !chatMenu.includes('data-menu-action="toggle-chat-star"') && !chatMenu.includes('复制 ID'), 'conversation menus only keep shared actions');
  const projectMenu = itemMenu(null, project, '');
  assert.ok(projectMenu.includes('data-menu-action="new"') && projectMenu.includes('项目文件夹') && projectMenu.includes('打开路径') && projectMenu.includes('data-menu-action="directory"'), 'project menu keeps folder actions separate');
  assert.ok(!projectMenu.includes('#i-folder-open'),'P project open path has no icon');
  assert.ok(!projectMenu.includes('data-menu-action="toggle-project-star"') && projectMenu.indexOf('data-menu-action="codex-project-pin"')<projectMenu.indexOf('data-menu-action="new"'), 'project menu starts with Pin and New chat');
  assert.ok(itemMenu(null,{...project,codexPinned:true},'').includes('取消置顶'),'pinned project offers unpin');
  assert.ok(!chatMenu.includes('打开文件夹')&&!chatMenu.includes('data-menu-action="directory"')&&!chatMenu.includes('所属项目'),'chat context menu omits project locator and directory');
  assert.ok(chatMenu.indexOf('新建对话文件夹')<chatMenu.indexOf('移动到对话文件夹')&&chatMenu.indexOf('移动到对话文件夹')<chatMenu.indexOf('动态区'),'chat menu begins with new folder, move folder, activity');
  assert.ok(!itemMenu(null, {...project,synthetic:true,pathValid:false}, '').includes('打开文件夹'));
  codexMcpEnabled = true;
  const archivedMenu = itemMenu({...example,sourceArchived:true}, project, '');
  assert.ok(!archivedMenu.includes('data-codexaction="delete"')&&!archivedMenu.includes('move-project')&&!archivedMenu.includes('codex-project'),'archived menu preserves its original two-action scope');
  assert.ok(archivedMenu.includes('data-menu-action="chat-preview"'));
  assert.ok(!archivedMenu.includes('在 Codex 打开'));
  assert.ok(archivedMenu.includes('data-codexaction="archive"') && archivedMenu.includes('恢复对话'), 'archived chats offer restore through the archive MCP action');
  assert.ok(!archivedMenu.includes('data-codexaction="rename"'), 'archived rename stays absent until restored');
  assert.ok(!archivedMenu.includes('data-codexaction="pin"'));
  const projectMarkup = projectRow(project, 0);
  assert.ok(!projectMarkup.includes('row-status'), 'single-select has no leading status cell');
  assert.ok(!projectMarkup.includes('chat-status-bar') && !projectMarkup.includes('toggle-project-box') && projectMarkup.includes('project-icon'), 'separate project rows show original icon without a disclosure slot');
  assert.ok(/special-project[^>]*style="--depth:0"/.test(projectTree()), 'unprojected chats sit at the first folder indent');
  const uncat = projects.find(item => item.synthetic);
  const previousProjectId = state.projectId;
  state.projectId = uncat.id;
  assert.ok(projectRow(uncat, 0).includes('special-project') && projectRow(uncat, 0).includes(' selected') && projectRow(uncat, 0).includes('aria-selected="true"'), 'selected 无项目对话 is highlighted');
  assert.ok(!newChatButton().includes('disabled') && newChatButton().includes('在 Codex 新建无项目对话'), 'selected 无项目对话 creates a projectless chat');
  assert.ok(itemMenu(null, uncat, '').includes('在 Codex 新建无项目对话') && itemMenu(null, uncat, '').includes('data-menu-action="new"'));
  state.projectId = previousProjectId;
  assert.ok(projectMarkup.includes('project-status-end'));
  assert.ok(renderProjectPane().includes('data-resize="project-structure"'));
  assert.ok(renderProjectPane().includes('<strong>Chats</strong>'));
  assert.ok(renderProjectPane().includes('data-day-scope="global"') && renderProjectPane().includes('#i-calendar'));
  assert.ok(renderProjectPane().includes('<strong>Projects</strong>'));
  assert.ok(!renderProjectPane().includes('data-action="cycle-project-name-sort"') && !renderProjectPane().includes('data-action="cycle-name-sort"'), 'structural name-sort controls are hidden');
  const alpha = {id:'alpha',name:'Zed',order:0}, beta = {id:'beta',name:'Ace',order:1};
  assert.deepEqual(sortProjects([alpha,beta]).map(item => item.id), ['alpha','beta']);
  state.projectNameSort = 'asc';
  assert.deepEqual(sortProjects([alpha,beta]).map(item => item.id), ['alpha','beta'], 'legacy Projects ascending preference is ignored');
  state.projectNameSort = 'desc';
  assert.deepEqual(sortProjects([alpha,beta]).map(item => item.id), ['alpha','beta'], 'legacy Projects descending preference is ignored');
  state.nameSort = 'asc';
  assert.deepEqual(sortProjects([alpha,beta]).map(item => item.id), ['alpha','beta'], 'chat name sort does not change Projects order');
  state.projectNameSort = 'asc';
  assert.deepEqual(sortFolderEntries([['Zeta',{}],['Alpha',{}]]).map(item => item[0]), ['Alpha','Zeta']);
  state.projectNameSort = 'off';
  state.nameSort = 'off';
  assert.ok(!renderProjectPane().includes('class="view-head scope-head"'),'folder controls live in the View headers');
  assert.ok(!renderProjectPane().includes('<span class="pane-title">' + project.name + '</span>'));
  state.allChatsOpen=true;const chatsPaneMarkup = renderChatPane();state.allChatsOpen=false;
  assert.ok(!chatsPaneMarkup.includes('data-action="toggle-chats-timeline"'), 'Chats no longer exposes a lower Timeline toggle');
  assert.ok(!chatsPaneMarkup.includes('data-action="toggle-chats-archive"'));
  assert.ok(!chatsPaneMarkup.includes('data-action="toggle-search" data-search-scope="chat"'),'all chats uses the one titlebar search entry');
  const projectChatsPaneMarkup = renderProjectPane();
  assert.ok(projectChatsPaneMarkup.includes('data-action="toggle-project-archive"') && !projectChatsPaneMarkup.includes('data-search-scope="project-chat"'), 'project archive control is on the project row; search is unified');
  state.allChatsOpen=true;
  const allChatsToolbar=projectRecentPanel().split('class="scroll project-recent-list"')[0];
  assert.ok(!allChatsToolbar.includes('recent-archive-button')&&!allChatsToolbar.includes('data-action="new-chat"'),'all-chats toolbar omits archive and new-chat actions');
  assert.ok(renderProjectPane().includes('title="显示归档对话 (')&&renderProjectPane().includes('archive-chat-count'), 'project archive toggle includes the count in its explicit label');
  state.tab = 'timeline';
  state.chatsLowerPanel = 'timeline';
  assert.ok(!renderChatPane().includes('timeline-view-block'));
  state.allChatsOpen=true;
  assert.ok(renderChatPane().includes('project-recent-panel')&&!renderChatPane().includes('global-dynamic')&&renderChatPane().includes('data-day-scope="global"'));
  state.allChatsOpen=false;
  state.allChatsOpen=false;
  assert.ok(!renderTitlebar().includes('data-tab="timeline"'));
  syncLiveTimers();
  assert.ok(intervals.some(timer => timer.milliseconds === 600 && timer.callback === updateWorkingFrame));
  for (let frame = 0; frame < 8; frame++) {
    updateWorkingFrame(frame * 600);
    assert.equal(document.documentElement.dataset.workingFrame, String(frame % 3));
  }
  assert.equal((workingIndicator('spine-node', chat).match(/class="working-frame"/g) || []).length, 3);
  assert.ok(renderTitlebar().includes('data-action="app-menu"')&&!renderTitlebar().includes('data-action="toggle-settings"'));
  assert.ok(renderTitlebar().includes('data-action="toggle-window-pin"'));
  assert.ok(/window-mode-button[^>]*data-tip="/.test(renderTitlebar()) && !/window-mode-button[^>]*title=/.test(renderTitlebar()), 'window mode uses a stable custom tip');
  assert.ok(!preferenceFields.includes('windowMode') && !preferenceFields.includes('theme') && !preferenceFields.includes('singlePaneWidth') && !preferenceFields.includes('showDateBars'), 'native preferences exclude stable settings owned by settings.toml');
  assert.ok(browserPreferenceFields.includes('windowMode') && browserPreferenceFields.includes('singlePaneWidth') && browserPreferenceFields.includes('showDateBars') && browserPreferenceFields.includes('previewEnabled'), 'browser-only mode keeps a local fallback');
  for (const [mode,iconName] of [['normal','pin-off'],['codex','pane'],['global','pin']]) {
    state.windowMode = mode;
    const modeButton = renderTitlebar().match(/data-action="toggle-window-pin"[\\s\\S]*?<\\/button>/)[0];
    assert.ok(modeButton.includes('#i-' + iconName), mode + ' window mode has its own icon');
  }
  state.windowMode = 'codex';
  assert.ok(!renderTitlebar().includes('theme-control'));
  assert.ok(!renderTitlebar().includes('toggle-codex-mcp') && !renderTitlebar().includes('toggle-language'));
  const settings = renderSettingsPane();
  assert.ok(settings.includes('data-action="set-language"') && settings.includes('data-action="set-theme"') && settings.includes('data-theme="system"') && !settings.includes('data-input="theme-family"'));
  assert.match(settings,/<input[^>]*min="1"[^>]*max="10"[^>]*data-input="quota-refresh-minutes"[^>]*value="3"/,'quota polling defaults to three minutes and allows one to ten');
  assert.ok(!renderStatusbar().includes('data-action="refresh-quota"'),'status bar has no manual quota refresh button');
  assert.ok(settings.includes('data-theme="light"') && settings.includes('data-theme="dark"'),'both appearance modes stay available');
  assert.ok(settings.includes('data-action="nudge-font"') && settings.includes('data-action="toggle-codex-mcp"'));
  assert.ok(renderTitlebar().includes('data-window-action="minimize"'), 'titlebar keeps only the tray minimize control');
  assert.ok(settings.includes('data-action="toggle-conversation-preview"') && toolConfig().previewEnabled === true, 'settings persist the preview switch');
  for(const action of ['toggle-font-row-bold','toggle-conversation-preview','toggle-codex-mcp'])assert.equal((settings.match(new RegExp('data-action="'+action+'"','g'))||[]).length,1,'each visible boolean setting has one toggle');
  for(const action of ['toggle-date-bars','toggle-chat-models'])assert.ok(!settings.includes('data-action="'+action+'"'),'row display choices stay in their display menu');
  assert.ok(!settings.includes('toggle-recent-pinned')&&!settings.includes('导入将覆盖工具分组、排序和布局；不会修改 Codex 数据。'),'settings remove only the obsolete Pin-area control and import note');
  assert.ok(settings.includes('data-action="set-log-level"') && settings.includes('data-log-level="debug"'), 'settings expose diagnostic log levels');
  assert.ok(!settings.includes('data-action="set-close-pref"') && settings.includes('关闭窗口会最小化到托盘') && settings.includes('data-action="export-config"') && settings.includes('data-action="import-config"'));
  assert.ok(!renderProjectPane().includes('settings-workspace'));
  assert.ok(!renderProjectPane().includes('toggle-window-pin'));
  assert.ok(!renderChatPane().includes('timeline-view-block'),'all chats no longer renders a second legacy Timeline');
  const countFixture = {...project, count: 9876};
  assert.ok(!projectRow(countFixture, 0, false, false, false).includes('9876'));
  assert.ok(!projectRow(countFixture, 0).includes('9876'),'project rows show active chats, not the archived-inclusive backend aggregate');

  const timerChat = {...chat, working: true, executionStatus: 'inProgress', executionStartedAt: 250};
  updateWorkingClocks(1000);
  assert.equal(executionLabel(timerChat), '0s');
  updateWorkingFrame(1250);
  assert.ok(globalChatRow(timerChat,true).includes('0s'), 'repaint must reuse the clock, not advance its own seconds');
  updateWorkingClocks(2000);
  assert.equal(executionLabel(timerChat), '1s');
  updateWorkingFrame(2280);
  assert.equal(executionLabel(timerChat), '1s');
  updateWorkingClocks(3000);
  assert.equal(executionLabel(timerChat), '2s');
  assert.ok(timeouts.some(timer => timer.callback === tickExecutionClock && timer.milliseconds > 0 && timer.milliseconds <= 1000));
  const interruptedRow = globalChatRow({...timerChat,working:false,executionStatus:'interrupted'},true);
  assert.ok(!interruptedRow.includes('execution-bracket'), 'interrupted is an outcome in the tooltip, not an execution time');

  const projectPane = { clientHeight: 800, clientWidth: 252, getBoundingClientRect() {return {width:this.clientWidth};}, style: { setProperty(name, value) { this[name] = value; } } };
  const chatPane = { clientHeight: 800, clientWidth: 504, getBoundingClientRect() {return {width:this.clientWidth};}, style: { setProperty(name, value) { this[name] = value; } } };
  const layout = {clientWidth:760, style:{setProperty(name,value){this[name]=value;}}};
  document.querySelector = selector => ['.project-pane','.projects-workspace'].includes(selector) ? projectPane : ['.chat-pane','.chats-workspace'].includes(selector) ? chatPane : selector === '.layout' ? layout : null;
  const dispatch = (type, event) => handlers.get(type).forEach(callback => callback(event));
  document.getElementById('context-menu').hidden = false;
  dispatch('click',{target:{closest(){return null;}}});
  assert.equal(document.getElementById('context-menu').hidden,true,'clicking outside hides the context menu');
  for (const focused of [true, false]) {
    document.getElementById('context-menu').hidden = false;
    dispatch('native-window-focus', {payload:focused});
    assert.equal(document.getElementById('context-menu').hidden, !focused, 'all context menus close when the native window loses focus');
  }
  for (const type of ['project-structure', 'chats-lower']) {
    const handle = { dataset: {resize: type}, classList: {add() {}, remove() {}}, closest(selector) { return selector === '[data-resize]' ? this : null; } };
    const event = { target:handle, clientX: 0, clientY: 100, preventDefault() {} };
    state[PANEL_HEIGHT_KEYS[type]] = 220;
    dispatch('pointerdown', event);
    dispatch('pointermove', {...event, clientY: 180});
    assert.equal(state[PANEL_HEIGHT_KEYS[type]], type === 'project-structure' ? 300 : 140, type + ' supports pointer resizing');
    dispatch('pointercancel', event);
    assert.equal(resizeSession, null);
    dispatch('keydown', {...event, key: 'ArrowDown'});
    assert.equal(state[PANEL_HEIGHT_KEYS[type]], type === 'project-structure' ? 316 : 124);
    resizePanel(type, -1000);
    assert.equal(state[PANEL_HEIGHT_KEYS[type]], 31);
  }

  state.projectRecentHeight = 170; state.projectStructureHeight = 260;
  const sectionTotal = state.projectRecentHeight + state.projectStructureHeight;
  resizePanel('project-recent',190);
  assert.equal(state.projectRecentHeight + state.projectStructureHeight,sectionTotal,'middle header keeps the lower pane fixed');
  assert.equal(state.projectStructureHeight,240);
  {
    const saved = Object.fromEntries(Object.entries(state).map(([key,value])=>[key,value instanceof Set ? new Set(value) : value]));
    const expandedFolders = [...state.openFolders];
    const toggle = kind => dispatch('click',{target:{dataset:{action:'toggle-project-section',kind},closest(selector){return selector==='[data-action]'?this:null;}}});
    try {
      state.projectChatLayout='separate';state.projectsCollapsed = state.projectChatsCollapsed = false;
      state.projectArchiveOpen = true;
      const expanded = renderProjectPane();
      assert.ok(expanded.includes('data-action="toggle-project-section" data-kind="project"') && expanded.includes('data-action="toggle-project-section" data-kind="chat"'));
      const header=collapsedFolderSection('project');
      assert.equal((header.match(/<button/g)||[]).length,4,'collapsed Projects retains layout, archive, new chat and restore');
      assert.ok(!header.includes('data-resize')&&header.includes('href="#i-chevrons-up"')&&header.includes('title="恢复 Projects"'));
      assert.ok(projectSectionButton('chat').includes('关闭 Chats，在项目下展开'));
      toggle('project');
      assert.equal(state.projectsCollapsed,true);
      assert.equal(state.projectChatsCollapsed,false,'closing Projects keeps Chats open');
      let markup = renderProjectPane();
      assert.ok(markup.includes(collapsedFolderSection('project')) && !markup.includes('class="scroll tree"'));
      assert.ok(markup.includes('class="scroll project-chat-list"') && markup.includes('project-archive-panel'),'Chats and its archive stay visible');
      const stored = JSON.parse(localStorage.getItem(PREFERENCES_KEY));
      assert.equal(stored.projectsCollapsed,true);assert.equal(stored.projectChatsCollapsed,false);
      assert.equal(configurationDocument().layout.projectsCollapsed,true,'collapse flags are part of the existing layout export');
      assert.ok(validateConfiguration({version:1,data:{[PREFERENCES_KEY]:JSON.stringify({projectsCollapsed:true,projectChatsCollapsed:false})}}));
      assert.throws(()=>validateConfiguration({version:1,data:{[PREFERENCES_KEY]:JSON.stringify({projectsCollapsed:'true'})}}));
      toggle('chat');
      assert.equal(state.projectChatLayout,'inline');assert.equal(state.projectsCollapsed,false);assert.equal(state.projectChatsCollapsed,false);
      markup = renderProjectPane();
      assert.ok(!markup.includes('project-chat-structure')&&markup.includes('class="scroll tree"'),'Chats close switches to the visible tree without an empty Chats header');
      assert.ok(markup.includes('project-archive-panel')&&projectArchivesShown(state.projectId),'both layouts reuse the same archive view');
      toggle('project');
      assert.equal(state.projectsCollapsed,true);toggle('project');assert.equal(state.projectsCollapsed,false,'Projects restore remains available in tree mode');
      dispatch('click',{target:{dataset:{action:'toggle-project-chat-layout'},closest(selector){return selector==='[data-action]'?this:null;}}});
      assert.equal(state.projectChatLayout,'separate');assert.ok(renderProjectPane().includes('class="scroll project-chat-list"'),'switching back always restores Chats');
      assert.ok(expandedFolders.every(folder=>state.openFolders.has(folder)),'layout transitions keep unrelated expanded branches');
    } finally { Object.assign(state,saved); }
  }
`, context);
{
  const calls = [], confirmations = [], errors = [];
  let reloads = 0;
  const actionContext = vm.createContext({
    codexActionInFlight:false, codexActionChatId:'', nativeSourceSignature:'previous',
    codexActionUnavailable:() => '', t:text => text, render() {},
    showToast:(...args) => errors.push(args), showAppConfirm:options => confirmations.push(options),
    nativeInvoke:async (command, args) => calls.push({command, args}),
    loadNativeSnapshot:async () => { reloads++; },
  });
  vm.runInContext(vm.runInContext('runCodexChatAction.toString()', context), actionContext);
  await vm.runInContext("runCodexChatAction({id:'archived',sourceArchived:true}, 'archive')", actionContext);
  assert.equal(calls.length, 1, 'restore dispatches a native MCP action');
  assert.equal(calls[0].command, 'run_codex_action');
  assert.equal(calls[0].args.threadId, 'archived');
  assert.equal(calls[0].args.action, 'archive');
  assert.equal(calls[0].args.enabled, false, 'restore requests archived=false');
  assert.equal(confirmations.length, 0, 'restore does not ask to archive');
  assert.equal(reloads, 1, 'successful restore reloads the Codex source state');
  await vm.runInContext("runCodexChatAction({id:'active',sourceArchived:false,title:'Active'}, 'archive')", actionContext);
  assert.equal(calls.length, 2, 'archive dispatches immediately');
  assert.equal(confirmations.length, 0, 'archive does not ask for confirmation');
  assert.equal(calls[1].args.threadId, 'active');
  assert.equal(calls[1].args.enabled, true, 'archive requests archived=true');
  assert.equal(reloads, 2);
  assert.equal(actionContext.codexActionInFlight, false);
  assert.deepEqual(errors, []);
}
await vm.runInContext(`(async () => { await windowAction('minimize'); await windowAction('toggleMaximize'); assert.equal(state.windowMaximized,true); assert.ok(!renderTitlebar().includes('data-window-action="toggleMaximize"')); assert.ok(renderTitlebar().includes('class="window-titlebar" data-window-drag')); await windowAction('startDragging'); await windowAction('close'); await windowAction('invalid'); })()`, context);
await vm.runInContext(`(async () => {
  const first = projects[0], second = projects[1];
  const firstChat = chats[0];
  await handleMenuAction({dataset:{menuAction:'project-folder',id:first.id,ids:first.id + ',' + second.id,folder:'Moved'}});
  assert.equal(projectFolders(first).join(','),'Moved');
  assert.equal(projectFolders(second).join(','),'Moved');
  const recentState = {included:[...state.recentIncludedChatIds], excluded:[...state.recentExcludedChatIds]};
  await handleMenuAction({dataset:{menuAction:'recent-include',id:firstChat.id,ids:firstChat.id}});
  assert.ok(state.recentIncludedChatIds.has(firstChat.id) && !state.recentExcludedChatIds.has(firstChat.id));
  recentRulesTab = 'include';
  assert.ok(recentRulesDialogMarkup().includes(firstChat.title) && recentRulesDialogMarkup().includes('manual-include') && recentRulesDialogMarkup().includes('clear-recent-rule'), 'included chats appear in the rules dialog and can return to automatic');
  assert.match(itemMenu(firstChat, projects.find(item=>item.id===firstChat.projectId), ''), /data-menu-action="recent-include"[^>]*aria-checked="true"/);
  assert.equal(chatStatusBar(firstChat),projectTimeBar([firstChat]),'manual inclusion never overrides input-time colors');
  await handleMenuAction({dataset:{menuAction:'recent-auto',id:firstChat.id,ids:firstChat.id}});
  assert.ok(!state.recentIncludedChatIds.has(firstChat.id), 'automatic returns to time-based activity rules');
  await handleMenuAction({dataset:{menuAction:'recent-exclude',id:firstChat.id,ids:firstChat.id}});
  assert.ok(state.recentExcludedChatIds.has(firstChat.id) && !state.recentIncludedChatIds.has(firstChat.id));
  recentRulesTab = 'exclude';
  assert.ok(recentRulesDialogMarkup().includes(firstChat.title) && recentRulesDialogMarkup().includes('manual-exclude'), 'excluded chats appear in the rules dialog');
  assert.match(itemMenu(firstChat, projects.find(item=>item.id===firstChat.projectId), ''), /data-menu-action="recent-exclude"[^>]*aria-checked="true"/);
  assert.ok(!chatStatusBar(firstChat).includes('manual-exclude'),'manual exclusion never overrides input-time colors');
  await handleMenuAction({dataset:{menuAction:'recent-auto',id:firstChat.id,ids:firstChat.id}});
  assert.ok(!state.recentExcludedChatIds.has(firstChat.id), 'automatic clears the exclude override');
  state.recentIncludedChatIds = new Set(recentState.included); state.recentExcludedChatIds = new Set(recentState.excluded);
})()`, context);
assert.deepEqual(windowCalls, ['minimize', 'toggleMaximize', 'startDragging', 'close']);
await vm.runInContext(`(async()=>{const previous=nativeInvoke,calls=[];nativeInvoke=async command=>calls.push(command);await windowAction('minimize');assert.deepEqual(calls,['minimize_to_tray'],'main minimize uses the existing tray command');nativeInvoke=previous;})()`,context);
await vm.runInContext(`(async () => {
  assert.ok(renderSettingsPane().includes('data-action="nudge-font"'));
  assert.ok(renderSettingsPane().includes('font-step'));
  assert.equal(toolConfig().fontTab, 15);
  assert.equal(toolConfig().fontPane, 13);
  assert.equal(toolConfig().fontRow, 11.5);
  for(const size of [14,16]){
    state.fontRow=size;applyFontSize();
    assert.equal(document.documentElement.style['--font-row'],size+'px','changing chat font updates the shared row font');
  }
  state.fontRow=11.5;applyFontSize();
  assert.equal(toolConfig().windowWidth, state.singlePaneWidth);
  assert.equal(toolConfig().logLevel, 'info');
  assert.equal(toolConfig().remoteDebuggingPort, 0, 'remote debugging is disabled by default');
  assert.equal(toolConfig().quotaRefreshMinutes,3,'the default quota update interval is three minutes');
  assert.ok(renderSettingsPane().includes('data-input="remote-debugging-port"'));
  state.singlePaneWidth = 252;
  assert.equal(toolConfig().windowWidth, 320, 'narrow window width is clamped before save');
  state.singlePaneWidth = 5120;
  assert.equal(toolConfig().windowWidth, 4000, 'ultrawide window width is clamped before save');
  state.fontTab = 7; state.fontPane = 21; state.fontRow = 11.25;
  assert.equal(toolConfig().fontTab, 8);
  assert.equal(toolConfig().fontPane, 20);
  assert.equal(toolConfig().fontRow, 11.5);
  state.fontTab = 15; state.fontPane = 13; state.fontRow = 11.5;
  state.singlePaneWidth = 840; state.windowHeight = 700; state.windowPhysicalX = 120; state.windowPhysicalY = 80; state.windowMaximized = false; windowRestoreDone = false;
  await restoreWindowGeometry();
  assert.equal(windowRestoreDone, true);
  assert.equal(state.windowHeight, 700);
  state.singlePaneWidth = 840;
  state.windowHeight = state.windowPhysicalX = state.windowPhysicalY = null;
  windowRestoreDone = true;
  state.windowMaximized = false;
  reportedGeometry.outer = {width:686,height:700};
  assert.equal((await windowGeometry()).width, 840, 'window geometry uses the content size');
  rememberWindowGeometry();
  await timeouts.at(-1).callback();
  assert.equal(state.singlePaneWidth, 840, 'window width follows the content size after native frame insets');
  assert.equal(state.windowPhysicalX, 120, 'first position is saved even without a resize');
  assert.equal(state.windowPhysicalY, 80);
  assert.equal(toolConfig().windowPhysicalX, 120);
  assert.ok(!('windowX' in toolConfig()) && !('windowY' in toolConfig()), 'legacy logical position is not written');
  reportedGeometry.monitors = [
    {position:{x:0,y:0},size:{width:3840,height:2160},scaleFactor:2},
    {position:{x:-3840,y:0},size:{width:3840,height:2160},scaleFactor:2}
  ];
  state.windowPhysicalX = -3744; state.windowPhysicalY = 186;
  await restoreWindowGeometry();
  assert.ok(windowCalls.includes('position:-3744,186'), 'negative coordinates restore onto the other physical display');
  assert.equal((await windowGeometry()).x, -3744, 'desktop position is not divided by the display DPI');
  assert.equal((await windowGeometry()).width, 840, 'logical content size is retained at 200%');
  state.windowPhysicalX = state.windowPhysicalY = null;
  rememberWindowGeometry();
  await timeouts.at(-1).callback();
  assert.equal(state.windowPhysicalX, -3744, 'saved position remains physical at 200%');
  reportedGeometry.monitors[1] = {position:{x:3840,y:-300},size:{width:2560,height:1440},scaleFactor:1.25};
  state.windowPhysicalX = 4000; state.windowPhysicalY = -200;
  state.singlePaneWidth = 900;
  await restoreWindowGeometry();
  assert.ok(windowCalls.includes('position:4000,-200'), 'right display and negative vertical offsets restore across mixed DPI');
  const mixedDpiGeometry = await windowGeometry();
  assert.equal(mixedDpiGeometry.width, 900);
  assert.equal(mixedDpiGeometry.x, 4000);
  const positionIndex = windowCalls.lastIndexOf('position:4000,-200');
  assert.ok(positionIndex < windowCalls.lastIndexOf('size:900'), 'move to the target DPI before applying logical size');
  reportedGeometry.monitors.pop();
  const beforeOffscreen = windowCalls.filter(call => call.startsWith('position:')).length;
  await restoreWindowGeometry();
  assert.equal(windowCalls.filter(call => call.startsWith('position:')).length, beforeOffscreen, 'disconnected monitor does not restore offscreen');
  reportedGeometry.monitors = [{position:{x:0,y:0},size:{width:1920,height:1080},scaleFactor:1}];
  reportedGeometry.scale = 1;
  state.singlePaneWidth = 720;
  reportedGeometry.outer = null;
})()`, context);
assert.ok(windowCalls.includes('size:840'), 'restored width is applied through setSize');
assert.ok(windowCalls.includes('position:120,80'), 'restored position is applied through setPosition');
windowSize = {width:720,height:900};
windowPosition = {x:0,y:0};
assert.ok(!html.includes('@keyframes working-frame'));
assert.ok(!html.includes('.working-frame:last-child'));
assert.match(html, /\.chat-work-cell\.time-only, \.chat-work-cell\.date-cell\s*\{ grid-template-rows:30px;/, 'single date labels have no empty second row');
assert.ok(!/\.execution-time\s*\{[^}]*width:/.test(html));
assert.match(html,/\.context-menu\s*\{[^}]*overflow:\s*auto/);
assert.match(html,/\.context-submenu-popup\s*\{[^}]*position:fixed[^}]*overflow:auto/);
assert.match(html,/\.context-menu\s*\{[^}]*min-width:\s*0/);
assert.match(html,/\.project-structure \.project-row \.row-name \{ font-size:var\(--font-row\); font-weight:400/);
assert.match(html,/\.folder-row, \.chat-folder-head\s*\{[^}]*font-size:var\(--font-row\)/);
assert.match(html,/\.folder-view-label \{[^}]*height:var\(--pane-height\)/);
assert.match(html,/\.folder-view-label \{[^}]*font-size:var\(--font-pane\)/);
assert.match(html,/--tab-height: calc\(var\(--font-tab\) \+ 22px\)/);
assert.match(html,/--pane-height: calc\(var\(--font-pane\) \+ 19px\)/);
assert.match(html,/--row-height: max\(30px, calc\(var\(--font-row\) \+ 18\.5px\)\)/);
assert.match(html,/\.project-structure \.project-row\.special-project \.row-name[^}]*font-weight:700/);
assert.match(html,/\.tree-row\.special-project\.selected/);
assert.match(html,/\.global-chat-project\s*\{[^}]*font-weight:\s*700/);
assert.match(html,/\.global-chat-project\s*\{[^}]*font-size:\s*calc\(var\(--font-row\) - 1px\)/, 'dynamic project labels follow chat text size minus one pixel');
assert.match(html,/\.global-chat-project\.project-link\s*\{[^}]*font-weight:\s*700/);
assert.match(html,/\.chat-project\s*\{[^}]*font-weight:\s*700/);
assert.match(html,/\.project-icon-tip\s*\{[^}]*position:relative/);
assert.match(html,/\.project-icon-tip::before, \.diagnostic-icon::before\s*\{[^}]*white-space:pre-line/);
assert.match(html,/\.project-icon-tip::before, \.diagnostic-icon::before\s*\{[^}]*width:max-content/);
assert.match(html,/\.project-icon-tip::before, \.diagnostic-icon::before\s*\{[^}]*[;\s]max-width:min\(440px,calc\(100vw - 24px\)\)/);
assert.match(html,/\.tree\s*\{[^}]*overflow-x:\s*auto;[^}]*overflow-y:\s*auto;/, 'Projects tree keeps horizontal scrolling only for real overflow');
assert.match(html,/\.row-label\s*\{[^}]*min-width:\s*0;[^}]*overflow:\s*hidden;/, 'Project rows do not create incidental horizontal overflow');
assert.ok(!/\.global-chat-project\s*\{[^}]*border:/.test(html));
assert.match(html, /\.toast\s*\{[^}]*width:\s*fit-content[^}]*max-width:/s);
vm.runInContext(`
  const quotaNow = new Date(2026, 7, 31, 12, 0).getTime();
  const quotaReset = new Date(2026, 8, 1, 13, 23).getTime();
  const quotaWeek = {used_percent:17, window_minutes:10080, resets_at:quotaReset / 1000};
  state.rateLimits = {primary:{used_percent:9,window_minutes:300,resets_at:quotaReset / 1000},secondary:quotaWeek,observed_at:quotaNow};
  state.resetCards = [];
  assert.ok(quotaMarkup(quotaNow).includes('aria-label="5h: 91%"'));
  assert.ok(quotaMarkup(quotaNow).includes('>91%<'));
  assert.ok(quotaMarkup(quotaNow).includes('quota-rings dual')&&quotaMarkup(quotaNow).includes('>83%<'),'both quota windows remain visible as two rings');
  state.rateLimits.secondary={...quotaWeek,used_percent:80};
  assert.ok(quotaMarkup(quotaNow).includes('quota-percent medium')&&quotaMarkup(quotaNow).includes('W:  20%'),'each percentage uses its own ring color');
  state.rateLimits.secondary={...quotaWeek,used_percent:79.9};
  assert.ok(quotaMarkup(quotaNow).includes('>20%<'),'weekly quota is not hidden above the old threshold');
  state.rateLimits.secondary=quotaWeek;
  assert.ok(quotaMarkup(quotaNow).includes('2026-09-01 13:23 (-1d1h)'), 'exact reset and day/hour countdown are both in tips');
  assert.ok(quotaMarkup(quotaNow).includes(String.fromCharCode(10,10))&&!quotaMarkup(quotaNow).includes('点击查看额度与消耗'),'quota tooltip separates reset-card details without the footer');
  assert.equal((quotaMarkup(quotaNow).match(/title="/g) || []).length,1,'all quota windows and cards share one tooltip');
  assert.ok(!quotaMarkup(quotaNow).includes('quota-reset-time'), 'the 5h reset time is available in the tooltip');
  assert.equal(quotaCountdown(quotaNow+342*60000,quotaNow),'5h42m');
  assert.equal(quotaCountdown(quotaNow+24*3600000,quotaNow),'24h0m');
  assert.equal(quotaCountdown(quotaNow+24*3600000+1,quotaNow),'1d0h');
  assert.equal(quotaCountdown(quotaNow+26*3600000,quotaNow),'1d2h');
  assert.equal(quotaCountdown(quotaNow+48*3600000-1,quotaNow),'1d23h','day/hour display does not round up to the next day');
  assert.equal(quotaCountdown(quotaNow+48*3600000,quotaNow),'2d0h');
  assert.equal(quotaCountdown(quotaNow-60000,quotaNow),'0h0m');
  assert.ok(quotaMarkup(quotaReset).includes('--%'), 'expired snapshots must not invent a reset');
  state.rateLimits = {primary:quotaWeek, secondary:null, observed_at:quotaNow, plan_type:'pro'};
  assert.ok(!quotaMarkup(quotaNow).includes('>5h<'));
  assert.ok(!quotaMarkup(quotaNow).includes('>W<'),'a lone weekly window has no W label');
  assert.ok(!quotaMarkup(quotaNow).includes('quota-reset-time'), 'weekly reset remains in tips only');
  const quotaDay = 86400000;
  const visibleQuota = markup => markup.replace(/<[^>]*>/g,'');
  for (const [days,extra,tone] of [[8,0,''],[7,1,''],[7,0,'warning'],[3,1,'warning'],[3,0,'urgent'],[1,0,'urgent']]) {
    state.resetCards = [
      {id:'near',status:'available',expiresAt:quotaNow+days*quotaDay+extra},
      {id:'later',status:'available',expiresAt:quotaNow+30*quotaDay}
    ];
    const markup = quotaMarkup(quotaNow);
    assert.ok(visibleQuota(markup).endsWith('|2'),'expiry boundary '+days+'d + '+extra+'ms');
    assert.ok(markup.includes('class="quota-card-number '+tone+'">2</span>'),'only the number receives the expiry color');
    assert.ok(!markup.includes('quota-card-alert')&&!/[⚠❗]/.test(visibleQuota(markup)),'expiry does not add a separate icon');
    assert.equal((markup.match(/title="/g)||[]).length,1,'card count and alert have no separate tooltips');
    assert.ok(!visibleQuota(markup).includes('重置卡'));
    assert.ok(markup.includes('重置卡：2 张') && markup.includes('到期：'));
  }
  state.resetCards = [
    {id:'seven',status:'available',expiresAt:quotaNow+7*quotaDay},
    {id:'three',status:'available',expiresAt:quotaNow+3*quotaDay}
  ];
  assert.ok(quotaMarkup(quotaNow).includes('class="quota-card-number urgent">2</span>'),'the nearest expiry gives urgent priority');
  state.resetCards = [{id:'used-a',status:'used',expiresAt:quotaNow+quotaDay},{id:'used-b',status:'used',expiresAt:quotaNow+quotaDay}];
  assert.ok(visibleQuota(quotaMarkup(quotaNow)).endsWith('|0'),'zero cards remain visible without a warning');
  state.resetCards = [
    {id:'unknown',status:'available',expiresAt:null},
    {id:'expired',status:'expired',expiresAt:quotaNow},
    {id:'used',status:'used',expiresAt:quotaNow+quotaDay},
    {id:'future',status:'available',expiresAt:quotaNow+8*quotaDay}
  ];
  assert.ok(visibleQuota(quotaMarkup(quotaNow)).endsWith('|2'),'unknown, expired and used cards do not trigger guessed alerts');
  assert.ok(quotaMarkup(quotaNow).includes('到期时间未知'));
  state.resetCards = null;
  assert.ok(visibleQuota(quotaMarkup(quotaNow)).endsWith('|—'));
  assert.ok(quotaMarkup(quotaNow).includes('重置卡：未知'));
  state.resetCards = [{id:'three',status:'available',expiresAt:quotaNow+3*quotaDay+1}];
  assert.ok(quotaMarkup(quotaNow+1).includes('class="quota-card-number urgent">1</span>'),'existing clock refresh can cross the urgency boundary');
  state.rateLimits.primary = {used_percent:9,window_minutes:300,resets_at:quotaReset/1000};
  state.rateLimits.secondary = quotaWeek;
  assert.ok(!quotaMarkup(quotaNow).includes('>5h<') && !quotaMarkup(quotaNow).includes('>W<'),'suppressed 5h quota does not leave a W label');
  state.rateLimits.plan_type = 'plus';
  assert.ok(quotaMarkup(quotaNow).includes('aria-label="5h: 91%"') && quotaMarkup(quotaNow).includes('aria-label="W: 83%"'));
  assert.ok(quotaMarkup(quotaNow).includes('class="quota-card-number warning">1</span>'));
  assert.ok(quotaMarkup(quotaNow).includes('5h: 91%') && quotaMarkup(quotaNow).includes('W:  83%'),'tooltip retains weekly quota when the status bar hides it');
  state.resetCards = null;
  assert.ok(visibleQuota(quotaMarkup(quotaNow)).endsWith('|—'),'missing card metadata is not invented as zero');
  state.rateLimits = null;
  assert.equal(quotaMarkup(quotaNow), '');
  let issueChat = nativeChat({...fixture,working:false,executionStatus:'failed',codexUnread:true,diagnostic:{kind:'quota',severity:'error',message:'limit <b> & "reason"',at:600,source:'rollout',resetsAt:quotaReset / 1000}},0,null);
  assert.equal(issueChat.error,true);
  for (const [kind, [,expectedIcon]] of Object.entries(DIAGNOSTICS)) {
    issueChat.diagnostic.kind = kind;
    for (const row of [chatRow(issueChat),globalChatRow(issueChat,true)]) {
      assert.ok(row.includes('#i-' + expectedIcon), kind);
      assert.ok(row.includes('data-diagnostic-chat="fixture"'));
      assert.ok(row.includes('data-diagnostic-chat="fixture"'));
      const iconMarkup = diagnosticIcon('spine-node',issueChat);
      assert.ok(!iconMarkup.includes('title='), 'error tooltip belongs to the whole row, not the icon');
    }
  }
  issueChat = nativeChat({...fixture,diagnostic:{kind:'noResponse',severity:'warning',message:'未观察到活动',at:121000,source:'activity-watch'}},0,null);
  assert.equal(issueChat.working,true,'warning must not falsify the source work state');
  assert.equal(issueChat.executionStatus,'inProgress');
  assert.equal(issueChat.errorSeen,false,'warnings cannot be hidden by an old read marker');
  assert.ok(diagnosticIcon('spine-node',issueChat).includes('warning'));
  issueChat.lastUserMessageAt = 1000;
  updateWorkingClocks(131000);
  assert.ok(diagnosticTooltip(issueChat).includes('已等待：130 秒'));
  issueChat = nativeChat(fixture,0,issueChat);
  assert.equal(issueChat.error,false,'recovery must clear warning even when the turn status did not change');
  assert.equal(chatRegion(issueChat),'working');
  const retryIssue = {...issueChat,diagnostic:{kind:'retry',severity:'warning',message:'stream disconnected',retry:2,maxRetries:5}};
  assert.ok(diagnosticTooltip(retryIssue).includes('重试：2 / 5'));
`, context);
vm.runInContext(`
  document.querySelector = () => null;
  const scope = 'global';
  const group = dynamic.create(scope, '自定义 <组>');
  dynamic.move(scope, example.id, group);
  const regionOrder=rows=>{syncRecentStatusOrder(rows);return [...rows].sort(recentStatusCompare);};
  {
    const now=Date.now(),saved={...state},observed=catalogObservedAt,known=[...catalogChatIds];
    state.recentCatalogThrough=now-1000;state.recentChatOrder=['A'];state.recentChatSort='status-asc';
    catalogObservedAt=null;catalogChatIds.clear();
    syncRecentCatalog([{id:'old-late',createdAt:now-20000},{id:'A',createdAt:now-2000},{id:'B',createdAt:now-500}],new Map(),now);
    assert.deepEqual(state.recentChatOrder,['B','A'],'a verified offline birth goes before the saved chat, leaving the late old record alone');
    assert.equal(JSON.parse(localStorage.getItem(PREFERENCES_KEY)).recentCatalogThrough,now);
    Object.assign(state,saved);catalogObservedAt=observed;catalogChatIds.clear();for(const id of known)catalogChatIds.add(id);
    const a={id:'batch-a',working:true,executionStartedAt:100,activitySynced:true};
    const b={id:'batch-b',working:true,executionStartedAt:200,activitySynced:true};
    const ids=items=>regionOrder(items).map(chat=>chat.id);
    for(const order of [[a,b],[b,a]]){
      recentStatusOrder.clear();regionOrder(order.map(chat=>({...chat,working:false,activitySynced:false})));
      assert.deepEqual(ids(order),[b.id,a.id],'same refresh sorts by event time regardless of source order');
      recentStatusOrder.clear();regionOrder([{...a,working:false,activitySynced:false},b]);
      assert.deepEqual(ids(order),[b.id,a.id],'cold first and late batches converge with a full result');
      recentStatusOrder.clear();regionOrder(order.map(chat=>({...chat,waitingForInput:true,waitingForInputAt:300,timelineAt:300})));
      const answered=order.map(chat=>({...chat,timelineAt:chat.id===a.id?500:400}));
      assert.deepEqual(ids(answered),[a.id,b.id],'two resumed rows use their answer times, regardless of batch order');
    }
    recentStatusOrder.clear();regionOrder([a,b]);
    assert.deepEqual(ids([{...a,executionStartedAt:900},b]),[b.id,a.id],'same-tier progress does not change its position');
    const error=(chat,at)=>({...chat,working:false,timelineAt:500,diagnostic:{severity:'error',kind:'other',at}});
    const oldError=error(a,350),otherError=error(b,400);
    recentStatusOrder.clear();regionOrder([{...oldError,waitingForInput:true,waitingForInputAt:300},otherError]);
    assert.deepEqual(ids([oldError,otherError]),[a.id,b.id],'unmasking an already observed error without a new source timestamp uses the observed transition');
    const oldRaw={id:'stale-work',activitySynced:true,turnId:'old',executionStartedAt:10,lastActivityAt:100,activityAt:100,working:true};
    const newer=nativeChat({...oldRaw,turnId:'new',executionStartedAt:200,lastActivityAt:250,activityAt:250,working:false},0);
    const stale=nativeChat(oldRaw,0,newer);
    assert.equal(stale.turnId,'new');assert.equal(stale.working,false,'late older turns cannot overwrite newer status');
    const fixed=['2026-12-01','2026-12-03'];
    assert.ok(chatWithinDays({timelineAt:new Date(2026,11,1).getTime()},fixed,0)&&chatWithinDays({timelineAt:new Date(2026,11,3,23).getTime()},fixed,0));
    assert.ok(!chatWithinDays({timelineAt:new Date(2026,11,4).getTime()},fixed,0));
    const config={version:1,data:{[PREFERENCES_KEY]:JSON.stringify({chatDays:fixed,pinnedChatDays:0,recentProjectDays:{p:fixed}})}};
    assert.doesNotThrow(()=>validateConfiguration(config));
    assert.doesNotThrow(()=>validateConfiguration({version:1,data:{[PREFERENCES_KEY]:JSON.stringify({chatDays:fixed,pinnedChatDays:null})}}));
    assert.throws(()=>validateConfiguration({version:1,data:{[PREFERENCES_KEY]:JSON.stringify({chatDays:['2026-02-30','2026-03-03']})}}));
  }
  const dynamicChat = {...example, title:'工作中 <对话>', working:false, executionMs:12000, executionStatus:'completed', codexPinned:false};
  const starredProject = {...projects[0], id:'starred-project', codexPinned:false};
  const pinnedProject = {...projects[1], id:'pinned-project', codexPinned:true};
  assert.deepEqual(pinFirst([starredProject, pinnedProject], project => project.codexPinned).map(project => project.id), ['pinned-project', 'starred-project'], 'project PIN rows stay above STAR rows');
  const starredChat = {...dynamicChat, id:'starred-chat', codexPinned:false};
  const pinnedChat = {...dynamicChat, id:'pinned-chat', codexPinned:true};
  assert.deepEqual(pinFirst([starredChat, pinnedChat], chatPinned).map(chat => chat.id), ['pinned-chat', 'starred-chat'], 'chat PIN rows stay above STAR rows');
  state.recentProjectMode='flat';
  const dynamicRow = globalChatRow(dynamicChat,true);
  assert.ok(!dynamicRow.includes('execution-bracket'));
  assert.ok(!dynamicRow.includes('timeline-row-time'));
  assert.ok(!dynamicRow.includes('dynamic-pin'));
  assert.ok(!dynamicRow.includes('codex-action-pin'), 'ordinary global rows omit the Pin button');
  assert.ok(!dynamicRow.includes('#i-chat'), 'active rows omit the conversation icon');
  assert.ok(!dynamicRow.includes('global-chat-project">['));
  assert.ok(dynamicRow.includes('global-chat-project project-link') && dynamicRow.includes('data-action="select-project"'), 'dynamic project names locate the project');
  const recentRow = globalChatRow(dynamicChat,true);
  assert.ok(recentRow.includes('global-chat-project project-link') && recentRow.includes('data-action="select-project"'), 'recent project names locate the project');
  assert.ok(recentRow.includes('global-chat-row without-type'), '3 Days rows use the no-icon grid variant');
  assert.ok(!recentRow.includes('chat-type-button'), '3 Days rows omit the conversation icon');
  const projectlessRow = globalChatRow({...dynamicChat,id:'projectless',projectId:'uncat'},true);
  assert.ok(projectlessRow.includes('global-chat-project project-link') && projectlessRow.includes('data-id="uncat"'), 'projectless chats can locate 无项目对话');
  const projectAction = {dataset:{action:'select-project',id:dynamicChat.projectId},closest(selector){return selector === '[data-action]' ? this : null;}};
  state.projectRecentLinked = false;
  state.selectedChatId = dynamicChat.id;
  state.selectedChatFolder = 'Work';
  state.projectQuery = 'old';
  state.projectChatQuery = 'old';
  state.tab = 'timeline';
  dispatch('click',{target:projectAction,ctrlKey:false,metaKey:false,shiftKey:false,preventDefault(){}});
  assert.equal(state.tab,'project');
  assert.equal(state.projectId,dynamicChat.projectId);
  assert.equal(state.selectedChatId,'', 'locating a project does not open its chat');
  assert.equal(state.projectRecentLinked,false, 'one-time project locating does not persist folder linkage');
  assert.equal(state.projectQuery,'');
  assert.equal(state.projectChatQuery,'');
  const projectlessAction = {dataset:{action:'select-project',id:'uncat'},closest(selector){return selector === '[data-action]' ? this : null;}};
  state.tab = 'timeline';
  state.selectedChatId = 'projectless';
  dispatch('click',{target:projectlessAction,ctrlKey:false,metaKey:false,shiftKey:false,preventDefault(){}});
  assert.equal(state.tab,'project');
  assert.equal(state.projectId,'uncat');
  assert.equal(state.selectedChatId,'', 'projectless locating does not open the chat');
  state.projectId = 'stock';
  assert.ok(dynamicRow.includes('chat-status-bar'),'main dynamic rows restore decorative date stripes');
  assert.ok(dynamicRow.includes('data-action="open-conversation-preview"'));
  assert.ok(dynamicRow.indexOf('chat-work-cell') > dynamicRow.indexOf('chat-title-line')&&dynamicRow.indexOf('chat-work-cell') > dynamicRow.indexOf('global-chat-project'),'legacy project column remains ahead of the conversation and status comes last');
  assert.ok(dynamicRow.indexOf('chat-work-time') > dynamicRow.indexOf('chat-title'));
  assert.ok(dynamicRow.indexOf('global-chat-project') < dynamicRow.indexOf('chat-title'), 'project sits before the chat title');
  assert.ok(!dynamicRow.includes('data-codexaction="archive"'), 'active global rows omit the archive button');
  const globalArchivedRow = globalChatRow({...dynamicChat,sourceArchived:true});
  assert.ok(globalArchivedRow.includes('#i-restore') && globalArchivedRow.includes('data-codexaction="archive"'), 'global archived rows retain restore');
  assert.ok(dynamicRow.indexOf('chat-title') < dynamicRow.indexOf('chat-preview-icon'));
  assert.ok(dynamicRow.lastIndexOf('chat-preview-icon') > dynamicRow.lastIndexOf('chat-actions'), 'preview sits at the far right');
  const pinnedRow = globalChatRow({...dynamicChat,codexPinned:true},true,true);
  assert.ok(!pinnedRow.includes('data-codexaction="archive"') && !pinnedRow.includes('codex-action-pin'));
  assert.ok(!pinnedRow.match(/chat-actions[\s\S]*codex-action-archive/), 'trailing archive icon is removed');
  assert.ok(!pinnedRow.includes('data-codexaction="rename"'));
  state.chatDays = 3;
  assert.ok(recentDaysButton('global').includes('#i-calendar')&&recentDaysButton('global').includes('<span>3</span>'));
  assert.ok(recentDaysButton('pinned').includes('<span>3</span>'));
  state.recentProjectDays={example:3,unlimited:0};
  state.chatDays=7;
  assert.equal(projectRecentDays('example'),3);
  assert.equal(projectRecentDays('unlimited'),0);
  assert.equal(projectRecentDays('followed'),7);
  assert.doesNotThrow(()=>validateConfiguration({version:1,data:{[PREFERENCES_KEY]:JSON.stringify({chatDays:0,pinnedChatDays:0,recentProjectDays:state.recentProjectDays})}}));
  assert.throws(()=>validateConfiguration({version:1,data:{[PREFERENCES_KEY]:JSON.stringify({recentProjectDays:{example:1.5}})}}));
  state.recentProjectDays={};state.chatDays=3;
  const read = {...dynamicChat,id:'read',manualOrder:0,working:false,codexUnread:false};
  const working = {...dynamicChat,id:'working',manualOrder:2,working:true,codexUnread:false};
  const unread = {...dynamicChat,id:'unread',manualOrder:3,working:false,codexUnread:true};
  const waiting = {...working,id:'waiting',waitingForInput:true};
  assert.deepEqual(activityOrder([{...waiting,lastUserMessageAt:10},{...read,lastUserMessageAt:30},{...unread,lastUserMessageAt:20}]).map(chat=>chat.id),['read','unread','waiting'],'structural rows sort by user-send time, independently of status');
  const sentA=nativeChat({id:'sent-a',lastUserMessageAt:100,activityAt:900,updatedAt:950},0),sentB=nativeChat({id:'sent-b',lastUserMessageAt:200,activityAt:300},1),missingA=nativeChat({id:'missing-a',updatedAt:9999,createdAt:8888},2),missingB=nativeChat({id:'missing-b',activityAt:10000},3);
  assert.equal(missingA.lastUserMessageAt,null);assert.equal(missingB.lastUserMessageAt,null);
  assert.deepEqual(activityOrder([missingB,sentA,missingA,sentB]).map(c=>c.id),['sent-b','sent-a','missing-a','missing-b'],'user-send time wins over later assistant activity, and missing evidence sorts last in stable order');
  sentA.lastUserMessageAt=250;assert.deepEqual(activityOrder([sentB,sentA]).map(c=>c.id),['sent-a','sent-b'],'A moves first only after its next actual user message');
  const tiedA=nativeChat({...sentA,lastUserMessageAt:250},9,sentA),tiedB=nativeChat({...sentB,lastUserMessageAt:250},0,sentB);
  assert.deepEqual(activityOrder([tiedB,tiedA]).map(c=>c.id),['sent-a','sent-b'],'equal user timestamps retain the known per-ID order even when a full snapshot arrives in another order');
  const activityToday=Date.now(),sentYesterday=new Date();sentYesterday.setDate(sentYesterday.getDate()-1);
  const finishedToday=nativeChat({id:'date-finished',lastUserMessageAt:sentYesterday.getTime(),activityAt:activityToday,working:false,codexUnread:false,executionStatus:'completed'},0);
  assert.ok(chatWorkCell(finishedToday,true).includes(new Date(activityToday).toTimeString().slice(0,5)),'a conversation completed today displays its local time even when the last user message was yesterday');
  const noEvidence=nativeChat({id:'date-unknown',updatedAt:activityToday,createdAt:activityToday},0);
  assert.equal(noEvidence.timelineAt,0,'file/database update timestamps do not manufacture conversation activity');
  const readOnly=nativeChat({...finishedToday,updatedAt:activityToday+3600000,codexUnread:true},0,finishedToday);
  const openedRead=nativeChat({...readOnly,updatedAt:activityToday+7200000,codexUnread:false},0,readOnly);
  assert.equal(openedRead.timelineAt,activityToday,'opening, read confirmation and synchronization never advance activity date');
  const realNow=Date.now,end=new Date(2026,11,4,16,42).getTime(),start=end-162_000;
  try {
    Date.now=()=>end+60_000;
    const finished={...readNow,turnId:'finished',turnStartedAt:start,turnEndedAt:end,executionMs:162_000,activityAt:end+30_000};
    const unreadCell=chatWorkCell({...finished,codexUnread:true},true),readCell=chatWorkCell(finished,true);
    assert.ok(unreadCell.includes('chat-work-status attention')&&unreadCell.includes('>2m42s</span>'));
    assert.ok(readCell.includes('>16:42</span>')&&!readCell.includes('chat-work-time')&&!readCell.includes('attention'));
    const errorCell=chatWorkCell({...finished,diagnostic:{kind:'other',severity:'error',message:'failure',at:end}},true);
    assert.ok(errorCell.includes('diagnostic-icon')&&errorCell.includes('>2m42s</span>'));
    for (const [day,label] of [[5,'1D'],[6,'2D'],[7,'3D'],[12,'8D']]) {
      Date.now=()=>new Date(2026,11,day,0,0,0).getTime();
      const previousDay=chatWorkCell(finished,true);
      assert.ok(previousDay.includes('>'+label+'</span>')&&!previousDay.includes('chat-work-time'));
    }
    const newStart=executionClockNow-7_000;
    const restarted=chatWorkCell({...finished,turnId:'next',turnStartedAt:newStart,turnEndedAt:null,executionStartedAt:newStart,executionStatus:'inProgress',executionMs:null,working:true},true);
    assert.ok(restarted.includes('working-indicator')&&restarted.includes('>7s</span>')&&!restarted.includes('2m42s'));
  } finally { Date.now=realNow; }
  const previouslyWrong={...finishedToday,lastActivityAt:activityToday+86400000,timelineAt:activityToday+86400000,dayOffset:0};
  const correctedDate=nativeChat({...finishedToday,lastActivityAt:sentYesterday.getTime()},0,previouslyWrong);
  assert.equal(correctedDate.timelineAt,sentYesterday.getTime(),'an authoritative corrected activity date replaces an already displayed later error');
  assert.equal(correctedDate.dayOffset,1,'correcting a cached date also restores the local day label');
  const silent=nativeChat({...openedRead,executionMs:86400000,generation:{asOf:activityToday+86400000}},0,openedRead);assert.equal(silent.timelineAt,activityToday,'silent waiting and elapsed-time snapshots do not create activity');
  const datePeer=nativeChat({id:'date-peer',lastUserMessageAt:activityToday-1000,lastActivityAt:activityToday-1000},1);
  const receivedLater=nativeChat({...finishedToday,lastActivityAt:activityToday+1000},0,finishedToday);
  assert.deepEqual(activityOrder([receivedLater,datePeer]).map(c=>c.id),['date-peer','date-finished'],'activity date can advance without changing P/C user-send order');
  const localMidnight=new Date(2026,10,29,0,0,0).getTime(),beforeMidnight=localMidnight-1000;
  assert.equal(activityDayOffset(beforeMidnight,localMidnight+1000),1,'local midnight changes the day after only two elapsed seconds');
  const savedDateChats=chats,savedCalendarDay=calendarDay;chats=[{...finishedToday,timelineAt:beforeMidnight,dayOffset:0}];calendarDay=localDayNumber(beforeMidnight);
  assert.equal(syncCalendarDate(localMidnight+1000),true);assert.equal(chats[0].dayOffset,1);assert.equal(chats[0].timelineAt,beforeMidnight,'silent midnight changes only the derived calendar day');chats=savedDateChats;calendarDay=savedCalendarDay;
  assert.deepEqual(regionOrder([read,working,unread,waiting]).map(chat=>chat.id),['waiting','unread','working','read'], 'awaiting reply is above completed unread and working');
  assert.ok(chatWorkCell(waiting,true).includes('title="待回答" aria-label="待回答">?</span>'), 'pending questions use a question mark and retain the awaiting-reply tooltip and accessible label');
  const pendingDone = nativeChat({...waiting,id:'pending-done',working:false,executionStatus:'completed',codexUnread:true},0);
  assert.equal(chatRegion(pendingDone),'waiting');
  const answeredDone = nativeChat({...pendingDone,waitingForInput:false},0,pendingDone);
  assert.equal(chatRegion(answeredDone),'unread', 'answering restores the completed unread state');
  const answeredWorking = nativeChat({...waiting,waitingForInput:false},0,waiting);
  assert.equal(chatRegion(answeredWorking),'working', 'answering restores an ongoing turn');
  assert.equal(activitySummary([waiting,pendingDone]).waiting,2);
  assert.equal(activitySummary([waiting,waiting]).waiting,1,'folder aggregates count each conversation once');
  assert.equal(activitySummary([waiting,pendingDone]).working,0, 'pending chats are not counted twice');
  assert.ok(folderActivityCounts(activitySummary([waiting]),1).includes('个对话待回答'));
  const waitingProject = {...projects.find(project=>project.id===dynamicChat.projectId)};
  const waitingRows = chats;
  chats = [waiting];
  assert.equal(projectRegion(waitingProject),'waiting');
  assert.ok(projectRow(waitingProject,0).includes('project-count-badge waiting-input'));
  chats = waitingRows;
  assert.deepEqual(regionOrder([read,working,unread]).map(chat=>chat.id),['unread','working','read']);
  const sameNameProjects = ['sort-p1','sort-p2'].map(id=>({...projects[1],id,name:'Same',folder:'',folders:[]}));
  projects.push(...sameNameProjects);
  const groupedRows = [
    {...read,id:'p1-z',title:'Zulu',projectId:'sort-p1'},
    {...waiting,id:'p2-a',title:'Alpha',projectId:'sort-p2'},
    {...working,id:'p1-a',title:'Alpha',projectId:'sort-p1'},
    {...read,id:'p2-z',title:'Zulu',projectId:'sort-p2'}
  ];
  {
    const savedState={...state}, savedChats=chats;
    const foldersBefore=JSON.stringify(projects.map(p=>[p.id,p.folder,p.folders,p.order]));
    chats=groupedRows.map(chat=>({...chat,timelineAt:Date.now(),sourceArchived:false,reasons:[]}));
    Object.assign(state,{recentProjectMode:'groups',recentProjectColumnVisible:false,recentProjectSort:'off',recentProjectOrder:[],recentChatSort:'custom',recentChatOrder:['p1-a','p1-z','p2-a','p2-z'],recentExcludedProjectIds:[],recentQuery:'',recentStatus:'all',chatDays:3});
    assert.equal(moveRecentProject('sort-p2','sort-p1','before'),true);
    assert.equal(state.recentProjectSort,'custom');
    assert.deepEqual(projectRecentChats().map(c=>c.id),['p2-a','p2-z','p1-a','p1-z'],'dragging moves the whole project, with N sorting within it');
    assert.deepEqual(state.recentProjectOrder.slice(0,2),['sort-p2','sort-p1']);
    assert.ok(projectRecentListMarkup().includes('data-recent-project="sort-p1" draggable="true"'),'project reorder entry is on the group heading');
    assert.ok(!globalChatRow(chats[0],true).includes('global-chat-project'),'group members omit repeated project labels');
    assert.ok(!globalChatRow(chats[0]).includes('data-recent-project='),'other chat lists keep their existing drag behavior');
    const source={dataset:{recentProject:'sort-p2'},classList:{add(){},remove(){}},closest(selector){return selector==='[data-recent-project]'?this:null;}};
    press={source,pointer:true,native:false,held:true};
    beginDrag({target:source});
    dispatch('dragstart',{target:source,dataTransfer:{setData(){}},preventDefault(){}});
    assert.equal(press.native,true);
    dispatch('pointercancel',{target:source});
    assert.equal(draggedRecentProject?.id,'sort-p2','pointercancel during native drag handoff must retain the project');
    dispatch('dragend',{target:source});
    assert.equal(draggedRecentProject,null);
    press={source,pointer:true,native:false,held:true};
    beginDrag({target:source});
    dispatch('pointercancel',{target:source});
    assert.equal(draggedRecentProject,null,'canceling a pointer-only drag still clears its state');
    timeouts.filter(timer=>timer.milliseconds===120).forEach(timer=>timer.callback());
    state.recentChatSort='custom';state.recentChatOrder=['p2-z','p2-a','p1-z','p1-a'];
    assert.deepEqual(projectRecentChats().map(c=>c.id),['p2-z','p2-a','p1-z','p1-a']);
    const manual=[...state.recentProjectOrder];
    for (const next of ['custom']) {
      dispatch('click',{target:{dataset:{action:'toggle-recent-project-sort'},closest(selector){return selector==='[data-action]'?this:null;}}});
      assert.equal(state.recentProjectSort,next);
      assert.deepEqual(state.recentProjectOrder,manual,'switching modes retains the manual order');
    }
    assert.equal(moveRecentProject('sort-p1','sort-p1','after'),false);
    state.recentExcludedProjectIds=['sort-p2'];
    assert.equal(moveRecentProject('sort-p2','sort-p1','before'),false,'filtered-out projects cannot be drag targets or sources');
    state.recentExcludedProjectIds=[];
    assert.equal(moveRecentProject('sort-p2','sort-p1','after'),true);
    assert.deepEqual(state.recentProjectOrder.slice(0,2),['sort-p1','sort-p2']);
    const persisted=JSON.parse(localStorage.getItem(PREFERENCES_KEY));
    assert.equal(persisted.recentProjectSort,'custom');
    assert.deepEqual(persisted.recentProjectOrder,state.recentProjectOrder);
    const exported={version:1,data:{[PREFERENCES_KEY]:JSON.stringify({recentProjectSort:'custom',recentProjectOrder:state.recentProjectOrder})}};
    assert.deepEqual(JSON.parse(validateConfiguration(exported)[PREFERENCES_KEY]).recentProjectOrder,state.recentProjectOrder);
    assert.throws(()=>validateConfiguration({version:1,data:{[PREFERENCES_KEY]:JSON.stringify({recentProjectOrder:{bad:true}})}}));
    for (const filter of [{recentProjectFilter:['sort-p1']},{recentExcludedProjectIds:['sort-p2']}]) {
      assert.deepEqual(JSON.parse(validateConfiguration({version:1,data:{[PREFERENCES_KEY]:JSON.stringify(filter)}})[PREFERENCES_KEY]),filter);
    }
    projects.push({id:'new-custom-project',name:'New'});
    syncRecentProjectOrder();
    assert.ok(!state.recentProjectOrder.includes('new-custom-project'),'a directory without dynamic candidates does not reserve a rank');
    projects.pop();
    assert.equal(JSON.stringify(projects.map(p=>[p.id,p.folder,p.folders,p.order])),foldersBefore,'dynamic project reordering does not edit the Projects tree');
    state.recentProjectMode='flat';state.recentProjectColumnVisible=true;state.recentProjectSort='off';state.recentChatSort='custom';state.recentChatOrder=[];
    const customRow=id=>({dataset:{chat:id,chatSortField:'recentChatSort'},classList:{add(){},remove(){}},getBoundingClientRect:()=>({top:100,bottom:130}),closest(selector){return selector==='[data-chat-sort-field]'||selector.includes('.chat-row')?this:null;}});
    const first=customRow('p1-z'),second=customRow('p2-a');
    assert.ok(globalChatRow(chats[0],true).includes('data-chat-sort-field="recentChatSort" draggable="true"'));
    assert.ok(beginDrag({target:first}));
    const drop={target:second,clientY:101,preventDefault(){}};
    assert.ok(updateDragHover(drop));
    void performDrop(drop);
    assert.deepEqual(projectRecentChats().slice(0,2).map(chat=>chat.id),['p1-z','p2-a']);
    assert.equal(draggedCustomChat,null);
    assert.deepEqual(JSON.parse(localStorage.getItem(PREFERENCES_KEY)).recentChatOrder,state.recentChatOrder);
    assert.notDeepEqual(state.recentChatOrder,state.dynamicChatOrder,'the two N controls keep independent order');
    suppressChatOpen=false;
    chats=savedChats;Object.assign(state,savedState);
  }
  projects.splice(-2);
  state.dynamicProjectSort = 'off';
  state.dynamicChatSort = 'status-asc';
  const olderRead = {...read,id:'older-read',openedAt:1000,lastUserMessageAt:9000,activityAt:9000};
  const clickedRead = {...read,id:'clicked-read',openedAt:2000,lastUserMessageAt:500,activityAt:500};
  assert.deepEqual(regionOrder([olderRead,clickedRead]).map(chat=>chat.id),['clicked-read','older-read'],'confirmed read times set startup order');
  const becameUnread = {...read,id:'became-unread',working:false,codexUnread:true,region:'unread',regionEnteredAt:3000};
  assert.deepEqual(regionOrder([clickedRead,becameUnread]).map(chat=>chat.id),['became-unread','clicked-read'],'a new unread status inserts at the top');
  const bootA = {...read,id:'boot-a',projectId:'stock',openedAt:0,lastUserMessageAt:10,activityAt:10,timelineAt:10,regionEnteredAt:0};
  const bootB = {...read,id:'boot-b',projectId:'stock',openedAt:0,lastUserMessageAt:50,activityAt:50,timelineAt:50,regionEnteredAt:0};
  const previousRegions = chats.map(chat => [chat, chat.region, chat.regionEnteredAt]);
  chats.push(bootA, bootB);
  bootstrapActivityOrder();
  assert.equal(bootB.regionEnteredAt, 50);
  assert.equal(regionOrder([bootA,bootB])[0].id, 'boot-b', 'startup orders by last conversation time');
  chats = chats.filter(chat => chat.id !== 'boot-a' && chat.id !== 'boot-b');
  for (const [chat, region, entered] of previousRegions) { chat.region = region; chat.regionEnteredAt = entered; }
  assert.equal(folderDropMode({clientY:102},{getBoundingClientRect(){ return {top:100,height:34}; }}), 'before');
  assert.equal(folderDropMode({clientY:117},{getBoundingClientRect(){ return {top:100,height:34}; }}), 'into');
  assert.equal(folderDropMode({clientY:132},{getBoundingClientRect(){ return {top:100,height:34}; }}), 'after');
  const recentPanel = projectRecentPanel();
  const recentHeader = recentPanel.slice(recentPanel.indexOf('<div class="folder-view-label">'), recentPanel.indexOf('<div class="scroll project-recent-list">'));
  const recentFilterAt = recentHeader.indexOf('data-picker="recent-project"');
  const recentSortAt = recentHeader.indexOf('toggle-recent-project-sort');
  const recentDaysAt = recentHeader.indexOf('class="recent-days-button"');
  const columnAt = recentHeader.indexOf('toggle-recent-project-column');
  const nameAt = recentHeader.indexOf('toggle-recent-chat-sort');
  assert.ok(recentHeader.indexOf('toggle-recent-pinned') < recentDaysAt && recentDaysAt < nameAt && nameAt < columnAt && columnAt < recentFilterAt && recentSortAt===-1);
  assert.equal(recentHeader.lastIndexOf('toggle-recent-project-column'), columnAt);
  assert.ok(!recentHeader.includes('filter-letter') && recentHeader.includes('recent-control-letter">P</span>'));
  assert.ok(!recentHeader.slice(recentDaysAt,recentFilterAt).includes('class="count"'), 'Days has no duplicate total');
  assert.ok(recentHeader.indexOf('open-recent-rules') > recentDaysAt&&recentHeader.indexOf('open-recent-rules') < recentHeader.indexOf('open-chat-display')&&!recentHeader.includes('toggle-project-recent-link'),'rules sit before display options');
  state.allChatsOpen=true;
  assert.ok(!projectRecentPanel().includes('data-action="open-recent-rules"'),'all chats omits the dynamic rules control');
  state.allChatsOpen=false;
  state.mainSearchOpen=true;
  assert.ok(mainSearchBar().indexOf('data-picker="main-search-scope"')<mainSearchBar().indexOf('data-input="main-query"'),'search scope precedes input');
  state.mainSearchOpen=false;
  const projectColumnToggle = {dataset:{action:'toggle-recent-project-column'},closest(selector){return selector === '[data-action]' ? this : null;}};
  dispatch('click',{target:projectColumnToggle});
  assert.equal(state.recentProjectColumnVisible,false);
  assert.ok(projectRecentPanel().includes('project-column-hidden'));
  assert.equal(JSON.parse(localStorage.getItem(PREFERENCES_KEY)).recentProjectColumnVisible,false);
  const savedFilter = state.recentExcludedProjectIds, savedSort = state.recentProjectSort;
  const excludedProjects = [...new Set([...projectPickerOptions().map(option=>option.value),'other'])].filter(id=>id!==projects[1].id);
  state.recentExcludedProjectIds = excludedProjects;
  state.recentProjectSort = 'off';
  for (const mode of ['hidden','groups']) {
    dispatch('click',{target:projectColumnToggle});
    assert.equal(state.recentProjectMode,mode);
    assert.deepEqual(state.recentExcludedProjectIds,excludedProjects);
    assert.ok(projectRecentPanel().includes('project-filter-trigger active'));
    assert.ok(projectRecentChats().every(chat=>chat.projectId===projects[1].id));
  }
  dispatch('click',{target:projectColumnToggle});
  dispatch('click',{target:projectColumnToggle});
  assert.deepEqual(state.recentExcludedProjectIds,excludedProjects);
  state.recentExcludedProjectIds = savedFilter; state.recentProjectSort = savedSort;
  assert.equal(state.recentProjectColumnVisible,false);
  assert.ok(!recentPanel.includes('data-resize="project-recent-time"') && recentPanel.includes('data-resize="project-recent-project"'), 'the automatic time column has no handle while the project handle remains available');
  assert.ok(!recentPanel.includes('data-picker="chat-project"'), '3 Days uses its own project filter');
  const dynamicProjectIds = new Set(recentEligibleChats().map(chat => chat.projectId));
  assert.deepEqual(recentProjectOptions().map(option => option.value), projectPickerOptions().filter(option => dynamicProjectIds.has(option.value)).map(option => option.value), 'project choices include older projects');
  const manualRecent = {...example, id:'manual-recent-test', timelineAt:0};
  chats.push(manualRecent);
  assert.ok(!projectRecentBaseChats().some(chat => chat.id === manualRecent.id), 'old chats stay out of 3 Days by default');
  state.recentIncludedChatIds.add(manualRecent.id);
  assert.ok(projectRecentBaseChats().some(chat => chat.id === manualRecent.id), '加入动态 includes an old chat');
  state.chatDays = 0;
  assert.deepEqual(projectRecentBaseChats().map(chat=>chat.id),recentEligibleChats().map(chat=>chat.id),'0 days includes every eligible date');
  state.chatDays = 3;
  state.recentExcludedChatIds.add(manualRecent.id);
  assert.ok(!projectRecentBaseChats().some(chat => chat.id === manualRecent.id), '移出动态 wins over manual inclusion');
  state.recentIncludedChatIds.delete(manualRecent.id); state.recentExcludedChatIds.delete(manualRecent.id); chats.pop();
  state.recentExcludedProjectIds = excludedProjects;
  {
    const originals=chats;
    const makeChat=(id,overrides={})=>({...example,id,title:id,projectId:projects[1].id,timelineAt:Date.now(),waitingForInput:false,working:false,codexUnread:false,...overrides});
    chats=[makeChat('ask',{waitingForInput:true,working:true}),makeChat('work',{working:true,codexUnread:true}),
      makeChat('view',{codexUnread:true}),makeChat('done'),makeChat('other-project',{projectId:'other'}),
      makeChat('too-old',{timelineAt:0}),makeChat('manual',{timelineAt:0}),makeChat('removed')];
    state.recentIncludedChatIds.add('manual');
    state.recentExcludedChatIds.add('removed');
    const clickStatus=status=>dispatch('click',{target:{dataset:{action:'filter-recent-status',status},closest(selector){return selector==='[data-action]'?this:null;}}});
    const onlyStatus=clickStatus;
    const ids=()=>Array.from(projectRecentListMarkup().matchAll(/data-chat="([^"]+)"/g),m=>m[1]).sort();
    assert.deepEqual(ids(),['ask','done','manual','view','work']);
    const buttons=()=>recentStatusButtons(projectRecentChats());
    assert.ok(buttons().includes('aria-label="全部 5"') && buttons().includes('aria-label="已读 2"'));
    const statuses=['waiting','unread','working','read'];
    const pressed=key=>buttons().match(new RegExp('data-status="'+key+'" aria-pressed="([^"]+)"'))[1];
    assert.equal(pressed('all'),'true');
    assert.doesNotMatch(buttons(),/data-status="all"[^>]*hidden/,'all is visible again');
    assert.ok(statuses.every(key=>pressed(key)==='false'),'only all starts selected');
    clickStatus('read');assert.deepEqual(ids(),['done','manual'],'one click selects a single status');
    clickStatus('read');assert.deepEqual(ids(),['done','manual'],'clicking the selected status is stable');
    clickStatus('all');
    for (const status of ['all',...statuses]) {
      onlyStatus(status);
      assert.deepEqual(ids(),projectRecentChats().filter(chat=>status==='all'||chatRegion(chat)===status).map(chat=>chat.id).sort());
      for (const key of ['all',...statuses]) assert.equal(pressed(key),String(key===status));
      assert.deepEqual(state.recentExcludedProjectIds,excludedProjects,'status selection preserves project multiselect');
    }
    clickStatus('all'); clickStatus('all'); assert.equal(ids().length,5);
    onlyStatus('working'); assert.deepEqual(ids(),['work']);
    clickStatus('waiting'); assert.deepEqual(ids(),['ask'],'another status replaces the single selection');
    assert.equal(pressed('working'),'false');assert.equal(pressed('waiting'),'true');assert.equal(pressed('all'),'false');
    clickStatus('working');assert.deepEqual(ids(),['work']);
    chats[1].working=false;
    assert.deepEqual(ids(),['work'],'a displayed chat stays in the current status view after its status changes');
    assert.equal(state.recentStatus,'working');
    assert.ok(buttons().includes('aria-label="工作中 0"') && buttons().includes('aria-label="待查看 2"'));
    onlyStatus('unread'); assert.deepEqual(ids(),['view','work']);
    clickStatus('all'); assert.equal(ids().length,5);
    clickStatus('all'); assert.equal(ids().length,5);
    onlyStatus('read'); assert.deepEqual(ids(),['done','manual']);
    const recentSearchAction=action=>dispatch('click',{target:{dataset:{action},closest(selector){return selector==='[data-action]'?this:null;}}});
    recentSearchAction('toggle-main-search');
    assert.ok(projectRecentPanel().includes('data-input="main-query"'));
    dispatch('input',{target:{dataset:{input:'main-query'},value:'  MANU  ',selectionStart:6}});
    assert.deepEqual(mainSearchItems().map(item=>item.id),['manual']);
    assert.deepEqual(ids(),['done','manual'],'search does not replace the underlying browse list');
    chats.find(chat=>chat.id==='manual').title='renamed';
    assert.deepEqual(mainSearchItems().map(item=>item.id),['manual'],'search also supports stable IDs');
    recentSearchAction('close-main-search');
    assert.deepEqual(ids(),['done','manual']);
    clickStatus('all'); assert.equal(ids().length,5);
    assert.ok(preferenceFields.includes('recentStatus')&&browserPreferenceFields.includes('recentStatus')&&preferenceFields.includes('recentStarOnly'),'view status and Star filters are now remembered');
    chats.push(makeChat('failed',{diagnostic:{kind:'network',severity:'error'},errorSeen:true}),makeChat('local-failure',{localDiagnostic:{kind:'other',severity:'error'}}),makeChat('retrying',{working:true,diagnostic:{kind:'retry',severity:'warning'}}));
    onlyStatus('error');assert.deepEqual(ids(),['local-failure'],'reviewed errors leave the error filter');
    assert.ok(buttons().includes('aria-label="出错 1"'));
    const count=key=>Number(buttons().match(new RegExp('data-status="'+key+'"[^>]*aria-label="[^" ]+ ([0-9]+)"'))[1]);
    assert.equal(['waiting','unread','working','error','read'].reduce((sum,key)=>sum+count(key),0),count('all'),'each candidate belongs to one displayed status');
    onlyStatus('working');assert.deepEqual(ids(),['retrying'],'warning retries remain working');
    onlyStatus('read');assert.ok(ids().includes('failed')&&!ids().includes('local-failure'),'read errors count as read without duplicating unread errors');
    chats.find(c=>c.id==='failed').diagnostic=null;
    onlyStatus('error');assert.deepEqual(ids(),['local-failure'],'recovery removes a chat from error filtering');
    state.recentExcludedChatIds.add('local-failure');assert.deepEqual(ids(),[],'manual exclusion also applies to errors');
    state.recentExcludedChatIds.delete('local-failure');
    state.recentQuery='failed';assert.deepEqual(ids(),[],'search still constrains errors');state.recentQuery='';
    clickStatus('all');
    chats=originals; state.recentIncludedChatIds.delete('manual'); state.recentExcludedChatIds.delete('removed');
  }
  assert.ok(projectRecentChats().every(chat => chat.projectId === projects[1].id), '3 Days filter is scoped to recent chats');
  state.recentChatSort = 'name-asc';
  const filteredNames = projectRecentChats().map(chat => chat.title);
  assert.deepEqual(filteredNames, [...filteredNames].sort((a,b)=>a.localeCompare(b,language())), 'name sorting combines with the existing Project filter');
  state.recentChatSort = 'status-asc';
  assert.ok(filteredTimelineChats().some(chat => chat.projectId !== projects[1].id), 'Chats tab is not affected by the 3 Days filter');
  state.recentExcludedProjectIds = [];
  const filterChats=chats;
  chats=projects.slice(0,2).map((project,index)=>({...example,id:'project-filter-'+index,title:'Filter '+index,projectId:project.id,timelineAt:Date.now(),reasons:[],sourceArchived:false}));
  for (const pickerId of ['recent-project','chat-project']) {
    const recent=pickerId==='recent-project',field=recent?'recentExcludedProjectIds':'chatProjectFilter',all=recent?[]:null;
    state[field]=all;
    const options=recent?recentProjectOptions():projectPickerOptions();
    assert.ok(options.length>0);
    assert.ok(!projectFilterPicker(pickerId).includes('aria-selected="false"'),'default checks every project');
    const trigger={classList:{toggle(){}},querySelector(){return null;},insertAdjacentHTML(){}};
    const pick=value=>dispatch('click',{target:{
      dataset:{action:'pick-project',pickerId,value},setAttribute(){},querySelector(){return {innerHTML:''};},
      closest(selector){return selector==='[data-action]'?this:selector==='.picker'?{querySelector:()=>trigger}:null;}
    }});
    const rows=()=>pickerId==='recent-project'?projectRecentChats():filteredTimelineChats();
    pick(options[0].value);
    assert.ok(state[field]!==null&&state[field].includes(options[0].value)===recent,'first click excludes the clicked project');
    assert.ok(rows().every(chat=>chat.projectId!==options[0].value));
    pick(options[0].value);
    assert.deepEqual(state[field],all,'selecting the last unchecked project restores all');
    const footer=action=>dispatch('click',{target:{dataset:{action,pickerId},closest(selector){return selector==='[data-action]'?this:null;}}});
    footer('project-filter-clear');
    const cleared=recent?projectPickerOptions().map(option=>option.value):[];
    assert.deepEqual(state[field],cleared);
    assert.equal(rows().length,0,'clear means no projects selected');
    assert.deepEqual(JSON.parse(localStorage.getItem(PREFERENCES_KEY))[field],cleared);
    assert.equal(JSON.parse(localStorage.getItem(PREFERENCES_KEY)).projectFilterVersion,2);
    footer('project-filter-all');
    assert.deepEqual(state[field],all);
    assert.ok(!projectFilterPicker(pickerId).includes('aria-selected="false"'));
  }
  state.recentProjectSort = 'asc';
  chats=filterChats;
  state.dynamicProjectSort = 'off';
  const recentLabels = projectRecentChats().map(chat => projectLabel(byProject(chat.projectId) || {synthetic:true}));
  assert.deepEqual(recentLabels, [...recentLabels].sort((a,b) => a.localeCompare(b, language())));
  assert.equal(state.dynamicProjectSort, 'off', '3 Days project sort is independent of the Chats tab');
  state.recentProjectSort = 'off';
  state.projectChatSearchOpen = true; state.projectChatQuery = 'fixture';
  assert.ok(!renderProjectPane().includes('data-input="project-chat-query"') && !renderProjectPane().includes('toggle-main-search') && renderTitlebar().includes('toggle-main-search'),'the titlebar owns the only unified search control');
  state.projectChatSearchOpen = false; state.projectChatQuery = '';
  assert.equal(projectPriorityFolderMarkup([]),'','empty project priority group has no header');
  assert.equal(chatPriorityFolderMarkup('stock',[]),'','empty chat priority group has no header');
  const priorityFixtureWasStarred=projectStarred(projects[1]);state.starredProjectIds.add(projects[1].id);
  const priorityChatFixture=projectChats().find(chat=>!effectiveReasons(chat).length),priorityChatWasStarred=priorityChatFixture.starred;priorityChatFixture.starred=true;
  assert.ok(projectTree().includes('data-folder-key="auto:projects"'));
  assert.ok(projectTree().includes('data-folder-key="auto:pin"'));
  assert.ok(projectTree().includes('auto-folder'));
  assert.ok(projectTree().indexOf('special-project') < projectTree().indexOf('data-folder-key="auto:pin"'), '无项目对话 stays above PIN');
  assert.ok(projectTree().indexOf('data-folder-key="auto:projects"') < projectTree().indexOf('data-folder-key="auto:pin"'), '项目 stays above PIN');
  assert.ok(!projectTree().includes('data-action="new-project-folder" data-parent=""'), 'auto 项目 folder cannot create subfolders');
  assert.ok(!projectTree().split('data-folder-key="auto:pin"')[1].split('data-folder-key="auto:projects"')[0].includes('nudge-folder'), 'auto PIN cannot move');
  assert.ok(!projectTree().split('data-folder-key="auto:pin"')[1].split('</div>')[0].includes('folder-head-actions'), 'auto PIN has no hover actions');
  assert.ok(!projectChatList().includes('data-chat-folder-toggle="auto:stock"'),'automatic chat folder is absent');
  assert.ok(projectChatList().includes('data-chat-folder-toggle="auto:pin:stock"'));
  assert.ok(projectChatList().indexOf('auto:pin:stock') < projectChatList().indexOf('data-chat='), 'chat PIN remains the first group');
  assert.ok(!projectChatList().includes('pinned-chat-copies'), 'pinned chats live in the PIN folder instead of a copy strip');
  assert.ok(!projectChatList().includes('data-action="new-chat-subfolder" data-parent=""'), 'auto 对话 folder cannot create subfolders');
  assert.ok(!projectChatList().includes('data-chat-folder-toggle="auto:pin:stock"') || !projectChatList().split('data-chat-folder-toggle="auto:pin:stock"')[1].split('</div>')[0].includes('nudge-folder'), 'auto chat PIN cannot move');
  if(!priorityFixtureWasStarred)state.starredProjectIds.delete(projects[1].id);priorityChatFixture.starred=priorityChatWasStarred;
  const boxed = projects[1];
  const boxedFolder = boxed.folder;
  boxed.folder = 'TempBox'; boxed.folders = ['TempBox'];
  state.localProjectFolders.add('TempBox');
  assert.ok(!projectTree().includes('data-action="delete-project-folder" data-folder="TempBox"'));
  assert.ok(!projectTree().split('data-folder-key="auto:projects"')[1].split('class="folder-node"')[0].includes('nudge-folder'), 'auto 项目 cannot move');
  assert.ok(!projectTree().split('data-folder-key="auto:projects"')[1].split('</div>')[0].includes('folder-head-actions'), 'auto 项目 has no hover actions');
  deleteProjectFolder('TempBox');
  assert.equal(boxed.folder, '', 'deleted project folder returns items to 项目');
  assert.ok(!state.localProjectFolders.has('TempBox'));
  assert.ok(state.openFolders.has(AUTO_PROJECT_FOLDER_KEY), 'deleted items are revealed in 项目');
  boxed.folder = boxedFolder || ''; boxed.folders = boxedFolder ? [boxedFolder] : [];
  boxed.folder = 'Nest/Child'; boxed.folders = ['Nest/Child'];
  state.localProjectFolders.add('Nest');
  state.localProjectFolders.add('Nest/Child');
  deleteProjectFolder('Nest');
  assert.equal(boxed.folder, '', 'nested projects also return to 项目');
  assert.ok(!state.localProjectFolders.has('Nest') && !state.localProjectFolders.has('Nest/Child'));
  boxed.folder = boxedFolder || ''; boxed.folders = boxedFolder ? [boxedFolder] : [];
  const beforeCreate = state.localProjectFolders.size;
  createProjectFolder('', AUTO_PROJECT_FOLDER_LABEL);
  createProjectFolder('', AUTO_PIN_LABEL);
  assert.equal(state.localProjectFolders.size, beforeCreate, '项目 and PIN remain reserved virtual groups');
  createProjectFolder('', AUTO_CHAT_FOLDER_LABEL);assert.ok(state.localProjectFolders.has(AUTO_CHAT_FOLDER_LABEL),'对话 is now a valid real folder name');state.localProjectFolders.delete(AUTO_CHAT_FOLDER_LABEL);state.openFolders.delete(AUTO_CHAT_FOLDER_LABEL);
  const beforeChatCreate = state.localChatFolders.size;
  createChatFolder('', AUTO_PIN_LABEL);
  assert.equal(state.localChatFolders.size, beforeChatCreate, 'PIN cannot be created as a chat folder');
  createChatFolder('',AUTO_CHAT_FOLDER_LABEL);assert.ok(projectChatList().includes('data-chat-folder-toggle="'+chatFolderKey(state.projectId,AUTO_CHAT_FOLDER_LABEL)+'"'),'real user chat folder named 对话 is rendered');state.localChatFolders.delete(chatFolderKey(state.projectId,AUTO_CHAT_FOLDER_LABEL));state.openChatFolders.delete(chatFolderKey(state.projectId,AUTO_CHAT_FOLDER_LABEL));
  const pinProject = projects.find(item => !item.synthetic);
  const pinProjectFolder = pinProject.folder;
  const pinProjectFolders = pinProject.folders;
  pinProject.folder = '';
  pinProject.folders = [];
  state.openFolders.add(AUTO_PROJECT_PIN_KEY);
  state.openFolders.add(AUTO_PROJECT_FOLDER_KEY);
  const projectIdAttr = 'data-project="' + pinProject.id + '"';
  const beforePinCount = (projectTree().match(new RegExp(projectIdAttr, 'g')) || []).length;
  toggleProjectStar(pinProject);
  assert.ok(state.starredProjectIds.has(pinProject.id));
  assert.ok(projectTree().includes('folder-node auto-folder pin-folder'));
  assert.equal((projectTree().match(new RegExp(projectIdAttr, 'g')) || []).length, beforePinCount + 1, 'starred projects appear in PIN / STAR and stay in 项目');
  assert.ok(!itemMenu(null,pinProject,'').includes('data-menu-action="toggle-project-star"'),'project context menu omits Star');
  toggleProjectStar(pinProject);
  assert.ok(!state.starredProjectIds.has(pinProject.id));
  assert.equal((projectTree().match(new RegExp(projectIdAttr, 'g')) || []).length, beforePinCount, 'unstar removes the project from PIN / STAR and keeps the original row');
  pinProject.folder = pinProjectFolder || '';
  pinProject.folders = pinProjectFolders || (pinProjectFolder ? [pinProjectFolder] : []);
  const pinChat = chats.find(item => item.projectId === 'stock' && !effectiveReasons(item).length) || chats.find(item => item.projectId === 'stock');
  const pinChatFolder = pinChat.folder;
  pinChat.folder = '';
  pinChat.codexPinned = true;
  pinChat.starred = true;
  state.openChatFolders.add(autoChatPinKey('stock'));
  state.openChatFolders.add(autoChatFolderKey('stock'));
  const chatList = projectChatList();
  assert.ok(chatList.includes('chat-folder-section auto-folder pin-folder'));
  assert.equal((chatList.match(new RegExp('data-chat="' + pinChat.id + '"', 'g')) || []).length, 2, 'Pin + Star chats appear once in PIN/STAR and stay in 对话');
  assert.ok(!chatList.includes('priority-section'), 'PIN/STAR is a flat folder without subgroup headers');
  pinChat.codexPinned = false;
  pinChat.starred = false;
  pinChat.folder = pinChatFolder || '';
  setLanguage('en');
  assert.ok(projectPriorityFolderMarkup([pinProject]).includes('row-name">PIN / STAR</span>'), 'nonempty PIN / STAR label is not translated');
  assert.ok(chatPriorityFolderMarkup('stock',[pinChat]).includes('row-name">PIN / STAR</span>'));
  setLanguage('zh');
  const goneChat = chats.find(item => item.projectId === 'stock');
  const gonePrev = goneChat.folder;
  const goneKey = chatFolderKey('stock', 'GoneBox');
  goneChat.folder = 'GoneBox';
  state.localChatFolders.add(goneKey);
  deleteChatFolder(goneKey);
  assert.equal(goneChat.folder, '', 'deleted chat folder returns items to 对话');
  assert.ok(!state.localChatFolders.has(goneKey));
  goneChat.folder = gonePrev || '';
  const folderDialog = {innerHTML:'', open:false, showModal(){ this.open = true; }, querySelector(){ return {focus(){}}; }, close(){ this.open = false; }};
  const prevGet = document.getElementById;
  document.getElementById = id => id === 'folder-editor' ? folderDialog : prevGet(id);
  showFolderEditor('project');
  assert.ok(/<button type="button"[^>]*value="cancel"/.test(folderDialog.innerHTML), 'cancel does not steal Enter');
  assert.ok(folderDialog.innerHTML.includes('folder-editor-close'), 'folder editor has a close button');
  assert.ok(/<button class="text-button primary" value="submit"/.test(folderDialog.innerHTML) && folderDialog.innerHTML.includes('创建'), 'Enter submits create');
  showFolderConfirm('project', 'TempBox');
  assert.ok(folderDialog.innerHTML.includes('folder-confirm'), 'delete folder uses the in-app dialog');
  assert.ok(/<button type="button"[^>]*value="cancel"/.test(folderDialog.innerHTML) && folderDialog.innerHTML.includes('删除'), 'delete dialog cancel does not require a name');
  assert.ok(folderDialog.innerHTML.includes('不会删除项目或对话'));
  renameProjectFolder('TempBox');
  assert.ok(folderDialog.innerHTML.includes('name="prompt-value"') && folderDialog.innerHTML.includes('value="TempBox"'), 'rename uses the in-app prompt with the current name');
  assert.ok(folderDialog.innerHTML.includes('重命名'), 'rename dialog confirms with 重命名');
  confirmCodexMcpUse();
  assert.ok(folderDialog.innerHTML.includes('folder-confirm-note') && folderDialog.innerHTML.includes('启用'), 'MCP consent uses the in-app confirm');
  assert.ok(folderDialog.innerHTML.includes('folder-confirm-highlight') && folderDialog.innerHTML.includes('本程序的图标仅显示在系统托盘，不显示在任务栏。') && folderDialog.innerHTML.indexOf('本程序的图标仅显示在系统托盘，不显示在任务栏。') < folderDialog.innerHTML.indexOf('CodexChatPane 将通过'), 'the highlighted tray notice precedes the MCP explanation in the same dialog');
  document.getElementById = prevGet;
  state.openFolders.clear();
  const nestedProject = projects[1];
  nestedProject.folder = 'Alpha/Beta'; nestedProject.folders = ['Alpha/Beta'];
  expandProjectPath(nestedProject);
  assert.ok(state.openFolders.has('Alpha') && state.openFolders.has('Alpha/Beta'), 'locating a project opens parent folders');
  nestedProject.folders.push('Second/Branch');
  state.openFolders.add(AUTO_PROJECT_PIN_KEY);
  const clickedBranch = {dataset:{project:nestedProject.id,projectFolder:'Second/Branch'},closest(selector){return selector==='[data-project]' ? this : null;}};
  dispatch('click',{target:clickedBranch,preventDefault(){}});
  assert.deepEqual([...state.openFolders],['Alpha','Alpha/Beta',AUTO_PROJECT_PIN_KEY,'Second','Second/Branch'],'locating preserves other manually expanded project branches');
  assert.ok(projectTreePathMarkup().includes('Second / Branch / '+esc(projectLabel(nestedProject))));
  assert.ok(!renderProjectPane().includes('cycle-project-name-sort'));
  const wasPinned=nestedProject.codexPinned;
  nestedProject.codexPinned=true;
  clickedBranch.closest=function(selector){return ['[data-project]','[data-pin-folder]'].includes(selector) ? this : null;};
  dispatch('click',{target:clickedBranch,preventDefault(){}});
  assert.deepEqual([...state.openFolders],['Alpha','Alpha/Beta',AUTO_PROJECT_PIN_KEY,'Second','Second/Branch']);
  assert.ok(projectTreePathMarkup().includes('Second / Branch / '+esc(projectLabel(nestedProject))));
  assert.ok(!projectTreePathMarkup().includes('PIN / STAR'));
  assert.deepEqual(nestedProject.folders,['Alpha/Beta','Second/Branch']);
  state.openFolders.delete(AUTO_PROJECT_PIN_KEY);
  expandProjectPath(nestedProject);
  assert.deepEqual([...state.openFolders],['Alpha','Alpha/Beta','Second','Second/Branch']);
  nestedProject.codexPinned=wasPinned;
  state.projectTreeLocation=null;
  nestedProject.folder = ''; nestedProject.folders = [];
  state.openFolders.clear();
  expandProjectPath(nestedProject);
  assert.ok(state.openFolders.has(AUTO_PROJECT_FOLDER_KEY), 'ungrouped projects open 项目');
  nestedProject.folder = boxedFolder || ''; nestedProject.folders = boxedFolder ? [boxedFolder] : [];
  const locateChat = chats.find(item => item.projectId === 'stock');
  const locatePrev = locateChat.folder;
  locateChat.folder = 'A/B';
  state.openChatFolders.clear();
  state.openChatFolders.add(autoChatPinKey('stock'));
  state.openChatFolders.add(chatFolderKey('stock','Other'));
  state.openChatFolders.add(autoChatFolderKey('stock'));
  state.openChatFolders.add(chatFolderKey('another-project','Keep'));
  revealChatInStructure(locateChat);
  assert.ok(state.openChatFolders.has(chatFolderKey('stock','A')) && state.openChatFolders.has(chatFolderKey('stock','A/B')), 'locating a chat opens parent chat folders');
  assert.ok(state.openChatFolders.has(chatFolderKey('stock','Other')) && state.openChatFolders.has(autoChatFolderKey('stock')));
  assert.ok(state.openChatFolders.has(autoChatPinKey('stock')) && state.openChatFolders.has(chatFolderKey('another-project','Keep')));
  assert.ok(!renderProjectPane().includes('cycle-name-sort'),'Chats name sorting has no visible entry');
  state.openChatFolders.add(chatFolderKey('stock','Other'));
  const shortcutRow={dataset:{chat:locateChat.id},closest(selector){return ['[data-chat]','.project-chat-structure','[data-pin-folder]'].includes(selector) ? this : null;}};
  dispatch('click',{target:shortcutRow,preventDefault(){}});
  assert.ok(state.openChatFolders.has(chatFolderKey('stock','Other')) && state.openChatFolders.has(autoChatPinKey('stock')));
  locateChat.folder = '';
  state.openChatFolders.clear();
  revealChatInStructure(locateChat);
  assert.ok(projectChatList().includes('data-chat="'+locateChat.id+'"')&&!projectChatList().includes('data-chat-folder-toggle="auto:stock"'),'ungrouped chat is directly visible without opening the removed automatic group');
  locateChat.folder = locatePrev || '';
  assert.ok(projectRecentPanel().includes('data-action="open-chat-display"'), 'activity has a shared display menu');
  assert.ok(!renderProjectPane().includes('toggle-project-recent-link'), 'the link setting no longer has a toolbar control');
  assert.ok(itemMenu(null,projects[1],'').includes('data-menu-action="project-folder-new"'),'Projects folder creation remains in context menu');
  assert.ok(!archivedChatList().includes('没有匹配的对话'),'Project Chats search does not filter the archive drawer');
  assert.ok(!CONFIG_KEYS.some(key=>key.includes('pin')),'tool Pin configuration is removed');
  const fixedMenu = itemMenu({...dynamicChat,id:'menu-chat'},project,'global');
  assert.ok(!fixedMenu.includes('data-targetaction="group-copy"') && !fixedMenu.includes('data-targetaction="group-move"'), 'Chats tab has no custom group targets');
  assert.ok(!fixedMenu.includes('menu-submenu') && !fixedMenu.includes('<details>'));
  const multiChatMenu = itemMenu(dynamicChat,project,'global',[dynamicChat.id,'plain']);
  assert.ok(!multiChatMenu.includes('data-targetaction="group-copy"'));
  assert.ok(multiChatMenu.includes('data-codexaction="delete" aria-disabled="true"') && multiChatMenu.includes('移动到对话文件夹'));
  state.localProjectFolders.add('Batch');
  const multiProjectMenu = itemMenu(null,project,'',[project.id,projects[1].id]);
  assert.ok(multiProjectMenu.includes('data-menu-action="choose-target"'));
  assert.ok(multiProjectMenu.includes('data-targetaction="project-folder"'));
  assert.ok(!multiProjectMenu.includes('data-targetaction="project-folder-copy"'));
  assert.ok(!multiProjectMenu.includes('data-menu-action="new"'));
  state.localProjectFolders.delete('Batch');
  const originalChats = chats;
  chats = [dynamicChat];
  state.selectedChatId = dynamicChat.id;
  hoveredChatId = '';
  assert.ok(statusChatMarkup().includes('>'+statusLocalTime(dynamicChat.sentAt)+'[12s]</span>'));
  assert.ok(!/<button[^>]* title=/.test(statusChatCurrentMarkup()),'left-side time has no tooltip');
  assert.ok(!/<button[^>]*>[^]*?class="status-duration"/.test(statusChatCurrentMarkup()),'time is outside the metrics action target');
  chats[0]={...dynamicChat,working:true,executionStatus:'inProgress'};
  assert.equal(statusChatCurrentData().phase,statusLocalTime(dynamicChat.sentAt),'running turns show only event time');
  chats[0]=dynamicChat;
  assert.ok(!statusChatMarkup().includes(project.name));
  assert.ok(!statusChatMarkup().includes('工作中 &lt;对话&gt;'));
  chats.push({...dynamicChat,id:'hovered',title:'另一个',executionMs:5000});
  hoveredChatId = 'hovered';
  assert.ok(statusChatMarkup().includes('>'+statusLocalTime(dynamicChat.sentAt)+'[12s]</span>'), 'hover keeps the selected conversation metrics and timing scope');
  hoveredChatId = '';
  assert.ok(statusChatMarkup().includes('>'+statusLocalTime(dynamicChat.sentAt)+'[12s]</span>'));
  setLanguage('en');
  assert.equal(language(),'en');
  assert.equal(localStorage.getItem('CodexChatPane.language'),'en');
  assert.equal(t('新建 Group'),'New Group');
  assert.ok(renderTitlebar().includes('App menu'));
  assert.ok(renderSettingsPane().includes('Language'));
  assert.ok(!renderTitlebar().includes('window-quota'));
  assert.ok(chatRow(dynamicChat).includes('工作中 &lt;对话&gt;'), 'user content is not translated');
  const rawError = {...dynamicChat,diagnostic:{kind:'network',severity:'error',message:'网络原始错误：工作中',source:'log'}};
  assert.ok(diagnosticTooltip(rawError).startsWith('Network / connection failure'));
  assert.ok(diagnosticTooltip(rawError).includes('网络原始错误：工作中'));
  setLanguage('zh');
  chats = originalChats;
  state.tab = 'timeline'; state.chatsLowerPanel = '';state.allChatsOpen=true;
  assert.ok(renderChatPane().includes('chats-workspace'));
  assert.ok(!renderChatPane().includes('timeline-view-block'));
  assert.ok(!renderChatPane().includes('data-action="dynamic-new"') && !renderChatPane().includes('data-action="dynamic-child"') && !renderChatPane().includes('data-action="new-chat-folder"'), 'Chats tab has no new-folder control');
  assert.ok(!renderChatPane().includes('data-action="dynamic-rename"') && !renderChatPane().includes('data-action="dynamic-delete"') && !renderChatPane().includes('custom-group'), 'Chats tab only keeps PIN and ALL');
  assert.ok(renderChatPane().includes('project-recent-panel')&&!renderChatPane().includes('class="dynamic-list has-fab"'),'all chats uses the real dynamic panel instead of legacy PIN/ALL groups');
  assert.ok(!renderChatPane().includes('data-scope="global"') && !renderChatPane().includes('data-global="true"'), 'all chats omits its removed global new-chat icon');
  assert.ok(renderProjectPane().includes('data-action="new-project-chat"'), 'new chat belongs to its project row');
  assert.ok(!renderProjectPane().includes('data-action="new-chat-folder"')&&renderProjectPane().includes('new-project-chat-button'),'header emphasizes new chat while folder creation uses context menus');
  state.chatsLowerPanel = 'timeline';
  assert.ok(renderChatPane().includes('chats-workspace'));
  assert.ok(!renderChatPane().includes('timeline-view-block'),'all chats has no legacy lower Timeline');
  assert.ok(!renderTitlebar().includes('data-tab="timeline"'));
  state.allChatsOpen=false;
  const futureReset = Date.now()/1000 + 3600;
  for (const [used,tone] of [[0,'high'],[50,'medium'],[80,'medium'],[80.1,'low'],[90,'low'],[90.1,'critical']]) {
    state.rateLimits = {primary:{used_percent:used,window_minutes:300,resets_at:futureReset}};
    assert.ok(quotaMarkup().includes('quota-ring '+tone));
  }
  assert.ok(quotaMarkup((futureReset+1)*1000).includes('quota-ring unknown'));
  assert.equal(quotaCountdown(Date.now()+30*60000).endsWith('m'),true,'sub-hour quota reset uses minutes');
  savePreferences();
  assert.equal(JSON.parse(localStorage.getItem(PREFERENCES_KEY)).chatsLowerPanel,'timeline');
  const clickRow = {
    dataset:{chat:example.id},
    closest(selector){ return selector === '[data-chat]' ? this : null; }
  };
  state.selectedChatId = '';
  example.openedAt = 0;
  dispatch('click',{target:clickRow,ctrlKey:false,metaKey:false,shiftKey:false,preventDefault(){}});
  assert.equal(state.selectedChatId,example.id,'a click opens the chat');
  assert.ok(example.openedAt > 0,'a click records the open');
  assert.equal(suppressChatOpen,false);
  const holdSource = {
    dataset:{chat:example.id},
    attrs:{draggable:'true'},
    classList:{
      names:new Set(),
      add(name){ this.names.add(name); },
      remove(name){ this.names.delete(name); },
      contains(name){ return this.names.has(name); }
    },
    setAttribute(name,value){ this.attrs[name]=value; },
    getAttribute(name){ return this.attrs[name]; },
    closest(selector){
      if (selector.includes('.project-chat-list .chat-row')) return this;
      return null;
    }
  };
  dispatch('pointerdown',{button:0,clientX:40,clientY:40,target:holdSource,pointerId:1});
  assert.equal(holdSource.getAttribute('draggable'),'false','press disables native drag so a click can open');
  assert.equal(press.held,false);
  dispatch('pointermove',{clientX:60,clientY:40,target:holdSource});
  assert.equal(draggedChatIds.length,0,'move before hold does not drag');
  timeouts.filter(timer => timer.milliseconds === DRAG_HOLD_MS).at(-1).callback();
  assert.equal(press.held,true);
  assert.ok(holdSource.classList.contains('drag-ready'),'hold shows the grab cursor');
  assert.equal(holdSource.getAttribute('draggable'),'true','hold restores native drag');
  dispatch('pointerup',{button:0,clientX:40,clientY:40,target:holdSource});
  assert.equal(press,null);
  assert.equal(suppressChatOpen,false,'hold without a move still lets the click open the chat');
  const paneHtml = renderProjectPane();
  assert.ok(!paneHtml.includes('data-action="toggle-all-folders"') && !paneHtml.includes('folder-toggle-all'), 'section headers omit the bulk folder arrows');
  assert.ok(paneHtml.includes('data-tree-arrow="project-folder"'), 'project folders use their solid disclosure arrows');
  assert.ok(!paneHtml.includes('toggle-select-mode') && !paneHtml.includes('folder-toggle-mark'));
  assert.ok(!paneHtml.includes('data-drop-project-folder='), 'project pane is not a drop target');
  assert.ok(!paneHtml.includes('class="scroll project-chat-list" data-drop-folder='), 'chat pane is not a drop target');
  assert.ok(!projectRow(projects[1], 0).includes('toggle-row-check'));
  state.selectedProjectIds.add(projects[1].id);
  assert.ok(projectRow(projects[1], 0).includes('data-action="toggle-row-check"'), 'multi-select shows project checkboxes');
  assert.ok(!/<div class="folder-row[^"]*has-check/.test(projectTree()), 'folders never show checkboxes');
  state.selectedProjectIds.clear();
  const sampleChat = chats.find(chat => chat.projectId === projects[1].id);
  assert.ok(!chatRow(sampleChat).includes('toggle-row-check'));
  state.selectedChatIds.add(sampleChat.id);
  assert.ok(!chatRow(sampleChat).includes('data-action="toggle-row-check"'), 'structural multiselection uses only row highlights and keeps the status slot');
  state.selectedChatIds.clear();
  const list = { querySelectorAll(selector) { return selector.includes('chat-row') ? this.rows : []; } };
  const chatMock = (id, pinned = false) => ({
    dataset: { chat: id },
    closest(selector) {
      if (selector === '.pin-folder') return pinned ? this : null;
      if (selector === '.project-chat-list') return list;
      if (selector === 'section' || selector === '.chat-folder-section') return { querySelectorAll: () => list.rows.filter(row => row.dataset.chat === 'b' || row.dataset.chat === 'c') };
      return null;
    }
  });
  const pinA = chatMock('a', true), rowA = chatMock('a'), rowB = chatMock('b'), rowC = chatMock('c'), rowD = chatMock('d');
  list.rows = [pinA, rowA, rowB, rowC, rowD];
  const ctrlEvent = { ctrlKey:true, metaKey:false, shiftKey:false, preventDefault(){} };
  const shiftEvent = { ctrlKey:false, metaKey:false, shiftKey:true, preventDefault(){} };
  state.selectedChatIds.clear(); state.chatSelectionAnchor = ''; state.selectedChatId = '';
  updateRowSelection('chat', rowB, ctrlEvent);
  updateRowSelection('chat', rowD, shiftEvent);
  assert.deepEqual([...state.selectedChatIds], ['b','c','d'], 'shift range crosses folder sections using the full chat list');
  updateRowSelection('chat', rowA, shiftEvent);
  assert.deepEqual([...state.selectedChatIds], ['a','b'], 'shift replaces the previous range from the anchor');
  state.selectedChatIds.clear(); state.chatSelectionAnchor = '';
  state.selectedChatId = 'a';
  updateRowSelection('chat', rowD, shiftEvent);
  assert.deepEqual([...state.selectedChatIds], ['a','b','c','d'], 'shift from the current chat keeps the earlier selection');
  state.selectedChatIds.clear(); state.chatSelectionAnchor = '';
  state.selectedChatId = 'a';
  updateRowSelection('chat', rowC, ctrlEvent);
  assert.deepEqual([...state.selectedChatIds], ['a','c'], 'ctrl from the current chat adds instead of replacing');
  state.selectedChatIds.clear(); state.chatSelectionAnchor = '';
  const parentKey = chatFolderKey('stock', 'ParentBox');
  const childKey = chatFolderKey('stock', 'ParentBox/ChildBox');
  state.projectId = 'stock';
  state.localChatFolders.add(parentKey);
  state.localChatFolders.add(childKey);
  state.openChatFolders.add(parentKey);
  const nested = renderChatFolderTree([parentKey, childKey], '', [{...chats[0], id:'parent-box-chat', projectId:'stock', folder:'ParentBox'}]);
  assert.ok(nested.includes('data-action="nudge-folder" data-kind="chat"'), 'chat folders expose move buttons');
  assert.ok(nested.includes('nudge-folder') && !nested.includes('new-chat-subfolder') && !nested.includes('data-drag-chat-folder'), 'chat folders retain order buttons; creation moves to context menu and dragging is disabled');
  assert.ok(nested.indexOf('data-drop-folder="ParentBox/ChildBox"') < nested.indexOf('data-chat="parent-box-chat"'), 'subfolders sit above chats');
  createChatFolder('ParentBox', 'Newest');
  assert.equal(chatFolderName([...state.localChatFolders][0]), 'ParentBox/Newest', 'new subfolder is inserted first');
  for (const folderKey of [...state.localChatFolders]) if (chatFolderName(folderKey).startsWith('ParentBox')) state.localChatFolders.delete(folderKey);
  state.openChatFolders.delete(parentKey);
  const folderChat = chats.find(chat => chat.projectId === projects[1].id);
  const dropNode = (attrs = {}, className = '') => ({
    dataset: attrs,
    parentElement: null,
    classList: {
      add(){},
      remove(){},
      contains(name) { return name === className; }
    },
    hasAttribute(name) {
      if (name === 'data-folder') return Object.prototype.hasOwnProperty.call(attrs, 'folder');
      if (name === 'data-drop-folder') return Object.prototype.hasOwnProperty.call(attrs, 'dropFolder');
      if (name === 'data-drop-project-folder') return Object.prototype.hasOwnProperty.call(attrs, 'dropProjectFolder');
      return false;
    },
    closest(selector) {
      if (className === 'folder-node' && selector === '.project-structure .folder-row') {
        const node=this;
        return {dataset:attrs,closest(query){return query === '.folder-row' ? this : query === '.folder-node' ? node : null;}};
      }
      return null;
    }
  });
  const originalChatFolder = folderChat.folder;
  const chatRowTarget = {dataset:{chat:folderChat.id},classList:{add(){},remove(){}},closest(selector){return selector === '.project-chat-list .chat-row[draggable="true"]' ? this : null;}};
  state.selectedChatIds.clear();state.localChatFolders.add(chatFolderKey(folderChat.projectId,'Moved'));
  dispatch('dragstart',{target:chatRowTarget,dataTransfer:{setData(){},effectAllowed:''}});
  dispatch('drop',{target:dropNode({dropFolder:'',projectId:folderChat.projectId},'project-chat-list'),preventDefault(){}});
  assert.equal(folderChat.folder,originalChatFolder,'chat pane background is not a drop target');
  dispatch('dragend',{target:{closest:()=>null}});
  dispatch('dragstart',{target:chatRowTarget,dataTransfer:{setData(){},effectAllowed:''}});
  state.projectId = projects[0].id;
  const chatFolderTarget = dropNode({dropFolder:'Moved',projectId:folderChat.projectId},'chat-folder-section');
  dispatch('drop',{target:chatFolderTarget,preventDefault(){}});
  assert.equal(folderChat.folder,'Moved','structural chat dragging moves into an existing same-project folder');
  state.localChatFolders.delete(chatFolderKey(folderChat.projectId,'Moved'));dispatch('dragend',{target:{closest:()=>null}});
  folderChat.folder = ''; state.projectId = 'stock';
  const draggedProject = projects[1];
  const projectRowTarget = {dataset:{project:draggedProject.id},classList:{add(){},remove(){}},closest(selector){return selector === ".project-structure .project-row[draggable='true']" ? this : null;}};
  const originalProjectFolder = draggedProject.folder;
  dispatch('dragstart',{target:projectRowTarget,dataTransfer:{setData(){},effectAllowed:''}});
  dispatch('drop',{target:dropNode({dropProjectFolder:''},'tree'),preventDefault(){}});
  assert.equal(draggedProject.folder,originalProjectFolder,'project pane background is not a drop target');
  dispatch('dragend',{target:{closest:()=>null}});
  dispatch('dragstart',{target:projectRowTarget,dataTransfer:{setData(){},effectAllowed:''}});
  const projectPinTarget = dropNode({folder:'',folderKey:'auto:pin'},'folder-node');
  dispatch('drop',{target:projectPinTarget,preventDefault(){}});
  assert.ok(!draggedProject.codexPinned, 'dropping onto PIN / STAR never invents local Codex Pin state');
  assert.equal(draggedProject.folder, originalProjectFolder, 'pinning does not move the original project');
  dispatch('dragend',{target:{closest:()=>null}});
  state.localProjectFolders.add('Alpha');
  dispatch('dragstart',{target:{dataset:{dragFolder:'Alpha'},classList:{add(){},remove(){}},closest(selector){return selector === '.project-structure .folder-row[draggable="true"][data-drag-folder]' ? this : null;}},dataTransfer:{setData(){},effectAllowed:''}});
  dispatch('drop',{target:projectPinTarget,preventDefault(){}});
  assert.ok(state.localProjectFolders.has('Alpha') && !state.localProjectFolders.has('auto:pin/Alpha'), 'PIN is not a folder nest target');
  dispatch('dragend',{target:{closest:()=>null}});
  state.localProjectFolders.delete('Alpha');
  dispatch('dragstart',{target:projectRowTarget,dataTransfer:{setData(){},effectAllowed:''}});
  const projectFolderTarget = dropNode({folder:'Project Folder'},'folder-node');
  dispatch('drop',{target:projectFolderTarget,preventDefault(){}});
  assert.equal(draggedProject.folder,'Project Folder','project drop moves into the target folder');
  draggedProject.folder = ''; draggedProject.folders = [];
  state.localProjectFolders.add('Alpha');
  state.localProjectFolders.add('Beta');
  state.localProjectFolders.add('Alpha/Child');
  const projectInAlpha = projects[1];
  projectInAlpha.folder = 'Alpha'; projectInAlpha.folders = ['Alpha'];
  const projectFolderSource = {dataset:{dragFolder:'Alpha'},classList:{add(){},remove(){}},closest(selector){return selector === '.project-structure .folder-row[data-drag-folder]' ? this : null;}};
  dispatch('dragstart',{target:projectFolderSource,dataTransfer:{setData(){},effectAllowed:''},preventDefault(){}});
  assert.equal(draggedFolder?.key,'Alpha','an ordinary Projects folder starts its own drag session');
  endDrag();
  assert.ok(moveProjectFolder('Alpha','Beta'));
  assert.ok(state.localProjectFolders.has('Beta/Alpha'),'right-click folder move can change parent');
  assert.ok(state.localProjectFolders.has('Beta/Alpha/Child'),'nested project folder paths rewrite with the parent');
  assert.ok(!state.localProjectFolders.has('Alpha'));
  assert.deepEqual(projectFolders(projectInAlpha),['Beta/Alpha']);
  projectInAlpha.folder = ''; projectInAlpha.folders = [];
  state.localProjectFolders.delete('Beta/Alpha'); state.localProjectFolders.delete('Beta/Alpha/Child'); state.localProjectFolders.delete('Beta');
  state.localProjectFolders = new Set(['Beta','Alpha']);
  assert.ok(reorderProjectFolder('Alpha','Beta','before'));
  assert.deepEqual([...state.localProjectFolders].filter(path => path === 'Alpha' || path === 'Beta'),['Alpha','Beta'], 'up moves a folder above its sibling');
  assert.equal(reorderProjectFolder('Alpha','Beta','before'),false,'dropping at the original position does not save a change');
  assert.ok(reorderProjectFolder('Alpha','Beta','after'));
  assert.deepEqual([...state.localProjectFolders].filter(path => path === 'Alpha' || path === 'Beta'),['Beta','Alpha'], 'down moves a folder below its sibling');
  state.localProjectFolders = new Set(['Beta','Gamma','Alpha']);
  assert.ok(reorderProjectFolder('Alpha','Beta','before'));
  assert.deepEqual([...state.localProjectFolders].filter(path => path === 'Alpha' || path === 'Beta' || path === 'Gamma'),['Alpha','Beta','Gamma'], 'top stays below auto folders and first among custom folders');
  assert.equal(reorderProjectFolder('Alpha','Beta','before'),false,'the first folder is already here');
  assert.ok(reorderProjectFolder('Alpha','Gamma','after'));
  assert.deepEqual([...state.localProjectFolders].filter(path => path === 'Alpha' || path === 'Beta' || path === 'Gamma'),['Beta','Gamma','Alpha'], 'bottom moves a folder last among custom folders');
  assert.equal(reorderProjectFolder(AUTO_PROJECT_PIN_KEY,'Alpha','before'),false,'PIN cannot move');
  assert.equal(reorderProjectFolder('Alpha',AUTO_PROJECT_FOLDER_KEY,'before'),false,'ordinary folders cannot be inserted above 项目');
  assert.equal(nudgeFolder('chat', autoChatPinKey('stock'), 1), false, 'chat PIN cannot be moved');
  assert.equal(nudgeFolder('chat', autoChatFolderKey('stock'), -1), false, '对话 cannot be moved');
  const treeMarkup = projectTree();
  assert.ok(treeMarkup.includes('data-drag-folder="Alpha" draggable="true"')&&!treeMarkup.includes('data-action="nudge-folder" data-kind="project"'),'Projects folders replace the four move buttons with dragging');
  assert.ok(treeMarkup.indexOf('data-folder-key="auto:projects"') < treeMarkup.indexOf('data-drag-folder="Beta"'),'项目 stays ahead of the custom folders after reorder');
  assert.ok(moveProjectFolder('Alpha','Beta'));
  assert.ok(state.localProjectFolders.has('Beta/Alpha'), 'folder parent move stays available without dragging');
  state.localProjectFolders.delete('Beta/Alpha'); state.localProjectFolders.delete('Beta');
  const chatFolderNameA = 'Sprint';
  const chatFolderNameB = 'Archive';
  const chatFolderKeyA = chatFolderKey(folderChat.projectId, chatFolderNameA);
  state.localChatFolders.add(chatFolderKeyA);
  state.localChatFolders.add(chatFolderKey(folderChat.projectId, chatFolderNameB));
  state.localChatFolders.add(chatFolderKey(folderChat.projectId, chatFolderNameA + '/Notes'));
  folderChat.folder = chatFolderNameA;
  const chatFolderSource = {dataset:{dragChatFolder:chatFolderKeyA},classList:{add(){},remove(){}},closest(selector){return selector === '.folder-view-block .chat-folder-head[draggable="true"][data-drag-chat-folder]' ? this : (selector === '[data-project-id]' ? {dataset:{projectId:folderChat.projectId}} : null);}};
  dispatch('dragstart',{target:chatFolderSource,dataTransfer:{setData(){},effectAllowed:''}});
  assert.equal(draggedFolder,null,'structural chat folders cannot become drag sources');
  const chatFolderNest = dropNode({dropFolder:chatFolderNameB,projectId:folderChat.projectId},'chat-folder-section');
  dispatch('drop',{target:chatFolderNest,preventDefault(){}});
  assert.ok(state.localChatFolders.has(chatFolderKeyA),'disabled drag leaves folder unchanged');
  assert.ok(moveChatFolder(chatFolderKeyA,chatFolderNameB),'right-click move retains folder nesting');
  assert.ok(state.localChatFolders.has(chatFolderKey(folderChat.projectId, chatFolderNameB + '/' + chatFolderNameA)),'chat folder nests under the chosen target');
  assert.ok(state.localChatFolders.has(chatFolderKey(folderChat.projectId, chatFolderNameB + '/' + chatFolderNameA + '/Notes')),'nested chat folder paths rewrite with the parent');
  assert.equal(folderChat.folder, chatFolderNameB + '/' + chatFolderNameA);
  folderChat.folder = '';
  for (const key of [...state.localChatFolders]) if (chatFolderName(key).includes(chatFolderNameA) || chatFolderName(key) === chatFolderNameB) state.localChatFolders.delete(key);
  assert.ok(projectTree().includes('class="folder-node"') && projectTree().includes('data-drag-folder='), 'project folders wrap children as drop targets');
  assert.ok(!/<div class="folder-row[^"]*">\s*<span class="row-status"/.test(projectTree()), 'folder rows do not use the item status indent');
`, context);
vm.runInContext(`
  state.tab = 'project'; render();
  assert.ok(document.getElementById('app').innerHTML.includes('single-pane'));
  assert.ok(!document.getElementById('app').innerHTML.includes('class="chat-pane'));
  state.tab = 'timeline'; render();
  assert.equal(state.tab,'project','main view stays on Projects even with an old Chats selection');
  assert.ok(document.getElementById('app').innerHTML.includes('projects-workspace'));
  assert.ok(!document.getElementById('app').innerHTML.includes('class="workspace-pane chat-pane'));
  assert.ok(renderChatPane().includes('chats-workspace'),'Chats rendering stays available for future restoration');
  assert.ok(!renderChatPane().includes('toggle-chats-dock'));
  const synthetic = {id:'synthetic:test',synthetic:true,name:'无项目对话',folder:'',count:0,order:999,pathValid:false};
  projects.push(synthetic);
  assert.ok(projectTree().includes('special-project'));
  assert.equal(projectTree().includes('PIN / STAR'),projects.some(project=>!project.synthetic&&(project.codexPinned||projectStarred(project))),'project priority group follows actual membership');
  projects.pop();
  projects.push({...projects[0],id:'long-project',name:'1234567890123456789012345'});
  assert.equal(projectLabelWidth(),20,'project tag column is capped at 20 display cells');
  projects.pop();
  const data = Object.fromEntries(CONFIG_KEYS.map(key=>[key,localStorage.getItem(key)]));
  assert.equal(validateConfiguration({version:1,data})[PREFERENCES_KEY],data[PREFERENCES_KEY]);
  const stock = projects.find(project => project.id === 'stock');
  const sample = chats.find(chat => chat.projectId === 'stock');
  const previousFolder = {folder:stock.folder, folders:[...projectFolders(stock)], chatFolder:sample.folder, projectStar:projectStarred(stock), chatStar:chatStarred(sample), locals:[...state.localProjectFolders], chats:[...state.localChatFolders], recentIncluded:[...state.recentIncludedChatIds], recentExcluded:[...state.recentExcludedChatIds]};
  stock.folder = 'Alpha'; stock.folders = ['Alpha'];
  sample.folder = 'Work';
  state.starredProjectIds.add(stock.id); sample.starred = true;
  state.localProjectFolders.add('Alpha');
  state.localChatFolders.add(chatFolderKey('stock','Work'));
  state.recentIncludedChatIds.add('manual-recent-test');
  state.recentExcludedChatIds.add('manual-excluded-test');
  saveFolders();
  const persistedFolders = localStorage.getItem(FOLDERS_KEY);
  assert.ok(!persistedFolders.includes('regionEnteredAt') && !persistedFolders.includes('"region"'), 'folder persistence omits runtime sort state');
  assert.ok(!('openFolders' in JSON.parse(persistedFolders)) && !('openChatFolders' in JSON.parse(persistedFolders)), 'folder persistence omits transient open-state');
  const exported = configurationDocument();
  assert.equal(exported.version, 1);
  assert.deepEqual(exported.folders.projectFolders.filter(name => name === 'Alpha'), ['Alpha']);
  assert.ok(exported.folders.projects.some(item => item.id === 'stock' && item.folder === 'Alpha'));
  assert.ok(exported.folders.chats.some(item => item.id === sample.id && item.folder === 'Work'));
  assert.ok(exported.folders.chatFolders.some(item => item.project === 'stock' && item.path === 'Work'));
  assert.ok(!JSON.stringify(exported.folders).includes('auto:'), 'auto PIN/项目/对话 folders are not exported');
  assert.ok(!JSON.stringify(exported).includes('pinnedProjectIds') && !JSON.stringify(exported).includes('recycledChatFolders'), 'legacy local pin and recycle are not exported');
  const imported = validateConfiguration({version:1, data:documentToStorage(exported)});
  const restored = JSON.parse(imported[FOLDERS_KEY]);
  assert.equal(restored.projects.stock.folder, 'Alpha');
  assert.equal(restored.chats[sample.id].folder, 'Work');
  assert.ok(restored.localProjectFolders.includes('Alpha'));
  assert.ok(restored.localChatFolders.includes(chatFolderKey('stock','Work')));
  assert.ok(restored.recentIncludedChatIds.includes('manual-recent-test'));
  assert.ok(restored.recentExcludedChatIds.includes('manual-excluded-test'));
  assert.deepEqual(restored.recycledChatFolders, []);
  assert.ok(restored.starredProjectIds.includes(stock.id));
  assert.equal(restored.chats[sample.id].starred, true);
  stock.folder = previousFolder.folder; stock.folders = previousFolder.folders;
  sample.folder = previousFolder.chatFolder;
  previousFolder.projectStar ? state.starredProjectIds.add(stock.id) : state.starredProjectIds.delete(stock.id); sample.starred = previousFolder.chatStar;
  state.localProjectFolders = new Set(previousFolder.locals);
  state.localChatFolders = new Set(previousFolder.chats);
  state.recentIncludedChatIds = new Set(previousFolder.recentIncluded);
  state.recentExcludedChatIds = new Set(previousFolder.recentExcluded);
  assert.throws(()=>validateConfiguration({version:1,data:{'codex.auth':'secret'}}));
  assert.throws(()=>validateConfiguration({version:1,data:{[FOLDERS_KEY]:'{"chats":{"bad":{"folder":123}}}'}}));
  assert.ok(!CONFIG_KEYS.some(key=>key.includes('preview')),'config exports do not include chat output');
  assert.equal(typeof showChatTip,'undefined','chat metadata tooltip is removed');
  assert.ok(chatPreviewIcon(example).includes('#i-preview'));
  const items=[{kind:'process',text:'Used tools',offset:1},{kind:'user',text:'OK. 上面这些修改点汇总一下吧',offset:2},{kind:'assistant',text:'正在检查',offset:3},{kind:'process',text:'Used tools',offset:4},{kind:'assistant',text:'检查完毕',offset:5},{kind:'interruption',text:'补充',offset:6},{kind:'assistant',text:'收到',offset:7}];
  const groups=previewGroups(items);
  assert.equal(groups.length,1);
  const row=previewRow(groups[0],true);
  assert.ok(row.includes(items[1].text) && !row.includes('Used tools'));
  const thread=previewThread(groups[0]);
  assert.equal((thread.match(/class="preview-message assistant"/g)||[]).length,2);
  assert.ok(thread.indexOf('正在检查') < thread.indexOf('Used tools') && thread.slice(thread.indexOf('正在检查'),thread.indexOf('检查完毕')).indexOf('</article>')===-1);
  assert.equal(previewGroups([{kind:'user',offset:9,text:'',attachments:[{name:'说明.pdf'}]}])[0].title,'说明.pdf');
  const prompt='图2：标题应显示用户对话。'+String.fromCharCode(10)+'图1：请完整显示。';
  const attachments=[{name:'第一张.png',image:true,at:prompt.length},{name:'说明.pdf',at:3},{name:'第二张.png',image:true,at:1}];
  const [withImages]=previewGroups([{kind:'user',offset:11,text:prompt,attachments}]);
  assert.equal(withImages.title,prompt);
  const expanded=previewThread(withImages);
  const expected=['data-index="0" data-image','data-index="2" data-image',prompt.slice(0,3),'说明.pdf',prompt.slice(3)];
  let last=-1;
  for(const part of expected){
    const next=expanded.indexOf(part);
    assert.ok(next>last,'preview content order: '+part);
    last=next;
  }
  assert.ok(previewRow({key:10,title:'<tag>'},false).includes('&lt;tag&gt;'));
`,context);
vm.runInContext(`
  state.tab = 'project';
  const makeFilter = () => {
    const search = {value:'',dataset:{input:'picker-query',pickerId:'recent-project'}};
    const choices = [{textContent:'StockToolNew',hidden:false},{textContent:'GitManager',hidden:false}];
    const menu = {hidden:true,classList:{toggle(){}},getBoundingClientRect(){return {bottom:200};},querySelector(selector){return selector === '[data-input="picker-query"]' ? search : null;},querySelectorAll(selector){return selector === '.project-choice' ? choices : [];},closest(){return picker;}};
    const trigger = {attributes:{},setAttribute(name,value){this.attributes[name]=value;},getAttribute(name){return this.attributes[name];},closest(){return picker;}};
    const picker = {dataset:{picker:'recent-project'},querySelector(selector){return selector === '.picker-menu' ? menu : selector === '.picker-trigger' ? trigger : selector === '[data-input="picker-query"]' ? search : null;}};
    return {menu,search,choices,trigger,picker};
  };
  let filter = makeFilter(), markup = '';
  Object.defineProperty(document.getElementById('app'),'innerHTML',{configurable:true,get(){return markup;},set(value){markup=value; filter=makeFilter();}});
  document.querySelector = selector => selector === '.picker-menu:not([hidden])' && !filter.menu.hidden ? filter.menu : selector === '[data-picker="recent-project"]' ? filter.picker : null;
  document.querySelectorAll = selector => selector === '.picker-menu:not([hidden])' && !filter.menu.hidden ? [filter.menu] : selector === '.picker' ? [filter.picker] : [];
  togglePicker(filter.trigger);
  filter.search.value = 'stock';
  render();
  assert.equal(filter.menu.hidden,false,'project filter stays open after a full rerender');
  assert.equal(filter.search.value,'stock','project filter search survives a full rerender');
  assert.equal(filter.choices[0].hidden,false,'matching projects remain visible');
  assert.equal(filter.choices[1].hidden,true,'nonmatching projects remain filtered');
  render();
  assert.equal(filter.menu.hidden,false,'project filter stays open across repeated refreshes');
  assert.equal(filter.search.value,'stock');
  closePicker();
  render();
  assert.equal(filter.menu.hidden,true,'explicitly closed filter stays closed after rerender');
`,context);
await vm.runInContext(`(async () => {
  const calls = [];
  const savedChats = chats;
  const savedTimers = syncLiveTimers;
  const savedRecentRefresh = refreshRecentWindow;
  const savedLoad = loadNativeSnapshot;
  const savedQuota = refreshLiveRateLimits;
  const savedNativeLoaded = nativeLoaded;
  const savedPreviewChatId = previewChatId;
  const savedSignature = nativeSourceSignature;
  const reset = () => {
    pendingActivityIds.clear(); pendingHistoryIds.clear(); pendingHistoryRefresh = false;
    pendingFullRefresh = false; pendingCatalogRefresh = false; sourceRefreshTimer = 0;
    calls.length = 0; timeouts.length = 0;
  };
  try {
    nativeLoaded = true;
    chats = [{id:'active-1',working:true},{id:'active-2',working:true},{id:'idle',working:false}];
    syncLiveTimers = () => {};
    refreshRecentWindow = () => {};
    loadNativeSnapshot = async catalogOnly => calls.push({command:catalogOnly ? 'get_catalog_snapshot' : 'get_snapshot'});
    refreshLiveRateLimits = async () => calls.push({command:'quota'});
    nativeInvoke = async (command,args) => { calls.push({command,args}); return {chats:[]}; };
    reset();
    queueSourceRefresh({threads:['active-1','active-2']});
    await flushSourceRefresh();
    assert.equal(calls.length,1);
    assert.deepEqual(calls[0].args.threadIds.sort(),['active-1','active-2']);
    assert.deepEqual(calls[0].args.historyIds.sort(),['active-1','active-2']);
    reset();
    chats.forEach(chat => chat.working = false);
    queueSourceRefresh({history:true});
    await flushSourceRefresh();
    assert.equal(calls[0].command,'get_chat_activity');
    assert.equal(calls[0].args.historyChanged,true);
    assert.equal(calls[0].args.threadIds.length,0,'idle history changes only compare status summaries');
    reset();
    chats[0].working = true;
    queueLiveActivity();
    await flushSourceRefresh();
    assert.equal(calls[0].args.historyIds.length,0,'working chats without questions do not poll history');
    assert.equal(calls[0].args.historyChanged,false);
    reset();
    chats[1].working = true;
    syncLiveTimers = savedTimers;
    savedTimers();
    const oldActivityTick = intervals[activityCheckTimer-1];
    queueSourceRefresh({history:true});
    await flushSourceRefresh();
    assert.deepEqual(calls[0].args.threadIds.sort(),['active-1','active-2'],'history notifications also check confirmed working chats');
    assert.ok(oldActivityTick.cancelled && intervals[activityCheckTimer-1]!==oldActivityTick,'a successful shared refresh moves the fallback deadline');
    chats.forEach(chat => chat.working = false);
    savedTimers();
    syncLiveTimers = () => {};
    reset();
    for (const working of [false, true]) {
      chats = [nativeChat({id:'waiting',title:'Waiting',waitingForInput:true},0),nativeChat({id:'idle',title:'Idle'},1)];
      nativeInvoke = async (command,args) => {
        calls.push({command,args});
        return {chats:[{id:'waiting',title:'Waiting',working,waitingForInput:false,executionStatus:working?'inProgress':'completed'}]};
      };
      savedTimers();
      assert.equal(activityCheckTimer,0,'an idle question has no one-second status poll');
      const timer = intervals[questionCheckTimer-1];
      assert.equal(timer.milliseconds, 5000, 'pending questions have a five-second fallback');
      savedTimers();
      assert.equal(intervals[questionCheckTimer-1],timer,'regular renders preserve the fallback deadline');
      timer.callback();
      await flushSourceRefresh();
      assert.deepEqual(calls[0].args.historyIds,['waiting']);
      assert.deepEqual(calls[0].args.threadIds,['waiting']);
      assert.equal(chats[0].waitingForInput,false,'card answer alone clears the question');
      assert.equal(chats[0].working,working,'answer displays the actual execution state');
      assert.ok(!chatWorkStatus(chats[0]).includes('waiting-input'));
      savedTimers();
      assert.ok(timer.cancelled && !questionCheckTimer,'last answer cancels the fallback even if the chat is working');
      reset();
    }
    chats = ['answered','pending'].map((id,index) => nativeChat({id,title:id,working:index===0,waitingForInput:true},index));
    nativeInvoke = async (command,args) => {
      calls.push({command,args});
      return {chats:[{id:'answered',title:'answered',working:true,waitingForInput:false}]};
    };
    savedTimers();
    const sharedFallback = intervals[questionCheckTimer-1];
    intervals[activityCheckTimer-1].callback();
    assert.equal(pendingHistoryIds.size,0,'working ticks do not reread question history');
    queueSourceRefresh({threads:['answered']});
    await flushSourceRefresh();
    assert.equal(state.syncError,'');
    assert.equal(chats[0].waitingForInput,false);
    savedTimers();
    assert.equal(intervals[questionCheckTimer-1],sharedFallback,'the other pending question keeps its deadline');
    sharedFallback.callback();
    assert.deepEqual([...pendingHistoryIds],['pending'],'answered chats drop out of subsequent fallback checks');
    reset();
    chats = [{id:'active-1',working:false},{id:'active-2',working:false},{id:'idle',working:false}];
    nativeInvoke = async (command,args) => { calls.push({command,args}); return {chats:[]}; };
    queueSourceRefresh({catalog:true,threads:['new-thread']});
    await flushSourceRefresh();
    assert.equal(calls[0].command,'get_catalog_snapshot');
    assert.deepEqual(calls[1].args.threadIds,['new-thread']);
    assert.deepEqual(calls[1].args.historyIds,['new-thread']);
    reset();
    nativeInvoke = async () => { throw new Error('temporary history lock'); };
    queueSourceRefresh({threads:['idle'],history:true});
    await flushSourceRefresh();
    assert.ok(pendingActivityIds.has('idle') && pendingHistoryIds.has('idle') && pendingHistoryRefresh);
    assert.equal(pendingFullRefresh,false);
    assert.ok(timeouts.some(timer => timer.callback === flushSourceRefresh && timer.milliseconds === 1500),'failed terminal reads get a delayed local retry');
    nativeInvoke = async (command,args) => { calls.push({command,args}); return {chats:[]}; };
    await flushSourceRefresh();
    assert.equal(calls[0].args.historyChanged,true);
    reset();
    document.hidden = true;
    chats[0].waitingForInput = true;
    savedTimers();
    assert.equal(questionCheckTimer,0);
    queueSourceRefresh({threads:['idle'],history:true});
    await flushSourceRefresh();
    assert.equal(calls.length,0);
    assert.equal(timeouts.length,0,'hidden windows do not schedule retries');
    document.hidden = false;
    for (const callback of handlers.get('visibilitychange') || []) callback();
    assert.ok(pendingHistoryIds.has('active-1'),'becoming visible checks outstanding questions immediately');
    assert.equal(pendingFullRefresh,false,'visibility resume does not rescan execution history');
    assert.ok(pendingActivityIds.has('idle') && pendingHistoryRefresh);
    assert.ok(calls.some(call=>call.command==='quota'),'quota refresh stays independent on resume');
    await flushSourceRefresh();
    assert.deepEqual(calls.map(call=>call.command).filter(command=>!['quota','align_chat_list'].includes(command)),['get_chat_tree','get_chat_activity']);
    reset();
    isPreviewWindow = true;
    previewChatId = 'idle';
    savedTimers();
    assert.equal(questionCheckTimer,0,'preview ignores pending questions in other chats');
    chats[2].waitingForInput = true;
    savedTimers();
    assert.equal(previewRefreshTimer,0,'idle preview does not poll every second');
    const previewFallback = intervals[questionCheckTimer-1];
    previewFallback.callback();
    assert.deepEqual([...pendingHistoryIds],['idle']);
    document.hidden = true;
    savedTimers();
    assert.ok(previewFallback.cancelled && !questionCheckTimer,'hidden preview stops the fallback');
    document.hidden = false;
    reset();
    queueSourceRefresh({history:true,threads:['active-1']});
    await flushSourceRefresh();
    assert.deepEqual(calls[0].args.threadIds,['idle'],'preview history supplements only its target chat');
    assert.deepEqual(calls[0].args.historyIds,['idle']);
    assert.equal(calls[0].args.historyChanged,false,'preview does not consume the shared history baseline');
    reset();
    queueSourceRefresh({full:true});
    assert.equal(pendingFullRefresh,false,'preview recovery never resets the shared history baseline');
    assert.ok(pendingCatalogRefresh && pendingActivityIds.has('idle'));
    nativeLoaded = false;
    await flushSourceRefresh();
    assert.equal(calls[0].command,'get_catalog_snapshot','preview events during initialization preserve the shared history baseline');
    reset();
    nativeLoaded = false;
    const initialPreviewSnapshot = {state:'Ready',error:null,projects:[],chats:[]};
    nativeSourceSignature = JSON.stringify(initialPreviewSnapshot);
    nativeInvoke = async command => { calls.push({command}); return initialPreviewSnapshot; };
    await savedLoad();
    assert.equal(calls[0].command,'get_catalog_snapshot','preview initialization reuses the backend catalog/cache');
  } finally {
    chats = savedChats; syncLiveTimers = savedTimers; refreshRecentWindow = savedRecentRefresh; loadNativeSnapshot = savedLoad;
    refreshLiveRateLimits = savedQuota; nativeLoaded = savedNativeLoaded; nativeInvoke = undefined;
    isPreviewWindow = false; previewChatId = savedPreviewChatId; nativeSourceSignature = savedSignature;
    document.hidden = false; reset();
  }
})()`,context);
await vm.runInContext(`(async () => {
  const savedRender = render, savedPort = state.remoteDebuggingPort, savedTheme = state.theme, savedConfirm=showAppConfirm;
  const calls = [];
  const confirmations=[];
  const change = handlers.get('change').at(-1);
  const target = value => ({id:'',dataset:{input:'remote-debugging-port'},value});
  try {
    render = () => {};
    showAppConfirm = options => confirmations.push(options);
    nativeInvoke = async (command,args) => calls.push({command,args});
    await change({target:target('9222')});
    assert.equal(state.remoteDebuggingPort,9222);
    assert.equal(calls[0].command,'save_tool_config');
    assert.equal(calls[0].args.config.remoteDebuggingPort,9222);
    assert.equal(confirmations.length,1,'a saved port change asks before restarting');
    assert.equal(confirmations[0].danger,false);
    assert.ok(confirmations[0].note.includes('重启 Pane 后生效'));
    await change({target:target('9222')});
    assert.equal(confirmations.length,1,'unchanged port does not ask or save again');
    assert.equal(calls.length,1,'cancel or no confirmation keeps the process running');
    assert.equal(configurationDocument().appearance.remoteDebuggingPort,9222);
    for (const value of ['', '-1', '65536', '1.5']) await change({target:target(value)});
    assert.equal(calls.length,1,'invalid ports never reach the backend');
    assert.equal(state.remoteDebuggingPort,9222);
    await assert.rejects(applyImportedAppearance({appearance:{remoteDebuggingPort:65536}}));
    nativeInvoke = async () => { throw new Error('settings write failed'); };
    await change({target:target('9333')});
    assert.equal(state.remoteDebuggingPort,9222,'failed saves retain the last saved port');
    assert.equal(confirmations.length,1,'failed saves do not offer restart');
    nativeInvoke = async (command,args) => calls.push({command,args});
    await change({target:target('0')});
    assert.equal(state.remoteDebuggingPort,0);
    assert.equal(confirmations.length,2,'disabling debugging also asks to restart');
    await confirmations[1].onConfirm();
    assert.equal(calls.at(-1).command,'restart_app','only confirmation restarts the app');
    calls.length = 0;
    nativeInvoke = async (command,args) => calls.push({command,args});
    await applyImportedAppearance({appearance:{theme:'light',themeFamily:'ayu',fontRowBold:false}});
    assert.equal(state.theme,'light');
    assert.equal(toolConfig().themeFamily,undefined,'legacy imports keep the mode while ignoring the retired palette');
    assert.equal(toolConfig().fontRowBold,false);
    assert.equal(configurationDocument().appearance.fontRowBold,false);
  } finally { render = savedRender; showAppConfirm=savedConfirm; state.remoteDebuggingPort = savedPort; state.theme = savedTheme; state.fontRowBold=true; nativeInvoke = undefined; }
})()`,context);
vm.runInContext(`
  const savedQuery = document.querySelector;
  const panel = {clientWidth:504,style:{setProperty(name,value){this[name]=value;}}};
  const savedWidths = Object.fromEntries(Object.values(PANEL_WIDTH_KEYS).map(key=>[key,state[key]]));
  try {
    document.querySelector = () => panel;
    for (const key of Object.values(PANEL_WIDTH_KEYS)) state[key] = 100;
    for (const [type,config] of Object.entries(PANEL_WIDTH_CONFIG)) {
      resizeColumn(type,32);
      assert.equal(state[config.key],32,'each column can shrink below the old minimum');
      resizeColumn(type,-1);
      assert.equal(state[config.key],24,'each column retains a small usable minimum');
      assert.equal(panel.style[config.variable],'24px');
    }
    assert.ok(!renderProjectPane().includes('data-resize="project-chat-time"'),'structural Chats has no old time-column handle');
    const handle = {dataset:{resize:'project-recent-project'},classList:{add(){},remove(){}},closest(selector){return selector === '[data-resize]' ? this : panel;}};
    const target = {closest(selector){return selector === '[data-resize]' ? handle : null;}};
    handlers.get('pointerdown').at(-1)({target,clientX:100,clientY:0,preventDefault(){}});
    for(const handler of handlers.get('pointermove'))handler({target,clientX:116,clientY:0});
    handlers.get('pointerup').at(-1)({});
    assert.equal(state.projectRecentProjectWidth,40,'dynamic project column uses the existing drag handler');
    handlers.get('keydown').at(-1)({target:handle,key:'ArrowLeft',preventDefault(){}});
    assert.equal(state.projectRecentProjectWidth,24,'dynamic project column supports keyboard resizing');
    assert.equal(JSON.parse(localStorage.getItem(PREFERENCES_KEY)).projectRecentProjectWidth,24,'dynamic project width is persisted');
    assert.ok(validateConfiguration({version:1,data:{[PREFERENCES_KEY]:JSON.stringify({projectRecentTimeWidth:32})}}),'old time widths are still accepted on import');
    assert.ok(validateConfiguration({version:1,data:{[PREFERENCES_KEY]:JSON.stringify({projectChatTimeWidth:0})}}),'auto column width remains importable');
  } finally { document.querySelector = savedQuery; Object.assign(state,savedWidths); }
`,context);
await vm.runInContext(`(async () => {
  const savedChats = chats, savedSelected = state.selectedChatId, savedHover = hoveredChatId;
  const savedGet = document.getElementById, savedInvoke = nativeInvoke, savedMetricsWindow = isMetricsWindow, savedAuxiliaryWindow = isAuxiliaryWindow, savedNow=Date.now;
  const dialog = {innerHTML:'',open:false,setAttribute(){},show(){this.open=true;},showModal(){throw new Error('native details must not use a modal');},close(){this.open=false;}};
  const summary = {ttftMs:1800,requestSpeed:61.6,tokenSpeed:61.6,requestCoverage:0.862,timedRequestCount:61,modelMs:1600,cacheHitRate:0.934,coverage:0.862,validRequestCount:61,requestCount:82,inputTokens:1000,cachedInputTokens:934,outputTokens:100,reasoningOutputTokens:20,generationMs:1600,durationMs:8000,toolWaitMs:4000,turnCount:1,completedTurnCount:1,activityCount:7};
  const fixture = id => ({threadId:id,title:'<script>unsafe</script>',cwd:'C:/<project>',model:'model',complete:true,warnings:[],latestTurnId:'latest',latestRequest:{...summary},summary:{...summary,outputTokens:999,tokenSpeed:10},turns:[{turnId:'latest',recentRequestSpeed:61.6,startedAt:1700000000000,status:'completed',metrics:{...summary},requests:[{responseId:'<request>',included:false,excludedReason:'缺少输出起点',outputTokens:3}],activities:[{type:'tool',label:'<tool>',detail:'<img src=x onerror=alert(1)>',at:1700000000000}]}],tools:[],subagents:[{threadId:'child',name:'<child>',summary:null,status:'completed'}]});
  try {
    setLanguage('zh');
    assert.equal(metricsCompact(summary),'1.8s·62t/s·93.40%');
    assert.equal(metricsCompact(null),'—·—·—');
    assert.equal(metricsCompact({ttftMs:0,requestSpeed:0,cacheHitRate:0}),'0.0s·0t/s·0.00%','zero is present; null is missing');
    assert.equal(metricsCompact({ttftMs:NaN,tokenSpeed:Infinity,cacheHitRate:null}),'—·—·—');
    const data = fixture('first');
    assert.equal(metricsScope(data).outputTokens,100,'default scope is latest turn');
    assert.equal(metricsScope(data,'all').outputTokens,999,'conversation total remains available explicitly');
    assert.equal(metricsScope({...data,latestTurnId:'missing'}),null,'no completed turn must not fall back to totals');
    assert.equal(metricsScope(undefined),null);
    assert.equal(metricsScope(data,'latest').outputTokens,100,'individual turn remains available');
    const html = chatMetricsMarkup(data);
    const mixedFirstToken=metricsSelectionMarkup({...data,summary:{...summary,ttftMs:1000,ttftEstimated:false,ttftMedianMs:1000,ttftSampleCount:1,firstVisibleMs:2000}},'all');
    assert.ok(mixedFirstToken.includes('<dt>原生首 token</dt><dd>1.000s</dd>'));
    assert.ok(mixedFirstToken.includes('<dt>首条可见回复（估算）</dt><dd>2.000s</dd>'));
    assert.ok(mixedFirstToken.includes('<dt>首 token 中位数</dt><dd>1.000s</dd>')&&mixedFirstToken.includes('<dt>首 token 样本数</dt><dd>1</dd>'));
    const costTotals = {input:1000,cached:900,output:100,reasoning:20,requests:2,unpricedRequests:0,estimatedRequests:1,costUsd:0.01};
    const costData = {...data,consumption:{totals:costTotals,priceDate:'2026-10-23'},turns:[{...data.turns[0],consumption:costTotals,requests:[{...data.turns[0].requests[0],costUsd:0.003}]}],subagents:[{...data.subagents[0],consumption:{totals:{...costTotals,costUsd:0.02}}}]};
    const costHtml = chatMetricsMarkup(costData);
    assert.ok(costHtml.includes('本对话消耗（全部已结算请求）') && costHtml.includes('≈$0.0100'));
    assert.ok(!costHtml.includes('≈$0.0030') && costHtml.includes('≈$0.0200'),'request details are removed while turn and subagent costs remain');
    assert.equal(metricsCostMoney({requests:2,unpricedRequests:2,costUsd:0}),'—','unknown prices are not shown as free');
    assert.equal(metricsCostMoney({requests:2,unpricedRequests:1,costUsd:.01}),'≈$0.0100 + 未计价');
    assert.equal(metricsCostMoney(null),'—');
    const modeMarkup = serviceTier => chatMetricsMarkup({...data,turns:[{...data.turns[0],model:'test-model',effort:'high',serviceTier}]});
    for (const tier of ['priority','fast']) {
      assert.ok(modeMarkup(tier).includes('<td>test-model / high · Fast</td>'),'Fast is shown next to the model for the recorded turn');
    }
    for (const tier of ['default',null,undefined,'unrecognized']) {
      assert.ok(modeMarkup(tier).includes('<td>test-model / high</td>'),'ordinary and unknown tiers add no visible label');
      assert.ok(!modeMarkup(tier).includes(' · Fast'),'missing or unrecognized configuration cannot imply Fast');
    }
    const unorderedTurns = [
      {...data.turns[0],turnId:'older',startedAt:1000},
      {...data.turns[0],turnId:'newest',startedAt:3000},
      {...data.turns[0],turnId:'middle',startedAt:2000},
      {...data.turns[0],turnId:'unknown',startedAt:null},
    ];
    const orderedHtml = chatMetricsMarkup({...data,turns:unorderedTurns});
    assert.deepEqual([...orderedHtml.matchAll(/<option value="([^"]+)"/g)].map(match => match[1]), ['all','newest','middle','older','unknown']);
    assert.deepEqual([...orderedHtml.matchAll(/data-scope="([^"]+)"/g)].map(match => match[1]), ['newest','middle','older','unknown']);
    assert.deepEqual(unorderedTurns.map(turn => turn.turnId), ['older','newest','middle','unknown'], 'display sorting does not mutate the source turns');
    assert.ok(html.includes('&lt;script&gt;unsafe&lt;/script&gt;') && !chatMetricsMarkup(data,'latest').includes('onerror'),'titles are escaped and activity bodies are absent');
    assert.ok(html.includes('<dt>活动记录数</dt><dd>7</dd>'));
    assert.ok(!html.includes('请求明细')&&!html.includes('metrics-activity'),'removed detail lists are never rendered');
    {
      const guarded={...data.turns[0]};
      Object.defineProperty(guarded,'requests',{get(){throw Error('removed request details must not be read');}});
      Object.defineProperty(guarded,'activities',{get(){throw Error('removed activity details must not be read');}});
      assert.ok(chatMetricsMarkup({...data,turns:[guarded]}).includes('活动记录数'));
      const large=Array.from({length:10000},(_,i)=>({...data.turns[0],turnId:'large-'+i,startedAt:i}));
      const bounded=chatMetricsMarkup({...data,turns:large,turnTotal:10000,turnOffset:0,detailRevision:'1'});
      assert.equal([...bounded.matchAll(/data-scope="/g)].length,50,'ten thousand turns create at most fifty rows');
      assert.equal([...bounded.matchAll(/<option /g)].length,51,'the selector is bounded with the same page');
      assert.ok(bounded.includes('1–50 / 10,000'));
    }
    assert.ok(html.includes('工具统计（全会话）') && html.includes('子智能体（各自全会话）'),'tools and subagents declare their own scope');
    assert.ok(!chatMetricsMarkup({...data,subagents:[]}).includes('子智能体（各自全会话）'),'leaf chats omit the entire child section');
    assert.ok(metricsAgentsMarkup(data).includes('<td>…</td>'),'metadata-only children show loading');
    assert.ok(!chatMetricsMarkup(data,'latest').includes('缺少输出起点') && html.includes('data-metrics-action="agent"'));
    const tipMetrics={...summary,ttftMs:1000,firstVisibleMs:15700,durationMs:507400,toolWaitMs:73000,modelWaitMs:12300,generationElapsedMs:1600,modelMs:987654,recordedOutputTokens:3920,modelElapsedMs:100000,tokenSpeed:48.4};
    const tipData={...data,latestRequest:{requestSpeed:135000/5090,tokenSpeed:48.4,cacheHitRate:0.9992,inputTokens:95320,outputTokens:63},turns:[{...data.turns[0],recentRequestSpeed:135000/5090,metrics:tipMetrics}]};
    const tipChat={id:'first',turnId:'latest',executionStatus:'completed',working:false};
    assert.equal(metricsTooltip(tipMetrics,tipData,tipChat),[
      '本轮共耗时 8m27s · 总请求数 82',
      '首字: 1s · 等模型: 12.3s · 生成: 1.6s · 工具: 1m13s',
      '速度: 含等待 26.5 t/s · 不含等待 48.4 t/s',
      '输出 63 · 输入 95,320 · 缓存命中率 99.92%',
    ].join(String.fromCharCode(10)));
    assert.ok(metricsTooltip(tipMetrics,{...tipData,latestRequest:{cacheHitRate:0}},tipChat).includes('缓存命中率 0.00%'));
    assert.ok(metricsTooltip(tipMetrics,{...tipData,latestRequest:null},tipChat).includes('缓存命中率 —'));
    assert.equal(chatPhase({...tipChat,generation:{turnId:'latest',previousPhase:'tool',previousMs:2100}},tipMetrics).text,'完成 [共 8m27s]');
    assert.equal(chatPhase({...tipChat,generation:{turnId:'latest',previousPhase:'tool',previousMs:2100}},{...tipMetrics,durationMs:null}).text,'完成 [共 —]','missing total boundaries cannot reuse the final stage');
    assert.equal(chatPhase({...tipChat,executionMs:507400},{...tipMetrics,durationMs:123000,completedTurnCount:0}).text,'完成 [共 8m27s]','completion uses final source duration while an in-progress metrics snapshot is stale');
    assert.equal(chatPhase(tipChat,{...tipMetrics,durationMs:123000,completedTurnCount:0}).text,'完成 [共 —]','a stale in-progress duration cannot become the completed total');
    const briefTip=metricsTooltip(summary,{...data,complete:false,turns:[{status:'inProgress',metrics:summary,requests:[{responseId:'hidden-response-id'}]}]});
    assert.equal(briefTip.split(String.fromCharCode(10)).length,4,'status tips contain only the four requested lines');
    assert.ok(!metricsTooltip({...tipMetrics,ttftMs:null,ttftEstimated:true},tipData,tipChat).includes('≈'),'first-visible fallback has no approximation prefix');
    assert.equal(metricTotalDuration(17665),'18s');
    assert.equal(metricTotalDuration(507400),'8m27s');
    assert.equal(metricTotalDuration(null),'—');
    assert.ok(metricsTooltip({...tipMetrics,validRequestCount:0,generationElapsedMs:10000,compactionMs:113431},tipData,tipChat).includes('生成: 10s · 工具: 1m13s · 压缩: 1m53.4s'),'display phases do not depend on valid speed samples');
    assert.ok(!metricsTooltip(tipMetrics,tipData,tipChat).includes('压缩:'),'no compaction label without a known interval');
    const clock=Date.now;
    try {
      Date.now=()=>20000;
      const waitingChat={...tipChat,working:true,executionStatus:'inProgress',generation:{turnId:'latest',phase:'waiting',since:0}};
      const waitingMetrics={...tipMetrics,modelWaitMs:1000,modelObservedAt:1000,modelActive:true,modelWaiting:true};
      assert.ok(metricsTooltip(waitingMetrics,tipData,waitingChat).includes('等模型: 20s'),'next hover advances silent waiting without a new log event');
      assert.ok(metricsTooltip({...waitingMetrics,modelWaitMs:2000,modelWaiting:false},tipData,waitingChat).includes('等模型: 2s'),'first output ends waiting even before completion');
    } finally { Date.now=clock; }
    assert.ok(!briefTip.includes('61/82')&&!briefTip.includes('86.2%'),'coverage stays in the summary page');
    for(const detail of ['工具等待','响应 ID','hidden-response-id','日志缺少','仅采用','记录不完整']) assert.ok(!briefTip.includes(detail));
    setLanguage('en');
    assert.ok(chatMetricsMarkup(data).includes('Conversation details'));
    assert.ok(chatMetricsMarkup(data,'latest').includes('Activity records'));
    setLanguage('zh');
    const pending = new Map(), calls = [];
    nativeInvoke = (command,args) => { calls.push({command,args}); return new Promise(resolve => pending.set(args.threadId,resolve)); };
    chats = [{id:'first',turnId:'latest',executionMs:1000},{id:'second',turnId:'latest',executionMs:2000}];
    state.selectedChatId = 'first';
    const first = loadSelectedChatMetrics('first');
    state.selectedChatId = 'second';
    const second = loadSelectedChatMetrics('second');
    assert.ok(calls.every(call => call.args.latestOnly === true), 'status reads request the lightweight latest-request scope');
    pending.get('second')(fixture('second')); await second;
    pending.get('first')(fixture('first')); await first;
    assert.ok(chatMetrics.has('second') && !chatMetrics.has('first'),'late result cannot replace or cache old selection');
    hoveredChatId = 'first';
    assert.ok(statusChatMarkup().includes('data-id="second"'),'hover does not change the selected metrics scope');
    assert.ok(statusChatMarkup().includes('1.8s·62t/s·93.40%'),'statusbar uses latest completed turn rather than totals');
    assert.ok(!statusChatMarkup().includes('点击打开汇总') && !statusChatMarkup().includes('首 token 均值'));
    for (const handler of handlers.get('pointerover')) await handler({target:{closest:selector => selector==='[data-chat]'?{dataset:{chat:'first'}}:null}});
    assert.equal(calls.length,2,'hover does not fetch metrics');
    const refreshed = loadSelectedChatMetrics('second');
    assert.equal(calls.length,3,'selecting again refreshes instead of keeping stale cached data');
    pending.get('second')(fixture('second')); await refreshed;
    const withTurn = (id, turnId, speed = 90, status = 'completed') => ({...fixture(id),latestRequest:{...summary,requestSpeed:speed,tokenSpeed:speed,cacheHitRate:0.5},latestTurnId:turnId,turns:[{...fixture(id).turns[0],turnId,status,recentRequestSpeed:speed,metrics:{...summary,requestSpeed:speed,tokenSpeed:speed,cacheHitRate:0.5,ttftMs:2200,ttftEstimated:status !== 'completed'}}]});
    chats[1] = {...chats[1],working:true,executionStatus:'inProgress',turnId:'next'};
    const running = refreshSelectedChatMetrics();
    assert.equal(calls.length,4,'a new current turn replaces the preceding completed scope');
    assert.ok(!statusChatMarkup().includes('1.8s·62t/s·93.40%'),'a new turn never displays the preceding turn metrics');
    pending.get('second')(withTurn('second','next',60,'inProgress')); await running;
    assert.ok(!statusChatMarkup().includes('处理中') && statusChatMarkup().includes('首字'));
    assert.ok(!statusChatMarkup().includes('仅采用最近一次有效、已结算请求'));
    chats[1] = {...chats[1],metricsRevision:'response-1'};
    const settled = refreshSelectedChatMetrics();
    assert.equal(calls.length,5,'a settled request refreshes the current turn');
    pending.get('second')(withTurn('second','next',90,'inProgress')); await settled;
    assert.ok(statusChatMarkup().includes('2.2s·90t/s·50.00%'));
    assert.ok(statusChatMarkup().includes('90.0 t/s') && statusChatMarkup().includes('50.00%'));
    chats[1] = {...chats[1],activityAt:10000};
    await refreshSelectedChatMetrics();
    assert.equal(calls.length,5,'tool activity and clock ticks do not reparse metrics without settlement');
    chats[1] = {...chats[1],working:false,executionStatus:'interrupted'};
    const interrupted = refreshSelectedChatMetrics();
    pending.get('second')(withTurn('second','next',95,'interrupted')); await interrupted;
    assert.equal(calls.length,6);
    assert.ok(!statusChatMarkup().includes('中断') && statusChatMarkup().includes('95t/s'));
    chats[1] = {...chats[1],turnId:'completed-turn',activityAt:20000};
    chats[1] = {...chats[1],working:false,executionStatus:'completed',completedAt:2};
    const completed = refreshSelectedChatMetrics();
    assert.equal(calls.length,7,'a completed turn automatically requests fresh metrics');
    assert.equal(chatMetrics.get('second').latestTurnId,'next','automatic refresh retains the cache while loading');
    await refreshSelectedChatMetrics();
    assert.equal(calls.length,7,'duplicate completion notifications do not start more reads');
    pending.get('second')(withTurn('second','completed-turn')); await completed;
    assert.ok(statusChatMarkup().includes('2.2s·90t/s·50.00%'),'completion updates the statusbar');
    assert.ok(statusChatMarkup().includes('90.0 t/s') && statusChatMarkup().includes('50.00%'),'completion updates the tips from the same latest-turn data');
    const selecting = loadSelectedChatMetrics('second');
    chats[1] = {...chats[1],turnId:'after-pending',completedAt:3};
    const afterPending = refreshSelectedChatMetrics();
    assert.equal(calls.length,8,'completion waits for a request that began before the turn finished');
    pending.get('second')(withTurn('second','completed-turn')); await selecting;
    assert.equal(calls.length,9,'completion performs a new read after the obsolete request finishes');
    assert.ok(!chatMetrics.has('second'),'obsolete results cannot populate the refreshed selection');
    pending.get('second')(withTurn('second','after-pending',95)); await afterPending;
    assert.equal(chatMetrics.get('second').latestTurnId,'after-pending');
    const savedRefresh = refreshSelectedChatMetrics, savedRender = render, savedTimers = syncLiveTimers;
    const savedQuota = refreshLiveRateLimits, savedProjects = projects, savedState = {...state};
    const savedLoaded = nativeLoaded, savedSignature = nativeSourceSignature;
    const savedActivityIds = [...pendingActivityIds], savedHistoryIds = [...pendingHistoryIds];
    const savedPending = [pendingFullRefresh,pendingCatalogRefresh,pendingHistoryRefresh];
      let automatic, raw = {id:'second',title:'second',projectId:'',working:false,executionStatus:'completed',turnId:'activity-turn',metricsRevision:'settlement-one',activityAt:4000,lastUserMessageAt:3000};
    try {
      render = () => {}; syncLiveTimers = () => {}; refreshLiveRateLimits = async () => {};
      refreshSelectedChatMetrics = () => (automatic = savedRefresh());
      nativeLoaded = true;
      pendingActivityIds.clear(); pendingHistoryIds.clear();
      pendingFullRefresh = pendingCatalogRefresh = pendingHistoryRefresh = false;
      const metricCalls = [];
      nativeInvoke = (command,args) => {
        if (command === 'get_chat_metrics') { metricCalls.push(args.threadId); return new Promise(resolve => pending.set(args.threadId,resolve)); }
        if (command === 'get_chat_activity') return Promise.resolve({chats:[raw]});
        if (command === 'get_catalog_snapshot') return Promise.resolve({state:'Ready',projects:[],chats:[raw]});
        throw new Error('unexpected metrics refresh command: '+command);
      };
      queueSourceRefresh({threads:['second']});
      await flushSourceRefresh();
      assert.equal(chats.find(chat => chat.id === 'second').turnId,'activity-turn','activity merging preserves the backend turn ID');
      assert.equal(chats.find(chat => chat.id === 'second').metricsRevision,'settlement-one','activity merging preserves the settlement revision');
      assert.equal(metricCalls.length,1,'incremental activity completion triggers a metrics read');
      pending.get('second')(withTurn('second','activity-turn')); await automatic;
      queueSourceRefresh({threads:['second']}); await flushSourceRefresh();
      assert.equal(metricCalls.length,1,'unchanged activity does not reread metrics');
      raw = {...raw,turnId:'catalog-turn',activityAt:5000};
      await loadNativeSnapshot(true);
      assert.equal(metricCalls.length,2,'a full catalog update also detects a new completed turn');
      pending.get('second')(withTurn('second','catalog-turn')); await automatic;
      document.hidden = true;
      raw = {...raw,turnId:'hidden-turn',activityAt:6000};
      queueSourceRefresh({threads:['second']});
      assert.equal(metricCalls.length,2,'hidden windows defer metrics reads');
      document.hidden = false;
      for (const callback of handlers.get('visibilitychange') || []) callback();
      assert.ok(pendingActivityIds.has('second') && pendingHistoryIds.has('second'),'visibility refreshes the selected chat even when its cached state is completed');
      await flushSourceRefresh();
      assert.equal(metricCalls.length,3,'resume catches completion while the window was hidden');
      pending.get('second')(withTurn('second','hidden-turn')); await automatic;
      assert.equal(chatMetrics.get('second').latestTurnId,'hidden-turn');
      raw = {...raw,turnId:'live-activity',working:true,executionStatus:'inProgress',metricsRevision:'request-one'};
      queueSourceRefresh({threads:['second']}); await flushSourceRefresh();
      assert.equal(metricCalls.length,4,'current-turn activity updates the selected scope');
      pending.get('second')(withTurn('second','live-activity',60,'inProgress')); await automatic;
      raw = {...raw,activityAt:7000};
      queueSourceRefresh({threads:['second']}); await flushSourceRefresh();
      assert.equal(metricCalls.length,4,'tool notifications without a new settlement do not reread metrics');
      raw = {...raw,metricsRevision:'request-two'};
      queueSourceRefresh({threads:['second']}); await flushSourceRefresh();
      const earlierSettlement = automatic;
      assert.equal(metricCalls.length,5,'a new settled request triggers a read through the activity path');
      raw = {...raw,metricsRevision:'request-three'};
      queueSourceRefresh({threads:['second']}); await flushSourceRefresh();
      assert.equal(metricCalls.length,5,'a later settlement coalesces behind an in-flight read');
      pending.get('second')(withTurn('second','live-activity',80,'inProgress')); await earlierSettlement;
      assert.equal(metricCalls.length,6,'the newest settlement gets a fresh read after the older read');
      assert.equal(metricsScope(chatMetrics.get('second')).tokenSpeed,60,'obsolete settlement results do not replace the last valid snapshot');
      pending.get('second')(withTurn('second','live-activity',100,'inProgress')); await automatic;
      assert.ok(statusChatMarkup().includes('100t/s') && statusChatMarkup().includes('100.0 t/s'),'status and tips update together after settlement');
      isAuxiliaryWindow = true;
      chats[0] = {...chats[0],executionStatus:'completed',turnId:'auxiliary-turn',completedAt:7000};
      await savedRefresh();
      assert.equal(metricCalls.length,6,'auxiliary windows do not refresh the main statusbar');
    } finally {
      refreshSelectedChatMetrics = savedRefresh; render = savedRender; syncLiveTimers = savedTimers;
      refreshLiveRateLimits = savedQuota; projects = savedProjects; Object.assign(state,savedState);
      nativeLoaded = savedLoaded; nativeSourceSignature = savedSignature;
      pendingActivityIds.clear(); savedActivityIds.forEach(id => pendingActivityIds.add(id));
      pendingHistoryIds.clear(); savedHistoryIds.forEach(id => pendingHistoryIds.add(id));
      [pendingFullRefresh,pendingCatalogRefresh,pendingHistoryRefresh] = savedPending;
      document.hidden = false; isAuxiliaryWindow = savedAuxiliaryWindow;
    }
    document.getElementById = id => id === 'chat-metrics-dialog' ? dialog : savedGet(id);
    const openedWindows = [];
    nativeInvoke = async (command,args) => { openedWindows.push({command,args}); };
    await openChatMetrics('first');
    assert.deepEqual(openedWindows,[{command:'open_chat_metrics_window',args:{threadId:'first'}}], 'pane opens native window without reading another modal');
    assert.equal(metricsView,null);
    isMetricsWindow = true; isAuxiliaryWindow = true;
    const controlsBefore = windowCalls.length;
    await windowAction('minimize');
    await windowAction('toggleMaximize');
    assert.equal(windowCalls.slice(controlsBefore).join(','),'minimize,toggleMaximize','details controls act on their window without tray operations');
    nativeInvoke = async (command,args) => {
      assert.equal(args.latestOnly,false,'details explicitly request the complete conversation');
      return fixture(args.threadId);
    };
    const statusBeforeDetails = chatMetrics.get('second');
    await openChatMetrics('first');
    await metricsView.agentsLoading;
    assert.equal(chatMetrics.get('second'),statusBeforeDetails,'full detail results do not replace status snapshots');
    metricsView.scope = 'all';
    await openChatMetrics('child',true);
    assert.equal(metricsView.threadId,'child');
    assert.equal(metricsView.scope,'','child also defaults to latest completed turn');
    assert.equal(metricsView.parents[0].threadId,'first');
    backChatMetrics();
    assert.equal(metricsView.threadId,'first');
    assert.equal(metricsView.scope,'all','back restores explicit parent total scope');
    assert.equal(metricsScope(metricsView.data,metricsView.scope).outputTokens,999);
    {
      const savedView=metricsView, savedInvoke=nativeInvoke;
      const reads=[];
      nativeInvoke=(command,args)=>new Promise((resolve,reject)=>reads.push({command,args,resolve,reject}));
      const flush=async()=>{for(let i=0;i<8;i++)await Promise.resolve();};
      const opening=openChatMetrics('parent');
      reads[0].resolve({...fixture('parent'),subagents:['a','b','c'].map(threadId=>({threadId,name:threadId,status:'completed'}))});
      await opening;
      assert.equal(reads.length,2,'parent renders before sequential child loading completes');
      assert.equal(reads[1].args.summaryOnly,true);
      assert.ok(dialog.innerHTML.includes('<td>…</td>'));
      reads[1].resolve({...fixture('a'),consumption:{totals:{...costTotals,input:300,output:30,cached:270,costUsd:.02}},summary:{...summary,tokenSpeed:55}});
      await flush();
      assert.equal(reads.length,3);
      assert.ok(dialog.innerHTML.includes('<td>300</td>')&&dialog.innerHTML.includes('<td>30</td>'),'child own settled usage fills the row');
      assert.ok(dialog.innerHTML.includes('90.0%')&&dialog.innerHTML.includes('55.0t/s'));
      reads[2].reject(Error('<missing log>'));await flush();
      assert.equal(reads.length,4,'a failed child does not block later children');
      assert.ok(dialog.innerHTML.includes('&lt;missing log&gt;'));
      const loading=metricsView.agentsLoading;
      closeChatMetrics();reads[3].resolve(fixture('c'));await loading;
      assert.equal(metricsView,null,'late child results cannot reopen a closed parent');
      assert.equal(reads.length,4,'summary reads never recursively load grandchildren');
      nativeInvoke=savedInvoke;metricsView=savedView;
      renderChatMetricsDialog();
    }
    {
      const priorInvoke=nativeInvoke,priorEnabled=state.previewEnabled,priorPinned=state.previewPinned,priorId=previewChatId;
      const previewCalls=[];
      nativeInvoke=async(command,args)=>{previewCalls.push({command,args});};
      state.previewEnabled=false;state.previewPinned=false;
      await handleMenuAction({dataset:{menuAction:'chat-preview',id:'second'}});
      assert.ok(previewCalls.some(c=>c.command==='open_conversation_preview_window'&&c.args.threadId==='second'),'explicit context-menu preview works when row preview icons are disabled');
      nativeInvoke=priorInvoke;state.previewEnabled=priorEnabled;state.previewPinned=priorPinned;previewChatId=priorId;
    }
    for (let index=0;index<30;index++) rememberChatMetrics(fixture('cached-' + index));
    assert.equal(chatMetrics.size,24,'retained metric bodies are bounded like preview pages');
    assert.ok(chatMetrics.has('second'),'cache eviction retains the selected conversation status');
    assert.ok(!chatMetrics.has('cached-0') && chatMetrics.has('cached-29'),'oldest unselected data is evicted');
    assert.equal(metricsView.data.threadId,'first','open details retain their data independently of the cache');
    assert.ok(chatMetricsMarkup(data).includes(' · 已完成</option>'),'scope choices use localized statuses');
    const scopedReads = [];
    nativeInvoke = (command,args) => new Promise(resolve => scopedReads.push({args,resolve}));
    const statusRead = readChatMetrics('scoped',true), detailRead = readChatMetrics('scoped'), summaryRead = readChatMetrics('scoped',false,0,null,true);
    assert.equal(scopedReads.length,3,'status, detail and child-summary reads never share an in-flight result');
    assert.deepEqual(scopedReads.map(read => read.args.latestOnly),[true,false,false]);
    assert.equal(scopedReads[2].args.summaryOnly,true);
    scopedReads.forEach(read => read.resolve(fixture('scoped')));
    await Promise.all([statusRead,detailRead,summaryRead]);
    nativeInvoke = (command,args) => new Promise(resolve => pending.set(args.threadId,resolve));
    const afterClose = openChatMetrics('late'); closeChatMetrics();
    pending.get('late')(fixture('late')); await afterClose;
    assert.equal(metricsView,null,'close invalidates pending detail navigation');
    assert.equal(dialog.open,false);
    {
      const oldInvoke=nativeInvoke,selectionElement={innerHTML:''};
      const fullMarkup=dialog.innerHTML,pages=[];
      dialog.querySelector=selector=>selector==='[data-metrics-selection]'?selectionElement:null;
      const page=(offset,count)=>({...fixture('paged'),detailRevision:'10',turnOffset:offset,turnTotal:120,summary:{...summary,activityCount:19},turns:Array.from({length:count},(_,i)=>({...fixture('paged').turns[0],turnId:'page-'+(offset+i),startedAt:1700000000000-i}))});
      metricsView={threadId:'paged',scope:'',parents:[],data:page(0,50)};
      nativeInvoke=(command,args)=>new Promise(resolve=>pages.push({args,resolve}));
      const next=loadMetricsPage(50);
      assert.deepEqual(pages[0].args,{threadId:'paged',latestOnly:false,turnOffset:50,detailRevision:'10'});
      pages[0].resolve(page(50,50));await next;
      assert.equal(metricsView.scope,'page-50');assert.equal(metricsView.data.turnOffset,50);
      assert.equal(dialog.innerHTML,fullMarkup,'paging leaves header, consumption, tools and agent DOM intact');
      assert.ok(selectionElement.innerHTML.includes('51–100 / 120'));
      metricsView.scope='all';const last=loadMetricsPage(100);pages[1].resolve(page(100,20));await last;
      assert.equal(metricsView.scope,'all');assert.ok(selectionElement.innerHTML.includes('<dt>活动记录数</dt><dd>19</dd>'));
      const late=loadMetricsPage(0);closeChatMetrics();pages[2].resolve(page(0,50));await late;
      assert.equal(metricsView,null,'a late page cannot repopulate a closed detail window');
      nativeInvoke=oldInvoke;delete dialog.querySelector;
    }
    assert.ok(!itemMenu({...savedChats[0],sourceArchived:true},{id:'project'},'global').includes('chat-metrics'),'archived menu keeps its original metrics restriction');
    const ordinaryMenu=itemMenu({...savedChats[0],sourceArchived:false},{id:'project'},'global');
    assert.ok(ordinaryMenu.includes('>对话预览</button>')&&ordinaryMenu.includes('>对话详情</button>')&&(ordinaryMenu.match(/data-menu-action="chat-preview"/g)||[]).length===1&&(ordinaryMenu.match(/data-menu-action="chat-metrics"/g)||[]).length===1,'preview and details each appear once with their full labels');
    assert.ok(!JSON.stringify(configurationDocument()).includes('chatMetrics'),'metrics are not persisted in configuration');
    isAuxiliaryWindow=false;state.selectedChatId='';chatMetrics.clear();runningMetricsKeys.clear();
    chats=[
      {id:'a',title:'Actual renamed title',working:true,turnId:'a-turn',executionStatus:'inProgress'},
      {id:'b',title:'<Second title>',working:true,turnId:'b-turn',executionStatus:'inProgress'},
      {id:'waiting',title:'Waiting question',working:true,waitingForInput:true,turnId:'w-turn',executionStatus:'inProgress'},
      {id:'done',title:'Completed chat',working:false,turnId:'d-turn',executionStatus:'completed'}
    ];
    const predictionConfig={model:'gpt-model',effort:null,serviceTier:null};
    const activity=(turnId,phase='waiting',at=Date.now())=>({turnId,phase,at,since:at,config:{...predictionConfig}});
    const now=Date.now();
    Date.now=()=>now;
    const observedTurn=(data,output)=>({...data,turns:data.turns.map(turn=>({...turn,metrics:{...turn.metrics,recordedOutputTokens:output,modelElapsedMs:10000,modelObservedAt:now,modelActive:true}}))});
    chats[0].generation=activity('a-turn');chats[1].generation=activity('b-turn');
    chats[2].generation=activity('w-turn','user');
    const totalCalls=[],totalPending=new Map();
    nativeInvoke=(command,args)=>{totalCalls.push(args);return new Promise(resolve=>totalPending.set(args.threadId,resolve));};
    const combined=refreshSelectedChatMetrics();
    assert.deepEqual(totalCalls.map(args=>args.threadId),['a','b','waiting'],'active main chats are read, including pending questions for settled-request coverage');
    assert.ok(totalCalls.every(args=>args.latestOnly));
    totalPending.get('a')(observedTurn({...withTurn('a','a-turn',25,'inProgress'),title:'FIRST USER MESSAGE'},250));
    totalPending.get('b')(observedTurn(withTurn('b','b-turn',25,'inProgress'),250));
    totalPending.get('waiting')(withTurn('waiting','w-turn',null,'inProgress'));await combined;
    const combinedMarkup=runningMetricsMarkup();
    const combinedTip=runningMetricsTipMarkup();
    state.selectedChatId='a';
    const settledChatMetrics=chatMetrics.get('a');
    rememberChatMetrics({...withTurn('a','a-turn',null,'inProgress'),recentSpeed:{tokenSpeed:999}});
    assert.ok(!statusChatCurrentMarkup().includes('999t/s'),'historical forecasts never substitute for a settled request');
    rememberChatMetrics(settledChatMetrics);
    state.selectedChatId='';
    assert.ok(combinedMarkup.includes('Σ(2) 50 t/s')&&combinedMarkup.includes('aria-describedby="running-metrics-tip"'));
    assert.ok(combinedTip.includes('Actual renamed title</span><span class="running-metrics-speed">25.0t/s</span>'));
    chats[0].waitingForInput=true;chats[0].generation.phase='output';
    assert.ok(runningMetricsMarkup().includes('Σ(2) 50 t/s'),'pending async questions do not hide an active output request');
    assert.equal(chatPhase(chats[0]).text,'输出中');
    assert.equal(chatRegion(chats[0]),'waiting','the existing unanswered-question hint remains');
    assert.equal(chatPhase({...chats[0],generation:{...chats[0].generation,phase:'waiting',previousPhase:'user',previousMs:2100}}).text,'请求模型 [待你回答 2.1s]');
    chats[0].waitingForInput=false;chats[0].generation.phase='waiting';
    assert.ok(combinedTip.includes('&lt;Second title&gt;</span>')&&!combinedTip.includes('FIRST USER MESSAGE'),'tips use current chat titles, not metrics prompt titles');
    assert.ok(!combinedTip.includes('Waiting question')&&!combinedTip.includes('Completed chat'));
    assert.ok(!combinedTip.includes('running-metrics-note')&&!combinedTip.includes('running-metrics-model')&&!combinedTip.includes('当前等待继续计时'),'aggregate tooltip shows only chat titles and speeds');
    {
      const previousSelector=document.querySelector,previousGet=document.getElementById;
      const currentNode={innerHTML:''},totalNode={textContent:'Σ(2) 50 t/s'},tipNode={innerHTML:combinedTip};
      const statusNode={querySelector:selector=>selector==='.status-chat-current'?currentNode:totalNode,set innerHTML(value){throw Error('the hovered aggregate node must survive status refresh');}};
      document.querySelector=selector=>selector==='.status-chat'?statusNode:previousSelector(selector);
      document.getElementById=id=>id==='running-metrics-tip'?tipNode:previousGet(id);
      try {
        state.selectedChatId='a';updateStatusChat();updateStatusChat();
        assert.ok(currentNode.innerHTML.includes('status-metrics'),'selected request rendering is updated separately');
        chatMetrics.get('a').turns[0].metrics.recordedOutputTokens=350;updateStatusChat();
        assert.equal(totalNode.textContent,'Σ(2) 50 t/s','turn-average changes cannot replace the settled request');
        chatMetrics.get('a').turns[0].recentRequestSpeed=35;updateStatusChat();
        assert.equal(totalNode.textContent,'Σ(2) 60 t/s','a new settled value updates the existing hover/focus target');
        chatMetrics.get('a').turns[0].recentRequestSpeed=25;
        chatMetrics.get('a').turns[0].metrics.recordedOutputTokens=250;
      } finally {state.selectedChatId='';document.querySelector=previousSelector;document.getElementById=previousGet;}
    }
    chats[0].generation.phase='tool';chats[1].generation.phase='tool';
    assert.ok(runningMetricsMarkup().includes('Σ(2) 50 t/s'),'working tool stages retain model estimates');
    chats[0].generation.phase='waiting';chats[1].generation.phase='waiting';
    chatMetrics.get('a').turns[0].recentRequestSpeed=null;chatMetrics.get('b').turns[0].recentRequestSpeed=null;
    assert.ok(runningMetricsMarkup().includes('Σ(2) —'),'active with unknown timing is unknown');
    const previousRequest={...chats[0],generation:{...activity('a-turn','tool',now-8400),previousPhase:'waiting',previousMs:10300}};
    assert.equal(chatPhase(previousRequest).text,'工具中 [请求模型 10.3s]');
    assert.equal(chatPhase(previousRequest,null,now+60000).text,'工具中 [请求模型 10.3s]','previous-state text is not a running clock');
    assert.equal(chatPhase({...chats[0],generation:activity('a-turn','thinking',now-5000)}).text,'思考中');
    assert.equal(chatPhase({...chats[0],generation:activity('a-turn','output',now-1000)}).text,'输出中');
    assert.ok(renderStatusbar().includes('</footer><div id="running-metrics-tip"'),'the tooltip sits outside the clipped statusbar');
    await refreshSelectedChatMetrics();assert.equal(totalCalls.length,3,'unchanged active requests reuse cached metrics');
    chats[0]={...chats[0],metricsRevision:'new-response'};chats[1]={...chats[1],working:false};
    const newResponse=refreshSelectedChatMetrics();
    totalPending.get('a')(observedTurn(withTurn('a','a-turn',25,'inProgress'),250));await newResponse;
    assert.ok(runningMetricsMarkup().includes('Σ(1) 25 t/s'),'settlements update this turn');
    chats[0]={...chats[0],turnId:'new-turn'};
    const incomplete=refreshSelectedChatMetrics();
    assert.ok(!statusChatCurrentMarkup().includes('25t/s'),'a new turn cannot reuse the preceding turn speed in the selected-chat label');
    const firstSettlement=withTurn('a','new-turn',null,'inProgress');firstSettlement.latestRequest=null;
    totalPending.get('a')(firstSettlement);await incomplete;
    assert.ok(runningMetricsMarkup().includes('Σ(1) —'),'running without a usable window is unknown');
    chats[0]={...chats[0],metricsRevision:'late-response'};
    const stopped=refreshSelectedChatMetrics();chats[0]={...chats[0],working:false};await refreshSelectedChatMetrics();
    totalPending.get('a')(withTurn('a','new-turn',999,'inProgress'));await stopped;
    assert.ok(runningMetricsMarkup().includes('Σ(0) 0 t/s'),'zero remains visible after all running chats stop');
    assert.ok(!runningMetricsTipMarkup().includes('Actual renamed title'),'late results cannot restore a stopped chat to the tooltip');
    assert.ok(statusChatMarkup().includes('Σ(0) 0 t/s'),'zero remains visible without a selected chat');
  } finally {
    chats = savedChats; state.selectedChatId = savedSelected; hoveredChatId = savedHover;
    nativeInvoke = savedInvoke; document.getElementById = savedGet;
    isMetricsWindow = savedMetricsWindow; isAuxiliaryWindow = savedAuxiliaryWindow; Date.now=savedNow;
    chatMetrics.clear(); metricsPending.clear(); runningMetricsKeys.clear(); metricsRefreshKey = ''; metricsView = null; setLanguage('zh');
  }
})()`,context);
await vm.runInContext(`(async()=>{
  const savedState={...state},savedChats=chats,savedInvoke=nativeInvoke,savedLoad=loadNativeSnapshot,savedLoaded=nativeLoaded,savedLoadMetrics=loadSelectedChatMetrics,savedSuppress=suppressChatOpen;
  const now=Date.now(), base={...chats[0],folder:'',starred:false,reasons:[],sourceArchived:false,working:false,waitingForInput:false,codexUnread:false,error:false,errorSeen:false,diagnostic:null,localDiagnostic:null,errorReadKey:''};
  const readOld={...base,id:'sort-read-old',title:'Zulu',lastUserMessageAt:now-20000,openedAt:now-20000,activityAt:now};
  const readNew={...base,id:'sort-read-new',title:'Alpha',lastUserMessageAt:now-10000,openedAt:now-10000,activityAt:now-10000};
  const issue={kind:'network',severity:'error',at:now-100,source:'test',message:'connection failed'};
  const failure={...base,id:'sort-error',title:'Failure',turnId:'turn-1',executionStatus:'failed',diagnostic:issue,error:true,activityAt:now,lastUserMessageAt:now-15000};
  const seen={...failure,id:'sort-seen',title:'Bravo',errorSeen:true,lastUserMessageAt:now-12000,openedAt:now-12000};
  const waiting={...base,id:'sort-waiting',waitingForInput:true},unread={...base,id:'sort-unread',codexUnread:true},working={...base,id:'sort-working',working:true};
  try {
    state.nameSort='off';
    assert.deepEqual(regionOrder([readOld,readNew]).map(c=>c.id),[readNew.id,readOld.id],'read chats use the confirmation time rather than later activity');
    chats=[readOld,readNew,seen,failure,waiting,unread,working];
    assert.deepEqual(regionOrder(chats).map(c=>c.id),[waiting.id,failure.id,unread.id,working.id,readNew.id,seen.id,readOld.id],'waiting precedes unacknowledged errors and read errors sort by confirmation time');
    assert.equal(chatRegion(seen),'read');assert.ok(chatWorkStatus(seen).includes('diagnostic-icon'));
    let counts=recentStatusButtons(chats);assert.ok(counts.includes('aria-label="出错 1"')&&counts.includes('aria-label="已读 3"'));
    nativeLoaded=true;nativeInvoke=async()=>{};loadNativeSnapshot=async()=>{};
    await openChat(failure);
    assert.equal(chatRegion(failure),'read');assert.equal(failure.diagnostic,issue,'acknowledgement retains the current diagnostic');
    assert.ok(failure.errorReadKey&&folderPreferences.chats[failure.id].errorReadKey===failure.errorReadKey,'read acknowledgement persists for this error event');
    counts=recentStatusButtons(chats);assert.ok(counts.includes('aria-label="出错 0"')&&counts.includes('aria-label="已读 4"'));
    const raw={...failure,diagnostic:issue,codexUnread:true};
    const stale=nativeChat(raw,0,failure);assert.equal(chatRegion(stale),'read','stale native unread state cannot resurrect an acknowledged error');
    const restored=nativeChat(raw,0,folderPreferences.chats[failure.id]);assert.equal(chatRegion(restored),'read','the same acknowledgement survives reload');
    const nextRaw={...raw,turnId:'turn-2',diagnostic:{...issue,at:now+1},codexUnread:false};
    const next=nativeChat(nextRaw,0,restored);assert.equal(chatRegion(next),'error','a new error is unread even if the previous native read flag is still false');
    assert.equal(chatRegion(nativeChat(nextRaw,0,next)),'error','repeated snapshots keep the new error unread');
    chats[3]=next;await handleMenuAction({dataset:{menuAction:'open',id:next.id}});
    assert.equal(chatRegion(next),'read','context-menu open uses the same acknowledgement path');
    assert.ok(chatWorkStatus(next).includes('diagnostic-icon'));
    const recovered=nativeChat({...nextRaw,executionStatus:'completed',diagnostic:null},0,next);
    assert.equal(chatDiagnostic(recovered),null,'cleared errors remove the icon');assert.equal(recovered.errorReadKey,'');
    const running=nativeChat({...nextRaw,turnId:'turn-3',executionStatus:'inProgress',working:true,diagnostic:null},0,next);
    assert.equal(chatDiagnostic(running),null,'a healthy next turn cannot inherit the old error');
    const localPrevious={...readOld,turnId:'same-old',localDiagnostic:issue,error:true};
    assert.equal(chatDiagnostic(nativeChat({...readOld,turnId:'same-new'},0,localPrevious)),null,'a turn change clears local errors even when other timestamps match');
    const nativeUnread=nativeChat({...raw,codexUnread:true},0,{});
    assert.equal(chatRegion(nativeChat({...raw,codexUnread:false},0,nativeUnread)),'read','native read confirmation also acknowledges an error');
    nativeInvoke=async()=>{throw Error('open failed')};await openChat(readOld);
    assert.equal(chatRegion(readOld),'error','failed opens produce a fresh unread error');assert.equal(readOld.errorSeen,false);
    assert.equal(readOld.errorReadKey,'');
    nativeInvoke=async()=>{};await openChat(readOld);
    assert.equal(chatDiagnostic(readOld),null,'a successful retry clears a resolved local open failure');
    loadSelectedChatMetrics=async()=>{};
    suppressChatOpen=false;
    state.projectRecentLinked=false;state.chatTimelineLinked=false;
    const openCalls=[];
    nativeInvoke=async(command,args)=>{if(command==='open_chat')openCalls.push(args.threadId);};
    const clickHandler=handlers.get('click').find(handler=>handler.toString().includes('const chatEl ='));
    const click=async chat=>{
      const row={dataset:{chat:chat.id},closest:()=>null};
      const target={closest:selector=>selector==='[data-chat]'?row:null,matches:()=>false,tagName:'DIV'};
      await clickHandler({target,button:0,preventDefault(){},stopPropagation(){}});
    };
    await click(readNew);
    assert.equal(state.selectedChatId,readNew.id);
    await handleMenuAction({dataset:{menuAction:'open',id:seen.id}});
    assert.equal(state.selectedChatId,readNew.id,'right-click Open retains its original selection behavior');
    await click(working);
    assert.deepEqual(chatNavigation.snapshot().ids.slice(-3),[readNew.id,seen.id,working.id]);
    await chatNavigation.back();assert.equal(state.selectedChatId,seen.id);
    assert.equal(state.projectId,seen.projectId);
    seen.title='Renamed target';
    await chatNavigation.forward();assert.equal(state.selectedChatId,working.id);
    assert.ok(historyButton(-1).includes('后退到：Renamed target'),'arrow tips use the target current title');
    await chatNavigation.back();await click(readOld);
    assert.deepEqual(chatNavigation.snapshot().ids.slice(-3),[readNew.id,seen.id,readOld.id]);
    assert.equal(chatNavigation.snapshot().forward,null);
    const beforePosition=chatNavigation.snapshot().position;
    nativeInvoke=async()=>{throw Error('navigation failed');};
    await chatNavigation.back();
    assert.equal(chatNavigation.snapshot().position,beforePosition);
    assert.equal(state.selectedChatId,readOld.id);
    nativeInvoke=async()=>{};await chatNavigation.back();assert.equal(state.selectedChatId,seen.id);
    assert.ok(openCalls.includes(readNew.id)&&openCalls.includes(seen.id)&&openCalls.includes(working.id));
    assert.equal(chatRegion({...base,working:true,diagnostic:{...issue,severity:'warning'}}),'working','retry warnings do not become unread errors');
    const acknowledged={...seen,errorReadKey:chatErrorKey(seen)};
    const config={version:1,data:{[FOLDERS_KEY]:JSON.stringify({chats:{[seen.id]:{folder:'',errorReadKey:acknowledged.errorReadKey}}})}};
    assert.doesNotThrow(()=>validateConfiguration(config));
    assert.throws(()=>validateConfiguration({version:1,data:{[FOLDERS_KEY]:JSON.stringify({chats:{bad:{folder:'',errorReadKey:42}}})}}),'invalid error acknowledgement keys are rejected');
    state.nameSort='asc';assert.deepEqual(activityOrder([seen,readNew,{...readOld,error:false,localDiagnostic:null}]).map(c=>c.id),[readNew.id,seen.id,readOld.id],'legacy chat name sorting is ignored');
  } finally {
    chats=savedChats;Object.assign(state,savedState);nativeInvoke=savedInvoke;loadNativeSnapshot=savedLoad;nativeLoaded=savedLoaded;loadSelectedChatMetrics=savedLoadMetrics;suppressChatOpen=savedSuppress;render();
  }
})()`,context);
vm.runInContext(`{
  const savedState={...state},savedChats=chats,savedNow=Date.now;
  let now=new Date(2026,10,29,12).getTime();Date.now=()=>now;
  const dated=(id,day,extra={})=>({...savedChats[0],id,title:id,timelineAt:new Date(2026,10,day,23).getTime(),sourceArchived:false,reasons:[],...extra});
  try{
    chats=[dated('day-27',27),dated('day-28',28),dated('day-29',29),dated('day-30',30),dated('far-future',40),dated('manual-future',40),dated('excluded-future',40),dated('archived-future',40,{sourceArchived:true})];
    state.recentIncludedChatIds=new Set(['manual-future','excluded-future','archived-future']);state.recentExcludedChatIds=new Set(['excluded-future']);
    state.chatDays=3;assert.deepEqual(projectRecentBaseChats().map(c=>c.id),['day-27','day-28','day-29','manual-future'],'3 D excludes tomorrow and farther dates, while explicit manual inclusion keeps its exception');
    state.chatDays=1;assert.deepEqual(projectRecentBaseChats().map(c=>c.id),['day-29','manual-future'],'1 D admits the whole current day but not a future calendar day');
    state.chatDays=0;assert.deepEqual(projectRecentBaseChats().map(c=>c.id),['day-27','day-28','day-29','day-30','far-future','manual-future'],'0 includes all eligible dates and keeps archive/exclusion priority');
    now=new Date(2026,10,28,12).getTime();state.chatDays=3;assert.deepEqual(projectRecentBaseChats().map(c=>c.id),['day-27','day-28','manual-future'],'clock rollback removes automatic dates now ahead of today');
  }finally{chats=savedChats;Object.assign(state,savedState);Date.now=savedNow;}
}`,context);
vm.runInContext(`{
  const savedState={...state}, savedChats=chats, savedProjects=projects, savedDate=Date, savedHidden=document.hidden,savedCalendar=calendarDay;
  let now=new Date(2026,10,29,12).getTime();
  globalThis.Date=class extends savedDate {constructor(...args){super(...(args.length?args:[now]));}static now(){return now;}};
  const at=(day,hour=0,minute=0,second=0,ms=0)=>new Date(2026,10,day,hour,minute,second,ms).getTime();
  const chat=(id,projectId,at)=>({...savedChats[0],id,title:id,projectId,timelineAt:at,activityAt:at,working:false,waitingForInput:false,codexUnread:false,sourceArchived:false,reasons:[],folder:'',error:false,diagnostic:null,localDiagnostic:null});
  const rendered=()=>document.getElementById('app').innerHTML;
  const timer=()=>timeouts[calendarDateTimer-1];
  try {
    projects=['A','B','C','D','E'].map(id=>({...savedProjects[1],id,name:id,folder:'',folders:[]}));
    chats=[chat('idle-a','A',at(27)),chat('idle-b','B',at(28,23)),chat('idle-c','C',at(27)),chat('idle-d','D',at(26,23,59)),chat('idle-excluded','D',now)];
    chats[1].diagnostic={kind:'network',severity:'error'};
    Object.assign(state,{settingsOpen:false,recentProjectMode:'groups',recentProjectColumnVisible:false,chatDays:3,recentProjectSort:'custom',recentChatSort:'status-asc',recentProjectOrder:[],recentExcludedProjectIds:[],recentQuery:'',recentStatus:'all',recentIncludedChatIds:new Set(['idle-c','idle-excluded']),recentExcludedChatIds:new Set(['idle-excluded'])});
    document.hidden=false;
    clearTimeout(calendarDateTimer);calendarDateTimer=0;calendarDay=null;
    assert.deepEqual(projectRecentBaseChats().map(c=>c.id),['idle-a','idle-b','idle-c'],'3 D includes Nov27 midnight but excludes Nov26 evening even before 72 elapsed hours');
    render();
    assert.deepEqual(state.recentProjectOrder,['A','B','C'],'only time/manual candidates enter the order');
    assert.equal(timer().milliseconds,at(30,0,0,0,20)-now,'one existing calendar timer targets local midnight, not the activity hour');
    assert.equal((rendered().match(/data-recent-project-group=/g)||[]).length,3);
    assert.ok(rendered().includes('aria-label="出错 1"'));
    chats[0].codexUnread=true;state.selectedChatId='idle-a';render(true);rememberRecentRead(chats[0]);chats[0].codexUnread=false;render(true);assert.ok(recentReadHolds.has('idle-a'),'fixture has an active point-read position hold');
    now=at(29,23,59,59,999);refreshRecentWindow();assert.ok(rendered().includes('data-chat="idle-a"'),'Nov27 remains through the last instant of Nov29');
    now=at(30,0,0,0,20);timer().callback();
    assert.ok(!rendered().includes('data-chat="idle-a"')&&!recentReadHolds.has('idle-a'),'midnight removes an out-of-range row and its read hold without new activity');
    assert.ok(rendered().includes('aria-label="全部 2"'));
    assert.equal((rendered().match(/data-recent-project-group=/g)||[]).length,2);
    assert.ok(rendered().includes('data-chat="idle-b"')&&rendered().includes('data-chat="idle-c"'),'Nov28 stays automatic and manually included Nov27 survives midnight');
    assert.ok(rendered().includes('aria-label="出错 1"'),'remaining state counts stay real');
    assert.deepEqual(state.recentProjectOrder,['A','B','C'],'temporarily absent projects keep their slots');
    chats[0].timelineAt=chats[1].timelineAt=now;render();
    assert.deepEqual(projectRecentChats().map(c=>c.projectId),['A','B','C'],'B returns to its original relative position');
    state.recentExcludedProjectIds=['A','B','C'];state.recentQuery='no match';state.recentStatus='working';
    chats.push(chat('idle-e','E',now));render(true,['.project-recent-panel']);
    assert.deepEqual(state.recentProjectOrder,['E','A','B','C'],'a new project enters at the top despite temporary filters');
    assert.deepEqual(JSON.parse(localStorage.getItem(PREFERENCES_KEY)).recentProjectOrder,state.recentProjectOrder,'background discovery saves the new position immediately');
    chats[3].timelineAt=now;render(true,['.project-recent-panel']);
    assert.deepEqual(state.recentProjectOrder,['D','E','A','B','C'],'another project enters at the top when its first chat becomes eligible');
    state.recentExcludedProjectIds=[];state.recentQuery='';state.recentStatus='all';render();
    assert.deepEqual(projectRecentChats().map(c=>c.projectId),['D','E','A','B','C']);
    const persisted=JSON.parse(localStorage.getItem(PREFERENCES_KEY));
    assert.deepEqual(persisted.recentProjectOrder,state.recentProjectOrder);
    globalThis.recentOrderForRestart=persisted;
    const legacy=['B','D','A','C'];state.recentProjectOrder=[...legacy];render();
    assert.deepEqual(state.recentProjectOrder,['E',...legacy],'legacy slots remain intact because prior visits cannot be distinguished from old prefill');
    state.allChatsOpen=true;state.recentProjectOrder=['B','A'];syncRecentProjectOrder();
    assert.deepEqual(state.recentProjectOrder,['B','A','C','D','E'],'All chats still adds first-time projects at the end of its own order');
    state.allChatsOpen=false;
    state.recentProjectOrder=persisted.recentProjectOrder;
    state.chatDays=0;render();
    assert.deepEqual(projectRecentBaseChats().map(c=>c.id),['idle-a','idle-b','idle-c','idle-d','idle-e'],'0 includes all dates with exclusion taking precedence');
    state.chatDays=1;render();
    chats[0].timelineAt=at(29,23,59,59,999);chats[3].timelineAt=at(28);chats[4].sourceArchived=true;render();
    assert.deepEqual(projectRecentBaseChats().map(c=>c.id),['idle-b','idle-c','idle-e'],'1 D contains today plus manual entries, not late yesterday');
    chats[2].sourceArchived=true;render();assert.ok(!projectRecentBaseChats().some(c=>c.id==='idle-c'),'archive excludes even an always-included entry');chats[2].sourceArchived=false;
    now=at(30,23,59);render();
    document.hidden=true;dispatch('visibilitychange',{});
    now=at(31,0,5);document.hidden=false;dispatch('visibilitychange',{});
    assert.ok(!rendered().includes('data-chat="idle-b"')&&rendered().includes('data-chat="idle-c"'),'showing after a hidden or sleeping midnight immediately reconciles natural days');
    assert.ok(rendered().includes('aria-label="全部 1"'));
    chats[0].timelineAt=now;render();const beforeBlocked=rendered();now=at(32);draggedRecentProject='A';refreshRecentWindow();assert.equal(rendered(),beforeBlocked,'focus reconciliation keeps an active drag attached');draggedRecentProject=null;refreshRecentWindow();assert.ok(!rendered().includes('data-chat="idle-a"'),'reconciliation after dragging uses the current natural day');
    state.chatDays=365;chats[1].timelineAt=now;render();
    assert.ok(timer().milliseconds<=86400020,'a long D range still uses only the next midnight boundary');
    assert.ok(!timeouts.some(item=>item.callback.name==='refreshRecentWindow'),'D no longer schedules per-row expiry or retry polling');
    state.recentProjectSort='asc';render();
    assert.deepEqual(state.recentProjectOrder,persisted.recentProjectOrder,'legacy name mode never overwrites an existing custom project sequence');
    assert.equal(state.recentProjectSort,'custom');
    render();assert.deepEqual(state.recentProjectOrder,persisted.recentProjectOrder,'later refreshes retain the migrated manual sequence');
  } finally {
    chats=savedChats;projects=savedProjects;Object.assign(state,savedState);globalThis.Date=savedDate;document.hidden=savedHidden;draggedRecentProject=null;clearTimeout(calendarDateTimer);calendarDateTimer=0;calendarDay=savedCalendar;render();
  }
}`,context);
{
  const saved=JSON.parse(JSON.stringify(context.recentOrderForRestart));
  const reloaded=vm.createContext({...context,localStorage:{getItem:key=>key==='CodexChatPane.preferences-v1'?JSON.stringify(saved):null,setItem(){}}});
  vm.runInContext(script.slice(0,script.indexOf('const preferenceValue =')),reloaded);
  assert.deepEqual(JSON.parse(vm.runInContext('JSON.stringify(state.recentProjectOrder)',reloaded)),['D','E','A','B','C'],'observed project order survives restart');
}
vm.runInContext(`{
  const savedChats=chats,savedSelected=state.selectedChatId,savedMetrics=new Map(chatMetrics);
  try {
    const id='same-turn-regression',turnId='01a21ca7-6d7f-7f30-9985-c5208bc85d4e';
    chats=[{id,title:'Earlier completed turn',turnId,working:false,executionStatus:'completed',executionMs:17665}];
    state.selectedChatId=id;
    const turn={turnId,status:'completed',recentRequestSpeed:10.3,metrics:{durationMs:17665,completedTurnCount:1,ttftMs:4264,firstVisibleMs:4264,requestSpeed:10.3,toolWaitMs:1000}};
    rememberChatMetrics({threadId:id,latestTurnId:turnId,turns:[turn],latestRequest:{requestSpeed:10.3,cacheHitRate:95104/95320}});
    assert.ok(statusChatCurrentMarkup().includes('4.3s·10t/s·99.77%'));
    rememberChatMetrics({threadId:id,latestTurnId:'later-turn',turns:[{turnId:'later-turn',status:'completed',metrics:{durationMs:9999,completedTurnCount:1,ttftMs:9900}}],latestRequest:{requestSpeed:180,cacheHitRate:0.5}});
    const markup=statusChatCurrentMarkup();
    assert.ok(markup.includes('[18s]</span>'),'the displayed duration still belongs to the earlier turn');
    assert.ok(markup.includes('4.3s·10t/s·99.77%'),'a later snapshot cannot erase the displayed turn metrics or borrow its request');
    assert.ok(markup.includes('缓存命中率 99.77%'),'tooltip uses that same turn request');
  } finally {chats=savedChats;state.selectedChatId=savedSelected;chatMetrics.clear();for(const [id,data]of savedMetrics)chatMetrics.set(id,data);}
}`,context);
await vm.runInContext(`(async()=>{
  const savedChats=chats,savedSelected=state.selectedChatId,savedInvoke=nativeInvoke,savedMetrics=new Map(chatMetrics);
  try {
    const id='cold-turn-scope';chats=[{id,title:id,turnId:'earlier',working:false,executionStatus:'completed',executionMs:17665}];state.selectedChatId=id;chatMetrics.delete(id);
    const earlier={turnId:'earlier',status:'completed',recentRequestSpeed:10.3177,metrics:{durationMs:17665,completedTurnCount:1,requestCount:3,ttftMs:4264},latestRequest:{requestSpeed:10.3177,inputTokens:95320,outputTokens:63,cacheHitRate:95104/95320}};
    const later={threadId:id,latestTurnId:'later',turns:[{turnId:'later',metrics:{durationMs:9999,ttftMs:9000},latestRequest:{requestSpeed:180,cacheHitRate:0.5}}],latestRequest:{requestSpeed:180,cacheHitRate:0.5}};
    nativeInvoke=async(command,args)=>{assert.equal(command,'get_chat_metrics');assert.equal(args.turnId,'earlier');assert.equal(args.latestOnly,true);return {...later,turns:[...later.turns,earlier]};};
    await loadSelectedChatMetrics(id,true);
    assert.ok(statusChatCurrentMarkup().includes('4.3s·10t/s·99.77%'),'a cold status read requests the displayed turn even when the log has later turns');
    const tip=metricsTooltip(earlier.metrics,chatMetrics.get(id),chats[0]);
    assert.ok(tip.includes('总请求数 3'));
    assert.ok(tip.includes('输出 63 · 输入 95,320 · 缓存命中率 99.77%'));
    for(let i=0;i<40;i++)rememberChatMetrics({...later,latestTurnId:'later-'+i,turns:[{...later.turns[0],turnId:'later-'+i}]});
    assert.ok(chatMetrics.get(id).turns.length<=32,'the per-chat cache stays bounded');
    assert.ok(statusChatCurrentMarkup().includes('4.3s·10t/s·99.77%'),'the displayed older turn stays pinned when the cache fills');
    chatMetrics.delete(id);rememberChatMetrics(later);
    assert.ok(statusChatCurrentMarkup().includes('—·—·—')&&!statusChatCurrentMarkup().includes('180t/s'),'a genuinely missing turn never borrows the latest request');
  } finally {chats=savedChats;state.selectedChatId=savedSelected;nativeInvoke=savedInvoke;chatMetrics.clear();for(const [id,data]of savedMetrics)chatMetrics.set(id,data);}
})()`,context);
vm.runInContext(`{
  const savedChats=chats,savedSelected=state.selectedChatId,savedMetrics=new Map(chatMetrics);
  try {
    const id='metadata-scope',turnId='displayed-turn';
    const latest={requestSpeed:135000/5090,tokenSpeed:134000/3364,inputTokens:113539,outputTokens:135,cacheHitRate:110208/113539};
    const metrics={recordedOutputTokens:14664,modelElapsedMs:345454,requestSpeed:46.84609855442856,tokenSpeed:54.90165162205842,requestCount:31,durationMs:411000,ttftMs:25160};
    const data={threadId:id,latestTurnId:turnId,latestRequest:latest,turns:[{turnId,status:'inProgress',metrics,recentRequestSpeed:135000/5090,latestRequest:latest}]};
    chats=[{id,title:'Sample request',turnId,working:true,executionStatus:'inProgress',generation:{turnId,phase:'waiting'}}];
    state.selectedChatId=id;chatMetrics.clear();rememberChatMetrics(data);
    assert.ok(statusChatCurrentMarkup().includes('27t/s·97.07%'));
    assert.ok(runningMetricsMarkup().includes('Σ(1) 27 t/s'));
    assert.ok(runningMetricsTipMarkup().includes('26.5t/s'));
    assert.ok(metricsTooltip(metrics,chatMetrics.get(id),chats[0]).includes('26.5 t/s · 不含等待 39.8 t/s'));
    assert.ok(metricsSelectionMarkup(data,turnId).includes('42.4t/s'),'explicit turn-average detail statistics retain their scope');
    const other={id:'other-active',title:'Second request',turnId:'other-turn',working:true,generation:{turnId:'other-turn',phase:'thinking'}};
    chats.push(other);rememberChatMetrics({threadId:other.id,latestTurnId:other.turnId,turns:[{turnId:other.turnId,recentRequestSpeed:12.34,metrics:{requestSpeed:999},latestRequest:{requestSpeed:12.34}}]});
    assert.ok(runningMetricsMarkup().includes('Σ(2) 39 t/s'));
    assert.ok(runningMetricsTipMarkup().includes('26.5t/s')&&runningMetricsTipMarkup().includes('12.3t/s'));
    chats[0].generation.phase='tool';assert.ok(runningMetricsMarkup().includes('Σ(2) 39 t/s'));assert.ok(statusChatCurrentMarkup().includes('27t/s'));
    chats[0].generation.phase='waiting';assert.ok(runningMetricsMarkup().includes('Σ(2) 39 t/s'));
    chats[0].turnId=null;chats[0].generation=null;
    const transition=statusChatCurrentData();
    assert.equal(transition.values,'—·—·—','a new active message without a turn ID cannot inherit old first-token/cache values');
    assert.equal(transition.turnId,'','the action target cannot retain the old turn ID');
    assert.ok(transition.tooltip.includes('速度: 含等待 — · 不含等待 —'));
    assert.ok(transition.tooltip.includes('输出 — · 输入 — · 缓存命中率 —'));
    assert.ok(statusChatCurrentMarkup().includes('data-metrics-action="open"'),'the summary entry remains available');
    assert.ok(runningMetricsMarkup().includes('Σ(2) 12 t/s'),'the ID-less transition contributes zero');
    chats[0].turnId='next-turn';chats[0].generation={turnId:'next-turn',phase:'waiting'};
    assert.ok(statusChatCurrentMarkup().includes('—·—·—'));assert.ok(runningMetricsMarkup().includes('Σ(2) 12 t/s'));
    assert.ok(runningMetricsTipMarkup().includes('Sample request</span><span class="running-metrics-speed">—</span>'),'pending first settlement has the same unknown single speed in the breakdown');
    rememberChatMetrics({threadId:id,latestTurnId:'next-turn',turns:[{turnId:'next-turn',recentRequestSpeed:50,metrics:{ttftMs:1000},latestRequest:{requestSpeed:50,tokenSpeed:60,inputTokens:100,outputTokens:50,cacheHitRate:0.9}}]});
    assert.equal(statusChatCurrentData().values,'1.0s·50t/s·90.00%','new-turn settlement restores only the new turn metrics');
  } finally {chats=savedChats;state.selectedChatId=savedSelected;chatMetrics.clear();for(const [id,data]of savedMetrics)chatMetrics.set(id,data);}
}`,context);
vm.runInContext(`{
  const savedChats=chats,savedSelected=state.selectedChatId,savedMetrics=new Map(chatMetrics);
  try {
    const id='01a22156-d21f-71b2-9551-8b0167acec1d',turnId='01a221c1-896f-7111-a637-f346766ddb70';
    const recent=5287000/137874;
    chats=[{id,title:'Sleep sample',turnId,working:true,executionStatus:'inProgress',generation:{turnId,phase:'tool'}}];
    state.selectedChatId=id;chatMetrics.clear();
    rememberChatMetrics({threadId:id,latestTurnId:turnId,recentSpeed:{tokenSpeed:999},latestRequest:{requestSpeed:43.46338960689942},turns:[{turnId,recentRequestSpeed:recent,metrics:{requestSpeed:777},latestRequest:{requestSpeed:43.46338960689942}}]});
    assert.ok(statusChatCurrentMarkup().includes('38t/s'));
    assert.ok(runningMetricsMarkup().includes('Σ(1) 38 t/s'));
    assert.ok(runningMetricsTipMarkup().includes('38.3t/s'));
    assert.ok(!statusChatCurrentMarkup().includes('43t/s'),'last request is not the weighted window');
    chats[0].generation.phase='waiting';assert.ok(runningMetricsMarkup().includes('Σ(1) 38 t/s'),'tool return without settlement does not jump');
    chats[0].waitingForInput=true;chats[0].generation.phase='output';assert.ok(runningMetricsMarkup().includes('Σ(1) 38 t/s'));
    chats[0].generation.phase='user';assert.ok(runningMetricsMarkup().includes('Σ(0) 0 t/s'));
    chats[0].working=false;chats[0].executionStatus='completed';
    assert.ok(statusChatCurrentMarkup().includes('38t/s'));assert.ok(runningMetricsMarkup().includes('Σ(0) 0 t/s'));
    chats[0].working=true;chats[0].executionStatus='inProgress';chats[0].turnId=null;chats[0].generation=null;
    assert.equal(statusChatCurrentData().values,'—·—·—');assert.ok(runningMetricsMarkup().includes('Σ(1) —'));
  } finally {chats=savedChats;state.selectedChatId=savedSelected;chatMetrics.clear();for(const [id,data]of savedMetrics)chatMetrics.set(id,data);}
}`,context);
await vm.runInContext(`(async () => {
  const saved={projects,chats,folderPreferences,nativeInvoke,open:state.openFolders,locals:state.localProjectFolders,sort:state.projectNameSort,selected:state.selectedProjectIds};
  try {
    nativeInvoke=null;chats=[];folderPreferences={};state.selectedProjectIds=new Set();state.projectNameSort='off';
    endDrag();
    const folderHeader={dataset:{dragFolder:'ReviewProbe'},attrs:{},classList:{add(){},remove(){}},setAttribute(name,value){this.attrs[name]=value;},closest(selector){
      if(selector.includes('.project-structure .folder-row[data-drag-folder]')||selector === '.project-structure .folder-row')return this;
      if(selector === '.project-structure .folder-row[draggable="true"][data-drag-folder]'&&this.attrs.draggable==='true')return this;
      return null;
    }};
    const firstTimer=timeouts.length;
    dispatch('pointerdown',{target:folderHeader,button:0,clientX:20,clientY:20});
    for(const timer of timeouts.slice(firstTimer))if(timer.milliseconds===DRAG_HOLD_MS&&!timer.cancelled)timer.callback();
    let folderDragPrevented=false;
    dispatch('dragstart',{target:folderHeader,dataTransfer:{setData(){}},preventDefault(){folderDragPrevented=true;}});
    assert.equal(folderDragPrevented,false,'ordinary Projects folders allow native dragstart');
    assert.equal(draggedFolder?.key,'ReviewProbe','the header starts a folder drag');
    assert.ok(press?.held,'the folder header is a pointer drag source without a hold');
    endDrag();
    assert.ok(!('dragCollapse' in document.documentElement.dataset),'folder header hold never collapses the tree');
    state.localProjectFolders=new Set(['F','F/Child','G']);state.openFolders=new Set(['F',AUTO_PROJECT_FOLDER_KEY]);
    projects=['a','b','c'].map(id=>({...saved.projects[0],id,name:id,synthetic:false,folders:['F'],folder:'F'}));
    projects.push({...projects[0],id:'u',name:'u',folder:'',folders:[]},{...projects[0],id:'v',name:'v',folder:'',folders:[]});
    const members=folder=>projects.filter(p=>projectFolders(p).includes(folder)||!folder&&!projectFolders(p).length);
    const ids=folder=>sortProjects(members(folder),folder).map(p=>p.id);
    const row=(id,folder='F')=>({dataset:{project:id,projectFolder:folder},classList:{add(){},remove(){}},getBoundingClientRect(){return {top:100,bottom:140};},closest(selector){return selector === ".project-structure .project-row[draggable='true']" || selector === '.project-structure .project-row' ? this : null;}});
    const event=(target,y=110)=>({target,clientY:y,preventDefault(){},dataTransfer:{setData(){}}});
    const open=JSON.stringify([...state.openFolders]);
    assert.ok(beginDrag(event(row('c'))));
    assert.ok(!('dragCollapse' in document.documentElement.dataset),'Projects drag never hides folders');
    const before=projectRowDropTarget(event(row('a')));assert.equal(before.mode,'before');
    updateDragHover(event(row('a')));assert.equal(JSON.stringify([...state.openFolders]),open);
    await performDrop(event(row('a')));assert.deepEqual(ids('F'),['c','a','b']);
    beginDrag(event(row('c')));await performDrop(event(row('b'),135));assert.deepEqual(ids('F'),['a','b','c']);
    folderPreferences=JSON.parse(localStorage.getItem(FOLDERS_KEY));assert.deepEqual(ids('F'),['a','b','c'],'reload preserves custom order');
    projects.unshift({...projects[0],id:'new',name:'new'});assert.deepEqual(ids('F'),['a','b','c','new'],'new project appends despite source order');
    folderPreferences=JSON.parse(localStorage.getItem(FOLDERS_KEY));assert.deepEqual(ids('F'),['a','b','c','new']);
    assert.ok(reorderProjects(['v'],'','u','before'));assert.deepEqual(ids(''),['v','u']);
    const node={dataset:{folder:'G'},classList:{contains:name=>name==='folder-node'},hasAttribute:name=>name==='data-folder',children:[]};
    const header={dataset:{},classList:{add(){},remove(){}},closest(selector){return selector === '.project-structure .folder-row'||selector === '.folder-row'?this:selector === '.folder-node'?node:null;}};
    node.children=[{...header,classList:{contains:name=>name==='folder-row'}}];
    beginDrag(event(row('a')));assert.equal(projectRowDropTarget(event(header)).element,header);
    await performDrop(event(header));assert.deepEqual(projectFolders(byProject('a')),['G']);
    assert.ok(state.openFolders.has('G'),'a successful drop keeps the target visible');
    const afterSuccessOpen=JSON.stringify([...state.openFolders]);
    const stable=JSON.stringify({order:folderPreferences.projectOrder,folders:projects.map(p=>p.folders)});
    beginDrag(event(row('b')));updateDragHover(event(header));endDrag();
    assert.equal(JSON.stringify({order:folderPreferences.projectOrder,folders:projects.map(p=>p.folders)}),stable,'cancel leaves order and membership intact');
    beginDrag(event(row('b')));await performDrop(event({closest(){return null;}}));endDrag();
    assert.equal(JSON.stringify({order:folderPreferences.projectOrder,folders:projects.map(p=>p.folders)}),stable,'invalid drop leaves data intact');
    assert.equal(JSON.stringify([...state.openFolders]),afterSuccessOpen);
    assert.ok(renderTreeNode(buildTree(projects,state.localProjectFolders)).includes('data-drag-folder="G" draggable="true"'),'ordinary folder headers are draggable');
    assert.equal(folderMoveTarget('F','F'),null);assert.equal(folderMoveTarget('F','F/Child'),null);
    assert.equal(reorderProjectFolder('F/Child','G','before'),false,'dragging folders only changes sibling order');
    assert.ok(reorderProjectFolder('G','F','before'));assert.deepEqual([...state.localProjectFolders],['G','F','F/Child']);
    assert.deepEqual(expandImportedFolders(compactFolders()).projectOrder,folderPreferences.projectOrder,'export/import preserves per-group ordering');
    saveFolders();assert.ok(validateConfiguration({version:1,data:{[FOLDERS_KEY]:localStorage.getItem(FOLDERS_KEY)}}));
  } finally {endDrag();projects=saved.projects;chats=saved.chats;folderPreferences=saved.folderPreferences;nativeInvoke=saved.nativeInvoke;state.openFolders=saved.open;state.localProjectFolders=saved.locals;state.projectNameSort=saved.sort;state.selectedProjectIds=saved.selected;}
})()`,context);
await vm.runInContext(`(async () => {
  const saved={state:{...state},projects,chats,nativeInvoke};
  try {
    nativeInvoke=null;suppressChatOpen=false;
    projects=[{...projects[0],id:'linked-a',name:'A',folder:'Folder A',folders:['Folder A']},{...projects[0],id:'linked-b',name:'B',folder:'Folder B',folders:['Folder B']}];
    chats=[{...chats[0],id:'linked-chat',projectId:'linked-b',folder:'',working:false}];
    state.openFolders=new Set();state.localProjectFolders=new Set(['Folder A','Folder B']);state.selectedProjectIds=new Set();state.selectedChatIds=new Set();state.openChatFolders=new Set();state.projectId='linked-a';state.projectRecentLinked=true;
    const click=target=>dispatch('click',{target,preventDefault(){}});
    const folder={dataset:{folder:'Folder A'},closest(selector){return ['[data-folder]','.folder-row'].includes(selector)?this:null;}};
    const row={dataset:{chat:'linked-chat'},closest(selector){return ['[data-chat]','.project-recent-list'].includes(selector)?this:null;}};
    const highlighted=()=>projectRow(projects[1],0,false,false,true,'','Folder B').includes('aria-selected="true"');
    click(folder);assert.equal(state.selectedProjectFolder,'Folder A');
    click(row);
    assert.ok(highlighted(),'linked dynamic click must clear stale folder selection and highlight the target project');
    assert.deepEqual(projectChats().map(chat=>chat.id),['linked-chat']);assert.equal(state.selectedChatId,'linked-chat');
    state.selectedProjectIds=new Set(['linked-a']);click(row);
    assert.ok(highlighted(),'linked click replaces stale project multiselection');assert.equal(state.selectedProjectIds.size,0);
    assert.ok(projectChatList().includes('data-chat="linked-chat"'));assert.ok(chatRow(chats[0]).includes(' selected'));
    click(row);assert.ok(highlighted(),'normal linked click remains selected');
    assert.ok(!renderProjectPane().includes('class="tree-path"'),'Projects titlebar hides the visible branch path');
  } finally {Object.assign(state,saved.state);projects=saved.projects;chats=saved.chats;nativeInvoke=saved.nativeInvoke;}
})()`,context);
await vm.runInContext(`(async () => {
  const saved={state:{...state},projects,chats,folderPreferences,nativeInvoke,setTimeout,clearTimeout,refreshProjectDragFolder,queryAll:document.querySelectorAll};
  endDrag();
  let clock=0,timerId=0;const timers=new Map(),refreshes=[],elements=[];
  setTimeout=(callback,ms)=>{const id=++timerId;timers.set(id,{at:clock+ms,callback});return id;};
  clearTimeout=id=>timers.delete(id);
  const advance=ms=>{const to=clock+ms;let count=0;for(;;){const next=[...timers].filter(([,timer])=>timer.at<=to).sort((a,b)=>a[1].at-b[1].at)[0];if(!next)break;assert.ok(count++<100);clock=next[1].at;timers.delete(next[0]);next[1].callback();}clock=to;};
  const classes=(...initial)=>{const values=new Set(initial);return {contains:name=>values.has(name),add:(...names)=>names.forEach(name=>values.add(name)),remove:(...names)=>names.forEach(name=>values.delete(name))};};
  const folder=path=>{
    const node={dataset:{folder:path},classList:classes('folder-node'),hasAttribute:name=>name==='data-folder',parentElement:null};
    const header={dataset:{dragFolder:path},classList:classes('folder-row'),parentElement:node,closest(selector){return ['.project-structure .folder-row','.folder-row'].includes(selector)?this:['.folder-node','.project-structure .folder-node'].includes(selector)?node:null;}};
    node.children=[header];elements.push(header);return {node,header};
  };
  const branches=Object.fromEntries(['S','T','T/Child','K','E','C'].map(path=>[path,folder(path)]));
  const row=(id,path)=>{const element={dataset:{project:id,projectFolder:path},attrs:{draggable:'true'},classList:classes('project-row'),setAttribute(name,value){this.attrs[name]=value;},getBoundingClientRect(){return {top:100,bottom:140};},closest(selector){
    if(selector==='.project-structure .folder-node')return branches[path]?.node;
    if(selector==='.project-structure .project-row')return this;
    if(selector.includes('project-row[draggable=')&&this.attrs.draggable==='true')return this;
    return null;
  }};elements.push(element);return element;};
  const outside={closest(){return null;}};
  const event=(target,y=110)=>({target,clientY:y,button:0,preventDefault(){},dataTransfer:{setData(){}}});
  const hover=target=>dispatch('dragover',event(target));
  const start=(id,path)=>{const element=row(id,path);dispatch('pointerdown',event(element));advance(DRAG_HOLD_MS);dispatch('dragstart',event(element));assert.ok(draggedProjectIds.includes(id));return element;};
  const order=path=>sortProjects(projects.filter(p=>projectFolders(p).includes(path)||!path&&!projectFolders(p).length),path).map(p=>p.id);
  try {
    nativeInvoke=null;chats=[];folderPreferences={projectOrder:{S:['a','b'],T:['t1','t2'],'':['v']}};state.projectNameSort='off';state.projectQuery='';state.selectedProjectIds=new Set();
    state.localProjectFolders=new Set(Object.keys(branches));state.openFolders=new Set(['S','K']);
    projects=[['a','S'],['b','S'],['t1','T'],['t2','T'],['v','']].map(([id,path])=>({...saved.projects[0],id,name:id,synthetic:false,folder:path,folders:path?[path]:[]}));
    refreshProjectDragFolder=key=>refreshes.push(key);
    document.querySelectorAll=selector=>selector==='.drop-target, .drop-before, .drop-after'?elements.filter(element=>['drop-target','drop-before','drop-after'].some(name=>element.classList.contains(name))):saved.queryAll(selector);
    const original=JSON.stringify([...state.openFolders]),data=()=>JSON.stringify({folders:projects.map(p=>p.folders),order:folderPreferences.projectOrder});
    const originalData=data();
    start('a','S');hover(branches.T.header);advance(499);assert.ok(!state.openFolders.has('T'),'fast passage stays collapsed');
    hover(outside);advance(1);assert.ok(!state.openFolders.has('T'),'leaving cancels the pending timer');
    hover(branches.T.header);advance(250);hover(branches.T.header);advance(249);assert.ok(!state.openFolders.has('T'));
    advance(1);assert.ok(state.openFolders.has('T'),'continuous 500ms hover expands once');assert.deepEqual([...projectDragExpanded],['T']);
    const first=row('t1','T');hover(first);advance(500);assert.ok(state.openFolders.has('T'),'header to child row stays inside the branch');assert.ok(first.classList.contains('drop-before'));
    hover(branches['T/Child'].header);advance(500);assert.ok(state.openFolders.has('T/Child')&&state.openFolders.has('T'));
    dispatch('dragleave',{target:branches['T/Child'].header,relatedTarget:branches.K.header});
    assert.ok(!state.openFolders.has('T')&&!state.openFolders.has('T/Child'));assert.ok(state.openFolders.has('K'),'originally expanded target is preserved');
    endDrag();advance(1000);assert.equal(JSON.stringify([...state.openFolders]),original);assert.equal(data(),originalData,'cancel and hover never change membership or order');
    start('a','S');hover(branches.T.header);advance(500);hover(first);await performDrop(event(first));
    assert.deepEqual(order('T'),['a','t1','t2'],'one drop moves and inserts at the first position');assert.deepEqual(projectFolders(byProject('a')),['T']);assert.ok(state.openFolders.has('T'));
    folderPreferences=JSON.parse(localStorage.getItem(FOLDERS_KEY));assert.deepEqual(order('T'),['a','t1','t2'],'cross-group position survives reload');
    start('b','S');const last=row('t2','T');hover(last);await performDrop(event(last,135));assert.deepEqual(order('T'),['a','t1','t2','b']);
    folderPreferences=JSON.parse(localStorage.getItem(FOLDERS_KEY));assert.deepEqual(order('T'),['a','t1','t2','b'],'last-position insertion survives reload');
    start('v','');hover(branches.E.header);await performDrop(event(branches.E.header));assert.deepEqual(order('E'),['v']);assert.ok(state.openFolders.has('E'),'empty title drop appends and stays visible without waiting');
    start('t2','T');await performDrop(event(row('a','T')));assert.deepEqual(order('T'),['t2','a','t1','b'],'same-group insertion stays compatible');
    start('t2','T');await performDrop(event(branches.T.header));assert.deepEqual(order('T'),['a','t1','b','t2'],'dropping on the same title appends only within that group');
    const expected=order('T');
    for(const sort of ['asc','desc']){state.projectNameSort=sort;savePreferences();state.projectNameSort=JSON.parse(localStorage.getItem(PREFERENCES_KEY)).projectNameSort;assert.deepEqual(order('T'),expected);dispatch('click',{target:{dataset:{action:'cycle-project-name-sort'},closest(selector){return selector==='[data-action]'?this:null;}}});assert.equal(state.projectNameSort,sort,'the old action entry is disabled');}
    assert.deepEqual(sortFolderEntries([['K',{}],['S',{}]]).map(([name])=>name),['S','K'],'old name settings do not sort sibling folders');
    const stableData=data(),stableOpen=JSON.stringify([...state.openFolders]);
    const source=start('t1','T');hover(branches.C.header);advance(500);assert.ok(state.openFolders.has('C'));
    dispatch('keydown',{key:'Escape',target:source,preventDefault(){}});advance(1000);assert.equal(JSON.stringify([...state.openFolders]),stableOpen);assert.equal(data(),stableData,'Escape restores temporary folders and preserves data');
    start('t1','T');hover(branches.C.header);advance(499);dispatch('dragend',{target:source});advance(1000);assert.ok(!state.openFolders.has('C'));assert.equal(timers.size,0,'end clears pending hover work');
    assert.ok(state.openFolders.has('K')&&state.openFolders.has('T')&&state.openFolders.has('E'));
    for(const destination of ['S','T'])for(const placement of ['header','before','after'])for(const origin of ['a','t1']) {
      endDrag();folderPreferences={projectOrder:{S:['a','b'],T:['t1','t2'],Shared:['a']}};
      projects=[['a','S'],['b','S'],['t1','T'],['t2','T']].map(([id,path])=>({...saved.projects[0],id,name:id,synthetic:false,folder:path,folders:id==='a'?['S','Shared']:[path]}));
      state.localProjectFolders=new Set(['S','T','Shared']);state.openFolders=new Set(['S','T']);state.selectedProjectIds=new Set(['a','t1']);
      start(origin,origin==='a'?'S':'T');
      const neighbor=destination==='S'?'b':'t2';
      const target=placement==='header'?branches[destination].header:row(neighbor,destination);
      dispatch('dragover',event(target,placement==='after'?135:110));
      dispatch('drop',event(target,placement==='after'?135:110));
      const expected=placement==='before'?['a','t1',neighbor]:[neighbor,'a','t1'];
      assert.deepEqual(order(destination),expected,'mixed-group selection '+origin+' to '+destination+' '+placement);
      assert.ok(projectFolders(byProject('a')).includes(destination)&&projectFolders(byProject('t1')).includes(destination));
      if(destination==='S')assert.deepEqual(projectFolders(byProject('a')),['S','Shared'],'an existing target member only reorders and keeps its other memberships');
      folderPreferences=JSON.parse(localStorage.getItem(FOLDERS_KEY));assert.deepEqual(order(destination),expected,'mixed selection order reloads');
      assert.ok(folderPreferences.projects.t1.folders.includes(destination)&&folderPreferences.projects.a.folders.includes(destination),'mixed selection membership reloads');
    }
  } finally {endDrag();setTimeout=saved.setTimeout;clearTimeout=saved.clearTimeout;refreshProjectDragFolder=saved.refreshProjectDragFolder;document.querySelectorAll=saved.queryAll;Object.assign(state,saved.state);projects=saved.projects;chats=saved.chats;folderPreferences=saved.folderPreferences;nativeInvoke=saved.nativeInvoke;}
})()`,context);
await vm.runInContext(`(async () => {
  const saved={state:{...state},projects,chats,view:recentStatusView,folders:folderPreferences,savedLayout:savedFolderLayout,invoke:nativeInvoke,loaded:nativeLoaded,render,refreshSelectedChatMetrics,syncLiveTimers};
  endDrag();
  try {
    const now=Date.now(),project={...projects[0],id:'retained-status-project',name:'Status',synthetic:false};projects=[project];
    const make=(id,unread)=>({...chats[0],id,title:id,projectId:project.id,folder:'',timelineAt:now,working:false,waitingForInput:false,codexUnread:unread,attentionAt:unread?now:0,executionStatus:'completed',sourceArchived:false,reasons:[],diagnostic:null,localDiagnostic:null,error:false});
    chats=[make('retained-a',true),make('retained-b',true),make('retained-c',false)];
    Object.assign(state,{recentStatus:'unread',recentQuery:'',recentExcludedProjectIds:[],chatDays:3,recentChatSort:'custom',recentChatOrder:['retained-a','retained-b','retained-c'],recentProjectSort:'off',recentIncludedChatIds:new Set(),recentExcludedChatIds:new Set()});
    recentStatusView={key:'',ids:[]};
    const ids=()=>recentVisibleChats().map(chat=>chat.id);
    assert.deepEqual(ids(),['retained-a','retained-b']);
    chats[0].codexUnread=false;chats[0].attentionAt=0;
    assert.deepEqual(ids(),['retained-a','retained-b'],'completion opened/read remains in its original position');
    state.recentChatOrder=['retained-b','retained-a','retained-c'];recentStatusView.sortKey='';assert.deepEqual(ids(),['retained-b','retained-a'],'manual sorting changes order without discarding a retained read chat');
    state.recentChatOrder=['retained-a','retained-b','retained-c'];recentStatusView.sortKey='';assert.deepEqual(ids(),['retained-a','retained-b']);
    assert.ok(recentStatusButtons(projectRecentChats()).includes('aria-label="待查看 1"'));
    chats[2].codexUnread=true;chats[2].attentionAt=now;
    assert.deepEqual(ids(),['retained-a','retained-b','retained-c'],'newly matching chat joins once');assert.deepEqual(ids(),['retained-a','retained-b','retained-c']);
    state.recentStatus='working';assert.deepEqual(ids(),[]);state.recentStatus='unread';assert.deepEqual(ids(),['retained-b','retained-c'],'switching away and back recalculates real state');
    state.recentQuery='retained-b';assert.deepEqual(ids(),['retained-b']);state.recentQuery='';assert.deepEqual(ids(),['retained-b','retained-c']);
    state.recentExcludedChatIds.add('retained-b');assert.deepEqual(ids(),['retained-c']);chats[2].sourceArchived=true;assert.deepEqual(ids(),[],'explicit archive overrides status retention');
    const raw={id:'unchanged-project',name:'Unchanged',count:1,latest:1,path:'D:/unchanged',pathValid:true};
    projects=[nativeProject(raw,0)];chats=[];nativeLoaded=true;
    let updates={projects:[raw],chats:[]},renders=[];nativeInvoke=async()=>updates;render=background=>renders.push(background);refreshSelectedChatMetrics=async()=>{};syncLiveTimers=()=>{};
    pendingFullRefresh=pendingCatalogRefresh=pendingHistoryRefresh=false;pendingActivityIds.clear();pendingHistoryIds.clear();
    pendingActivityIds.add('probe');await flushSourceRefresh();assert.deepEqual(renders,[],'identical project payload does not render');
    updates={projects:[{...raw,count:2}],chats:[]};pendingActivityIds.add('probe');await flushSourceRefresh();assert.deepEqual(renders,[],'backend aggregate metadata alone does not redraw lists derived from chat records');assert.equal(projects[0].count,2);
    updates={projects:[{...raw,name:'Changed'}],chats:[]};pendingActivityIds.add('probe');await flushSourceRefresh();assert.deepEqual(renders,[true],'project structural metadata still refreshes the view');
    folderPreferences={};savedFolderLayout='';
    saveFolders();const writes=timeouts.filter(timer=>timer.milliseconds===160).length;saveFolders();assert.equal(timeouts.filter(timer=>timer.milliseconds===160).length,writes,'unchanged folder layout is not scheduled twice');
    projects[0].folder='Persisted';projects[0].folders=['Persisted'];saveFolders();assert.equal(timeouts.filter(timer=>timer.milliseconds===160).length,writes+1,'a real folder edit still schedules persistence');
    const pinned={...projects[0],id:'visible-pinned',folder:'Nested/Hidden',folders:['Nested/Hidden'],codexPinned:true};
    state.openFolders=new Set([AUTO_PROJECT_PIN_KEY,'Keep','Keep/Branch']);expandProjectPath(pinned);assert.deepEqual([...state.openFolders],[AUTO_PROJECT_PIN_KEY,'Keep','Keep/Branch','Nested','Nested/Hidden'],'locating opens the ordinary branch and preserves pinned expansion');
    const pinnedChat={...chats[0],id:'visible-pinned-chat',projectId:pinned.id,folder:'Nested/Hidden',codexPinned:true};
    state.openChatFolders=new Set([autoChatPinKey(pinned.id),chatFolderKey(pinned.id,'Keep')]);expandChatPath(pinnedChat);assert.deepEqual([...state.openChatFolders],[autoChatPinKey(pinned.id),chatFolderKey(pinned.id,'Keep'),chatFolderKey(pinned.id,'Nested'),chatFolderKey(pinned.id,'Nested/Hidden')],'locating opens ordinary chat ancestors without closing other branches');
  } finally {Object.assign(state,saved.state);projects=saved.projects;chats=saved.chats;recentStatusView=saved.view;folderPreferences=saved.folders;savedFolderLayout=saved.savedLayout;nativeInvoke=saved.invoke;nativeLoaded=saved.loaded;render=saved.render;refreshSelectedChatMetrics=saved.refreshSelectedChatMetrics;syncLiveTimers=saved.syncLiveTimers;pendingActivityIds.clear();pendingHistoryIds.clear();}
})()`,context);
context.CSS ??= {escape:String};
await vm.runInContext(`(async()=>{
  const id='model-row', chat={id,title:'Example',turnId:'one',working:true,activitySynced:true,sourceArchived:false,reasons:[],folder:''};
  const row=(id,top)=>({dataset:{chat:id},querySelector:()=>null,getBoundingClientRect:()=>({top,bottom:top+20,height:20}),closest:()=>({getBoundingClientRect:()=>({top:0,bottom:200})})});
  const visible=row(id,30), hidden=row('offscreen',230), requests=[];
  const oldQuery=document.querySelectorAll;
  document.querySelectorAll=selector=>selector==='.project-recent-list .chat-row[data-chat]'?[visible,visible,hidden]:[];
  document.hidden=false;recentTiersReady=true;activityRefreshInFlight=false;
  chats=[chat,{...chat,id:'offscreen'}];
  nativeInvoke=(command,args)=>new Promise(resolve=>requests.push({command,args,resolve}));
  const first=refreshVisibleChatModels();
  assert.deepEqual(requests[0].args.threadIds,[id],'only visible IDs are requested, with copies deduplicated');
  assert.equal(requests[0].args.includeTurnDetails,true);
  assert.equal(requests[0].args.includeTier,false);
  assert.equal(requests[0].args.expectedTurns[id],'one','the native model lookup is bound to the requested turn');
  requests[0].resolve([[id,'one','priority',{model:'GPT-6.2-sol',effort:'xhigh'}]]);
  await first;
  assert.ok(chatModelMarkup(chat).includes('6.2-S·x')&&!chatRow(chat).includes('chat-turn-model'));
  const activeRow=globalChatRow(chat,true,true);
  assert.ok(activeRow.includes('6.2-S·x</span>')&&!activeRow.includes('GPT-6.2-sol'),'model configuration is only displayed in the suffix');
  chats[0]={...chat,serviceTier:'default',model:'unsent'};await refreshVisibleChatModels();
  assert.equal(requests.length,1,'a settings-only change does not trigger a model read');
  chats[0]={...chat,turnId:'two'};
  const obsolete=refreshVisibleChatModels();
  chats[0]={...chat,turnId:'three'};
  requests[1].resolve([[id,'two','default',{model:'gpt-obsolete',effort:'low'}]]);
  await obsolete;
  assert.ok(chatModelMarkup(chats[0]).includes('6.2-S·x'),'an old reply leaves the last confirmed display intact');
  requests[2].resolve([[id,'three','default',{model:'gpt-6.2-astra'}]]);
  await Promise.resolve();
  assert.ok(chatModelMarkup(chats[0]).includes('>6.2-A</span>'),'confirmed model replaces the pair without borrowing old effort');
  chats[0]={...chats[0],generation:{turnId:'three',config:{model:'gpt-6.2-astra',effort:'high'}}};
  assert.ok(chatModelMarkup(chats[0]).includes('6.2-A·h'),'same-turn live data completes the model label');
  for(let index=0;index<5;index++){
    chats[0]={...chats[0],metricsRevision:index,executionMs:index*1000};await refreshVisibleChatModels();
  }
  assert.equal(requests.length,3,'ordinary output and elapsed time cannot trigger a repeated model read without lightning');
  state.showChatModels=false;
  const disabledRow=globalChatRow(chats[0],true,true);
  assert.ok(!disabledRow.includes('chat-turn-model')&&!disabledRow.includes('GPT-6.2-astra'),'disabling the suffix does not move model data into the tooltip');
  chats[0]={...chat,turnId:'four'};await refreshVisibleChatModels();
  assert.equal(requests.length,3,'disabling the label prevents background model reads');
  state.showChatModels=true;document.hidden=true;await refreshVisibleChatModels();
  assert.equal(requests.length,3,'hidden pane does not initiate a model read');
  document.hidden=false;
  chats[0]={...chat,turnId:'fast',generation:{turnId:'fast',config:{model:'gpt-6.2-sol',effort:'xhigh'}}};
  await refreshVisibleChatModels();
  assert.equal(requests.length,3,'an opening configuration already delivered by activity needs no model lookup');
  assert.ok(chatModelMarkup(chats[0]).includes('6.2-S·x'));
  const sideTitle=chatTitleMarkup({...chat,attachedParentId:'parent'},true);
  assert.ok(sideTitle.indexOf('chat-star-button')<sideTitle.indexOf('side-chat-badge')&&sideTitle.indexOf('side-chat-badge')<sideTitle.indexOf('class="chat-title"')&&sideTitle.includes('>sc</span>'));
  assert.ok(!chatTitleMarkup(chat,true).includes('side-chat-badge'),'ordinary and manually attached chats get no Side Chat badge');
  for(const [model,effort,expected] of [
    ['GPT-6.2-Astra','xhigh','6.2-A·x'],['gpt-6.1 Terra','ultra','6.1-T·U'],
    ['gpt-6-luna','max','6.0-L·M'],['gpt-6.2-sol','medium','6.2-S·m'],
    ['gpt-6.2-sol','low','6.2-S·l'],['gpt-6.2-other','high','6.2-other·h'],
  ]){
    const configChat={...chat,id:'compact-model',turnId:'label',generation:{turnId:'label',config:{model,effort}}};
    assert.ok(chatModelMarkup(configChat).includes('>'+expected+'</span>'),expected);
  }
  document.querySelectorAll=oldQuery;
})()`,context);
console.log('Frontend checks passed: source refresh, previews, folders, config, metrics windows, quota tips, scope, async selection, subagent navigation, locale, resizing, idle expiry, model labels and stable project order.');
process.exit(0);
