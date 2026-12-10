
import { createDynamicStore } from './dynamic.js';
import { t, ui, setLanguage, language, configureLanguagePersistence } from './i18n.js';
import {createUsageView, resetCardsTip, resetCardUrgency, createQuotaNoticeView, quotaCompact, usagePriceDate} from './usage.js';
import {version as appVersion} from '../package.json';
import {createCodexRadar} from './codex-radar-view.js';
import {createChatNavigation,createDesktopFollowGate} from './chat-navigation.js';
import {readChatParents,chatTreeSelectionRoots,chatTreeDescendants,chatTreeProject,chatForest,chatFolderRoots,visibleChatBranches} from './chat-tree.js';
import {aggregateRequestSpeed,countActiveSpeedAgents,currentRequestSpeed,modelRequestActive,chatSpeedActive,turnLatestRequest,tooltipRequestSpeeds} from './request-speed.js';
const nativeInvoke = window.__PANE_TEST_INSTANCE__ ? undefined : window.__TAURI__?.core?.invoke;
const quotaNoticeView = createQuotaNoticeView({invoke:(...args)=>nativeInvoke(...args),element:()=>document.getElementById('quota-reset-notice')});
const nativeWindow = window.__PANE_TEST_INSTANCE__ ? undefined : window.__TAURI__?.window?.getCurrentWindow();
const PreviewWebviewWindow = window.__TAURI__?.webviewWindow?.WebviewWindow;
const PREVIEW_WINDOW_LABEL = 'conversation-preview';
const PREVIEW_OPEN_EVENT = 'conversation-preview-open';
const previewThreadId = new URLSearchParams(window.location?.search || '').get('preview') || '';
const isPreviewWindow = Boolean(previewThreadId);
const metricsThreadId = new URLSearchParams(window.location?.search || '').get('metrics') || '';
const isMetricsWindow = Boolean(metricsThreadId);
const isUsageWindow = new URLSearchParams(window.location?.search || '').get('usage') === '1';
const isRadarWindow = new URLSearchParams(window.location?.search || '').get('radar') === '1';
const isChatTreePickerWindow = new URLSearchParams(window.location?.search || '').get('chat-tree-picker') === '1';
const isAuxiliaryWindow = isPreviewWindow || isMetricsWindow || isUsageWindow || isRadarWindow || isChatTreePickerWindow;
const radarView = !isAuxiliaryWindow || isRadarWindow ? createCodexRadar({document,window,invoke:nativeInvoke,storage:localStorage,language,popup:isRadarWindow,enabled:()=>state.codexRadarEnabled===true,loadConfig:async()=>{await loadToolConfig();render();}}) : null;
const desktopFollow = createDesktopFollowGate();
const chatNavigation = createChatNavigation({
  open:async(id,navigate,isCurrent)=>{
    const chat=chats.find(c=>c.id===id);
    return chat ? openChatTarget(chat,navigate,isCurrent) : false;
  },
  changed:()=>updateHistoryControls(),
});
configureLanguagePersistence(!nativeInvoke);
const dynamicStorage = nativeInvoke ? {getItem:()=>null, setItem() {}} : localStorage;
const dynamic = createDynamicStore(dynamicStorage);
const THEME_MODES = ['light','dark','system'];
const systemLightTheme = window.matchMedia?.('(prefers-color-scheme: light)');
function applyTheme() {
  const theme = state.theme === 'system' ? (systemLightTheme?.matches ? 'light' : 'dark') : state.theme;
  if (document.documentElement.dataset.theme !== theme) document.documentElement.dataset.theme = theme;
}
function icon(name, extra = "") {
  return ui`<svg class="icon ${extra}" aria-hidden="true"><use href="#i-${name}"></use></svg>`;
}

let projects = [];
let chats = [];
let speedAgents = [];
let speedAgentIds = new Set();
let activeSpeedAgentCounts = new Map();
const CHAT_FOLDER_SEPARATOR = "\u001f";
const AUTO_CHAT_FOLDER_LABEL = "对话";
const AUTO_PROJECT_FOLDER_LABEL = "项目";
const AUTO_PROJECT_FOLDER_KEY = "auto:projects";
const AUTO_PIN_LABEL = "PIN";
const AUTO_STAR_LABEL = "STAR";
const AUTO_PRIORITY_LABEL = "PIN / STAR";
const AUTO_PROJECT_PIN_KEY = "auto:pin";
const chatFolderKey = (projectId, folder) => ui`${projectId}${CHAT_FOLDER_SEPARATOR}${folder}`;
const chatFolderName = key => key.split(CHAT_FOLDER_SEPARATOR)[1] || "";
const autoChatFolderKey = projectId => ui`auto:${projectId}`;
const autoChatPinKey = projectId => ui`auto:pin:${projectId}`;
const isReservedFolderName = name => [AUTO_PIN_LABEL, AUTO_STAR_LABEL, AUTO_PRIORITY_LABEL, AUTO_PROJECT_FOLDER_LABEL, t(AUTO_PROJECT_FOLDER_LABEL)].includes(name);
const isAutoProjectFolderKey = key => key === AUTO_PROJECT_FOLDER_KEY || key === AUTO_PROJECT_PIN_KEY;
const PROJECT_DYNAMIC_FOLDER_KEY = "dynamic:projects";

const CHAT_SORT_VALUES = ['status-asc', 'name-asc', 'name-desc', 'custom'];
const CHAT_SORT_FIELDS = ['recentChatSort', 'dynamicChatSort'];
const state = {
  allChatsOpen:false,
  projectId: '',
  projectChatLayout: 'inline',
  openProjectId: '',
  openProjectBranch: '',
  openPinnedProjectIds: new Set(),
  openPinnedChatFolders: new Set(),
  archiveProjectIds: new Set(), // Legacy layout compatibility; visibility uses the shared projectArchiveOpen flag.
  chatFolderOpenVersion: 2,
  mainSearchOpen: false,
  mainSearchQuery: '',
  mainSearchScope: 'dynamic',
  theme: 'dark',
  windowMode: 'codex',
  windowMaximized: false,
  rateLimits: null,
  resetCards: null,
  quotaRefreshMinutes: 3,
  selectedChatId: "",
  tab: 'project',
  projectQuery: "",
  projectSearchOpen: false,
  projectChatQuery: "",
  projectChatSearchOpen: false,
  chatQuery: "",
  chatSearchOpen: false,
  chatProjectFilter: null,
  recentExcludedProjectIds: [],
  projectFilterVersion: 2,
  chatDays: 3,
  pinnedChatDays: null,
  recentProjectDays: {},
  nameSort: "off",
  projectNameSort: "off",
  globalProjectSort: "off",
  dynamicProjectSort: "off",
  recentProjectSort: "off",
  recentProjectOrder: [],
  recentChatOrder: [],
  recentCatalogThrough: 0,
  recentPinnedChatOrder: [],
  recentPinnedProjectOrder: [],
  showRecentPinned: false,
  recentKeywordRules: [],
  dynamicChatOrder: [],
  recentChatSort: 'custom',
  recentStatus: 'all',
  recentStarOnly: false,
  allChatsControls: null,
  recentQuery: '',
  recentSearchOpen: false,
  dynamicChatSort: 'status-asc',
  projectRecentLinked: true,
  recentProjectColumnVisible: false,
  recentProjectMode: 'groups',
  chatsLowerPanel: '',
  projectArchiveOpen: false,
  projectsCollapsed: false,
  projectChatsCollapsed: false,
  chatTimelineLinked: false,
  globalTimelineLinked: false,
  projectTimelineIncludesArchived: true,
  globalTimelineIncludesArchived: true,
  chatArchiveOpen: false,
  chatTimelineOpen: false,
  globalTimelineOpen: false,
  sourceState: 'Updating',
  syncAt: 0,
  syncError: '',
  fontTab: 15,
  fontPane: 13,
  fontRow: 11.5,
  fontRowBold: true,
  singlePaneWidth: 720,
  windowPhysicalX: null,
  windowPhysicalY: null,
  windowHeight: null,
  recycleHeight: 148,
  chatTimelineHeight: 210,
  archiveHeight: 148,
  projectStructureHeight: 300,
  projectRecentHeight: 170,
  projectRecentTimeWidth: 0,
  projectRecentProjectWidth: 0,
  projectChatTimeWidth: 0,
  chatTimeWidth: 0,
  chatProjectWidth: 0,
  chatsLowerHeight: 220,
  previewPinned: false,
  previewEnabled: false,
  showChatModels: true,
  showChatStars: true,
  showSideChats: true,
  codexRadarEnabled: false,
  showDateBars: true,
  logLevel: 'info',
  remoteDebuggingPort: 0,
  settingsOpen: false,
  openFolders: new Set([PROJECT_DYNAMIC_FOLDER_KEY, AUTO_PROJECT_FOLDER_KEY, AUTO_PROJECT_PIN_KEY]),
  selectedProjectFolder: "",
  projectTreeLocation: null,
  localProjectFolders: new Set(),
  localChatFolders: new Set(),
  recentIncludedChatIds: new Set(),
  recentExcludedChatIds: new Set(),
  openChatFolders: new Set(),
  selectedChatFolder: "",
  recycledChatFolders: new Set(),
  starredProjectIds: new Set(),
  selectedProjectIds: new Set(),
  selectedChatIds: new Set(),
  projectSelectionAnchor: '',
  chatSelectionAnchor: ''
};

const RECENT_CONTROL_FIELDS=['recentStatus','recentStarOnly','recentExcludedProjectIds','recentProjectMode','recentChatSort','recentProjectSort','showRecentPinned'];
function recentControls(value) {
  const saved=value&&typeof value==='object'&&!Array.isArray(value)?value:{};
  return {
    recentStatus:['all','error','waiting','unread','working','read'].includes(saved.recentStatus)?saved.recentStatus:'all',
    recentStarOnly:saved.recentStarOnly===true,
    recentExcludedProjectIds:Array.isArray(saved.recentExcludedProjectIds)?[...new Set(saved.recentExcludedProjectIds.filter(id=>typeof id==='string'&&id.length>0&&id.length<=4096))]:[],
    recentProjectMode:['groups','hidden'].includes(saved.recentProjectMode)?saved.recentProjectMode:'hidden',
    recentChatSort:saved.recentChatSort==='custom'?'custom':'status-asc',
    recentProjectSort:['off','asc','desc','custom'].includes(saved.recentProjectSort)?saved.recentProjectSort:'off',
    showRecentPinned:saved.showRecentPinned===true
  };
}
const PREFERENCES_KEY = 'CodexChatPane.preferences-v1';
const preferenceFields = ['projectChatLayout','openProjectId','openProjectBranch','openPinnedProjectIds','openPinnedChatFolders','archiveProjectIds','chatFolderOpenVersion','projectId', 'dynamicProjectSort', 'recentProjectSort', 'recentProjectOrder', 'recentChatOrder', 'recentPinnedChatOrder', 'recentPinnedProjectOrder', 'showRecentPinned', 'recentKeywordRules', 'dynamicChatOrder', ...CHAT_SORT_FIELDS, 'recentProjectColumnVisible','recentProjectMode', 'chatsLowerPanel', 'projectArchiveOpen', 'projectsCollapsed', 'projectChatsCollapsed', 'projectFilterVersion', 'chatProjectFilter', 'recentExcludedProjectIds', 'chatDays', 'globalProjectSort', 'nameSort', 'projectNameSort', 'projectTimelineIncludesArchived', 'globalTimelineIncludesArchived', 'chatArchiveOpen', 'chatTimelineOpen', 'globalTimelineOpen', 'recycleHeight', 'chatTimelineHeight', 'archiveHeight', 'projectStructureHeight', 'projectRecentHeight', 'projectRecentTimeWidth', 'projectRecentProjectWidth', 'projectChatTimeWidth', 'chatTimeWidth', 'chatProjectWidth', 'chatsLowerHeight', 'openFolders', 'openChatFolders'];
preferenceFields.push('collapsedChatBranches','openStructureChatBranches','recentStatus','recentStarOnly','allChatsControls','allChatsDates','pinnedChatDays','recentProjectDays','recentCatalogThrough','showChatModels','showChatStars');
preferenceFields.push('showSideChats');
const browserPreferenceFields = [...preferenceFields, 'theme', 'windowMode', 'singlePaneWidth', 'showDateBars', 'previewEnabled'];
let savedPreferences = {};
if(!nativeInvoke)try { savedPreferences = JSON.parse(localStorage.getItem(PREFERENCES_KEY) || '{}') || {}; } catch {}
for (const field of browserPreferenceFields) {
  const value = savedPreferences[field];
  if (typeof value === typeof state[field] && (typeof value !== 'number' || Number.isFinite(value) && value >= 0)) state[field] = value;
}
if (typeof savedPreferences.dynamicProjectSort === 'boolean') state.dynamicProjectSort = savedPreferences.dynamicProjectSort ? 'asc' : 'off';
state.recentProjectMode = savedPreferences.recentProjectMode==='hidden' ? 'hidden' : 'groups';
state.recentProjectColumnVisible = false;
state.recentStatus=recentControls(state).recentStatus;
state.allChatsControls=recentControls(savedPreferences.allChatsControls);
function legacyProjectSelection(saved, version) {
  const selected = typeof saved === 'string' ? saved ? [saved] : [] : saved;
  // Legacy empty arrays meant all; v2 keeps null (all) distinct from [] (none).
  return Array.isArray(selected) && (selected.length || version === 2) ? selected : null;
}
function loadRecentProjectExclusions(preferences) {
  const ids = value => Array.isArray(value) ? value.filter(id=>typeof id==='string'&&id.length>0&&id.length<=4096) : [];
  if (Array.isArray(preferences.recentExcludedProjectIds)) return [...new Set(ids(preferences.recentExcludedProjectIds))];
  const selected = legacyProjectSelection(preferences.recentProjectFilter,preferences.projectFilterVersion);
  if (selected === null) return [];
  // The old order records previously offered projects, including ones that are out of range now.
  return [...new Set([...ids(preferences.recentProjectOrder),...ids(preferences.recentPinnedProjectOrder)])]
    .filter(id=>!selected.includes(id));
}
state.chatProjectFilter = legacyProjectSelection(savedPreferences.chatProjectFilter,savedPreferences.projectFilterVersion);
state.recentExcludedProjectIds = loadRecentProjectExclusions(savedPreferences);
state.projectFilterVersion = 2;
for (const field of ['openFolders', 'openChatFolders','openPinnedChatFolders','openPinnedProjectIds','archiveProjectIds']) if (Array.isArray(savedPreferences[field])) state[field] = new Set(savedPreferences[field].filter(item => typeof item === 'string'));
state.chatParents = new Map();
let manualChatParents = new Map();
let chatTreeRevision = -1;
state.collapsedChatBranches = new Set(Array.isArray(savedPreferences.collapsedChatBranches) ? savedPreferences.collapsedChatBranches.filter(key=>typeof key==='string'&&key.length<=4096) : []);
state.openStructureChatBranches = new Set(Array.isArray(savedPreferences.openStructureChatBranches) ? savedPreferences.openStructureChatBranches.filter(key=>typeof key==='string'&&key.length<=4096) : []);
if (!['separate','inline'].includes(state.projectChatLayout)) state.projectChatLayout='inline';
state.projectChatsCollapsed = false;
const hasSavedOpenFolders = Array.isArray(savedPreferences.openFolders);
const hasSavedOpenChatFolders = Array.isArray(savedPreferences.openChatFolders);
if (!['normal','codex','global'].includes(state.windowMode)) state.windowMode = 'codex';
if (!['project', 'timeline'].includes(state.tab)) state.tab = 'project';
if (!['', 'timeline', 'archive'].includes(state.chatsLowerPanel)) state.chatsLowerPanel = '';
if (!THEME_MODES.includes(state.theme)) state.theme = 'dark';
if (!['off','asc','desc'].includes(state.dynamicProjectSort)) state.dynamicProjectSort = 'off';
if (!['off','asc','desc','custom'].includes(state.recentProjectSort)) state.recentProjectSort = 'off';
state.recentProjectOrder = Array.isArray(state.recentProjectOrder) ? [...new Set(state.recentProjectOrder.filter(id=>typeof id==='string'&&id.length>0&&id.length<=4096))] : [];
for (const field of ['recentChatOrder','recentPinnedChatOrder','recentPinnedProjectOrder','dynamicChatOrder']) state[field] = Array.isArray(state[field]) ? [...new Set(state[field].filter(id=>typeof id==='string'&&id.length>0&&id.length<=4096))] : [];
const validRecentKeywordRule = rule => typeof rule?.pattern==='string' && rule.pattern.length<=128 && Boolean(rule.pattern.trim()) && ['contains','whole'].includes(rule.mode);
state.recentKeywordRules=Array.isArray(state.recentKeywordRules)?state.recentKeywordRules.filter(validRecentKeywordRule):[];
for (const field of CHAT_SORT_FIELDS) if (!CHAT_SORT_VALUES.includes(state[field])) state[field] = 'status-asc';
if (state.recentChatSort !== 'custom') state.recentChatSort = 'status-asc';
if (!['off','asc','desc'].includes(state.nameSort)) state.nameSort = 'off';
if (!['off','asc','desc'].includes(state.projectNameSort)) state.projectNameSort = 'off';
state.chatDays = Math.max(0, Math.min(365, Math.round(state.chatDays)));
const validRecentDays = value => Number.isInteger(value) && value >= 0 && value <= 365;
const dateOrdinal = value => Date.parse(value)/86_400_000;
const validCalendarDate = value => typeof value==='string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(dateOrdinal(value)) && new Date(Date.parse(value)).toISOString().slice(0,10)===value;
const validDateRange = value => Array.isArray(value) && value.length===2 && value.every(validCalendarDate) && value[0]<=value[1];
const validRecentDateRule = value => validRecentDays(value)||validDateRange(value);
const validProjectDays = ([id,days]) => id.length>0 && id.length<=4096 && validRecentDateRule(days);
const projectDayOverrides = value => Object.fromEntries(Object.entries(value||{}).filter(validProjectDays));
if (validDateRange(savedPreferences.chatDays)) state.chatDays=savedPreferences.chatDays;
state.pinnedChatDays=validRecentDateRule(savedPreferences.pinnedChatDays)?savedPreferences.pinnedChatDays:null;
state.recentProjectDays=projectDayOverrides(state.recentProjectDays);
const savedAllChatsDates=savedPreferences.allChatsDates;
state.allChatsDates={
  chatDays:validRecentDateRule(savedAllChatsDates?.chatDays)?savedAllChatsDates.chatDays:0,
  pinnedChatDays:validRecentDateRule(savedAllChatsDates?.pinnedChatDays)?savedAllChatsDates.pinnedChatDays:null,
  recentProjectDays:projectDayOverrides(savedAllChatsDates?.recentProjectDays)
};
const recentDateSettings = (all=state.allChatsOpen) => all ? state.allChatsDates : state;
const projectRecentDays = (id,all) => {
  const {chatDays,recentProjectDays}=recentDateSettings(all);
  return Object.hasOwn(recentProjectDays,id)?recentProjectDays[id]:chatDays;
};
const pinnedRecentDays = () => {
  const {pinnedChatDays,chatDays}=recentDateSettings();
  return pinnedChatDays??chatDays;
};
let allChatsReturn = null;
const preferenceValue = field => {
  const value=state.allChatsOpen&&field==='allChatsControls'?recentControls(state):state.allChatsOpen&&Object.hasOwn(allChatsReturn?.values||{},field)?allChatsReturn.values[field]:state[field];
  return value instanceof Set?[...value]:value;
};
let nativePreferencesLoaded = !nativeInvoke, savedNativePreferences = {}, preferenceTimer=0;
const savePreferences = () => {
  const values=Object.fromEntries((nativeInvoke?preferenceFields:browserPreferenceFields).map(field=>[field,preferenceValue(field)]));
  if(!nativeInvoke){localStorage.setItem(PREFERENCES_KEY,JSON.stringify(values));return;}
  if(!nativePreferencesLoaded||isAuxiliaryWindow)return;
  clearTimeout(preferenceTimer);
  preferenceTimer=setTimeout(()=>{
    const patch=Object.fromEntries(Object.entries(values).filter(([key,value])=>JSON.stringify(value)!==JSON.stringify(savedNativePreferences[key])));
    if(Object.keys(patch).length)void nativeInvoke('patch_ui_preferences',{patch}).then(()=>Object.assign(savedNativePreferences,patch)).catch(error=>showToast(t('无法保存工具配置'),String(error),'error'));
  },160);
};
let nativePreferencesPromise=null;
async function loadNativePreferences(){
  if(!nativeInvoke||nativePreferencesLoaded)return;
  if(nativePreferencesPromise)return nativePreferencesPromise;
  nativePreferencesPromise=readNativePreferences().finally(()=>{nativePreferencesPromise=null;});
  return nativePreferencesPromise;
}
async function readNativePreferences(){
  const preferences=await nativeInvoke('get_ui_preferences');
  savedNativePreferences=preferences||{};
  for(const field of preferenceFields){
    const value=preferences?.[field];
    if(value===undefined)continue;
    if(state[field] instanceof Set&&Array.isArray(value))state[field]=new Set(value.filter(item=>typeof item==='string'));
    else if(['chatDays','pinnedChatDays'].includes(field)&&validRecentDateRule(value))state[field]=value;
    else if(field==='chatProjectFilter'&&(value===null||Array.isArray(value)))state[field]=value;
    else if(typeof value===typeof state[field]&&(typeof value!=='number'||Number.isFinite(value)))state[field]=value;
  }
  state.recentExcludedProjectIds=loadRecentProjectExclusions(preferences||{});
  state.recentProjectMode=state.recentProjectMode==='hidden'?'hidden':'groups';
  state.allChatsControls=recentControls(state.allChatsControls);
  state.recentProjectDays=projectDayOverrides(state.recentProjectDays);
  nativePreferencesLoaded=true;
}
if (!nativeInvoke && !isAuxiliaryWindow && !Array.isArray(savedPreferences.recentExcludedProjectIds) && Object.hasOwn(savedPreferences,'recentProjectFilter')) {
  const {recentProjectFilter, ...preferences} = savedPreferences;
  localStorage.setItem(PREFERENCES_KEY,JSON.stringify({...preferences,recentExcludedProjectIds:state.recentExcludedProjectIds}));
}
const previewLog = (event, fields = {}) => {
  if (!nativeInvoke || state.logLevel !== 'debug') return;
  const details = Object.entries(fields).map(([key, value]) => `${key}=${value == null ? 'null' : String(value)}`).join(' ');
  void nativeInvoke('log_preview_event', {message: `${event}${details ? ` ${details}` : ''}`}).catch(() => {});
};
const sourceLog = (scope, fields) => {
  if (nativeInvoke && state.logLevel === 'debug') {
    void nativeInvoke('log_preview_event', {scope, message:JSON.stringify(fields)}).catch(() => {});
  }
};
const previewEventTarget = target => {
  const element = target?.nodeType === 1 ? target : target?.parentElement;
  if (!element) return 'unknown';
  const action = element.closest?.('[data-action]')?.dataset.action || '';
  const classes = typeof element.className === 'string' ? element.className.split(/\s+/).filter(Boolean).slice(0, 2).join('.') : '';
  return `${element.tagName?.toLowerCase() || 'node'}${element.id ? `#${element.id}` : ''}${classes ? `.${classes}` : ''}${action ? ` action=${action}` : ''}`;
};
state.chatTimelineLinked = state.globalTimelineLinked = false;
const FOLDERS_KEY = 'CodexChatPane.folders-v1';
const DYNAMIC_KEY = 'CodexChatPane.dynamic-v1';
let folderPreferences = {};
if(!nativeInvoke)try { folderPreferences = JSON.parse(localStorage.getItem(FOLDERS_KEY) || '{}') || {}; } catch {}
for (const field of ['localProjectFolders', 'localChatFolders', 'recentIncludedChatIds', 'recentExcludedChatIds', 'recycledChatFolders', 'starredProjectIds']) {
  if (Array.isArray(folderPreferences[field])) state[field] = new Set(folderPreferences[field].filter(item => typeof item === 'string'));
}
if (!hasSavedOpenFolders && Array.isArray(folderPreferences.openFolders)) state.openFolders = new Set(folderPreferences.openFolders.filter(item => typeof item === 'string'));
if (!hasSavedOpenChatFolders && Array.isArray(folderPreferences.openChatFolders)) state.openChatFolders = new Set(folderPreferences.openChatFolders.filter(item => typeof item === 'string'));
if (!folderPreferences.starredProjectIds && Array.isArray(folderPreferences.pinnedProjectIds)) state.starredProjectIds = new Set(folderPreferences.pinnedProjectIds.filter(item => typeof item === 'string'));
let folderFileTimer = 0;
let savedFolderLayout = '';
let persistedFolderLayout = '', folderSaveQueue=Promise.resolve();
function saveFolders() {
  if (nativeInvoke && !nativeLoaded) return;
  const savedChats = {...folderPreferences.chats};
  for (const chat of chats) {
    if (chat.folder || chat.starred || chat.errorReadKey || chat.openedAt) savedChats[chat.id] = {folder:chat.folder, starred:chat.starred, manualOrder:chat.manualOrder, ...(chat.errorReadKey ? {errorReadKey:chat.errorReadKey} : {}), ...(chat.openedAt ? {openedAt:chat.openedAt} : {})};
    else delete savedChats[chat.id];
  }
  folderPreferences = {
    projectOrder: folderPreferences.projectOrder || {},
    ...Object.fromEntries(['localProjectFolders', 'localChatFolders', 'recentIncludedChatIds', 'recentExcludedChatIds', 'recycledChatFolders', 'starredProjectIds'].map(field => [field, [...state[field]]])),
    projects: {...folderPreferences.projects, ...Object.fromEntries(projects.filter(p => !p.synthetic).map(p => [p.id, {folder:p.folder, folders:projectFolders(p), order:p.order}]))},
    chats: savedChats
  };
  if (nativeInvoke) folderPreferences.dynamic = dynamic.snapshot();
  const serialized = JSON.stringify(folderPreferences);
  if (!nativeInvoke && localStorage.getItem(FOLDERS_KEY) !== serialized) localStorage.setItem(FOLDERS_KEY, serialized);
  if (nativeInvoke) {
    if (savedFolderLayout === serialized) return;
    savedFolderLayout = serialized;
    const layout = folderPreferences;
    clearTimeout(folderFileTimer);
    folderFileTimer = setTimeout(() => {
      folderSaveQueue=folderSaveQueue.catch(()=>{}).then(async()=>{
      const previous=persistedFolderLayout?JSON.parse(persistedFolderLayout):null;
      const nonChat=value=>JSON.stringify(Object.fromEntries(Object.entries(value).filter(([key])=>key!=='chats')));
      if(previous&&nonChat(previous)===nonChat(layout)){
        const before=previous.chats||{},after=layout.chats||{};
        for(const id of new Set([...Object.keys(before),...Object.keys(after)]))if(JSON.stringify(before[id])!==JSON.stringify(after[id])){
          const patch=after[id]?{folder:'',starred:false,manualOrder:null,errorReadKey:'',openedAt:null,...after[id],...(chats.find(chat=>chat.id===id)?{lastTitle:chats.find(chat=>chat.id===id).title}:{})}:{deleted:true};
          await nativeInvoke('update_chat_pref',{chatId:id,patch});
        }
      }else await nativeInvoke('save_folder_layout',{layout});
      localStorage.removeItem?.(FOLDERS_KEY);
      localStorage.removeItem?.(DYNAMIC_KEY);
      persistedFolderLayout=serialized;
      }).catch(error=>{savedFolderLayout='';showToast(t('无法保存工具配置'),String(error),'error');});
    },160);
  }
}
async function loadFolderLayoutFromFile() {
  if (!nativeInvoke) return;
  try {
    const layout = await nativeInvoke('get_folder_layout');
    if (!layout || typeof layout !== 'object') return;
    folderPreferences = {...folderPreferences, ...layout};
    savedFolderLayout = JSON.stringify(folderPreferences);
    persistedFolderLayout = savedFolderLayout;
    if (layout.dynamic) dynamic.replace(layout.dynamic);
    for (const field of ['localProjectFolders', 'localChatFolders', 'recentIncludedChatIds', 'recentExcludedChatIds', 'recycledChatFolders', 'starredProjectIds']) {
      if (Array.isArray(layout[field])) state[field] = new Set(layout[field].filter(item => typeof item === 'string'));
    }
    if (!hasSavedOpenFolders && !Array.isArray(savedNativePreferences.openFolders) && Array.isArray(layout.openFolders)) state.openFolders = new Set(layout.openFolders.filter(item => typeof item === 'string'));
    if (!hasSavedOpenChatFolders && !Array.isArray(savedNativePreferences.openChatFolders) && Array.isArray(layout.openChatFolders)) state.openChatFolders = new Set(layout.openChatFolders.filter(item => typeof item === 'string'));
    if (!layout.starredProjectIds && Array.isArray(layout.pinnedProjectIds)) state.starredProjectIds = new Set(layout.pinnedProjectIds.filter(item => typeof item === 'string'));
  } catch {}
}
function bootstrapActivityOrder() {
  for (const chat of chats) {
    chat.region = chatRegion(chat);
    chat.regionEnteredAt = chat.activityAt || chat.timelineAt || 0;
  }
  for (const project of projects) {
    if (project.synthetic) continue;
    const latest = chats.filter(chat => listChatVisible(chat) && chat.projectId === project.id).reduce((max, chat) => Math.max(max, chat.timelineAt || chat.activityAt || 0), 0);
    project.region = projectRegion(project);
    project.regionEnteredAt = latest;
  }
}

const CODEX_MCP_CONSENT_KEY = 'CodexChatPane.codex-mcp-consent';
const legacyMcpConsent = localStorage.getItem(CODEX_MCP_CONSENT_KEY);
let codexMcpEnabled = nativeInvoke ? null : legacyMcpConsent === 'enabled';
let nativeConfigLoaded = false;

const FONT_MIN = 8, FONT_MAX = 20, FONT_STEP = 0.5;
const WINDOW_WIDTH_MIN = 320, WINDOW_WIDTH_MAX = 4000;
const WINDOW_HEIGHT_MIN = 240, WINDOW_HEIGHT_MAX = 4000;
const FONT_FIELDS = {tab:'fontTab', pane:'fontPane', row:'fontRow'};
const clampFont = value => Math.min(FONT_MAX, Math.max(FONT_MIN, Math.round(Number(value) * 2) / 2));
const clampWindowWidth = value => {
  const width = Math.round(Number(value));
  return Number.isFinite(width) ? Math.min(WINDOW_WIDTH_MAX, Math.max(WINDOW_WIDTH_MIN, width)) : 720;
};
const clampWindowHeight = value => {
  const height = Math.round(Number(value));
  return Number.isFinite(height) ? Math.min(WINDOW_HEIGHT_MAX, Math.max(WINDOW_HEIGHT_MIN, height)) : 900;
};
const finiteNumber = value => typeof value === 'number' && Number.isFinite(value) ? value : null;
const validDebugPort = value => Number.isInteger(value) && value >= 0 && value <= 65535;
const formatFont = value => String(clampFont(value));
function applyFontSize() {
  state.fontTab = clampFont(state.fontTab);
  state.fontPane = clampFont(state.fontPane);
  state.fontRow = clampFont(state.fontRow);
  const root = document.documentElement.style;
  for(const [name,value] of [['--font-tab',state.fontTab],['--font-pane',state.fontPane],['--font-row',state.fontRow]])if(root.getPropertyValue?.(name)!==`${value}px`)root.setProperty(name,`${value}px`);
  const weight=state.fontRowBold?'600':'400';
  if(root.getPropertyValue?.('--font-row-weight')!==weight)root.setProperty('--font-row-weight',weight);
}
state.singlePaneWidth = clampWindowWidth(state.singlePaneWidth);
const toolConfig = () => ({language:language(),theme:state.theme,windowPinned:state.windowMode === 'global',windowMode:state.windowMode,fontTab:clampFont(state.fontTab),fontPane:clampFont(state.fontPane),fontRow:clampFont(state.fontRow),fontRowBold:state.fontRowBold,windowWidth:clampWindowWidth(state.singlePaneWidth),windowPhysicalX:finiteNumber(state.windowPhysicalX),windowPhysicalY:finiteNumber(state.windowPhysicalY),windowHeight:finiteNumber(state.windowHeight) == null ? null : clampWindowHeight(state.windowHeight),showDateBars:Boolean(state.showDateBars),previewEnabled:Boolean(state.previewEnabled),codexRadarEnabled:state.codexRadarEnabled===true?true:undefined,logLevel:['error','warn','info','debug'].includes(state.logLevel) ? state.logLevel : 'info',remoteDebuggingPort:state.remoteDebuggingPort,quotaRefreshMinutes:state.quotaRefreshMinutes,codexMcpEnabled:typeof codexMcpEnabled === 'boolean' ? codexMcpEnabled : undefined});
const configWindowMode = config => ['normal','codex','global'].includes(config.windowMode) ? config.windowMode : typeof config.windowPinned === 'boolean' ? (config.windowPinned ? 'global' : 'normal') : state.windowMode;
const saveToolConfig = () => nativeInvoke?.('save_tool_config',{config:toolConfig()}).catch(error => showToast(t('无法保存工具配置'),String(error),'error'));
function readFontConfig(config, key, field) {
  if (Number.isFinite(config[key])) state[field] = clampFont(config[key]);
}
async function loadToolConfig() {
  if (!nativeInvoke) { applyFontSize(); return; }
  try {
    await loadNativePreferences();
    const config = await nativeInvoke('get_tool_config');
    state.codexRadarEnabled = config?.codexRadarEnabled === true;
    if (config) {
      if (['zh','en'].includes(config.language)) setLanguage(config.language);
      if (THEME_MODES.includes(config.theme)) state.theme = config.theme;
      if (!isAuxiliaryWindow) state.windowMode = configWindowMode(config);
      readFontConfig(config, 'fontTab', 'fontTab');
      readFontConfig(config, 'fontPane', 'fontPane');
      readFontConfig(config, 'fontRow', 'fontRow');
      if (typeof config.fontRowBold === 'boolean') state.fontRowBold = config.fontRowBold;
      if (Number.isFinite(config.windowWidth)) state.singlePaneWidth = clampWindowWidth(config.windowWidth);
      if (Number.isFinite(config.windowPhysicalX)) state.windowPhysicalX = config.windowPhysicalX;
      if (Number.isFinite(config.windowPhysicalY)) state.windowPhysicalY = config.windowPhysicalY;
      if (Number.isFinite(config.windowHeight)) state.windowHeight = clampWindowHeight(config.windowHeight);
      if (typeof config.showDateBars === 'boolean') state.showDateBars = config.showDateBars;
      if (typeof config.previewEnabled === 'boolean') state.previewEnabled = config.previewEnabled;
      if (validDebugPort(config.remoteDebuggingPort)) state.remoteDebuggingPort = config.remoteDebuggingPort;
      if (['error','warn','info','debug'].includes(config.logLevel)) state.logLevel = config.logLevel;
      if (Number.isInteger(config.quotaRefreshMinutes)) state.quotaRefreshMinutes = Math.max(1,Math.min(10,config.quotaRefreshMinutes));
    }
    if (typeof config?.codexMcpEnabled === 'boolean') codexMcpEnabled = config.codexMcpEnabled;
    else if (legacyMcpConsent === 'enabled' || legacyMcpConsent === 'disabled') {
      codexMcpEnabled = legacyMcpConsent === 'enabled';
      if (!isAuxiliaryWindow) await saveToolConfig();
    } else codexMcpEnabled = null;
    if (legacyMcpConsent !== null) localStorage.removeItem?.(CODEX_MCP_CONSENT_KEY);
    localStorage.removeItem?.('CodexChatPane.language');
    if (!config && !isAuxiliaryWindow) await saveToolConfig();
    if (!isAuxiliaryWindow) await nativeInvoke('set_window_mode',{mode:state.windowMode});
    applyFontSize();
    render();
    nativeConfigLoaded = true;
  } catch(error) { showToast(t('无法读取工具配置'),String(error),'error'); }
}
function confirmCodexMcpUse() {
  showAppConfirm({
    title: t('Codex MCP 操作'),
    copy: t('本程序的图标仅显示在系统托盘，不显示在任务栏。'),
    highlightCopy: true,
    note: t('CodexChatPane 将通过 Codex 桌面版内部 MCP 修改对话名称、Pin、归档和项目归属，以及删除对话。该接口未公开，Codex 更新后可能暂时失效。是否启用？'),
    submit: t('启用'),
    danger: false,
    onConfirm() {
      codexMcpEnabled = true;
      if (nativeInvoke) void saveToolConfig();
      else localStorage.setItem(CODEX_MCP_CONSENT_KEY, 'enabled');
      render();
    },
    onCancel() {
      codexMcpEnabled = false;
      if (nativeInvoke) void saveToolConfig();
      else localStorage.setItem(CODEX_MCP_CONSENT_KEY, 'disabled');
      render();
    }
  });
}

function nativeProject(project, index, previous) {
  previous ||= folderPreferences.projects?.[project.id];
  const folders = [...new Set((Array.isArray(previous?.folders) ? previous.folders : previous?.folder ? [previous.folder] : []).filter(folder => typeof folder === 'string'))];
  return {
    id: project.id,
    name: project.name,
    folder: folders[0] || "",
    folders,
    dormant: false,
    count: project.count,
    latest: project.latest,
    order: previous?.order ?? index,
    path: project.path,
    pathValid: project.pathValid,
    pathChecked: project.pathChecked,
    error: project.error || '',
    synthetic: project.synthetic,
    codexPinned: Boolean(project.codexPinned),
    region: previous?.region,
    regionEnteredAt: previous?.regionEnteredAt || 0,
  };
}

function chatErrorKey(chat) {
  const issue = chatDiagnostic(chat);
  return issue && issue.severity !== 'warning' ? JSON.stringify([chat.turnId || '', issue.kind || 'other', issue.source || '', issue.at || chat.errorAt || chat.activityAt || 0]) : '';
}
const chatRegion = chat => {
  const error = Boolean(chatErrorKey(chat));
  if (error && !chat.errorSeen) return 'error';
  return chat.waitingForInput ? 'waiting' : chat.working ? 'working' : chat.codexUnread === true && !error ? 'unread' : 'read';
};
const localDayNumber = at => {const d=new Date(at);return Date.UTC(d.getFullYear(),d.getMonth(),d.getDate())/86400000;};
const activityDayOffset = (at,now=Date.now()) => at>0?Math.max(0,localDayNumber(now)-localDayNumber(at)):Infinity;
let calendarDay=null,calendarDateTimer=0;
function syncCalendarDate(now=Date.now()) {
  const day=localDayNumber(now),changed=calendarDay!==null&&calendarDay!==day;calendarDay=day;
  if(changed){clearTimeout(calendarDateTimer);calendarDateTimer=0;for(const chat of chats)chat.dayOffset=activityDayOffset(chat.timelineAt,now);}
  if(!calendarDateTimer&&!isAuxiliaryWindow){const next=new Date(now);next.setHours(24,0,0,20);calendarDateTimer=setTimeout(()=>{calendarDateTimer=0;refreshRecentWindow();},Math.max(1,next.getTime()-now));}
  return changed;
}
function nativeChat(chat, index, previous) {
  previous ||= folderPreferences.chats?.[chat.id];
  const timelineAt = Number.isFinite(chat.lastActivityAt)?chat.lastActivityAt:Math.max(chat.activityAt||0,chat.lastUserMessageAt||0);
  const olderTurn=chat.turnId&&previous?.turnId&&chat.turnId!==previous.turnId&&chat.executionStartedAt>0&&chat.executionStartedAt<previous.executionStartedAt;
  const olderActivity=timelineAt>0&&timelineAt<previous?.timelineAt&&chat.activityAt>0&&chat.activityAt<previous.activityAt;
  if(previous?.activitySynced===true&&(chat.activitySynced===false||olderTurn||olderActivity)) {
    return {...previous,projectId:chat.projectId,projectMembership:chat.projectMembership,attachedParentId:chat.attachedParentId,title:chat.title||chat.id,codexPinned:Boolean(chat.codexPinned),sourceArchived:chat.archived};
  }
  const date = new Date(timelineAt);
  const activityAt = chat.activityAt || chat.updatedAt || chat.createdAt;
  const codexUnread = chat.codexUnread ?? previous?.codexUnread ?? null;
  const startedAfterRead=Math.max(chat.executionStartedAt||0,chat.waitingForInputAt||0)>(previous?.openedAt||0);
  const openedAt = codexUnread===true ? 0 : previous?.codexUnread === true && codexUnread === false ? Date.now() : startedAfterRead ? 0 : previous?.openedAt || 0;
  const failed = chat.executionStatus === "failed";
  const completed = chat.executionStatus === "completed";
  const sourceChanged = !previous || previous.turnId !== chat.turnId || previous.executionStatus !== chat.executionStatus || previous.activityAt !== activityAt;
  const diagnostic = chat.diagnostic || (failed ? {kind: "other", severity: "error", message: t("Codex 返回失败，但未记录错误原因"), at: activityAt, source: "thread-history"} : null);
  const localDiagnostic = !sourceChanged ? previous?.localDiagnostic || null : null;
  const errorReadKey = chatErrorKey({diagnostic,localDiagnostic,turnId:chat.turnId,activityAt});
  const observed = previous?.id && previous.activitySynced !== false;
  const sameError = observed && errorReadKey === chatErrorKey(previous);
  const readConfirmed = codexUnread === false && (!observed || sameError && previous.codexUnread === true);
  const errorSeen = Boolean(errorReadKey && (previous?.errorReadKey === errorReadKey || sameError && previous.errorSeen || readConfirmed));
  const working = Boolean(chat.working);
  const waitingForInput = Boolean(chat.waitingForInput);
  const region = chatRegion({working, codexUnread, waitingForInput,diagnostic,localDiagnostic,errorSeen});
  return {
    id: chat.id,
    projectId: chat.projectId,
    title: chat.title || chat.id,
    folder: previous?.folder || "",
    codexPinned: Boolean(chat.codexPinned),
    starred: Boolean(previous?.starred),
    codexUnread,
    working,
    waitingForInput,
    waitingForInputAt:chat.waitingForInputAt,
    lastUserMessageAt: Number.isFinite(chat.lastUserMessageAt) && chat.lastUserMessageAt > 0 ? chat.lastUserMessageAt : null,
    lastInputAt: Number.isFinite(chat.lastInputAt) && chat.lastInputAt > 0 ? chat.lastInputAt : null,
    attentionAt: completed && codexUnread === true ? activityAt : 0,
    completedAt: completed ? activityAt : previous?.completedAt || 0,
    createdAt: catalogCreatedAt(chat),
    sentAt: chat.lastUserMessageAt || chat.createdAt,
    executionStartedAt: chat.executionStartedAt,
    executionMs: chat.executionMs,
    executionStatus: chat.executionStatus,
    turnId: chat.turnId,
    turnStartedAt: chat.turnStartedAt,
    turnEndedAt: chat.turnEndedAt,
    metricsRevision: chat.metricsRevision,
    usageSourceRevision: chat.usageSourceRevision,
    updatedAt: chat.updatedAt,
    rolloutPath: chat.rolloutPath,
    generation: chat.generation,
    serviceTier: chat.serviceTier ?? null,
    projectMembership: chat.projectMembership,
    attachedParentId: chat.attachedParentId,
    activitySynced: chat.activitySynced,
    activityAt,
    localAlias: false,
    reasons: previous?.reasons?.filter(reason => reason !== "已归档") || [],
    sourceArchived: chat.archived,
    diagnostic,
    localDiagnostic,
    error: Boolean(diagnostic || localDiagnostic),
    errorAt: diagnostic?.at || localDiagnostic?.at || 0,
    errorSeen,
    errorReadKey:errorSeen ? errorReadKey : '',
    openedAt,
    region,
    regionEnteredAt: previous?.region == null || previous?.activitySynced===false ? previous?.regionEnteredAt || activityAt || 0 : previous.region === region ? previous.regionEnteredAt || 0 : Date.now(),
    openable: true,
    timelineAt,
    lastActivityAt:timelineAt,
    dayOffset: activityDayOffset(timelineAt),
    time: timelineAt?ui`${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`:'—',
    manualOrder: previous?.manualOrder ?? index
  };
}

let nativeLoaded = false;
let nativeScanInFlight = false;
const catalogChatIds = new Set();
let catalogObservedAt = null;
function catalogCreatedAt(chat) {
  const at=Number.isFinite(chat.createdAt)&&chat.createdAt>0?chat.createdAt:0;
  if(!at||at%1000||!/^[\da-f]{8}-[\da-f]{4}-7[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i.test(chat.id))return at;
  // Seconds-only catalogs can use matching UUIDv7 milliseconds at the startup boundary.
  const idAt=parseInt(chat.id.slice(0,8)+chat.id.slice(9,13),16);
  return Math.floor(idAt/1000)===at/1000?idAt:at;
}
function syncRecentPinOrder() {
  const pinned=chats.filter(chat=>chat.codexPinned),ids=pinned.map(chat=>chat.id),pins=new Set(ids),known=new Set(state.recentPinnedChatOrder);
  const order=[...ids.filter(id=>!known.has(id)),...state.recentPinnedChatOrder.filter(id=>pins.has(id))];
  const projects=new Map(pinned.map(chat=>[chat.id,chat.projectId]));
  const projectOrder=[...new Set([...state.recentPinnedProjectOrder,...order.map(id=>projects.get(id)).filter(Boolean)])];
  const changed=JSON.stringify(order)!==JSON.stringify(state.recentPinnedChatOrder)||projectOrder.length!==state.recentPinnedProjectOrder.length;
  state.recentPinnedChatOrder=order;state.recentPinnedProjectOrder=projectOrder;
  return changed;
}
function syncRecentCatalog(rows, previous, readAt, complete = true) {
  const now=Date.now();
  const firstCatalog=catalogObservedAt===null&&!state.recentCatalogThrough;
  if(catalogObservedAt===null){
    catalogObservedAt=state.recentCatalogThrough>0&&state.recentCatalogThrough<=readAt?state.recentCatalogThrough:readAt;
    for(const id of [...state.recentChatOrder,...state.recentPinnedChatOrder])catalogChatIds.add(id);
  }
  const createdIds=(firstCatalog?[]:rows).filter(chat=>!catalogChatIds.has(chat.id)&&catalogCreatedAt(chat)>0&&catalogCreatedAt(chat)>=catalogObservedAt&&catalogCreatedAt(chat)<=now)
    .sort((a,b)=>catalogCreatedAt(b)-catalogCreatedAt(a)||a.id.localeCompare(b.id)).map(chat=>chat.id);
  for(const chat of rows)catalogChatIds.add(chat.id);
  let changed=syncRecentPinOrder();
  const manual=state.recentChatSort==='custom';
  if(manual||createdIds.length){
    const tail=manual?[...previous.keys(),...rows.map(chat=>chat.id)]:[];
    const order=[...new Set([...createdIds,...state.recentChatOrder,...tail])];
    if(JSON.stringify(order)!==JSON.stringify(state.recentChatOrder)){state.recentChatOrder=order;changed=true;}
  }
  if(complete && readAt>state.recentCatalogThrough){state.recentCatalogThrough=readAt;changed=true;}
  if(changed)savePreferences();
}
let nativeSourceSignature = "";
let liveRateLimitsInFlight = false;
let liveRateLimitsQueued = false;
let liveRateLimitsQueuedManual = false;
let liveRateLimitsWaiters = [];
let quotaRefreshButtonBusy = false;
let quotaCardsGeneration = 0;
const quotaCatchups = new Map();
let quotaCatchupAccount=null;
const sourceRefreshBlocked = () => resizeSession || draggedFolder || draggedRecentProject || draggedCustomChat || draggedChatIds.length || draggedProjectIds.length;
function acceptRateLimits(limits) {
  if (!limits) return false;
  if (JSON.stringify(state.rateLimits) === JSON.stringify(limits)) return false;
  if (state.rateLimits?.account_id !== limits.account_id) {
    ++quotaCardsGeneration;
    state.resetCards = null;
  }
  state.rateLimits = limits;
  return true;
}
async function refreshQuotaCards(account = state.rateLimits?.account_id) {
  if (!nativeInvoke || isAuxiliaryWindow || !account) return;
  const generation = quotaCardsGeneration;
  try {
    const data = await nativeInvoke('get_reset_cards');
    if (generation !== quotaCardsGeneration || state.rateLimits?.account_id !== account || data?.account !== account || !Array.isArray(data.cards)) return;
    if (JSON.stringify(state.resetCards) !== JSON.stringify(data.cards)) {
      state.resetCards = data.cards;
      updateQuota();
    }
  } catch (_) {
    // Keep the last database-backed card state when the read is unavailable.
  }
}
async function refreshLiveRateLimits(force = false, manual = false) {
  if (!nativeInvoke || document.hidden && !force) return;
  if (liveRateLimitsInFlight) {
    if(!force)return;
    liveRateLimitsQueued=true;
    liveRateLimitsQueuedManual ||= manual;
    if(manual)return new Promise(resolve=>liveRateLimitsWaiters.push(resolve));
    return;
  }
  liveRateLimitsInFlight = true;
  try {
    const limits = await nativeInvoke('get_live_rate_limits');
    if (acceptRateLimits(limits)) updateQuota();
    if (!isAuxiliaryWindow) {
      await refreshQuotaCards(limits?.account_id);
      const account=quotaCatchupAccount=limits?.account_id||null;
      if(account&&!quotaCatchups.has(account)){
        quotaCatchups.set(account,false);
        void nativeInvoke('get_quota_notices',{catchUp:true}).catch(()=>{}).then(()=>{
          quotaCatchups.set(account,true);
          if(quotaCatchupAccount===account)void refreshQuotaNotices().catch(()=>{});
        });
      }
      await refreshQuotaNotices();
    }
  } catch (error) {
    // Keep the last value when Codex CLI or the network is unavailable.
    if(manual)showToast(t('额度刷新失败'),String(error),'error');
  } finally {
    liveRateLimitsInFlight = false;
    if(liveRateLimitsQueued){
      const queuedManual=liveRateLimitsQueuedManual,waiters=liveRateLimitsWaiters;
      liveRateLimitsQueued=false;liveRateLimitsQueuedManual=false;liveRateLimitsWaiters=[];
      setTimeout(()=>void refreshLiveRateLimits(true,queuedManual).finally(()=>waiters.forEach(resolve=>resolve())),0);
    }
  }
}
async function refreshQuotaNotices() {
  if (!nativeInvoke || isAuxiliaryWindow) return;
  await quotaNoticeView.refresh(quotaCatchups.get(quotaCatchupAccount)===true);
}
async function openQuotaNotice() {
  try { await refreshQuotaNotices(); }
  catch { quotaNoticeView.invalidate(); }
  try { await quotaNoticeView.open(); }
  catch(error) { showToast(t('操作失败'),String(error),'error'); }
}
async function loadNativeSnapshot(catalogOnly = true, batchId) {
  if (!nativeInvoke || nativeScanInFlight) return;
  if (sourceRefreshBlocked()) {
    if (catalogOnly || nativeLoaded) pendingCatalogRefresh = true;
    else pendingFullRefresh = true;
    queueSourceRefresh();
    return;
  }
  nativeScanInFlight = true;
  updateSyncStatus();
  document.documentElement.dataset.runtime = "native";
  try {
    const readAt=Date.now();
    const snapshot = await nativeInvoke(catalogOnly ? "get_catalog_snapshot" : "get_snapshot", batchId ? {batchId} : undefined);
    if (sourceRefreshBlocked()) {
      if (batchId) sourceLog('refresh',{batch:batchId,stage:'catalog_deferred'});
      if (catalogOnly || nativeLoaded) pendingCatalogRefresh = true;
      else pendingFullRefresh = true;
      queueSourceRefresh();
      return;
    }
    state.syncError = snapshot.error || '';
    if (!snapshot.error) state.syncAt = Date.now();
    const signature = JSON.stringify(snapshot);
    if (signature === nativeSourceSignature) {
      if (batchId) sourceLog('refresh',{batch:batchId,stage:'catalog_kept'});
      syncLiveTimers();
      return;
    }
    nativeSourceSignature = signature;
    state.sourceState = snapshot.state;
    let chatChanges=null;
    if (snapshot.state === 'Ready' || snapshot.projects.length) {
      if (!nativeLoaded) await loadFolderLayoutFromFile();
      const previousProjects = new Map(projects.map(project => [project.id, project]));
      const previousChats = new Map(chats.map(chat => [chat.id, chat]));
      const previousById = nativeLoaded;
      projects = snapshot.projects.map((project, index) => nativeProject(project, index, previousById ? previousProjects.get(project.id) : folderPreferences.projects?.[project.id]));
      chats = snapshot.chats.map((chat, index) => nativeChat(chat, index, previousById ? previousChats.get(chat.id) : folderPreferences.chats?.[chat.id]));
      const treeChanged = syncChatParents();
      if (snapshot.state==='Ready' && !snapshot.error) pruneChatParents();
      speedAgentIds=new Set(snapshot.speedAgentIds||[]);
      updateSpeedAgents(snapshot.speedAgents||[]);
      const projectShape=({count,latest,...project})=>JSON.stringify(project);
      if(!treeChanged&&previousById&&projects.length===previousProjects.size&&chats.length===previousChats.size&&projects.every(project=>previousProjects.has(project.id)&&projectShape(project)===projectShape(previousProjects.get(project.id)))&&chats.every(chat=>previousChats.has(chat.id))){
        chatChanges=chats.filter(chat=>JSON.stringify(chat)!==JSON.stringify(previousChats.get(chat.id))).map(chat=>({before:previousChats.get(chat.id),chat}));
      }
      state.selectedProjectIds = new Set([...state.selectedProjectIds].filter(id => projects.some(project => project.id === id)));
      state.selectedChatIds = new Set([...state.selectedChatIds].filter(id => chats.some(chat => chat.id === id)));
      state.projectId = projects.some(project => project.id === state.projectId) ? state.projectId : projects[0]?.id || '';
      state.chatProjectFilter = state.chatProjectFilter?.filter(id => projects.some(project => project.id === id)) ?? null;
      if (!nativeLoaded) {
        state.selectedChatId = "";
        bootstrapActivityOrder();
      }
      syncRecentCatalog(snapshot.chats,previousById?previousChats:new Map(),readAt,snapshot.state==='Ready'&&!snapshot.error);
      nativeLoaded = true;
      if(previousById&&chats.some(chat=>previousChats.has(chat.id)&&previousChats.get(chat.id).openedAt!==chat.openedAt))saveFolders();
    }
    applyConfirmedNewChat();
    void refreshSelectedChatMetrics();
    if(chatChanges)refreshSourceChatViews(chatChanges);else render(true);
    syncLiveTimers();
    if(!isAuxiliaryWindow)queueSourceRefresh({history:true,threads:snapshot.activityPending||[]});
    if (batchId) sourceLog('refresh',{batch:batchId,stage:snapshot.error?'catalog_fallback':'catalog_applied',chats:snapshot.chats.length});
    if (snapshot.error) showToast(snapshot.state, snapshot.error, "error");
  } catch (error) {
    if (batchId) sourceLog('refresh',{batch:batchId,stage:'catalog_ipc_failed',fallback:'kept'});
    state.syncError = String(error);
    state.sourceState = 'Unavailable';
    render();
  } finally {
    nativeScanInFlight = false;
    updateSyncStatus();
  }
}

const pendingActivityIds = new Set();
const pendingHistoryIds = new Set();
let pendingFullRefresh = false;
let pendingCatalogRefresh = false;
let pendingHistoryRefresh = false;
let pendingBackendProbe = false;
let backendRecoveryPending = false;
let sourceRefreshTimer = 0;
let receivedWatchBatches = null;
let activityBatchSequence = 0;
let activityRefreshInFlight = false;
let startupRecentPending = true;
let recentTiersReady = false;
let recentTiersInFlight = false;
const recentTierCache = new Map();
const recentTierMissingReplies = new Map();
const recentTierDirty = new Set();
const chatTitleDetails = new Map();
const pendingTitleDetails = new Map();
const lastChatModels = new Map();
const chatTitleTotals = new Map();
const pendingTitleTotals = new Set();
let titlePriceGeneration = 0;
let hoveredTitle = null;
const hoveredTitleId = () => hoveredTitle?.isConnected ? hoveredTitle.dataset.chatTitleTip : '';
let titleTotalsTimer = 0;
let recentTotalsBatch=0,recentTotalsRunning=false;
const recentTotalsAttempts=new Map();
let recentTotalsItems=[];
let recentTotalsRetryTimer=0;
const recentTotalsFailures=new Map();
const recentTotalsKey=chat=>JSON.stringify([metricsContextGeneration,titlePriceGeneration,chat.turnId,chat.executionStatus,chat.working,chat.waitingForInput,chat.turnEndedAt]);
function refreshRecentTitleTotals(){
  if(!nativeInvoke||isAuxiliaryWindow||!nativeLoaded||document.hidden||state.allChatsOpen||recentTotalsRunning)return;
  const rows=new Map([...projectRecentChats(),...(state.showRecentPinned?pinnedRecentChats():[])].map(chat=>[chat.id,chat]));
  const requests=[];
  for(const [id,chat] of rows){
    const key=recentTotalsKey(chat),failed=recentTotalsFailures.get(id);
    if(pendingTitleTotals.has(id)||recentTotalsAttempts.get(id)===key||failed&&(failed.count>=3||failed.next>Date.now()))continue;
    requests.push([id,key,recentTotalsAttempts.has(id)&&recentTotalsAttempts.get(id)!==key]);if(requests.length===3)break;
  }
  if(!requests.length)return;
  for(const [id,key] of requests){recentTotalsAttempts.set(id,key);pendingTitleTotals.add(id);}
  recentTotalsItems=requests;recentTotalsRunning=true;const batch=++recentTotalsBatch;
  void nativeInvoke('warm_chat_title_totals',{batch,requests}).catch(()=>{
    if(batch!==recentTotalsBatch)return;
    for(const [id] of recentTotalsItems)pendingTitleTotals.delete(id);
    recentTotalsItems=[];recentTotalsRunning=false;
  });
}
async function listenRecentTitleTotals(){
  if(!nativeInvoke||isAuxiliaryWindow)return;
  await window.__TAURI__?.event?.listen?.('chat-title-totals-ready',({payload})=>{
    if(payload.batch!==recentTotalsBatch)return;
    pendingTitleTotals.delete(payload.id);
    const chat=chats.find(chat=>chat.id===payload.id);
    if(payload.data&&chat&&recentTotalsKey(chat)===payload.key){
      recentTotalsFailures.delete(chat.id);
      const source=payload.data.sourceUpdatedAt;
      chatTitleTotals.set(chat.id,{key:payload.data.complete===false?'':chatTitleTotalsKey({...chat,...(Number.isFinite(source)?{updatedAt:source}:{})}),data:payload.data,context:metricsContextGeneration});updateChatTitleTips(chat);
    }else if(payload.error){
      const count=(recentTotalsFailures.get(payload.id)?.count||0)+1;
      recentTotalsFailures.set(payload.id,{count,next:Date.now()+(count===1?600000:1800000)});
      recentTotalsAttempts.delete(payload.id);
    }
  });
  await window.__TAURI__?.event?.listen?.('chat-title-totals-finished',({payload})=>{
    if(payload!==recentTotalsBatch)return;
    for(const [id] of recentTotalsItems)pendingTitleTotals.delete(id);
    recentTotalsItems=[];recentTotalsRunning=false;refreshRecentTitleTotals();
    clearTimeout(recentTotalsRetryTimer);
    const next=Math.min(...[...recentTotalsFailures.values()].filter(f=>f.count<3).map(f=>f.next));
    if(Number.isFinite(next))recentTotalsRetryTimer=setTimeout(refreshRecentTitleTotals,Math.max(1,next-Date.now()));
  });
}

const recentTierRows = () => [...document.querySelectorAll('.project-recent-list .chat-row[data-chat]')];
const conversationRows = () => [...recentTierRows(),...document.querySelectorAll('.structure-chat-row[data-chat], .project-archive-panel .global-chat-row[data-chat]')];
const chatRowInView = row => {
  const bounds=row.getBoundingClientRect(),viewport=row.closest('.scroll')?.getBoundingClientRect();
  return viewport&&bounds.height>0&&bounds.bottom>viewport.top&&bounds.top<viewport.bottom;
};
let tierIpcFailures = 0;
async function refreshRecentTiers(attempted = new Map()) {
  if (!nativeInvoke || isAuxiliaryWindow || document.hidden || !recentTiersReady || recentTiersInFlight || activityRefreshInFlight) return;
  const chatById = new Map(chats.map(chat => [chat.id,chat]));
  const context = metricsContextGeneration;
  const hovered=hoveredTitle?.closest('.project-recent-list')?hoveredTitleId():'';
  const needsTier=id=>{
    const chat=chatById.get(id),turn=chat?.turnId??null,cached=recentTierCache.get(id);
    const cachedTurn=cached&&('requestedTurn' in cached?cached.requestedTurn:cached.turn);
    return chat && (turn || id===hovered && !chat.working) && attempted.get(id)!==turn &&
      (cachedTurn!==turn || recentTierDirty.has(id));
  };
  const ids=[...new Set(conversationRows().filter(row=>needsTier(row.dataset.chat)&&chatRowInView(row)).map(row=>row.dataset.chat))];
  if (!ids.length) return;
  recentTiersInFlight = true;
  for (const id of ids) {
    attempted.set(id,chatById.get(id).turnId||null);
    recentTierDirty.delete(id);
  }
  try {
    const tiers = await nativeInvoke('get_chat_service_tiers', {threadIds:ids});
    if (!Array.isArray(tiers) || context!==metricsContextGeneration) return;
    if (tierIpcFailures) {
      sourceLog('tiers',{result:'ipc_recovered',failedAttempts:tierIpcFailures});
      tierIpcFailures = 0;
    }
    const currentChats = new Map(chats.map(chat => [chat.id,chat]));
    const requested = new Set(ids);
    const missing = [];
    const seen = state.logLevel==='debug' ? new Map() : null;
    for (const [id,turn,tier] of tiers) {
      seen?.set(id,turn);
      const chat=currentChats.get(id),requestedTurn=attempted.get(id);
      if (requested.has(id) && chat && (chat.turnId||null)===requestedTurn && (requestedTurn ? turn===requestedTurn : !chat.working)) {
        const cached = recentTierCache.get(id);
        if (state.logLevel==='debug' && tier == null && (!cached || cached.turn!==turn || cached.tier!=null)) {
          missing.push({chat:id,turn,cachedTier:cached?.tier!=null || cached?.lastConfirmedTier!=null});
        }
        recentTierCache.set(id,{turn,requestedTurn,tier,lastConfirmedTier:tier ?? cached?.tier ?? cached?.lastConfirmedTier});
        recentTierMissingReplies.delete(id);
        if(tier)recentTierDirty.delete(id);
        attempted.delete(id);
      }
    }
    if (seen) for (const id of ids) {
      if (!attempted.has(id) || !currentChats.has(id)) continue;
      const turn=attempted.get(id);
      if ((currentChats.get(id).turnId||null)!==turn) continue;
      const reason=seen.has(id)?'reply_for_another_turn':'reply_omitted';
      const returnedTurn=seen.get(id)??null;
      const key=JSON.stringify([turn,reason,returnedTurn]);
      if (recentTierMissingReplies.get(id)===key) continue;
      recentTierMissingReplies.set(id,key);
      missing.push({chat:id,turn,returnedTurn,reason});
    }
    if (missing.length) sourceLog('tiers',{result:'no_tier',count:missing.length,rows:missing.slice(0,24)});
    for (const row of conversationRows()) {
      if (!requested.has(row.dataset.chat)) continue;
      const mark = row.querySelector('.chat-speed-tier');
      const next = recentTierMark(row.dataset.chat);
      if ((mark?.outerHTML || '') === next) continue;
      mark?.remove();
      if (next) (row.querySelector('.chat-agent-count') || row.querySelector('.chat-title'))?.insertAdjacentHTML('afterend',next);
    }
  } catch {
    if (++tierIpcFailures === 1) {
      sourceLog('tiers',{result:'ipc_failed',count:ids.length,rows:ids.slice(0,24).map(id=>({chat:id,turn:attempted.get(id)})),fallback:'keep_cached'});
    }
  } finally {
    recentTiersInFlight = false;
    // An unknown turn can gain its opening checkpoint while the lookup is pending.
    for (const id of ids) if (recentTierDirty.has(id)) attempted.delete(id);
    void refreshRecentTiers(context===metricsContextGeneration?attempted:new Map());
  }
}

function queueSourceRefresh(change = {}) {
  if (state.logLevel==='debug' && Number.isSafeInteger(change.watchBatch) && change.watchBatch>0) {
    const batch=change.watchBatch;
    const received=receivedWatchBatches??={first:batch,last:batch,count:0};
    received.first=Math.min(received.first,batch);
    received.last=Math.max(received.last,batch);
    received.count++;
  }
  if (change.full) {
    if (isPreviewWindow) {
      pendingCatalogRefresh = true;
      if (previewChatId) {
        pendingActivityIds.add(previewChatId);
        pendingHistoryIds.add(previewChatId);
      }
    } else {
      pendingFullRefresh = true;
      for (const id of recentTierCache.keys()) recentTierDirty.add(id);
    }
  }
  if (change.catalog) pendingCatalogRefresh = true;
  for (const id of change.threads || []) {
    if (isPreviewWindow && id !== previewChatId) continue;
    const chat = chats.find(chat => chat.id === id);
    if (!isAuxiliaryWindow && !recentTierCache.get(id)?.tier) recentTierDirty.add(id);
    if (!chat && !speedAgentIds.has(id)) pendingCatalogRefresh = true;
    pendingActivityIds.add(id);
    pendingHistoryIds.add(id);
  }
  if (change.history) {
    // The main window owns the shared history baseline; previews only query their chat.
    if (isPreviewWindow) {
      if (previewChatId) {
        pendingActivityIds.add(previewChatId);
        pendingHistoryIds.add(previewChatId);
      }
    } else pendingHistoryRefresh = true;
  }
  if (!pendingFullRefresh && !pendingCatalogRefresh && !pendingHistoryRefresh && !pendingBackendProbe && !pendingActivityIds.size) return;
  if (document.hidden) return;
  // A stream of tool writes must not postpone an already queued refresh forever.
  if (sourceRefreshTimer) return;
  sourceRefreshTimer = setTimeout(flushSourceRefresh, 180);
}
async function flushSourceRefresh() {
  sourceRefreshTimer = 0;
  if (document.hidden || nativeScanInFlight || activityRefreshInFlight || sourceRefreshBlocked()) {
    if (!document.hidden) sourceRefreshTimer = setTimeout(flushSourceRefresh, 250);
    return;
  }
  const batchId = Date.now()*1024+(++activityBatchSequence%1024);
  const incomingWatch = receivedWatchBatches?.count || 0;
  if (incomingWatch && !receivedWatchBatches.retryOf) sourceLog('refresh',{batch:batchId,stage:'received',watch:receivedWatchBatches});
  if (pendingFullRefresh || pendingCatalogRefresh || !nativeLoaded) {
    pendingFullRefresh = false;
    pendingCatalogRefresh = false;
    await loadNativeSnapshot(true,batchId);
    // A stream of catalog changes must not postpone a pending answer refresh.
    if (!nativeLoaded || document.hidden || sourceRefreshBlocked()) {
      queueSourceRefresh();
      return;
    }
  }
  const historyChanged = pendingHistoryRefresh;
  if (historyChanged && !isAuxiliaryWindow) {
    for (const chat of chats) if (chat.working) pendingActivityIds.add(chat.id);
  }
  const ids = [...pendingActivityIds];
  const historyIds = [...pendingHistoryIds];
  const probe = pendingBackendProbe;
  pendingActivityIds.clear();
  pendingHistoryIds.clear();
  pendingHistoryRefresh = false;
  pendingBackendProbe = false;
  const watch = receivedWatchBatches;
  receivedWatchBatches = null;
  if (watch && watch.count!==incomingWatch) sourceLog('refresh',{batch:batchId,stage:'collected',watch,threads:ids.length,historyChanged});
  if (!ids.length && !historyChanged && !probe) return;
  activityRefreshInFlight = true;
  let failed = false;
  try {
    const today = new Date();
    today.setHours(0,0,0,0);
    const startupRules=[state.chatDays,...Object.values(state.recentProjectDays)];
    if(state.showRecentPinned)startupRules.push(pinnedRecentDays());
    const days=Math.max(...startupRules.map(rule=>validRecentDays(rule)&&rule>0?Math.min(3,rule):3));
    today.setDate(today.getDate() - (days - 1));
    const startupSince = startupRecentPending && historyChanged ? today.getTime() : null;
    const update = await nativeInvoke('get_chat_activity', {threadIds:ids,historyIds,historyChanged,startupSince,batchId});
    const recoveryChanged = backendRecoveryPending !== Boolean(update.backendRecoveryPending);
    backendRecoveryPending = Boolean(update.backendRecoveryPending);
    if (startupSince !== null) startupRecentPending = false;
    if (update.startupMore) {
      ids.forEach(id => pendingActivityIds.add(id));
      historyIds.forEach(id => pendingHistoryIds.add(id));
      pendingHistoryRefresh = true;
    }
    state.syncError = '';
    state.syncAt = Date.now();
    updateSyncStatus();
    let changed = false, projectStructureChanged = false;
    const chatChanges=[];
    for (const raw of update.projects || []) {
      const index = projects.findIndex(project => project.id === raw.id);
      if (index < 0) continue;
      const next = nativeProject(raw,index,projects[index]);
      if (JSON.stringify(next) !== JSON.stringify(projects[index])) {
        const {count:oldCount,latest:oldLatest,...oldShape}=projects[index],{count,latest,...shape}=next;
        projectStructureChanged ||= JSON.stringify(shape)!==JSON.stringify(oldShape);
        projects[index] = next; changed = true;
      }
    }
    for (const raw of update.chats || []) {
      const index = chats.findIndex(chat => chat.id === raw.id);
      if (index < 0) continue;
      const next = nativeChat(raw,index,chats[index]);
      if (JSON.stringify(next) !== JSON.stringify(chats[index])) {
        chatChanges.push({before:chats[index],chat:next});
        chats[index] = next;
        changed = true;
      }
    }
    if (update.speedAgents) updateSpeedAgents(update.speedAgents);
    if(chatChanges.some(({before,chat})=>before.openedAt!==chat.openedAt))saveFolders();
    void refreshSelectedChatMetrics();
    if (changed) {
      for (const raw of update.chats || []) {
        const project = projects.find(project => project.id === raw.projectId);
        if (project) project.latest = Math.max(project.latest, raw.lastUserMessageAt || 0);
      }
      if(projectStructureChanged)render(true);else refreshSourceChatViews(chatChanges);
    }
    const checkedLive = historyChanged && !isAuxiliaryWindow && activityCheckTimer;
    if (checkedLive) {
      clearInterval(activityCheckTimer);
      activityCheckTimer = 0;
    }
    if (changed || recoveryChanged || checkedLive) syncLiveTimers();
    if (previewChatId && (update.chats || []).some(chat => chat.id === previewChatId)) refreshConversationPreview();
    if (watch) sourceLog('refresh',{batch:batchId,stage:changed?'applied':'kept',watch,retryOf:watch.retryOf,failedAttempts:watch.failedAttempts,changedChats:chatChanges.length,returnedChats:update.chats?.length||0,startupMore:update.startupMore});
  } catch (error) {
    failed = true;
    if (watch) {
      if (!watch.retryOf) sourceLog('refresh',{batch:batchId,stage:'ipc_failed',watch,fallback:'kept'});
      const arrived=receivedWatchBatches;
      receivedWatchBatches={
        first:Math.min(watch.first,arrived?.first??watch.first),
        last:Math.max(watch.last,arrived?.last??watch.last),
        count:watch.count+(arrived?.count||0),
        retryOf:watch.retryOf??batchId,
        failedAttempts:(watch.failedAttempts||0)+1,
      };
    }
    ids.forEach(id => pendingActivityIds.add(id));
    historyIds.forEach(id => pendingHistoryIds.add(id));
    pendingHistoryRefresh ||= historyChanged;
    pendingBackendProbe ||= probe;
    state.syncError = String(error);
    updateSyncStatus();
  } finally {
    activityRefreshInFlight = false;
    if (failed) {
      if (!document.hidden && !sourceRefreshTimer) sourceRefreshTimer = setTimeout(flushSourceRefresh, 1500);
    } else {
      recentTiersReady = true;
      queueSourceRefresh();
      void refreshRecentTiers();
      void refreshVisibleChatModels();
      const titleId = hoveredTitleId();
      if (titleId && (ids.includes(titleId) || historyChanged)) {
        const chat = chats.find(item => item.id === titleId);
        if (chat && !titleTotalsTimer) void refreshChatTitleTotals(chat);
      }
    }
  }
}

const byProject = id => projects.find(p => p.id === id);
const selectedProject = () => byProject(state.projectId);
const projectLabel = project => !project || project.synthetic ? t('无项目对话') : project.name;
const projectFolders = project => Array.isArray(project?.folders) && project.folders.length ? project.folders : project?.folder ? [project.folder] : [];
const esc = value => String(value).replace(/[&<>"']/g, c => ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;" })[c]);
function chatTipLine(text) {
  let line='',width=0;
  for (const char of String(text).replace(/[\r\n\u2028\u2029]+/g,' ')) {
    width+=char.codePointAt(0)>0xff?2:1;
    if (width>56) return line+'…';
    line+=char;
  }
  return line;
}
const chatTitleTip = chat => chatTipLine((chat?.id?'['+chat.id.slice(-4)+'] ':'')+(chat?.title || t('未命名对话')));
const titleEffort = new Set(['none','minimal','low','medium','high','xhigh','max','ultra']);
const chatTitleTotalsKey = chat => JSON.stringify([metricsContextGeneration,titlePriceGeneration,chat.updatedAt,chat.turnId,chat.executionStatus,chat.working]);
function chatTotalsTitleLine(totals) {
  const rounds = metricNumber(totals?.turnCount), tokens = quotaCompact(totals?.totalTokens), output = quotaCompact(totals?.outputTokens);
  const cache = metricPercent(totals?.cacheHitRate), price = totals?.apiUsd;
  const api = metricValue(price) ? `API≈$${price.toFixed(price > 0 && price < 0.01 ? 4 : 2)}` : 'API —';
  return language()==='en' ? `${rounds} turns · Total ${tokens} / Out ${output} · Cache ${cache} · ${api}`
    : `${rounds}轮 · 总${tokens} / 出${output} · 缓存${cache} · ${api}`;
}
function chatTurnConfig(chat) {
  const turn = chat.turnId || null;
  const cached = chatTitleDetails.get(chat.id);
  const config = cached?.requestedTurn === turn && cached.context === metricsContextGeneration && (turn || !chat.working) ? cached.config : null;
  const observed = turn && chat.generation?.turnId === turn ? chat.generation.config : null;
  const model = observed?.model || config?.model;
  const effort = observed?.effort ?? (!config?.model || config.model===model ? config?.effort : null);
  return {model,effort};
}
function chatTitleUsageTip(chat) {
  const totals = chatTitleTotals.get(chat.id);
  if(nativeInvoke&&(!totals||totals.context!==metricsContextGeneration))return `${chatTitleTip(chat)}\n${t('读取中…')}`;
  return `${chatTitleTip(chat)}\n${chatTotalsTitleLine(totals?.context === metricsContextGeneration ? totals.data : null)}`;
}
function updateChatTitleTips(chat) {
  const value = chatTitleUsageTip(chat);
  for (const node of document.querySelectorAll(`[data-chat-title-tip="${CSS.escape(chat.id)}"]`)) {
    if (node.title !== value) node.title = value;
  }
}
function needsChatTitleDetails(chat) {
  const turn=chat.turnId || null, context=metricsContextGeneration;
  if(!turn&&chat.working)return false;
  const pending=pendingTitleDetails.get(chat.id),cached=chatTitleDetails.get(chat.id);
  const {model,effort}=chatTurnConfig(chat);
  return !(model&&titleEffort.has(effort)) && !(pending?.turn===turn&&pending.context===context) &&
    !(cached?.requestedTurn===turn&&cached.context===context&&cached.working===chat.working);
}
async function readChatTitleDetails(requestedChats) {
  if (!nativeInvoke || document.hidden) return;
  const requests=new Map();
  for(const chat of requestedChats)if(needsChatTitleDetails(chat)){
    const request={turn:chat.turnId||null,context:metricsContextGeneration,working:chat.working};
    requests.set(chat.id,request);pendingTitleDetails.set(chat.id,request);
  }
  if(!requests.size)return;
  let replies=new Map();
  try {
    const expectedTurns=Object.fromEntries([...requests].map(([id,request])=>[id,request.turn]));
    const rows=await nativeInvoke('get_chat_service_tiers',{threadIds:[...requests.keys()],expectedTurns,includeTurnDetails:true,includeTier:false});
    if(Array.isArray(rows))replies=new Map(rows.map(row=>[row[0],row]));
  } catch { /* Activity can still supply the configuration. */ }
  for(const [id,request] of requests){
    if(pendingTitleDetails.get(id)!==request)continue;
    pendingTitleDetails.delete(id);
    const chat=chats.find(item=>item.id===id),reply=replies.get(id);
    if(!chat || request.context!==metricsContextGeneration || (chat.turnId||null)!==request.turn || (!request.turn&&chat.working))continue;
    const previous=chatTitleDetails.get(id),valid=reply&&(!request.turn||reply[1]===request.turn);
    const old=previous?.requestedTurn===request.turn&&previous.context===request.context?previous.config:null;
    const config=valid?reply[3]:null,model=config?.model||old?.model;
    const effort=config?.effort ?? (model===old?.model?old?.effort:null);
    chatTitleDetails.set(id,{requestedTurn:request.turn,context:request.context,working:request.working,config:{model,effort}});
    updateChatModelLabels(chat);
  }
}
let visibleChatModelsInFlight=false;
async function refreshVisibleChatModels() {
  if (!state.showChatModels || !nativeInvoke || document.hidden || isAuxiliaryWindow || !recentTiersReady || activityRefreshInFlight || visibleChatModelsInFlight) return;
  const eligible=new Map(chats.filter(needsChatTitleDetails).map(chat=>[chat.id,chat]));
  const rows=[...recentTierRows(),...document.querySelectorAll('.global-archive-list .chat-row[data-chat], .search-result[data-result-kind="chat"]')];
  const ids=new Set(rows.filter(row=>eligible.has(row.dataset.chat||row.dataset.id)&&chatRowInView(row)).map(row=>row.dataset.chat||row.dataset.id));
  if(!ids.size)return;
  visibleChatModelsInFlight=true;
  try { await readChatTitleDetails([...ids].map(id=>eligible.get(id))); }
  finally { visibleChatModelsInFlight=false; }
  void refreshVisibleChatModels();
}
async function refreshChatTitleTotals(chat) {
  const {id} = chat, key = chatTitleTotalsKey(chat);
  if (!nativeInvoke || pendingTitleTotals.has(id) || chatTitleTotals.get(id)?.key === key) return;
  pendingTitleTotals.add(id);
  try {
    const data = await nativeInvoke('get_chat_title_totals',{threadId:id});
    const current = chats.find(item=>item.id===id);
    if (data?.threadId !== id || !current || chatTitleTotalsKey(current) !== key) return;
    chatTitleTotals.set(id,{key:data.complete===false?'':chatTitleTotalsKey({...current,...(Number.isFinite(data.sourceUpdatedAt)?{updatedAt:data.sourceUpdatedAt}:{})}),data,context:metricsContextGeneration});
    updateChatTitleTips(current);
  } catch { /* A later hover can retry an unavailable read. */ }
  finally {
    pendingTitleTotals.delete(id);
    const current = hoveredTitleId() === id && chats.find(item=>item.id===id);
    if (current && chatTitleTotalsKey(current) !== key) void refreshChatTitleTotals(current);
  }
}
function chatTierMark(tier) {
  const ultra = tier === 'ultrafast';
  if (!ultra && !['priority','fast'].includes(tier)) return '';
  return ui`<span class="chat-speed-tier" role="img" aria-label="${ultra ? 'Ultrafast' : 'Fast'}">${icon(ultra ? 'lightning-double' : 'lightning')}</span>`;
}
function recentTierMark(id) {
  const cached = recentTierCache.get(id);
  return chatTierMark(cached?.tier ?? cached?.lastConfirmedTier);
}
const chatAgentCountMarkup = count => count ? `<span class="chat-agent-count">|${count}</span>` : '';
const shortEffort={none:'off',minimal:'min',low:'l',medium:'m',high:'h',xhigh:'x',max:'M',ultra:'U'};
const modelInitial={astra:'A',sol:'S',terra:'T',luna:'L'};
function chatModelMarkup(chat) {
  if(!state.showChatModels)return '';
  const {model,effort}=chatTurnConfig(chat);
  if(model){
    const name=model.replace(/^gpt-\s*/i,'').replace(/^(\d+(?:\.\d+)*)(?:-|\s+)(astra|sol|terra|luna)$/i,
      (_,version,family)=>(version.includes('.')?version:version+'.0')+'-'+modelInitial[family.toLowerCase()]);
    const label=[name,titleEffort.has(effort)?shortEffort[effort]:''].filter(Boolean).join('·');
    lastChatModels.set(chat.id,label);
  }
  return chatModelLabelMarkup(lastChatModels.get(chat.id));
}
function chatModelLabelMarkup(label) {
  return label?`<span class="chat-turn-model">${esc(label)}</span>`:'';
}
function updateChatModelLabels(chat) {
  const next=chatModelMarkup(chat);
  const id=CSS.escape(chat.id);
  for(const title of document.querySelectorAll(`.project-recent-list [data-chat-title-tip="${id}"], .global-archive-list [data-chat-title-tip="${id}"], [data-chat-model-title="${id}"]`)){
    const label=title.parentElement?.querySelector('.chat-turn-model');
    if((label?.outerHTML||'')===next)continue;
    label?.remove();
    if(next)title.parentElement?.insertAdjacentHTML('beforeend',next);
  }
}
function chatTitleMarkup(chat, dynamic = false, structural = false) {
  const showUsage=dynamic||structural;
  return ui`${chatStarButton(chat)}${sideChatBadge(chat)}<span class="chat-title" ${showUsage ? `data-chat-title-tip="${esc(chat.id)}"` : ''} title="${esc(showUsage ? chatTitleUsageTip(chat) : chatTitleTip(chat))}">${esc(chat.title)}</span>${dynamic ? chatAgentCountMarkup(activeSpeedAgentCounts.get(chat.id))+recentTierMark(chat.id) : ''}`;
}
const sideChatBadge = chat => chat.attachedParentId ? '<span class="side-chat-badge" title="Side Chat" aria-label="Side Chat">sc</span>' : '';
function listChatVisible(chat){return state.showSideChats!==false||!chat.attachedParentId;}
function conversationLine(chat,branch,arrow,project='',showModel=true) {
  const bar=state.showDateBars?chatStatusBar(chat):'';
  const status=showModel?ui`<span class="recent-work-lead">${chatWorkCell(chat,true)}</span>`:ui`<span class="structure-work-status">${chatWorkCell(chat,true)}</span>`;
  return ui`<div class="chat-title-line">${arrow}${showModel?status:''}${bar}${chat.sourceArchived?codexActionButton(chat,'archive'):''}${chatTitleMarkup(chat,true)}${chatBranchDetails(branch)}${project}${showModel?chatModelMarkup(chat):status}</div>`;
}
function projectRegion(project) {
  const rows = chats.filter(chat => listChatVisible(chat) && chat.projectId === project.id && !effectiveReasons(chat).length);
  if (rows.some(chat => chatRegion(chat) === 'error')) return 'error';
  if (rows.some(chat => chat.waitingForInput)) return 'waiting';
  if (rows.some(chat => chatRegion(chat) === 'unread')) return 'unread';
  if (rows.some(chat => chat.working)) return 'working';
  return 'read';
}
function syncProjectRegion(project) {
  const region = projectRegion(project);
  if (project.region == null) {
    project.region = region;
    project.regionEnteredAt = project.regionEnteredAt || 0;
    return;
  }
  if (project.region !== region) {
    project.region = region;
    project.regionEnteredAt = Date.now();
  }
}
function sortProjects(rows, folder = null) {
  const ranked = rows.map(project => {
    if (!project.synthetic) syncProjectRegion(project);
    return project;
  });
  const sort = 'off'; // Retain name sorting below; Projects no longer invokes it.
  const order = folder == null ? null : folderPreferences.projectOrder?.[folder];
  if (sort === 'off' && Array.isArray(order)) {
    const ids = [...new Set([...order,...projects.filter(project => !project.synthetic && (projectFolders(project).includes(folder) || !folder && !projectFolders(project).length)).map(project => project.id)])];
    if (ids.length !== order.length) {
      folderPreferences.projectOrder[folder] = ids;
      saveFolders();
    }
    return [...ranked].sort((a,b) => ids.indexOf(a.id)-ids.indexOf(b.id));
  }
  if (sort !== 'off') {
    const direction = sort === 'desc' ? -1 : 1;
    return [...ranked].sort((a, b) => direction * projectLabel(a).localeCompare(projectLabel(b), language()) || a.id.localeCompare(b.id));
  }
  const rank = project => project.synthetic ? -1 : ({error:0,waiting:1,unread:2,working:3,read:4})[project.region || 'read'];
  return [...ranked].sort((a, b) => rank(a) - rank(b) || regionTimeCompare(a, b) || a.id.localeCompare(b.id));
}
function pinFirst(rows, isPinned) {
  return [...rows].sort((a, b) => Number(isPinned(b)) - Number(isPinned(a)));
}
function sortFolderEntries(entries, parentPath = '') {
  const sort = 'off';
  if (sort !== 'off') {
    const direction = sort === 'desc' ? -1 : 1;
    return [...entries].sort((a, b) => direction * a[0].localeCompare(b[0], language()));
  }
  const folders = [...state.localProjectFolders];
  const full = name => parentPath ? `${parentPath}/${name}` : name;
  return [...entries].sort((a, b) => {
    const ia = folders.indexOf(full(a[0])), ib = folders.indexOf(full(b[0]));
    return (ia < 0 ? folders.length : ia) - (ib < 0 ? folders.length : ib) || a[0].localeCompare(b[0]);
  });
}

function projectStateTip(project) {
  if (project.synthetic) return t('无项目对话');
  if (project.error) return project.error;
  if(project.pathChecked===false)return `${t('项目路径尚未检查')}：${project.path||''}`;
  if (!project.pathValid) return project.path ? `${t('项目路径无效')}：${project.path}` : t('未配置项目文件夹');
  return project.path || t('未配置项目文件夹');
}
function projectStateIcon(project, showTip = true) {
  const issue = !project.synthetic && (project.error || !project.pathValid);
  const name = project.synthetic ? 'project' : issue ? 'alert' : project.dormant ? 'clock' : 'project';
  const className = project.synthetic ? 'project-icon unprojected' : issue ? 'project-icon problem' : project.dormant ? 'project-icon dormant' : 'project-icon';
  const tip = projectStateTip(project);
  return showTip ? ui`<span class="project-icon-tip" data-tip="${esc(tip)}" role="img" aria-label="${esc(tip)}">${icon(name, className)}</span>` : ui`<span class="project-icon-tip" title="" aria-hidden="true">${icon(name, className)}</span>`;
}

const chatFolderSet = entry => entry === 'pin' ? state.openPinnedChatFolders : state.openChatFolders;
const projectArchivesShown = () => state.projectArchiveOpen;
function projectBoxOpen(project, entry='normal', folder='') {
  return state.projectChatLayout === 'separate' ? state.projectId === project.id : entry === 'pin' ? state.openPinnedProjectIds.has(project.id) : state.openProjectId === project.id && projectTreeBranch(project,state.openProjectBranch) === folder;
}
function projectNode(project, depth, inactive=false, showFolderInTip=false, showTotal=true, dynamicScope='', sourceFolder='', entry='normal') {
  return `<div class="project-node" data-project-node="${esc(project.id)}" data-project-entry="${entry}" data-project-branch="${esc(sourceFolder)}">${projectRow(project,depth,inactive,showFolderInTip,showTotal,dynamicScope,sourceFolder,entry)}${state.projectChatLayout==='inline'&&projectBoxOpen(project,entry,sourceFolder)?inlineProjectChats(project.id,entry,depth):''}</div>`;
}
function projectChatButtons(project = selectedProject()) {
  if (!project) return '';
  const count=projectArchivedChats(project.id).length,label=`${t('显示归档对话')} (${count})`;
  return ui`<button class="icon-button project-archive-button ${projectArchivesShown(project.id)?'active':''}" data-action="toggle-project-archive" data-id="${esc(project.id)}" title="${label}" aria-label="${label}" aria-pressed="${projectArchivesShown(project.id)}">${icon('archive')}<span class="archive-chat-count" aria-hidden="true">${count}</span></button><button class="icon-button new-project-chat-button" data-action="new-project-chat" data-id="${esc(project.id)}" title="${t('新建对话')}" aria-label="${t('新建对话')}">${icon('chat-plus')}</button>`;
}
function projectActivityBadges({waiting, unread, unreadIds, working}) {
  if (!waiting && !unread && !working) return '';
  const unreadMarkup = `<span></span><span class="project-badge-value">${unread}</span>`;
  const unreadBadge = unreadIds?.length && nativeInvoke
    ? `<button type="button" class="project-count-badge unread" data-action="bulk-read-menu" data-unread-ids="${esc(JSON.stringify(unreadIds))}" aria-label="${esc(t('全部标为已读') + '（' + unread + '）')}" aria-haspopup="menu">${unreadMarkup}</button>`
    : `<span class="project-count-badge unread">${unreadMarkup}</span>`;
  return ui`<span class="project-status-end">${waiting ? ui`<span class="project-count-badge waiting-input" title="${t('待回答')}"><span>?</span><span class="project-badge-value">${waiting}</span></span>` : ''}${unread ? unreadBadge : ''}${working ? ui`<span class="project-count-badge working">${workingGlyph('badge-working-dot')}<span class="project-badge-value">${working}</span></span>` : ''}</span>`;
}
function structureCounts(activity, total) {
  return ui`<span class="count">${total}</span>${projectActivityBadges(activity)}`;
}
function projectRow(project, depth, inactive = false, showFolderInTip = false, showTotal = true, dynamicScope = '', sourceFolder = '', entry='normal') {
  const projectChats = chats.filter(chat => listChatVisible(chat) && chat.projectId === project.id);
  const activity = activitySummary(projectChats);
  const projectIcon = projectStateIcon(project, false);
  const rowTitle = [project.name, showFolderInTip ? ui`文件夹：${projectFolders(project).join(', ') || t("根目录")}` : "", activity.title].filter(Boolean).join(" · ");
  const branch = entry === 'pin' ? AUTO_PROJECT_PIN_KEY : project.synthetic ? '' : sourceFolder || AUTO_PROJECT_FOLDER_KEY;
  const selected = state.selectedProjectIds.size ? state.selectedProjectIds.has(project.id) : state.projectId === project.id && selectedProjectTreeBranch() === branch;
  const total = showTotal ? projectChats.filter(chat => !effectiveReasons(chat).length).length : null;
  const check = !dynamicScope && state.selectedProjectIds.size ? rowCheck('project', project.id) : '';
  return ui`<div class="tree-row project-row ${state.projectChatLayout === 'inline' ? 'with-disclosure' : ''} ${project.synthetic ? "special-project" : ""} ${activity.className} ${selected ? "selected" : ""} ${check ? "has-check" : ""}" style="--depth:${depth}" data-project="${project.id}" data-project-folder="${esc(sourceFolder === AUTO_PROJECT_FOLDER_KEY ? '' : sourceFolder)}" ${dynamicScope ? ui`data-dynamic-item="${esc(project.id)}"` : ''} draggable="${!project.synthetic}" tabindex="0" title="${esc(rowTitle)}" aria-selected="${selected}">
    ${check ? statusLead(check) : ''}${state.projectChatLayout === 'inline' ? folderDisclosure(projectBoxOpen(project,entry,sourceFolder),'toggle-project-box',project.id,projectLabel(project)) : ''}${projectIcon}<span class="row-label"><span class="row-name" title="${esc(project.path||'')}">${esc(projectLabel(project))}</span>${total == null ? '' : ui`<span class="count">${total}</span>`}${projectActivityBadges(activity)}</span>
  </div>`;
}

function buildTree(rows, localFolders = []) {
  const root = { folders: new Map(), projects: [] };
  for (const folder of localFolders) {
    let node = root;
    for (const part of folder.split('/').filter(Boolean)) {
      if (!node.folders.has(part)) node.folders.set(part, { folders: new Map(), projects: [] });
      node = node.folders.get(part);
    }
  }
  for (const project of rows) {
    const folders = projectFolders(project);
    if (!folders.length || folders.includes('')) root.projects.push(project);
    for (const folder of folders.filter(Boolean)) {
      let node = root;
      for (const part of folder.split("/").filter(Boolean)) {
        if (!node.folders.has(part)) node.folders.set(part, { folders: new Map(), projects: [] });
        node = node.folders.get(part);
      }
      node.projects.push(project);
    }
  }
  return root;
}

const treeNodeChats = node => [...node.projects.flatMap(project => chats.filter(chat => listChatVisible(chat) && chat.projectId === project.id)), ...[...node.folders.values()].flatMap(treeNodeChats)];

function renderTreeNode(node, parentPath = "", depth = 0, inactive = false, foldersFirst = false, onlyFolder = null) {
  const projectsInNode = sortProjects(node.projects, parentPath);
  const folders = sortFolderEntries([...node.folders.entries()], parentPath);
  const folderRows = folders.map(([name, child]) => {
    if(onlyFolder!==null&&name!==onlyFolder)return '';
    const path = parentPath ? ui`${parentPath}/${name}` : name;
    const open = state.openFolders.has(path);
    const count = countTreeProjects(child);
    const rows = treeNodeChats(child);
    const activity = activitySummary(rows);
    return ui`<div class="folder-node" data-folder="${esc(path)}"><div class="folder-row ${activity.className} ${state.selectedProjectFolder === path ? "selected" : ""} ${projectFolderActive(path) ? 'project-ancestor-selected' : ''}" style="--depth:${depth}" data-drag-folder="${esc(path)}" draggable="true" tabindex="0" title="${esc(activity.title)}">
      ${folderDisclosure(open, "toggle-project-folder", path, name)}${chatFolderIcon()}<span class="row-label"><span class="row-name">${esc(name)}</span>${structureCounts(activity,count)}</span><span class="folder-head-actions"><button class="icon-button" data-action="new-project-folder" data-parent="${esc(path)}" title="${t('新建子文件夹')}" aria-label="${t('新建子文件夹')}">${icon('folder-plus','folder-icon')}</button></span>
    </div>${open ? renderTreeNode(child, path, depth + 1, inactive, true) : ""}</div>`;
  }).join("");
  const projectRows = onlyFolder!==null?'':projectsInNode.map(project => projectNode(project, depth, inactive, false, true, '', parentPath)).join("");
  return foldersFirst ? ui`${folderRows}${projectRows}` : ui`${projectRows}${folderRows}`;
}

function countTreeProjects(node) {
  return node.projects.length + [...node.folders.values()].reduce((sum, child) => sum + countTreeProjects(child), 0);
}

function filteredProjectFolderProjects() {
  const q = state.projectQuery.trim().toLocaleLowerCase("zh-CN");
  return projects.filter(p =>
    (!q || ui`${p.name} ${projectFolders(p).join(' ')} ${p.id}`.toLocaleLowerCase("zh-CN").includes(q)));
}

function projectTree() {
  const active = filteredProjectFolderProjects();
  const fixed = active.find(project => project.synthetic);
  const regular = active.filter(project => !project.synthetic);
  const tree = buildTree(regular, state.localProjectFolders);
  const ungrouped = sortProjects(tree.projects, '');
  tree.projects = [];
  const empty = !regular.length && !fixed ? ui`<div class="empty-state"><strong>没有匹配的 Project</strong>清除搜索或更换筛选条件。</div>` : "";
  const priority = pinFirst(sortProjects(regular.filter(project => project.codexPinned || projectStarred(project))), project => project.codexPinned);
  const pinFolder = projectPriorityFolderMarkup(priority);
  const autoFolder = autoProjectFolderMarkup(AUTO_PROJECT_FOLDER_KEY, AUTO_PROJECT_FOLDER_LABEL, ungrouped, false);
  return ui`${fixed ? projectNode(fixed, 0) : ""}${autoFolder}${pinFolder}${renderTreeNode(tree, "", 0, false, true)}${empty}`;
}

function projectPriorityFolderMarkup(items) {
  if (!items.length) return '';
  const open = state.openFolders.has(AUTO_PROJECT_PIN_KEY);
  const activity = activitySummary(items.flatMap(project => chats.filter(chat => listChatVisible(chat) && chat.projectId === project.id)));
  return ui`<div class="folder-node auto-folder pin-folder" data-folder="" data-pin-folder><div class="folder-row ${activity.className} ${projectFolderActive(AUTO_PROJECT_PIN_KEY) ? 'project-ancestor-selected' : ''}" style="--depth:0" data-folder-key="${AUTO_PROJECT_PIN_KEY}" tabindex="0" title="${esc(activity.title)}">${folderDisclosure(open,'toggle-project-folder',AUTO_PROJECT_PIN_KEY,AUTO_PRIORITY_LABEL)}${chatFolderIcon()}<span class="row-label"><span class="row-name">${AUTO_PRIORITY_LABEL}</span>${structureCounts(activity,items.length)}</span></div>${open ? items.map(project => projectNode(project,1,false,false,true,'','','pin')).join('') : ''}</div>`;
}

function autoProjectFolderMarkup(key, label, items, pin) {
  const open = state.openFolders.has(key);
  const activity = activitySummary(items.flatMap(project => chats.filter(chat => listChatVisible(chat) && chat.projectId === project.id)));
  const name = pin ? AUTO_PIN_LABEL : t(label);
  return ui`<div class="folder-node auto-folder${pin ? ' pin-folder' : ''}" data-folder=""${pin ? ' data-pin-folder' : ''}><div class="folder-row ${activity.className} ${projectFolderActive(key) ? 'project-ancestor-selected' : ''}" style="--depth:0" data-folder-key="${key}" tabindex="0" title="${esc(activity.title)}">${folderDisclosure(open,'toggle-project-folder',key,name)}${chatFolderIcon()}<span class="row-label"><span class="row-name">${name}</span>${structureCounts(activity,items.length)}</span></div>${open ? items.map(project => projectNode(project,1,false,false,true,'',pin?'':key,pin?'pin':'normal')).join('') : ''}</div>`;
}

function compactLocalTime(milliseconds) {
  const date = new Date(milliseconds);
  if (!Number.isFinite(date.getTime())) return t("未知");
  const pad = value => String(value).padStart(2, "0");
  return ui`${pad(date.getMonth() + 1)}${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function quotaResetTime(milliseconds, windowMinutes) {
  const date = new Date(milliseconds);
  if (!Number.isFinite(date.getTime())) return t('未知');
  const pad = value => String(value).padStart(2, '0');
  const time = `${pad(date.getHours())}:${pad(date.getMinutes())}`;
  return windowMinutes === 300 ? time : `${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${time}`;
}
function quotaCountdown(milliseconds, now = Date.now()) {
  const minutes = Math.max(0, Math.ceil((milliseconds - now) / 60000));
  if (minutes > 1440) {
    const hours = Math.floor((milliseconds - now) / 3600000);
    return `${Math.floor(hours / 24)}d${hours % 24}h`;
  }
  return `${Math.floor(minutes / 60)}h${minutes % 60}m`;
}

function quotaMarkup(now = Date.now()) {
  const quota = state.rateLimits;
  if (!quota) return "";
  const windows = [quota.primary, quota.secondary].filter(window => window && [300, 10080].includes(window.window_minutes)).sort((a,b)=>a.window_minutes-b.window_minutes);
  if (!windows.length) return '';
  const tips = [];
  const rings = windows.map(window => {
    const expired = Number.isFinite(window.resets_at) && now >= window.resets_at * 1000;
    const exactRemaining = expired||!Number.isFinite(window.used_percent) ? null : Math.max(0, Math.min(100, 100 - window.used_percent));
    const remaining = exactRemaining==null ? "--" : Math.round(exactRemaining);
    const tone = exactRemaining==null ? 'unknown' : exactRemaining < 10 ? 'critical' : exactRemaining < 20 ? 'low' : exactRemaining <= 50 ? 'medium' : 'high';
    const label = window.window_minutes === 300 ? '5h' : 'W';
    const resetAt = Number.isFinite(window.resets_at) ? window.resets_at * 1000 : NaN;
    const exact = Number.isFinite(resetAt) ? fullLocalTime(resetAt).slice(0,16) : t('未知');
    tips.push(`${label==='W'?'W:  ':'5h: '}${remaining}% · ` + (Number.isFinite(resetAt) ? `${exact} (-${quotaCountdown(resetAt,now)})` : exact));
    return {remaining,tone,label,resetAt};
  });
  const markup=`<span class="quota-window"><span class="quota-rings ${rings.length===2?'dual':''}">${rings.map(({remaining,tone,label})=>`<span class="quota-ring ${tone}" style="--remaining:${remaining==='--'?0:remaining}%" role="img" aria-label="${label}: ${remaining}%"></span>`).join('')}</span><span>${rings.map(r=>`<span class="quota-percent ${r.tone}">${r.remaining}%</span>`).join('/')}</span>${rings[0].label==='5h'?`<span>${quotaResetTime(rings[0].resetAt,300)}</span>`:''}</span>`;
  const cards = Array.isArray(state.resetCards) ? state.resetCards : null;
  const available = cards?.filter(card => card.status === 'available') || [];
  const count = cards ? available.length : null;
  const urgency = available.reduce((best,card)=>{
    const next=resetCardUrgency(card.expiresAt,now);
    return next==='urgent'||next==='warning'&&best!=='urgent'?next:best;
  },'');
  const alert = urgency ? `<span class="quota-card-alert ${urgency}" role="img" aria-label="${t(urgency === 'urgent' ? '3 天内到期' : '7 天内到期')}">${urgency === 'urgent' ? '❗' : '⚠'}</span>` : '';
  const tip = [...tips, '', resetCardsTip(cards,now)].join('\n');
  return `<span class="quota-content" title="${esc(tip)}">${markup}<span class="quota-card-count"><span aria-hidden="true">|</span><span>${count ?? '—'}${alert}</span></span></span>`;
}

let hoveredChatId = '';
let focusRevision = 0;
const chatMetrics = new Map();
function updateSpeedAgents(next) {
  if (JSON.stringify(next)===JSON.stringify(speedAgents)) return;
  speedAgents = next;
  const previous = activeSpeedAgentCounts;
  activeSpeedAgentCounts = countActiveSpeedAgents(next);
  for (const id of new Set([...previous.keys(),...activeSpeedAgentCounts.keys()])) {
    const count = activeSpeedAgentCounts.get(id);
    if (count===previous.get(id)) continue;
    for (const row of document.querySelectorAll(`.chat-row[data-chat="${CSS.escape(id)}"]`)) {
      const mark = row.querySelector('.chat-agent-count');
      if (!count) mark?.remove();
      else if (mark) mark.textContent = '|'+count;
      else row.querySelector('.chat-title')?.insertAdjacentHTML('afterend',chatAgentCountMarkup(count));
    }
  }
  queueStatusChatUpdate();
}
function rememberChatMetrics(data) {
  const known=new Map(chatMetrics.get(data.threadId)?.turns?.map(turn=>[turn.turnId,turn])||[]);
  for(const turn of data.turns||[])known.set(turn.turnId,{...turn,latestRequest:turn.latestRequest!==undefined?turn.latestRequest:turn.turnId===data.latestTurnId?data.latestRequest:null});
  const pinned=(chats.find(chat=>chat.id===data.threadId)||speedAgents.find(agent=>agent.id===data.threadId))?.turnId;
  const turns=[...(known.has(pinned)?[known.get(pinned)]:[]),...(data.turns||[]).map(turn=>known.get(turn.turnId)).filter(turn=>turn.turnId!==pinned),...[...known.values()].filter(turn=>turn.turnId!==pinned&&!data.turns?.some(next=>next.turnId===turn.turnId))].slice(0,32);
  chatMetrics.delete(data.threadId);
  chatMetrics.set(data.threadId, {...data,turns});
  if (chatMetrics.size > 24) {
    const oldest = [...chatMetrics.keys()].find(id => id !== state.selectedChatId && !chats.some(chat => chat.id === id && isRunningMetricsChat(chat)) && !speedAgents.some(agent=>agent.id===id && agent.working));
    if (oldest) chatMetrics.delete(oldest);
  }
}
const metricsPending = new Map();
let metricsSelectionRequest = 0;
let metricsContextGeneration = 0;
let metricsRefreshKey = '';
const runningMetricsKeys = new Map();
let metricsDetailRequest = 0;
let metricsView = null;
const metricValue = value => typeof value === 'number' && Number.isFinite(value) && value >= 0;
const metricNumber = value => metricValue(value) ? value.toLocaleString(language() === 'en' ? 'en-US' : 'zh-CN') : '—';
const metricSeconds = (value, digits = 1) => metricValue(value) ? `${(value / 1000).toFixed(digits)}s` : '—';
function metricDuration(value) {
  if(!metricValue(value))return '—';
  const tenths=Math.round(value/100),minutes=Math.floor(tenths/600),seconds=(tenths%600)/10;
  return `${minutes?minutes+'m':''}${seconds.toFixed(1).replace(/\.0$/,'')}s`;
}
const metricTotalDuration=value=>metricDuration(metricValue(value)?Math.round(value/1000)*1000:null);
function wholeTurnDuration(chat, metrics) {
  if(chat?.executionStatus==='completed'){
    if(metricValue(chat.executionMs))return chat.executionMs;
    return metrics?.completedTurnCount>0&&metricValue(metrics.durationMs)?metrics.durationMs:null;
  }
  if(chat?.working&&!['completed','failed','interrupted'].includes(chat.executionStatus)&&metricValue(chat.executionStartedAt))return Math.max(0,Date.now()-chat.executionStartedAt);
  return metricValue(metrics?.durationMs)?metrics.durationMs:metricValue(chat?.executionMs)?chat.executionMs:null;
}
const metricPercent = (value, digits = 1) => metricValue(value) ? `${(value * 100).toFixed(digits)}%` : '—';
const metricsCompact = (metrics, speed = metrics?.requestSpeed) => `${metricSeconds(metrics?.ttftMs ?? metrics?.firstVisibleMs)}·${metricValue(speed) ? Math.round(speed) + 't/s' : '—'}·${metricPercent(metrics?.cacheHitRate, 2)}`;
const metricStatus = value => t(({completed:'已完成',inProgress:'进行中',running:'进行中',interrupted:'已中断',failed:'失败',pending:'等待中',closed:'已关闭',unknown:'未知'})[value] || value || '未知');
function currentModelWait(chat, metrics, now=Date.now()) {
  let wait=metrics?.modelWaitMs;
  if(!metricValue(wait))return null;
  if(metrics.modelWaiting&&modelRequestActive(chat||{})) {
    const at=metrics.modelObservedAt,since=chat.generation?.turnId===chat.turnId?chat.generation.since:null;
    if(!metrics.modelActive||!metricValue(at)||at>now||metricValue(since)&&since>at)return null;
    wait+=now-at;
  }
  return wait;
}
function metricsTooltip(metrics, data, chat=chats.find(chat=>chat.id===data?.threadId)) {
  const turn = data?.turns?.find(turn => turn.metrics === metrics);
  const latest=turnLatestRequest(data,turn?.turnId);
  const [waitingSpeed,generationSpeed]=tooltipRequestSpeeds(latest,turn?.previousTurnSpeed);
  const speedText=value=>metricValue(value)?value.toFixed(1)+' t/s':'—';
  const first=metrics?.ttftMs??metrics?.firstVisibleMs;
  return [t('本轮共耗时')+' '+metricTotalDuration(wholeTurnDuration(chat,metrics))+' · '+t('总请求数')+' '+metricNumber(metrics?.requestCount),
    t('首字')+': '+metricDuration(first)+' · '+t('等模型')+': '+metricDuration(currentModelWait(chat,metrics))+' · '+t('生成')+': '+metricDuration(metrics?.generationElapsedMs)+' · '+t('工具')+': '+metricDuration(metrics?.toolWaitMs)+(metrics?.compactionMs>0?' · '+t('压缩')+': '+metricDuration(metrics.compactionMs):''),
    t('速度')+': '+t('含等待')+' '+speedText(waitingSpeed)+' · '+t('不含等待')+' '+speedText(generationSpeed),
    t('输出')+' '+metricNumber(latest?.outputTokens)+' · '+t('输入')+' '+metricNumber(latest?.inputTokens)+' · '+t('缓存命中率')+' '+metricPercent(latest?.cacheHitRate,2)].join('\n');
}
const metricSpeed=value=>metricValue(value)?value.toFixed(1)+'t/s':'—';
const metricsPendingKey = (threadId, latestOnly, offset=0, revision=null, turnId=null) => `${metricsContextGeneration}:${threadId}:${latestOnly ? 'latest'+(turnId?':'+turnId:'') : 'all:'+offset+':'+(revision||'fresh')}`;
function pendingLatestMetrics(threadId) {
  const prefix=metricsPendingKey(threadId,true);
  return [...metricsPending].find(([key])=>key===prefix||key.startsWith(prefix+':'))?.[1];
}
async function readChatMetrics(threadId, latestOnly = false, turnOffset=0, detailRevision=null, summaryOnly=false, turnId=null) {
  if (!nativeInvoke) throw new Error(t('桌面运行时不可用'));
  const key = metricsPendingKey(threadId, latestOnly, turnOffset, detailRevision,turnId)
    + (latestOnly ? '' : ':'+titlePriceGeneration+(summaryOnly ? ':summary' : ''));
  if (metricsPending.has(key)) return metricsPending.get(key);
  const args = latestOnly?{threadId,latestOnly}:{threadId,latestOnly,turnOffset,detailRevision};
  if(latestOnly&&turnId)args.turnId=turnId;
  if (summaryOnly) args.summaryOnly = true;
  const pending = nativeInvoke('get_chat_metrics', args);
  metricsPending.set(key, pending);
  try {
    const data = await pending;
    if (data?.threadId !== threadId) throw new Error(t('统计返回的对话 ID 不匹配'));
    return data;
  } finally { if (metricsPending.get(key) === pending) metricsPending.delete(key); }
}
function chatMetricsKey(chat) {
  return chat && (chat.turnId || chat.executionStatus)
    ? `${metricsContextGeneration}:${chat.id}:${chat.turnId || ''}:${chat.executionStatus || ''}:${chat.metricsRevision || ''}:${chat.generation?.phase||''}:${chat.generation?.since||''}:${chat.working ? '' : chat.activityAt || chat.completedAt || 0}` : '';
}
function isRunningMetricsChat(chat) {
  return chatSpeedActive(chat);
}
async function refreshRunningChatMetrics() {
  const relevant=chat=>chat.working;
  const running=[...chats,...speedAgents].filter(chat=>relevant(chat)&&chat.id!==state.selectedChatId);
  const ids=new Set(running.map(chat=>chat.id));
  for(const id of runningMetricsKeys.keys())if(!ids.has(id))runningMetricsKeys.delete(id);
  await Promise.allSettled(running.map(async chat=>{
    const key=chatMetricsKey(chat),id=chat.id;
    if(!key||runningMetricsKeys.get(id)===key)return;
    runningMetricsKeys.set(id,key);
    const current=()=>{
      if (runningMetricsKeys.get(id)!==key) return false;
      const latest=chats.find(chat=>chat.id===id)||speedAgents.find(agent=>agent.id===id);
      return latest?.working && chatMetricsKey(latest)===key;
    };
    try{
      const pending=pendingLatestMetrics(id);
      if(pending)await pending.catch(()=>{});
      if(!current())return;
      const data=await readChatMetrics(id,true,0,null,false,chat.turnId);
      if(!current())return;
      rememberChatMetrics(data);queueStatusChatUpdate();
    }catch{
      if(current())runningMetricsKeys.delete(id);
    }
  }));
}
function refreshSelectedChatMetrics() {
  if (isAuxiliaryWindow || document.hidden || !nativeInvoke) return;
  const chat = chats.find(chat => chat.id === state.selectedChatId);
  const key = chatMetricsKey(chat);
  const selected=key&&key!==metricsRefreshKey?loadSelectedChatMetrics(chat.id,true):null;
  return Promise.allSettled([selected,refreshRunningChatMetrics()]);
}
async function loadSelectedChatMetrics(threadId, refresh = false) {
  const request = ++metricsSelectionRequest;
  const chat=chats.find(chat=>chat.id===threadId),turnId=chat?.turnId;
  metricsRefreshKey = chatMetricsKey(chat);
  if (!refresh) chatMetrics.delete(threadId);
  updateStatusChat();
  if (!nativeInvoke) return;
  try {
    // An in-flight read may predate the new turn or its latest settled request.
    const pending=pendingLatestMetrics(threadId);
    if (refresh && pending) {
      await pending.catch(() => {});
      if (request !== metricsSelectionRequest || state.selectedChatId !== threadId) return;
    }
    const data = await readChatMetrics(threadId, true,0,null,false,turnId);
    if (request !== metricsSelectionRequest || state.selectedChatId !== threadId) return;
    rememberChatMetrics(data);
    queueStatusChatUpdate();
  } catch (error) {
    if (request === metricsSelectionRequest && state.selectedChatId === threadId) {
      metricsRefreshKey = '';
      updateStatusChat();
      showToast(t('无法读取对话统计'), String(error), 'error');
    }
  }
}
function metricsTime(value) {
  const at = typeof value === 'number' ? value : Date.parse(value);
  return fullLocalTime(at);
}
function updateMetricsActivityDates(values) {
  if(!metricsView)return;
  for(const view of [metricsView,...metricsView.parents])for(const [id,at] of values)if((view.threadId||view.data?.threadId)===id&&Number.isFinite(at)&&at>0){view.lastActivityAt=Math.max(view.lastActivityAt||0,at);if(view.data)view.data.lastActivityAt=Math.max(view.data.lastActivityAt||0,at);}
  const label=document.querySelector('[data-metrics-last-activity]');if(label&&metricsView.data)label.textContent=metricsTime(metricsView.data.lastActivityAt);
}
function metricsScope(data, scope = '') {
  return scope === 'all' ? data?.summary || null : data?.turns?.find(turn => turn.turnId === (scope || data.latestTurnId))?.metrics || null;
}
function metricsTable(headers, rows, className = '') {
  return `<div class="metrics-table-scroll${className ? ' '+esc(className) : ''}"><table><thead><tr>${headers.map(label => `<th>${esc(t(label))}</th>`).join('')}</tr></thead><tbody>${rows.length ? rows.join('') : `<tr><td colspan="${headers.length}">${esc(t('没有可用记录'))}</td></tr>`}</tbody></table></div>`;
}
function metricCells(values) { return values.map(value => `<td>${value}</td>`).join(''); }
function metricsCostMoney(value) {
  const totals = value?.totals || value;
  if (!totals?.requests || totals.unpricedRequests === totals.requests) return '—';
  return `≈$${totals.costUsd.toFixed(4)}${totals.unpricedRequests ? ' + ' + t('未计价') : ''}`;
}
function metricsConsumptionMarkup(data) {
  const consumption = data.consumption, totals = consumption?.totals;
  if (!totals) return '';
  const fields = [['API 等价金额',metricsCostMoney(totals)],['输入 / 输出 token',`${metricNumber(totals.input)} / ${metricNumber(totals.output)}`],
    ['缓存输入',metricNumber(totals.cached)],['其中推理',metricNumber(totals.reasoning)],['已结算请求',metricNumber(totals.requests)],['未计价请求',metricNumber(totals.unpricedRequests)]];
  return ui`<section class="metrics-consumption"><h3>${t('本对话消耗（全部已结算请求）')}</h3><dl class="metrics-overview">${fields.map(([label,value])=>`<div><dt>${esc(t(label))}</dt><dd>${esc(value)}</dd></div>`).join('')}</dl><p class="metrics-note">${t('仅统计本对话自身，子代理在下方分别显示；包含中断和进行中轮次的已结算请求。')}</p><p class="metrics-note">${t('API 等价金额，非订阅扣款')} · ${t('价目表日期')} ${esc(usagePriceDate(consumption))}${totals.estimatedRequests ? ` · ${metricNumber(totals.estimatedRequests)} ${esc(t('次请求按缺失计价配置估算'))}` : ''}</p></section>`;
}
function metricsHeader(canGoBack = false) {
  return ui`<header${isMetricsWindow ? ' data-window-drag' : ''}>${canGoBack ? ui`<button class="icon-button" data-metrics-action="back" title="${t('返回上层')}" aria-label="${t('返回上层')}">${icon('chevron-left')}</button>` : ''}<span>${t('对话详情')}</span><span class="toolbar-spacer"></span>${isMetricsWindow ? ui`<button class="icon-button" data-window-action="minimize" title="${t('最小化')}" aria-label="${t('最小化')}">${icon('window-minimize')}</button><button class="icon-button" data-window-action="toggleMaximize" title="${t(state.windowMaximized ? '还原' : '最大化')}" aria-label="${t(state.windowMaximized ? '还原' : '最大化')}">${icon(state.windowMaximized ? 'window-restore' : 'window-maximize')}</button>` : ''}<button class="icon-button" data-metrics-action="close" title="${t('关闭')}" aria-label="${t('关闭')}">${icon('x')}</button></header>`;
}
function metricsSelectionMarkup(data, scope = '') {
  const turns = [...(data.turns || [])].sort((a,b) => (b.startedAt ?? 0) - (a.startedAt ?? 0)).slice(0,50);
  const metrics = metricsScope(data, scope), selectedTurnId = scope === 'all' ? '' : scope || data.latestTurnId;
  const latest = selectedTurnId===data.latestTurnId ? data.latestRequest : null;
  const scopeLabel = scope === 'all' ? t('全会话（已完成轮次）') : scope ? t('所选轮次') : t('最新轮次');
  const unCached = metricValue(metrics?.inputTokens) && metricValue(metrics?.cachedInputTokens) && metrics.inputTokens >= metrics.cachedInputTokens ? metrics.inputTokens - metrics.cachedInputTokens : null;
  const fields = [['含等待速度（范围内请求，估算）',metricSpeed(metrics?.requestSpeed)],['生成时速度（估算）',metricSpeed(metrics?.tokenSpeed)],
    ['含等待速度（最近请求，估算）',metricSpeed(latest?.requestSpeed)],['生成时速度（最近请求，估算）',metricSpeed(latest?.tokenSpeed)],
    ['原生首 token',metricSeconds(metrics?.ttftEstimated?null:metrics?.ttftMs,3)],['首条可见回复（估算）',metricSeconds(metrics?.firstVisibleMs,3)],['累计等模型（估算）',metricSeconds(metrics?.modelWaitMs,3)],['缓存命中率',metricPercent(metrics?.cacheHitRate,2)],
    ['输入 token',metricNumber(metrics?.inputTokens)],['缓存输入',metricNumber(metrics?.cachedInputTokens)],['未缓存输入',metricNumber(unCached)],['输出 token',metricNumber(metrics?.outputTokens)],['其中推理',metricNumber(metrics?.reasoningOutputTokens)],['总 token',metricNumber(metrics?.totalTokens)],
    ['含等待有效请求 / 全部请求',`${metricNumber(metrics?.timedRequestCount)} / ${metricNumber(metrics?.requestCount)}`],['含等待 token 覆盖率',metricPercent(metrics?.requestCoverage)],['模型请求时间（估算）',metricSeconds(metrics?.modelMs)],
    ['有效请求 / 全部请求',`${metricNumber(metrics?.validRequestCount)} / ${metricNumber(metrics?.requestCount)}`],['token 覆盖率',metricPercent(metrics?.coverage)],['生成样本耗时',metricSeconds(metrics?.generationMs)],['已记录生成耗时',metricDuration(metrics?.generationElapsedMs)],['总轮次耗时',metricTotalDuration(metrics?.durationMs)],['工具阻塞',metricSeconds(metrics?.toolWaitMs)],
    ['完成轮次 / 全部轮次',`${metricNumber(metrics?.completedTurnCount)} / ${metricNumber(metrics?.turnCount)}`],['活动记录数',metricNumber(metrics?.activityCount)]];
  if(scope!=='all')fields.unshift(['本轮累计含等待速度（截至快照）',metricSpeed(metricValue(metrics?.recordedOutputTokens)&&metrics?.modelElapsedMs>0?metrics.recordedOutputTokens*1000/metrics.modelElapsedMs:null)],['本轮累计模型请求时间（截至快照）',metricSeconds(metrics?.modelElapsedMs)]);
  if (scope === 'all') fields.push(['首 token 中位数',metricSeconds(metrics?.ttftMedianMs,3)],['首 token 样本数',metricNumber(metrics?.ttftSampleCount)]);
  else fields.push(['本轮 API 等价金额',metricsCostMoney(data.turns?.find(turn=>turn.turnId===selectedTurnId)?.consumption)]);
  if(metrics?.compactionMs>0)fields.push(['压缩',metricDuration(metrics.compactionMs)]);
  const turnRows = turns.map(turn => `<tr class="${turn.turnId === selectedTurnId ? 'metrics-selected' : ''}">${metricCells([
    `<button class="metrics-link" data-metrics-action="scope" data-scope="${esc(turn.turnId)}">${esc(metricsTime(turn.startedAt))}</button>`, esc(([turn.model, turn.effort].filter(Boolean).join(' / ') || '—') + (['priority','fast'].includes(turn.serviceTier) ? ' · Fast' : '')), esc(metricStatus(turn.status)),
    metricSeconds(turn.metrics?.ttftMs), metricSpeed(turn.metrics?.requestSpeed), metricSpeed(turn.metrics?.tokenSpeed), metricPercent(turn.metrics?.requestCoverage), metricPercent(turn.metrics?.cacheHitRate), metricNumber(turn.metrics?.outputTokens), metricTotalDuration(turn.metrics?.durationMs), metricSeconds(turn.metrics?.toolWaitMs), esc(metricsCostMoney(turn.consumption))
  ])}</tr>`);
  const offset=data.turnOffset||0,total=data.turnTotal??data.turns?.length??0;
  const pager=total>50?`<nav class="metrics-turn-pages"><button class="text-button" data-metrics-action="page" data-offset="${offset-50}" ${offset===0||metricsView?.pageLoading?'disabled':''}>${esc(t('上一页'))}</button><span>${offset+1}–${Math.min(offset+50,total)} / ${metricNumber(total)}</span><button class="text-button" data-metrics-action="page" data-offset="${offset+50}" ${offset+50>=total||metricsView?.pageLoading?'disabled':''}>${esc(t('下一页'))}</button><button class="text-button" data-metrics-action="refresh">${esc(t('刷新'))}</button></nav>`:'';
  return ui`<div class="metrics-scope"><label>${t('统计范围')} <select data-metrics-scope><option value="all"${scope === 'all' ? ' selected' : ''}>${t('全会话（已完成轮次）')}</option>${turns.map(turn => `<option value="${esc(turn.turnId)}"${turn.turnId === selectedTurnId ? ' selected' : ''}>${esc(metricsTime(turn.startedAt))} · ${esc(metricStatus(turn.status))}</option>`).join('')}${!selectedTurnId && scope !== 'all' ? `<option value="" selected>${esc(t('没有轮次记录'))}</option>` : ''}</select></label><span>${esc(scopeLabel)}</span></div>${!data.complete ? ui`<p class="metrics-warning">${t('记录不完整')}</p>` : ''}${(data.warnings || []).map(warning => `<p class="metrics-warning">${esc(t(warning))}</p>`).join('')}<dl class="metrics-overview">${fields.map(([label,value]) => `<div><dt>${esc(t(label))}</dt><dd>${value}</dd></div>`).join('')}</dl><p class="metrics-note">${t('含等待速度为范围内有效请求的总输出 / 模型请求总耗时；从轮次起点或必要工具结果就绪起估算到结算，排除工具和同步待回答。生成时速度只用有生成边界的片段，覆盖率可能不同。缺失请求仍保留用量。最近请求仅对应最新轮次；首 token 为原生计时，首条可见回复按日志正文起点估算，可含此前工具时间。生成展示保留有起止边界的推理、回复及请求生成区间，合并去重后扣除工具和压缩；速度仍只用有效样本。等待按输入就绪至首个可观察输出估算，与生成、工具、压缩去重。原生首 token 单独保留；缺少边界显示 —，不分摊剩余时间。')}${scope === 'all' ? t('原生首 token 的均值和中位数仅统计有原生值的已完成轮次；首条可见回复单独统计。不同模型请查看各轮明细。') : ''}</p><h3>${t('轮次明细')}</h3>${metricsTable(['开始时间','模型 / 推理强度','状态','首 token / 可见回复','含等待速度','生成时速度','含等待覆盖率','缓存命中率','输出 token','总耗时','工具阻塞','API 等价金额'],turnRows)}${pager}${metricsView?.pageError?`<p class="metrics-warning">${esc(metricsView.pageError)}</p>`:''}`;
}
function metricsAgentsMarkup(data, stats = metricsView?.data === data ? metricsView.agentStats : undefined) {
  if (!data.subagents?.length) return '';
  const rows = data.subagents.map(agent => {
    const entry = stats?.get(agent.threadId);
    const child = entry?.data || (agent.summary || agent.consumption ? agent : null);
    const summary = child?.summary, totals = child?.consumption?.totals;
    const error = entry?.error || agent.error;
    const pending = error || child ? '—' : '…';
    const hasUsage = totals && (totals.requests > 0 || child.complete && !child.warnings?.length);
    const input = hasUsage ? totals.input : summary?.inputTokens;
    const output = hasUsage ? totals.output : summary?.outputTokens;
    const cache = hasUsage && totals.input > 0 ? totals.cached / totals.input : summary?.cacheHitRate;
    const status = error ? t('读取失败') : child?.turns?.find(turn=>turn.turnId===child.latestTurnId)?.status || agent.status;
    const speed = metricValue(summary?.tokenSpeed) ? summary.tokenSpeed.toFixed(1)+'t/s' : pending;
    const nameTip = [agent.path || agent.threadId, child?.model || agent.model, error].filter(Boolean).join('\n');
    const speedTip = summary ? `${t('token 覆盖率')} ${metricPercent(summary.coverage)} · ${t('有效请求 / 全部请求')} ${metricNumber(summary.validRequestCount)} / ${metricNumber(summary.requestCount)}` : '';
    return `<tr>${metricCells([
      `<button class="metrics-link" data-metrics-action="agent" data-id="${esc(agent.threadId)}" title="${esc(nameTip)}">${esc(agent.name||agent.path||agent.threadId)}</button>`,
      esc(child?.model || agent.model || '—'),
      `<span title="${esc(error || '')}">${esc(metricStatus(status === 'interacted' ? 'unknown' : status))}</span>`,
      child ? metricNumber(input) : pending,
      child ? metricNumber(output) : pending,
      child ? metricPercent(cache) : pending,
      `<span title="${esc(speedTip)}">${speed}</span>`,
      child ? esc(metricsCostMoney(child.consumption)) : pending,
    ])}</tr>`;
  });
  return ui`<h3>${t('子智能体（各自全会话）')}</h3><p class="metrics-note">${t('子智能体用量不混入主对话；点击名称查看独立详情。')}</p>${metricsTable(['名称 / 路径','模型','状态','输入 token','输出 token','缓存命中率','估算速度','API 等价金额'],rows,'metrics-agent-table')}`;
}
function renderMetricsAgents(view) {
  if (metricsView !== view) return;
  const element = document.getElementById('chat-metrics-dialog')?.querySelector?.('[data-metrics-agents]');
  if (element) element.innerHTML = metricsAgentsMarkup(view.data, view.agentStats);
  else renderChatMetricsDialog();
}
async function loadMetricsAgents(view) {
  const context = metricsContextGeneration;
  view.agentStats ??= new Map();
  for (const agent of view.data?.subagents || []) {
    if (metricsView !== view || context !== metricsContextGeneration) return;
    if (agent.threadId === view.threadId || view.agentStats.has(agent.threadId)) continue;
    let result;
    try {
      const priceVersion = titlePriceGeneration;
      let data = await readChatMetrics(agent.threadId,false,0,null,true);
      if (priceVersion!==titlePriceGeneration && metricsView===view && context===metricsContextGeneration) {
        data = await readChatMetrics(agent.threadId,false,0,null,true);
      }
      result = {data};
    }
    catch(error) { result = {error:String(error)}; }
    if (metricsView !== view || context !== metricsContextGeneration) return;
    view.agentStats.set(agent.threadId, result);
    renderMetricsAgents(view);
  }
}
function chatMetricsMarkup(data,scope='',canGoBack=false) {
  const toolRows=(data.tools||[]).map(tool=>`<tr>${metricCells([esc(tool.name),metricNumber(tool.count),metricNumber(tool.failures),metricSeconds(tool.runtimeMs),metricSeconds(tool.waitMs)])}</tr>`);
  return ui`${metricsHeader(canGoBack)}<div class="metrics-body"><h2>${esc(data.title||data.threadId)}</h2><p class="metrics-note metrics-path">${esc(data.cwd||'—')}</p><p class="metrics-note">${esc(data.threadId)} · ${esc([data.model,data.effort].filter(Boolean).join(' / ')||'—')} · ${t(data.archived?'已归档':'未归档')}</p><p class="metrics-note">${t('创建：')}${esc(metricsTime(data.createdAt))} · ${t('最近活动：')}<span data-metrics-last-activity>${esc(metricsTime(data.lastActivityAt))}</span> · ${t('截至：')}${esc(metricsTime(data.asOf))}</p>${metricsConsumptionMarkup(data)}<section data-metrics-selection>${metricsSelectionMarkup(data,scope)}</section><h3>${t('工具统计（全会话）')}</h3><p class="metrics-note">${t('运行耗时与阻塞耗时分别展示；并行、嵌套工具不可相加成总等待。')}</p>${metricsTable(['工具','调用次数','失败次数','运行耗时','阻塞耗时'],toolRows)}<section data-metrics-agents>${metricsAgentsMarkup(data)}</section></div>`;
}
function renderMetricsSelection() {
  if(!metricsView?.data)return;
  const element=document.getElementById('chat-metrics-dialog')?.querySelector?.('[data-metrics-selection]');
  if(element)element.innerHTML=metricsSelectionMarkup(metricsView.data,metricsView.scope);
  else renderChatMetricsDialog();
}
async function loadMetricsPage(offset) {
  const view=metricsView;
  if(!view?.data||view.pageLoading||!Number.isInteger(offset)||offset<0||offset%50||offset>=(view.data.turnTotal||0))return;
  const request=++metricsDetailRequest,context=metricsContextGeneration,priceVersion=titlePriceGeneration;
  view.pageLoading=true;view.pageError='';renderMetricsSelection();
  try {
    const data=await readChatMetrics(view.threadId,false,offset,view.data.detailRevision);
    if(metricsView!==view||request!==metricsDetailRequest||context!==metricsContextGeneration)return;
    view.data=data;if(view.scope!=='all')view.scope=data.turns?.[0]?.turnId||'';
  } catch(error) {if(metricsView===view&&request===metricsDetailRequest)view.pageError=String(error);}
  finally {if(metricsView===view&&request===metricsDetailRequest){
    view.pageLoading=false;renderMetricsSelection();
    if(priceVersion!==titlePriceGeneration)void updateMetricsPrices();
  }}
}
async function updateMetricsPrices() {
  const view = metricsView;
  if (!view?.data) return;
  const context = metricsContextGeneration, priceVersion = titlePriceGeneration;
  const refresh = async () => {
    const before = view.data;
    const data = await readChatMetrics(view.threadId,false,before.turnOffset || 0,before.detailRevision);
    if (metricsView !== view || context !== metricsContextGeneration || view.data !== before || priceVersion!==titlePriceGeneration) return;
    const body = document.getElementById('chat-metrics-dialog')?.querySelector('.metrics-body');
    const scroll = body?.scrollTop;
    view.data = data;
    view.priceVersion = priceVersion;
    renderChatMetricsDialog();
    const next = document.getElementById('chat-metrics-dialog')?.querySelector('.metrics-body');
    if (next && scroll != null) next.scrollTop = scroll;
    await Promise.allSettled([...view.agentStats].map(async ([id, previous]) => {
      const data = await readChatMetrics(id,false,0,null,true);
      if (metricsView===view && context===metricsContextGeneration && view.agentStats.get(id)===previous) {
        view.agentStats.set(id,{data});
      }
    }));
    renderMetricsAgents(view);
  };
  try { await refresh(); } catch { /* Keep the last valid details if the source is no longer available. */ }
}
function renderChatMetricsDialog() {
  const dialog = document.getElementById('chat-metrics-dialog');
  if (!metricsView || !dialog) return;
  dialog.setAttribute('aria-label', t('对话详情'));
  dialog.innerHTML = metricsView.data ? chatMetricsMarkup(metricsView.data,metricsView.scope,Boolean(metricsView.parents.length)) : ui`${metricsHeader(Boolean(metricsView.parents.length))}<div class="metrics-body">${esc(metricsView.error || t('正在读取统计…'))}${metricsView.parents.length ? ui`<button class="text-button" data-metrics-action="back">${t('返回上层')}</button>` : ''}</div>`;
}
async function openChatMetrics(threadId, child = false) {
  if (nativeInvoke && !isMetricsWindow) {
    try { await nativeInvoke('open_chat_metrics_window', {threadId}); }
    catch (error) { showToast(t('无法读取对话统计'), String(error), 'error'); }
    return;
  }
  const parents = child && metricsView ? [...metricsView.parents,{...metricsView,parents:undefined}] : [];
  const request = ++metricsDetailRequest;
  const priceVersion = titlePriceGeneration;
  metricsView = {threadId,scope:'',parents,data:null,error:'',agentStats:new Map()};
  renderChatMetricsDialog();
  const dialog = document.getElementById('chat-metrics-dialog');
  if (!dialog.open) {
    if (isMetricsWindow) dialog.show();
    else dialog.showModal();
  }
  try {
    const data = await readChatMetrics(threadId);
    if (request !== metricsDetailRequest || metricsView?.threadId !== threadId) return;
    metricsView.data = data;
    metricsView.priceVersion = priceVersion;
    data.lastActivityAt=Math.max(data.lastActivityAt||0,metricsView.lastActivityAt||0)||null;
    renderChatMetricsDialog();
    metricsView.agentsLoading = loadMetricsAgents(metricsView);
    if (priceVersion!==titlePriceGeneration) void updateMetricsPrices();
  } catch(error) {
    if (request !== metricsDetailRequest || metricsView?.threadId !== threadId) return;
    metricsView.error = t('无法读取对话统计') + ': ' + String(error);
    renderChatMetricsDialog();
  }
}
function closeChatMetrics() {
  ++metricsDetailRequest;
  metricsView = null;
  document.getElementById('chat-metrics-dialog')?.close();
  if (isMetricsWindow) void nativeWindow?.close();
}
function backChatMetrics() {
  if (!metricsView?.parents.length) return;
  ++metricsDetailRequest;
  const parents = [...metricsView.parents], parent = parents.pop();
  metricsView = {...parent,parents};
  renderChatMetricsDialog();
  metricsView.agentsLoading = loadMetricsAgents(metricsView);
  if(metricsView.priceVersion!==titlePriceGeneration)void updateMetricsPrices();
}
document.addEventListener('cancel', event => {
  if (event.target?.id === 'chat-metrics-dialog') closeChatMetrics();
});
document.addEventListener('change', event => {
  if (event.target.matches?.('[data-metrics-scope]') && metricsView?.data) {
    metricsView.scope = event.target.value;
    renderMetricsSelection();
  }
});
function fullLocalTime(at) {
  if (!Number.isFinite(at) || at <= 0) return t('未知');
  const date = new Date(at), pad = n => String(n).padStart(2,'0');
  return `${date.getFullYear()}-${pad(date.getMonth()+1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}
const completionTimeTip = (at,duration='') => `${fullLocalTime(at).slice(0,16)}${duration?` [${duration}]`:''}`;
function statusLocalTime(at) {
  if (!Number.isFinite(at) || at <= 0) return t('未知');
  const date = new Date(at), now = new Date(), pad = n => String(n).padStart(2, '0');
  const dateKey = value => `${value.getFullYear()}-${pad(value.getMonth()+1)}-${pad(value.getDate())}`;
  const yesterday = new Date(now); yesterday.setDate(now.getDate() - 1);
  const key = dateKey(date);
  const calendarDay = date.getFullYear() === now.getFullYear() ? key.slice(5) : key;
  const day = key === dateKey(now) ? (language() === 'zh' ? '今天' : 'Today') : key === dateKey(yesterday) ? (language() === 'zh' ? '昨天' : 'Yesterday') : calendarDay;
  return `${day} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}
function chatPhase(chat, metrics) {
  const terminal=['completed','failed','interrupted'].includes(chat.executionStatus);
  const generation=chat.generation?.turnId===chat.turnId?chat.generation:null;
  const phase=terminal?chat.executionStatus:chat.working?generation?.phase||'processing':'idle';
  const label=t(({waiting:'请求模型',thinking:'思考中',output:'输出中',tool:'工具中',user:'待你回答',completed:'完成',failed:'失败',interrupted:'中断',idle:'空闲'})[phase]||'处理中');
  if(phase==='completed')return {phase,label,text:`${label} [${t('共 ')}${metricTotalDuration(wholeTurnDuration(chat,metrics))}]`};
  const previous=t(({waiting:'请求模型',thinking:'思考',output:'输出',tool:'工具执行',user:'待你回答',processing:'处理中'})[generation?.previousPhase]||generation?.previousPhase||'');
  const text=previous&&metricValue(generation?.previousMs)?`${label} [${previous} ${metricDuration(generation.previousMs)}]`:label;
  return {phase,label,text};
}
function runningMetricsTipMarkup() {
  const {entries}=aggregateRequestSpeed([...chats,...speedAgents],chatMetrics);
  if (!entries.length) return '';
  const byId=new Map([...chats,...speedAgents].map(chat=>[chat.id,chat]));
  const speeds=new Map(entries.map(({chat,speed})=>[chat.id,speed]));
  const rows=new Map();
  for (const {chat} of entries) {
    for (let node=chat;node&&!rows.has(node.id);node=node.parentId && (byId.get(node.parentId)||{id:node.parentId})) {
      rows.set(node.id,node);
    }
  }
  const branches=new Map();
  for (const row of rows.values()) {
    const parent=rows.has(row.parentId)?row.parentId:null;
    if(!branches.has(parent))branches.set(parent,[]);
    branches.get(parent).push(row);
  }
  const seen=new Set();
  function line(row,depth) {
    if(seen.has(row.id))return '';
    seen.add(row.id);
    const name=esc(row.title||t(row.parentId?'子代理':'未命名对话'));
    const speed=speeds.has(row.id)?metricSpeed(speeds.get(row.id)):'';
    return `<span class="running-metrics-title"${depth?` style="padding-inline-start:${depth*12}px"`:''}>${name}</span><span class="running-metrics-speed">${speed}</span>`+
      (branches.get(row.id)||[]).map(child=>line(child,depth+1)).join('');
  }
  const roots=(branches.get(null)||[]).sort((a,b)=>(a.title||'').localeCompare(b.title||''));
  return roots.map(row=>line(row,0)).join('')+[...rows.values()].map(row=>line(row,0)).join('');
}
function runningMetricsText() {
  const total=aggregateRequestSpeed([...chats,...speedAgents],chatMetrics);
  return `Σ(${total.active-total.agents}${total.agents?'|'+total.agents:''}) ${metricValue(total.speed)?Math.round(total.speed)+' t/s':'—'}`;
}
function runningMetricsMarkup() {
  return `<span class="status-metrics-total" tabindex="0" aria-describedby="running-metrics-tip" aria-label="${esc(t('运行中对话总速度'))}">${runningMetricsText()}</span>`;
}
function statusChatMarkup() {
  return `<span class="status-chat-current">${statusChatCurrentMarkup()}</span>${runningMetricsMarkup()}`;
}
function statusPreviousTurnSpeed(chat, data) {
  if (!chat.working || ['completed','failed','interrupted'].includes(chat.executionStatus) || data?.threadId !== chat.id) return null;
  const current = data.turns?.find(turn => turn.turnId === chat.turnId);
  if (current) return current.previousTurnSpeed?.speed ?? null;
  const start = chat.executionStartedAt;
  if (!(start > 0) || !(data.asOf >= start)) return null;
  const latest = data.turns?.find(turn => turn.turnId === data.latestTurnId);
  if (latest?.observedEndAt > 0 && latest.observedEndAt < start) return latest.recentRequestSpeed ?? null;
  if (!chat.turnId && latest?.observedStartAt >= start && latest.previousTurnSpeed?.endedAt > 0 && latest.previousTurnSpeed.endedAt < start) {
    return latest.previousTurnSpeed.speed;
  }
  return null;
}
function statusChatCurrentData() {
  const chat = chats.find(item => item.id === state.selectedChatId);
  if (!chat) return null;
  const turnId=chat.turnId||'',data=chatMetrics.get(chat.id);
  const metrics=turnId?metricsScope(data,turnId):null;
  const latest=metrics?turnLatestRequest(data,turnId):null;
  const completed=chat.executionStatus==='completed';
  const duration=completed?metricTotalDuration(wholeTurnDuration(chat,metrics)):'';
  const phase=statusLocalTime(chat.sentAt)+(completed?'['+duration+']':'');
  const phaseTip=completionTimeTip(chat.sentAt,duration);
  const speed=currentRequestSpeed(chat,data);
  const fallback=speed===null?statusPreviousTurnSpeed(chat,data):null;
  const previousSpeed=metricValue(fallback);
  const displaySpeed=previousSpeed?fallback:speed;
  const tooltip=metricsTooltip(metrics,metrics?data:null,chat);
  return {id:chat.id,turnId,phase,phaseTip,tooltip,previousSpeed,label:t('对话详情'),values:metricsCompact({...latest,ttftMs:metrics?.ttftMs,firstVisibleMs:metrics?.firstVisibleMs},displaySpeed)};
}
function statusChatCurrentMarkup(view=statusChatCurrentData()) {
  return view?ui`<span class="status-duration" title="${esc(view.phaseTip)}">${esc(view.phase)}</span><button class="status-metrics" data-metrics-action="open" data-id="${esc(view.id)}" data-turn-id="${esc(view.turnId)}"${view.previousSpeed?' data-previous-speed="true"':''} aria-label="${esc(view.label)}"><span class="status-values" title="${esc(view.tooltip)}">${esc(view.values)}</span></button>`:'';
}
function syncMarkup() {
  if (!state.syncError) return '';
  const label = t('同步失败');
  return ui`<span class="sync-indicator error" title="${esc(label + '\n' + t('最近同步: ') + fullLocalTime(state.syncAt) + '\n' + state.syncError)}" aria-label="${label}">●</span>`;
}
function updateSyncStatus() {
  const element = document.querySelector('.status-sync');
  const markup = syncMarkup();
  if (element && element.innerHTML !== markup) element.innerHTML = markup;
}
function renderStatusbar() {
  return ui`<footer class="statusbar"><span class="status-sync">${syncMarkup()}</span><div class="status-chat">${statusChatMarkup()}</div><div class="status-quota-group"><div class="status-quota" role="button" tabindex="0" aria-label="${t('额度通知')}">${quotaMarkup()}</div><button type="button" class="status-quota-refresh" data-action="refresh-quota" title="${t('刷新额度')}" aria-label="${t('刷新额度')}"${quotaRefreshButtonBusy?' disabled aria-busy="true"':''}>${icon('refresh')}</button></div></footer><div id="running-metrics-tip" class="running-metrics-tip" role="tooltip">${runningMetricsTipMarkup()}</div>`;
}
let statusChatFramePending=false;
function queueStatusChatUpdate() {
  if(statusChatFramePending)return;
  statusChatFramePending=true;
  requestAnimationFrame(()=>{if(statusChatFramePending)updateStatusChat();});
}
function updateStatusChat(refreshTooltip=false) {
  statusChatFramePending=false;
  const element = document.querySelector('.status-chat');
  if (!element) return;
  const current=element.querySelector('.status-chat-current'),total=element.querySelector('.status-metrics-total');
  if(!current||!total)element.innerHTML=statusChatMarkup();
  else {
    const view=statusChatCurrentData(),button=current.querySelector?.('.status-metrics');
    if(view&&button?.dataset.id===view.id&&button.querySelector('.status-values')) {
      const duration=current.querySelector('.status-duration'),values=button.querySelector('.status-values');
      const speedSourceChanged=Boolean(button.dataset.previousSpeed)!==Boolean(view.previousSpeed);
      if((refreshTooltip||speedSourceChanged||button.dataset.turnId!==view.turnId||!values.matches(':hover'))&&values.title!==view.tooltip)values.title=view.tooltip;
      if(speedSourceChanged){if(view.previousSpeed)button.dataset.previousSpeed='true';else delete button.dataset.previousSpeed;}
      if(button.dataset.turnId!==view.turnId)button.dataset.turnId=view.turnId;
      if(view.label&&button.getAttribute('aria-label')!==view.label)button.setAttribute('aria-label',view.label);
      if(duration.textContent!==view.phase)duration.textContent=view.phase;
      if(values.textContent!==view.values)values.textContent=view.values;
    } else {
      const markup=statusChatCurrentMarkup(view);
      if(current.innerHTML!==markup)current.innerHTML=markup;
    }
    const label=runningMetricsText();
    if(total.textContent!==label)total.textContent=label;
  }
  const tip=document.getElementById('running-metrics-tip'),tipMarkup=runningMetricsTipMarkup();
  if(tip&&tip.innerHTML!==tipMarkup)tip.innerHTML=tipMarkup;
}
document.addEventListener('pointerover', event => {
  const title = event.target.closest('[data-chat-title-tip]');
  if (title !== hoveredTitle) {
    hoveredTitle = title;
    clearTimeout(titleTotalsTimer);
    titleTotalsTimer = 0;
    if (title) {
      const chat = chats.find(item=>item.id===title.dataset.chatTitleTip);
      if (chat) {
        updateChatTitleTips(chat);
        if (title.closest('.project-recent-list')) void refreshRecentTiers();
        titleTotalsTimer = setTimeout(()=>{
          titleTotalsTimer = 0;
          const current = chats.find(item=>item.id===hoveredTitleId());
          if (current) void refreshChatTitleTotals(current);
        },150);
      }
    }
  }
  const row = event.target.closest('[data-chat]');
  const next = row?.dataset.chat || '';
  const values=event.target.closest('.status-values');
  const refresh=Boolean(values&&!values.contains(event.relatedTarget));
  if(next!==hoveredChatId||refresh){hoveredChatId=next;updateStatusChat(refresh);}
});
document.addEventListener('pointerout', event => {
  const title = event.target.closest('[data-chat-title-tip]');
  if (title && title===hoveredTitle && !title.contains(event.relatedTarget)) {
    hoveredTitle = null;
    clearTimeout(titleTotalsTimer);
    titleTotalsTimer = 0;
  }
  const metrics=event.target.closest('.status-metrics');
  if(metrics&&!metrics.contains(event.relatedTarget))updateStatusChat();
  const row = event.target.closest('[data-chat]');
  if (row && !row.contains(event.relatedTarget) && row.isConnected !== false) {
    const next=event.relatedTarget?.closest?.('[data-chat]')?.dataset.chat||'';
    if(next!==hoveredChatId){hoveredChatId=next;updateStatusChat();}
  }
});
document.addEventListener('focusin', event => {
  focusRevision++;
  const row = event.target.closest('[data-chat]');
  if (row&&hoveredChatId!==row.dataset.chat) { hoveredChatId = row.dataset.chat; updateStatusChat(); }
});
document.addEventListener('focusout',event=>{if(event.target.closest('.status-metrics'))updateStatusChat();});
const conversationPages = new Map();
let previewChatId = '';
let previewRefreshPending = false;
function hideConversationPreview(reason = 'unknown') {
  previewLog('preview-hide', {id: previewChatId, previewWindow: isPreviewWindow, reason});
  previewChatId = '';
  previewRefreshPending = false;
  const preview = document.getElementById('chat-preview');
  if (preview) preview.hidden = true;
  if (isPreviewWindow) {
    pendingActivityIds.clear();
    pendingHistoryIds.clear();
  }
  syncLiveTimers();
  if (isPreviewWindow) {
    void nativeWindow?.hide?.();
  } else if (PreviewWebviewWindow) {
    void PreviewWebviewWindow.getByLabel(PREVIEW_WINDOW_LABEL).then(previewWindow => previewWindow?.hide()).catch(() => {});
  }
}
async function openConversationPreviewWindow(id) {
  if (!nativeInvoke) {
    previewChatId = id;
    await queueConversationPage(id);
    return;
  }
  try {
    await nativeInvoke('open_conversation_preview_window', {threadId:id});
  } catch (error) {
    showToast(t('无法打开预览'), String(error), 'error');
  }
}
async function showConversationPreview(id, explicit = false) {
  if (!explicit && !state.previewEnabled && !isPreviewWindow) return;
  previewLog('preview-open-request', {id, previewWindow: isPreviewWindow, pinned: state.previewPinned});
  if (!isPreviewWindow) {
    previewChatId = id;
    await openConversationPreviewWindow(id);
    return;
  }
  if (previewChatId === id) return;
  previewChatId = id;
  queueSourceRefresh({threads:[id]});
  syncLiveTimers();
  await queueConversationPage(id);
}
function previewGroups(items, start = 0) {
  const groups = [];
  for (let i=start; i<items.length; i++) {
    const item=items[i];
    if (item.kind==='user') groups.push({key:item.offset,start:i,title:item.text || item.attachments?.map(a=>a.name).join('、') || t('用户对话'),items:[]});
    groups.at(-1)?.items.push(item);
  }
  return groups;
}
function previewRow(group,current) {
  return `<details class="preview-question" data-preview-key="row-${group.key}"${current?' data-current-user="true"':''}><summary>${icon('chevron-right')}<span class="preview-question-title">${esc(group.title)}</span></summary><div class="preview-thread"></div></details>`;
}
function previewThread(group) {
  let blocks=[],ai=[];
  const flush=()=>{if(ai.length){blocks.push(`<article class="preview-message assistant"><strong>AI</strong>${ai.join('')}</article>`);ai=[];}};
  for(const item of group.items) {
    const text=item.text ? `<div class="conversation-message">${esc(item.text)}</div>` : '';
    if(item.kind==='process'){ai.push(`<div class="preview-event">${icon('refresh')}${esc(item.text)}</div>`);continue;}
    if(item.kind==='assistant'){ai.push(text);continue;}
    flush();
    let content='', pos=0;
    // Images share the first position in upload order. File links keep their text offsets.
    const files=(item.attachments || [])
      .map((file,index)=>({file,index,position:file.image ? -1 : file.at || 0}))
      .sort((a,b)=>a.position-b.position);
    for(const {file,index,position} of files) {
      const at=Math.max(0,Math.min(item.text.length,position));
      if(at>pos)content+=`<div class="conversation-message">${esc(item.text.slice(pos,at))}</div>`;
      content+=`<button type="button" class="preview-attachment" data-action="preview-attachment" data-offset="${item.offset}" data-index="${index}"${file.image?' data-image':''}>${file.image?`<img alt="${esc(file.name)}">`:esc(file.name)}</button>`;
      pos=at;
    }
    if(pos<item.text.length) content+=`<div class="conversation-message">${esc(item.text.slice(pos))}</div>`;
    blocks.push(`<article class="preview-message ${item.kind==='user'?'user':'interruption'}"><strong>${t(item.kind==='user'?'用户':'用户补充')}</strong>${content}</article>`);
  }
  flush();
  return blocks.join('');
}
function previewAttachmentArgs(button,open) {
  return {threadId:previewChatId,offset:Number(button.dataset.offset),index:Number(button.dataset.index),open};
}
function fillPreviewRow(row, group, page) {
  const thread=row.querySelector('.preview-thread');
  thread.innerHTML=previewThread(group);
  for(const button of thread.querySelectorAll('[data-image]')){
    const args=previewAttachmentArgs(button,false), key=args.offset+':'+args.index;
    let request=page.images.get(key);
    if(!request){request=nativeInvoke('preview_attachment',args);page.images.set(key,request);}
    request.then(src=>{const img=button.querySelector('img');if(img)img.src=src;}).catch(error=>{
      page.images.delete(key);button.disabled=true;button.textContent=button.querySelector('img')?.alt+' · '+String(error);
    });
  }
}
document.addEventListener('toggle',event=>{
  const row=event.target;
  if(!row.matches?.('.preview-question') || !row.open) return;
  const page=conversationPages.get(previewChatId);
  const group=page?.groups.find(g=>'row-'+g.key===row.dataset.previewKey);
  if(group && !row.querySelector('.preview-thread').childElementCount)fillPreviewRow(row,group,page);
},true);
function togglePreviewDetails() {
  const rows=[...document.querySelectorAll('#chat-preview .preview-question')], open=rows.some(row=>!row.open);
  rows.forEach(row=>{row.open=open;});
}
function showPreviewImage(img) {
  if(!img?.src)return;
  const dialog=document.createElement('dialog');
  dialog.className='preview-image-viewer';
  dialog.innerHTML=`<button type="button" aria-label="${t('关闭')}">${icon('x')}</button>`;
  dialog.append(img.cloneNode());document.body.append(dialog);
  dialog.addEventListener('click',()=>dialog.close());
  dialog.addEventListener('close',()=>dialog.remove(),{once:true});
  dialog.showModal();
}
function renderConversationPreview(_anchor=false,position='',bodyOnly=false) {
  const preview=document.getElementById('chat-preview'), page=conversationPages.get(previewChatId);
  if(!preview || !page)return;
  let body=preview.querySelector('.conversation-scroll');
  const same=body && body.dataset.chatId===previewChatId && !preview.hidden;
  const chat=chats.find(c=>c.id===previewChatId),project=byProject(chat?.projectId);
  if(!same || !bodyOnly){
    if(!same || !body){
      preview.innerHTML=`<header class="conversation-preview-head"${isPreviewWindow?' data-window-drag':''}>${projectStateIcon(project||{synthetic:true})}<strong>${esc(projectLabel(project))}</strong>${icon('chat')}<span>${esc(chat?.title||previewChatId)}</span><span class="toolbar-spacer"></span><button class="icon-button" data-action="toggle-preview-details" title="${t('展开／收拢大纲')}" aria-label="${t('展开／收拢大纲')}">${icon('chevrons-down')}</button><button class="icon-button" data-action="toggle-conversation-preview-pin" title="${t('预览窗口置顶')}" aria-label="${t('预览窗口置顶')}">${icon('pin')}</button><button class="icon-button" data-action="close-conversation-preview" aria-label="${t('关闭')}">${icon('x')}</button></header><div class="conversation-scroll"></div>`;
      body=preview.querySelector('.conversation-scroll');body.dataset.chatId=previewChatId;
    }
    const pin=preview.querySelector('[data-action="toggle-conversation-preview-pin"]');
    pin.classList.toggle('active',state.previewPinned);pin.setAttribute('aria-pressed',String(state.previewPinned));
  }
  preview.hidden=false;
  if(!page.groups?.length){
    body.innerHTML=`<div class="conversation-empty">${esc(page.error||t(page.loading?'正在读取对话…':'暂无可预览内容'))}</div>`;return;
  }
  body.querySelector('.conversation-empty')?.remove();
  const groups=page.groups, start=same?Math.min(page.dirty??groups.length,body.children.length):0;
  const oldTop=body.scrollTop, follow=position==='bottom' && !body.querySelector('details[open]');
  for(let i=start;i<groups.length;i++){
    const g=groups[i],existing=body.children[i],key='row-'+g.key;
    if(existing?.dataset.previewKey===key){
      existing.querySelector('.preview-question-title').textContent=g.title;
      if(existing.open)fillPreviewRow(existing,g,page);
      else existing.querySelector('.preview-thread').replaceChildren();
    }else{
      while(body.children.length>i)body.lastElementChild.remove();
      body.insertAdjacentHTML('beforeend',previewRow(g,i===groups.length-1));
    }
  }
  while(body.children.length>groups.length)body.lastElementChild.remove();
  body.querySelector('[data-current-user]')?.removeAttribute('data-current-user');
  body.lastElementChild.setAttribute('data-current-user','true');
  page.dirty=groups.length;
  body.scrollTop=follow?body.scrollHeight:oldTop;
}
const conversationLoadQueues=new Map();
async function queueConversationPage(id) {
  if(conversationLoadQueues.has(id)){conversationLoadQueues.set(id,true);return;}
  conversationLoadQueues.set(id,false);
  try{
    do{
      conversationLoadQueues.set(id,false);
      let page=conversationPages.get(id);
      if(!page){
        page={items:[],groups:[],images:new Map(),revision:null,loading:true};
        conversationPages.clear();conversationPages.set(id,page);
        renderConversationPreview();
      }
      const update=await nativeInvoke('get_chat_preview',{threadId:id,revision:page.revision});
      if(id!==previewChatId || conversationPages.get(id)!==page)continue;
      const initial=page.revision==null;
      if(page.revision===update.revision)continue;
      const hadError=Boolean(page.error);
      page.loading=false;page.error='';page.revision=update.revision;
      let at=update.from, skip=0;
      while(skip<update.items.length && at<page.items.length && JSON.stringify(page.items[at])===JSON.stringify(update.items[skip])){at++;skip++;}
      if(!initial && !hadError && at===page.items.length && skip===update.items.length)continue;
      const body=document.querySelector('#chat-preview .conversation-scroll');
      const follow=initial || !body || body.scrollHeight-body.clientHeight-body.scrollTop<2;
      const newQuestion=at===page.items.length && update.items[skip]?.kind==='user';
      page.items.length=at;
      for(let i=skip;i<update.items.length;i++)page.items.push(update.items[i]);
      let dirty=newQuestion?page.groups.length:page.groups.findLastIndex(g=>g.start<=at);
      if(dirty<0)dirty=0;
      const start=page.groups[dirty]?.start??(newQuestion?at:0);
      page.groups.length=dirty;
      for(const g of previewGroups(page.items,start))page.groups.push(g);
      page.dirty=dirty;
      renderConversationPreview(false,follow?'bottom':'position',true);
    }while(conversationLoadQueues.get(id) && previewChatId===id);
  }catch(error){
    const page=conversationPages.get(id);
    if(page && previewChatId===id){page.loading=false;page.error=String(error);renderConversationPreview(false,'position',true);}
  }finally{conversationLoadQueues.delete(id);}
}
function refreshConversationPreview() {
  const preview = document.getElementById('chat-preview');
  const selection = window.getSelection?.();
  const selectionBlocked = Boolean(selection && !selection.isCollapsed && preview?.contains(selection.anchorNode));
  if (!previewChatId || !preview || preview.hidden || selectionBlocked) {
    if (previewChatId && selectionBlocked) previewRefreshPending = true;
    if (previewChatId) previewLog('refresh-skip', {id: previewChatId, missingPreview: !preview, hidden: preview?.hidden, selectionBlocked});
    return;
  }
  previewRefreshPending = false;
  void queueConversationPage(previewChatId);
}
document.addEventListener('selectionchange', () => {
  if (previewRefreshPending && window.getSelection?.()?.isCollapsed) refreshConversationPreview();
});
document.addEventListener('wheel', event => {
  if (!isPreviewWindow) return;
  previewLog('event-wheel', {target: previewEventTarget(event.target), deltaY: event.deltaY, deltaX: event.deltaX, x: event.clientX, y: event.clientY, defaultPrevented: event.defaultPrevented});
}, {capture: true, passive: true});
let recentTierScrollFrame=0;
document.addEventListener('scroll', event => {
  if(isPreviewWindow && event.target.matches?.('.conversation-scroll'))previewLog('scroll',{id:previewChatId,top:event.target.scrollTop});
  const recent=event.target.closest?.('.project-recent-list');
  if((recent||event.target.closest?.('.project-structure,.project-chat-structure,.project-archive-panel,.main-search-results'))&&!recentTierScrollFrame)recentTierScrollFrame=requestAnimationFrame(()=>{recentTierScrollFrame=0;void refreshRecentTiers();void refreshVisibleChatModels();});
},true);
const disabledLink = () => ui`<button class="icon-button state-control" disabled aria-pressed="false" title="联动暂不可用" aria-label="联动暂不可用">${icon('link-off')}</button>`;
document.addEventListener('focusout', event => {
  if (event.target.closest('[data-chat]') && event.target.isConnected !== false) { hoveredChatId = ''; updateStatusChat(); }
});

function settingsChoice(action, selected, label, valueAttr = '', value = '') {
  return ui`<button type="button" class="settings-choice ${selected ? 'active' : ''}" data-action="${action}" ${valueAttr?`${valueAttr}="${esc(value)}"`:''} aria-pressed="${Boolean(selected)}">${label}</button>`;
}
function settingsToggleRow(action, selected, label, buttonLabel) {
  return ui`<div class="settings-row settings-row-wrap"><span id="${action}-label">${label}</span><div class="settings-choices" role="group" aria-labelledby="${action}-label">${settingsChoice(action,selected,buttonLabel)}</div></div>`;
}
function fontStep(key, label, value, description) {
  const bold = key === 'row' ? settingsChoice('toggle-font-row-bold',state.fontRowBold,t('加粗')) : '';
  return ui`<div class="font-step"><span class="font-step-label"><span>${label}</span><small class="font-step-description">${description}</small></span>${bold}<button class="icon-button" data-action="nudge-font" data-font="${key}" data-delta="${-FONT_STEP}" title="${t('减小字号')}" aria-label="${t('减小字号')} ${label}">−</button><span class="font-step-value"><span data-font-value="${key}">${formatFont(value)}</span> px</span><button class="icon-button" data-action="nudge-font" data-font="${key}" data-delta="${FONT_STEP}" title="${t('增大字号')}" aria-label="${t('增大字号')} ${label}">+</button></div>`;
}
function renderSettingsPane() {
  return ui`<aside class="workspace-pane settings-workspace" aria-label="${t('设置')}">
    <div class="folder-view-label">${icon('settings')}<strong>${t('设置')}</strong><span class="toolbar-spacer"></span><button class="icon-button" data-action="close-settings" title="${t('关闭')}" aria-label="${t('关闭')}">${icon('x')}</button></div>
    <div class="scroll settings-body">
      <section class="settings-section"><h2>${t('外观')}</h2>
        <div class="settings-row"><span>${t('语言')}</span><div class="settings-choices">${settingsChoice('set-language',language()==='zh','中文','data-language','zh')}${settingsChoice('set-language',language()==='en','EN','data-language','en')}</div></div>
        <div class="settings-row"><span>${t('亮色 / 暗色')}</span><div class="settings-choices">${settingsChoice('set-theme',state.theme==='light',t('亮色'),'data-theme','light')}${settingsChoice('set-theme',state.theme==='dark',t('暗色'),'data-theme','dark')}${settingsChoice('set-theme',state.theme==='system',t('跟随系统'),'data-theme','system')}</div></div>
        <div class="settings-fonts">${fontStep('pane',t('栏目标题字号'),state.fontPane,t('Projects、Chats 等栏目标题'))}${fontStep('row',t('列表文字字号'),state.fontRow,t('文件夹名、项目名、对话标题及日期时间'))}</div>
      </section>
      <section class="settings-section"><h2>${t('窗口')}</h2>
        <div class="settings-row settings-row-wrap"><span>${t('窗口层级')}</span><div class="settings-choices">${settingsChoice('set-window-mode',state.windowMode==='normal',t('普通'),'data-window-mode','normal')}${settingsChoice('set-window-mode',state.windowMode==='codex',t('随 Codex 显示'),'data-window-mode','codex')}${settingsChoice('set-window-mode',state.windowMode==='global',t('全局置顶'),'data-window-mode','global')}</div></div>
        <p class="settings-note">${t('关闭窗口会最小化到托盘；激活 Codex 时自动显示。')}</p>
      </section>
      <section class="settings-section"><h2>${t('诊断')}</h2>
        <div class="settings-row settings-row-wrap"><span>${t('日志级别')}</span><div class="settings-choices">${settingsChoice('set-log-level',state.logLevel==='error',t('错误'),'data-log-level','error')}${settingsChoice('set-log-level',state.logLevel==='warn',t('警告'),'data-log-level','warn')}${settingsChoice('set-log-level',state.logLevel==='info',t('信息'),'data-log-level','info')}${settingsChoice('set-log-level',state.logLevel==='debug',t('调试'),'data-log-level','debug')}</div></div>
        <p class="settings-note">${t('日志文件位于本机 CodexChatPane 数据目录；Debug 会记录窗口事件与状态细节。')}</p>
        <div class="settings-row"><span>${t('调试端口')}</span><input class="settings-choice" style="width:8em" type="number" min="0" max="65535" step="1" data-input="remote-debugging-port" value="${state.remoteDebuggingPort}" aria-label="${t('调试端口')}"></div>
        <p class="settings-note">${t('0 表示关闭；仅允许本机连接。修改后可立即重启，或下次启动时生效。')}</p>
      </section>
      <section class="settings-section"><h2>Codex</h2>
        ${settingsToggleRow('toggle-conversation-preview',state.previewEnabled,t('对话预览'),t('开启'))}
        ${settingsToggleRow('toggle-codex-mcp',codexMcpEnabled,t('Codex MCP 操作'),t('开启'))}
        <p class="settings-note">${t('通过 Codex 桌面版内部 MCP 修改对话名称、Pin、归档和项目归属，以及删除对话。该接口未公开，Codex 更新后可能暂时失效。')}</p>
      </section>
      <section class="settings-section"><h2>${t('额度')}</h2>
        <div class="settings-row"><label for="quota-refresh-minutes">${t('额度更新间隔')}</label><input id="quota-refresh-minutes" class="settings-choice quota-refresh-setting" type="number" min="1" max="10" step="1" data-input="quota-refresh-minutes" value="${state.quotaRefreshMinutes}" aria-label="${t('额度更新间隔')}"><span>${t('分钟')}</span></div>
      </section>
      <section class="settings-section"><h2>${t('工具配置')}</h2>
        <div class="settings-row"><span>${t('配置')}</span><div class="settings-choices"><button type="button" class="settings-choice" data-action="import-config">${t('导入')}</button><button type="button" class="settings-choice" data-action="export-config">${t('导出')}</button></div></div>
        ${nativeInvoke?ui`<div class="settings-row"><span>${t('数据库')}</span><div class="settings-choices"><button type="button" class="settings-choice" data-action="import-data">${t('导入')}</button><button type="button" class="settings-choice" data-action="export-data">${t('导出')}</button></div></div>`:''}
      </section>
    </div>
  </aside>`;
}
function renderTitlebar() {
  const modeLabel = {normal:t('普通窗口'),codex:t('随 Codex 显示'),global:t('全局置顶')}[state.windowMode];
  const modeIcon = {normal:'pin-off',codex:'pane',global:'pin'}[state.windowMode];
  const radar=radarView?.triggerMarkup()||'';
  return ui`<header class="window-titlebar" data-window-drag><button type="button" class="icon-button app-menu-button" data-action="app-menu" title="${t('应用菜单')}" aria-label="${t('应用菜单')}" aria-haspopup="menu" aria-expanded="false">${icon('pane')}</button><span class="window-name" title="CodexChatPane v${esc(appVersion)}">ChatPane</span><span class="window-controls-separator" aria-hidden="true"></span>
    <button class="icon-button ${state.allChatsOpen?'active':''}" data-action="toggle-all-chats" title="${t(state.allChatsOpen?'返回原视图':'所有对话')}" aria-label="${t(state.allChatsOpen?'返回原视图':'所有对话')}" aria-pressed="${state.allChatsOpen}">${icon('list')}</button><button class="icon-button ${state.mainSearchOpen?'active':''}" data-action="toggle-main-search" title="${t('搜索')}" aria-label="${t('搜索')}" aria-pressed="${state.mainSearchOpen}">${icon('search')}</button><span class="window-drag"></span>
    <div class="window-actions"><span class="chat-history-controls">${historyButton(-1)}${historyButton(1)}</span><span class="window-controls-separator" aria-hidden="true"></span>${radar}${radar?'<span class="window-controls-separator" aria-hidden="true"></span>':''}<button class="icon-button window-mode-button ${state.windowMode !== 'normal' ? 'active' : ''}" data-action="toggle-window-pin" data-tip="${modeLabel}" aria-label="${modeLabel}" aria-pressed="${state.windowMode !== 'normal'}">${icon(modeIcon)}</button><button class="icon-button window-control" data-window-action="minimize" title="${t('最小化到托盘')}" aria-label="${t('最小化到托盘')}">${icon('window-minimize')}</button></div></header>`;
}

function historyTarget(direction) {
  const history=chatNavigation.snapshot(),id=direction<0?history.back:history.forward;
  const label=direction<0?t('后退'):t('前进');
  return {disabled:history.busy||!id,title:id?(direction<0?t('后退到：'):t('前进到：'))+(chats.find(chat=>chat.id===id)?.title||id):label};
}
function historyButton(direction) {
  const target=historyTarget(direction);
  return `<button type="button" class="icon-button chat-history-button" data-action="history-${direction<0?'back':'forward'}" title="${esc(target.title)}" aria-label="${esc(target.title)}" ${target.disabled?'disabled':''}>${icon(direction<0?'chevron-left':'chevron-right')}</button>`;
}
function updateHistoryControls() {
  for(const direction of [-1,1]) {
    const button=document.querySelector(`[data-action="history-${direction<0?'back':'forward'}"]`);
    if(!button)continue;
    const target=historyTarget(direction);button.disabled=target.disabled;button.title=target.title;button.setAttribute('aria-label',target.title);
  }
}

async function syncWindowState() {
  if (!nativeWindow) return;
  state.windowMaximized = await nativeWindow.isMaximized();
  document.documentElement.style.setProperty('--window-radius',state.windowMaximized?'0px':'8px');
  const button = document.querySelector('[data-window-action="toggleMaximize"]');
  if (button) {
    button.innerHTML = icon(state.windowMaximized ? "window-restore" : "window-maximize");
    button.title = state.windowMaximized ? t("还原") : t("最大化");
    button.setAttribute("aria-label", button.title);
  }
}

async function windowGeometry() {
  const sizeMethod = nativeWindow?.innerSize || nativeWindow?.outerSize;
  if (!sizeMethod) return null;
  const [size, position, scale] = await Promise.all([
    sizeMethod.call(nativeWindow),
    nativeWindow.outerPosition?.() || null,
    nativeWindow.scaleFactor?.() || 1
  ]);
  const factor = Number.isFinite(scale) && scale > 0 ? scale : 1;
  if (!size || !Number.isFinite(size.width) || !Number.isFinite(size.height)) return null;
  return {
    x: finiteNumber(position?.x),
    y: finiteNumber(position?.y),
    width: size.width / factor,
    height: size.height / factor,
    physicalWidth: size.width,
    physicalHeight: size.height
  };
}
function validWindowGeometry(geometry) {
  return geometry && Number.isFinite(geometry.width) && Number.isFinite(geometry.height)
    && geometry.width >= WINDOW_WIDTH_MIN && geometry.width <= WINDOW_WIDTH_MAX
    && geometry.height >= WINDOW_HEIGHT_MIN && geometry.height <= WINDOW_HEIGHT_MAX;
}
async function visibleWindowGeometry(geometry) {
  if (!Number.isFinite(geometry?.x) || !Number.isFinite(geometry?.y)) return true;
  const monitors = await window.__TAURI__?.window?.availableMonitors?.() || [];
  return monitors.some(({position, size, scaleFactor}) => {
    const width = geometry.physicalWidth ?? geometry.width * scaleFactor;
    const height = geometry.physicalHeight ?? geometry.height * scaleFactor;
    return geometry.x < position.x + size.width && geometry.x + width > position.x
      && geometry.y < position.y + size.height && geometry.y + height > position.y;
  });
}
let windowRestoreDone = false;
async function restoreWindowGeometry() {
  try {
    if (!nativeWindow || state.windowMaximized) return;
    let current = await windowGeometry();
    if (!current) return;
    const target = {
      x: finiteNumber(state.windowPhysicalX),
      y: finiteNumber(state.windowPhysicalY),
      width: clampWindowWidth(state.singlePaneWidth),
      height: finiteNumber(state.windowHeight) == null ? clampWindowHeight(current.height) : clampWindowHeight(state.windowHeight)
    };
    if (!validWindowGeometry(target)) return;
    const PhysicalPosition = window.__TAURI__?.dpi?.PhysicalPosition;
    if (PhysicalPosition && nativeWindow.setPosition && Number.isFinite(target.x) && Number.isFinite(target.y)
      && await visibleWindowGeometry(target)
      && (Math.abs((current.x ?? target.x) - target.x) > 1 || Math.abs((current.y ?? target.y) - target.y) > 1)) {
      await nativeWindow.setPosition(new PhysicalPosition(target.x, target.y));
      current = await windowGeometry() || current;
    }
    const LogicalSize = window.__TAURI__?.dpi?.LogicalSize;
    if (LogicalSize && nativeWindow.setSize
      && (Math.abs(current.width - target.width) > 1 || Math.abs(current.height - target.height) > 1)) {
      await nativeWindow.setSize(new LogicalSize(target.width, target.height));
    }
  } catch (error) {
    showToast(t('无法恢复窗口几何'), String(error), 'error');
  } finally {
    windowRestoreDone = true;
    rememberWindowGeometry();
  }
}
let rememberWindowTimer = 0;
function rememberWindowGeometry() {
  if (!windowRestoreDone) return;
  clearTimeout(rememberWindowTimer);
  rememberWindowTimer = setTimeout(async () => {
    try {
      if (state.windowMaximized) return;
      const geometry = await windowGeometry();
      if (!validWindowGeometry(geometry) || !await visibleWindowGeometry(geometry)) return;
      const width = clampWindowWidth(geometry.width), height = clampWindowHeight(geometry.height);
      const moved = Number.isFinite(geometry.x) && Number.isFinite(geometry.y)
        && (state.windowPhysicalX == null || state.windowPhysicalY == null
          || Math.abs(state.windowPhysicalX - geometry.x) >= 1 || Math.abs(state.windowPhysicalY - geometry.y) >= 1);
      const resized = Math.abs(width - state.singlePaneWidth) >= 1 || Math.abs(height - (state.windowHeight ?? height)) >= 1;
      if (!moved && !resized) return;
      if (Number.isFinite(geometry.x) && Number.isFinite(geometry.y)) {
        state.windowPhysicalX = geometry.x;
        state.windowPhysicalY = geometry.y;
      }
      state.singlePaneWidth = width;
      state.windowHeight = height;
      savePreferences();
      void saveToolConfig();
    } catch (error) { showToast(t('无法保存工具配置'), String(error), 'error'); }
  },120);
}

let changingWindowMode = false, sidebarAlignTimer = 0, sidebarAligning = false;
const shouldAlignSidebar = () => nativeInvoke&&!isAuxiliaryWindow&&!document.hidden&&state.windowMode==='codex'&&!changingWindowMode;
function syncSidebarAlignment() {
  if (!shouldAlignSidebar()) {
    clearTimeout(sidebarAlignTimer);
    sidebarAlignTimer=0;
    return;
  }
  if (!sidebarAligning&&!sidebarAlignTimer) void alignSidebar();
}
async function alignSidebar() {
  sidebarAligning=true;
  try {
    await nativeInvoke('align_chat_list',{minWidth:recentWindowMinimum??WINDOW_WIDTH_MIN});
  } catch {
    // Keep the last geometry while the list is hidden or cannot be identified.
  } finally {
    sidebarAligning=false;
    if(shouldAlignSidebar())sidebarAlignTimer=setTimeout(()=>{
      sidebarAlignTimer=0;
      syncSidebarAlignment();
    },1000);
  }
}
async function chooseWindowMode(mode) {
  const previous = state.windowMode;
  if (mode === previous || changingWindowMode || !['normal','codex','global'].includes(mode)) return;
  changingWindowMode = true;
  state.windowMode = mode;
  try {
    try {
      await nativeInvoke?.('set_window_mode', {mode});
    } catch (error) {
      state.windowMode = previous;
      showToast(t('无法修改窗口层级'),String(error),'error');
      render();
      return;
    }
    void saveToolConfig();
    render();
  } finally {
    changingWindowMode = false;
    syncSidebarAlignment();
  }
}

async function windowAction(action) {
  if (!nativeWindow || !["minimize", "toggleMaximize", "close", "startDragging"].includes(action)) return;
  try {
    if (action === "minimize" && nativeInvoke && !isAuxiliaryWindow) {
      await nativeInvoke("minimize_to_tray");
      return;
    }
    if (action === "close" && nativeInvoke && !isAuxiliaryWindow) {
      await nativeInvoke("request_close");
      return;
    }
    await nativeWindow[action]();
    if (action === "toggleMaximize") await syncWindowState();
  } catch (error) { showToast(t("窗口操作失败"), String(error), "error"); }
}

document.addEventListener("mousedown", event => {
  if (event.button !== 0 || !event.target.closest("[data-window-drag]") || event.target.closest("button, input, select, textarea, a")) return;
  event.preventDefault();
  void windowAction(event.detail === 2 && !isChatTreePickerWindow ? "toggleMaximize" : "startDragging");
});

let recentWindowSignature = '';
const lowerTitleKeywords = text => text.replace(/[A-Z]/g,letter=>letter.toLowerCase());
function matchTitleGlob(title, pattern) {
  let index=0,part=0,star=-1,retry=0;
  while(index<title.length){
    if(pattern[part]==='*'){star=part++;retry=index;}
    else if(pattern[part]==='?' || pattern[part]===title[index]){part++;index++;}
    else if(star>=0){part=star+1;index=++retry;}
    else return false;
  }
  while(pattern[part]==='*')part++;
  return part===pattern.length;
}
function recentEligibleChats(all = state.allChatsOpen) {
  if(all)return chats.filter(chat=>listChatVisible(chat)&&!effectiveReasons(chat).includes('已归档'));
  let rows=chats.filter(chat => listChatVisible(chat)&&!effectiveReasons(chat).length && !state.recentExcludedChatIds.has(chat.id));
  if(state.recentKeywordRules.length){
    const patterns=state.recentKeywordRules.map(({pattern,mode})=>[...lowerTitleKeywords(mode==='whole'?pattern:'*'+pattern+'*')]);
    rows=rows.filter(chat=>{
      const title=[...lowerTitleKeywords(chat.title||'')];
      return !patterns.some(pattern=>matchTitleGlob(title,pattern));
    });
  }
  return rows;
}
function chatWithinDays(chat,days,today) {
  if (!days) return true;
  if (!(chat.timelineAt>0)) return false;
  const day=localDayNumber(chat.timelineAt);
  if(Array.isArray(days))return day>=dateOrdinal(days[0])&&day<=dateOrdinal(days[1]);
  const age=today-day;
  return age>=0 && age<days;
}
function projectRecentBaseChats(all = state.allChatsOpen) {
  const rows=recentEligibleChats(all);
  const today=localDayNumber(Date.now());
  const included=new Set(rows.filter(chat=>!all&&state.recentIncludedChatIds.has(chat.id)||chatWithinDays(chat,projectRecentDays(chat.projectId,all),today)).map(chat=>chat.id));
  if(included.size===rows.length)return rows;
  if(included.size&&state.chatParents.size){
    // Date membership follows the real tree; exclusions still apply to every returned row.
    for(const root of chatForest(chats,state.chatParents).roots){
      const branch=[...visibleChatBranches([root],()=>false)];
      if(branch.some(({node})=>included.has(node.chat.id)))for(const {node} of branch)included.add(node.chat.id);
    }
  }
  return rows.filter(chat=>included.has(chat.id));
}
function pinnedRecentChats() {
  if(!state.showRecentPinned)return [];
  const today=localDayNumber(Date.now());
  const days=pinnedRecentDays();
  const rows=new Map(chats.filter(chat=>listChatVisible(chat)&&chat.codexPinned&&!effectiveReasons(chat).includes('已归档')&&chatWithinDays(chat,days,today)).map(chat=>[chat.id,chat]));
  const ordered=[];
  for (const id of state.recentPinnedChatOrder) {
    if(!rows.has(id))continue;
    ordered.push(rows.get(id));rows.delete(id);
  }
  return [...ordered,...rows.values()];
}
const recentRangeSignature = rows => JSON.stringify([rows.map(chat=>chat.id),pinnedRecentChats().map(chat=>chat.id)]);
function refreshRecentWindow() {
  if (isAuxiliaryWindow || document.hidden || sourceRefreshBlocked()) return;
  updateChatInputBars();
  const calendarChanged=syncCalendarDate();
  const rows = projectRecentBaseChats();
  if (calendarChanged || recentRangeSignature(rows) !== recentWindowSignature) render(true,calendarChanged?null:['.project-recent-panel',...(state.mainSearchOpen?['.main-search-results']:[])]);
}
function recentProjectOptions() {
  const ids = new Set(recentEligibleChats().map(chat => chat.projectId));
  return projectPickerOptions().filter(option => ids.has(option.value));
}
const recentProjectChecked = id => !state.recentExcludedProjectIds.includes(id);
const projectRecentScopeChats = (all = state.allChatsOpen) => projectRecentBaseChats(all).filter(chat=>recentProjectChecked(chat.projectId));
const recentReadHolds = new Map();
const recentStatusOrder = new Map();
const recentAttentionRank = chat => chat.waitingForInput ? 0 : chatErrorKey(chat)&&!chat.errorSeen ? 1 : chat.codexUnread===true ? 2 : chat.working ? 3 : 4;
const recentStateEvents = chat => [chat.waitingForInputAt,chatDiagnostic(chat)?.at||chat.errorAt,chat.attentionAt||chat.completedAt,chat.executionStartedAt,chat.openedAt];
const recentStateFallback = chat => Math.max(chat.timelineAt||0,chat.lastActivityAt||0,chat.createdAt||0,chat.lastInputAt||0);
function syncRecentStatusOrder(rows = chats) {
  const observedAt=Date.now();
  for(const chat of rows){
    const rank=recentAttentionRank(chat);
    let known=recentStatusOrder.get(chat.id);
    const provisional=chat.activitySynced===false;
    // An incomplete startup row must not freeze its eventual status timestamp.
    if(known&&!known.provisional&&provisional)continue;
    const events=recentStateEvents(chat),eventAt=events[rank],activityAt=recentStateFallback(chat);
    const restarted=rank===3&&chat.turnId&&known?.turnId&&chat.turnId!==known.turnId&&eventAt>known.order;
    if(known&&rank===4&&recentReadHolds.has(chat.id)){
      known.rank=rank;known.deferredRead=true;
    }else if(!known||known.rank!==rank||known.deferredRead||known.provisional&&!provisional||restarted){
      let order=eventAt||activityAt;
      // An event already visible below a higher rank is not a new entry into this tier.
      if(known&&!known.provisional&&!provisional&&known.rank!==rank&&(!eventAt||eventAt<=known.events[rank])){
        order=activityAt>known.activityAt?activityAt:observedAt;
      }
      if(known?.deferredRead&&rank===4){
        order=Math.max(observedAt,order);
        for(const entry of recentStatusOrder.values())if(entry.rank===4&&!entry.deferredRead)order=Math.max(order,entry.order+1);
      }
      known={rank,order,provisional,turnId:chat.turnId};
      recentStatusOrder.set(chat.id,known);
    }
    known.events=events;known.activityAt=activityAt;
  }
}
let recentReadViewKey = '';
function recentViewKey() {
  const {chatDays,recentProjectDays}=recentDateSettings();
  return JSON.stringify([state.allChatsOpen,state.recentStatus,state.recentQuery,state.recentExcludedProjectIds,chatDays,recentProjectDays,state.recentChatSort,state.recentProjectSort,['groups','blocks'].includes(state.recentProjectMode)]);
}
function syncRecentReadHolds(rows) {
  const key=recentViewKey();
  if(key!==recentReadViewKey){recentReadHolds.clear();recentReadViewKey=key;}
  const eligible=new Map(rows.map(chat=>[chat.id,chat]));
  for(const [id,hold] of recentReadHolds){
    const chat=eligible.get(id);
    if(id!==recentSelectedId() || !chat || chat.projectId!==hold.chat.projectId || chat.turnId && hold.chat.turnId && chat.turnId!==hold.chat.turnId || ![2,4].includes(recentAttentionRank(chat)) || hold.read&&recentAttentionRank(chat)!==4)recentReadHolds.delete(id);
    else if(recentAttentionRank(chat)===4)hold.read=true;
  }
}
function rememberRecentRead(chat) {
  if(chat.id!==recentSelectedId()||state.recentChatSort==='custom'||!recentStatusView.ids.includes(chat.id)||recentAttentionRank(chat)!==2||recentReadHolds.has(chat.id))return null;
  const hold={chat:{...chat},read:false};recentReadHolds.set(chat.id,hold);return hold;
}
const recentSortChat = chat => recentReadHolds.get(chat.id)?.read&&recentAttentionRank(chat)===4 ? recentReadHolds.get(chat.id).chat : chat;
function recentStatusCompare(a,b) {
  const left=recentSortChat(a),right=recentSortChat(b),rank=recentAttentionRank(left);
  return rank-recentAttentionRank(right)||(recentStatusOrder.get(b.id)?.order||0)-(recentStatusOrder.get(a.id)?.order||0)||a.id.localeCompare(b.id);
}
function keepMatchingChatTrees(rows, matchedIds) {
  const shown=new Set(matchedIds);
  if(shown.size&&state.chatParents.size){
    for(const root of chatForest(rows,state.chatParents).roots){
      if(!root.children.length)continue;
      const branch=[...visibleChatBranches([root],()=>false)];
      if(branch.some(({node})=>shown.has(node.chat.id)))for(const {node} of branch)shown.add(node.chat.id);
    }
  }
  return rows.filter(chat=>shown.has(chat.id));
}
function projectRecentChats() {
  let rows = projectRecentScopeChats();
  const query = state.recentQuery.trim().toLocaleLowerCase();
  if (query) rows = rows.filter(chat => (chat.title || '').toLocaleLowerCase().includes(query));
  if (state.recentStarOnly) rows=keepMatchingChatTrees(rows,rows.filter(chatStarred).map(chat=>chat.id));
  syncRecentReadHolds(rows);
  syncRecentStatusOrder();
  const unique=[...new Map(rows.map(chat=>[chat.id,chat])).values()];
  return chatsByProject(unique);
}
const recentStatusOptions = [
  ['all', '全部', icon('list')],
  ['error', '出错', icon('alert')],
  ['waiting', '待回答', icon('question')],
  ['unread', '待查看', icon('dot')],
  ['working', '工作中', icon('dots')],
  ['read', '已读', icon('check')],
];
function recentStatusButtons(rows) {
  const counts = {all:rows.length, waiting:0, unread:0, working:0, error:0, read:0};
  for (const chat of rows) counts[chatRegion(chat)]++;
  const star = state.recentStarOnly;
  const starLabel = t('只显示有星标的对话组');
  const starButton = ui`<button type="button" class="icon-button${star ? ' active' : ''}" data-action="toggle-recent-star" aria-pressed="${star}" aria-label="${esc(starLabel)}" title="${esc(starLabel)}">${icon('star')}</button>`;
  return starButton + recentStatusOptions.map(([key,label,glyph]) => {
    const selected = key === state.recentStatus;
    return `<button type="button" class="icon-button${selected ? ' active' : ''}" data-action="filter-recent-status" data-status="${key}" aria-pressed="${selected}" aria-label="${t(label)} ${counts[key]}" title="${t(label)}">${glyph}<span class="recent-count">${counts[key]}</span></button>`;
  }).join('');
}
let recentStatusView = {key:'',ids:[]};
const recentCollapsedProjects = new Set();
let recentPinnedCollapsed = false;
let recentPinnedScrollTop = 0;
function recentVisibleChats(rows = projectRecentChats()) {
  const key = recentViewKey();
  const organized = ['groups','blocks'].includes(state.recentProjectMode);
  const sortKey = JSON.stringify([state.recentProjectSort,state.recentChatSort,organized]);
  const status=state.recentStatus;
  let visible=rows, matchedIds=[];
  if (status!=='all') {
    const retained=new Set(recentStatusView.key===key ? recentStatusView.matchedIds : []);
    matchedIds=rows.filter(chat=>chatRegion(chat)===status||retained.has(chat.id)).map(chat=>chat.id);
    visible=keepMatchingChatTrees(rows,matchedIds);
  }
  recentStatusView={key,sortKey,matchedIds,ids:visible.map(chat=>chat.id),projects:new Map(visible.map(chat=>[chat.id,chat.projectId]))};
  return visible;
}
function projectRecentListMarkup(rows = projectRecentChats()) {
  const visible = recentVisibleChats(rows);
  const pins=pinnedRecentChats();
  const open=!recentPinnedCollapsed;
  const hidePinned=t('隐藏动态区置顶区');
  const pinned=state.showRecentPinned?ui`<section class="recent-pinned-list" data-recent-pin-list><div class="recent-pin-header"><button type="button" class="recent-pin-heading" data-action="toggle-recent-pin-section" aria-expanded="${open}">${icon(open?'chevron-down':'chevron-right')}<span class="row-label"><span class="row-name">${language()==='en'?'Pinned':'置顶'}</span><span class="count">${pins.length}</span></span></button>${recentDaysButton('pinned')}<button type="button" class="icon-button recent-pin-close" data-action="toggle-recent-pinned" title="${hidePinned}" aria-label="${hidePinned}">${icon('x')}</button></div>${open&&pins.length?ui`<div class="scroll recent-pinned-items">${pins.map(chat=>globalChatRow(chat,true,true)).join('')}</div>`:''}</section>`:'';
  const divider=state.showRecentPinned&&visible.length?'<div class="dynamic-project-separator recent-pin-separator" role="separator"></div>':'';
  return ui`${pinned}${divider}<div class="scroll recent-regular-list">${visible.length?recentAreaRows(visible):ui`<div class="empty-state">${t('没有对话')}</div>`}</div>`;
}
function recentAreaRows(rows) {
  const renderRows = members => renderRecentChatBranches(members);
  if (['flat','hidden'].includes(state.recentProjectMode)) return renderRows(rows);
  const groups = new Map();
  for (const chat of rows) {
    if (!groups.has(chat.projectId)) groups.set(chat.projectId,[]);
    groups.get(chat.projectId).push(chat);
  }
  if (state.recentProjectMode === 'blocks') return [...groups].map(([id,members])=>ui`<div class="recent-project-block" data-recent-project-block="${esc(id)}">${renderRows(members)}</div>`).join('<div class="dynamic-project-separator" role="separator"></div>');
  return [...groups].map(([id,members])=>{
    const project=byProject(id),name=projectLabel(project),open=!recentCollapsedProjects.has(id),activity=activitySummary(members);
    const highlight=activity.error||activity.waiting||activity.unread||activity.working;
    const customDays=JSON.stringify(projectRecentDays(id))!==JSON.stringify(recentDateSettings().chatDays);
    return ui`<section class="recent-project-group" data-recent-project-group="${esc(id)}"><button type="button" class="recent-project-heading ${activity.className}${highlight?' has-status':''}" data-action="toggle-recent-project-group" data-id="${esc(id)}" data-recent-project="${esc(id)}" draggable="true" aria-expanded="${open}" title="${esc(activity.title)}">${treeArrow('project')}<span class="row-label"><span class="row-name">${esc(name)}</span><span class="count">${members.length}</span></span></button>${customDays?recentDaysButton('project',id):''}${projectActivityBadges(activity)}${newChatButton(false,project,'recent-project-new')}${open?renderRows(members):''}</section>`;
  }).join('');
}

function renderRecentChatBranches(rows) {
  const renderRow = (chat,branch) => globalChatRow(chat,true,false,branch);
  if (!state.chatParents.size) return rows.map(chat=>renderRow(chat)).join('');
  const {roots} = chatForest(rows,state.chatParents), view = 'recent';
  summarizeChatBranches(roots,state.recentChatSort === 'custom' ? null : compareRecentBranches);
  return renderChatBranches(roots,view,renderRow);
}

const compareRecentBranches = (a,b) => a.rank-b.rank || b.sequence-a.sequence || a.chat.id.localeCompare(b.chat.id);
const structureChatUpdatedAt = chat => Math.max(chat.timelineAt||0,chat.activityAt||0,chat.lastInputAt||0,chat.lastUserMessageAt||0,chat.turnEndedAt||0);
const compareStructureBranches = (a,b) => b.updatedAt-a.updatedAt || a.order-b.order;
function summarizeChatBranches(roots, compare = null, updatedAt = null) {
  const ordered = [...visibleChatBranches(roots,()=>false)];
  for (let i=ordered.length-1;i>=0;i--) {
    const {node} = ordered[i];
    const counts = {waiting:0,error:0,unread:0,working:0};
    let rank = recentAttentionRank(recentSortChat(node.chat)), sequence = recentStatusOrder.get(node.chat.id)?.order || 0;
    for (const child of node.children) {
      for (const state of Object.keys(counts)) counts[state]+=child.counts[state];
      if (child.rank<rank) {rank=child.rank;sequence=child.sequence;}
      else if (child.rank===rank) sequence=Math.max(sequence,child.sequence);
    }
    node.childCounts=counts;
    node.counts={...counts};
    const region=chatRegion(node.chat);
    if (Object.hasOwn(counts,region)) node.counts[region]++;
    node.rank=rank;
    node.sequence=sequence;
    if (updatedAt) node.updatedAt=node.children.reduce((latest,child)=>Math.max(latest,child.updatedAt),updatedAt(node.chat));
    if (compare && node.children.length>1) node.children.sort(compare);
  }
  if (compare) roots.sort(compare);
}

let recentHeaderObserver, recentWindowMinimum;
let measuredRecentHeader, recentMeasureKey='';
function syncRecentHeaderMeasure(header,relevant=true) {
  if(measuredRecentHeader!==header){recentHeaderObserver?.disconnect();measuredRecentHeader=header;recentMeasureKey='';recentHeaderObserver??=new ResizeObserver(([entry])=>syncRecentHeaderMeasure(entry.target));recentHeaderObserver.observe(header);}
  if(!relevant&&recentMeasureKey)return;
  const digits=[...header.querySelectorAll('.recent-status-filters > button[data-status]')].map(button=>Math.max(2,button.querySelector('.recent-count').textContent.length));
  const key=JSON.stringify([header.clientWidth,language(),state.fontRow,state.fontPane,state.fontTab,state.chatDays,digits]);
  if(key!==recentMeasureKey){recentMeasureKey=key;fitRecentHeader(header);}
}
function fitRecentHeader(header) {
  if (!header.isConnected || !header.clientWidth) return;
  for (const button of header.querySelectorAll('.recent-status-filters > button[data-status]')) {
    const digits = Math.max(2,button.querySelector('.recent-count').textContent.length);
    button.style.setProperty('--recent-count-width', `${digits}ch`);
  }
  const more = header.querySelector('.recent-more'), menu = more.querySelector('.recent-more-menu');
  const projectTools = header.querySelector('.recent-project-tools');
  const controls = [...header.querySelectorAll(':scope > button, .recent-project-tools > button, .project-filter-trigger, .recent-status-filters > button')];
  // Keep the original actions in the DOM so menu entries share their handlers and picker.
  for (const button of controls) button.hidden = false;
  projectTools.classList.remove('overflow-tools');
  header.style.setProperty('--recent-gap','0px');
  header.style.setProperty('--recent-project-gap','1px');
  header.style.setProperty('--recent-status-gap','2px');
  header.querySelector('.project-filter-picker').classList.remove('overflow-picker');
  more.hidden = false;
  const box = getComputedStyle(header);
  const available = header.clientWidth - parseFloat(box.paddingLeft) - parseFloat(box.paddingRight);
  const widths = controls.map(button => button.getBoundingClientRect().width);
  const projectButtons = controls.filter(button=>projectTools.contains(button));
  const projectGap = parseFloat(getComputedStyle(projectTools).columnGap) || 0;
  const moreWidth = more.getBoundingClientRect().width;
  const statusGroup = header.querySelector('.recent-status-filters');
  const groupBox = getComputedStyle(statusGroup);
  const statusWidth = statusGroup.getBoundingClientRect().width + parseFloat(groupBox.marginLeft) + parseFloat(groupBox.marginRight);
  const dividers = [...header.querySelectorAll('.recent-toolbar-divider')];
  const dividerWidth = dividers.reduce((sum, divider) => sum + divider.getBoundingClientRect().width, 0);
  const requiredWidth = moreWidth + statusWidth + dividerWidth;
  const minimum = Math.max(WINDOW_WIDTH_MIN, Math.ceil(window.innerWidth - available + requiredWidth));
  const LogicalSize = window.__TAURI__?.dpi?.LogicalSize;
  if (LogicalSize && nativeWindow?.setMinSize && minimum !== recentWindowMinimum) {
    recentWindowMinimum = minimum;
    nativeWindow.setMinSize(new LogicalSize(minimum, WINDOW_HEIGHT_MIN)).catch(() => { recentWindowMinimum = undefined; });
  }
  const overflow = [];
  let used = statusWidth + dividerWidth + controls.reduce((sum, button, index) => sum + (statusGroup.contains(button) ? 0 : widths[index]), 0) + Math.max(0,projectButtons.length-1)*projectGap;
  if (used > available) {
    used += moreWidth;
    for (let index = controls.length - 1; index >= 0 && used > available; index--) {
      if (statusGroup.contains(controls[index])) continue;
      used -= widths[index];
      if (projectButtons.includes(controls[index]) && projectButtons.some(button=>button!==controls[index]&&!overflow.includes(button))) used -= projectGap;
      overflow.push(controls[index]);
    }
  }
  more.hidden = !overflow.length;
  if (more.hidden) more.open = false;
  const visibleProjectButtons = controls.filter(button => projectTools.contains(button) && !overflow.includes(button)).length;
  projectTools.classList.toggle('overflow-tools', !visibleProjectButtons);
  // Distribute surplus width smoothly across outer, project-tool and status-filter gaps before capping.
  const gaps = Math.max(1, controls.length - overflow.length - Math.max(0,visibleProjectButtons-1) - statusGroup.childElementCount + Number(!more.hidden) + 2 + dividers.length);
  const projectGaps = Math.max(0, visibleProjectButtons);
  const statusGaps = Math.max(0, statusGroup.childElementCount - 1);
  const surplus = Math.max(0, available - used - 1);
  const maxExpand = gaps * 4 + projectGaps * 3 + statusGaps * 4;
  const ratio = maxExpand > 0 ? Math.min(1, surplus / maxExpand) : 0;
  header.style.setProperty('--recent-gap', `${(ratio * 4).toFixed(2)}px`);
  header.style.setProperty('--recent-project-gap', `${(1 + ratio * 3).toFixed(2)}px`);
  header.style.setProperty('--recent-status-gap', `${(2 + ratio * 4).toFixed(2)}px`);
  menu.replaceChildren();
  for (const button of overflow) {
    button.hidden = true;
    button.closest('.project-filter-picker')?.classList.add('overflow-picker');
    const entry = document.createElement('button');
    entry.type = 'button';
    entry.disabled = button.disabled;
    entry.className = button.classList.contains('active') ? 'active' : '';
    entry.innerHTML = button.innerHTML;
    const label = document.createElement('span');
    label.textContent = button.title;
    entry.append(label);
    if (button.hasAttribute('aria-pressed')) entry.setAttribute('aria-pressed',button.getAttribute('aria-pressed'));
    entry.onclick = event => {
      event.stopPropagation();
      more.open = false;
      more.querySelector('summary').focus();
      button.click();
    };
    menu.append(entry);
  }
}
const recentDaysFor = (scope,id) => scope==='project'?projectRecentDays(id):scope==='pinned'?pinnedRecentDays():recentDateSettings().chatDays;
const recentDaysFollowGlobal = (scope,id) => scope==='project'&&!Object.hasOwn(recentDateSettings().recentProjectDays,id)||scope==='pinned'&&recentDateSettings().pinnedChatDays===null;
function recentDaysButton(scope,id='') {
  const days=recentDaysFor(scope,id);
  const label=t(scope==='project'?'项目天数':scope==='pinned'?'置顶天数':'全局动态天数');
  const hint=recentDaysFollowGlobal(scope,id)?` (${t('跟随全局')})`:'';
  const count=Array.isArray(days)?dateOrdinal(days[1])-dateOrdinal(days[0])+1:days;
  const summary=label+hint+' '+(Array.isArray(days)?days.join(' – '):days);
  return ui`<button type="button" class="recent-days-button" data-action="open-recent-days" data-day-scope="${scope}" data-project-id="${esc(id)}" aria-haspopup="dialog" title="${esc(summary)}" aria-label="${esc(summary)}">${icon('calendar')}<span>${count}</span></button>`;
}
const calendarPresetDays=[0,1,3,7];
const ordinalDate = day => new Date(day*86_400_000).toISOString().slice(0,10);
function renderRecentCalendar(form,month,range) {
  const locale=language()==='en'?'en':'zh-CN';
  const start=month.getTime()/86_400_000;
  const end=new Date(month);end.setUTCMonth(month.getUTCMonth()+1,0);
  const length=end.getUTCDate();
  const firstColumn=(month.getUTCDay()+6)%7;
  const today=localDayNumber(Date.now());
  form.querySelector('.recent-calendar-month').textContent=month.toLocaleDateString(locale,{month:'long',year:'numeric',timeZone:'UTC'});
  form.querySelector('.recent-calendar-selection').textContent=range?.join(' – ')||t('选择起止日期');
  form.querySelector('.recent-calendar-grid').innerHTML=Array.from({length:7+firstColumn+length},(_,index)=>{
    if(index<7)return ui`<span>${new Date(Date.UTC(2024,0,index+1)).toLocaleDateString(locale,{weekday:'narrow',timeZone:'UTC'})}</span>`;
    const date=index-6-firstColumn;
    if(date<1)return '<span></span>';
    const value=ordinalDate(start+date-1),selected=range&&value>=range[0]&&value<=range[1];
    return ui`<button type="button" data-calendar-date="${value}" aria-label="${value}" aria-pressed="${Boolean(selected)}" ${start+date-1===today?'aria-current="date"':''}>${date}</button>`;
  }).join('');
}
function openRecentDays(scope,id='') {
  if (!['global','project','pinned'].includes(scope) || scope==='project'&&!id) return;
  const project=scope==='project';
  const title=t(project?'项目天数':scope==='pinned'?'置顶天数':'全局动态天数');
  const days=recentDaysFor(scope,id);
  const apply=value=>{
    const dates=recentDateSettings();
    if(project){
      if(value===null)delete dates.recentProjectDays[id];
      else dates.recentProjectDays={...dates.recentProjectDays,[id]:value};
    }else if(scope==='pinned')dates.pinnedChatDays=value;
    else dates.chatDays=value;
    savePreferences();
    render(true,['.project-recent-panel',...(state.mainSearchOpen?['.main-search-results']:[])]);
  };
  const dialog=document.getElementById('folder-editor');
  let range=Array.isArray(days)?days:null,anchor=null,following=recentDaysFollowGlobal(scope,id);
  const month=new Date((range?range[1]:ordinalDate(localDayNumber(Date.now()))).slice(0,7)+'-01');
  appDialogRequest={mode:'recent-days',onSubmit:()=>apply(following?null:range||Number(input.value))};
  const followButton=scope==='global'?'':ui`<button type="button" value="follow" title="${t('跟随全局')}">${t('全局')}</button>`;
  dialog.innerHTML=ui`<form method="dialog" class="folder-confirm recent-days-editor"><header><span>${esc(project?`${projectLabel(byProject(id))} · ${title}`:title)}</span><span class="toolbar-spacer"></span><button type="button" class="icon-button folder-editor-close" value="cancel" aria-label="${t('关闭')}">${icon('x')}</button></header><div class="recent-calendar-presets">${calendarPresetDays.map(days=>ui`<button type="button" data-calendar-preset="${days}" title="${days?t('最近天数')+' '+days:t('不限天数')}">${days}</button>`).join('')}<input type="number" name="prompt-value" min="0" max="365" step="1" value="${range?'':days}" aria-label="${t('自定义天数')}" placeholder="${t('自定义')}" ${range?'':'required'}>${followButton}</div><div class="recent-calendar-nav"><button type="button" data-calendar-month="-1" aria-label="${t('上个月')}">${icon('chevron-left')}</button><strong class="recent-calendar-month"></strong><button type="button" data-calendar-month="1" aria-label="${t('下个月')}">${icon('chevron-right')}</button></div><div class="recent-calendar-grid"></div><p class="recent-calendar-selection"></p><footer><button type="button" class="text-button" value="cancel">${t('取消')}</button><button class="text-button primary" value="submit">${t('应用')}</button></footer></form>`;
  const form=dialog.querySelector('form'),input=form.elements['prompt-value'];
  const draw=()=>{
    input.required=!range;
    form.querySelector('[value="follow"]')?.setAttribute('aria-pressed',String(following));
    for(const button of form.querySelectorAll('[data-calendar-preset]'))button.setAttribute('aria-pressed',String(!following&&!range&&input.value===button.dataset.calendarPreset));
    renderRecentCalendar(form,month,range);
  };
  form.querySelector('[value="follow"]')?.addEventListener('click',()=>{closeAppDialog(false);apply(null);});
  input.addEventListener('input',()=>{following=false;range=null;anchor=null;draw();});
  form.addEventListener('click',event=>{
    const {calendarPreset,calendarMonth,calendarDate}=event.target.closest('button')?.dataset||{};
    if(calendarPreset!==undefined){following=false;input.value=calendarPreset;range=null;anchor=null;draw();}
    if(calendarMonth){month.setUTCMonth(month.getUTCMonth()+Number(calendarMonth),1);draw();}
    if(calendarDate){following=false;range=anchor?[anchor,calendarDate].sort():[calendarDate,calendarDate];anchor=anchor?null:calendarDate;input.value='';draw();}
    if(calendarPreset!==undefined||calendarDate)form.querySelector('[value="submit"]').focus({preventScroll:true});
  });
  draw();
  dialog.showModal();
  input.focus();input.select();
}
function projectRecentColumnStyle() {
  const project = state.projectRecentProjectWidth > 0 ? `${state.projectRecentProjectWidth}px` : 'max(24px,var(--project-label-width,10ch))';
  return `--project-recent-project-width:${project};`;
}
function chatColumnStyle() {
  const time = state.chatTimeWidth > 0 ? `${state.chatTimeWidth}px` : 'var(--chat-lead)';
  const project = state.chatProjectWidth > 0 ? `${state.chatProjectWidth}px` : 'var(--project-label-width,10ch)';
  return `--chat-time-width:${time};--chat-project-width:${project};`;
}
let recentRulesTab = 'include';
let recentKeywordEditIndex = null;
const recentKeywordModeLabel = mode => t(mode==='whole'?'整个标题匹配':'包含匹配');
function recentKeywordRows() {
  return state.recentKeywordRules.map(({pattern,mode},index)=>ui`<div class="recent-rule-row recent-keyword-row"><button type="button" class="recent-keyword-pattern" data-action="edit-recent-keyword-rule" data-index="${index}" title="${esc(pattern)}">${esc(pattern)}</button><span>${recentKeywordModeLabel(mode)}</span><button type="button" class="icon-button" data-action="delete-recent-keyword-rule" data-index="${index}" title="${t('删除关键词移出规则')}" aria-label="${t('删除关键词移出规则')}">${icon('x')}</button></div>`).join('');
}
function showRecentKeywordEditor(index) {
  const dialog=document.getElementById('recent-rules-dialog');
  recentKeywordEditIndex=index;
  const rule=state.recentKeywordRules[index];
  if (!dialog.querySelector('[data-recent-keyword-editor]')) {
    dialog.innerHTML=ui`<form class="recent-keyword-editor" data-recent-keyword-editor><header><strong>${t('添加关键词移出规则')}</strong><button type="button" class="icon-button" data-action="cancel-recent-keyword-rule" aria-label="${t('关闭')}" title="${t('关闭')}">${icon('x')}</button></header><div class="recent-keyword-fields"><input name="pattern" aria-label="${t('标题关键词')}" placeholder="${t('标题关键词')}" title="${t('* 匹配零个或多个字符，? 匹配一个字符')}" maxlength="128" autocomplete="off" required><select name="mode" aria-label="${t('匹配方式')}"><option value="contains">${t('包含')}</option><option value="whole">${t('整个标题')}</option></select></div><div class="recent-rules-list" data-recent-keyword-rows>${recentKeywordRows()}</div></form>`;
    const form=dialog.querySelector('form'),input=form.elements.pattern;
    input.addEventListener('compositionstart',()=>{form.dataset.composing='true';});
    input.addEventListener('compositionend',()=>{delete form.dataset.composing;});
    input.addEventListener('keydown',event=>{
      if (event.key!=='Enter' || event.isComposing || form.dataset.composing) return;
      event.preventDefault();
      if (event.keyCode!==229) form.requestSubmit();
    });
  }
  const form=dialog.querySelector('form');
  form.elements.pattern.value=rule?.pattern||'';
  form.elements.mode.value=rule?.mode||'contains';
  form.elements.pattern.focus();
  if(rule)form.elements.pattern.select();
}
function refreshRecentRulesDialog() {
  recentKeywordEditIndex=null;
  const dialog=document.getElementById('recent-rules-dialog');
  dialog.innerHTML=recentRulesDialogMarkup();
}
function recentRulesDialogMarkup() {
  const included = [...state.recentIncludedChatIds], excluded = [...state.recentExcludedChatIds];
  const ids = recentRulesTab === 'include' ? included : excluded;
  const tone = recentRulesTab === 'include' ? 'manual-include' : 'manual-exclude';
  const rows = ids.map(id => {
    const chat = chats.find(item => item.id === id);
    const project = chat ? byProject(chat.projectId) : null;
    return ui`<div class="recent-rule-row"><span class="row-bar chat-status-bar ${tone}" aria-hidden="true"></span><div class="recent-rule-copy"><strong title="${esc(chatTitleTip({id,title:chat?.title || id}))}">${esc(chat?.title || t('对话不可用'))}</strong><span title="${esc(project ? projectLabel(project) : id)}">${esc(project ? projectLabel(project) : id)}</span></div><button type="button" class="text-button" data-action="clear-recent-rule" data-id="${esc(id)}">${t('自动')}</button></div>`;
  }).join('') || ui`<div class="empty-state">${t(recentRulesTab === 'include' ? '没有始终加入的对话' : '没有始终移出的对话')}</div>`;
  const keywords=recentRulesTab==='exclude'?recentKeywordRows():'';
  return ui`<form method="dialog"><header><strong>${t('动态规则')}</strong><button class="icon-button" value="close" aria-label="${t('关闭')}" title="${t('关闭')}">${icon('x')}</button></header><div class="recent-rules-tabs" role="tablist"><button type="button" role="tab" data-action="set-recent-rules-tab" data-rule-tab="include" aria-selected="${recentRulesTab === 'include'}">${t('加入')} <span>${included.length}</span></button><span class="recent-exclude-tab"><button type="button" role="tab" data-action="set-recent-rules-tab" data-rule-tab="exclude" aria-selected="${recentRulesTab === 'exclude'}">${t('移出')} <span>${excluded.length}</span></button><button type="button" class="icon-button" data-action="add-recent-keyword-rule" title="${t('添加关键词移出规则')}" aria-label="${t('添加关键词移出规则')}">${icon('filter-plus')}</button></span></div><div class="recent-rules-list" role="tabpanel">${keywords}${rows}</div></form>`;
}
function showRecentRulesDialog() {
  const dialog = document.getElementById('recent-rules-dialog');
  if(dialog.open){dialog.close();syncDisplayControls();return;}
  refreshRecentRulesDialog();
  dialog.showModal();
  dialog.onclose=syncDisplayControls;
  syncDisplayControls();
}
function syncDisplayControls(){
  for(const [action,open] of [['open-recent-rules',Boolean(document.getElementById('recent-rules-dialog')?.open)],['open-chat-display',document.getElementById('context-menu')?.dataset?.display==='true']]){
    for(const button of document.querySelectorAll(`[data-action="${action}"]`)){
      button.classList.toggle('active',open);button.setAttribute('aria-expanded',String(open));
    }
  }
}
function projectRecentPanel(searchOnly = false) {
  if(searchOnly)return `<section class="project-recent-panel ${['groups','hidden'].includes(state.recentProjectMode)?'project-column-hidden':''}" style="${projectRecentColumnStyle()}"><div class="folder-view-label">${mainSearchBar()}</div></section>`;
  const rows = projectRecentChats();
  const projectWidthLabel = t('调整项目列宽');
  const rules=state.allChatsOpen?'':ui`<button class="icon-button" data-action="open-recent-rules" title="${t('动态规则')}" aria-label="${t('动态规则')}">${icon('activity')}</button>`;
  const days=`<span class="recent-toolbar-divider recent-calendar-divider" aria-hidden="true"></span>${recentDaysButton('global')}`;
  const display=t('显示配置');
  return ui`<section class="project-recent-panel ${['groups','hidden'].includes(state.recentProjectMode) ? 'project-column-hidden' : ''}" style="${projectRecentColumnStyle()}"><div class="folder-view-label"><span class="recent-project-tools">${recentPinnedButton()}${days}${recentChatSortButton()}${recentProjectModeButton()}${projectFilterPicker('recent-project')}</span><span class="recent-toolbar-divider" aria-hidden="true"></span><span class="recent-status-filters" role="group" aria-label="${t('对话状态筛选')}">${recentStatusButtons(rows)}</span><span class="toolbar-spacer"></span><span class="recent-toolbar-divider recent-end-divider" aria-hidden="true"></span>${mainSearchBar()}${rules}<button class="icon-button" data-action="open-chat-display" aria-haspopup="menu" title="${display}" aria-label="${display}">${icon('settings')}</button>
      <details class="recent-more" hidden><summary class="icon-button" title="${t('更多')}" aria-label="${t('更多')}">${icon('dots')}</summary><div class="recent-more-menu"></div></details></div><div class="scroll project-recent-list">${projectRecentListMarkup(rows)}</div><div class="project-recent-column-resizer project-column" data-resize="project-recent-project" role="separator" aria-orientation="vertical" tabindex="0" aria-label="${projectWidthLabel}" title="${projectWidthLabel}"></div></section>`;
}

function projectSectionButton(kind = 'project', collapsed = false) {
  const label = kind === 'chat' ? t('关闭 Chats，在项目下展开') : `${t(collapsed ? '恢复' : '关闭')} Projects`;
  return ui`<button class="icon-button ${collapsed ? 'section-restore' : 'section-close'}" data-action="toggle-project-section" data-kind="${kind}" title="${esc(label)}" aria-label="${esc(label)}" aria-expanded="${!collapsed}">${icon(collapsed ? 'chevrons-up' : 'x')}</button>`;
}
function collapsedFolderSection(kind) {
  return ui`<div class="view-block folder-view-block ${kind === 'project' ? 'project-structure' : 'project-chat-structure'} section-collapsed"><div class="folder-view-label"><strong>${kind === 'project' ? 'Projects' : 'Chats'}</strong>${kind === 'project' ? layoutButton() : ''}<span class="toolbar-spacer"></span>${kind === 'project' ? projectChatButtons() : ''}${projectSectionButton(kind, true)}</div></div>`;
}
function layoutButton() {
  const label = t(state.projectChatLayout === 'inline' ? '切换到独立 Chats 栏' : '在项目下展开对话');
  return ui`<button class="icon-button project-layout-toggle" data-action="toggle-project-chat-layout" title="${label}" aria-label="${label}">${icon(state.projectChatLayout === 'inline' ? 'layout-split' : 'layout-tree')}</button>`;
}
function switchProjectChatLayout(layout) {
  state.projectChatLayout = layout;
  state.projectChatsCollapsed = false;
  state.projectsCollapsed = false;
  const project = selectedProject(), chat = chats.find(chat=>chat.id===state.selectedChatId && chat.projectId===project?.id);
  if (chat) revealChatInStructure(chat);else revealProjectInStructure(project);
}
function inlineProjectChats(projectId, entry, depth) {
  return ui`<div class="inline-project-chats" style="--project-depth:${depth}" data-chat-entry="${entry}" data-project-id="${esc(projectId)}"><div class="project-chat-list" data-project-id="${esc(projectId)}" data-chat-entry="${entry}">${projectChatList(projectId,entry)}</div></div>`;
}
function renderProjectPane(scopes = null) {
  const includes=selector=>!scopes||scopes.includes(selector);
  const inline = state.projectChatLayout === 'inline';
  const archiveOpen = projectArchivesShown(state.projectId);
  const archived=archiveOpen&&includes('.project-archive-panel')?projectArchivedChats():null;
  return ui`<aside class="workspace-pane project-pane projects-workspace ${inline ? 'inline-layout' : ''} ${archiveOpen ? 'project-archive-open' : ''} ${state.projectsCollapsed ? 'projects-section-collapsed' : ''} " style="--project-recent-height:${state.projectRecentHeight}px;--project-structure-height:${state.projectStructureHeight}px;--project-label-width:${projectLabelWidth()}ch;--project-chat-time-width:13px" aria-label="Project 管理">
    ${includes('.project-recent-panel')?projectRecentPanel():includes('.main-search-bar')?projectRecentPanel(true):''}
    ${!includes('.project-structure')?'':state.projectsCollapsed ? collapsedFolderSection('project') : ui`<div class="view-block folder-view-block project-structure"><div class="folder-view-label resize-label" data-resize="project-recent" role="separator" aria-orientation="horizontal" tabindex="0" aria-label="${t('调整动态栏高度')}"><strong>Projects</strong>${layoutButton()}${selectionBadge('project')}<span class="toolbar-spacer"></span>${projectChatButtons()}${projectSectionButton()}</div><div class="scroll tree">${projectTree()}</div></div>`}
    ${inline || !includes('.project-chat-structure') ? '' : ui`<div class="view-block folder-view-block project-chat-structure"><div class="folder-view-label resize-label" data-resize="${state.projectsCollapsed ? 'project-recent' : 'project-structure'}" role="separator" aria-orientation="horizontal" tabindex="0" aria-label="${t(state.projectsCollapsed ? '调整动态栏高度' : '调整 Project 与 Chat 文件夹高度')}"><strong>Chats</strong>${selectionBadge('chat')}<span class="toolbar-spacer"></span>${projectSectionButton('chat')}</div><div class="scroll project-chat-list" data-project-id="${esc(state.projectId)}" data-chat-entry="normal">${projectChatList()}</div></div>`}
    ${archived ? ui`<div class="view-block project-archive-panel archive-block"><div class="view-head scope-head scope-archive">${icon('archive')}<span>${t('归档对话')}</span><span class="count">${archived.length}</span><span class="toolbar-spacer"></span><button class="icon-button" data-action="toggle-project-archive" title="${t('关闭')}" aria-label="${t('关闭')}">${icon('x')}</button></div><div class="scroll">${archivedChatList(archived)}</div></div>` : ''}
    ${includes('.main-search-results')?mainSearchResults():''}
  </aside>`;
}

function searchOverlay(scope, open, value, placeholder) {
  return open ? ui`<div class="section-search-overlay" role="search"><div class="search-wrap">${icon('search')}<input class="search" data-input="${scope}-query" value="${esc(value)}" placeholder="${esc(placeholder)}" aria-label="${esc(placeholder)}"><button class="icon-button search-clear" data-action="close-search" data-search-scope="${scope}" aria-label="${t('关闭')}">${icon('x')}</button></div></div>` : '';
}
function mainSearchBar() {
  if (!state.mainSearchOpen) return '';
  const options = [['dynamic','动态'],['project','项目'],['chat','对话'],['all','全部']].map(([value,label])=>({value,label:t(label)}));
  return ui`<div class="section-search-overlay unified-search-bar" role="search">${picker('main-search-scope',state.mainSearchScope,options,t('搜索范围'))}<div class="search-wrap">${icon('search')}<input class="search" data-input="main-query" value="${esc(state.mainSearchQuery)}" placeholder="${t('搜索')}" aria-label="${t('搜索')}"></div><button class="icon-button" data-action="close-main-search" aria-label="${t('关闭')}">${icon('x')}</button></div>`;
}
function mainSearchItems() {
  const query = state.mainSearchQuery.trim().toLocaleLowerCase(language());
  if (!state.mainSearchOpen || !query) return [];
  const match = value => String(value || '').toLocaleLowerCase(language()).includes(query);
  const scope = state.mainSearchScope, found = [], seen = new Set();
  const addChats = (rows, group) => {
    for (const chat of rows) {
      if (!listChatVisible(chat)||seen.has(chat.id) || (effectiveReasons(chat).length && !projectArchivesShown(chat.projectId))) continue;
      const path = [projectLabel(byProject(chat.projectId)),chat.folder || t('未分组')].join(' / ');
      if (!match(chat.title) && !match(chat.id) && !match(path)) continue;
      seen.add(chat.id);found.push({kind:'chat',id:chat.id,title:chat.title,path,group,chat});
    }
  };
  if (scope === 'dynamic' || scope === 'all') addChats(recentVisibleChats(projectRecentChats()),t('动态'));
  if (scope === 'project' || scope === 'all') for (const project of projects) {
    if (match(projectLabel(project)) || match(project.id) || projectFolders(project).some(match)) found.push({kind:'project',id:project.id,title:projectLabel(project),path:projectFolders(project).join(' / '),group:t('项目')});
  }
  if (scope === 'chat' || scope === 'all') addChats(chats,t('对话'));
  return found;
}
function mainSearchResults() {
  if (!state.mainSearchOpen || !state.mainSearchQuery.trim()) return '';
  const items = mainSearchItems();
  return ui`<section class="main-search-results"><div class="folder-view-label"><strong>${t('搜索结果')}</strong><span class="section-count">${items.length}</span></div><div class="scroll">${items.length ? items.map(item=>ui`<button class="search-result" data-action="select-search-result" data-result-kind="${item.kind}" data-id="${esc(item.id)}"><span class="search-result-group">${item.group}</span>${item.chat?ui`<span class="search-chat-line">${state.showDateBars?chatStatusBar(item.chat):''}${chatStarButton(item.chat,true)}${sideChatBadge(item.chat)}<span class="search-result-title" data-chat-model-title="${esc(item.id)}" title="${esc(chatTitleTip(item.chat))}">${esc(item.title)}</span>${chatModelMarkup(item.chat)}</span>`:ui`<span class="search-result-title" title="${esc(item.title)}">${esc(item.title)}</span>`}<small>${esc(item.path)}</small></button>`).join('') : ui`<div class="empty-state">${t('没有匹配结果')}</div>`}</div></section>`;
}

function picker(id, value, options, label) {
  const current = options.find(option => option.value === value) || options[0];
  return ui`<div class="picker" data-picker="${esc(id)}"><button type="button" class="picker-trigger" data-action="toggle-picker" data-picker-id="${esc(id)}" aria-haspopup="listbox" aria-expanded="false" title="${esc(label)}"><span>${esc(current?.label || '')}</span>${icon('chevron-down')}</button><div class="picker-menu" role="listbox" hidden>${options.map(option => ui`<button type="button" role="option" data-action="pick-option" data-picker-id="${esc(id)}" data-value="${esc(option.value)}" aria-selected="${option.value === value}"><span class="menu-mark">${option.value === value ? icon('check') : ''}</span><span>${esc(option.label)}</span></button>`).join('')}</div></div>`;
}

const projectPickerOptions = () => [{value:'synthetic:uncategorized',label:t('无项目对话'),synthetic:true},...projects.filter(project => !project.synthetic).map(project => ({value:project.id,label:projectLabel(project),synthetic:false,pathValid:project.pathValid}))];
function projectChoiceRows(id, selected, multiple = false, options = projectPickerOptions()) {
  const values = new Set(Array.isArray(selected) ? selected : [selected]);
  return options.map(option => ui`<button type="button" class="project-choice ${option.synthetic ? 'unprojected' : ''}" role="option" data-action="pick-project" data-picker-id="${id}" data-value="${esc(option.value)}" aria-selected="${values.has(option.value)}"><span class="choice-check">${values.has(option.value) ? icon('check') : ''}</span>${icon('folder','choice-project-icon')}<span>${esc(option.label)}</span></button>`).join('');
}
function projectFilterPicker(pickerId = 'chat-project') {
  const recent = pickerId === 'recent-project';
  const options = recent ? recentProjectOptions() : projectPickerOptions();
  const selected = recent ? options.map(option=>option.value).filter(recentProjectChecked) : state.chatProjectFilter ?? options.map(option=>option.value);
  const count = state.chatProjectFilter?.length || 0;
  const active = recent ? state.recentExcludedProjectIds.length>0 : state.chatProjectFilter !== null;
  return ui`<div class="picker project-filter-picker" data-picker="${esc(pickerId)}"><button type="button" class="icon-button project-filter-trigger ${active ? 'active' : ''}" data-action="toggle-picker" data-picker-id="${esc(pickerId)}" aria-haspopup="listbox" aria-expanded="false" title="${t('按项目过滤')}" aria-label="${t('按项目过滤')}">${pickerId === 'recent-project' ? '' : '<span class="filter-letter">P</span>'}${icon('filter', pickerId === 'recent-project' ? 'recent-filter-icon' : '')}${count && pickerId !== 'recent-project' ? ui`<span class="filter-count">${count}</span>` : ''}</button><div class="picker-menu project-picker-menu" role="listbox" aria-multiselectable="true" hidden><div class="picker-search">${icon('search')}<input data-input="picker-query" data-picker-id="${esc(pickerId)}" placeholder="${t('搜索 Project')}" aria-label="${t('搜索 Project')}"></div><div class="project-choice-list">${projectChoiceRows(pickerId,selected,true,options)}</div><div class="picker-footer"><button type="button" data-action="project-filter-all" data-picker-id="${esc(pickerId)}">${t('全选')}</button><button type="button" data-action="project-filter-clear" data-picker-id="${esc(pickerId)}">${t('清除')}</button></div></div></div>`;
}
const sortArrow = direction => icon(direction === 'asc' ? 'arrow-up' : direction === 'desc' ? 'arrow-down' : 'sort', 'sort-arrow');
function recentChatSortButton() {
  const active = state.recentChatSort !== 'custom',label=t(active?'状态排序；点击切换手动排序':'手动排序；点击按状态排序');
  return ui`<button type="button" class="icon-button sort-control ${active?'active':''}" data-action="toggle-recent-chat-sort" aria-pressed="${active}" title="${label}" aria-label="${label}"><span class="sort-glyph recent-control-letter">S</span></button>`;
}
function recentPinnedButton() {
  const label=t(state.showRecentPinned?'隐藏动态区置顶区':'显示动态区置顶区');
  return ui`<button type="button" class="icon-button ${state.showRecentPinned?'active':''}" data-action="toggle-recent-pinned" aria-pressed="${state.showRecentPinned}" title="${label}" aria-label="${label}">${icon('pin')}</button>`;
}
function recentProjectModeButton() {
  const grouped=state.recentProjectMode==='groups';
  const label=t(grouped?'项目组；点击切换平铺':'平铺；点击切换项目组');
  return ui`<button type="button" class="icon-button recent-project-mode ${grouped?'active':''}" data-action="toggle-recent-project-column" aria-pressed="${grouped}" title="${label}" aria-label="${label}"><span class="recent-control-letter">P</span></button>`;
}
const nameSortGlyph = direction => `<span class="sort-glyph name-sort-glyph">N${sortArrow(direction)}</span>`;
function nameSortButton(field, action) {
  const value = state[field];
  const title = value === 'off' ? t('按名称升序') : value === 'asc' ? t('名称升序，点击改为降序') : t('名称降序，点击恢复活动时间顺序');
  return ui`<button class="icon-button sort-control ${value !== 'off' ? 'active' : ''}" data-action="${esc(action)}" aria-pressed="${value !== 'off'}" title="${title}" aria-label="${title}">${nameSortGlyph(value)}</button>`;
}
function syncRecentProjectOrder(rows = projectRecentBaseChats()) {
  const seed = [...new Set(rows.map(chat=>chat.projectId))].filter(id=>typeof id==='string'&&id.length>0&&id.length<=4096);
  const migrated = seed.length>0 && ['asc','desc'].includes(state.recentProjectSort);
  if (migrated) {
    const direction=state.recentProjectSort==='desc'?-1:1;
    if (!state.recentProjectOrder.length) seed.sort((a,b)=>direction*projectLabel(byProject(a)).localeCompare(projectLabel(byProject(b)),language())||a.localeCompare(b));
    state.recentProjectSort='custom';
  }
  const known = new Set(state.recentProjectOrder);
  const added = seed.filter(id=>!known.has(id));
  if (!added.length) return migrated;
  state.recentProjectOrder = state.allChatsOpen
    ? [...state.recentProjectOrder,...added] : [...added,...state.recentProjectOrder];
  return true;
}
function moveRecentProject(id, targetId, mode, pinned = false) {
  if (pinned || id === targetId || !['before','after'].includes(mode)) return false;
  const available = new Set(recentVisibleChats().map(chat=>chat.projectId));
  if (!available.has(id) || !available.has(targetId)) return false;
  const visible = [...available];
  const from=visible.indexOf(id),to=visible.indexOf(targetId);
  if (from===to-Number(to>from)+Number(mode==='after')) return false;
  syncRecentProjectOrder();
  const order = [...new Set([...state.recentProjectOrder,...available])].filter(projectId=>projectId!==id);
  order.splice(order.indexOf(targetId)+(mode==='after'?1:0),0,id);
  state.recentProjectOrder = order;
  state.recentProjectSort = 'custom';
  savePreferences();
  return true;
}
function chatsByProject(rows) {
  const grouped=['groups','blocks'].includes(state.recentProjectMode);
  const chatRanks=state.recentChatSort==='custom'?new Map([...new Set([...state.recentChatOrder,...rows.map(chat=>chat.id)])].map((id,index)=>[id,index])):null;
  const projectRanks=grouped?new Map([...new Set([...state.recentProjectOrder,...rows.map(chat=>chat.projectId)])].map((id,index)=>[id,index])):null;
  return [...rows].sort((a,b) => projectRanks && a.projectId!==b.projectId ? projectRanks.get(a.projectId)-projectRanks.get(b.projectId) : chatRanks ? chatRanks.get(a.id)-chatRanks.get(b.id) : recentStatusCompare(a,b));
}
const selectionBadge = kind => {
  const count = state[kind === 'project' ? 'selectedProjectIds' : 'selectedChatIds'].size;
  return count ? ui`<span class="selection-badge">${count} ${t('已选择')}<button class="icon-button" data-action="clear-selection" data-kind="${kind}" title="${t('清除')}" aria-label="${t('清除')}">${icon('x')}</button></span>` : '';
};
function newChatButton(global = false, project = selectedProject(), extra = '') {
  const disabled = !global && (!project || !project.synthetic && !project.pathValid);
  const label = t(!global && project?.synthetic ? '在 Codex 新建无项目对话' : '在 Codex 新建对话');
  return ui`<button class="icon-button ${extra}" data-action="new-chat" data-global="${global}"${extra?` data-project-id="${esc(project?.id||'')}" tabindex="-1"`:''} ${disabled ? 'disabled' : ''} title="${esc(label)}" aria-label="${esc(label)}">${icon('chat-plus')}</button>`;
}

function projectChats(projectId = state.projectId) {
  return chats.filter(chat => listChatVisible(chat)&&chat.projectId === projectId);
}
function projectArchivedChats(projectId = state.projectId) {
  return chats.filter(chat => listChatVisible(chat)&&chat.projectId === projectId && effectiveReasons(chat).length);
}
function filteredProjectChats() {
  const q = state.projectChatQuery.trim().toLocaleLowerCase("zh-CN");
  return projectChats().filter(chat =>
    (!q || ui`${chat.title} ${chat.id} ${chat.folder}`.toLocaleLowerCase("zh-CN").includes(q)));
}

function folderViewProjectChats() {
  return filteredProjectChats();
}

const latestTimelineAt = () => Math.max(0, ...chats.map(chat => chat.timelineAt));

const chatPinned = chat => chat.codexPinned;
const chatStarred = chat => Boolean(chat?.starred);
const projectStarred = project => Boolean(project && !project.synthetic && state.starredProjectIds.has(project.id));
function toggleProjectStar(project) {
  if (!project || project.synthetic) return;
  if (state.starredProjectIds.has(project.id)) state.starredProjectIds.delete(project.id);
  else {
    state.starredProjectIds.add(project.id);
    state.openFolders.add(AUTO_PROJECT_PIN_KEY);
  }
  saveFolders();
}
function toggleChatStar(chat) {
  if (!chat) return;
  chat.starred = !chat.starred;
  saveFolders();
}
function projectStarButton(project) {
  const active = projectStarred(project), label = t(active ? '取消 Star' : 'Star');
  return ui`<button class="icon-button project-star-button ${active ? 'active' : ''}" data-action="toggle-project-star" data-id="${project.id}" title="${esc(label)}" aria-label="${esc(label)}" aria-pressed="${active}">${icon('star')}</button>`;
}
function projectPinButton(project) {
  const active = project.codexPinned;
  const label = t(active ? '取消 Pin' : 'Pin');
  const unavailable = !nativeInvoke ? t('桌面运行时不可用') : !codexMcpEnabled ? t('请先在设置中启用 Codex MCP 操作') : '';
  const processing = codexActionInFlight && codexActionChatId === project.id;
  return ui`<button class="icon-button project-pin-button ${active ? 'active' : ''} ${processing ? 'processing' : ''} ${unavailable ? 'is-disabled' : ''}" data-action="codex-project-pin" data-id="${project.id}" aria-disabled="${Boolean(unavailable || processing)}" title="${esc(processing ? t('Codex 操作进行中') : unavailable || label)}" aria-label="${esc(label)}" aria-pressed="${active}">${icon(processing ? 'clock' : 'pin')}</button>`;
}
const regionTimeCompare = (a,b) => (b.regionEnteredAt||0)-(a.regionEnteredAt||0);
function chatInputTone(at,now=Date.now()) {
  if(!Number.isFinite(at)||!Number.isFinite(now)||at<=0||at>now)return 'input-old';
  const ageHours=(now-at)/3_600_000;
  if(ageHours<0.5)return 'input-red';
  if(ageHours<1)return 'input-orange';
  if(ageHours<2)return 'input-gold';
  if(ageHours<4)return 'input-green';
  if(ageHours<8)return 'input-cyan';
  if(ageHours<24)return 'input-blue';
  if(ageHours<48)return 'input-violet';
  if(ageHours<72)return 'input-taupe';
  return 'input-old';
}
const chatStatusBar = chat => ui`<span class="row-bar chat-status-bar ${chatInputTone(chat.lastInputAt)}" data-chat-input-at="${Number.isFinite(chat.lastInputAt)?chat.lastInputAt:0}" aria-hidden="true"></span>`;
const projectTimeBar = rows => chatStatusBar(rows.reduce((latest,chat)=>!latest||chat.lastInputAt>latest.lastInputAt?chat:latest,null)||{});
function updateChatInputBars(now=Date.now()) {
  for(const bar of document.querySelectorAll('[data-chat-input-at]')) {
    const className='row-bar chat-status-bar '+chatInputTone(Number(bar.dataset.chatInputAt),now);
    if(bar.className!==className)bar.className=className;
  }
}
const statusLead = inner => ui`<span class="row-status">${inner || ''}</span>`;

function activitySummary(rows) {
  rows = [...new Map(rows.map(chat=>[chat.id || chat,chat])).values()];
  const waiting = rows.filter(chat => chatRegion(chat) === 'waiting').length;
  const unreadRows = rows.filter(chat => chatRegion(chat) === 'unread' && !effectiveReasons(chat).length);
  const unread = unreadRows.length;
  const working = rows.filter(chat => chatRegion(chat) === 'working').length;
  const attention = rows.filter(chat => chat.attentionAt && chatRegion(chat) === 'unread').length;
  const errors = rows.filter(chat => chatErrorKey(chat)).length;
  const error = rows.filter(chat => chatRegion(chat) === 'error').length;
  const acknowledgedError = rows.some(chat => chatErrorKey(chat) && chat.errorSeen);
  const completedAt = rows.reduce((latest, chat) => Math.max(latest, chat.completedAt || 0), 0);
  const age = latestTimelineAt() - completedAt;
  const heat = !completedAt ? "old" : age <= 21600000 ? "recent" : age <= 172800000 ? "aging" : "old";
  const heatLabel = { recent: t("最近完成"), aging: t("较早完成"), old: completedAt ? t("很早完成") : t("无近期完成") }[heat];
  return {
    waiting, unread, unreadIds:unreadRows.map(chat=>chat.id), working, attention, errors, error,
    className: ui`${working ? "has-working" : ""} ${attention ? "needs-attention" : ""} activity-${heat}`,
    title: [waiting ? ui`${waiting} 个对话待回答` : "", error ? ui`${error} 个错误待查看` : "", acknowledgedError ? t("错误已查看") : "", working ? ui`${working} 个对话工作中` : "", attention ? ui`${attention} 个已完成对话待查看` : "", heatLabel].filter(Boolean).join(" · ")
  };
}

function activityCounts(activity) {
  return [activity.waiting ? ui`<span class="waiting-count" title="${activity.waiting} 个对话待回答">${activity.waiting}</span>` : "", activity.attention ? ui`<span class="attention-count" title="${activity.attention} 个已完成对话待查看">${activity.attention}</span>` : "", activity.working ? ui`<span class="working-count" title="${activity.working} 个对话工作中">${activity.working}</span>` : ""].filter(Boolean).join(" | ");
}

function folderActivityCounts(activity, total) {
  return [activity.waiting ? ui`<span class="waiting-count" title="${activity.waiting} 个对话待回答">${activity.waiting}</span>` : "", activity.attention ? ui`<span class="attention-count" title="${activity.attention} 个已完成对话待查看">${activity.attention}</span>` : "", activity.working ? ui`<span class="working-count" title="${activity.working} 个对话工作中">${activity.working}</span>` : "", total == null ? "" : String(total)].filter(Boolean).join(" | ");
}

function projectActivityCounts(rows) {
  return folderActivityCounts({
    waiting: rows.filter(project => chats.some(chat => chat.projectId === project.id && chat.waitingForInput)).length,
    attention: rows.filter(project => chats.some(chat => chat.projectId === project.id && chat.attentionAt && !chat.waitingForInput)).length,
    working: rows.filter(project => chats.some(chat => chat.projectId === project.id && chat.working && !chat.waitingForInput)).length,
    errors: rows.filter(project => chats.some(chat => chat.projectId === project.id && chat.error)).length
  }, rows.length);
}

function activityOrder(rows) {
  const sort = 'off';
  if (sort !== "off") {
    const direction = sort === "desc" ? -1 : 1;
    return [...rows].sort((a, b) => chatRegionRank(a) - chatRegionRank(b) || direction * a.title.localeCompare(b.title, language()) || a.id.localeCompare(b.id));
  }
  return [...rows].sort((a,b)=>Math.max(b.lastInputAt||0,b.lastUserMessageAt||0)-Math.max(a.lastInputAt||0,a.lastUserMessageAt||0)||(a.manualOrder??0)-(b.manualOrder??0));
}

const chatFolderIcon = () => icon("folder", "folder-icon");
function treeArrow(kind) {
  const triangle = 'M5 3L12 8L5 13Z';
  const path = kind==='project' ? 'M3 3L13 8L3 13L5.5 8Z' : triangle;
  const solid = kind!=='chat-folder';
  return `<svg class="icon tree-object-arrow" data-tree-arrow="${kind}" viewBox="0 0 16 16" aria-hidden="true"><path d="${path}" fill="${solid?'currentColor':'none'}" stroke="${solid?'none':'currentColor'}" stroke-width="1.5" stroke-linejoin="round"/></svg>`;
}
const folderDisclosure = (open, action, key, label) => ui`<button class="icon-button folder-disclosure" data-action="${action}" data-folder-key="${esc(key)}" aria-expanded="${open}" title="${open ? t("收拢") : t("展开")}${esc(label)}" aria-label="${open ? t("收拢") : t("展开")}${esc(label)}">${treeArrow(action==='toggle-project-box'?'project':action==='toggle-chat-folder'?'chat-folder':'project-folder')}</button>`;
function folderMoveButtons(kind, key, canUp, canDown) {
  return ui`<button class="icon-button" data-action="nudge-folder" data-kind="${kind}" data-folder-key="${esc(key)}" data-delta="top" ${canUp ? '' : 'disabled'} title="${t('移到顶部')}" aria-label="${t('移到顶部')}">${icon('chevrons-up')}</button><button class="icon-button" data-action="nudge-folder" data-kind="${kind}" data-folder-key="${esc(key)}" data-delta="-1" ${canUp ? '' : 'disabled'} title="${t('上移')}" aria-label="${t('上移')}">${icon('arrow-up')}</button><button class="icon-button" data-action="nudge-folder" data-kind="${kind}" data-folder-key="${esc(key)}" data-delta="1" ${canDown ? '' : 'disabled'} title="${t('下移')}" aria-label="${t('下移')}">${icon('arrow-down')}</button><button class="icon-button" data-action="nudge-folder" data-kind="${kind}" data-folder-key="${esc(key)}" data-delta="bottom" ${canDown ? '' : 'disabled'} title="${t('移到底部')}" aria-label="${t('移到底部')}">${icon('chevrons-down')}</button>`;
}
function projectFolderKeys() {
  return [...new Set([AUTO_PROJECT_PIN_KEY, AUTO_PROJECT_FOLDER_KEY, ...state.localProjectFolders, ...projects.flatMap(projectFolders)])];
}
function chatFolderKeys() {
  const prefix = `${state.projectId}${CHAT_FOLDER_SEPARATOR}`;
  return [autoChatPinKey(state.projectId), ...[...state.localChatFolders].filter(key => key.startsWith(prefix) && !state.recycledChatFolders.has(key))];
}
function rowCheck(kind, id) {
  const selected = (kind === 'project' ? state.selectedProjectIds : state.selectedChatIds).has(id);
  return ui`<button type="button" class="row-check${selected ? ' is-checked' : ''}" data-action="toggle-row-check" data-kind="${kind}" data-id="${esc(id)}" title="${t('选择')}" aria-label="${t('选择')}" aria-pressed="${selected}"></button>`;
}

function effectiveReasons(chat) {
  const sourceArchived = typeof chat.sourceArchived === "boolean" ? chat.sourceArchived : chat.reasons.includes("已归档");
  const archived = sourceArchived;
  const reasons = [...(archived ? ["已归档"] : []), ...chat.reasons.filter(reason => reason !== "已归档")];
  if (chat.folder && state.recycledChatFolders.has(chatFolderKey(chat.projectId, chat.folder)) && !reasons.includes("Chat Folder 回收站")) reasons.push("Chat Folder 回收站");
  return reasons;
}

function reasonText(chat) {
  return effectiveReasons(chat).map(t).join(" + ");
}

function formatExecutionTime(ms) {
  const total = Math.max(0, Math.floor((ms || 0) / 1000));
  const seconds = total % 60;
  if (total < 60) return ui`${seconds}s`;
  const minutes = Math.floor(total / 60);
  if (minutes < 60) return ui`${minutes}m${seconds}s`;
  const hours = Math.floor(total / 3600);
  if (hours < 24) return ui`${hours}h${minutes % 60}m`;
  const days = Math.floor(hours / 24);
  if (days > 99) return ">99d";
  return ui`${days}d${hours % 24}h`;
}
function formatExecutionSlot(ms) {
  const total = Math.max(0,Math.floor((ms || 0) / 1000));
  const seconds = total % 60, minutes = Math.floor(total / 60), hours = Math.floor(total / 3600);
  if (total < 60) return `${seconds}s`;
  if (minutes < 60) return `${minutes}m${seconds}s`;
  if (hours < 24) return `${hours}h${minutes % 60}m`;
  return `${Math.min(99,Math.floor(hours / 24))}d${hours % 24}h`;
}

let executionClockNow = Math.floor(Date.now() / 1000) * 1000;
const currentExecutionMs = chat => chat.working && chat.executionStartedAt ? Math.max(0, executionClockNow - chat.executionStartedAt) : chat.executionMs || 0;
const executionLabel = chat => chat.executionStatus === "interrupted" ? "" : chat.working || Number.isFinite(chat.executionMs) ? formatExecutionTime(currentExecutionMs(chat)) : "";
const workingGlyph = className => ui`<span class="${className} working working-indicator" aria-label="${t('工作中')}"><svg class="working-icon" viewBox="0 0 16 16" aria-hidden="true"><g class="working-frame"><circle cx="8" cy="8" r="2.2" stroke="none"/></g><g class="working-frame"><circle cx="5" cy="8" r="1.6" stroke="none"/><circle cx="11" cy="8" r="1.6" stroke="none"/></g><g class="working-frame"><circle cx="3.5" cy="8" r="1.3" stroke="none"/><circle cx="8" cy="8" r="1.3" stroke="none"/><circle cx="12.5" cy="8" r="1.3" stroke="none"/></g></svg></span>`;
function workingIndicator(className, chat) {
  const startedAt = chat.executionStartedAt || 0;
  return workingGlyph(`${className} timed`).replace('aria-label=', `data-working-start="${startedAt}" aria-label=`).replace(t('工作中'),ui`工作中 · 已执行 ${formatExecutionTime(currentExecutionMs(chat))}`);
}
function leadTimestamp(chat) {
  return chat.lastUserMessageAt || chat.completedAt || chat.activityAt || chat.timelineAt;
}
const padWorkDate = n => String(n).padStart(2, '0');
function workCellDateLabel(at) {
  const date = new Date(at);
  if (!Number.isFinite(date.getTime()) || !at) return '—';
  const now=new Date(Date.now()),diff=localDayNumber(now.getTime())-localDayNumber(at);
  if(diff<=0)return `${padWorkDate(date.getHours())}:${padWorkDate(date.getMinutes())}`;
  let months=(now.getFullYear()-date.getFullYear())*12+now.getMonth()-date.getMonth();
  if(now.getDate()<Math.min(date.getDate(),new Date(now.getFullYear(),now.getMonth()+1,0).getDate()))months--;
  return months>=12?`${Math.floor(months/12)}yr`:months>=1?`${months}mo`:`${diff}D`;
}
function chatLeadShowsDuration(chat) {
  return chat.waitingForInput || Boolean(chatDiagnostic(chat)) || chat.working || Boolean(chat.attentionAt) || chat.codexUnread === true;
}
function chatWorkStatus(chat) {
  if (chatErrorKey(chat)) return diagnosticIcon('chat-work-status',chat);
  if (chat.waitingForInput) return ui`<span class="chat-work-status waiting-input" title="${t('待回答')}" aria-label="${t('待回答')}">?</span>`;
  const issue = chatDiagnostic(chat);
  return issue ? diagnosticIcon('chat-work-status',chat) : chat.working ? workingIndicator('chat-work-status',chat) : chat.attentionAt || chatRegion(chat) === 'unread' ? ui`<span class="chat-work-status attention" aria-label="${t(chat.attentionAt ? '完成待查看' : '未读')}"></span>` : '';
}
function chatWorkCell(chat, asLead = false, twoLines = asLead) {
  const status = chatWorkStatus(chat);
  if(twoLines){
    const ended=chat.turnEndedAt>0&&!chat.working?chat.turnEndedAt:0;
    const finalMs=Number.isFinite(chat.executionMs)&&chat.executionStatus!=='interrupted'?chat.executionMs:
      ended&&chat.turnStartedAt>0&&ended>=chat.turnStartedAt?ended-chat.turnStartedAt:null;
    const completionTip=chat.executionStatus==='completed'&&ended?completionTimeTip(ended,finalMs===null?'':formatExecutionSlot(finalMs)):'';
    if(!status){
      const timestamp=chat.executionStatus==='completed'&&ended?ended:chat.executionStatus==='interrupted'&&chat.turnStartedAt>0?chat.turnStartedAt:0;
      const label=workCellDateLabel(timestamp||chat.timelineAt);
      const tooltip=completionTip?` title="${esc(completionTip)}"`:label.length>6?` title="${esc(label)}"`:'';
      return ui`<span class="chat-work-cell date-cell"><span class="chat-work-day"${tooltip}>${label}</span></span>`;
    }
    const time=chat.working?formatExecutionSlot(currentExecutionMs(chat)):finalMs===null?'':formatExecutionSlot(finalMs);
    return ui`<span class="chat-work-cell two-lines"${completionTip?ui` title="${esc(completionTip)}"`:''}>${status}${time?ui`<span class="chat-work-time"${chat.working&&chat.executionStartedAt?ui` data-execution-start="${chat.executionStartedAt}" data-execution-slot`:''}>${time}</span>`:''}</span>`;
  }
  if (asLead && !chatLeadShowsDuration(chat)) {
    return ui`<span class="chat-work-cell date-cell"><span class="chat-work-day">${workCellDateLabel(chat.timelineAt)}</span></span>`;
  }
  const hasTime = chat.executionStatus !== 'interrupted' && (chat.working || Number.isFinite(chat.executionMs));
  const time = hasTime ? formatExecutionSlot(currentExecutionMs(chat)) : '';
  return ui`<span class="chat-work-cell ${status ? '' : 'time-only'}">${status}${time ? ui`<span class="chat-work-time"${chat.working && chat.executionStartedAt ? ui` data-execution-start="${chat.executionStartedAt}" data-execution-slot` : ''}>${time}</span>` : ''}</span>`;
}
function updateWorkingClocks(now = Date.now()) {
  executionClockNow = Math.floor(now / 1000) * 1000;
  document.querySelectorAll("[data-execution-start]").forEach(element => {
    element.textContent = element.hasAttribute('data-execution-slot') ? formatExecutionSlot(executionClockNow - Number(element.dataset.executionStart)) : formatExecutionTime(executionClockNow - Number(element.dataset.executionStart));
  });
  document.querySelectorAll("[data-working-start]").forEach(element => {
    element.setAttribute('aria-label',ui`工作中 · 已执行 ${formatExecutionTime(executionClockNow - Number(element.dataset.workingStart))}`);
  });
  updateStatusChat();
}
function updateQuota(now = Date.now()) {
  const quota = document.querySelector(".status-quota");
  const markup = quotaMarkup(now);
  if (quota && quota.innerHTML !== markup) quota.innerHTML = markup;
}

function updateWorkingFrame(now = Date.now()) {
  document.documentElement.dataset.workingFrame = String(Math.floor(now / 600) % 3);
}

let workingFrameTimer = 0;
let executionClockTimer = 0;
let activityCheckTimer = 0;
let questionCheckTimer = 0;
let quotaTimer = 0;
let previewRefreshTimer = 0;
function tickExecutionClock() {
  updateWorkingClocks();
  executionClockTimer = setTimeout(tickExecutionClock, 1000 - Date.now() % 1000);
}
function queueLiveActivity() {
  if (!document.hidden && !isAuxiliaryWindow && backendRecoveryPending) pendingBackendProbe = true;
  for (const chat of chats) {
    if (isPreviewWindow && chat.id !== previewChatId) continue;
    if (chat.working) pendingActivityIds.add(chat.id);
  }
  queueSourceRefresh();
}
function waitingInThisWindow(chat) {
  return chat.waitingForInput && (!isPreviewWindow || chat.id === previewChatId);
}
function queuePendingQuestions() {
  if (!document.hidden) queueSourceRefresh({threads:chats.filter(waitingInThisWindow).map(chat => chat.id)});
}
function syncLiveTimers() {
  if (isMetricsWindow || isUsageWindow || isRadarWindow || isChatTreePickerWindow) return;
  if (!document.hidden && chats.some(waitingInThisWindow)) {
    if (!questionCheckTimer) questionCheckTimer = setInterval(queuePendingQuestions, 5000);
  } else if (questionCheckTimer) {
    clearInterval(questionCheckTimer);
    questionCheckTimer = 0;
  }
  if (isPreviewWindow) {
    clearInterval(previewRefreshTimer);
    previewRefreshTimer = 0;
    if (!document.hidden && chats.some(chat => chat.id === previewChatId && chat.working)) {
      previewRefreshTimer = setInterval(() => {
        refreshConversationPreview();
        queueLiveActivity();
      }, 1000);
    }
    return;
  }
  const active = !document.hidden && chats.some(chat => chat.working);
  if (active) {
    if (!workingFrameTimer) workingFrameTimer = setInterval(updateWorkingFrame, 600);
    if (!executionClockTimer) tickExecutionClock();
  } else {
    clearInterval(workingFrameTimer); workingFrameTimer = 0;
    clearTimeout(executionClockTimer); executionClockTimer = 0;
  }
  if (active || (!document.hidden && !isAuxiliaryWindow && backendRecoveryPending)) {
    if (!activityCheckTimer) activityCheckTimer = setInterval(queueLiveActivity, 1000);
  } else { clearInterval(activityCheckTimer); activityCheckTimer = 0; }
  if (document.hidden) {
    clearTimeout(quotaTimer); quotaTimer = 0;
  } else if (!quotaTimer && nativeInvoke) {
    const interval=state.quotaRefreshMinutes*60000;
    quotaTimer = setTimeout(() => {
      quotaTimer = 0;
      updateChatInputBars();
      updateStatusChat();
      updateQuota();
      void refreshLiveRateLimits();
      syncLiveTimers();
    }, interval - Date.now() % interval);
  }
}


const DIAGNOSTICS = {
  quota: ["额度耗尽", "quota-exhausted"],
  promptRejected: ["提示词被拒绝", "prompt-rejected"],
  network: ["网络 / 连接失败", "link-off"],
  reconnect: ["连接重试", "refresh"],
  retry: ["网络异常，重试中", "refresh"],
  noResponse: ["疑似无响应", "clock"],
  other: ["其他错误", "alert"]
};
const chatDiagnostic = chat => chat.diagnostic || chat.localDiagnostic || (chat.error ? {kind: "other", severity: "error", message: t("无法请求 Codex 打开对话")} : null);
function diagnosticTooltip(chat) {
  const issue = chatDiagnostic(chat);
  if (!issue) return "";
  const label = t((DIAGNOSTICS[issue.kind] || DIAGNOSTICS.other)[0]);
  return [label, issue.message, chat.errorSeen ? t('错误已查看') : '',
    Number.isFinite(issue.retry) ? ui`重试：${issue.retry}${Number.isFinite(issue.maxRetries) ? ui` / ${issue.maxRetries}` : ""}` : "",
    issue.kind === "noResponse" ? ui`已等待：${Math.max(0, Math.floor((executionClockNow - (issue.at - 120000)) / 1000))} 秒` : "",
    Number.isFinite(issue.resetsAt) ? ui`重置：${compactLocalTime(issue.resetsAt * 1000)}` : "",
    issue.at ? ui`记录时间：${compactLocalTime(issue.at)}` : "",
    issue.source ? ui`来源：${issue.source}` : ""
  ].filter(Boolean).join("\n");
}
function diagnosticIcon(className, chat) {
  const issue = chatDiagnostic(chat);
  const [label, name] = DIAGNOSTICS[issue.kind] || DIAGNOSTICS.other;
  const tip = diagnosticTooltip(chat);
  return ui`<span class="${className} diagnostic-icon ${issue.severity === "warning" ? "warning" : "error"}" data-tip="${esc(tip)}" role="img" aria-label="${esc(tip || t(label))}">${icon(name)}</span>`;
}

function codexActionUnavailable(chat, action) {
  if (chat.sourceArchived && action === 'rename') return t('请先恢复对话后再重命名');
  if (chat.sourceArchived && action === 'pin') return t('请先恢复对话后再 Pin');
  if (!nativeInvoke) return t('桌面运行时不可用');
  if (!codexMcpEnabled) return t('请先在设置中启用 Codex MCP 操作');
  return '';
}

function codexActionButton(chat, action) {
  const unavailable = codexActionUnavailable(chat, action);
  const active = action === 'pin' && chat.codexPinned;
  const processing = codexActionInFlight && codexActionChatId === chat.id;
  const label = action === 'rename' ? t('重命名对话')
    : action === 'pin' ? t(active ? '取消 Pin' : 'Pin')
    : t(chat.sourceArchived ? '恢复归档' : '归档');
  const iconName = processing ? 'clock' : action === 'rename' ? 'edit' : action === 'pin' ? 'pin' : chat.sourceArchived ? 'restore' : 'archive';
  return ui`<button class="icon-button codex-action-${action} ${active ? 'active' : ''} ${processing ? 'processing' : ''} ${unavailable ? 'is-disabled' : ''}" data-action="codex-chat-action" data-codexaction="${action}" data-id="${chat.id}" aria-disabled="${Boolean(unavailable || processing)}" title="${esc(processing ? t('Codex 操作进行中') : unavailable || label)}" aria-label="${esc(label)}">${icon(iconName)}</button>`;
}

function chatStarButton(chat, displayOnly = false) {
  if (!state.showChatStars) return '';
  const active = chatStarred(chat), label = t(active ? '取消星标' : '加星');
  if(displayOnly)return ui`<span class="icon-button chat-star-button${active?' active':''}" aria-hidden="true">${icon('star')}</span>`;
  return ui`<button class="icon-button chat-star-button ${active ? 'active' : ''}" data-action="toggle-chat-star" data-id="${chat.id}" title="${esc(label)}" aria-label="${esc(label)}" aria-pressed="${active}">${icon('star')}</button>`;
}
const chatPreviewIcon = chat => state.previewEnabled ? ui`<button class="chat-preview-icon" data-action="open-conversation-preview" data-id="${chat.id}" aria-label="${t('预览对话')}" title="${t('预览对话')}">${icon('preview')}</button>` : '';

const chatBranchKey = (view,id) => JSON.stringify([view,id]);
const structureBranchView = (projectId,entry,folder) => [state.projectChatLayout,projectId,entry,folder];
const structureAutomaticSelections = new Map();
function renderChatBranches(roots,view,renderRow,folder = null) {
  const markup = [],structural=Array.isArray(view),automatic=new Set();
  if(structural){
    const selected=!state.selectedChatFolder&&state.selectedChatId;
    const target=[...visibleChatBranches(roots,()=>false)].find(({node})=>node.chat.id===selected)?.node;
    for(let node=target?.parent;node;node=node.parent)automatic.add(chatBranchKey(view,node.chat.id));
    const key=JSON.stringify(view),previous=structureAutomaticSelections.get(key);
    for(const branch of automatic){
      if(previous?.selected!==selected||!previous.branches.has(branch))state.collapsedChatBranches.delete(branch);
    }
    structureAutomaticSelections.set(key,{selected,branches:automatic});
  }
  for (const branch of visibleChatBranches(roots,node=>{
    const key=chatBranchKey(view,node.chat.id);
    return state.collapsedChatBranches.has(key)||structural&&!state.openStructureChatBranches.has(key)&&!automatic.has(key);
  })) {
    const {node} = branch;
    markup.push(renderRow(node.chat,{...branch,view,folder,key:chatBranchKey(view,node.chat.id)}));
  }
  return markup.join('');
}
function chatBranchAttributes(branch) {
  if (!branch) return '';
  const offset = Math.min(branch.depth,2)*12 + Math.min(4,Math.max(0,branch.depth-2))*5;
  return `data-chat-branch="${esc(branch.key)}" data-chat-depth="${branch.depth}" data-chat-display-parent="${esc(branch.depth ? branch.node.parent?.chat.id || '' : '')}" style="--chat-tree-offset:${offset}px"`;
}
function chatBranchDisclosure(branch, action='toggle-chat-branch') {
  if (!branch || !(branch.hasChildren ?? branch.node.children.length)) return '<span class="chat-branch-spacer" aria-hidden="true"></span>';
  const {node,open,key} = branch;
  const label = t(open?'收拢子对话':'展开子对话') + ' ' + node.chat.title;
  return `<button type="button" class="icon-button chat-branch-disclosure" data-action="${action}" data-branch-key="${esc(key)}" aria-expanded="${open}" aria-label="${esc(label)}" title="${esc(label)}">${branch.projectRoot?treeArrow('project'):icon(open?'disclosure-down':'disclosure-right')}</button>`;
}
function chatBranchDetails(branch) {
  if (!branch) return '';
  const {node,folder,depth} = branch, actual = node.chat.folder || '';
  const elsewhere = folder!==null && folder!==actual && depth>0 ? actual || t('根目录') : '';
  const origin = elsewhere ? `<span class="chat-branch-origin" title="${esc(t('原目录')+' '+elsewhere)}">${esc(elsewhere)}</span>` : '';
  const counts = node.children.length ? node.childCounts : null;
  const unreadIds = [];
  if (counts?.unread) {
    const pending = node.children.filter(child=>child.counts.unread);
    while (pending.length) {
      const child = pending.pop();
      if (chatRegion(child.chat)==='unread') unreadIds.push(child.chat.id);
      for (const descendant of child.children) if (descendant.counts.unread) pending.push(descendant);
    }
  }
  const error = counts?.error ? `<span class="project-count-badge chat-branch-error" title="${esc(t('出错'))}">${icon('alert')}<span class="project-badge-value">${counts.error}</span></span>` : '';
  const badges = counts ? error + projectActivityBadges({...counts,unreadIds}) : '';
  return `${counts ? `<span class="chat-branch-badges" aria-label="${esc(t('子对话状态'))}">${badges}</span>` : ''}${origin}`;
}

function chatRow(chat, branch = null) {
  const reasons = effectiveReasons(chat);
  const issue = chatDiagnostic(chat);
  const visibleReasons = reasons.filter(reason => reason !== '已归档');
  const meta = ui`${chat.localAlias ? ui`<span class="local-mark" title="本地名称较新">Local</span>` : ""}${visibleReasons.length ? ui`<span class="reason-mark" title="${esc(visibleReasons.map(t).join(" + "))}">${esc(t(visibleReasons[0]))}${visibleReasons.length > 1 ? ui` +${visibleReasons.length - 1}` : ""}</span>` : ""}`;
  const actions = chat.folder ? ui`<div class="chat-actions"><button class="icon-button" data-action="move-chat-out" data-id="${chat.id}" title="${t('移出文件夹')}" aria-label="${t('移出文件夹')}">${icon("folder-minus")}</button></div>` : '';
  const selected = state.selectedChatIds.size ? state.selectedChatIds.has(chat.id) : !state.selectedChatFolder && state.selectedChatId === chat.id;
  const preview = chatPreviewIcon(chat);
  return ui`<div class="chat-row structure-chat-row ${state.showDateBars?'with-date-bar':''} ${chat.attentionAt&&!chat.waitingForInput?'needs-attention':''} ${selected?'selected':''} ${preview?'with-preview':''}" data-chat="${chat.id}" ${state.chatParents.has(chat.id)?'data-child-chat':''} ${chatBranchAttributes(branch)} ${issue?ui`data-diagnostic-chat="${chat.id}"`:''} draggable="true" tabindex="0" aria-selected="${selected}">
    <div class="chat-main">${conversationLine(chat,branch,chatBranchDisclosure(branch),'',false)}${meta?ui`<div class="chat-meta">${meta}</div>`:''}</div>
    ${actions}${preview}
  </div>`;
}

const renderStructureBranchRow = chatRow;
function renderChatFolderTree(keys, parent, chatsInProject, depth = 0, projectId = state.projectId, entry = 'normal', branches = null) {
  const paths = keys.map(chatFolderName);
  const children = paths.filter(path => path.startsWith(parent ? parent + '/' : '') && !path.slice(parent ? parent.length + 1 : 0).includes('/'));
  return children.map((folder, index) => {
    const key = chatFolderKey(projectId, folder), name = folder.split('/').pop();
    const items = chatsInProject.filter(chat => chat.folder === folder);
    const activity = activitySummary(chatsInProject.filter(chat=>chat.folder===folder || chat.folder.startsWith(folder+'/'))), open = chatFolderSet(entry).has(key);
    return ui`<section class="chat-folder-section" style="--folder-depth:${depth}" data-drop-folder="${esc(folder)}" data-project-id="${esc(projectId)}"><div class="section-head chat-folder-head ${activity.className} ${state.selectedChatFolder === key ? 'selected' : ''}" data-chat-folder-toggle="${esc(key)}" tabindex="0" title="${activity.title}">${folderDisclosure(open,'toggle-chat-folder',key,name)}<span class="row-label"><span class="row-name">${esc(name)}</span>${structureCounts(activity,items.length)}</span><span class="folder-head-actions">${folderMoveButtons('chat', key, index > 0, index < children.length - 1)}</span></div>${open ? renderChatFolderTree(keys,folder,chatsInProject,depth + 1,projectId,entry,branches) + (branches ? renderChatBranches(branches.get(folder)||[],structureBranchView(projectId,entry,folder),renderStructureBranchRow,folder) : items.map(chat => chatRow(chat)).join('')) : ''}</section>`;
  }).join('');
}

function projectChatList(projectId = state.projectId, entry = 'normal') {
  const project = projects.find(project => project.id === projectId);
  if (!project) return ui`<div class="empty-state">${state.sourceState === 'Updating' ? t('正在读取 Codex 数据…') : t('没有可用项目')}</div>`;
  const active = projectChats(projectId).filter(chat => !effectiveReasons(chat).length)
    .sort((a,b)=>structureChatUpdatedAt(b)-structureChatUpdatedAt(a)||(a.manualOrder??0)-(b.manualOrder??0));
  let branches=null, nodes=null;
  if (state.chatParents.size) {
    const tree=chatForest(active,state.chatParents);
    if (tree.roots.length!==tree.nodes.size) {
      nodes=tree.nodes;
      summarizeChatBranches(tree.roots,compareStructureBranches,structureChatUpdatedAt);
      branches=chatFolderRoots(tree.roots,compareStructureBranches);
    }
  }
  const updatedAt = chat => nodes?.get(chat.id)?.updatedAt ?? structureChatUpdatedAt(chat);
  const priorityChats = pinFirst(active.filter(chat => chatPinned(chat) || chatStarred(chat)).sort((a,b)=>updatedAt(b)-updatedAt(a)), chatPinned);
  const folderKeys = [...state.localChatFolders].filter(key => key.startsWith(ui`${project.id}${CHAT_FOLDER_SEPARATOR}`));
  const activeFolderKeys = folderKeys.filter(key => !state.recycledChatFolders.has(key));
  const folderSections = renderChatFolderTree(activeFolderKeys,'',active,0,project.id,entry,branches);
  const ungrouped = active.filter(c => !c.folder);
  const pinFolder = chatPriorityFolderMarkup(project.id, priorityChats,entry,updatedAt);
  let html = ui`${pinFolder}${folderSections}${branches ? renderChatBranches(branches.get('')||[],structureBranchView(project.id,entry,''),renderStructureBranchRow,'') : ungrouped.map(chat=>chatRow(chat)).join('')}`;
  if (!active.length && !activeFolderKeys.length) html = ui`<div class="empty-state">${t('暂无对话')}</div>`;
  return html;
}

function chatPriorityFolderMarkup(projectId, items, entry = 'normal', updatedAt = structureChatUpdatedAt) {
  if (!items.length) return '';
  const key = autoChatPinKey(projectId), open = chatFolderSet(entry).has(key);
  const activity = activitySummary(items);
  let rows = '';
  if (open) {
    const {roots,nodes}=chatForest(items,state.chatParents);
    if (roots.length!==nodes.size) {
      summarizeChatBranches(roots,compareStructureBranches,updatedAt);
      rows=renderChatBranches(roots,structureBranchView(projectId,entry,null),renderStructureBranchRow);
    } else rows=items.map(chat=>chatRow(chat)).join('');
  }
  return ui`<section class="chat-folder-section auto-folder pin-folder" style="--folder-depth:0" data-drop-folder="" data-pin-folder data-project-id="${esc(projectId)}"><div class="section-head chat-folder-head ${activity.className}" data-chat-folder-toggle="${esc(key)}" tabindex="0" title="${activity.title}">${folderDisclosure(open,'toggle-chat-folder',key,AUTO_PRIORITY_LABEL)}<span class="row-label"><span class="row-name">${AUTO_PRIORITY_LABEL}</span>${structureCounts(activity,items.length)}</span></div>${rows}</section>`;
}

function archivedChatList(archived = projectArchivedChats()) {
  const rows = timelineOrder(archived);
  return rows.length ? rows.map(chat => chatRow(chat)).join("") : ui`<div class="empty-state"><strong>没有归档对话</strong>归档、回收或其他隐藏状态的对话会显示在这里。</div>`;
}


const timelineOrder = source => [...source].sort((a, b) => b.timelineAt - a.timelineAt || a.id.localeCompare(b.id));

let pendingLinkedFocus = [];
let linkedFocusGeneration = 0;
function queueLinkedFocus(container, kind, id) {
  linkedFocusGeneration++;
  pendingLinkedFocus = pendingLinkedFocus.filter(target => target.container !== container);
  pendingLinkedFocus.push({ container, kind, id });
}

function projectTreeBranch(project, branch) {
  if (project.synthetic) return '';
  const folders = projectFolders(project);
  if (branch === AUTO_PROJECT_FOLDER_KEY && (!folders.length || folders.includes(''))) return branch;
  return (folders.includes(branch) ? branch : folders[0]) || AUTO_PROJECT_FOLDER_KEY;
}

function currentProjectBranch(project) {
  const location = state.projectTreeLocation;
  return projectTreeBranch(project, location?.id === project.id ? location.branch : undefined);
}

function selectedProjectTreeBranch() {
  const project = selectedProject();
  if (!project || state.selectedProjectFolder || state.selectedProjectIds.size) return null;
  const location = state.projectTreeLocation;
  return location?.id === project.id && location.entry === 'pin' && (project.codexPinned || projectStarred(project)) ? AUTO_PROJECT_PIN_KEY : currentProjectBranch(project);
}

function projectFolderActive(path) {
  const branch = selectedProjectTreeBranch();
  return branch === path || Boolean(branch?.startsWith(path + '/'));
}

function projectTreePathMarkup() {
  const project = selectedProject();
  if (!project) return '<span class="toolbar-spacer"></span>';
  const branch = currentProjectBranch(project);
  const parent = branch === AUTO_PROJECT_FOLDER_KEY ? t(AUTO_PROJECT_FOLDER_LABEL) : branch.split('/').join(' / ');
  const path = esc([parent, projectLabel(project)].filter(Boolean).join(' / '));
  return `<span class="tree-path" title="${path}">${path}</span>`;
}

function expandProjectPath(project, branch) {
  if (!project) return;
  const visible = folder => folder.split('/').every((_,index,parts) => state.openFolders.has(parts.slice(0,index+1).join('/')));
  const existing = [currentProjectBranch(project),...projectFolders(project)].find(visible);
  const folder = branch === undefined ? existing || currentProjectBranch(project) : projectTreeBranch(project, branch);
  state.projectTreeLocation = {id:project.id, branch:folder};
  let path = '';
  for (const part of folder.split('/').filter(Boolean)) {
    path = path ? `${path}/${part}` : part;
    state.openFolders.add(path);
  }
}

function expandChatPath(chat, entry = 'normal') {
  if (!chat) return;
  const project=chat.projectId;
  if (state.chatParents.has(chat.id)) {
    const indexed=new Map(chats.map(item=>[item.id,item])), trail=[];
    const folder=chat.folder || '',view=structureBranchView(project,entry,folder);
    let child=chat;
    for (let id=state.chatParents.get(chat.id); id; id=state.chatParents.get(id)) {
      const parent=indexed.get(id);
      if (!parent || parent.projectId!==project || effectiveReasons(parent).length ||
          (child.attachedParentId!==id && (!chatTreeProject(child)||chatTreeProject(parent)!==chatTreeProject(child)))) break;
      child=parent;
      trail.push(id);
      if ((parent.folder || '')===folder) for (const ancestor of trail.splice(0)) state.collapsedChatBranches.delete(chatBranchKey(view,ancestor));
    }
  }
  const folders = chatFolderSet(entry);
  if (!chat.folder) return;
  let path = '';
  for (const part of chat.folder.split('/').filter(Boolean)) {
    path = path ? `${path}/${part}` : part;
    folders.add(chatFolderKey(chat.projectId, path));
  }
}

function revealProjectInStructure(project, follow = false, scroll = !follow) {
  if (!project) return;
  state.projectId = project.id;
  state.selectedProjectIds.clear();
  state.selectedProjectFolder = '';
  state.projectSelectionAnchor = project.id;
  if (!follow) state.projectQuery = '';
  expandProjectPath(project);
  if (!projectFolders(project).length && !project.synthetic) state.openFolders.add(AUTO_PROJECT_FOLDER_KEY);
  if (state.projectChatLayout === 'inline') {
    state.openProjectId = project.id;
    state.openProjectBranch = currentProjectBranch(project);
  }
  if (scroll && !state.projectsCollapsed) queueLinkedFocus(".project-pane .project-structure", "project", project.id);
}

function revealChatInStructure(chat, scroll = true) {
  if (!chat) return;
  revealProjectInStructure(byProject(chat.projectId),false,scroll);
  state.tab = 'project';
  state.projectId = chat.projectId;
  state.selectedChatId = chat.id;
  state.selectedChatFolder = '';
  state.selectedChatIds.clear();
  state.projectChatQuery = "";
  if (state.projectsCollapsed && state.projectChatLayout === 'inline') return;
  if (effectiveReasons(chat).length) {
    state.projectArchiveOpen = true;
    if(scroll)queueLinkedFocus('.project-archive-panel', "chat", chat.id);
  } else {
    expandChatPath(chat);
    if(scroll)queueLinkedFocus(state.projectChatLayout === 'inline' ? '.project-node[data-project-entry="normal"] .project-chat-list' : '.project-chat-structure', "chat", chat.id);
  }
}

function filteredTimelineChats() {
  const q = state.chatQuery.trim().toLocaleLowerCase("zh-CN");
  return chats.filter(chat => listChatVisible(chat)&&
    (state.chatProjectFilter === null || state.chatProjectFilter.includes(chat.projectId)) &&
    (!q || ui`${chat.title} ${chat.id} ${projectLabel(byProject(chat.projectId))}`.toLocaleLowerCase("zh-CN").includes(q))).sort((a, b) => b.timelineAt - a.timelineAt || a.id.localeCompare(b.id));
}

const displayWidth = value => [...String(value)].reduce((width, character) => width + (character.codePointAt(0) > 0xff ? 2 : 1), 0);
const projectLabelWidth = () => Math.min(20, Math.max(1, ...projects.map(project => displayWidth(projectLabel(project)))));
function applyChatLeadWidth() {
  const style=document.documentElement.style,value=language() === 'en' ? '10ch' : '6ch';if(style.getPropertyValue?.('--chat-lead')!==value)style.setProperty('--chat-lead',value);
}
function globalChatRow(chat, linkProject = false, pinned = false, branch = null) {
  const customDrag = linkProject&&(pinned||state.recentChatSort==='custom') ? 'data-chat-sort-field="recentChatSort" draggable="true"' : '';
  const project = byProject(chat.projectId) || { id: chat.projectId, synthetic: true, name: t('无项目对话') };
  const issue = chatDiagnostic(chat);
  const selected = state.selectedChatIds.size ? state.selectedChatIds.has(chat.id) : linkProject && recentSelection?.baseId===state.selectedChatId ? recentSelection.id===chat.id : state.selectedChatId === chat.id;
  const projectName = projectLabel(project);
  const projectDrag = linkProject && !pinned && state.recentProjectMode === 'blocks' ? ui`data-recent-project="${esc(project.id)}" draggable="true"` : '';
  const child=linkProject&&branch?.depth>0;
  const aligned=linkProject&&(pinned||['groups','hidden'].includes(state.recentProjectMode));
  const projectCell = linkProject && !pinned && ['groups','hidden'].includes(state.recentProjectMode) ? '' : child ? '<span class="global-chat-project" aria-hidden="true"></span>' : linkProject ? ui`<button type="button" class="global-chat-project project-link" data-action="select-project" data-id="${esc(project.id)}" ${projectDrag} title="${esc(projectName)}" aria-label="${esc(projectName)}">${esc(projectName)}</button>` : ui`<span class="global-chat-project" title="${esc(projectName)}">${esc(projectName)}</span>`;
  const preview = chatPreviewIcon(chat);
  const arrow=linkProject?`<span class="recent-tree-slot">${chatBranchDisclosure(branch)}</span>`:'';
  return ui`<div class="chat-row global-chat-row without-type ${aligned?'recent-tree-row':''} ${pinned?'recent-pinned-chat':''} ${state.showDateBars ? 'with-date-bar' : ''} ${chat.attentionAt && !chat.waitingForInput ? 'needs-attention' : ''} ${selected ? 'selected' : ''} ${preview ? "with-preview" : ""}" data-chat="${chat.id}" ${state.chatParents.has(chat.id)?'data-child-chat':''} ${chatBranchAttributes(branch)} ${customDrag} ${issue ? ui`data-diagnostic-chat="${chat.id}"` : ''} tabindex="0" aria-selected="${selected}">
    ${aligned?'':arrow+projectCell}${conversationLine(chat,branch,aligned?arrow:linkProject?'':chatBranchDisclosure(branch),aligned&&pinned?projectCell:'')}${preview}
  </div>`;
}

function globalArchivedList() {
  const rows = timelineOrder(filteredTimelineChats().filter(chat => effectiveReasons(chat).length));
  return rows.map(chat => globalChatRow(chat)).join('') || ui`<div class="empty-state">${t('没有归档对话')}</div>`;
}

function renderChatPane() {
  const archivedCount = chats.filter(chat => effectiveReasons(chat).length).length;
  const lower = state.chatsLowerPanel === 'archive' ? 'archive' : '';
  return ui`<aside class="workspace-pane chat-pane chats-workspace projects-workspace all-chats-workspace ${state.mainSearchOpen&&state.mainSearchQuery.trim()?'searching':''} ${lower ? 'lower-open' : 'lower-closed'}" style="--chats-lower-height:${state.chatsLowerHeight}px;--project-label-width:${projectLabelWidth()}ch;${chatColumnStyle()}" aria-label="${t('所有对话')}">
    ${projectRecentPanel()}${mainSearchResults()}
    ${lower ? panelResizer('chats-lower', t('调整下栏高度')) : ''}
    ${lower ? ui`<div class="view-block chats-lower-panel archive-block"><div class="view-head scope-head scope-archive">${icon('archive')}<span>${t('归档对话')}</span><span class="count">${archivedCount}</span><span class="toolbar-spacer"></span><button class="icon-button" data-action="close-chats-lower" title="${t('关闭')}" aria-label="${t('关闭')}">${icon('x')}</button></div><div class="scroll global-archive-list">${globalArchivedList()}</div></div>` : ''}
  </aside>`;
}

function updatePaneAttributes(current, next) {
  for (const attribute of [...current.attributes]) if (!next.hasAttribute(attribute.name)) current.removeAttribute(attribute.name);
  for (const attribute of [...next.attributes]) if (current.getAttribute(attribute.name) !== attribute.value) current.setAttribute(attribute.name,attribute.value);
}
function updatePaneRow(current, next) {
  if (current.isEqualNode(next)) return;
  if (current.matches('[data-action="filter-recent-status"]') && current.style.getPropertyValue('--recent-count-width')) next.style.setProperty('--recent-count-width',current.style.getPropertyValue('--recent-count-width'));
  updatePaneAttributes(current,next);
  if (current.tagName === 'INPUT' && current.value !== next.value) current.value = next.value;
  const children = [...current.childNodes], incoming = [...next.childNodes];
  if (children.length !== incoming.length || children.some((child,index) => child.nodeType !== incoming[index].nodeType || child.nodeName !== incoming[index].nodeName)) {
    current.replaceChildren(...incoming);
    return;
  }
  children.forEach((child,index) => {
    if (child.nodeType === 1) updatePaneRow(child,incoming[index]);
    else if (child.nodeValue !== incoming[index].nodeValue) child.nodeValue = incoming[index].nodeValue;
  });
}
function updateRecentHeader(current, next) {
  const oldOverlay=current.querySelector('.section-search-overlay'),newOverlay=next.querySelector('.section-search-overlay');
  if (oldOverlay&&newOverlay) updatePaneRow(oldOverlay,newOverlay);
  else if (newOverlay) current.append(newOverlay);
  else oldOverlay?.remove();
  const controls=[...current.querySelectorAll('[data-action]')];
  for (const control of next.querySelectorAll('[data-action]')) {
    const existing=controls.find(element=>Object.entries(control.dataset).every(([key,value])=>element.dataset[key]===value));
    if (existing) {
      const overflowed=existing.hidden&&existing.matches('.recent-project-tools > button, .project-filter-trigger, .recent-status-filters > button, .folder-view-label > button');
      updatePaneRow(existing,control);
      if(overflowed)existing.hidden=true;
    }
  }
  const oldChoices=current.querySelector('.project-choice-list'),newChoices=next.querySelector('.project-choice-list');
  if (oldChoices&&newChoices) updatePaneRow(oldChoices,newChoices);
}
function paneListKey(element, index) {
  if (element.matches('.recent-pinned-list, .recent-pin-header, .recent-pinned-items, .recent-pin-separator, .recent-regular-list, .recent-days-button')) return element.className;
  if (element.matches('.recent-project-group')) return 'recent-project:'+element.dataset.recentProjectGroup;
  if (element.matches('.recent-project-block')) return 'recent-block:'+element.dataset.recentProjectBlock;
  if (element.matches('.project-node')) return 'project-node:'+element.dataset.projectEntry+':'+element.dataset.projectNode+':'+element.dataset.projectBranch;
  if (element.matches('.inline-project-chats')) return 'inline-chats';
  if (element.matches('.folder-node')) return 'project-folder:'+projectDragFolderKey(element);
  if (element.matches('.chat-folder-section')) return 'chat-folder:'+element.firstElementChild?.dataset.chatFolderToggle;
  if (element.dataset.project) return 'project:'+element.dataset.project;
  if (element.dataset.chat) return 'chat:'+element.dataset.chat;
  if (element.matches('.dynamic-project-separator')) return 'separator:'+(element.nextElementSibling?.dataset.recentProjectBlock??element.nextElementSibling?.dataset.chat);
  return element.className+':'+index;
}
function updatePaneList(current, next, keepOrder = false, offset = 0) {
  const previous = [...current.children].slice(offset), incoming = [...next.children].slice(offset);
  const existing = new Map(previous.map((element,index) => [paneListKey(element,index),element]));
  const fresh = new Map(incoming.map((element,index) => [paneListKey(element,index),element]));
  let order = keepOrder ? [...existing.keys()].filter(key => fresh.has(key)).concat([...fresh.keys()].filter(key => !existing.has(key))) : [...fresh.keys()];
  if (keepOrder && current.matches('.project-structure .tree')) {
    const fixed=[...fresh].filter(([,node])=>byProject(node.dataset.projectNode)?.synthetic||isAutoProjectFolderKey(projectDragFolderKey(node))).map(([key])=>key);
    order=[...fixed,...order.filter(key=>!fixed.includes(key))];
  }
  let position = offset;
  for (const key of order) {
    const replacement = fresh.get(key), row = existing.get(key);
    if (!row) current.insertBefore(replacement,current.children[position] || null);
    else {
      if (row.matches('.recent-pinned-list, .recent-pinned-items, .recent-regular-list, .recent-project-block')) {
        updatePaneAttributes(row,replacement);updatePaneList(row,replacement,false);
      } else if (row.matches('.folder-node, .chat-folder-section, .project-node, .recent-project-group')) {
        updatePaneAttributes(row,replacement);
        updatePaneRow(row.firstElementChild,replacement.firstElementChild);
        updatePaneList(row,replacement,row.matches('.chat-folder-section') ? false : keepOrder,1);
      } else if (row.matches('.inline-project-chats')) {
        updatePaneAttributes(row,replacement);
        updatePaneList(row.firstElementChild,replacement.firstElementChild,false);
      } else updatePaneRow(row,replacement);
      if (current.children[position] !== row) current.insertBefore(row,current.children[position] || null);
    }
    position++;
  }
  for (const [key,row] of existing) if (!fresh.has(key)) row.remove();
}
function updateMainPanels(layout, content, background, scopes) {
  const fresh = document.createElement('div');fresh.innerHTML = content;
  const nextPane = fresh.firstElementChild, pane = layout.querySelector('.projects-workspace');
  if (!pane || !nextPane?.matches('.projects-workspace')) return false;
  if(pane.classList.contains('all-chats-workspace')!==nextPane.classList.contains('all-chats-workspace'))return false;
  if(pane.classList.contains('all-chats-workspace')&&Boolean(pane.querySelector('.chats-lower-panel'))!==Boolean(nextPane.querySelector('.chats-lower-panel')))return false;
  updatePaneAttributes(pane,nextPane);
  for (const selector of ['.project-recent-panel','.project-structure','.project-chat-structure','.project-archive-panel','.chats-lower-panel','.main-search-results']) {
    if (scopes && !scopes.includes(selector) && !(selector==='.project-recent-panel'&&scopes.includes('.main-search-bar'))) continue;
    const current = pane.querySelector(selector), next = nextPane.querySelector(selector);
    if (!next) { current?.remove(); continue; }
    if (!current) { pane.append(next); continue; }
    if (current.classList.contains('section-collapsed') !== next.classList.contains('section-collapsed')) { current.replaceWith(next); continue; }
    updatePaneAttributes(current,next);
    const oldHeader = current.querySelector('.folder-view-label, .view-head, .chats-button-row'), newHeader = next.querySelector('.folder-view-label, .view-head, .chats-button-row');
    if (oldHeader && newHeader) {
      if (selector === '.project-recent-panel') updateRecentHeader(oldHeader,newHeader);
      else updatePaneRow(oldHeader,newHeader);
    }
    const oldList = current.querySelector('.scroll, .dynamic-list'), newList = next.querySelector('.scroll, .dynamic-list');
    if (oldList && newList) {
      updatePaneAttributes(oldList,newList);
      updatePaneList(oldList,newList,background && selector === '.project-structure');
    }
    // Search overlays and resize handles sit outside the row lists.
    const extras = [...next.children].filter(element => !element.matches('.folder-view-label, .view-head, .chats-button-row, .scroll, .dynamic-list'));
    const extraClasses = new Set(extras.map(element => element.className));
    for (const child of extras) {
      const own = [...current.children].find(element => element.className === child.className);
      if (own) updatePaneRow(own,child); else current.append(child);
    }
    for (const child of [...current.children].filter(element => element.matches('.section-search-overlay, .chat-column-resizer'))) {
      if (!extraClasses.has(child.className)) child.remove();
    }
  }
  if(pane.classList.contains('all-chats-workspace')){
    const current=pane.querySelector(':scope > .unified-search-bar'),next=nextPane.querySelector(':scope > .unified-search-bar');
    if(current&&next)updatePaneRow(current,next);else if(next)pane.prepend(next);else current?.remove();
  }
  return true;
}
const chatVisualKey = ({executionMs,generation,metricsRevision,usageSourceRevision,rolloutPath,...chat}) => JSON.stringify(chat);
const chatStructureKey = chat => JSON.stringify([chat.projectId,chat.folder,chat.title,structureChatUpdatedAt(chat),chat.codexPinned,chat.starred,effectiveReasons(chat)]);
function patchActivityHeader(row,activity,count) {
  const wanted=new Set(activity.className.split(/\s+/).filter(Boolean));
  for(const name of ['has-working','needs-attention','activity-recent','activity-aging','activity-old'])row.classList.toggle(name,wanted.has(name));
  if(row.title!==activity.title)row.title=activity.title;
  const label=row.querySelector('.row-label'),total=label?.querySelector(':scope > .count');
  if(total&&count!=null&&total.textContent.trim()!==String(count))total.textContent=String(count);
  const markup=projectActivityBadges(activity),old=label?.querySelector(':scope > .project-status-end');
  if((old?.outerHTML||'')!==markup){const fresh=document.createElement('div');fresh.innerHTML=markup;if(old){if(fresh.firstElementChild)old.replaceWith(fresh.firstElementChild);else old.remove();}else if(fresh.firstElementChild)label?.append(fresh.firstElementChild);}
}
function refreshSourceChatViews(changes) {
  for(const {before,chat} of changes){
    const old=chatTurnConfig(before),next=chatTurnConfig(chat);
    if(old.model===next.model&&old.effort===next.effort)continue;
    updateChatModelLabels(chat);
  }
  if(changes.some(({before,chat})=>before.codexPinned!==chat.codexPinned||chat.codexPinned&&before.projectId!==chat.projectId)&&syncRecentPinOrder())savePreferences();
  syncRecentStatusOrder(changes.map(({chat})=>chat));
  const visible=changes.filter(({before,chat})=>chatVisualKey(before)!==chatVisualKey(chat));
  if(!visible.length){
    const current=new Map(changes.map(({chat})=>[chat.id,chat]));
    for(const row of conversationRows())if(current.has(row.dataset.chat)){
      const cell=row.querySelector('.chat-work-cell'),fresh=document.createElement('div');fresh.innerHTML=chatWorkCell(current.get(row.dataset.chat),true);if(cell)updatePaneRow(cell,fresh.firstElementChild);
    }
    updateWorkingClocks();return;
  }
  const projectIds=new Set(visible.flatMap(({before,chat})=>[before.projectId,chat.projectId])),changed=new Map(visible.map(({chat})=>[chat.id,chat]));
  const reorder=new Set(visible.filter(({before,chat})=>chatStructureKey(before)!==chatStructureKey(chat)).flatMap(({before,chat})=>[before.projectId,chat.projectId]));
  if (state.chatParents.size) {
    const related=new Set([...state.chatParents.keys(),...state.chatParents.values()]);
    for (const {before,chat} of visible) if (related.has(chat.id)) {reorder.add(before.projectId);reorder.add(chat.projectId);}
  }
  for(const list of document.querySelectorAll('.projects-workspace .project-chat-list[data-project-id]')){
    if(!projectIds.has(list.dataset.projectId))continue;
    if(reorder.has(list.dataset.projectId)){const fresh=document.createElement('div');fresh.innerHTML=projectChatList(list.dataset.projectId,list.dataset.chatEntry);updatePaneList(list,fresh,false);}
    else for(const row of list.querySelectorAll('.chat-row'))if(changed.has(row.dataset.chat)){const fresh=document.createElement('div');fresh.innerHTML=chatRow(changed.get(row.dataset.chat));updatePaneRow(row,fresh.firstElementChild);}
    const active=projectChats(list.dataset.projectId).filter(chat=>!effectiveReasons(chat).length);
    for(const row of list.querySelectorAll('.chat-folder-head')){
      const key=row.dataset.chatFolderToggle,pin=key===autoChatPinKey(list.dataset.projectId),path=chatFolderName(key),members=active.filter(chat=>pin?chatPinned(chat)||chatStarred(chat):chat.folder===path||chat.folder.startsWith(path+'/'));
      patchActivityHeader(row,activitySummary(members),pin?members.length:members.filter(chat=>chat.folder===path).length);
    }
  }
  for(const row of document.querySelectorAll('.project-structure .project-row'))if(projectIds.has(row.dataset.project)){
    const project=byProject(row.dataset.project);if(!project)continue;syncProjectRegion(project);
    const node=row.closest('.project-node'),fresh=document.createElement('div');fresh.innerHTML=projectRow(project,Number(row.style.getPropertyValue('--depth'))||0,false,false,true,'',node?.dataset.projectBranch||'',node?.dataset.projectEntry||'normal');updatePaneRow(row,fresh.firstElementChild);
  }
  for(const row of document.querySelectorAll('.project-structure .folder-row')){
    const key=row.dataset.folderKey||row.dataset.dragFolder;
    const members=projects.filter(project=>!project.synthetic&&(key===AUTO_PROJECT_PIN_KEY?project.codexPinned||projectStarred(project):key===AUTO_PROJECT_FOLDER_KEY?!projectFolders(project).length:projectFolders(project).some(path=>path===key||path.startsWith(key+'/'))));
    if(!members.some(project=>projectIds.has(project.id)))continue;
    const ids=new Set(members.map(project=>project.id));patchActivityHeader(row,activitySummary(chats.filter(chat=>ids.has(chat.projectId))),members.length);
  }
  const scopes=['.project-recent-panel'];
  if(state.mainSearchOpen)scopes.push('.main-search-results');
  if(state.projectArchiveOpen&&reorder.has(state.projectId))scopes.push('.project-archive-panel');
  render(true,scopes);
  if(reorder.has(state.projectId)&&visible.some(({before,chat})=>
    (before.projectId===state.projectId&&effectiveReasons(before).length>0)!==(chat.projectId===state.projectId&&effectiveReasons(chat).length>0)))syncProjectChatButtons();
}
let mainPanelLanguage = '';
let mainSelectionKey = '';
let structureSelectionKey = null;
let recentSelection = null;
function toggleAllChats() {
  chatNavigation.invalidate();pendingLinkedFocus=[];linkedFocusGeneration++;
  const layout=document.querySelector('#app > .layout');
  if(!state.allChatsOpen){
    const fields=['settingsOpen','tab','projectId','selectedChatId','selectedProjectFolder','selectedChatFolder','projectTreeLocation','openProjectId','openProjectBranch','selectedProjectIds','selectedChatIds','openFolders','openChatFolders','openPinnedChatFolders','openPinnedProjectIds','collapsedChatBranches','openStructureChatBranches','projectQuery','projectChatQuery','chatTimelineOpen','projectTimelineOpen','projectArchiveOpen','mainSearchOpen','mainSearchQuery','mainSearchScope','recentQuery','recentProjectColumnVisible',...RECENT_CONTROL_FIELDS];
    allChatsReturn={pane:layout?.firstElementChild,values:Object.fromEntries(fields.map(key=>[key,structuredClone(state[key])])),recentSelection,readHolds:structuredClone(recentReadHolds),readKey:recentReadViewKey,statusView:structuredClone(recentStatusView),projectFolds:new Set(recentCollapsedProjects),pinnedCollapsed:recentPinnedCollapsed,pinnedScrollTop:recentPinnedScrollTop,scroll:[...(layout?.querySelectorAll('.scroll, .dynamic-list, .recycle-list, .archive-list')||[])].map(element=>({element,top:element.scrollTop,left:element.scrollLeft}))};
    Object.assign(state,recentControls(state.allChatsControls));
    state.recentProjectColumnVisible=['blocks','flat'].includes(state.recentProjectMode);
    state.allChatsOpen=true;state.settingsOpen=false;state.mainSearchOpen=false;state.mainSearchQuery='';state.recentQuery='';
  }else{
    state.allChatsControls=recentControls(state);
    state.allChatsOpen=false;
    if(allChatsReturn){
      Object.assign(state,allChatsReturn.values);recentSelection=allChatsReturn.recentSelection;
      recentReadHolds.clear();for(const [id,hold] of allChatsReturn.readHolds)recentReadHolds.set(id,hold);
      recentReadViewKey=allChatsReturn.readKey;recentStatusView=allChatsReturn.statusView;
      recentCollapsedProjects.clear();
      for(const id of allChatsReturn.projectFolds)recentCollapsedProjects.add(id);
      recentPinnedCollapsed=allChatsReturn.pinnedCollapsed;
      recentPinnedScrollTop=allChatsReturn.pinnedScrollTop;
      if(state.selectedChatId&&!chats.some(chat=>chat.id===state.selectedChatId))state.selectedChatId='';
      state.selectedChatIds=new Set([...state.selectedChatIds].filter(id=>chats.some(chat=>chat.id===id)));
      if(allChatsReturn.pane&&layout)layout.replaceChildren(allChatsReturn.pane);
      for(const {element,top,left} of allChatsReturn.scroll){element.scrollTop=top;element.scrollLeft=left;}
      allChatsReturn=null;
    }
  }
  render();
}
const recentSelectedId = () => recentSelection?.baseId===state.selectedChatId ? recentSelection.id : state.selectedChatId;
function selectRecentChat(chat) {
  const released=[...recentReadHolds.keys()].some(id=>id!==chat.id);
  if(released)recentReadHolds.clear();
  recentSelection={id:chat.id,baseId:state.selectedChatId};
  for(const row of document.querySelectorAll('.project-recent-list .chat-row')){
    const selected=row.dataset.chat===chat.id;row.classList.toggle('selected',selected);row.setAttribute('aria-selected',String(selected));
  }
  return released;
}
function syncMainSelection() {
  if(recentSelection&&recentSelection.baseId!==state.selectedChatId)recentSelection=null;
  const structureKey=JSON.stringify([state.selectedChatId,state.selectedChatFolder]);
  if(structureKey!==structureSelectionKey){
    const changed=structureSelectionKey!==null;
    structureSelectionKey=structureKey;
    if(changed&&state.chatParents.size)refreshChatLists();
  }
  const key=JSON.stringify([state.projectId,state.selectedChatId,recentSelection?.id,state.selectedProjectFolder,state.selectedChatFolder,[...state.selectedProjectIds],[...state.selectedChatIds],state.projectTreeLocation]);
  if(key===mainSelectionKey)return;mainSelectionKey=key;
  for(const row of document.querySelectorAll('.projects-workspace .chat-row')){
    const selected=state.selectedChatIds.size?state.selectedChatIds.has(row.dataset.chat):recentSelection&&row.closest('.project-recent-list')?recentSelection.id===row.dataset.chat:!state.selectedChatFolder&&state.selectedChatId===row.dataset.chat;
    row.classList.toggle('selected',selected);if(row.getAttribute('aria-selected')!==String(selected))row.setAttribute('aria-selected',String(selected));
  }
  for(const row of document.querySelectorAll('.project-structure .project-row')){
    const node=row.closest('.project-node'),project=byProject(row.dataset.project),branch=node?.dataset.projectEntry==='pin'?AUTO_PROJECT_PIN_KEY:project?.synthetic?'':node?.dataset.projectBranch||AUTO_PROJECT_FOLDER_KEY;
    const selected=state.selectedProjectIds.size?state.selectedProjectIds.has(row.dataset.project):state.projectId===row.dataset.project&&selectedProjectTreeBranch()===branch;
    row.classList.toggle('selected',selected);if(row.getAttribute('aria-selected')!==String(selected))row.setAttribute('aria-selected',String(selected));
  }
  for(const row of document.querySelectorAll('.project-structure .folder-row')){
    const key=row.dataset.dragFolder||row.dataset.folderKey;row.classList.toggle('selected',Boolean(row.dataset.dragFolder&&state.selectedProjectFolder===key));row.classList.toggle('project-ancestor-selected',projectFolderActive(key));
  }
  for(const row of document.querySelectorAll('.projects-workspace .chat-folder-head'))row.classList.toggle('selected',state.selectedChatFolder===row.dataset.chatFolderToggle);
  syncProjectChatButtons();
}
function syncProjectChatButtons() {
  const header=document.querySelector('.project-structure > .folder-view-label');if(!header)return;
  const fresh=document.createElement('div');fresh.innerHTML=projectChatButtons();
  for(const button of fresh.children){const current=header?.querySelector('[data-action="'+button.dataset.action+'"]');if(current)updatePaneRow(current,button);}
}
function refreshProjectBoxes(ids) {
  for(const node of document.querySelectorAll('.project-structure .project-node'))if(ids.has(node.dataset.projectNode)){
    const project=byProject(node.dataset.projectNode);if(!project)continue;
    const depth=Number(node.firstElementChild.style.getPropertyValue('--depth'))||0,entry=node.dataset.projectEntry,branch=node.dataset.projectBranch;
    const fresh=document.createElement('div');fresh.innerHTML=projectRow(project,depth,false,false,true,'',branch,entry);updatePaneRow(node.firstElementChild,fresh.firstElementChild);
    const current=node.querySelector(':scope > .inline-project-chats'),open=state.projectChatLayout==='inline'&&projectBoxOpen(project,entry,branch);
    if(!open)current?.remove();else if(!current){fresh.innerHTML=inlineProjectChats(project.id,entry,depth);node.append(fresh.firstElementChild);}
  }
}
function refreshChatLists(projectId = null, entry = null) {
  for(const list of document.querySelectorAll('.projects-workspace .project-chat-list[data-project-id]')){
    if(projectId!==null&&list.dataset.projectId!==projectId||entry!==null&&list.dataset.chatEntry!==entry)continue;
    const fresh=document.createElement('div');fresh.innerHTML=projectChatList(list.dataset.projectId,list.dataset.chatEntry);updatePaneList(list,fresh,false);
  }
}
function render(background = false, scopes = null) {
  const root=document.getElementById('app'),titlebar=root.querySelector?.(':scope > .window-titlebar'),layout=root.querySelector?.(':scope > .layout');
  if(scopes&&(state.allChatsOpen||state.settingsOpen||mainPanelLanguage!==language()||!layout?.querySelector('.projects-workspace')))scopes=null;
  const focused = document.activeElement;
  const focusData = focused?.dataset ? {...focused.dataset} : null;
  const detailKey = el => `${el.className}:${el.closest('[data-panel-scope]')?.dataset.panelScope || ''}`;
  const openDetails = [...document.querySelectorAll('details[open]')].map(detailKey);
  const openPicker = document.querySelector('.picker-menu:not([hidden])')?.closest('.picker');
  const pickerId = openPicker?.dataset.picker;
  const pickerQuery = openPicker?.querySelector('[data-input="picker-query"]')?.value || '';
  const selection = Number.isInteger(focused?.selectionStart) ? {start:focused.selectionStart,end:focused.selectionEnd,direction:focused.selectionDirection} : null;
  // Scoped updates retain their list nodes and native scroll state.
  const retainedScroll = scopes ? [] : [...document.querySelectorAll('.scroll, .dynamic-list, .recycle-list, .archive-list')].map(element => ({element,top:element.scrollTop,left:element.scrollLeft}));
  const retainedElements=new Set(retainedScroll.map(({element})=>element));
  applyTheme();
  const dateBars=state.showDateBars?'on':'off';
  if(document.documentElement.dataset.dateBars!==dateBars)document.documentElement.dataset.dateBars=dateBars;
  applyFontSize();
  const lang=language() === 'en' ? 'en' : 'zh-CN';if(document.documentElement.lang!==lang)document.documentElement.lang=lang;
  if(document.documentElement.dataset.runtime!=='native')document.documentElement.dataset.runtime='native';
  if(isRadarWindow){document.body.classList.add('radar-window');radarView?.afterRender();return;}
  if (isChatTreePickerWindow) return;
  if (isUsageWindow) {
    document.body.classList.add('usage-window');
    return;
  }
  if (isMetricsWindow) {
    document.body.classList.add('metrics-window');
    return;
  }
  if (isPreviewWindow) {
    document.body.classList.add('preview-window');
    return;
  }
  if(syncCalendarDate())scopes=null;
  const recentRows = projectRecentBaseChats();
  const projectOrderChanged = syncRecentProjectOrder(recentRows);
  recentWindowSignature=recentRangeSignature(recentRows);
  applyChatLeadWidth();
  state.tab = state.allChatsOpen?'timeline':'project';
  const content = state.settingsOpen ? renderSettingsPane() : state.allChatsOpen?renderChatPane():renderProjectPane(scopes);
  if(titlebar&&layout&&root.querySelector(':scope > .statusbar')) {
    if (!background) {
      const heading = document.createElement('div');heading.innerHTML=renderTitlebar();
      updatePaneRow(titlebar,heading.firstElementChild);
    }
    const partial = mainPanelLanguage === language() && updateMainPanels(layout,content,background,scopes);
    if (!partial) layout.outerHTML=ui`<div class="layout single-pane">${content}</div>`;
    updateStatusChat();updateSyncStatus();
    const quota=root.querySelector('.status-quota'),markup=quotaMarkup();
    if(quota&&quota.innerHTML!==markup)quota.innerHTML=markup;
  } else root.innerHTML=ui`${renderTitlebar()}<div class="layout single-pane">${content}</div>${renderStatusbar()}`;
  mainPanelLanguage = language();
  syncDisplayControls();
  radarView?.afterRender();
  syncMainSelection();
  const searchButton=document.querySelector('.window-titlebar [data-action="toggle-main-search"]');
  if(searchButton&&state.mainSearchOpen)root.style.setProperty('--main-search-left',`${searchButton.getBoundingClientRect().left-root.getBoundingClientRect().left}px`);
  searchButton?.classList.toggle('active',state.mainSearchOpen);
  if(searchButton&&searchButton.getAttribute('aria-pressed')!==String(state.mainSearchOpen))searchButton.setAttribute('aria-pressed',String(state.mainSearchOpen));
  const recentHeader = document.querySelector('.project-recent-panel > .folder-view-label');
  if(recentHeader)syncRecentHeaderMeasure(recentHeader,!scopes||scopes.includes('.project-recent-panel'));
  if (pickerId) {
    const picker = [...document.querySelectorAll('.picker')].find(element => element.dataset.picker === pickerId);
    const menu = picker?.querySelector('.picker-menu');
    if (menu) {
      menu.hidden = false;
      picker.querySelector('.picker-trigger')?.setAttribute('aria-expanded','true');
      menu.classList.toggle('open-up', menu.getBoundingClientRect().bottom > window.innerHeight - 6);
      const input = menu.querySelector('[data-input="picker-query"]');
      if (input) {
        if (input.value !== pickerQuery) input.value = pickerQuery;
        const query = pickerQuery.trim().toLocaleLowerCase('zh-CN');
        menu.querySelectorAll('.project-choice').forEach(row => { row.hidden = Boolean(query && !row.textContent.toLocaleLowerCase('zh-CN').includes(query)); });
      }
    }
  }
  if(!scopes)document.querySelectorAll('.scroll, .dynamic-list, .recycle-list, .archive-list').forEach((element,index)=>{if(!retainedElements.has(element)&&element.scrollTop!==(retainedScroll[index]?.top||0))element.scrollTop=retainedScroll[index]?.top||0;});
  for (const {element,top,left} of retainedScroll) if (element.isConnected) { if(element.scrollTop!==top)element.scrollTop=top;if(element.scrollLeft!==left)element.scrollLeft=left; }
  if (!background || !state.allChatsOpen && projectOrderChanged) savePreferences();
  if (!background) saveFolders();
  for (const el of document.querySelectorAll('details')) if (!el.hidden && openDetails.includes(detailKey(el))) el.open = true;
  if (focused?.isConnected === false && focusData && Object.keys(focusData).length && focused.id !== 'context-menu' && !focused.closest?.('#context-menu')) {
    const match = [...document.querySelectorAll('button, input, [tabindex]')].find(el => el.tagName === focused.tagName && Object.entries(focusData).every(([key,value]) => el.dataset[key] === value));
    match?.focus({preventScroll:true});
    if (selection) match?.setSelectionRange?.(selection.start,selection.end,selection.direction);
  }
  const targets = pendingLinkedFocus;
  pendingLinkedFocus = [];
  const focusGeneration=linkedFocusGeneration,focusRevisionAtSchedule=focusRevision;
  const currentFocus=()=>focusGeneration===linkedFocusGeneration&&focusRevision===focusRevisionAtSchedule&&!sourceRefreshBlocked();
  if (targets.length) requestAnimationFrame(() => {
    if(!currentFocus())return;
    const chatId=targets.findLast(target=>target.kind==='chat')?.id;
    if(chatId&&hoveredChatId!==chatId){hoveredChatId=chatId;updateStatusChat();}
    // Commit selection first; measure after the browser has laid out the changed lists.
    requestAnimationFrame(()=>{
    if(!currentFocus())return;
    const viewports=new Map();
    for(const target of targets){
      const rows=[...document.querySelectorAll(ui`${target.container} [data-${target.kind}]`)].filter(element=>element.dataset[target.kind]===target.id);
      const row=rows.find(element=>!element.closest('[data-pin-folder]'))||rows[0];
      if(!row){queueLinkedFocus(target.container,target.kind,target.id);continue;}
      const viewport=row.closest('.scroll');viewports.set(viewport||row,{row,viewport});
    }
    // Read every viewport before scrolling; an inline chat supersedes its project in the same tree.
    const plans=[...viewports.values()].map(({row,viewport})=>{const bounds=row.getBoundingClientRect(),area=viewport?.getBoundingClientRect();return {row,scroll:!area||bounds.top<area.top||bounds.bottom>area.bottom||bounds.left<area.left||bounds.right>area.right};});
    for(const {row,scroll} of plans){if(scroll)row.scrollIntoView({block:'nearest'});if(document.activeElement!==row)row.focus({preventScroll:true});}
    });
  });
  if (!scopes || scopes.some(scope=>['.project-recent-panel','.project-structure','.project-chat-structure','.project-archive-panel','.main-search-results'].includes(scope))) {
    void refreshRecentTiers();void refreshVisibleChatModels();
    refreshRecentTitleTotals();
  }
}

function focusInput(name, caret) {
  requestAnimationFrame(() => {
    const input = document.querySelector(ui`[data-input="${name}"]`);
    input?.focus();
    if (typeof caret === "number") input?.setSelectionRange(caret, caret);
  });
}

let toastCopyText = '';
function showToast(title, copy, type = "info", actions = "") {
  const warning = type === 'warning' || type === 'warn';
  if (type !== 'error' && !warning) return;
  const toast = document.getElementById("toast");
  toastCopyText = ui`${title}\n${copy}`;
  if (!actions) actions = ui`<button class="icon-button" data-toast-action="copy" title="${t('复制')}" aria-label="${t('复制')}">${icon('copy')}</button><button class="icon-button" data-toast-action="close" title="${t('关闭')}" aria-label="${t('关闭')}">${icon('x')}</button>`;
  toast.className = ui`toast ${warning ? 'warning' : 'error'}`;
  toast.title = ui`${title} · ${copy}`;
  toast.innerHTML = ui`<div class="toast-title">${esc(title)}</div><div class="toast-copy">${esc(copy)}</div>${actions ? ui`<div class="toast-actions">${actions}</div>` : ""}`;
  requestAnimationFrame(() => toast.classList.add("show"));
}
document.addEventListener('click', event => {
  const action = event.target.closest('[data-toast-action]')?.dataset.toastAction;
  if (action === 'close') document.getElementById('toast')?.classList.remove('show');
  if (action === 'copy') void navigator.clipboard?.writeText(toastCopyText);
});

let codexActionInFlight = false;
let codexActionChatId = '';
async function openChat(chat) {
  rememberRecentRead(chat);
  return chatNavigation.open(chat.id);
}
async function openChatTarget(chat, navigate = false, isCurrent = ()=>true) {
  let opened=false,navigated=false;
  const readHold=recentReadHolds.get(chat.id),before={...chat};
  const cancelFollow=nativeInvoke?desktopFollow.request(chat.id):null;
  pendingLinkedFocus=[];linkedFocusGeneration++;
  try {
    if (nativeInvoke) await nativeInvoke('open_chat', {threadId:chat.id});
    opened=true;
    if(navigate&&isCurrent()) {
      navigated=true;
      state.selectedChatIds.clear();state.selectedChatId=chat.id;state.chatSelectionAnchor=chat.id;
      state.selectedChatFolder='';state.projectId=chat.projectId;
      void loadSelectedChatMetrics(chat.id);
      expandChatPath(chat);
      if(state.projectRecentLinked)revealChatInStructure(chat,false);
    }
    if (chat.localDiagnostic?.source === 'open-chat') {
      chat.localDiagnostic = null;
      chat.error = Boolean(chat.diagnostic);
      chat.errorAt = chat.diagnostic?.at || 0;
      if (!chat.error) { chat.errorSeen = false; chat.errorReadKey = ''; }
    }
    const key = chatErrorKey(chat);
    if (key) {
      chat.errorReadKey = key;
      chat.errorSeen = true;
      chat.codexUnread = false;
      chat.attentionAt = 0;
      chat.openedAt = Date.now();
      chat.region = chatRegion(chat);
      chat.regionEnteredAt = Date.now();
      saveFolders();
    }
    if (!nativeInvoke) chat.attentionAt = 0;
    else {
      void loadNativeSnapshot();
    }
  } catch (error) {
    cancelFollow?.();
    if(readHold&&recentReadHolds.get(chat.id)===readHold)recentReadHolds.delete(chat.id);
    opened=false;
    chat.error = true;
    chat.errorSeen = false;
    chat.errorReadKey = '';
    chat.errorAt = Date.now();
    chat.localDiagnostic = {kind:'other',severity:'error',message:String(error),at:chat.errorAt,source:'open-chat'};
    chat.region = chatRegion(chat);
    chat.regionEnteredAt = chat.errorAt;
    showToast(t('无法请求 Codex 打开'),String(error),'error');
  }
  if(chatVisualKey(before)!==chatVisualKey(chat))refreshSourceChatViews([{before,chat}]);else if(navigated)render(true,[]);
  return opened;
}
async function runCodexChatAction(chat, action, title = null, projectId = null) {
  const unavailable = codexActionUnavailable(chat, action);
  if (unavailable) { showToast(t('操作不可用'), unavailable, 'error'); return; }
  if (codexActionInFlight) { showToast(t('Codex 操作进行中'), t('请等待当前操作完成。'), 'warning'); return; }
  if (action === 'rename' && title == null) {
    showAppPrompt({
      title: t('重命名对话'),
      value: chat.title,
      submit: t('重命名'),
      iconName: 'edit',
      onSubmit(next) {
        const name = next.trim();
        if (!name || name === chat.title) return;
        void runCodexChatAction(chat, 'rename', name);
      }
    });
    return;
  }
  if (action === 'rename' && (!title || title === chat.title)) return;
  const enabled = action === 'pin' ? !chat.codexPinned : action === 'archive' ? !chat.sourceArchived : null;
  codexActionInFlight = true;
  codexActionChatId = chat.id;
  render();
  try {
    await nativeInvoke('run_codex_action', {threadId:chat.id, action, title, enabled, projectId, settleDelayMs:1000});
    nativeSourceSignature = '';
    await loadNativeSnapshot();
  } catch (error) { showToast(t('Codex 操作失败'), String(error), 'error'); }
  finally { codexActionInFlight = false; codexActionChatId = ''; render(); }
}
function confirmChatDelete(chat) {
  if(!chat)return;
  showAppConfirm({title:t('永久删除对话？'),copy:chat.title,submit:t('永久删除'),focusCancel:true,onConfirm(){void runCodexChatAction(chat,'delete');}});
}
async function runCodexProjectPin(project) {
  if (!project || project.synthetic || codexActionInFlight) return;
  if (!nativeInvoke || !codexMcpEnabled) { showToast(t('操作不可用'), t(!nativeInvoke ? '桌面运行时不可用' : '请先在设置中启用 Codex MCP 操作'), 'error'); return; }
  codexActionInFlight = true;
  codexActionChatId = project.id;
  render();
  try {
    await nativeInvoke('run_project_pin',{projectId:project.id,enabled:!project.codexPinned});
    nativeSourceSignature = '';
    await loadNativeSnapshot();
  } catch (error) { showToast(t('Codex 操作失败'),String(error),'error'); }
  finally { codexActionInFlight = false; codexActionChatId = ''; render(); }
}

function createChatFolder(parent = '', value = '', projectId = state.projectId, entry = 'normal') {
  const name = value.trim();
  if (!name) return;
  if (name.includes("/") || name.includes("\\")) {
    showToast(t("无法创建文件夹"), t("文件夹名称不能包含斜杠。"), "error");
    return;
  }
  if (isReservedFolderName(name)) {
    showToast(t("无法创建文件夹"), ui`“${name}”${t("是自动归类文件夹。")}`, "error");
    return;
  }
  const path = parent ? `${parent}/${name}` : name;
  const key = chatFolderKey(projectId, path);
  state.localChatFolders = new Set([key,...state.localChatFolders]);
  state.recycledChatFolders.delete(key);
  saveFolders();
}

function renameChatFolder(key) {
  if (!key || String(key).startsWith('auto:')) return;
  const leaf = chatFolderName(key).split('/').pop();
  showAppPrompt({
    title: t('重命名对话文件夹'),
    value: leaf,
    submit: t('重命名'),
    iconName: 'edit',
    onSubmit(name) {
      applyChatFolderRename(key, name);
      render();
    }
  });
}
function applyChatFolderRename(key, raw) {
  const oldName = chatFolderName(key);
  const projectId = key.split(CHAT_FOLDER_SEPARATOR)[0];
  const leaf = oldName.split('/').pop();
  const name = raw.trim();
  if (!name || name === leaf) return;
  if (name.includes("/") || name.includes("\\")) {
    showToast(t("无法重命名文件夹"), t("文件夹名称不能包含斜杠。"), "error");
    return;
  }
  if (isReservedFolderName(name)) {
    showToast(t("无法重命名文件夹"), ui`“${name}”${t("是自动归类文件夹。")}`, "error");
    return;
  }
  const parent = oldName.includes('/') ? oldName.slice(0,oldName.lastIndexOf('/')) : '';
  const next = parent ? `${parent}/${name}` : name;
  const rewrite = value => value === oldName || value.startsWith(oldName + '/') ? next + value.slice(oldName.length) : value;
  for (const set of [state.localChatFolders, state.recycledChatFolders, state.openChatFolders, state.openPinnedChatFolders]) {
    const values = [...set]; set.clear();
    for (const value of values) set.add(value.startsWith(projectId + CHAT_FOLDER_SEPARATOR) ? chatFolderKey(projectId,rewrite(chatFolderName(value))) : value);
  }
  for (const chat of chats) if (chat.projectId === projectId) chat.folder = rewrite(chat.folder);
  if (state.selectedChatFolder.startsWith(projectId + CHAT_FOLDER_SEPARATOR)) state.selectedChatFolder = chatFolderKey(projectId,rewrite(chatFolderName(state.selectedChatFolder)));
}

function recycleChatFolder(key) {
  const projectId = key.split(CHAT_FOLDER_SEPARATOR)[0], folder = chatFolderName(key);
  for (const candidate of state.localChatFolders) if (candidate.startsWith(projectId + CHAT_FOLDER_SEPARATOR) && (chatFolderName(candidate) === folder || chatFolderName(candidate).startsWith(folder + '/'))) state.recycledChatFolders.add(candidate);
  state.openChatFolders.add(key);
}

function restoreChatFolder(key) {
  const projectId = key.split(CHAT_FOLDER_SEPARATOR)[0], folder = chatFolderName(key);
  for (const candidate of [...state.recycledChatFolders]) if (candidate.startsWith(projectId + CHAT_FOLDER_SEPARATOR) && (chatFolderName(candidate) === folder || chatFolderName(candidate).startsWith(folder + '/'))) state.recycledChatFolders.delete(candidate);
  state.openChatFolders.add(key);
}

function hideContextMenu() {
  document.getElementById("context-menu").hidden = true;
  delete document.getElementById('context-menu').dataset.display;
  syncDisplayControls();
  document.querySelector('[data-action="app-menu"]')?.setAttribute('aria-expanded','false');
}
if (nativeWindow) void nativeWindow.onFocusChanged(({payload:focused}) => {
  if (!focused) hideContextMenu();
  else if (!isAuxiliaryWindow) refreshRecentWindow();
});

function createProjectFolder(parent = '', value = '') {
  const name = value.trim();
  if (!name) return;
  if (/[\\/\u0000-\u001f]/.test(name)) { showToast(t('无法创建文件夹'),t('文件夹名称不能包含斜杠或控制字符'),'error'); return; }
  if (isReservedFolderName(name)) {
    showToast(t('无法创建文件夹'), ui`“${name}”${t('是自动归类文件夹。')}`, 'error');
    return;
  }
  const path = parent ? `${parent}/${name}` : name;
  state.localProjectFolders = new Set([path,...state.localProjectFolders]); state.openFolders.add(path); saveFolders();
}
function deleteProjectFolder(path) {
  if (!path || isAutoProjectFolderKey(path)) return;
  const prefix = path + '/';
  for (const project of projects) {
    const next = projectFolders(project).filter(folder => folder !== path && !folder.startsWith(prefix));
    if (next.length !== projectFolders(project).length) {
      project.folders = next;
      project.folder = next[0] || '';
    }
  }
  state.localProjectFolders = new Set([...state.localProjectFolders].filter(folder => folder !== path && !folder.startsWith(prefix)));
  state.openFolders = new Set([...state.openFolders].filter(folder => folder !== path && !folder.startsWith(prefix)));
  if (state.selectedProjectFolder === path || state.selectedProjectFolder.startsWith(prefix)) state.selectedProjectFolder = '';
  state.openFolders.add(AUTO_PROJECT_FOLDER_KEY);
  saveFolders();
}
function deleteChatFolder(key) {
  if (!key || key.startsWith('auto:')) return;
  const projectId = key.split(CHAT_FOLDER_SEPARATOR)[0], folder = chatFolderName(key);
  if (!projectId || !folder) return;
  const prefix = folder + '/';
  for (const chat of chats) if (chat.projectId === projectId && (chat.folder === folder || chat.folder.startsWith(prefix))) chat.folder = '';
  for (const set of [state.localChatFolders, state.recycledChatFolders, state.openChatFolders, state.openPinnedChatFolders]) {
    for (const candidate of [...set]) {
      if (!candidate.startsWith(projectId + CHAT_FOLDER_SEPARATOR)) continue;
      const name = chatFolderName(candidate);
      if (name === folder || name.startsWith(prefix)) set.delete(candidate);
    }
  }
  if (state.selectedChatFolder === key || (state.selectedChatFolder.startsWith(projectId + CHAT_FOLDER_SEPARATOR) && (chatFolderName(state.selectedChatFolder) === folder || chatFolderName(state.selectedChatFolder).startsWith(prefix)))) state.selectedChatFolder = '';
  saveFolders();
}

const rewritePathPrefix = (value, from, to) => value === from || value.startsWith(from + '/') ? to + value.slice(from.length) : value;
const folderParent = path => {
  if (!path) return null;
  const at = path.lastIndexOf('/');
  return at < 0 ? '' : path.slice(0, at);
};
function folderSiblings(folders, parent) {
  return folders.filter(path => folderParent(path) === parent);
}
function nextFolderSibling(folders, path) {
  const siblings = folderSiblings(folders, folderParent(path));
  const index = siblings.indexOf(path);
  return index >= 0 ? siblings[index + 1] || null : null;
}
function reorderFolderList(folders, from, beforePath) {
  const parent = folderParent(from);
  if (beforePath != null && folderParent(beforePath) !== parent) return folders;
  const siblings = folderSiblings(folders, parent).filter(path => path !== from);
  let insertAt = beforePath ? siblings.indexOf(beforePath) : siblings.length;
  if (insertAt < 0) insertAt = siblings.length;
  siblings.splice(insertAt, 0, from);
  const merged = [];
  let inserted = false;
  for (const path of folders) {
    if (folderParent(path) !== parent) {
      merged.push(path);
      continue;
    }
    if (!inserted) {
      merged.push(...siblings);
      inserted = true;
    }
  }
  if (!inserted) merged.push(...siblings);
  return [...new Set(merged)];
}
function reorderProjectFolder(from, target, mode) {
  if (!isCustomProjectFolder(from)||!isCustomProjectFolder(target)||from===target||!['before','after'].includes(mode)) return false;
  const parent=folderParent(from);
  if(folderParent(target)!==parent)return false;
  const tree=buildTree(projects.filter(project=>!project.synthetic),state.localProjectFolders);
  const node=parent?parent.split('/').reduce((branch,name)=>branch?.folders.get(name),tree):tree;
  if(!node)return false;
  const siblings=sortFolderEntries([...node.folders],parent).map(([name])=>parent?parent+'/'+name:name);
  if(!siblings.includes(from)||!siblings.includes(target))return false;
  const remaining=siblings.filter(path=>path!==from);
  const insertAt=remaining.indexOf(target)+Number(mode==='after');
  if(insertAt===siblings.indexOf(from))return false;
  const listed=[...new Set([...state.localProjectFolders,...siblings])];
  state.localProjectFolders = new Set(reorderFolderList(listed,from,remaining[insertAt]??null));
  saveFolders();
  return true;
}
function reorderChatFolder(key, beforeKey) {
  if (!key || key === beforeKey || key.startsWith('auto:')) return false;
  const projectId = key.split(CHAT_FOLDER_SEPARATOR)[0];
  const from = chatFolderName(key);
  const beforeName = beforeKey && !String(beforeKey).startsWith('auto:') ? chatFolderName(beforeKey) : null;
  const names = [...state.localChatFolders].filter(item => item.startsWith(projectId + CHAT_FOLDER_SEPARATOR)).map(chatFolderName);
  const reordered = reorderFolderList(names, from, beforeName);
  const others = [...state.localChatFolders].filter(item => !item.startsWith(projectId + CHAT_FOLDER_SEPARATOR));
  state.localChatFolders = new Set([...others, ...reordered.map(name => chatFolderKey(projectId, name))]);
  saveFolders();
  return true;
}
function folderMoveBefore(siblings, index, delta) {
  const toTop = delta === 'top', toBottom = delta === 'bottom';
  const step = toTop || toBottom ? 0 : Number(delta);
  if (index < 0) return { ok: false };
  if (toTop) return index === 0 ? { ok: false } : { ok: true, before: siblings[0] };
  if (toBottom) return index >= siblings.length - 1 ? { ok: false } : { ok: true, before: null };
  const next = index + step;
  if (step !== -1 && step !== 1 || next < 0 || next >= siblings.length) return { ok: false };
  return { ok: true, before: step < 0 ? siblings[next] : siblings[next + 1] || null };
}
function nudgeFolder(kind, key, delta) {
  if (kind!=='chat'||!key||String(key).startsWith('auto:')) return false;
  const projectId = key.split(CHAT_FOLDER_SEPARATOR)[0];
  const from = chatFolderName(key);
  const names = [...state.localChatFolders].filter(item => item.startsWith(projectId + CHAT_FOLDER_SEPARATOR)).map(chatFolderName);
  if (!names.includes(from)) names.push(from);
  const siblings = folderSiblings(names, folderParent(from));
  const move = folderMoveBefore(siblings, siblings.indexOf(from), delta);
  if (!move.ok) return false;
  return reorderChatFolder(key, move.before != null ? chatFolderKey(projectId, move.before) : null);
}
function pointerDropEvent(event) {
  const x = event.clientX, y = event.clientY;
  let target = event.target;
  if (Number.isFinite(x) && Number.isFinite(y) && typeof document.elementFromPoint === 'function') {
    target = document.elementFromPoint(x, y) || target;
  }
  if (target?.nodeType && target.nodeType !== 1) target = target.parentElement;
  return { target, clientX: x, clientY: y, preventDefault() { event.preventDefault?.(); }, dataTransfer: event.dataTransfer || { dropEffect: 'move', effectAllowed: 'move', setData() {} } };
}
function folderDropMode(event, row) {
  const rect = typeof row?.getBoundingClientRect === 'function' ? row.getBoundingClientRect() : null;
  if (!rect || !rect.height || !Number.isFinite(event.clientY)) return 'into';
  const y = event.clientY - rect.top;
  if (y < 0 || y > rect.height) return 'into';
  const edge = Math.max(12, rect.height * 0.38);
  if (y <= edge) return 'before';
  if (y >= rect.height - edge) return 'after';
  return 'into';
}
function folderMoveTarget(from, toParent = '') {
  if (!from || toParent === from || toParent.startsWith(from + '/')) return null;
  const leaf = from.split('/').pop();
  const next = toParent ? `${toParent}/${leaf}` : leaf;
  return next === from ? null : next;
}
function moveProjectFolder(from, toParent = '') {
  const next = folderMoveTarget(from, toParent);
  if (!next) return false;
  if (state.localProjectFolders.has(next) || projects.some(project => projectFolders(project).includes(next))) {
    showToast(t('无法移动文件夹'), ui`“${next}”${t('已存在。')}`, 'error');
    return false;
  }
  for (const project of projects) {
    project.folders = projectFolders(project).map(folder => rewritePathPrefix(folder, from, next));
    project.folder = project.folders[0] || '';
  }
  state.localProjectFolders = new Set([...state.localProjectFolders].map(folder => rewritePathPrefix(folder, from, next)));
  folderPreferences.projectOrder = Object.fromEntries(Object.entries(folderPreferences.projectOrder || {}).map(([folder,ids]) => [rewritePathPrefix(folder,from,next),ids]));
  if (!state.localProjectFolders.has(next)) state.localProjectFolders.add(next);
  state.openFolders = new Set([...state.openFolders].map(folder => rewritePathPrefix(folder, from, next)));
  state.openFolders.add(next);
  if (toParent) state.openFolders.add(toParent);
  if (state.selectedProjectFolder === from || state.selectedProjectFolder.startsWith(from + '/')) {
    state.selectedProjectFolder = rewritePathPrefix(state.selectedProjectFolder, from, next);
  }
  saveFolders();
  return true;
}
function moveChatFolder(key, toParent = '') {
  const projectId = key.split(CHAT_FOLDER_SEPARATOR)[0];
  const from = chatFolderName(key);
  const next = folderMoveTarget(from, toParent);
  if (!projectId || !next) return false;
  const nextKey = chatFolderKey(projectId, next);
  if (state.localChatFolders.has(nextKey) || chats.some(chat => chat.projectId === projectId && chat.folder === next)) {
    showToast(t('无法移动文件夹'), ui`“${next}”${t('已存在。')}`, 'error');
    return false;
  }
  const rewriteKey = value => {
    if (!value.startsWith(projectId + CHAT_FOLDER_SEPARATOR)) return value;
    return chatFolderKey(projectId, rewritePathPrefix(chatFolderName(value), from, next));
  };
  for (const set of [state.localChatFolders, state.recycledChatFolders, state.openChatFolders, state.openPinnedChatFolders]) {
    const values = [...set];
    set.clear();
    for (const value of values) set.add(rewriteKey(value));
  }
  if (!state.localChatFolders.has(nextKey)) state.localChatFolders.add(nextKey);
  state.openChatFolders.add(nextKey);
  if (toParent) state.openChatFolders.add(chatFolderKey(projectId, toParent));
  for (const chat of chats) if (chat.projectId === projectId) chat.folder = rewritePathPrefix(chat.folder, from, next);
  if (state.selectedChatFolder === key || state.selectedChatFolder.startsWith(key + '/')) {
    state.selectedChatFolder = rewriteKey(state.selectedChatFolder);
  }
  saveFolders();
  return true;
}
let appDialogRequest = null;
function closeAppDialog(runCancel = false) {
  const request = appDialogRequest;
  appDialogRequest = null;
  document.getElementById('folder-editor')?.close();
  if (runCancel) request?.onCancel?.();
}
function showAppPrompt({ title, value = '', placeholder = '', submit = t('创建'), iconName = 'folder-plus', onSubmit, onCancel }) {
  appDialogRequest = { mode: 'prompt', onSubmit, onCancel };
  const dialog = document.getElementById('folder-editor');
  dialog.innerHTML = ui`<form method="dialog"><header><span>${title}</span><span class="toolbar-spacer"></span><button type="button" class="icon-button folder-editor-close" value="cancel" title="${t('关闭')}" aria-label="${t('关闭')}">${icon('x')}</button></header><label class="folder-name-field">${icon(iconName)}<input name="prompt-value" maxlength="128" autocomplete="off" value="${esc(value)}" placeholder="${esc(placeholder)}" aria-label="${esc(title)}" required></label><footer><button type="button" class="text-button" value="cancel">${t('取消')}</button><button class="text-button primary" value="submit">${submit}</button></footer></form>`;
  dialog.showModal();
  requestAnimationFrame(() => {
    const input = dialog.querySelector('input');
    input?.focus();
    if (value) input?.select?.();
  });
}
function showAppConfirm({ title, copy = '', highlightCopy = false, note = '', submit = t('删除'), danger = true, focusCancel = false, alternate, onConfirm, onCancel }) {
  appDialogRequest = { mode: 'confirm', onConfirm, onCancel, alternate };
  const dialog = document.getElementById('folder-editor');
  const actionClass = danger ? 'text-button danger' : 'text-button primary';
  dialog.innerHTML = ui`<form method="dialog" class="folder-confirm"><header><span>${title}</span><span class="toolbar-spacer"></span><button type="button" class="icon-button folder-editor-close" value="cancel" title="${t('关闭')}" aria-label="${t('关闭')}">${icon('x')}</button></header>${copy ? ui`<p class="folder-confirm-copy${highlightCopy ? ' folder-confirm-highlight' : ''}">${esc(copy)}</p>` : ''}${note ? ui`<p class="folder-confirm-note">${esc(note)}</p>` : ''}<footer><button type="button" class="text-button" value="cancel">${t('取消')}</button><button class="${actionClass}" value="submit">${submit}</button>${alternate ? ui`<button class="text-button" value="alternate">${alternate.label}</button>` : ''}</footer></form>`;
  dialog.showModal();
  if(focusCancel)dialog.querySelector('footer button[value="cancel"]')?.focus();
  else if(alternate)dialog.querySelector('footer button[value="submit"]')?.focus();
}
function showFolderEditor(kind, parent = '', scope = '', projectId = state.projectId, entry = 'normal') {
  const title = kind === 'project' ? t('新建项目文件夹') : kind === 'chat' ? t('新建对话文件夹') : t('新建文件夹');
  showAppPrompt({
    title,
    placeholder: t('新文件夹'),
    submit: t('创建'),
    onSubmit(name) {
      if (kind === 'project') createProjectFolder(parent, name);
      else if (kind === 'chat') createChatFolder(parent, name,projectId,entry);
      else dynamic.create(scope, name, parent);
      render();
    }
  });
}
function showFolderConfirm(target, key) {
  if (!key || isAutoProjectFolderKey(key) || String(key).startsWith('auto:')) return;
  const name = target === 'project' ? key.split('/').pop() : (chatFolderName(key).split('/').pop() || key);
  showAppConfirm({
    title: t('删除文件夹'),
    copy: name,
    note: t('不会删除项目或对话。'),
    submit: t('删除'),
    onConfirm() {
      if (target === 'project') deleteProjectFolder(key);
      else deleteChatFolder(key);
      render();
    }
  });
}
function renameProjectFolder(key) {
  if (!key || isAutoProjectFolderKey(key)) return;
  const leaf = key.split('/').pop();
  showAppPrompt({
    title: t('重命名项目文件夹'),
    value: leaf,
    submit: t('重命名'),
    iconName: 'edit',
    onSubmit(name) {
      applyProjectFolderRename(key, name);
      render();
    }
  });
}
function applyProjectFolderRename(key, raw) {
  if (!key || isAutoProjectFolderKey(key)) return;
  const leaf = key.split('/').pop(), parent = key.includes('/') ? key.slice(0,key.lastIndexOf('/')) : '';
  const name = raw.trim();
  if (!name || name === leaf) return;
  if (isReservedFolderName(name)) {
    showToast(t('无法重命名文件夹'), ui`“${name}”${t('是自动归类文件夹。')}`, 'error');
    return;
  }
  const next = parent ? `${parent}/${name}` : name;
  if (/[\\/\u0000-\u001f]/.test(name) || next === key || state.localProjectFolders.has(next)) return;
  for (const p of projects) {
    p.folders = projectFolders(p).map(folder => folder === key || folder.startsWith(key + '/') ? next + folder.slice(key.length) : folder);
    p.folder = p.folders[0] || '';
  }
  state.localProjectFolders = new Set([...state.localProjectFolders].map(folder => folder === key || folder.startsWith(key + '/') ? next + folder.slice(key.length) : folder));
  folderPreferences.projectOrder = Object.fromEntries(Object.entries(folderPreferences.projectOrder || {}).map(([folder,ids]) => [rewritePathPrefix(folder,key,next),ids]));
  state.openFolders = new Set([...state.openFolders].map(folder => folder === key || folder.startsWith(key + '/') ? next + folder.slice(key.length) : folder));
  if (!state.localProjectFolders.has(next)) state.localProjectFolders.add(next);
  saveFolders();
}
let pendingNewChat = null;
function applyConfirmedNewChat() {
  if(!pendingNewChat)return false;
  const {threadId,isCurrent}=pendingNewChat;
  if(!isCurrent()){pendingNewChat=null;return false;}
  const chat=chats.find(chat=>chat.id===threadId);
  if(!chat)return false;
  pendingNewChat=null;
  if(state.projectRecentLinked){
    state.chatSelectionAnchor=chat.id;
    revealChatInStructure(chat,false);
    void loadSelectedChatMetrics(chat.id);
  }else selectRecentChat(chat);
  return true;
}
async function requestNewChat(project) {
  const isCurrent=chatNavigation.invalidate();
  pendingNewChat=null;
  try {
    if (!nativeInvoke) throw new Error(t('Source Unavailable'));
    const result=await nativeInvoke('new_chat',{
      projectId: project?.synthetic ? null : project?.id || null,
      projectPath: project && !project.synthetic && project.pathValid ? project.path || null : null
    });
    // The current URI command returns null, so a catalog arrival alone cannot identify this creation.
    if(!isCurrent()||typeof result?.threadId!=='string'||!/^[A-Za-z0-9_-]{1,128}$/.test(result.threadId))return;
    pendingNewChat={threadId:result.threadId,isCurrent};
    if(applyConfirmedNewChat())render(true,['.project-recent-panel','.project-structure','.project-chat-structure','.project-archive-panel']);
    else await loadNativeSnapshot();
  } catch(error) { showToast(t('无法请求 Codex 新建对话'),String(error),'error'); }
}
let newChatProjectId = '';
function closePicker() {
  document.querySelectorAll('.picker-menu:not([hidden])').forEach(menu => { menu.hidden = true; menu.closest('.picker')?.querySelector('.picker-trigger')?.setAttribute('aria-expanded','false'); });
}
function togglePicker(button) {
  const menu = button.closest('.picker')?.querySelector('.picker-menu');
  const wasOpen = !menu?.hidden;
  closePicker();
  if (!menu || wasOpen) return;
  menu.hidden = false;
  button.setAttribute('aria-expanded','true');
  menu.classList.toggle('open-up', menu.getBoundingClientRect().bottom > window.innerHeight - 6);
  menu.querySelector('[aria-selected="true"]')?.focus();
}
function showProjectChooser() {
  const dialog = document.getElementById('project-chooser');
  const choices = projectPickerOptions().filter(option => option.synthetic || option.pathValid);
  newChatProjectId = 'synthetic:uncategorized';
  dialog.innerHTML = ui`<form method="dialog"><header>${t('选择项目')}</header><div class="picker-search chooser-search">${icon('search')}<input data-input="picker-query" data-picker-id="new-chat-project" placeholder="${t('搜索 Project')}" aria-label="${t('搜索 Project')}"></div><div class="project-choice-list chooser-projects" role="listbox">${projectChoiceRows('new-chat-project',newChatProjectId,false,choices)}</div><footer><button class="text-button" value="cancel">${t('取消')}</button><button class="text-button primary" value="create">${t('在 Codex 新建对话')}</button></footer></form>`;
  dialog.showModal();
  requestAnimationFrame(() => dialog.querySelector('input')?.focus());
}
document.addEventListener('cancel', event => {
  if (event.target?.id === 'folder-editor') closeAppDialog(true);
  if(event.target?.id==='recent-rules-dialog' && event.target.querySelector('[data-recent-keyword-editor]')){event.preventDefault();refreshRecentRulesDialog();}
});
document.addEventListener('submit',event => {
  if (event.target.matches?.('[data-recent-keyword-editor]')) {
    event.preventDefault();
    if(event.target.dataset.composing)return;
    const values=new FormData(event.target),rule={pattern:String(values.get('pattern')||''),mode:values.get('mode')};
    if(!validRecentKeywordRule(rule))return;
    if(recentKeywordEditIndex===null)state.recentKeywordRules.push(rule);
    else state.recentKeywordRules[recentKeywordEditIndex]=rule;
    recentKeywordEditIndex=null;
    event.target.querySelector('[data-recent-keyword-rows]').innerHTML=recentKeywordRows();
    event.target.elements.pattern.value='';
    event.target.elements.pattern.focus();
    savePreferences();render(true,['.project-recent-panel','.main-search-results']);return;
  }
  if (event.target.closest('#folder-editor')) {
    event.preventDefault();
    const request = appDialogRequest;
    const submitted = event.submitter?.value || (request?.mode === 'confirm' ? 'cancel' : 'submit');
    if (event.target.matches('.recent-days-editor') && submitted==='submit' && !event.target.reportValidity()) return;
    closeAppDialog(false);
    if (request?.mode === 'prompt' && submitted === 'submit') request.onSubmit?.(new FormData(event.target).get('prompt-value')?.toString() || '');
    if (request?.mode === 'recent-days' && submitted === 'submit') request.onSubmit();
    if (request?.mode === 'confirm' && submitted === 'submit') request.onConfirm?.();
    if (request?.mode === 'confirm' && submitted === 'alternate') request.alternate?.onConfirm();
    if (submitted === 'cancel') request?.onCancel?.();
    return;
  }
  if (event.target.closest('#project-chooser')) {
    event.preventDefault();
    const dialog = document.getElementById('project-chooser');
    if (event.submitter?.value === 'create') void requestNewChat(byProject(newChatProjectId));
    closePicker();
    dialog.close();
  }
});

const menuButton = (label, action, data = {}, disabled = false, tip = '', glyph = '') => `<button role="menuitem"${data.codexaction==='delete'?' class="menu-danger"':''} data-menu-action="${action}" ${Object.entries(data).map(([key,value]) => `data-${key}="${esc(value)}"`).join(' ')} aria-disabled="${disabled}"${tip ? ` title="${esc(tip)}"` : ''}>${glyph}${esc(data.raw ? label : t(label))}</button>`;
const menuChoice = (label, action, data, checked, role = 'menuitemradio') => `<button role="${role}" data-menu-action="${action}" ${Object.entries(data).map(([key,value]) => `data-${key}="${esc(value)}"`).join(' ')} aria-checked="${checked}"><span class="context-menu-check">${checked ? '✓' : ''}</span><span>${esc(t(label))}</span></button>`;
const chatDisplayOptions = [['showSideChats','显示 Side Chat'],['showDateBars','日期颜色竖条'],['showChatStars','显示星标'],['showChatModels','显示行尾模型'],['previewEnabled','对话预览']];
const menuSubmenu = (label, choices) => `<div class="context-submenu"><button type="button" class="context-submenu-trigger" aria-haspopup="menu" aria-expanded="false"><span>${esc(t(label))}</span><span aria-hidden="true">›</span></button><div class="context-submenu-popup" role="menu">${choices}</div></div>`;
function displayMenu(markup,x,y,history = false,preferAbove = false) {
  hideContextMenu();
  const menu = document.getElementById('context-menu');
  menu.classList.toggle('history-menu',history);
  menu.style.maxHeight=history?`${Math.max(40,window.innerHeight-y-6)}px`:'';
  menu.innerHTML = markup;
  menu.hidden = false;
  menu.scrollTop=0;
  menu.style.left = `${Math.max(6,Math.min(x,window.innerWidth-menu.offsetWidth-6))}px`;
  if(preferAbove&&y-menu.offsetHeight-3>=6)y-=menu.offsetHeight+3;
  menu.style.top = `${Math.max(6,Math.min(y,window.innerHeight-menu.offsetHeight-6))}px`;
  menu.querySelectorAll('.context-submenu').forEach(positionSubmenu);
  menu.querySelector('button:not([aria-disabled="true"])')?.focus();
}
function unreadRevision(chat) {
  return JSON.stringify([chat.turnId,chat.turnEndedAt,chat.attentionAt]);
}
function showBulkReadMenu(badge,x,y) {
  const scope = new Set(JSON.parse(badge.dataset.unreadIds));
  const entries = chats.filter(chat=>scope.has(chat.id)&&chatRegion(chat)==='unread')
    .map(chat=>[chat.id,unreadRevision(chat)]);
  if (!entries.length) return;
  displayMenu(menuButton(t('全部标为已读')+'（'+entries.length+'）','bulk-read',{raw:true,entries:JSON.stringify(entries)}),x,y,false,true);
}
function positionSubmenu(submenu) {
  const popup=submenu.querySelector('.context-submenu-popup'), anchor=submenu.getBoundingClientRect();
  const left=anchor.right+popup.offsetWidth<=window.innerWidth-6?anchor.right-1:anchor.left-popup.offsetWidth+1;
  popup.style.left=`${Math.max(6,Math.min(left,window.innerWidth-popup.offsetWidth-6))}px`;
  popup.style.top=`${Math.max(6,Math.min(anchor.top-4,window.innerHeight-popup.offsetHeight-6))}px`;
}
document.addEventListener('pointerover',event=>{
  const trigger=event.target.closest('.context-submenu-trigger');
  if(trigger&&!trigger.contains(event.relatedTarget))positionSubmenu(trigger.closest('.context-submenu'));
});
document.addEventListener('focusin',event=>{
  if(event.target.matches('.context-submenu-trigger'))positionSubmenu(event.target.closest('.context-submenu'));
});
document.addEventListener('scroll',event=>{
  if(event.target.id==='context-menu')event.target.querySelectorAll('.context-submenu').forEach(positionSubmenu);
},true);
let targetPickerRequest = null;
function syncChatParents() {
  const attached = new Map(chats.filter(chat=>chat.attachedParentId).map(chat=>[chat.id,chat.attachedParentId]));
  const edges = [...manualChatParents].filter(([child,parent])=>!attached.has(child)&&!attached.has(parent));
  const next = readChatParents(Object.fromEntries([...edges,...attached]));
  const changed = next.size!==state.chatParents.size || [...next].some(([id,parent])=>state.chatParents.get(id)!==parent);
  if (changed) state.chatParents = next;
  return changed;
}
function applyChatTree(view) {
  if (!Number.isInteger(view?.revision) || view.revision <= chatTreeRevision) return;
  chatTreeRevision = view.revision;
  const previous = state.chatParents;
  manualChatParents = readChatParents(view.parents);
  if (!syncChatParents()) return;
  const next = state.chatParents;
  const changed = new Set();
  for (const child of new Set([...previous.keys(),...next.keys()])) {
    if (previous.get(child)===next.get(child)) continue;
    for (const id of [child,previous.get(child),next.get(child)]) if (id) changed.add(id);
  }
  if (!changed.size) return;
  if (nativeLoaded && state.sourceState==='Ready' && !state.syncError) pruneChatParents();
  const affected = new Set(chats.filter(chat=>changed.has(chat.id)).map(chat=>chat.projectId));
  for (const id of affected) refreshChatLists(id);
  render(true,['.project-recent-panel']);
}
async function refreshChatTree() {
  if (!nativeInvoke) return;
  try { applyChatTree(await nativeInvoke('get_chat_tree')); }
  catch { /* A later file notification or activation can retry a busy read. */ }
}
function pruneChatParents() {
  if (!manualChatParents.size || !nativeInvoke) return;
  const indexed=new Map(chats.map(chat=>[chat.id,chat.projectMembership]));
  const ids=[];
  for (const [child,parent] of manualChatParents) {
    const from=indexed.get(child),to=indexed.get(parent);
    if (from&&to&&(from!==to||from==='synthetic:uncategorized')) ids.push(child);
  }
  if (ids.length) void nativeInvoke('change_chat_tree',{ids,action:'prune',parentId:''}).then(applyChatTree).catch(()=>{});
}
function chatBranchSelection(ids) {
  const indexed = new Map(chats.map(chat=>[chat.id,chat])), parents=state.chatParents;
  const project=chatTreeProject(indexed.get(ids[0]));
  const known = id => !indexed.get(id)?.attachedParentId && chatTreeProject(indexed.get(id))===project;
  if (!project || !ids.every(known)) return null;
  const roots=chatTreeSelectionRoots(ids,parents);
  return {roots,project};
}
async function moveChatBranch(ids,operation,targetId='',revision) {
  if (!nativeInvoke || operation==='chat-tree-attach' && !targetId) return false;
  try {
    const generation=metricsContextGeneration;
    const view=await nativeInvoke('change_chat_tree',{ids,action:operation,parentId:targetId,revision});
    if (!isChatTreePickerWindow && generation===metricsContextGeneration) applyChatTree(view);
    return true;
  } catch(error) {
    const message=error?.code==='target_current_parent' ? t('目标已是选中分支的上级，请另选') : error?.code==='tree_changed' ? t('对话树已变化，请重新打开菜单') : error?.code==='membership_unknown' ? t('项目归属已变化或尚未同步') :
      ['cycle','different_project'].includes(error?.code) ? t('只能挂到同一项目的对话下，且不能形成循环') : error?.message || String(error);
    showToast(t('无法调整对话树'),message,'error');
    return false;
  }
}
function dissolveChatBranches(ids) {
  const selection=chatBranchSelection(ids);
  if (!nativeInvoke || !selection) return;
  const roots=new Set(selection.roots);
  const direct=[...manualChatParents].filter(([,parent])=>roots.has(parent)).map(([id])=>id);
  if (!direct.length) return;
  const descendants=chatTreeDescendants(direct,manualChatParents);
  const revision=chatTreeRevision;
  const dissolve=all=>moveChatBranch(ids,all?'chat-tree-dissolve-all':'chat-tree-dissolve','',revision);
  if (direct.length===descendants.size) return dissolve(false);
  const archived=new Set(chats.filter(chat=>chat.sourceArchived).map(chat=>chat.id));
  const count=rows=>{
    const ids=[...rows], hidden=ids.filter(id=>archived.has(id)).length;
    const total=t('{count} 条对话').replace('{count}',ids.length);
    return hidden ? total+t('（含 {count} 条归档对话）').replace('{count}',hidden) : total;
  };
  showAppConfirm({
    title:t('解散子对话'), danger:false,
    copy:t('只解散一级：{direct}。解散全部层级：{all}。').replace('{direct}',count(direct)).replace('{all}',count(descendants)),
    submit:t('只解散一级'),onConfirm:()=>dissolve(false),
    alternate:{label:t('解散全部层级'),onConfirm:()=>dissolve(true)}
  });
}
function toggleChatBranch(key,element,open=element.getAttribute('aria-expanded')!=='true') {
  const list=element.closest('.project-chat-list');
  const focused = element === document.activeElement;
  open ? state.collapsedChatBranches.delete(key) : state.collapsedChatBranches.add(key);
  if(list)open ? state.openStructureChatBranches.add(key) : state.openStructureChatBranches.delete(key);
  savePreferences();
  if (list) refreshChatLists(list.dataset.projectId,list.dataset.chatEntry);
  else render(true,['.project-recent-panel']);
  if (focused&&!element.isConnected) document.querySelector(`[data-branch-key="${CSS.escape(key)}"]`)?.focus({preventScroll:true});
}
let chatTreePickerRequest = null;
let chatTreeTierObserver;
async function showChatTreePicker(ids) {
  const selection=chatBranchSelection(ids), project=byProject(selection?.project);
  if (!nativeInvoke || !selection || !project) return;
  const allowed=[], rows=[], parents=[];
  const forbidden=chatTreeDescendants(selection.roots,state.chatParents);
  const currentParents=new Set(selection.roots.map(id=>state.chatParents.get(id)));
  const recentIds=projectRecentScopeChats(false).filter(chat=>chat.projectId===project.id).map(chat=>chat.id);
  const manual=new Map(state.recentChatOrder.map((id,index)=>[id,index]));
  const candidates=activityOrder(chats.filter(chat=>chatTreeProject(chat)===project.id || chat.attachedParentId&&chat.projectId===project.id));
  candidates.sort((a,b)=>(manual.get(a.id)??manual.size)-(manual.get(b.id)??manual.size));
  for (const chat of candidates) {
    if(!listChatVisible(chat))continue;
    const reasons=effectiveReasons(chat);
    if (reasons.includes('已归档')) continue;
    const {id,title,projectId,projectMembership,attachedParentId,lastInputAt,starred,turnId}=chat;
    const cached=recentTierCache.get(id);
    chatModelMarkup(chat);
    const modelLabel=state.showChatModels?lastChatModels.get(id):null;
    rows.push({id,title,projectId,projectMembership,attachedParentId,lastInputAt,starred,turnId,modelLabel,tier:cached?.tier??cached?.lastConfirmedTier,tierKnown:cached?.turn===turnId&&cached?.tier!=null});
    if (state.chatParents.has(id)) parents.push([id,state.chatParents.get(id)]);
    if (!attachedParentId && !currentParents.has(id) && !forbidden.has(id) && !reasons.length) allowed.push(id);
  }
  await nativeInvoke('open_chat_tree_picker',{offer:{ids,project,rows,parents,allowed,recentIds}});
}
function mountChatTreePicker({ids,project,rows,parents,allowed,recentIds}) {
  const {roots,nodes}=chatForest(rows,new Map(parents)), recent=new Set(recentIds);
  const order=[...visibleChatBranches(roots,()=>false)];
  const priorityFirst=(a,b)=>Number(b.priority)-Number(a.priority);
  for (let index=order.length-1;index>=0;index--) {
    const {node}=order[index];
    node.priority=recent.has(node.chat.id)||node.children.some(child=>child.priority);
    node.children.sort(priorityFirst);
  }
  roots.sort(priorityFirst);
  const request={ids,project,roots,nodes,allowed:new Set(allowed),folds:new Set([...nodes].filter(([,node])=>node.children.length).map(([id])=>id)),searchFolds:new Set(),query:'',selected:'',browseScroll:0,pending:false};
  chatTreePickerRequest=request;
  const dialog=document.getElementById('target-picker'), label=t('挂载到…');
  dialog.innerHTML=ui`<form method="dialog" class="chat-tree-picker" aria-label="${label}"><header data-window-drag>${label}</header>
    <div class="picker-search chooser-search">${icon('search')}<input data-input="chat-tree-picker-query" placeholder="${t('搜索对话')}" aria-label="${t('搜索对话')}" autofocus></div>
    <div class="project-choice-list chooser-projects chat-tree-picker-list" role="list"></div>
    <footer><button type="button" class="text-button" data-action="cancel-chat-tree-target">${t('取消')}</button><button type="button" class="text-button primary" data-action="confirm-chat-tree-target" disabled>${t('挂载')}</button></footer></form>`;
  dialog.querySelector('form').addEventListener('submit',event=>event.preventDefault());
  renderChatTreePicker(dialog);
  if (!dialog.open) isChatTreePickerWindow ? dialog.show() : dialog.showModal();
  dialog.querySelector('input').focus();
}
function observeChatTreeTiers(list, request) {
  chatTreeTierObserver?.disconnect();
  if (!nativeInvoke || typeof IntersectionObserver!=='function') return;
  const observer=chatTreeTierObserver=new IntersectionObserver(async entries=>{
    const ids=[];
    for (const {target,isIntersecting} of entries) {
      if (!isIntersecting) continue;
      observer.unobserve(target);
      const chat=request.nodes.get(target.dataset.value)?.chat;
      if (!chat?.turnId || (chat.tierKnown && (!state.showChatModels || chat.modelLabel || chat.modelFetched))) continue;
      chat.tierKnown=true;
      chat.modelFetched=true;
      ids.push(chat.id);
    }
    if (!ids.length || request!==chatTreePickerRequest) return;
    const tiers=await nativeInvoke('get_chat_service_tiers',{threadIds:ids,includeTurnDetails:state.showChatModels}).catch(()=>[]);
    if (!Array.isArray(tiers) || request!==chatTreePickerRequest) return;
    for (const [id,turn,tier,config] of tiers) {
      const chat=request.nodes.get(id)?.chat;
      if (!chat || turn!==chat.turnId) continue;
      const button=list.querySelector(`.chat-tree-target-title[data-value="${CSS.escape(id)}"]`);
      if(tier!=null){
        chat.tier=tier;
        button?.querySelector('.chat-speed-tier')?.remove();
        button?.querySelector('.chat-title')?.insertAdjacentHTML('afterend',chatTierMark(tier));
      }
      if(state.showChatModels&&config?.model){
        chatModelMarkup({...chat,generation:{turnId:turn,config}});
        chat.modelLabel=lastChatModels.get(id);
        button?.querySelector('.chat-turn-model')?.remove();
        button?.insertAdjacentHTML('beforeend',chatModelLabelMarkup(chat.modelLabel));
      }
    }
  },{root:list});
  for (const button of list.querySelectorAll('.chat-tree-target-title')) {
    const chat=request.nodes.get(button.dataset.value)?.chat;
    if (chat?.turnId&&(!chat.tierKnown||state.showChatModels&&!chat.modelLabel&&!chat.modelFetched)) observer.observe(button);
  }
}
function renderChatTreePicker(dialog) {
  const {project,roots,nodes,allowed,query,folds,searchFolds}=chatTreePickerRequest;
  const collapse=query?searchFolds:folds, matches=new Set();
  if (query) for (const {chat} of nodes.values()) {
    if (!allowed.has(chat.id) || !chat.title.toLocaleLowerCase('zh-CN').includes(query)) continue;
    for (let node=nodes.get(chat.id);node && !matches.has(node);node=node.parent) matches.add(node);
  }
  const open=!collapse.has(''), name=projectLabel(project), list=dialog.querySelector('.chat-tree-picker-list');
  const disclosure=branch=>chatBranchDisclosure(branch,'toggle-chat-tree-target');
  const root={node:{chat:{title:name}},key:'',depth:0,open,hasChildren:true,projectRoot:true};
  const markup=[ui`<div class="chat-tree-target-row chat-tree-project-root" role="listitem"><div class="chat-title-line">${disclosure(root)}${projectStateIcon(project)}<span class="chat-tree-project-name" title="${esc(name)}">${esc(name)}</span></div></div>`];
  const visible=new Set(), previousPriority=new Map();
  if (open) for (const branch of visibleChatBranches(roots,node=>collapse.has(node.chat.id)||Boolean(query&&!matches.has(node)))) {
    const {node}=branch, {id,title}=node.chat;
    if (query && !matches.has(node)) continue;
    const item={...branch,key:id,depth:branch.depth+1,hasChildren:query?node.children.some(child=>matches.has(child)):node.children.length};
    if (previousPriority.get(node.parent) && !node.priority) {
      markup.push(ui`<div class="chat-tree-priority-divider" aria-hidden="true" ${chatBranchAttributes(item)}><div class="chat-title-line"></div></div>`);
    }
    previousPriority.set(node.parent,node.priority);
    const enabled=allowed.has(id), selected=enabled&&chatTreePickerRequest.selected===id;
    if (enabled) visible.add(id);
    markup.push(ui`<div class="chat-tree-target-row chat-row" role="listitem" ${chatBranchAttributes(item)}><div class="chat-title-line">${disclosure(item)}<button type="button" class="chat-tree-target-title" data-action="select-chat-tree-target" data-value="${esc(id)}" aria-pressed="${selected}" title="${esc(title)}" ${enabled?'':'disabled'}>${state.showDateBars?chatStatusBar(node.chat):''}${chatStarButton(node.chat,true)}${sideChatBadge(node.chat)}<span class="chat-title">${esc(title)}</span>${chatTierMark(node.chat.tier)}${state.showChatModels?chatModelLabelMarkup(node.chat.modelLabel):''}</button></div></div>`);
  }
  if (open && (query?!matches.size:!allowed.size)) markup.push(ui`<div class="empty-state" role="listitem">${t(query?'没有匹配的对话':'没有可选对话')}</div>`);
  if (!visible.has(chatTreePickerRequest.selected)) chatTreePickerRequest.selected='';
  list.innerHTML=markup.join('');
  observeChatTreeTiers(list,chatTreePickerRequest);
  dialog.querySelector('[data-action="confirm-chat-tree-target"]').disabled=chatTreePickerRequest.pending||!chatTreePickerRequest.selected;
}
function showTargetPicker(button) {
  const {targetaction,ids,id,scope,source,sourcefolder,key} = button.dataset;
  const targetIds = (ids || id || '').split(',').filter(Boolean);
  let title = t('选择文件夹'), options = [];
  if(targetaction==='codex-project'){
    const chat=chats.find(item=>item.id===id);title=t('选择项目');
    options=projects.filter(project=>!project.synthetic&&project.id!==chat?.projectId).map(project=>({value:project.id,label:project.name}));
  } else if (targetaction === 'folder') {
    const chat = chats.find(item => item.id === id);
    options = [{value:'',label:t('未分组')},...[...state.localChatFolders].filter(item => chat && item.startsWith(`${chat.projectId}${CHAT_FOLDER_SEPARATOR}`) && !state.recycledChatFolders.has(item)).map(item => ({value:chatFolderName(item),label:chatFolderName(item)}))];
  } else if (targetaction === 'nest-project-folder') {
    const from = key || sourcefolder;
    options = ['',...state.localProjectFolders].filter(folder => folderMoveTarget(from, folder)).map(folder => ({value:folder,label:folder || t('项目')}));
  } else if (targetaction === 'nest-chat-folder') {
    const from = chatFolderName(key);
    const prefix = `${key.split(CHAT_FOLDER_SEPARATOR)[0]}${CHAT_FOLDER_SEPARATOR}`;
    options = [{value:'',label:t('未分组')},...[...state.localChatFolders].filter(item => item.startsWith(prefix) && !state.recycledChatFolders.has(item) && folderMoveTarget(from, chatFolderName(item))).map(item => ({value:chatFolderName(item),label:chatFolderName(item)}))];
  } else {
    options = ['',...state.localProjectFolders].filter(folder => folder !== sourcefolder).map(folder => ({value:folder,label:folder || (targetaction === 'project-folder' ? t('项目') : t('根目录'))}));
  }
  targetPickerRequest = {targetaction,ids,id,scope,source,sourcefolder,key};
  const dialog = document.getElementById('target-picker');
  const search=t(targetaction==='codex-project'?'搜索项目':'搜索文件夹');
  dialog.innerHTML = ui`<form method="dialog"><header>${title}</header><div class="picker-search chooser-search">${icon('search')}<input data-input="picker-query" placeholder="${search}" aria-label="${search}"></div><div class="project-choice-list chooser-projects" role="listbox">${options.map(option => ui`<button type="button" class="project-choice" role="option" data-action="pick-target" data-value="${esc(option.value)}"><span class="choice-check"></span>${icon(targetaction==='codex-project'?'project':'folder','choice-project-icon')}<span title="${esc(option.label)}">${esc(option.label)}</span></button>`).join('') || ui`<div class="empty-state">${t(targetaction==='codex-project'?'没有可用项目':'没有可用文件夹')}</div>`}</div><footer><button class="text-button" value="cancel">${t('取消')}</button></footer></form>`;
  dialog.showModal();
  requestAnimationFrame(() => dialog.querySelector('input')?.focus());
}
function itemMenu(chat,project,scope,selectedIds = [],sourceFolder = '',fromRecent = false) {
  const id = chat?.id || project.id, ids = selectedIds.length ? selectedIds : [id], data = {id,ids:ids.join(','),scope};
  if(chat?.sourceArchived){const unavailable=codexActionUnavailable(chat,'archive');return menuButton('恢复对话','codex-action',{id,codexaction:'archive'},Boolean(unavailable),unavailable)+menuButton('对话预览','chat-preview',{id});}
  const multiple = ids.length > 1;
  if (chat) {
    const targets=ids.map(id=>chats.find(item=>item.id===id)),archived=chat.sourceArchived||targets.some(item=>item?.sourceArchived);
    const folders=[...state.localChatFolders].filter(key=>key.startsWith(`${chat.projectId}${CHAT_FOLDER_SEPARATOR}`)&&!state.recycledChatFolders.has(key));
    const sameProject=targets.every(item=>item?.projectId===chat.projectId);
    let menu=fromRecent?'':menuSubmenu('对话文件夹',menuButton('新建对话文件夹','chat-folder-new',{parent:chat.folder||'',projectid:chat.projectId},multiple||archived)
      +menuButton('移动到对话文件夹…','choose-target',{...data,targetaction:'folder'},!folders.length||!sameProject||archived,t('没有可用文件夹')));
    const branch=archived?null:chatBranchSelection(ids);
    const roots=new Set(branch?.roots);
    const canDissolve=roots.size>0&&[...manualChatParents.values()].some(parent=>roots.has(parent));
    menu+=menuSubmenu('对话树',menuButton('挂载到…','chat-tree-attach',data,!branch)+menuButton('移到顶层','chat-tree-root',data,!branch?.roots.some(root=>state.chatParents.has(root)))+menuButton('解散子对话','chat-tree-dissolve',data,!canDissolve));
    const allIncluded = ids.every(targetId => state.recentIncludedChatIds.has(targetId));
    const allExcluded = ids.every(targetId => state.recentExcludedChatIds.has(targetId));
    const allAutomatic = ids.every(targetId => !state.recentIncludedChatIds.has(targetId) && !state.recentExcludedChatIds.has(targetId));
    menu += menuSubmenu('动态区',menuChoice('自动','recent-auto',data,allAutomatic)+menuChoice('始终加入','recent-include',data,allIncluded)+menuChoice('移出','recent-exclude',data,allExcluded));
    const unavailable=codexActionUnavailable(chat,'move-project'),single=multiple||Boolean(unavailable),singleTip=multiple?t('请只选择一条对话'):unavailable;
    const pinLabel=language()==='en'?(chat.codexPinned?'Unpin':'Pin'):(chat.codexPinned?'取消置顶':'置顶');
    const codexItem=(action,label)=>{
      const reason=multiple?t('请只选择一条对话'):codexActionUnavailable(chat,action);
      return menuButton(label,'codex-action',{...data,codexaction:action},Boolean(reason),reason);
    };
    const choices=menuButton('移动到项目…','choose-target',{...data,targetaction:'codex-project'},single||!projects.some(item=>!item.synthetic&&item.id!==chat.projectId),singleTip)
      +menuButton('移出项目','codex-project-remove',data,single||chat.projectMembership==='synthetic:uncategorized',singleTip)
      +codexItem('pin',pinLabel)+codexItem('archive','归档')+codexItem('delete','删除');
    const directCopies=multiple?'':menuButton('复制链接','copy',{text:`codex://threads/${id}`})+menuButton('复制标题','copy',{text:chat.title});
    const diagnostics=multiple||!chatDiagnostic(chat)?'':menuButton('复制诊断信息','copy',{text:diagnosticTooltip(chat)});
    return codexItem('rename','重命名')+directCopies+menuSubmenu('对话',choices+diagnostics)+menu+menuButton('对话预览','chat-preview',data,multiple)+menuButton('对话详情','chat-metrics',data,multiple||archived);
  }
  let menu='';
  if(!project.synthetic){
    const pinUnavailable=!nativeInvoke||!codexMcpEnabled;
    const pinLabel=language()==='en'?(project.codexPinned?'Unpin':'Pin'):(project.codexPinned?'取消置顶':'置顶');
    menu=menuButton(pinLabel,'codex-project-pin',{id,raw:true},multiple||pinUnavailable);
  }
  if(!multiple)menu+=menuButton(project.synthetic?'在 Codex 新建无项目对话':'新建对话','new',data);
  if (!project.synthetic) {
    const targets = ['', ...state.localProjectFolders].filter(folder => folder !== sourceFolder);
    menu+=menuSubmenu('项目文件夹',menuButton('新建','project-folder-new',{parent:sourceFolder.startsWith('auto:')?'':sourceFolder},multiple)+menuButton('移到…','choose-target',{...data,targetaction:'project-folder',sourcefolder:sourceFolder},!targets.length,t('没有可用文件夹')));
  }
  if (!multiple&&!project.synthetic&&project.pathValid)menu+=menuButton('打开路径','directory',data);
  if (multiple) return menu;
  return menu+[['复制名称',project.name],['复制路径',project.path||''],['复制 ID',id]].map(([label,text])=>menuButton(label,'copy',{text})).join('');
}
const CONFIG_KEYS = [PREFERENCES_KEY,FOLDERS_KEY,DYNAMIC_KEY,'CodexChatPane.language'];
function isCustomProjectFolder(key) {
  return Boolean(key) && !isAutoProjectFolderKey(key) && !String(key).startsWith('auto:');
}
function compactFolders() {
  const projectFolders = [...state.localProjectFolders].filter(isCustomProjectFolder);
  const chatFolders = [...state.localChatFolders].flatMap(key => {
    if (String(key).startsWith('auto:')) return [];
    const project = key.split(CHAT_FOLDER_SEPARATOR)[0];
    const path = chatFolderName(key);
    return project && path ? [{project, path}] : [];
  });
  const projectItems = projects.filter(project => !project.synthetic && (isCustomProjectFolder(project.folder) || projectStarred(project))).map(project => ({id:project.id, folder:isCustomProjectFolder(project.folder) ? project.folder : '', starred:projectStarred(project)}));
  const chatItems = chats.filter(chat => chatStarred(chat) || chat.folder && !String(chat.folder).startsWith('auto:')).map(chat => ({id:chat.id, folder:chat.folder && !String(chat.folder).startsWith('auto:') ? chat.folder : '', starred:chatStarred(chat)}));
  return {projectFolders, projectOrder:folderPreferences.projectOrder || {}, chatFolders, projects:projectItems, chats:chatItems, recentIncludedChatIds:[...state.recentIncludedChatIds], recentExcludedChatIds:[...state.recentExcludedChatIds]};
}
function compactDynamic() {
  const data = dynamic.snapshot();
  const groups = {
    projects: (data.groups?.projects || []).filter(group => group && group.id && group.id !== 'default' && group.name),
    chats: (data.groups?.chats || []).filter(group => group && group.id && !['default','pin','star'].includes(group.id) && group.name)
  };
  if (!groups.projects.length && !groups.chats.length) return null;
  const keep = {projects:new Set(groups.projects.map(group => group.id)), chats:new Set(groups.chats.map(group => group.id))};
  const members = {projects:{}, chats:{}};
  for (const kind of ['projects','chats']) {
    for (const [id, value] of Object.entries(data.members?.[kind] || {})) {
      const list = (typeof value === 'string' ? [value] : Array.isArray(value) ? value : []).filter(group => keep[kind].has(group));
      if (list.length) members[kind][id] = list.length === 1 ? list[0] : list;
    }
  }
  return {groups, members, views: data.views && typeof data.views === 'object' ? data.views : {}};
}
function configurationDocument() {
  savePreferences();
  saveFolders();
  const appearance = {
    ...toolConfig(),
    theme: state.theme,
    windowMode: state.windowMode,
    previewEnabled: state.previewEnabled,
    logLevel: state.logLevel,
    remoteDebuggingPort: state.remoteDebuggingPort,
    windowWidth: clampWindowWidth(state.singlePaneWidth),
    fontTab: clampFont(state.fontTab),
    fontPane: clampFont(state.fontPane),
    fontRow: clampFont(state.fontRow),
    fontRowBold: state.fontRowBold
  };
  const layout = {};
  for (const field of preferenceFields) layout[field] = preferenceValue(field);
  const document = {version:1, language:language(), appearance, layout};
  if(nativeInvoke)return document;
  document.folders=compactFolders();
  const dynamic = compactDynamic();
  if (dynamic) document.dynamic = dynamic;
  return document;
}
function expandImportedFolders(folders) {
  if (!folders || typeof folders !== 'object') {
    return {localProjectFolders:[], localChatFolders:[], recentIncludedChatIds:[], recentExcludedChatIds:[], recycledChatFolders:[], openFolders:[], openChatFolders:[], starredProjectIds:[], projects:{}, chats:{}};
  }
  if (Array.isArray(folders.localProjectFolders) || folders.projects && typeof folders.projects === 'object' && !Array.isArray(folders.projects)) {
    return {
      localProjectFolders: Array.isArray(folders.localProjectFolders) ? folders.localProjectFolders.filter(isCustomProjectFolder) : [],
      localChatFolders: Array.isArray(folders.localChatFolders) ? folders.localChatFolders.filter(key => !String(key).startsWith('auto:')) : [],
      recentIncludedChatIds: Array.isArray(folders.recentIncludedChatIds) ? folders.recentIncludedChatIds : [],
      recentExcludedChatIds: Array.isArray(folders.recentExcludedChatIds) ? folders.recentExcludedChatIds : [],
      recycledChatFolders: [],
      openFolders: Array.isArray(folders.openFolders) ? folders.openFolders : [],
      openChatFolders: Array.isArray(folders.openChatFolders) ? folders.openChatFolders : [],
      starredProjectIds: Array.isArray(folders.starredProjectIds) ? folders.starredProjectIds : Array.isArray(folders.pinnedProjectIds) ? folders.pinnedProjectIds : [],
      projects: folders.projects,
      projectOrder: folders.projectOrder || {},
      chats: folders.chats && typeof folders.chats === 'object' ? folders.chats : {}
    };
  }
  const projectFolders = (folders.projectFolders || []).filter(name => typeof name === 'string' && isCustomProjectFolder(name));
  const chatFolders = [];
  for (const item of folders.chatFolders || []) {
    if (!item || typeof item.project !== 'string' || typeof item.path !== 'string' || !item.path || String(item.path).startsWith('auto:')) continue;
    chatFolders.push(chatFolderKey(item.project, item.path));
  }
  const projectsMap = {};
  const starredProjectIds = [];
  for (const item of folders.projects || []) {
    if (!item || typeof item.id !== 'string' || typeof item.folder !== 'string') continue;
    if (isCustomProjectFolder(item.folder)) projectsMap[item.id] = {folder:item.folder, folders:[item.folder]};
    if (item.starred === true) starredProjectIds.push(item.id);
  }
  const chatsMap = {};
  for (const item of folders.chats || []) {
    if (!item || typeof item.id !== 'string' || typeof item.folder !== 'string') continue;
    chatsMap[item.id] = {folder:item.folder && !String(item.folder).startsWith('auto:') ? item.folder : '', starred:item.starred === true};
  }
  return {
    localProjectFolders: projectFolders,
    localChatFolders: chatFolders,
    recentIncludedChatIds: Array.isArray(folders.recentIncludedChatIds) ? folders.recentIncludedChatIds : [],
    recentExcludedChatIds: Array.isArray(folders.recentExcludedChatIds) ? folders.recentExcludedChatIds : [],
    recycledChatFolders: [],
    openFolders: [...projectFolders],
    openChatFolders: [...chatFolders],
    starredProjectIds,
    projects: projectsMap,
    projectOrder: folders.projectOrder || {},
    chats: chatsMap
  };
}
function documentToStorage(doc) {
  const stringify = value => value == null ? null : JSON.stringify(value);
  const appearance = doc.appearance && typeof doc.appearance === 'object' ? doc.appearance : {};
  const layout = doc.layout && typeof doc.layout === 'object' ? doc.layout : {};
  const preferences = doc.preferences && typeof doc.preferences === 'object'
    ? doc.preferences
    : {...layout, theme:appearance.theme, windowMode:appearance.windowMode};
  if (!preferences.windowMode && typeof appearance.windowPinned === 'boolean') preferences.windowMode = appearance.windowPinned ? 'global' : 'normal';
  const dynamic = doc.dynamic && typeof doc.dynamic === 'object'
    ? doc.dynamic
    : {groups:{projects:[],chats:[]}, members:{projects:{},chats:{}}, views:{}};
  return {
    [PREFERENCES_KEY]: stringify(preferences),
    [FOLDERS_KEY]: stringify(expandImportedFolders(doc.folders)),
    [DYNAMIC_KEY]: stringify(dynamic),
    'CodexChatPane.language': doc.language == null ? null : String(doc.language)
  };
}
function importedDocument(parsed) {
  if (!parsed || typeof parsed !== 'object') throw new Error(t('工具配置格式无效'));
  if (!parsed.data || typeof parsed.data !== 'object') return parsed;
  const data = parsed.data;
  const readObject = key => {
    const value = data[key];
    if (value == null) return null;
    return typeof value === 'string' ? JSON.parse(value) : value;
  };
  return {
    version: parsed.version || 1,
    language: data['CodexChatPane.language'] ?? parsed.language ?? null,
    preferences: readObject(PREFERENCES_KEY),
    folders: readObject(FOLDERS_KEY),
    dynamic: readObject(DYNAMIC_KEY)
  };
}
async function applyImportedAppearance(doc) {
  const appearance = doc.appearance ?? doc.preferences ?? {};
  if (appearance.remoteDebuggingPort != null && !validDebugPort(appearance.remoteDebuggingPort)) throw new Error(t('调试端口必须是 0–65535 的整数'));
  if (doc.language === 'zh' || doc.language === 'en') setLanguage(doc.language);
  if (THEME_MODES.includes(appearance.theme)) state.theme = appearance.theme;
  if (['normal','codex','global'].includes(appearance.windowMode)) state.windowMode = appearance.windowMode;
  else if (typeof appearance.windowPinned === 'boolean') state.windowMode = appearance.windowPinned ? 'global' : 'normal';
  if (typeof appearance.previewEnabled === 'boolean') state.previewEnabled = appearance.previewEnabled;
  if (typeof appearance.showDateBars === 'boolean') state.showDateBars = appearance.showDateBars;
  if (typeof appearance.codexRadarEnabled === 'boolean') state.codexRadarEnabled = appearance.codexRadarEnabled;
  if (typeof appearance.codexMcpEnabled === 'boolean') codexMcpEnabled = appearance.codexMcpEnabled;
  if (Number.isFinite(appearance.windowPhysicalX)) state.windowPhysicalX = appearance.windowPhysicalX;
  if (Number.isFinite(appearance.windowPhysicalY)) state.windowPhysicalY = appearance.windowPhysicalY;
  if (Number.isFinite(appearance.windowHeight)) state.windowHeight = clampWindowHeight(appearance.windowHeight);
  if (['error','warn','info','debug'].includes(appearance.logLevel)) state.logLevel = appearance.logLevel;
  if (appearance.remoteDebuggingPort != null) {
    state.remoteDebuggingPort = appearance.remoteDebuggingPort;
  }
  if (Number.isFinite(appearance.fontTab)) state.fontTab = clampFont(appearance.fontTab);
  if (Number.isFinite(appearance.fontPane)) state.fontPane = clampFont(appearance.fontPane);
  if (Number.isFinite(appearance.fontRow)) state.fontRow = clampFont(appearance.fontRow);
  if (typeof appearance.fontRowBold === 'boolean') state.fontRowBold = appearance.fontRowBold;
  if (Number.isFinite(appearance.windowWidth)) state.singlePaneWidth = clampWindowWidth(appearance.windowWidth);
  if (Number.isInteger(appearance.quotaRefreshMinutes)) state.quotaRefreshMinutes = Math.max(1,Math.min(10,appearance.quotaRefreshMinutes));
  clearTimeout(quotaTimer);quotaTimer=0;
  await saveToolConfig();
  syncLiveTimers();
  if (nativeInvoke) await nativeInvoke('set_window_mode',{mode:state.windowMode});
  syncSidebarAlignment();
}
function configurationPayload() {
  return {version:1, data: documentToStorage(configurationDocument())};
}
async function exportConfiguration() {
  const exported = configurationDocument();
  if (nativeInvoke) {
    try {
      await nativeInvoke('export_config_file', {payload: exported});
    } catch (error) {
      showToast(t('导出失败'), String(error), 'error');
    }
    return;
  }
  const payload = JSON.stringify(exported, null, 2);
  const url = URL.createObjectURL(new Blob([payload],{type:'application/json'}));
  const link = document.createElement('a');
  link.href = url;
  link.download = 'CodexChatPane-config.json';
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url),1000);
}
function validateConfiguration(input) {
  const object = value => value && typeof value === 'object' && !Array.isArray(value);
  const strings = value => Array.isArray(value) && value.every(item => typeof item === 'string' && item.length <= 4096);
  if (!object(input) || input.version !== 1 || !object(input.data) || Object.keys(input.data).some(key => !CONFIG_KEYS.includes(key))) throw new Error(t('工具配置格式无效'));
  const result = {};
  for (const key of CONFIG_KEYS) {
    const value = input.data[key];
    if (value == null) { result[key] = null; continue; }
    if (typeof value !== 'string') throw new Error(t('工具配置格式无效'));
    if (key === 'CodexChatPane.language') { if (!['zh','en'].includes(value)) throw new Error(t('工具配置格式无效')); result[key] = value; continue; }
    const parsed = JSON.parse(value);
    let valid = true;
    if (key === PREFERENCES_KEY) valid = object(parsed) && Object.entries(parsed).every(([field,v]) => field === 'recentProjectFilter' ? v === null || strings(v) || typeof v === 'string' && v.length <= 4096 : browserPreferenceFields.includes(field) && (['chatDays','pinnedChatDays'].includes(field) ? (field==='pinnedChatDays'&&v===null)||validRecentDateRule(v) : field==='recentCatalogThrough' ? Number.isSafeInteger(v)&&v>=0 : field === 'chatProjectFilter' ? v === null || strings(v) : ['collapsedChatBranches','openStructureChatBranches','recentExcludedProjectIds','openFolders','openChatFolders','openPinnedChatFolders','openPinnedProjectIds','archiveProjectIds','recentProjectOrder','recentChatOrder','recentPinnedChatOrder','recentPinnedProjectOrder','dynamicChatOrder'].includes(field) ? strings(v) : typeof v === typeof state[field] && (typeof v !== 'number' || Number.isFinite(v) && v >= (['chatDays','pinnedChatDays','projectRecentTimeWidth','projectRecentProjectWidth','projectChatTimeWidth','chatTimeWidth','chatProjectWidth'].includes(field) ? 0 : 1) && v < 100000)));
    if (key === FOLDERS_KEY) valid = object(parsed) && Object.entries(parsed).every(([field,v]) => field === 'projectOrder' ? object(v) && Object.entries(v).every(([folder,ids]) => folder.length <= 4096 && strings(ids)) : ['projects','chats'].includes(field) ? object(v) && Object.values(v).every(item => object(item) && typeof item.folder === 'string' && Object.entries(item).every(([k,x]) => k === 'folder' ? x.length <= 4096 : k === 'folders' ? strings(x) : k === 'errorReadKey' ? typeof x === 'string' && x.length <= 4096 : ['recycled','starred'].includes(k) ? typeof x === 'boolean' : k === 'region' ? typeof x === 'string' && x.length <= 32 : ['order','manualOrder','regionEnteredAt','openedAt'].includes(k) && Number.isFinite(x))) : ['localProjectFolders','localChatFolders','recentIncludedChatIds','recentExcludedChatIds','recycledChatFolders','openFolders','openChatFolders','starredProjectIds','pinnedProjectIds'].includes(field) && strings(v));
    if (key === 'CodexChatPane.dynamic-v1') valid = object(parsed) && ['projects','chats'].every(kind => Array.isArray(parsed.groups?.[kind]) && parsed.groups[kind].every(g=>object(g) && typeof g.id==='string' && typeof g.name==='string' && g.name.length<=4096) && object(parsed.members?.[kind]) && Object.values(parsed.members[kind]).every(g=>typeof g==='string' || strings(g))) && object(parsed.views) && Object.values(parsed.views).every(v=>object(v) && strings(v.order) && strings(v.groups) && strings(v.collapsed) && (v.orders === undefined || object(v.orders) && Object.values(v.orders).every(strings)));
    if (key === PREFERENCES_KEY && CHAT_SORT_FIELDS.some(field => parsed[field] != null && parsed[field] !== 'status-desc' && !CHAT_SORT_VALUES.includes(parsed[field]))) valid = false;
    if (key === PREFERENCES_KEY && parsed.recentProjectMode != null && !['groups','blocks','flat','hidden'].includes(parsed.recentProjectMode)) valid = false;
    if(key===PREFERENCES_KEY&&parsed.recentStatus!==undefined&&recentControls(parsed).recentStatus!==parsed.recentStatus)valid=false;
    if (key === PREFERENCES_KEY && parsed.recentKeywordRules!==undefined && !(Array.isArray(parsed.recentKeywordRules)&&parsed.recentKeywordRules.every(validRecentKeywordRule))) valid = false;
    if (key===PREFERENCES_KEY&&parsed.recentProjectDays!==undefined&&(!object(parsed.recentProjectDays)||!Object.entries(parsed.recentProjectDays).every(validProjectDays)))valid=false;
    if(key===PREFERENCES_KEY&&parsed.allChatsControls!==undefined){
      const controls=parsed.allChatsControls,normalized=recentControls(controls);
      if(!object(controls)||!Object.entries(controls).every(([field,value])=>RECENT_CONTROL_FIELDS.includes(field)&&(field==='recentExcludedProjectIds'?strings(value):field==='recentProjectMode'?['groups','blocks','flat','hidden'].includes(value):value===normalized[field])))valid=false;
    }
    if (key===PREFERENCES_KEY&&parsed.allChatsDates!==undefined) {
      const dates=parsed.allChatsDates;
      if (!object(dates)||!validRecentDateRule(dates.chatDays)||
          (dates.pinnedChatDays!==null&&!validRecentDateRule(dates.pinnedChatDays))||
          (dates.recentProjectDays!==undefined&&(!object(dates.recentProjectDays)||!Object.entries(dates.recentProjectDays).every(validProjectDays)))) valid=false;
    }
    if (!valid) throw new Error(t('工具配置格式无效'));
    result[key] = value;
  }
  return result;
}
document.addEventListener('change',async event => {
  if (event.target.id !== 'config-import') return;
  const file = event.target.files?.[0]; event.target.value = '';
  if (!file) return;
  try {
    if (file.size > 5 * 1024 * 1024) throw new Error(t('配置文件超过 5 MiB'));
    const text = await file.text();
    const parsed = nativeInvoke ? await nativeInvoke('parse_exported_config', {contents:text}) : JSON.parse(text);
    const data = validateConfiguration({version:1, data: documentToStorage(importedDocument(parsed))});
    showAppConfirm({
      title: t('导入工具配置'),
      note: t('导入将覆盖工具设置和界面偏好；文件夹、对话树和历史用量请使用数据导入。继续？'),
      submit: t('继续'),
      danger: false,
      async onConfirm() {
        const previous = Object.fromEntries(CONFIG_KEYS.map(key=>[key,localStorage.getItem(key)]));
        try {
          const document = importedDocument(parsed);
          if (nativeInvoke) {
            const preferences=JSON.parse(data[PREFERENCES_KEY]||'{}');
            if(preferences.allChatsControls)preferences.allChatsControls.recentExcludedProjectIds=state.allChatsControls.recentExcludedProjectIds;
            if(preferences.allChatsDates)preferences.allChatsDates.recentProjectDays=state.allChatsDates.recentProjectDays;
            await nativeInvoke('patch_ui_preferences',{patch:Object.fromEntries(Object.entries(preferences).filter(([key])=>preferenceFields.includes(key)))});
            await applyImportedAppearance(document);
          } else {
            for (const [key,value] of Object.entries(data)) value === null ? localStorage.removeItem?.(key) : localStorage.setItem(key,value);
            await applyImportedAppearance(document);
          }
          window.location.reload();
        } catch (error) {
          for (const [key,value] of Object.entries(previous)) value === null ? localStorage.removeItem?.(key) : localStorage.setItem(key,value);
          showToast(t('导入失败'), String(error), 'error');
        }
      }
    });
  } catch(error) { showToast(t('导入失败'),String(error),'error'); }
});
async function importPaneData(){
  try{
    const path=await nativeInvoke('select_data_import');if(!path)return;
    const preview=await nativeInvoke('inspect_data_import',{path});
    const note=[t('组织数据（文件夹、排序、星标、对话树）将覆盖当前数据；用量与额度历史将合并，冲突保留本机。')];
    if(preview.conflictCount)note.push(`${t('冲突记录将保留本机：')}${preview.conflictCount}`);
    const apply=async()=>{
      clearTimeout(folderFileTimer);clearTimeout(preferenceTimer);nativeLoaded=false;nativePreferencesLoaded=false;await folderSaveQueue.catch(()=>{});
      try{const result=await nativeInvoke('apply_data_import',{path,expectedHash:preview.contentHash});sessionStorage.setItem('pane-import-result',JSON.stringify(result));window.location.reload();}
      catch(error){nativeLoaded=true;nativePreferencesLoaded=true;showToast(t('导入失败'),String(error),'error');}
    };
    if(preview.conflictCount)showAppConfirm({title:t('导入数据'),note:note.join('\n\n'),submit:t('继续'),danger:false,onConfirm:apply});
    else await apply();
  }catch(error){showToast(t('导入失败'),String(error),'error');}
}
async function handleMenuAction(button) {
  const {menuAction:action,id,ids,scope,group,source,folder,key,text:copyText,codexaction} = button.dataset;
  if (action==='toggle-chat-display') {
    if (!chatDisplayOptions.some(([field])=>field===key)) return;
    state[key]=!state[key];
    if (key==='showDateBars'||key==='previewEnabled') void saveToolConfig();
    if (key==='previewEnabled'&&!state.previewEnabled) hideConversationPreview('setting-disabled');
    savePreferences();
    render();
    return;
  }
  if (action === 'bulk-read') {
    if (!codexMcpEnabled) {
      showToast(t('操作不可用'), t('请先在设置中启用 Codex MCP 操作'), 'error');
      return;
    }
    const captured = new Map(JSON.parse(button.dataset.entries));
    const targets = chats.filter(chat=>captured.get(chat.id)===unreadRevision(chat)&&chatRegion(chat)==='unread'&&!effectiveReasons(chat).length)
      .map(chat=>({threadId:chat.id,turnId:chat.turnId ?? null,turnEndedAt:chat.turnEndedAt ?? null}));
    if (!targets.length) return;
    try {
      const failures = await nativeInvoke('mark_codex_threads_read',{targets});
      if (failures.length) {
        const count = targets.length - failures.length;
        showToast(t('批量标为已读未全部完成'),t('已确认：')+count+'/'+targets.length+' · '+failures[0][1],'error');
      }
    } finally {
      queueSourceRefresh({catalog:true});
    }
    return;
  }
  const targetIds = (ids || id || '').split(',').filter(Boolean);
  const chat = chats.find(c => c.id === id), project = byProject(chat?.projectId || id);
  if(action==='recent-project-hide'){
    const {projectid}=button.dataset;
    if(projectid&&recentProjectChecked(projectid)){
      state.recentExcludedProjectIds=[...state.recentExcludedProjectIds,projectid];
      savePreferences();
      render(true,['.project-recent-panel']);
    }
    return;
  }
  if(action==='recent-project-days'){openRecentDays('project',button.dataset.projectid);return;}
  if(action==='history-go'){await chatNavigation.go(Number(button.dataset.offset));return;}
  if(action==='app-settings'){state.settingsOpen=true;render();return;}
  if (action === 'chat-metrics') { await openChatMetrics(id); return; }
  if (action === 'chat-preview') { await showConversationPreview(id,true); return; }
  if (action === 'choose-target') { showTargetPicker(button); return; }
  if (action === 'chat-tree-attach') { await showChatTreePicker(targetIds); return; }
  if (action === 'chat-tree-root') { await moveChatBranch(targetIds,action); return; }
  if (action === 'chat-tree-dissolve') { await dissolveChatBranches(targetIds); return; }
  if (action === 'copy') { await navigator.clipboard.writeText(copyText); return; }
  if (action === 'open') {
    if (chat) await openChat(chat);
    return;
  }
  if (action === 'codex-action') {
    if (chat) {if(codexaction==='delete')confirmChatDelete(chat);else await runCodexChatAction(chat,codexaction);}
    return;
  }
  if(action==='codex-project'){
    const target=byProject(folder);
    if(chat&&target&&!target.synthetic)await runCodexChatAction(chat,'move-project',null,target.id);
    return;
  }
  if(action==='codex-project-remove'){
    if(chat)await runCodexChatAction(chat,'move-project');
    return;
  }
  if (action === 'recent-auto' || action === 'recent-include' || action === 'recent-exclude') {
    for (const targetId of targetIds) {
      state.recentIncludedChatIds[action === 'recent-include' ? 'add' : 'delete'](targetId);
      state.recentExcludedChatIds[action === 'recent-exclude' ? 'add' : 'delete'](targetId);
    }
    saveFolders();
  }
  if (action === 'toggle-chat-star') toggleChatStar(chat);
  if (action === 'toggle-project-star') toggleProjectStar(project);
  if (action === 'codex-project-pin') await runCodexProjectPin(project);
  if (action === 'directory') {
    if (!project?.path) return;
    await nativeInvoke?.('open_project_directory',{projectPath:project.path});
    return;
  }
  if (action === 'new') { await requestNewChat(project); return; }
  if (action === 'locate' && chat) {
    chatNavigation.invalidate();
    state.projectsCollapsed = false; state.projectChatsCollapsed = false;
    state.tab = 'project'; state.projectId = chat.projectId;
    state.selectedChatId = chat.id; state.selectedChatFolder = ''; state.projectChatQuery = ''; state.projectQuery = '';
    revealProjectInStructure(project); revealChatInStructure(chat);
  }
  if (action === 'folder' && chat) for (const targetId of targetIds) {
    const target = chats.find(item => item.id === targetId);
    if (target?.projectId === chat.projectId) target.folder = folder;
  }
  if (action === 'project-folder') moveProjectsToFolder(targetIds,folder);
  if (action === 'nest-project-folder') moveProjectFolder(key, folder || '');
  if (action === 'nest-chat-folder') moveChatFolder(key, folder || '');
  if (action === 'project-folder-new') showFolderEditor('project',button.dataset.parent || '');
  if (action === 'chat-folder-new') showFolderEditor('chat',button.dataset.parent || '','',button.dataset.projectid || chat?.projectId || state.projectId,button.dataset.entry || 'normal');
  if (action === 'folder-rename') renameChatFolder(key);
  if (action === 'folder-delete') { showFolderConfirm('chat', key); return; }
  if (action === 'project-folder-delete') { showFolderConfirm('project', key); return; }
  if (action === 'folder-trash') recycleChatFolder(key);
  if (action === 'folder-restore') restoreChatFolder(key);
  if (action === 'folder-toggle') {
    const folders = chatFolderSet(button.dataset.entry);
    folders.has(key) ? folders.delete(key) : folders.add(key);
  }
  if (action === 'project-folder-toggle') state.openFolders.has(key) ? state.openFolders.delete(key) : state.openFolders.add(key);
  if (action === 'project-folder-rename') { renameProjectFolder(key); return; }
  if (action === 'folders-open' || action === 'folders-close') {
    const projectView = scope === 'projects', set = projectView ? state.openFolders : state.openChatFolders;
    const keys = projectView ? projectFolderKeys() : chatFolderKeys();
    for (const folderKey of keys) action === 'folders-open' ? set.add(folderKey) : set.delete(folderKey);
  }
  if (action === 'export') void exportConfiguration();
  if (action === 'import') document.getElementById('config-import').click();
  render();
}

const recentChatLists = '.recent-pinned-items, .recent-regular-list';
function selectionRows(kind, row) {
  const project = kind === 'project';
  const selector = project ? '.project-row[data-project]' : '.chat-row[data-chat]';
  const list = row.closest(project ? '.tree' : '.project-chat-list');
  const container = list || row.closest(project ? '.project-structure' : `${recentChatLists}, .project-recent-list, .project-chat-structure`);
  const rows = [...(container?.querySelectorAll(selector) || [])];
  if (list && !project) {
    const pin=row.closest('.chat-folder-section[data-pin-folder]');
    return rows.filter(item=>pin ? pin.contains(item) : !item.closest('.chat-folder-section[data-pin-folder]'));
  }
  if (list) return rows.filter(item => !item.closest('.pin-folder'));
  return rows;
}
function updateRowSelection(kind, row, event) {
  if (!event.ctrlKey && !event.metaKey && !event.shiftKey) return false;
  const project = kind === 'project', set = state[project ? 'selectedProjectIds' : 'selectedChatIds'];
  const anchorKey = project ? 'projectSelectionAnchor' : 'chatSelectionAnchor';
  const dataKey = project ? 'project' : 'chat';
  const id = row.dataset[dataKey];
  const currentId = project ? state.projectId : row.closest('.project-recent-list') ? recentSelectedId() : state.selectedChatId;
  if (!set.size && currentId && currentId !== id) {
    const visible = selectionRows(kind, row).some(item => item.dataset[dataKey] === currentId);
    if (visible) {
      set.add(currentId);
      if (!state[anchorKey]) state[anchorKey] = currentId;
    }
  }
  if (event.shiftKey) {
    const rows = selectionRows(kind, row);
    const ids = rows.map(item => item.dataset[dataKey]);
    let end = rows.indexOf(row);
    if (end < 0) end = ids.indexOf(id);
    let start = state[anchorKey] ? ids.indexOf(state[anchorKey]) : end;
    if (start < 0) start = end;
    if (end >= 0) {
      if (!event.ctrlKey && !event.metaKey) set.clear();
      const from = Math.min(start, end), to = Math.max(start, end);
      for (let i = from; i <= to; i++) set.add(ids[i]);
    } else set.add(id);
    if (!state[anchorKey]) state[anchorKey] = id;
  } else {
    set.has(id) ? set.delete(id) : set.add(id);
    state[anchorKey] = id;
  }
  event.preventDefault();
  render();
  return true;
}

document.addEventListener("click", async event => {
  const quotaRefresh = event.target.closest('[data-action="refresh-quota"]');
  if(quotaRefresh&&nativeInvoke){
    event.preventDefault();
    if(quotaRefreshButtonBusy)return;
    quotaRefreshButtonBusy=true;quotaRefresh.disabled=true;quotaRefresh.setAttribute('aria-busy','true');
    try{await refreshLiveRateLimits(true,true);}
    finally{quotaRefreshButtonBusy=false;const button=document.querySelector('[data-action="refresh-quota"]');if(button){button.disabled=false;button.removeAttribute('aria-busy');}}
    return;
  }
  const readBadge = event.target.closest('[data-action="bulk-read-menu"]');
  if (readBadge) {
    event.preventDefault();
    const anchor = readBadge.getBoundingClientRect();
    showBulkReadMenu(readBadge,event.detail?event.clientX:anchor.left,event.detail?event.clientY:anchor.top);
    return;
  }
  const noticeAction = event.target.closest('[data-quota-action],[data-quota-dismiss]');
  if (noticeAction && nativeInvoke) {
    const action=noticeAction.dataset.quotaAction;
    if(action==='prev'||action==='next'){
      try{await quotaNoticeView.step(action==='prev'?-1:1);}catch(error){showToast(t('操作失败'),String(error),'error');}
    }
    else if(action==='details'){
      try{await nativeInvoke('open_usage_window');}catch(error){showToast(t('操作失败'),String(error),'error');}
    } else if(action==='refresh-current') quotaNoticeView.refreshCurrent();
    else quotaNoticeView.close();
    return;
  }
  if (event.target.closest('.status-quota') && nativeInvoke) {
    await openQuotaNotice();
    return;
  }
  if (isPreviewWindow) previewLog('event-click', {target: previewEventTarget(event.target), button: event.button, detail: event.detail, x: event.clientX, y: event.clientY});
  const metricsAction = event.target.closest('[data-metrics-action]');
  if (metricsAction) {
    event.preventDefault();
    hideContextMenu();
    const {metricsAction:action,id,scope} = metricsAction.dataset;
    if (action === 'close') closeChatMetrics();
    else if (action === 'back') backChatMetrics();
    else if (action === 'scope' && metricsView?.data) { metricsView.scope = scope; renderMetricsSelection(); }
    else if (action === 'page') await loadMetricsPage(Number(metricsAction.dataset.offset));
    else if (action === 'refresh' && metricsView) await openChatMetrics(metricsView.threadId);
    else if (action === 'open' || action === 'agent') await openChatMetrics(id,action === 'agent');
    return;
  }
  const submenuTrigger = event.target.closest('.context-submenu-trigger');
  if (submenuTrigger) {
    event.preventDefault();
    const submenu = submenuTrigger.closest('.context-submenu');
    submenu.classList.toggle('open');
    submenuTrigger.setAttribute('aria-expanded', String(submenu.classList.contains('open')));
    return;
  }
  if(!event.target.closest('[data-action="app-menu"], [data-action="open-chat-display"]'))hideContextMenu();
  const folderCancel = event.target.closest('#folder-editor button[value="cancel"], #folder-editor .folder-editor-close');
  if (folderCancel && folderCancel.getAttribute('type') === 'button') {
    event.preventDefault();
    closeAppDialog(true);
    return;
  }
  if (!event.target.closest('.picker')) closePicker();
  if (!event.target.closest('.recent-more')) {
    const more = document.querySelector('.recent-more[open]');
    if (more) more.open = false;
  }
  const menuAction = event.target.closest('[data-menu-action]');
  if (menuAction) {
    if (menuAction.getAttribute('aria-disabled') === 'true') { showToast(t('操作不可用'), menuAction.title, 'error'); return; }
    hideContextMenu();
    try { await handleMenuAction(menuAction); } catch(error) { showToast(t('操作失败'),String(error),'error'); }
    return;
  }
  const windowControl = event.target.closest("[data-window-action]");
  if (windowControl) { await windowAction(windowControl.dataset.windowAction); return; }
  if (!event.target.closest(".theme-control, .font-control")) document.querySelectorAll(".theme-control[open], .font-control[open]").forEach(control => control.removeAttribute("open"));
  const projectEl = event.target.closest("[data-project]");
  if (projectEl && (!event.target.closest('[data-action]') || event.target.closest('[data-action="toggle-project-box"]'))) {
    if (suppressChatOpen) return;
    const boxToggle=Boolean(event.target.closest('[data-action="toggle-project-box"]'));
    if(!boxToggle)chatNavigation.invalidate();
    if (!boxToggle && updateRowSelection('project',projectEl,event)) return;
    const project = byProject(projectEl.dataset.project);
    if (state.projectChatLayout === 'inline') {
      const previousOpen=state.openProjectId,hadMultiSelection=state.selectedProjectIds.size>0;
      const node = projectEl.closest('.project-node'), entry = node?.dataset.projectEntry || 'normal';
      const branch = node?.dataset.projectBranch || '';
      if(!boxToggle)state.projectTreeLocation = {id:project.id,branch:entry === 'pin' ? currentProjectBranch(project) : projectTreeBranch(project,branch),entry};
      if (entry === 'pin') state.openPinnedProjectIds.has(project.id) ? state.openPinnedProjectIds.delete(project.id) : state.openPinnedProjectIds.add(project.id);
      else {
        const closing = projectBoxOpen(project,entry,branch);
        state.openProjectId = closing ? '' : project.id;state.openProjectBranch = branch;
      }
      if(!boxToggle){state.selectedProjectIds.clear();state.selectedProjectFolder = '';state.projectId = project.id;state.projectSelectionAnchor = project.id;}
      const scopes=state.projectArchiveOpen?['.project-archive-panel']:[];
      if(hadMultiSelection)render(false,['.project-structure',...scopes]);else{refreshProjectBoxes(new Set([previousOpen,project.id]));render(false,scopes);}return;
    }
    state.selectedProjectIds.clear();
    state.projectId = project.id;
    state.projectSelectionAnchor = project.id;
    state.selectedProjectFolder = "";
    const keepChat = chats.find(item => item.id === state.selectedChatId && item.projectId === project.id);
    state.selectedChatId = keepChat?.id || "";
    state.tab = "project";
    state.projectChatQuery = "";
    const branch = projectEl.closest('[data-pin-folder]') ? undefined : projectEl.dataset.projectFolder || AUTO_PROJECT_FOLDER_KEY;
    expandProjectPath(project, branch);
    state.projectTreeLocation.entry = projectEl.closest('[data-pin-folder]') ? 'pin' : 'normal';
    if (state.projectRecentLinked) {
      queueLinkedFocus(".project-pane .project-structure", "project", project.id);
      if (keepChat) revealChatInStructure(keepChat);
      else {
        const latest = [...chats].filter(item => item.projectId === project.id && !effectiveReasons(item).length).sort((a, b) => b.timelineAt - a.timelineAt)[0];
        if (latest) revealChatInStructure(latest);
      }
    }
    render(false,['.project-chat-structure','.project-archive-panel']);
    return;
  }
  const folderEl = event.target.closest('.folder-row')?.closest('[data-folder]');
  if (folderEl && !event.target.closest("[data-action], .dynamic-window-control")) {
    if(suppressChatOpen)return;
    state.selectedProjectIds.clear();
    state.selectedProjectFolder = folderEl.dataset.folder;
    render(false,[]);
    return;
  }
  const tab = event.target.closest("[data-tab]");
  if (tab) { state.settingsOpen = false; state.selectedProjectIds.clear(); state.selectedChatIds.clear(); state.tab = tab.dataset.tab; render(); return; }
  const action = event.target.closest("[data-action]");
  if (action) {
    const name = action.dataset.action;
    if (name === 'toggle-project-chat-layout') {
      switchProjectChatLayout(state.projectChatLayout === 'inline' ? 'separate' : 'inline');
      render(false,['.project-structure','.project-chat-structure','.project-archive-panel']);return;
    }
    if (name === 'toggle-main-search' || name === 'close-main-search') {
      state.mainSearchOpen = name === 'toggle-main-search' && !state.mainSearchOpen;
      if (!state.mainSearchOpen) state.mainSearchQuery = '';
      render(true,['.main-search-bar','.main-search-results']);
      if (state.mainSearchOpen) focusInput('main-query',state.mainSearchQuery.length);
      else document.querySelector('[data-action="toggle-main-search"]')?.focus({preventScroll:true});
      return;
    }
    if(name==='toggle-all-chats'){toggleAllChats();return;}
    if(name==='app-menu'){
      const menu=document.getElementById('context-menu');
      if(!menu.hidden&&action.getAttribute('aria-expanded')==='true'){hideContextMenu();return;}
      const box=action.getBoundingClientRect();displayMenu(menuButton('设置','app-settings'),box.left,box.bottom);action.setAttribute('aria-expanded','true');return;
    }
    if (name === 'select-search-result') {
      if(state.allChatsOpen)toggleAllChats();
      chatNavigation.invalidate();
      state.projectsCollapsed = false; state.projectChatsCollapsed = false;
      const chat = action.dataset.resultKind === 'chat' ? chats.find(chat=>chat.id===action.dataset.id) : null;
      if (chat) revealChatInStructure(chat,false);else {
        revealProjectInStructure(byProject(action.dataset.id));
        state.selectedChatId = '';state.selectedChatFolder = '';state.selectedChatIds.clear();
      }
      state.mainSearchOpen = false;state.mainSearchQuery = '';
      render();
      if (chat) await openChat(chat);
      return;
    }
    if (name === 'new-project-chat') { await requestNewChat(byProject(action.dataset.id));return; }
    if (name === 'history-back' || name === 'history-forward') {
      await (name === 'history-back' ? chatNavigation.back() : chatNavigation.forward());
      return;
    }
    if (name === 'pick-target') {
      const request = targetPickerRequest;
      if (!request) return;
      const value = action.dataset.value;
      document.getElementById('target-picker').close();
      targetPickerRequest = null;
      const key = request.targetaction.startsWith('group-') ? 'group' : 'folder';
      await handleMenuAction({dataset:{...request,menuAction:request.targetaction,[key]:value}});
      return;
    }
    if (['toggle-chat-tree-target','select-chat-tree-target','confirm-chat-tree-target','cancel-chat-tree-target'].includes(name)) {
      const request=chatTreePickerRequest,dialog=action.closest('#target-picker');
      if (!request || !dialog?.open || action.disabled || request.pending) return;
      if (name==='toggle-chat-tree-target') {
        const key=action.dataset.branchKey, folds=request.query?request.searchFolds:request.folds;
        folds.has(key)?folds.delete(key):folds.add(key);
        renderChatTreePicker(dialog);
        dialog.querySelector(`[data-branch-key="${CSS.escape(key)}"]`)?.focus({preventScroll:true});
      } else if (name==='select-chat-tree-target') {
        const key=action.dataset.value;
        if (!request.allowed.has(key)) return;
        dialog.querySelector('[data-action="select-chat-tree-target"][aria-pressed="true"]')?.setAttribute('aria-pressed','false');
        request.selected=key;
        action.setAttribute('aria-pressed','true');
        dialog.querySelector('[data-action="confirm-chat-tree-target"]').disabled=false;
      } else {
        if (name==='confirm-chat-tree-target') {
          request.pending=true;
          action.disabled=true;
          const saved=await moveChatBranch(request.ids,'chat-tree-attach',request.selected);
          if (chatTreePickerRequest!==request) return;
          request.pending=false;
          if (!saved) { action.disabled=!request.selected; return; }
        }
        chatTreePickerRequest=null;
        chatTreeTierObserver?.disconnect();
        if (isChatTreePickerWindow) await nativeWindow.close();
        else dialog.close();
      }
      return;
    }
    if (name === 'toggle-chat-branch') { toggleChatBranch(action.dataset.branchKey,action); return; }
    if (name === 'toggle-picker') { event.preventDefault(); togglePicker(action); return; }
    if (name === 'toggle-settings') { state.settingsOpen = !state.settingsOpen; render(); return; }
    if (name === 'close-settings') { state.settingsOpen = false; render(); return; }
    if (name === 'set-language') { setLanguage(action.dataset.language === 'en' ? 'en' : 'zh'); void saveToolConfig(); render(); return; }
    if (name === 'toggle-date-bars') { state.showDateBars = !state.showDateBars; void saveToolConfig(); render(); return; }
    if (name === 'toggle-chat-models') {
      state.showChatModels=!state.showChatModels;savePreferences();render();return;
    }
    if (name === 'open-recent-days') { openRecentDays(action.dataset.dayScope,action.dataset.projectId); return; }
    if (name === 'toggle-recent-pinned') {
      if(state.showRecentPinned)recentPinnedScrollTop=document.querySelector('.recent-pinned-items')?.scrollTop??recentPinnedScrollTop;
      state.showRecentPinned = !state.showRecentPinned;
      savePreferences();render(true,['.project-recent-panel']);
      const list=document.querySelector('.recent-pinned-items');if(list)list.scrollTop=recentPinnedScrollTop;
      return;
    }
    if (name === 'toggle-conversation-preview') {
      state.previewEnabled = !state.previewEnabled;
      if (!state.previewEnabled) hideConversationPreview('setting-disabled');
      void saveToolConfig(); render(); return;
    }
    if (name === 'set-window-mode') {
      await chooseWindowMode(action.dataset.windowMode);
      return;
    }
    if (name === 'set-log-level') {
      const level = action.dataset.logLevel;
      if (!['error','warn','info','debug'].includes(level)) return;
      const previous = state.logLevel;
      state.logLevel = level;
      try { if (nativeInvoke) await nativeInvoke('save_tool_config',{config:toolConfig()}); }
      catch (error) { state.logLevel = previous; showToast(t('无法修改日志级别'),String(error),'error'); }
      render(); return;
    }
    if (name === 'export-config') { void exportConfiguration(); return; }
    if (name === 'import-config') { document.getElementById('config-import')?.click(); return; }
    if (name === 'export-data') { try{await nativeInvoke('export_data_file');}catch(error){showToast(t('导出失败'),String(error),'error');} return; }
    if (name === 'import-data') { void importPaneData(); return; }
    if (name === 'open-conversation-preview') { await showConversationPreview(action.dataset.id); return; }
    if (name === 'close-conversation-preview') { hideConversationPreview('close-action'); return; }
    if (name === 'toggle-preview-details') { togglePreviewDetails(); return; }
    if (name === 'toggle-conversation-preview-pin') {
      action.disabled=true;
      const enabled=!state.previewPinned;
      try {await nativeInvoke('set_always_on_top',{enabled});state.previewPinned=enabled;renderConversationPreview(false,'position');}
      catch(error){showToast(t('操作失败'),String(error),'error');}
      finally{action.disabled=false;}
      return;
    }
    if (name === 'preview-attachment') {
      if(action.hasAttribute('data-image'))showPreviewImage(action.querySelector('img'));
      else try{await nativeInvoke('preview_attachment',previewAttachmentArgs(action,true));}
      catch(error){action.textContent=action.textContent+' · '+String(error);action.disabled=true;}
      return;
    }
    if (name === 'pick-project') {
      const value = action.dataset.value;
      const pickerId = action.dataset.pickerId;
      if (pickerId === 'chat-project' || pickerId === 'recent-project') {
        const recent = pickerId === 'recent-project';
        if (recent) {
          const ids = state.recentExcludedProjectIds;
          state.recentExcludedProjectIds = recentProjectChecked(value) ? [...ids,value] : ids.filter(id=>id!==value);
        } else {
          const options = projectPickerOptions();
          const selected = state.chatProjectFilter ?? options.map(option=>option.value);
          const next = selected.includes(value) ? selected.filter(id=>id!==value) : [...selected,value];
          state.chatProjectFilter = options.every(option=>next.includes(option.value)) ? null : next;
        }
        const checked = recent ? recentProjectChecked(value) : state.chatProjectFilter === null || state.chatProjectFilter.includes(value);
        action.setAttribute('aria-selected', String(checked));
        action.querySelector('.choice-check').innerHTML = checked ? icon('check') : '';
        const trigger = action.closest('.picker').querySelector('.project-filter-trigger');
        trigger.classList.toggle('active', recent ? state.recentExcludedProjectIds.length>0 : state.chatProjectFilter !== null);
        trigger.querySelector('.filter-count')?.remove();
        if (!recent && state.chatProjectFilter?.length) trigger.insertAdjacentHTML('beforeend', ui`<span class="filter-count">${state.chatProjectFilter.length}</span>`);
        if (recent) {
          const panel = document.querySelector('.project-recent-panel');
          const rows = projectRecentChats();
          const filters = panel?.querySelector('.recent-status-filters');
          if (filters) {
            filters.innerHTML = recentStatusButtons(rows);
            fitRecentHeader(filters.parentElement);
          }
          const list = panel?.querySelector('.project-recent-list');
          if (list) list.innerHTML = projectRecentListMarkup(rows);
          void refreshRecentTiers();void refreshVisibleChatModels();
        }
        savePreferences();
      } else {
        newChatProjectId = value;
        action.closest('[role="listbox"]').querySelectorAll('[role="option"]').forEach(option => {
          const selected = option === action;
          option.setAttribute('aria-selected',String(selected));
          option.querySelector('.choice-check').innerHTML = selected ? icon('check') : '';
        });
      }
      return;
    }
    if (name === 'project-filter-all' || name === 'project-filter-clear') {
      const recent = action.dataset.pickerId === 'recent-project', all = name === 'project-filter-all';
      if (recent) {
        state.recentExcludedProjectIds = all ? [] : [...new Set([...state.recentExcludedProjectIds,...projectPickerOptions().map(option=>option.value)])];
      } else state.chatProjectFilter = all ? null : [];
      render(false,recent ? ['.project-recent-panel'] : null);
      return;
    }
    if (name === 'toggle-recent-star') {
      state.recentStarOnly = !state.recentStarOnly;
      render(false,['.project-recent-panel', ...(state.mainSearchOpen ? ['.main-search-results'] : [])]);
      return;
    }
    if (name === 'filter-recent-status') {
      const status = action.dataset.status;
      if (status !== state.recentStatus && recentStatusOptions.some(([key]) => key === status)) {
        state.recentStatus = status;
        render(false,['.project-recent-panel']);
      }
      return;
    }
    if (name === 'pick-option') {
      const value = action.dataset.value;
      if (action.dataset.pickerId === 'chat-project') state.chatProjectFilter = value ? [value] : null;
      if (action.dataset.pickerId === 'new-chat-project') newChatProjectId = value;
      const owner = action.closest('.picker');
      owner.querySelector('.picker-trigger span').textContent = action.lastElementChild.textContent;
      owner.querySelectorAll('[role="option"]').forEach(option => option.setAttribute('aria-selected',String(option === action)));
      closePicker();
      if (action.dataset.pickerId === 'main-search-scope') {
        if (['dynamic','project','chat','all'].includes(value)) state.mainSearchScope = value;
        render(true,['.main-search-results']);
        document.querySelector('[data-input="main-query"]')?.focus({preventScroll:true});
      }
      if (action.dataset.pickerId === 'chat-project') render();
      return;
    }
    if (name === 'select-project') {
      if (suppressChatOpen) return;
      const project = byProject(action.dataset.id);
      if (!project) return;
      chatNavigation.invalidate();
      state.selectedProjectIds.clear();
      state.selectedChatIds.clear();
      state.projectId = project.id;
      state.projectSelectionAnchor = project.id;
      state.selectedProjectFolder = '';
      state.selectedChatId = '';
      state.selectedChatFolder = '';
      state.projectQuery = '';
      state.projectChatQuery = '';
      state.tab = 'project';
      revealProjectInStructure(project);
      render();
      return;
    }
    if (name === 'toggle-project-star') { toggleProjectStar(byProject(action.dataset.id)); }
    if (name === 'toggle-chat-star') { toggleChatStar(chats.find(chat => chat.id === action.dataset.id)); }
    if (name === 'codex-project-pin') {
      if (action.getAttribute('aria-disabled') === 'true') { showToast(t('操作不可用'), action.title, 'error'); return; }
      await runCodexProjectPin(byProject(action.dataset.id));
      return;
    }
    if (name === 'codex-chat-action') {
      if (action.getAttribute('aria-disabled') === 'true') { showToast(t('操作不可用'), action.title, 'error'); return; }
      const chat = chats.find(item => item.id === action.dataset.id);
      if (chat) await runCodexChatAction(chat, action.dataset.codexaction);
      return;
    }
    if (name === 'toggle-search' || name === 'close-search') {
      const scope = action.dataset.searchScope;
      const fields = {project:['projectSearchOpen','projectQuery'], 'project-chat':['projectChatSearchOpen','projectChatQuery'], chat:['chatSearchOpen','chatQuery'], recent:['recentSearchOpen','recentQuery']}[scope];
      if (!fields) return;
      state[fields[0]] = name === 'toggle-search' ? !state[fields[0]] : false;
      if (!state[fields[0]]) state[fields[1]] = '';
      render();
      if (state[fields[0]]) focusInput(`${scope}-query`,state[fields[1]].length);
      return;
    }
    if (name === 'toggle-row-check') {
      const kind = action.dataset.kind;
      const row = action.closest(kind === 'project' ? '[data-project]' : '[data-chat]');
      if (row && updateRowSelection(kind, row, event)) return;
      const set = kind === 'project' ? state.selectedProjectIds : state.selectedChatIds;
      const id = action.dataset.id;
      if (id) {
        set.has(id) ? set.delete(id) : set.add(id);
        state[kind === 'project' ? 'projectSelectionAnchor' : 'chatSelectionAnchor'] = id;
      }
    }
    if (name === "set-theme" && THEME_MODES.includes(action.dataset.theme)) { state.theme = action.dataset.theme; void saveToolConfig(); }
    if (name === 'toggle-font-row-bold') {
      state.fontRowBold = !state.fontRowBold;
      applyFontSize();
      action.classList.toggle('active',state.fontRowBold);
      action.setAttribute('aria-pressed',String(state.fontRowBold));
      void saveToolConfig();
      return;
    }
    if (name === 'nudge-font') {
      const field = FONT_FIELDS[action.dataset.font];
      const delta = Number(action.dataset.delta);
      if (field && Number.isFinite(delta)) {
        state[field] = clampFont(state[field] + delta);
        applyFontSize();
        const value = action.closest('.font-step')?.querySelector('[data-font-value]');
        if (value) value.textContent = formatFont(state[field]);
        void saveToolConfig();
      }
      return;
    }
    if (name === 'toggle-language') { setLanguage(language() === 'zh' ? 'en' : 'zh'); void saveToolConfig(); }
    if (name === 'toggle-codex-mcp') {
      if (codexMcpEnabled) {
        codexMcpEnabled = false;
        if (nativeInvoke) void saveToolConfig();
        else localStorage.setItem(CODEX_MCP_CONSENT_KEY, 'disabled');
        render();
      } else confirmCodexMcpUse();
      return;
    }
    if (name === "toggle-window-pin") {
      await chooseWindowMode(state.windowMode === 'codex' ? 'global' : state.windowMode === 'global' ? 'normal' : 'codex');
      return;
    }
    if (name === "toggle-project-folder") {
      const key = action.dataset.folderKey;
      state.openFolders.has(key) ? state.openFolders.delete(key) : state.openFolders.add(key);
      refreshProjectDragFolder(key);render(false,[]);return;
    }
    if (name === "toggle-chat-folder") {
      const key = action.dataset.folderKey;
      const folders = chatFolderSet(action.closest('[data-chat-entry]')?.dataset.chatEntry);
      folders.has(key) ? folders.delete(key) : folders.add(key);
      refreshChatLists(action.closest('[data-project-id]').dataset.projectId,action.closest('[data-chat-entry]')?.dataset.chatEntry||'normal');render(false,[]);return;
    }
    if (name === 'open-recent-rules') { if(!state.allChatsOpen)showRecentRulesDialog(); return; }
    if (name === 'set-recent-rules-tab') {
      recentRulesTab = action.dataset.ruleTab === 'exclude' ? 'exclude' : 'include';
      refreshRecentRulesDialog();
      return;
    }
    if(name==='add-recent-keyword-rule'||name==='edit-recent-keyword-rule'){
      recentRulesTab='exclude';showRecentKeywordEditor(name==='add-recent-keyword-rule'?null:Number(action.dataset.index));return;
    }
    if(name==='cancel-recent-keyword-rule'){refreshRecentRulesDialog();return;}
    if(name==='delete-recent-keyword-rule'){
      const index=Number(action.dataset.index),form=action.closest('[data-recent-keyword-editor]');
      state.recentKeywordRules.splice(index,1);
      if (form) {
        if (index===recentKeywordEditIndex) showRecentKeywordEditor(null);
        else if (recentKeywordEditIndex!==null && index<recentKeywordEditIndex) recentKeywordEditIndex--;
        form.querySelector('[data-recent-keyword-rows]').innerHTML=recentKeywordRows();
        form.elements.pattern.focus();
      } else refreshRecentRulesDialog();
      savePreferences();render(true,['.project-recent-panel','.main-search-results']);return;
    }
    if (name === 'clear-recent-rule') {
      state.recentIncludedChatIds.delete(action.dataset.id);
      state.recentExcludedChatIds.delete(action.dataset.id);
      render();
      document.getElementById('recent-rules-dialog').innerHTML = recentRulesDialogMarkup();
      return;
    }
    if (name === 'toggle-recent-project-column') {
      state.recentProjectMode=state.recentProjectMode==='groups'?'hidden':'groups';
      state.recentProjectColumnVisible=false;savePreferences();render(true,['.project-recent-panel']);return;
    }
    if (name === 'toggle-recent-chat-sort') {
      if (state.recentChatSort==='custom') {
        state.recentChatSort='status-asc';
      }
      else { state.recentChatOrder=[...new Set([...state.recentChatOrder,...projectRecentChats().map(chat=>chat.id)])];state.recentChatSort='custom'; }
      savePreferences();render(true,['.project-recent-panel']);return;
    }
    if (name === 'toggle-recent-project-group') {
      if (suppressChatOpen) return;
      const id=action.dataset.id,top=action.getBoundingClientRect().top;
      recentCollapsedProjects.has(id)?recentCollapsedProjects.delete(id):recentCollapsedProjects.add(id);
      render(true,['.project-recent-panel']);
      const list=document.querySelector('.recent-regular-list');
      const heading=list?.querySelector(`[data-action="toggle-recent-project-group"][data-id="${CSS.escape(id)}"]`);
      if(heading)list.scrollTop+=heading.getBoundingClientRect().top-top;
      return;
    }
    if (name === 'toggle-recent-pin-section') {
      if (suppressChatOpen) return;
      if(!recentPinnedCollapsed)recentPinnedScrollTop=document.querySelector('.recent-pinned-items')?.scrollTop??recentPinnedScrollTop;
      recentPinnedCollapsed=!recentPinnedCollapsed;
      render(true,['.project-recent-panel']);
      const list=document.querySelector('.recent-pinned-items');if(list)list.scrollTop=recentPinnedScrollTop;
      return;
    }
    if (name === 'open-chat-display') {
      if(document.getElementById('context-menu').dataset.display==='true'){hideContextMenu();return;}
      const anchor=action.hidden?action.closest('.folder-view-label').querySelector('.recent-more summary'):action;
      const box=anchor.getBoundingClientRect();
      displayMenu(chatDisplayOptions.map(([key,label])=>menuChoice(label,'toggle-chat-display',{key},state[key],'menuitemcheckbox')).join(''),box.left,box.bottom);
      document.getElementById('context-menu').dataset.display='true';syncDisplayControls();
      return;
    }
    if (name === 'toggle-project-section') {
      if (action.dataset.kind === 'project') state.projectsCollapsed = !state.projectsCollapsed;
      else if (action.dataset.kind === 'chat') switchProjectChatLayout('inline');
      else return;
      render(false,['.project-structure','.project-chat-structure','.project-archive-panel']);
      return;
    }
    if (name === 'clear-selection') {
      state[action.dataset.kind === 'project' ? 'selectedProjectIds' : 'selectedChatIds'].clear();
    }
    if (name === 'toggle-recent-project-sort') return;
    if (name === 'nudge-folder') nudgeFolder(action.dataset.kind, action.dataset.folderKey, action.dataset.delta);
    if (name === 'new-project-folder') showFolderEditor('project',action.dataset.parent || '');
    if (name === 'toggle-chats-archive') state.chatsLowerPanel = state.chatsLowerPanel === 'archive' ? '' : 'archive';
    if (name === 'toggle-project-archive') {
      state.projectArchiveOpen = !state.projectArchiveOpen;
    }
    if (name === 'close-chats-lower') state.chatsLowerPanel = '';
    if (name === "toggle-chat-archive-pane") state.chatArchiveOpen = !state.chatArchiveOpen;
    if (name === "cycle-name-sort") return;
    if (name === 'cycle-project-name-sort') return;
    if (name === "cycle-global-project-sort") state.globalProjectSort = state.globalProjectSort === "off" ? "asc" : state.globalProjectSort === "asc" ? "desc" : "off";
    if (name === "new-chat-folder") showFolderEditor('chat');
    if (name === 'new-chat-subfolder') showFolderEditor('chat',action.dataset.parent || '');
    if (name === 'new-chat') { if (action.dataset.global === 'true') showProjectChooser(); else await requestNewChat(action.dataset.projectId?byProject(action.dataset.projectId):selectedProject()); return; }
    if (name === "rename-chat-folder") renameChatFolder(action.dataset.folderKey);
    if (name === 'delete-chat-folder') { showFolderConfirm('chat', action.dataset.folderKey); return; }
    if (name === 'delete-project-folder') { showFolderConfirm('project', action.dataset.folder); return; }
    if (name === "recycle-chat-folder") recycleChatFolder(action.dataset.folderKey);
    if (name === "restore-chat-folder") restoreChatFolder(action.dataset.folderKey);
    const chat = action.dataset.id ? chats.find(c => c.id === action.dataset.id) : null;
    if (chat && name === "move-chat-out") {
      chat.folder = "";
    }
    render();
    return;
  }
  const chatFolderEl = event.target.closest("[data-chat-folder-toggle]");
  if (chatFolderEl) {
    chatNavigation.invalidate();
    const folders = chatFolderSet(chatFolderEl.closest('[data-chat-entry]')?.dataset.chatEntry);
    const key = chatFolderEl.dataset.chatFolderToggle;
    folders.has(key) ? folders.delete(key) : folders.add(key);
    state.selectedChatIds.clear();
    state.selectedChatFolder = chatFolderEl.dataset.chatFolderToggle;
    state.selectedChatId = "";
    refreshChatLists(chatFolderEl.closest('[data-project-id]').dataset.projectId,chatFolderEl.closest('[data-chat-entry]')?.dataset.chatEntry||'normal');render(false,[]);
    return;
  }
  const chatEl = event.target.closest("[data-chat]");
  if (chatEl && !event.target.closest("[data-action]")) {
    if (suppressChatOpen) return;
    chatNavigation.invalidate();
    if (chatEl.closest('.project-chat-list,.project-recent-list') && updateRowSelection('chat',chatEl,event)) return;
    const chat = chats.find(c => c.id === chatEl.dataset.chat);
    if (!chat) return;
    if (chatEl.closest('.project-recent-list') && !state.projectRecentLinked) {
      if (state.selectedChatIds.size) {state.selectedChatIds.clear();syncMainSelection();}
      state.chatSelectionAnchor=chat.id;
      const released=selectRecentChat(chat),opening=openChat(chat);
      if(released)render(true,['.project-recent-panel']);
      await opening;return;
    }
    const previousOpen=state.openProjectId,previousOpenBranch=state.openProjectBranch,previousChatFolders=state.openChatFolders.size,previousCollapsed=state.collapsedChatBranches.size;
    const hadMultiple=state.selectedProjectIds.size>0||state.selectedChatIds.size>0,projectsWereCollapsed=state.projectsCollapsed;
    state.selectedChatIds.clear();
    const fromProjectRecent = Boolean(chatEl.closest('.project-recent-list'));
    state.selectedChatFolder = "";
    state.selectedChatId = chat.id;
    state.chatSelectionAnchor = chat.id;
    const released=fromProjectRecent&&selectRecentChat(chat),opening=openChat(chat);
    void loadSelectedChatMetrics(chat.id);
    if (!nativeInvoke) chat.openedAt = Date.now();
    if (fromProjectRecent && state.projectRecentLinked) {
      state.projectId = chat.projectId;
      revealChatInStructure(chat,false);
    } else if (chatEl.closest('.project-chat-list')) {
      state.projectId = chat.projectId;
      const projectNode=chatEl.closest('.project-node');
      if(projectNode)state.projectTreeLocation={id:chat.projectId,branch:projectNode.dataset.projectBranch,entry:projectNode.dataset.projectEntry};
      expandChatPath(chat,chatEl.closest('[data-chat-entry]')?.dataset.chatEntry);
      if (state.projectRecentLinked && state.projectChatLayout === 'separate') {
        revealProjectInStructure(byProject(chat.projectId),false,false);
      }
    }
    let scopes=fromProjectRecent&&state.projectRecentLinked?['.project-structure','.project-chat-structure','.project-archive-panel']:[];
    if(fromProjectRecent&&state.projectRecentLinked&&!hadMultiple&&!projectsWereCollapsed){
      const project=byProject(chat.projectId),branch=project&&currentProjectBranch(project);
      const visible=project&&[...document.querySelectorAll('.project-structure .project-node[data-project-entry="normal"]')].some(node=>node.dataset.projectNode===project.id&&node.dataset.projectBranch===branch);
      if(visible){
        refreshProjectBoxes(new Set([previousOpen,state.openProjectId,chat.projectId]));
        if(previousOpen===chat.projectId&&previousOpenBranch===state.openProjectBranch&&(previousChatFolders!==state.openChatFolders.size||previousCollapsed!==state.collapsedChatBranches.size))refreshChatLists(chat.projectId,'normal');
        scopes=['.project-chat-structure','.project-archive-panel'];
      }
    }
    render(true,[...scopes,...(released?['.project-recent-panel']:[])]);
    await opening;
    return;
  }
});
document.addEventListener("contextmenu", event => {
  if (isPreviewWindow) previewLog('event-contextmenu', {target: previewEventTarget(event.target), x: event.clientX, y: event.clientY, defaultPrevented: event.defaultPrevented});
  const target = event.target;
  if(target.closest('.window-titlebar')){
    event.preventDefault();hideContextMenu();
    const button=target.closest('.chat-history-button');
    if(button){
      const history=chatNavigation.snapshot(),back=button.dataset.action==='history-back';
      const entries=history.ids.map((id,index)=>({id,index})).filter(({index})=>back?index<history.position:index>history.position);
      if(back)entries.reverse();
      if(entries.length){
        const titles=new Map(chats.map(chat=>[chat.id,chat.title])),bounds=button.getBoundingClientRect();
        displayMenu(entries.map(({id,index})=>menuButton(titles.get(id)||id,'history-go',{offset:index-history.position,raw:true},history.busy||!titles.has(id),titles.get(id)||t('对话不可用'))).join(''),bounds.left,bounds.bottom+3,true);
      }
    }
    return;
  }
  const row = target.closest('[data-chat], [data-project]');
  const scope = target.closest('[data-panel-scope]')?.dataset.panelScope || '';
  let menu = '';
  const projectHeading=target.closest('.recent-project-heading');
  const projectControl=projectHeading||target.closest('.recent-regular-list .global-chat-project.project-link, .project-choice[data-picker-id="recent-project"]');
  if(projectControl){
    const projectid=projectControl.dataset.id||projectControl.dataset.value;
    if(projectHeading) menu=menuButton('隐藏项目','recent-project-hide',{projectid},false,'',icon('filter'));
    menu+=menuButton('项目天数','recent-project-days',{projectid},false,'',icon('calendar'));
    const project=byProject(projectid);
    if(projectHeading&&project&&!project.synthetic&&project.pathValid)menu+=menuButton('打开路径','directory',{id:projectid},false,'',icon('folder-open'));
  } else if (row) {
    const chat = chats.find(c => c.id === row.dataset.chat), project = byProject(chat?.projectId || row.dataset.project);
    if (project) {
      const selectableChat = chat && Boolean(target.closest('.project-chat-list, .project-recent-list'));
      const set = chat ? state.selectedChatIds : state.selectedProjectIds;
      const rowId = chat?.id || project.id;
      const selectedIds = (!chat || selectableChat) && set.size && set.has(rowId) ? [...set] : [rowId];
      menu = itemMenu(chat,project,scope,selectedIds,row.dataset.projectFolder || '',Boolean(row.closest('.project-recent-list')));
    }
  } else if (target.closest('[data-chat-folder-toggle]')) {
    const key = target.closest('[data-chat-folder-toggle]').dataset.chatFolderToggle;
    const entry = target.closest('[data-chat-entry]')?.dataset.chatEntry || 'normal';
    const projectId = target.closest('[data-project-id]')?.dataset.projectId || state.projectId;
    const editable = state.localChatFolders.has(key) && !key.startsWith('auto:');
    const path = editable ? chatFolderName(key) : '';
    menu = menuButton('新建对话文件夹','chat-folder-new',{parent:folderParent(path) || '',projectid:projectId,entry});
    if (editable) menu += menuButton('新建对话子文件夹','chat-folder-new',{parent:path,projectid:projectId,entry}) + menuButton('重命名对话文件夹','folder-rename',{key}) + menuButton('移动到对话文件夹','choose-target',{targetaction:'nest-chat-folder',key}) + menuButton('删除对话文件夹','folder-delete',{key});
  } else if (target.closest('.folder-row')) {
    const folder = target.closest('.folder-row').closest('[data-folder]');
    const key = target.closest('.folder-row')?.dataset.folderKey || folder.dataset.folderKey || folder.dataset.folder;
    menu = menuButton('新建项目文件夹','project-folder-new',{parent:isCustomProjectFolder(key) ? folderParent(key) || '' : ''});
    if (isCustomProjectFolder(key)) menu += menuButton('新建项目子文件夹','project-folder-new',{parent:key});
    if (state.localProjectFolders.has(key)) menu += menuButton('重命名项目文件夹','project-folder-rename',{key}) + menuButton('移动到项目文件夹','choose-target',{targetaction:'nest-project-folder',key,sourcefolder:key}) + menuButton('删除项目文件夹','project-folder-delete',{key});
  } else if (target.closest('.project-chat-list, .project-chat-structure')) {
    const projectId = target.closest('[data-project-id]')?.dataset.projectId || state.projectId;
    const entry = target.closest('[data-chat-entry]')?.dataset.chatEntry || 'normal';
    menu = menuButton('新建对话文件夹','chat-folder-new',{projectid:projectId,entry});
  } else if (target.closest('.folder-view-block')) {
    const scope = target.closest('.project-structure') ? 'projects' : 'chats';
    menu = menuButton(scope === 'projects' ? '新建项目文件夹' : '新建对话文件夹',scope === 'projects' ? 'project-folder-new' : 'chat-folder-new') + menuButton('全部展开','folders-open',{scope}) + menuButton('全部折叠','folders-close',{scope});
  } else if (target.closest('.status-chat')) {
    const chat = chats.find(c => c.id === state.selectedChatId);
    if (chat) menu = menuButton('复制发送时间','copy',{text:fullLocalTime(chat.lastUserMessageAt)}) + menuButton('复制执行时间','copy',{text:executionLabel(chat)}) + menuButton('复制完整时间信息','copy',{text:`${t('执行: ')}${executionLabel(chat)} ${t('对话: ')}${fullLocalTime(chat.lastUserMessageAt)}`});
  } else if (target.closest('.status-quota')) {
    menu = menuButton('复制额度及重置时间','copy',{text:[state.rateLimits?.primary,state.rateLimits?.secondary].filter(Boolean).map(w => `${w.window_minutes === 300 ? '5h' : 'Week'} ${Date.now() >= w.resets_at*1000 ? '--' : Math.round(100-w.used_percent)}% · ${quotaResetTime(w.resets_at*1000,w.window_minutes)}`).join('\n')});
  } else if (target.closest('.statusbar')) {
    menu = menuButton('导出工具配置','export') + menuButton('导入工具配置','import');
  }
  if (menu) { event.preventDefault(); displayMenu(menu,event.clientX,event.clientY); }
});

document.addEventListener("input", event => {
  const name = event.target.dataset.input;
  if (name === 'main-query') {
    state.mainSearchQuery = event.target.value;
    render(true,['.main-search-results']);return;
  }
  if (name === 'recent-query') { state.recentQuery = event.target.value; const caret = event.target.selectionStart; render(false,['.project-recent-panel']); focusInput(name, caret); }
  if (name === "project-query") { state.projectQuery = event.target.value; const caret = event.target.selectionStart; render(false,['.project-structure']); focusInput(name, caret); }
  if (name === "project-chat-query") { state.projectChatQuery = event.target.value; const caret = event.target.selectionStart; render(false,['.project-chat-structure','.project-archive-panel']); focusInput(name, caret); }
  if (name === "chat-query") { state.chatQuery = event.target.value; const caret = event.target.selectionStart; render(); focusInput(name, caret); }
  if (name==='chat-tree-picker-query' && chatTreePickerRequest) {
    const request=chatTreePickerRequest, query=event.target.value.trim().toLocaleLowerCase('zh-CN');
    if (query===request.query) return;
    const dialog=event.target.closest('#target-picker'),list=dialog.querySelector('.chat-tree-picker-list');
    if (!request.query) request.browseScroll=list.scrollTop;
    request.query=query;
    request.searchFolds.clear();
    renderChatTreePicker(dialog);
    list.scrollTop=query?0:request.browseScroll;
    return;
  }
  if (name === 'picker-query') {
    const query = event.target.value.trim().toLocaleLowerCase('zh-CN');
    event.target.closest('.picker-menu, form').querySelectorAll('.project-choice').forEach(row => { row.hidden = Boolean(query && !row.textContent.toLocaleLowerCase('zh-CN').includes(query)); });
  }
});

document.addEventListener("change", async event => {
  if (event.target.id === 'config-import' || event.target.closest?.('.recent-days-editor')) return;
  if (event.target.dataset.input === 'quota-refresh-minutes') {
    const minutes=Number(event.target.value),previous=state.quotaRefreshMinutes;
    if(!Number.isInteger(minutes)||minutes<1||minutes>10){event.target.value=String(previous);showToast(t('无法保存工具配置'),t('额度更新间隔必须是 1–10 分钟的整数'),'error');return;}
    if(minutes===previous)return;
    state.quotaRefreshMinutes=minutes;
    try{if(nativeInvoke)await nativeInvoke('save_tool_config',{config:toolConfig()});}
    catch(error){state.quotaRefreshMinutes=previous;render();showToast(t('无法保存工具配置'),String(error),'error');return;}
    clearTimeout(quotaTimer);quotaTimer=0;render();syncLiveTimers();
    return;
  }
  if (event.target.dataset.input === 'remote-debugging-port') {
    const port = Number(event.target.value);
    if (!event.target.value.trim() || !validDebugPort(port)) {
      event.target.value = String(state.remoteDebuggingPort);
      showToast(t('无法保存工具配置'),t('调试端口必须是 0–65535 的整数'),'error');
      return;
    }
    const previous = state.remoteDebuggingPort;
    if (port === previous) return;
    state.remoteDebuggingPort = port;
    try { if (nativeInvoke) await nativeInvoke('save_tool_config',{config:toolConfig()}); }
    catch (error) { state.remoteDebuggingPort = previous; render(); showToast(t('无法保存工具配置'),String(error),'error'); return; }
    render();
    if (nativeInvoke) showAppConfirm({
      title:t('重启 Pane'), note:t('调试端口已保存，重启 Pane 后生效。是否立即重启？'),
      submit:t('立即重启'), danger:false,
      async onConfirm() {
        try { savePreferences(); await nativeInvoke('restart_app'); }
        catch (error) { showToast(t('重启失败'),String(error),'error'); }
      }
    });
    return;
  }
  render();
});

document.addEventListener("keydown", event => {
  document.documentElement.dataset.uiInput = 'keyboard';
  const readBadge = event.target.closest('[data-action="bulk-read-menu"]');
  if (readBadge && (event.key==='Enter'||event.key===' ')) {
    event.preventDefault();
    readBadge.click();
    return;
  }
  if (event.target.closest('.recent-days-editor')) {
    if(event.key==='Escape'){event.preventDefault();closeAppDialog(true);}
    if(event.key==='Enter'&&!event.isComposing&&event.target.matches('input')){
      event.preventDefault();
      const form=event.target.form;form.requestSubmit(form.querySelector('button[value="submit"]'));
    }
    return;
  }
  const treePicker=event.target.closest('.chat-tree-picker');
  if (treePicker) {
    if (event.key==='Escape') {
      event.preventDefault();treePicker.querySelector('[data-action="cancel-chat-tree-target"]').click();
    } else if (['ArrowLeft','ArrowRight'].includes(event.key)) {
      const arrow=event.target.closest('[data-action="toggle-chat-tree-target"]');
      if (arrow) {
        event.preventDefault();
        if ((arrow.getAttribute('aria-expanded')==='true')!==(event.key==='ArrowRight')) arrow.click();
      }
    }
    return;
  }
  if (state.mainSearchOpen && event.key === 'Escape') {
    const scopeMenu = event.target.closest('.unified-search-bar .picker-menu');
    if (scopeMenu) {
      event.preventDefault();closePicker();scopeMenu.closest('.picker').querySelector('.picker-trigger').focus();return;
    }
    event.preventDefault();state.mainSearchOpen = false;state.mainSearchQuery = '';
    render(true,['.main-search-bar','.main-search-results']);
    document.querySelector('[data-action="toggle-main-search"]')?.focus({preventScroll:true});return;
  }
  if (state.mainSearchOpen && (event.target.dataset.input === 'main-query' || event.target.closest('.main-search-results')) && ['ArrowDown','ArrowUp','Enter'].includes(event.key)) {
    const items = [...document.querySelectorAll('.search-result')], at = items.indexOf(event.target);
    event.preventDefault();
    if (event.key === 'Enter') (items[at] || items[0])?.click();
    else {
      const next = at < 0 ? event.key === 'ArrowDown' ? 0 : items.length - 1 : (at + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
      items[next]?.focus({preventScroll:true});
    }
    return;
  }
  if (['Enter',' '].includes(event.key) && event.target.closest('.status-quota') && nativeInvoke) {
    event.preventDefault();
    void openQuotaNotice();
    return;
  }
  const pickerTrigger = event.target.closest('.picker-trigger');
  if (pickerTrigger && ['ArrowDown','ArrowUp','Home','End'].includes(event.key)) {
    event.preventDefault();
    if (pickerTrigger.getAttribute('aria-expanded') !== 'true') togglePicker(pickerTrigger);
    const options = [...pickerTrigger.closest('.picker').querySelectorAll('[role="option"]')];
    options[event.key === 'End' || event.key === 'ArrowUp' ? options.length - 1 : 0]?.focus();
    return;
  }
  const pickerMenu = event.target.closest('.picker-menu');
  if (pickerMenu && ['ArrowDown','ArrowUp','Home','End','Enter',' '].includes(event.key)) {
    const options = [...pickerMenu.querySelectorAll('[role="option"]')], at = options.indexOf(event.target);
    event.preventDefault();
    if (event.key === 'Enter' || event.key === ' ') event.target.click();
    else options[event.key === 'Home' ? 0 : event.key === 'End' ? options.length - 1 : (at + (event.key === 'ArrowDown' ? 1 : -1) + options.length) % options.length]?.focus();
    return;
  }
  if (event.key === "Enter") {
    if (event.target.closest('button, input, select, summary')) return;
    const chatEl = event.target.closest("[data-chat]");
    const projectEl = event.target.closest("[data-project]");
    if (chatEl || projectEl) { event.preventDefault(); (chatEl || projectEl).click(); }
  }
  if (event.key==='ArrowRight'||event.key==='ArrowLeft') {
    const branch=event.target.closest('[data-action="toggle-chat-branch"]');
    if (branch) {event.preventDefault();toggleChatBranch(branch.dataset.branchKey,branch,event.key==='ArrowRight');return;}
  }
  const projectFolder = event.target.closest('.folder-row')?.closest('[data-folder]');
  if (projectFolder && (event.key === "ArrowRight" || event.key === "ArrowLeft")) {
    const key = event.target.closest(".folder-row")?.dataset.folderKey || event.target.closest(".folder-row")?.dataset.dragFolder || projectFolder.dataset.folder;
    event.preventDefault();
    event.key === "ArrowRight" ? state.openFolders.add(key) : state.openFolders.delete(key);
    refreshProjectDragFolder(key);render(false,[]);
  }
  const chatFolder = event.target.closest("[data-chat-folder-toggle]");
  if (chatFolder && event.key === 'Enter' && !event.target.closest('button')) { event.preventDefault();chatFolder.click();return; }
  if (chatFolder && (event.key === "ArrowRight" || event.key === "ArrowLeft")) {
    event.preventDefault();const entry=chatFolder.closest('[data-chat-entry]')?.dataset.chatEntry||'normal',folders=chatFolderSet(entry);
    event.key==='ArrowRight'?folders.add(chatFolder.dataset.chatFolderToggle):folders.delete(chatFolder.dataset.chatFolderToggle);
    refreshChatLists(chatFolder.closest('[data-project-id]').dataset.projectId,entry);render(false,[]);
  }
  if (chatFolder && event.key === "F2" && !chatFolder.dataset.chatFolderToggle.startsWith('auto:')) { event.preventDefault(); renameChatFolder(chatFolder.dataset.chatFolderToggle); render(); }
  if (chatFolder && event.key === "Delete" && !chatFolder.dataset.chatFolderToggle.startsWith('auto:')) { event.preventDefault(); showFolderConfirm('chat', chatFolder.dataset.chatFolderToggle); }
  const projectFolderRow = event.target.closest('.folder-row[data-drag-folder]');
  if (projectFolderRow && event.key === "Delete") { event.preventDefault(); showFolderConfirm('project', projectFolderRow.dataset.dragFolder); }
    if (event.key === "Escape") {
    if (draggedFolder || draggedRecentProject || draggedCustomChat || draggedProjectIds.length || draggedChatIds.length) { event.preventDefault(); endDrag(); return; }
    const more = document.querySelector('.recent-more[open]');
    if (more) { more.open = false; more.querySelector('summary').focus(); return; }
    if (state.recentSearchOpen && event.target.closest('.project-recent-panel')) {
      state.recentSearchOpen = false; state.recentQuery = ''; render(); return;
    }
    closePicker();
    hideContextMenu();
    if (state.settingsOpen) { state.settingsOpen = false; render(); return; }
    state.recentSearchOpen = false; state.recentQuery = '';
    if (state.projectSearchOpen || state.projectChatSearchOpen || state.chatSearchOpen) {
      state.projectSearchOpen = state.projectChatSearchOpen = state.chatSearchOpen = false;
      state.projectQuery = state.projectChatQuery = state.chatQuery = '';
    }
    state.selectedProjectIds.clear();
    state.selectedChatIds.clear();
    document.querySelectorAll(".theme-control[open], .font-control[open]").forEach(control => control.removeAttribute("open"));
    render();
  }
});

let draggedChatIds = [];
let draggedProjectIds = [];
let projectDragHoverTimer = 0;
let projectDragHoverKey = null;
const projectDragExpanded = new Set();
let draggedFolder = null;
let draggedRecentProject = null;
let draggedCustomChat = null;
let suppressChatOpen = false;
function markDropTarget(target, mode = 'into') {
  document.querySelectorAll('.drop-target, .drop-before, .drop-after').forEach(element => {
    element.classList.remove('drop-target', 'drop-before', 'drop-after');
  });
  if (!target) return;
  target.classList.add(mode === 'before' ? 'drop-before' : mode === 'after' ? 'drop-after' : 'drop-target');
}
function isPinFolderNode(element, row) {
  const key = row?.dataset?.folderKey || element?.dataset?.folderKey || '';
  const toggle = row?.dataset?.chatFolderToggle || element?.dataset?.chatFolderToggle || '';
  return Boolean(element?.hasAttribute?.('data-pin-folder') || row?.hasAttribute?.('data-pin-folder') || key === AUTO_PROJECT_PIN_KEY || toggle.startsWith('auto:pin:'));
}
function projectDropTarget(event, fromPath = null) {
  const point = pointerDropEvent(event);
  let element = point.target?.closest?.('.folder-row')?.closest?.('.folder-node') || point.target;
  if (element?.nodeType && element.nodeType !== 1) element = element.parentElement;
  while (element) {
    if (element.classList?.contains?.('folder-node') && typeof element.hasAttribute === 'function' && element.hasAttribute('data-folder')) {
      const folder = element.dataset.folder ?? '';
      const row = [...(element.children || [])].find(child => child.classList?.contains?.('folder-row')) || element.querySelector?.('.folder-row') || element;
      const pin = isPinFolderNode(element, row);
      if (pin && fromPath) {
        element = element.parentElement;
        continue;
      }
      const auto = pin || folder === '' || row?.dataset?.folderKey === AUTO_PROJECT_FOLDER_KEY;
      if (fromPath && auto) {
        element = element.parentElement;
        continue;
      }
      if (pin || !fromPath || folderMoveTarget(fromPath, folder)) return { element, folder, mode: 'into', pin };
    }
    element = element.parentElement;
  }
  return null;
}
function projectRowDropTarget(event) {
  const point = pointerDropEvent(event);
  const row = point.target?.closest?.('.project-structure .project-row');
  if (row) {
    if (row.closest('.pin-folder') || byProject(row.dataset.project)?.synthetic || draggedProjectIds.includes(row.dataset.project) || !Number.isFinite(point.clientY)) return null;
    const folder = row.dataset.projectFolder || '';
    const rect = row.getBoundingClientRect();
    return {element:row,id:row.dataset.project,folder,mode:point.clientY<(rect.top+rect.bottom)/2?'before':'after'};
  }
  const header = point.target?.closest?.('.project-structure .folder-row');
  if (!header) return null;
  const target = projectDropTarget({...event,target:header});
  return target ? {...target,element:header} : null;
}
function projectFolderOrderTarget(event, from) {
  const point=pointerDropEvent(event);
  const row=point.target?.closest?.('.project-structure .folder-row[data-drag-folder]');
  const key=row?.dataset.dragFolder;
  if(!isCustomProjectFolder(key)||key===from||folderParent(key)!==folderParent(from)||!Number.isFinite(point.clientY))return null;
  const rect=row.getBoundingClientRect();
  if(!rect.height||point.clientY<rect.top||point.clientY>rect.bottom)return null;
  const after=point.clientY>=(rect.top+rect.bottom)/2;
  return {element:after?row.parentElement:row,key,mode:after?'after':'before'};
}
function reorderProjects(ids, folder, targetId, mode) {
  const rows = projects.filter(project => !project.synthetic && (projectFolders(project).includes(folder) || !folder && !projectFolders(project).length));
  if (!ids.length || ids.some(id => !byProject(id) || byProject(id).synthetic) || targetId && (!rows.some(project => project.id === targetId) || ids.includes(targetId))) return false;
  const order = sortProjects(rows,folder).map(project => project.id).filter(id => !ids.includes(id));
  const incoming = ids.filter(id => !rows.some(project => project.id === id));
  if (incoming.length) moveProjectsToFolder(incoming,folder);
  order.splice(targetId ? order.indexOf(targetId)+(mode==='after'?1:0) : order.length,0,...ids);
  folderPreferences.projectOrder = {...folderPreferences.projectOrder,[folder]:order};
  state.projectNameSort = 'off';
  savePreferences();
  saveFolders();
  return true;
}
function moveProjectsToFolder(ids, folder) {
  const moving = ids.map(byProject).filter(project => project && !project.synthetic);
  const order = sortProjects(projects.filter(project => !project.synthetic && (projectFolders(project).includes(folder) || !folder && !projectFolders(project).length)),folder).map(project => project.id);
  const moved = moving.map(project => project.id);
  folderPreferences.projectOrder = Object.fromEntries(Object.entries(folderPreferences.projectOrder || {}).filter(([,list]) => Array.isArray(list)).map(([key,list]) => [key,list.filter(id => !moved.includes(id))]));
  folderPreferences.projectOrder = {...folderPreferences.projectOrder,[folder]:[...order.filter(id => !moved.includes(id)),...moved]};
  for (const project of moving) { project.folders = folder ? [folder] : []; project.folder = folder; }
}
function projectDragFolderKey(node) {
  const header = [...(node?.children || [])].find(child => child.classList.contains('folder-row'));
  return header?.dataset.folderKey || node?.dataset.folder || null;
}
function refreshProjectDragFolder(key) {
  const find = root => [...root.querySelectorAll('.project-structure .folder-node')].find(node => projectDragFolderKey(node) === key);
  const current = find(document);
  if (!current) return;
  const fresh = document.createElement('div');
  fresh.className = 'project-structure';
  const regular=filteredProjectFolderProjects().filter(project=>!project.synthetic);
  if(key===AUTO_PROJECT_PIN_KEY)fresh.innerHTML=projectPriorityFolderMarkup(pinFirst(sortProjects(regular.filter(project=>project.codexPinned||projectStarred(project))),project=>project.codexPinned));
  else {
    const tree=buildTree(regular,state.localProjectFolders);
    if(key===AUTO_PROJECT_FOLDER_KEY)fresh.innerHTML=autoProjectFolderMarkup(key,AUTO_PROJECT_FOLDER_LABEL,sortProjects(tree.projects,''),false);
    else {
      const parts=key.split('/'),name=parts.pop(),parent=parts.join('/');let node=tree;
      for(const part of parts)node=node?.folders.get(part);
      if(node)fresh.innerHTML=renderTreeNode(node,parent,parts.length,false,true,name);
    }
  }
  const replacement = find(fresh);
  // Keep both the dragged source and hovered header attached during native dragging.
  if (replacement) {
    const header = current.firstElementChild;
    const toggle = header.querySelector('.folder-disclosure');
    const nextToggle = replacement.firstElementChild.querySelector('.folder-disclosure');
    if (toggle && nextToggle) updatePaneRow(toggle,nextToggle);
    updatePaneList(current,replacement,false,1);
    if (projectDragHoverKey === key) markDropTarget(header);
  }
}
function clearProjectDragHoverTimer() {
  clearTimeout(projectDragHoverTimer);
  projectDragHoverTimer = 0;
  projectDragHoverKey = null;
}
const inProjectDragBranch = (key, parent) => key === parent || key?.startsWith(parent + '/');
function finishProjectDragFolders(keep = null) {
  clearProjectDragHoverTimer();
  for (const key of projectDragExpanded) {
    if (!inProjectDragBranch(keep,key)) {
      state.openFolders.delete(key);
      refreshProjectDragFolder(key);
    }
  }
  projectDragExpanded.clear();
  if (keep) state.openFolders.add(keep);
}
function updateProjectDragFolders(event) {
  const point = pointerDropEvent(event);
  const branch = point.target?.closest?.('.project-structure .folder-node');
  const key = projectDragFolderKey(branch);
  for (const opened of [...projectDragExpanded]) {
    if (!inProjectDragBranch(key,opened)) {
      state.openFolders.delete(opened);
      projectDragExpanded.delete(opened);
      refreshProjectDragFolder(opened);
    }
  }
  const header = point.target?.closest?.('.project-structure .folder-row');
  if (!header || !key || state.openFolders.has(key)) { clearProjectDragHoverTimer(); return; }
  if (projectDragHoverKey === key) return;
  clearProjectDragHoverTimer();
  projectDragHoverKey = key;
  projectDragHoverTimer = setTimeout(() => {
    projectDragHoverTimer = 0;
    if (!draggedProjectIds.length || projectDragHoverKey !== key) return;
    projectDragExpanded.add(key);
    state.openFolders.add(key);
    refreshProjectDragFolder(key);
  },500);
}
function chatDropTarget(event, fromPath = null, projectId = null) {
  const point = pointerDropEvent(event);
  let element = point.target?.closest?.('.chat-folder-head')?.closest?.('.chat-folder-section') || point.target;
  if (element?.nodeType && element.nodeType !== 1) element = element.parentElement;
  while (element) {
    if (element.classList?.contains?.('chat-folder-section') && typeof element.hasAttribute === 'function' && element.hasAttribute('data-drop-folder')) {
      if (projectId && (element.dataset.projectId || state.projectId) !== projectId) {
        element = element.parentElement;
        continue;
      }
      const folder = element.dataset.dropFolder ?? '';
      const row = [...(element.children || [])].find(child => child.classList?.contains?.('chat-folder-head')) || element.querySelector?.('.chat-folder-head') || element;
      const pin = isPinFolderNode(element, row);
      if (pin && fromPath) {
        element = element.parentElement;
        continue;
      }
      const auto = pin || folder === '' || row?.dataset?.chatFolderToggle?.startsWith('auto:');
      if (fromPath && auto) {
        element = element.parentElement;
        continue;
      }
      if (pin || !fromPath || folderMoveTarget(fromPath, folder)) return { element, folder, mode: 'into', pin, projectId: element.dataset.projectId || state.projectId };
    }
    element = element.parentElement;
  }
  return null;
}
function chatMoveTarget(event) {
  const target = chatDropTarget(event);
  const moving = [...new Set(draggedChatIds)].map(id=>chats.find(chat=>chat.id===id));
  if (!target || target.pin || !target.folder || !moving.length || moving.some(chat=>!chat || chat.projectId!==target.projectId || effectiveReasons(chat).length)) return null;
  const key = chatFolderKey(target.projectId,target.folder);
  return state.localChatFolders.has(key) && !state.recycledChatFolders.has(key) && moving.some(chat=>chat.folder!==target.folder) ? target : null;
}
let chatDragHoverTimer = 0, chatDragHoverKey = null;
const chatDragExpanded = new Map();
function clearChatDragHover() {
  clearTimeout(chatDragHoverTimer);chatDragHoverTimer=0;chatDragHoverKey=null;
}
const insideChatDragFolder = (target,opened) => target && target.projectId===opened.projectId && target.entry===opened.entry && (target.folder===opened.folder || target.folder.startsWith(opened.folder+'/'));
function refreshChatDragFolders() { refreshChatLists();render(true,[]); }
function finishChatDragFolders(keep = null) {
  clearChatDragHover();let changed=false;
  for(const opened of chatDragExpanded.values())if(!insideChatDragFolder(keep,opened))changed=chatFolderSet(opened.entry).delete(chatFolderKey(opened.projectId,opened.folder))||changed;
  chatDragExpanded.clear();if(changed)refreshChatDragFolders();
}
function updateChatDragFolders(event) {
  const point=pointerDropEvent(event),raw=chatDropTarget(point);
  const target=raw&&!raw.pin?{...raw,entry:raw.element.closest('[data-chat-entry]')?.dataset.chatEntry||'normal'}:null;
  let changed=false;
  for(const [key,opened] of chatDragExpanded)if(!insideChatDragFolder(target,opened)){
    changed=chatFolderSet(opened.entry).delete(chatFolderKey(opened.projectId,opened.folder))||changed;chatDragExpanded.delete(key);
  }
  if(changed)refreshChatDragFolders();
  if(!point.target?.closest?.('.chat-folder-head') || !target || !chatMoveTarget(point) || chatFolderSet(target.entry).has(chatFolderKey(target.projectId,target.folder))){clearChatDragHover();return;}
  const key=JSON.stringify([target.projectId,target.entry,target.folder]);
  if(chatDragHoverKey===key)return;
  clearChatDragHover();chatDragHoverKey=key;
  chatDragHoverTimer=setTimeout(()=>{
    chatDragHoverTimer=0;
    if(!draggedChatIds.length||chatDragHoverKey!==key||!chatMoveTarget({target:target.element}))return;
    chatDragExpanded.set(key,target);chatFolderSet(target.entry).add(chatFolderKey(target.projectId,target.folder));refreshChatDragFolders();
  },500);
}
function moveCustomChat(field, id, targetId, mode, pinned = false) {
  if (!CHAT_SORT_FIELDS.includes(field) || id === targetId || !['before','after'].includes(mode)) return false;
  const rows = pinned ? pinnedRecentChats() : projectRecentChats();
  if (![id,targetId].every(value=>rows.some(chat=>chat.id===value))) return false;
  if (field==='recentChatSort' && !pinned && state.chatParents.size) {
    const parent=state.chatParents.get(id);
    if (parent!==state.chatParents.get(targetId)) return false;
    const source=rows.find(chat=>chat.id===id), grouped=['groups','blocks'].includes(state.recentProjectMode);
    const siblings=recentVisibleChats(rows).filter(chat=>state.chatParents.get(chat.id)===parent
      && (!grouped||chat.projectId===source.projectId));
    const from=siblings.findIndex(chat=>chat.id===id), to=siblings.findIndex(chat=>chat.id===targetId);
    if (from<0 || to<0 || mode==='before'&&from+1===to || mode==='after'&&from===to+1) return false;
  }
  const orderField = pinned?'recentPinnedChatOrder':field.replace('Sort','Order');
  const order = [...new Set([...state[orderField],...rows.map(chat=>chat.id)])].filter(value=>value!==id);
  order.splice(order.indexOf(targetId)+(mode==='after'?1:0),0,id);
  state[orderField] = order;
  if(!pinned)state[field] = 'custom';
  if (field === 'recentChatSort' && !pinned) recentStatusView.sortKey = '';
  savePreferences();
  return true;
}
function customChatDropTarget(point) {
  if (!Number.isFinite(point.clientY)) return null;
  const {field,id,pinned,element:source}=draggedCustomChat;
  const recent=field==='recentChatSort' && !pinned;
  const edgeSize=8;
  let element = point.target?.closest?.('[data-chat-sort-field]');
  if (!element && recent && state.recentProjectMode==='groups') {
    const group=point.target?.closest?.('.recent-project-group');
    if (group && group===source?.parentElement) {
      const heading=group.querySelector(':scope > .recent-project-heading[aria-expanded="true"]');
      const first=group.querySelector(':scope > [data-chat-sort-field]');
      if (heading && first && point.clientY>=heading.getBoundingClientRect().bottom-edgeSize
        && point.clientY<first.getBoundingClientRect().top) element=first;
    }
  }
  if (!element || element.dataset.chatSortField !== field || element.dataset.chat === id) return null;
  if(Boolean(element.closest('[data-recent-pin-list]'))!==Boolean(pinned))return null;
  const displayParent=source?.dataset.chatDisplayParent;
  if (recent && displayParent && element.dataset.chat===displayParent) {
    const firstChild=element.nextElementSibling;
    if (firstChild?.dataset.chatDisplayParent===displayParent
      && point.clientY>=element.getBoundingClientRect().bottom-edgeSize) element=firstChild;
  }
  const depth=Number(source?.dataset.chatDepth || 0);
  if (recent && element.dataset.chatDepth!==undefined) {
    while (Number(element?.dataset.chatDepth)>depth) element=element.previousElementSibling;
    if (!element?.dataset.chat || Number(element.dataset.chatDepth)!==depth) return null;
  }
  if (recent && (element.dataset.chat===id
    || state.chatParents.get(element.dataset.chat)!==state.chatParents.get(id)
    || element.dataset.chatDisplayParent!==displayParent)) return null;
  const projectSort = pinned?'off':recent ? (['groups','blocks'].includes(state.recentProjectMode)?'grouped':'off') : state.dynamicProjectSort;
  if (projectSort !== 'off' && chats.find(chat=>chat.id===element.dataset.chat)?.projectId !== chats.find(chat=>chat.id===id)?.projectId) return null;
  let last=element;
  if (recent) while (Number(last.nextElementSibling?.dataset.chatDepth)>depth) last=last.nextElementSibling;
  const rect=element.getBoundingClientRect(), bottom=last===element?rect.bottom:last.getBoundingClientRect().bottom;
  const mode=point.clientY<(rect.top+bottom)/2?'before':'after';
  return {element:mode==='before'?element:last,id:element.dataset.chat,mode};
}
let recentChatScrollFrame = 0;
function stopRecentChatDragScroll() {
  if (recentChatScrollFrame) window.cancelAnimationFrame(recentChatScrollFrame);
  recentChatScrollFrame = 0;
}
function scrollRecentChatDrag() {
  recentChatScrollFrame = 0;
  const drag=draggedCustomChat;
  if (!drag?.list?.isConnected) return;
  const from=drag.list.scrollTop;
  drag.list.scrollTop+=drag.scrollStep;
  if (drag.list.scrollTop===from) return;
  const target=drag.preview=customChatDropTarget(pointerEventAt(drag.scrollX,drag.scrollY));
  markDropTarget(target?.element,target?.mode);
  recentChatScrollFrame=requestAnimationFrame(scrollRecentChatDrag);
}
function updateRecentChatDragScroll(point) {
  const drag=draggedCustomChat,list=drag.list;
  if (!list || point.target?.closest?.(recentChatLists)!==list) { stopRecentChatDragScroll(); return; }
  const {top,bottom,height}=list.getBoundingClientRect();
  const edge=Math.min(42,height/3),y=point.clientY;
  if (!(y>=top && y<bottom && edge>0)) { stopRecentChatDragScroll(); return; }
  const depth=y<top+edge ? -(top+edge-y)/edge : y>bottom-edge ? (y-bottom+edge)/edge : 0;
  if (!depth) { stopRecentChatDragScroll(); return; }
  drag.scrollStep=Math.sign(depth)*Math.ceil(1+17*depth*depth);
  drag.scrollX=point.clientX;drag.scrollY=y;
  if (!recentChatScrollFrame) recentChatScrollFrame=requestAnimationFrame(scrollRecentChatDrag);
}
function recentProjectDropTarget(event) {
  const blocks=state.recentProjectMode==='blocks';
  if (!blocks && state.recentProjectMode!=='groups') return null;
  const drag=draggedRecentProject;
  const point = pointerDropEvent(event);
  if (!Number.isFinite(point.clientY)) return null;
  const selector=blocks?'.recent-project-block':'.recent-project-group';
  const list=drag.list;
  if (list?.isConnected) {
    if (point.target?.closest?.(recentChatLists)!==list) {
      drag.y=point.clientY;
      return null;
    }
    const separator=blocks?point.target.closest('.dynamic-project-separator'):null;
    const nextBlock=separator?.nextElementSibling;
    const nearBlock=blocks&&point.target===list?[...list.children].find(element=>element.matches(selector)&&Math.abs(element.getBoundingClientRect().top-point.clientY)<=4):null;
    const hit=point.target.closest(selector)||(nextBlock?.matches(selector)?nextBlock:nearBlock),source=drag.handle.closest(selector);
    const foldedTarget=!blocks && hit?.firstElementChild?.getAttribute('aria-expanded')==='false';
    const moved=point.clientX!==drag.hoverX || point.clientY!==drag.hoverY;
    drag.hoverX=point.clientX;drag.hoverY=point.clientY;
    const viewport=list.getBoundingClientRect();
    const boundary=hit?.getBoundingClientRect();
    const near=edge=>edge>=viewport.top&&edge<=viewport.bottom&&Math.abs(point.clientY-edge)<=8;
    const explicit=foldedTarget || boundary&&(separator||near(boundary.top)||near(boundary.bottom));
    if (drag.gap!==undefined || !explicit && (source?.offsetHeight>list.clientHeight || hit?.offsetHeight>list.clientHeight)) {
      const projects=[...list.children].filter(element=>element.matches(selector));
      const initial=projects.indexOf(source);
      if (initial<0) return null;
      if (explicit && moved) {
        const element=foldedTarget?hit.firstElementChild:hit;
        const index=projects.indexOf(hit),after=!separator&&point.clientY>=(boundary.top+boundary.bottom)/2;
        drag.gap=hit===source?initial:index-Number(initial<index)+Number(after);
        drag.y=point.clientY;
        return (drag.target={element,id:hit.dataset.recentProjectBlock??hit.dataset.recentProjectGroup,mode:after?'after':'before'});
      }
      const step=source.querySelector('.chat-row')?.offsetHeight || source.firstElementChild?.offsetHeight || 24;
      const dy=point.clientY-(drag.y??point.clientY);
      if(drag.y===undefined)drag.y=point.clientY;
      if(Math.abs(dy)<step) return drag.target || null;
      drag.y=point.clientY;
      const dir=drag.gap===undefined && hit && hit!==source ? Math.sign(projects.indexOf(hit)-initial) : Math.sign(dy);
      const gap=drag.gap??initial,next=gap+dir;
      if(next<0 || next>=projects.length) return drag.target || null;
      drag.gap=next;
      projects.splice(initial,1);
      const original=next===initial;
      const element=original?source:projects[dir>0?next-1:next];
      const mode=(original?dir<0:dir>0)?'after':'before';
      const id=blocks?element.dataset.recentProjectBlock:element.dataset.recentProjectGroup;
      const rect=element.getBoundingClientRect();
      const edge=mode==='after'?rect.bottom:rect.top;
      const anchor=Math.max(viewport.top+3,Math.min(viewport.bottom-3,point.clientY));
      list.scrollTop+=edge-anchor;
      // Scrolling moves rows under the mouse, so the accepted gap stays until fresh pointer movement.
      return (drag.target={element,id,mode});
    }
    if (explicit && !foldedTarget) return {element:hit,id:hit.dataset.recentProjectBlock??hit.dataset.recentProjectGroup,mode:!separator&&point.clientY>=(boundary.top+boundary.bottom)/2?'after':'before'};
  }
  const row = point.target?.closest?.(blocks?'.recent-project-block':'.project-recent-list .recent-project-heading');
  const id = blocks?row?.dataset.recentProjectBlock:row?.dataset.recentProject;
  if (!id || Boolean(row.closest('[data-recent-pin-list]'))!==drag.pinned) return null;
  const rect = row.getBoundingClientRect();
  return {id, mode:point.clientY<(rect.top+rect.bottom)/2?'before':'after', element:row};
}
function updateDragHover(event) {
  if (draggedProjectIds.length) updateProjectDragFolders(event);
  if (draggedChatIds.length) updateChatDragFolders(event);
  if (draggedCustomChat) {
    const point=pointerDropEvent(event);
    const target = draggedCustomChat.preview=customChatDropTarget(point);
    if(draggedCustomChat.list)updateRecentChatDragScroll(point);
    if (target || recentChatScrollFrame) { event.preventDefault(); dragTransfer(event).dropEffect = 'move'; }
    markDropTarget(target?.element,target?.mode);
    return Boolean(target);
  }
  if (draggedRecentProject) {
    const target = draggedRecentProject.preview = recentProjectDropTarget(event);
    if (target) {
      event.preventDefault();
      dragTransfer(event).dropEffect = 'move';
    }
    markDropTarget(target?.element, target?.mode);
    return Boolean(target);
  }
  let target = null;
  if (draggedFolder?.kind === 'project') target=projectFolderOrderTarget(event,draggedFolder.key);
  else if (draggedFolder?.kind === 'chat') target = chatDropTarget(event, chatFolderName(draggedFolder.key), draggedFolder.projectId);
  else if (draggedProjectIds.length) target = projectRowDropTarget(event);
  else if (draggedChatIds.length) target = chatMoveTarget(event);
  else return false;
  if (!target) {
    markDropTarget(null);
    return false;
  }
  event.preventDefault();
  event.dataTransfer.dropEffect = 'move';
  markDropTarget(target.element, target.mode || 'into');
  return true;
}
const DRAG_THRESHOLD = 8;
const DRAG_HOLD_MS = 280;
let press = null;
let holdTimer = null;
function setNativeDrag(source, on) {
  if (!source) return;
  if (typeof source.setAttribute === 'function') source.setAttribute('draggable', on ? 'true' : 'false');
  if ('draggable' in source) source.draggable = on;
}
function armDragHold() {
  clearTimeout(holdTimer);
  holdTimer = setTimeout(() => {
    holdTimer = null;
    if (!press || press.pointer) return;
    press.held = true;
    setNativeDrag(press.source, true);
    press.source.classList.add('drag-ready');
  }, DRAG_HOLD_MS);
}
function disarmDragHold() {
  clearTimeout(holdTimer);
  holdTimer = null;
  press?.source?.classList.remove('drag-ready');
}
function dragTransfer(event) {
  return event.dataTransfer || { effectAllowed: '', dropEffect: 'move', setData() {} };
}
function beginDrag(event) {
  const transfer = dragTransfer(event);
  const recentProject = event.target.closest('[data-recent-project]');
  if (recentProject && ['groups','blocks'].includes(state.recentProjectMode)) {
    draggedRecentProject = {id:recentProject.dataset.recentProject,pinned:Boolean(recentProject.closest('[data-recent-pin-list]')),handle:recentProject,list:recentProject.closest(recentChatLists),y:press?.y??event.clientY};
    suppressChatOpen = true;
    recentProject.classList.add('dragging');
    transfer.effectAllowed = 'move';
    transfer.setData?.('text/plain', draggedRecentProject.id);
    return true;
  }
  const custom = event.target.closest('[data-chat-sort-field]');
  if (custom) {
    draggedCustomChat = {id:custom.dataset.chat,element:custom,field:custom.dataset.chatSortField,pinned:Boolean(custom.closest('[data-recent-pin-list]')),list:custom.closest(recentChatLists)};
    suppressChatOpen = true;
    custom.classList.add('dragging');
    transfer.effectAllowed = 'move';
    transfer.setData?.('text/plain',draggedCustomChat.id);
    return true;
  }
  const projectFolder=event.target.closest('.project-structure .folder-row[data-drag-folder]');
  if(projectFolder&&isCustomProjectFolder(projectFolder.dataset.dragFolder)){
    draggedFolder={kind:'project',key:projectFolder.dataset.dragFolder};
    suppressChatOpen=true;
    projectFolder.classList.add('dragging');
    transfer.effectAllowed='move';
    transfer.setData?.('text/plain',draggedFolder.key);
    return true;
  }
  const projectRow = event.target.closest(".project-structure .project-row[draggable='true']");
  if (projectRow) {
    draggedProjectIds = state.selectedProjectIds.has(projectRow.dataset.project) ? [...state.selectedProjectIds] : [projectRow.dataset.project];
    suppressChatOpen = true;
    projectRow.classList.add('dragging');
    transfer.effectAllowed = 'move';
    transfer.setData?.('text/plain', draggedProjectIds.join(','));
    return true;
  }
  const chat = event.target.closest('.project-chat-list .chat-row[draggable="true"]');
  if(chat){
    draggedChatIds=state.selectedChatIds.has(chat.dataset.chat)?[...state.selectedChatIds]:[chat.dataset.chat];
    suppressChatOpen=true;chat.classList.add('dragging');transfer.effectAllowed='move';transfer.setData?.('text/plain',draggedChatIds.join(','));return true;
  }
  return false;
}
function endDrag(event, keepProjectFolder = null, keepChatFolder = null) {
  stopRecentChatDragScroll();
  finishProjectDragFolders(keepProjectFolder);
  finishChatDragFolders(keepChatFolder);
  const source = event?.target?.closest?.("[data-recent-project], .chat-row, .project-row, .folder-row, .chat-folder-head") || press?.source;
  source?.classList.remove("dragging", "drag-ready");
  press?.source?.classList.remove("dragging", "drag-ready");
  draggedRecentProject?.handle?.classList.remove('dragging');
  disarmDragHold();
  markDropTarget(null);
  draggedChatIds = [];
  draggedProjectIds = [];
  draggedFolder = null;
  draggedRecentProject = null;
  draggedCustomChat = null;
  press = null;
  setTimeout(() => { suppressChatOpen = false; }, 120);
  if(!calendarDateTimer)refreshRecentWindow();
}
function pointerEventAt(clientX, clientY) {
  const target = document.elementFromPoint?.(clientX, clientY);
  return { target: target || document.body, clientX, clientY, preventDefault() {}, dataTransfer: { dropEffect: 'move', effectAllowed: 'move', setData() {} } };
}
document.addEventListener("pointerdown", event => {
  document.documentElement.dataset.uiInput = 'pointer';
  if(event.target.closest('[data-action="bulk-read-menu"]')){disarmDragHold();press=null;return;}
  const structuralChat=event.target.closest('.project-chat-list .chat-row');
  if(structuralChat&&(event.ctrlKey||event.metaKey||event.shiftKey)){event.preventDefault();disarmDragHold();press=null;return;}
  const recentProject = event.target.closest('[data-recent-project]');
  if (event.button !== 0 || resizeSession || !recentProject && event.target.closest('[data-resize], [data-window-drag], button, input, a, .folder-head-actions')) {
    press = null;
    return;
  }
  const source = recentProject || event.target.closest('[data-chat-sort-field], .project-structure .project-row[draggable="true"], .project-structure .folder-row[data-drag-folder], .project-chat-list .chat-row[draggable="true"]');
  const immediateDrag=Boolean(recentProject||source?.closest('.project-recent-list, .project-chat-list, .folder-row[data-drag-folder]'));
  press = source ? { x: event.clientX, y: event.clientY, source, pointer: false, native: false, held: immediateDrag } : null;
  if (immediateDrag) { disarmDragHold(); return; }
  if (press) {
    setNativeDrag(source, false);
    armDragHold();
  } else disarmDragHold();
});
document.addEventListener("dragstart", event => {
  if (event.target.closest('.project-structure .folder-row:not([data-drag-folder]), .chat-folder-head')) {
    event.preventDefault();
    return;
  }
  if (!event.target.closest('[data-recent-project]') && event.target.closest('button, input, a, .folder-head-actions')) {
    event.preventDefault();
    return;
  }
  if (press && !press.held) {
    event.preventDefault();
    setNativeDrag(press.source, false);
    return;
  }
  if (beginDrag(event) && press) press.native = true;
});
document.addEventListener("pointermove", event => {
  if (resizeSession || !press || press.native || !press.held) return;
  if (!press.pointer) {
    if (Math.hypot(event.clientX - press.x, event.clientY - press.y) < DRAG_THRESHOLD) return;
    press.pointer = true;
    beginDrag({ target: press.source, dataTransfer: dragTransfer({}) });
  }
  updateDragHover(pointerEventAt(event.clientX, event.clientY));
});
document.addEventListener("pointerup", event => {
  if (press?.pointer) {
    void performDrop(pointerEventAt(event.clientX, event.clientY));
    endDrag(event);
    return;
  }
  if (press && !press.native) setNativeDrag(press.source, true);
  disarmDragHold();
  press = null;
});
document.addEventListener("pointercancel", () => {
  if (press?.pointer && !press.native) endDrag();
  else {
    if (press && !press.native) setNativeDrag(press.source, true);
    disarmDragHold();
  }
  press = null;
});
document.addEventListener("dragend", event => {
  endDrag(event);
});
document.addEventListener("dragenter", updateDragHover);
document.addEventListener("dragover", updateDragHover);
document.addEventListener('dragleave', event => {
  if (recentChatScrollFrame && !event.relatedTarget && !document.elementFromPoint?.(event.clientX,event.clientY)) stopRecentChatDragScroll();
  if (draggedProjectIds.length) updateProjectDragFolders({target:event.relatedTarget || document.elementFromPoint?.(event.clientX,event.clientY)});
  if (draggedChatIds.length) updateChatDragFolders({target:event.relatedTarget || document.elementFromPoint?.(event.clientX,event.clientY)});
});
document.addEventListener("drop", event => {
  void performDrop(event);
});
async function performDrop(event) {
  if (draggedCustomChat) {
    const current = customChatDropTarget(pointerDropEvent(event));
    const target = draggedCustomChat.field==='recentChatSort' && !draggedCustomChat.pinned && state.chatParents.size ? draggedCustomChat.preview : current;
    if (!current || !target || target.element.isConnected===false) return;
    event.preventDefault();
    moveCustomChat(draggedCustomChat.field,draggedCustomChat.id,target.id,target.mode,draggedCustomChat.pinned);
    endDrag(event);
    render();
    return;
  }
  if (draggedRecentProject) {
    const {preview:target,list}=draggedRecentProject;
    if (!target || target.element.isConnected===false || list && pointerDropEvent(event).target?.closest?.(recentChatLists)!==list) return;
    event.preventDefault();
    moveRecentProject(draggedRecentProject.id,target.id,target.mode,draggedRecentProject.pinned);
    endDrag(event);
    render();
    return;
  }
  if (draggedFolder?.kind==='project') {
    const target=projectFolderOrderTarget(event,draggedFolder.key);
    if (!target) return;
    event.preventDefault();
    const changed=reorderProjectFolder(draggedFolder.key,target.key,target.mode);
    endDrag(event);
    if(changed)render(false,['.project-structure']);
    return;
  }
  if (draggedFolder?.kind === 'chat') {
    const fromName = chatFolderName(draggedFolder.key);
    const target = chatDropTarget(event, fromName, draggedFolder.projectId);
    if (!target || target.pin) return;
    event.preventDefault();
    moveChatFolder(draggedFolder.key, target.folder);
    draggedFolder = null;
    render(); return;
  }
  if (draggedProjectIds.length) {
    const target = projectRowDropTarget(event);
    if (!target) return;
    event.preventDefault();
    clearProjectDragHoverTimer();
    if (target.pin) {
      for (const id of draggedProjectIds) {
        const project = byProject(id);
        if (project && !project.synthetic && !project.codexPinned) await runCodexProjectPin(project);
      }
    } else {
      if (!reorderProjects(draggedProjectIds,target.folder,target.id || null,target.mode)) return;
    }
    saveFolders();
    endDrag(event,target.pin ? null : target.folder || AUTO_PROJECT_FOLDER_KEY);
    render(); return;
  }
  const folderTarget = chatMoveTarget(event);
  if (!folderTarget || !draggedChatIds.length) return;
  event.preventDefault();
  const folder = folderTarget.folder;
  for (const id of draggedChatIds) {
    const chat = chats.find(item => item.id === id);
    chat.folder = folder;
    if (folder) state.localChatFolders.add(chatFolderKey(chat.projectId, folder));
  }
  saveFolders();
  endDrag(event,null,{...folderTarget,entry:folderTarget.element.closest('[data-chat-entry]')?.dataset.chatEntry||'normal'});
  render();
}

const MIN_SECTION_SIZE = 31;
const PANEL_HEIGHT_KEYS = { 'project-recent': 'projectRecentHeight', 'project-structure': 'projectStructureHeight', 'chats-lower': 'chatsLowerHeight' };
const PANEL_WIDTH_CONFIG = {
  'project-recent-project': {key:'projectRecentProjectWidth', panel:'.project-recent-panel', selector:'.project-recent-list .global-chat-project', variable:'--project-recent-project-width', fallback:() => 160},
  'project-chat-time': {key:'projectChatTimeWidth', panel:'.projects-workspace', selector:'.project-chat-list .chat-work-cell', variable:'--project-chat-time-width', fallback:() => language() === 'en' ? 92 : 42},
  'chat-time': {key:'chatTimeWidth', panel:'.global-dynamic', selector:'.dynamic-list .chat-work-cell', variable:'--chat-time-width', fallback:() => language() === 'en' ? 92 : 62},
  'chat-project': {key:'chatProjectWidth', panel:'.global-dynamic', selector:'.dynamic-list .global-chat-project', variable:'--chat-project-width', fallback:() => 160}
};
const PANEL_WIDTH_KEYS = Object.fromEntries(Object.entries(PANEL_WIDTH_CONFIG).map(([type, config]) => [type, config.key]));
const COLUMN_MIN_WIDTH = {'project-recent-project':24, 'project-chat-time':24, 'chat-time':24, 'chat-project':24};
function panelResizer(type, label) {
  return ui`<div class="panel-resizer" data-resize="${type}" role="separator" aria-orientation="horizontal" tabindex="0" aria-label="${label}" title="${label}"></div>`;
}

function columnWidth(type, panel = document.querySelector(PANEL_WIDTH_CONFIG[type]?.panel)) {
  const config = PANEL_WIDTH_CONFIG[type];
  if (!config) return 0;
  if (state[config.key] > 0) return state[config.key];
  const measured = panel?.querySelector(config.selector)?.getBoundingClientRect?.().width;
  return Math.round(measured || config.fallback());
}
function resizeColumn(type, width) {
  const config = PANEL_WIDTH_CONFIG[type];
  if (!config) return;
  const panel = document.querySelector(config.panel);
  if (!panel) return;
  const otherType = type.endsWith('-time') ? type.replace(/-time$/, '-project') : type.replace(/-project$/, '-time');
  const other = type === 'project-recent-project'
    ? panel.querySelector?.('.recent-work-lead')?.getBoundingClientRect().width ?? 0
    : columnWidth(otherType, panel);
  const min = COLUMN_MIN_WIDTH[type];
  const max = Math.max(min, Math.min(420, panel.clientWidth - other - 120));
  const value = Math.round(Math.max(min, Math.min(max, width)));
  state[config.key] = value;
  panel.style.setProperty(config.variable, `${value}px`);
}

function resizePanel(type, height) {
  const projectPane = type === 'project-recent' || type === 'project-structure';
  const pane = document.querySelector(projectPane ? '.projects-workspace' : '.chats-workspace');
  if (!pane) return;
  if (projectPane && state.projectsCollapsed && state.projectChatsCollapsed) return;
  if (type === 'project-structure' && (state.projectsCollapsed || state.projectChatsCollapsed)) return;
  if (type === 'project-recent') {
    if (state.projectsCollapsed || state.projectChatsCollapsed) {
      const header = pane.querySelector?.('.folder-view-label')?.getBoundingClientRect?.().height || MIN_SECTION_SIZE;
      const reserved = header + Math.max(64,header + MIN_SECTION_SIZE) + (projectArchivesShown(state.projectId) ? 100 : 0);
      const value = Math.max(MIN_SECTION_SIZE,Math.min(Math.max(MIN_SECTION_SIZE,pane.clientHeight - reserved),height));
      state.projectRecentHeight = value;
      pane.style.setProperty('--project-recent-height',`${value}px`);
      return;
    }
    const total = state.projectRecentHeight + state.projectStructureHeight;
    const value = Math.max(MIN_SECTION_SIZE, Math.min(total - MIN_SECTION_SIZE, height));
    state.projectRecentHeight = value;
    state.projectStructureHeight = total - value;
    pane.style.setProperty('--project-recent-height', `${value}px`);
    pane.style.setProperty('--project-structure-height', `${total - value}px`);
    return;
  }
  const reserved = projectPane ? 38 + state.projectRecentHeight + MIN_SECTION_SIZE + (projectArchivesShown(state.projectId) ? 100 : 0) : 47 + 40 + 5 + 80;
  const maxHeight = Math.max(MIN_SECTION_SIZE, pane.clientHeight - reserved);
  const value = Math.max(MIN_SECTION_SIZE, Math.min(maxHeight, height));
  state[PANEL_HEIGHT_KEYS[type]] = value;
  const property = type === 'project-recent' ? '--project-recent-height' : type === 'project-structure' ? '--project-structure-height' : '--chats-lower-height';
  pane.style.setProperty(property, `${value}px`);
}

document.addEventListener("keydown", event => {
  const handle = event.target.closest("[data-resize]");
  if (event.target !== handle) return;
  const type = handle?.dataset.resize;
  if (PANEL_HEIGHT_KEYS[type] && ["ArrowUp", "ArrowDown"].includes(event.key)) {
    event.preventDefault();
    const direction = type === 'chats-lower' ? -1 : 1;
    resizePanel(type, state[PANEL_HEIGHT_KEYS[type]] + direction * (event.key === "ArrowDown" ? 16 : -16));
    savePreferences();
  } else if (PANEL_WIDTH_KEYS[type] && ["ArrowLeft", "ArrowRight"].includes(event.key)) {
    event.preventDefault();
    resizeColumn(type, columnWidth(type) + (event.key === "ArrowRight" ? 16 : -16));
    savePreferences();
  }
});

let resizeSession = null;
document.addEventListener("pointerdown", event => {
  const handle = event.target.closest("[data-resize]");
  if (!handle || event.target.closest('button, input, details, summary')) return;
  const type = handle.dataset.resize;
  if (!PANEL_HEIGHT_KEYS[type] && !PANEL_WIDTH_KEYS[type]) return;
  resizeSession = {
    type,
    handle,
    startX: event.clientX,
    startY: event.clientY,
    panelHeight: state[PANEL_HEIGHT_KEYS[type]],
    columnWidth: PANEL_WIDTH_KEYS[type] ? columnWidth(type, handle.closest(PANEL_WIDTH_CONFIG[type].panel)) : 0
  };
  handle.classList.add("dragging");
  handle.setPointerCapture?.(event.pointerId);
  event.preventDefault();
});
document.addEventListener("pointermove", event => {
  if (!resizeSession) return;
  if (PANEL_HEIGHT_KEYS[resizeSession.type]) {
    const direction = resizeSession.type === 'chats-lower' ? -1 : 1;
    resizePanel(resizeSession.type, resizeSession.panelHeight + direction * (event.clientY - resizeSession.startY));
  } else if (PANEL_WIDTH_KEYS[resizeSession.type]) {
    resizeColumn(resizeSession.type, resizeSession.columnWidth + event.clientX - resizeSession.startX);
  }
});
function endResize() {
  resizeSession?.handle.classList.remove("dragging");
  resizeSession = null;
  savePreferences();
  if(!calendarDateTimer)refreshRecentWindow();
}
document.addEventListener("pointerup", endResize);
document.addEventListener("pointercancel", endResize);


async function listenForSourceChanges() {
  if (!nativeInvoke) return;
  await window.__TAURI__?.event?.listen?.('codex-source-changed', event => {
    const change = event.payload || {};
    queueSourceRefresh(change);
    if (!document.hidden && previewChatId && (change.full || change.threads?.includes(previewChatId))) refreshConversationPreview();
  });
}

function locateFollowedChat(chat, revealStructure) {
  const selector = `.chat-row[data-chat="${CSS.escape(chat.id)}"]`;
  const rowIn = area => [...document.querySelectorAll(`${area} ${selector}`)]
    .find(row => row.getClientRects().length && row.closest('.scroll')?.clientHeight);
  const regular = '.recent-regular-list', pinned = '.recent-pinned-items';
  const structure = '.project-chat-list', archive = '.archive-block';
  let row = rowIn(regular);
  if (!row && document.querySelector(regular)?.clientHeight && recentStatusView.projects.has(chat.id)) {
    let expanded = state.recentProjectMode === 'groups' && recentCollapsedProjects.delete(chat.projectId);
    if (state.chatParents.has(chat.id)) {
      const rows = chats.filter(item => recentStatusView.projects.get(item.id) === chat.projectId);
      const {nodes} = chatForest(rows,state.chatParents);
      for (let parent=nodes.get(chat.id)?.parent;parent;parent=parent.parent) {
        expanded = state.collapsedChatBranches.delete(chatBranchKey('recent',parent.chat.id)) || expanded;
      }
    }
    if (expanded) {
      render(true,['.project-recent-panel']);
      row = rowIn(regular);
    }
  }
  row ||= rowIn(pinned);
  if (!row && recentPinnedCollapsed && chat.codexPinned && document.querySelector('.recent-pinned-list')
      && pinnedRecentChats().some(item=>item.id===chat.id)) {
    recentPinnedCollapsed = false;
    render(true,['.project-recent-panel']);
    row = rowIn(pinned);
  }
  row ||= rowIn(structure) || rowIn(archive);
  if (!row && revealStructure && !state.allChatsOpen && state.projectRecentLinked && !effectiveReasons(chat).length &&
      (document.querySelector('.project-chat-structure .scroll')?.clientHeight ||
       document.querySelector('.project-structure .scroll')?.clientHeight && state.projectChatLayout === 'inline' &&
       filteredProjectFolderProjects().some(project=>project.id===chat.projectId))) {
    if (state.projectChatLayout === 'inline') revealProjectInStructure(byProject(chat.projectId),true);
    expandChatPath(chat);
    render(true,['.project-structure','.project-chat-structure','.project-archive-panel']);
    row = rowIn(structure);
  }
  if (!row) return false;
  const viewport = row.closest('.scroll'), bounds = row.getBoundingClientRect();
  const top = viewport.getBoundingClientRect().top + viewport.clientTop;
  viewport.scrollTop += bounds.top - top + (bounds.height - viewport.clientHeight) / 2;
  return true;
}

function followCodexSelection() {
  let applied='', pendingTarget=null, scrollTo=null, previousStructure;
  let observedRevision=desktopFollow.revision;
  let timer, updating=false, queued=false, nextReadAt=0;
  function onLogChange() {
    if (document.hidden || queued) return;
    queued = true;
    if (!updating) {
      clearTimeout(timer);
      const wait=nextReadAt-Date.now();
      if (wait>0) timer=setTimeout(update,wait);
      else void update();
    }
  }
  async function update() {
    updating = true;
    queued = false;
    nextReadAt=Date.now()+125;
    try {
      if (document.hidden || sourceRefreshBlocked()) return;
      const target = await nativeInvoke('get_codex_chat_selection');
      if (document.hidden || sourceRefreshBlocked()) return;
      if (observedRevision!==desktopFollow.revision) {
        observedRevision=desktopFollow.revision;
        pendingTarget=scrollTo=null;
      }
      if (!target) { scrollTo = null; return; }
      const [event, id] = target;
      if (event !== applied) {
        applied = event;
        if (scrollTo!==id) scrollTo=null;
        if (desktopFollow.observe(event,id)) {
          pendingTarget=id;
          scrollTo=null;
          previousStructure = undefined;
        } else if (pendingTarget!==id) pendingTarget=null;
      }
      if (pendingTarget) {
        const chat=chats.find(item=>item.id===pendingTarget);
        if (!chat) return;
        pendingTarget=null;
        if (recentSelectedId()!==chat.id) {
          scrollTo=chat.id;
          chatNavigation.invalidate();
          pendingLinkedFocus = [];
          linkedFocusGeneration++;
          for (const held of recentReadHolds.keys()) if (held !== id) recentReadHolds.delete(held);
          recentSelection = null;
          state.projectId = chat.projectId;
          state.selectedChatId = id;
          state.selectedProjectIds.clear();
          state.selectedChatIds.clear();
          state.selectedProjectFolder = '';
          state.selectedChatFolder = '';
          state.projectSelectionAnchor = chat.projectId;
          state.chatSelectionAnchor = id;
          render(true);
          void refreshSelectedChatMetrics();
        }
      }
      if (scrollTo && state.selectedChatId === scrollTo && recentSelectedId() === scrollTo) {
        const chat = chats.find(chat => chat.id === scrollTo);
        if (chat) {
          const structure = JSON.stringify([chatTreeRevision,state.projectQuery,state.projectsCollapsed,
            state.projectChatLayout,state.projectRecentLinked,state.settingsOpen,state.allChatsOpen]);
          if (locateFollowedChat(chat,structure !== previousStructure)) scrollTo = null;
          previousStructure = structure;
        }
      } else {
        scrollTo = null;
      }
    } catch {
      // A temporarily unavailable desktop leaves Pane selection alone.
    } finally {
      updating = false;
      timer = setTimeout(update,queued?Math.max(0,nextReadAt-Date.now()):2000);
    }
  }
  void window.__TAURI__?.event?.listen?.('codex-desktop-logs-changed', onLogChange).catch(()=>{});
  document.addEventListener('visibilitychange', onLogChange);
  void update();
}

document.addEventListener('visibilitychange', () => {
  if (isMetricsWindow || isUsageWindow || isRadarWindow || isChatTreePickerWindow) return;
  if (!isAuxiliaryWindow) {
    refreshRecentWindow();
    syncSidebarAlignment();
  }
  syncLiveTimers();
  if (!document.hidden && nativeInvoke) {
    queuePendingQuestions();
    queueLiveActivity();
    queueSourceRefresh(!isAuxiliaryWindow && chats.some(chat => chat.id === state.selectedChatId) ? {threads:[state.selectedChatId]} : {});
    void refreshRecentTiers();void refreshVisibleChatModels();
    void refreshLiveRateLimits();
    if (!isAuxiliaryWindow) void refreshChatTree();
    if (previewChatId) refreshConversationPreview();
  }
});

systemLightTheme?.addEventListener?.('change',()=>{if(state.theme==='system')applyTheme();});
if (isAuxiliaryWindow) void window.__TAURI__?.event?.listen?.('pane-theme-changed',({payload})=>{
  if (THEME_MODES.includes(payload)) {state.theme=payload;applyTheme();}
});

if (isRadarWindow) {
  void radarView.start();
} else if (isChatTreePickerWindow) {
  document.body.classList.add('chat-tree-picker-window');
  void (async () => {
    await loadToolConfig();
    let sequence=0;
    const open=async()=>{
      const current=++sequence;
      try {
        const offer=await nativeInvoke('get_chat_tree_picker');
        if (current===sequence) mountChatTreePicker(offer);
      } catch(error) { showToast(t('无法调整对话树'),String(error),'error'); }
    };
    await window.__TAURI__?.event?.listen?.('chat-tree-picker-open',()=>{void open();});
    await open();
  })();
} else if (isUsageWindow) {
  document.body.classList.add('usage-window');
  render();
  const usageView = createUsageView({invoke:nativeInvoke,nativeWindow,patch:updatePaneRow});
  void (async () => {
    await loadToolConfig();
    await window.__TAURI__?.event?.listen?.('usage-index-progress',event => usageView.progress(event.payload));
    await window.__TAURI__?.event?.listen?.('usage-context-changed',() => {void usageView.invalidate();});
    await window.__TAURI__?.event?.listen?.('quota-history-changed',() => {void usageView.historyChanged();void usageView.cardsChanged();});
    await window.__TAURI__?.event?.listen?.('pane-prices-changed',() => {void usageView.pricesChanged();});
    await window.__TAURI__?.event?.listen?.('codex-source-changed',event => usageView.changed(event.payload||{}));
    await usageView.open();
  })();
} else if (isMetricsWindow) {
  document.body.classList.add('metrics-window');
  render();
  if (nativeWindow?.isMaximized) void syncWindowState();
  void nativeWindow?.onResized?.(() => { void syncWindowState(); });
  void (async () => {
    await window.__TAURI__?.event?.listen?.('chat-metrics-open', event => {
      if (typeof event.payload === 'string') void openChatMetrics(event.payload);
    });
    await window.__TAURI__?.event?.listen?.('chat-activity-dates',event=>updateMetricsActivityDates(event.payload||[]));
    await window.__TAURI__?.event?.listen?.('pane-prices-changed',()=>{++titlePriceGeneration;void updateMetricsPrices();});
    await window.__TAURI__?.event?.listen?.('usage-context-changed',()=>{
      ++metricsContextGeneration;++metricsDetailRequest;metricsPending.clear();
      if(metricsView)void openChatMetrics(metricsView.threadId);
    });
    await loadToolConfig();
    if (!metricsView) await openChatMetrics(metricsThreadId);
  })();
} else if (isPreviewWindow) {
  document.body.classList.add('preview-window');
  render();
  void (async () => {
    await listenForSourceChanges().catch(() => {});
    await loadToolConfig();
    await loadNativeSnapshot();
    await showConversationPreview(previewThreadId);
  })();
  if (nativeInvoke) {
    void window.__TAURI__?.event?.listen?.(PREVIEW_OPEN_EVENT, event => {
      const id = typeof event.payload === 'string' ? event.payload : event.payload?.id;
      if (id) void showConversationPreview(id).then(refreshConversationPreview);
    });
  }
} else {
  void window.__TAURI__?.event?.listen?.('quota-history-changed',()=>{void refreshQuotaNotices().catch(()=>{});void refreshQuotaCards();});
  void window.__TAURI__?.event?.listen?.('pane-prices-changed',()=>{
    ++titlePriceGeneration;
    const hovered = chats.find(chat=>chat.id===hoveredTitleId());
    if (hovered) void refreshChatTitleTotals(hovered);
    quotaNoticeView.pricesChanged();
  });
  void window.__TAURI__?.event?.listen?.('usage-context-changed',()=>{
    ++quotaCardsGeneration;state.resetCards=null;updateQuota();void refreshQuotaCards();void refreshLiveRateLimits(true);
    quotaCatchupAccount=null;quotaNoticeView.invalidate();++metricsContextGeneration;++metricsSelectionRequest;
    chatTitleTotals.clear();chatTitleDetails.clear();lastChatModels.clear();recentTierCache.clear();recentTierMissingReplies.clear();
    for(const label of document.querySelectorAll('.chat-turn-model'))label.remove();
    void refreshRecentTiers();void refreshVisibleChatModels();
    metricsRefreshKey='';chatMetrics.clear();runningMetricsKeys.clear();metricsPending.clear();
    updateStatusChat();void refreshSelectedChatMetrics();
  });
  void window.__TAURI__?.event?.listen?.('internal-test-event',event => {
    const handlers=new Map([['quota.reset-notice',data => quotaNoticeView.preview(data)]]);
    const eventName=event.payload?.event || '';
    const handled=Boolean(handlers.get(eventName)?.(event.payload.data));
    void nativeInvoke('report_internal_test_event',{eventName,handled}).catch(() => {});
  });
  updateWorkingFrame();
  applyFontSize();
  render();
  void radarView?.start();
  const importResult=globalThis.sessionStorage?.getItem('pane-import-result');
  if(importResult){globalThis.sessionStorage.removeItem('pane-import-result');try{const result=JSON.parse(importResult);showToast(t('导入完成'),`${t('已写入：')}${result.inserted} · ${t('冲突：')}${result.conflicts}\n${t('导入前快照：')}${result.backupPath}`);}catch{}}
  void loadToolConfig().finally(() => {
    if (nativeWindow) void restoreWindowGeometry().then(syncWindowState).finally(syncSidebarAlignment);
    else windowRestoreDone = true;
    if (nativeConfigLoaded && codexMcpEnabled === null) confirmCodexMcpUse();
  });
  void listenForSourceChanges().finally(async () => {
    await loadNativePreferences();
    await listenRecentTitleTotals();
    await window.__TAURI__?.event?.listen?.('pane-chat-tree-changed',()=>{void refreshChatTree();}).catch(()=>{});
    void refreshChatTree();
    await loadNativeSnapshot();
    if (nativeInvoke && nativeWindow) followCodexSelection();
    void refreshQuotaNotices().catch(()=>{});
    void refreshLiveRateLimits(true);
  });
  if (nativeWindow) {
    void nativeWindow.onResized(() => {
      void syncWindowState(); rememberWindowGeometry();
    });
    void nativeWindow.onMoved?.(() => rememberWindowGeometry());
  }
}
