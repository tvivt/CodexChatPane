import {createRadarStore, radarMarkup} from './codex-radar.js';

export function createCodexRadar({document, window, invoke, storage, language, popup=false, enabled=()=>false, loadConfig=async()=>{}}) {
  let panel=null, opened=false, started=false;
  let operation=0, pending=false;
  const listen=window.__TAURI__?.event?.listen;
  const send=(command,args)=>invoke?invoke(command,args).catch(()=>{}):Promise.resolve();
  const store=popup?createRadarStore({
    storage,
    readModels:()=>invoke('get_codex_radar_models'),
    readSource:source=>invoke('read_codex_radar_source',{source}),
    changed:()=>render(),
  }):null;
  function trigger() { return document.querySelector('[data-radar-trigger]'); }
  function expanded(value) {opened=value;trigger()?.setAttribute('aria-expanded',String(value));}
  function alignEfforts() {
    for(const model of panel?.querySelectorAll('.radar-model')||[]) {
      const last=model.querySelector?.('.radar-summary-score:last-child');
      if(last)model.style.setProperty('--radar-effort-end',`${last.getBoundingClientRect().right-model.getBoundingClientRect().left}px`);
    }
  }
  function render() {
    if(!popup||!enabled()){if(panel)panel.hidden=true;return;}
    if(!panel){
      panel=document.createElement('aside');panel.id='codex-radar-panel';panel.className='codex-radar-panel';
      panel.setAttribute('aria-label',language()==='en'?'Codex Radar':'Codex 雷达');
      document.getElementById('app').append(panel);
      if(window.ResizeObserver)new window.ResizeObserver(alignEfforts).observe(panel);
    }
    panel.hidden=false;
    const old=panel.querySelector('.codex-radar-body'),top=old?.scrollTop||0,left=old?.scrollLeft||0;
    const refreshFocused=document.activeElement?.matches?.('[data-radar-refresh]');
    const expanded=new Set([...panel.querySelectorAll('.radar-model[open]')].map(model=>model.dataset.radarModel));
    panel.innerHTML=radarMarkup(store.snapshot(),language());
    for(const model of panel.querySelectorAll('.radar-model'))model.open=expanded.has(model.dataset.radarModel);
    const body=panel.querySelector('.codex-radar-body');
    if(body){body.scrollTop=top;body.scrollLeft=left;}
    if(refreshFocused)panel.querySelector('[data-radar-refresh]')?.focus();
    alignEfforts();
  }
  async function enterPopup() {await loadConfig();if(!enabled()){void send('hide_codex_radar');return;}render();await store.enter();}
  async function toggle() {
    if(!invoke||!enabled())return;
    const request=++operation,show=!opened;
    expanded(show);pending=true;
    if(!show){try{await send('hide_codex_radar');}finally{if(request===operation)pending=false;}return;}
    const rect=trigger()?.getBoundingClientRect();
    if(!rect){expanded(false);pending=false;return;}
    try {
      const visible=await invoke('show_codex_radar',{left:rect.left,top:rect.top,right:rect.right,bottom:rect.bottom});
      if(request===operation)expanded(Boolean(visible));
    } catch {if(request===operation)expanded(false);}
    finally {if(request===operation)pending=false;}
  }
  document.addEventListener('click',event=>{
    if(!enabled())return;
    const target=event.target.closest?.('[data-radar-refresh], [data-radar-link], [data-radar-trigger], [data-radar-close]');
    if(!target)return;
    event.preventDefault();event.stopImmediatePropagation();
    if(target.matches('[data-radar-close]'))void send('hide_codex_radar',{dismiss:true});
    else if(target.matches('[data-radar-link]'))void send('open_codex_radar');
    else if(target.matches('[data-radar-refresh]'))void store?.refresh();
    else void toggle();
  },true);
  return {
    triggerMarkup:()=>enabled()?`<button type="button" class="icon-button codex-radar-trigger" data-radar-trigger aria-haspopup="true" aria-expanded="${opened}" aria-label="${language()==='en'?'Codex Radar':'Codex 雷达'}"><svg class="icon" aria-hidden="true"><use href="#i-radar"></use></svg></button>`:'',
    afterRender:()=>{if(popup)render();else trigger()?.setAttribute('aria-expanded',String(opened));},
    async start(){
      if(started)return;started=true;
      if(popup){
        document.addEventListener('keydown',event=>{if(event.key==='Escape')void send('hide_codex_radar',{dismiss:true});});
        await listen?.('codex-radar-open',()=>{void enterPopup();});
        await loadConfig();
        if(!enabled()){void send('hide_codex_radar');return;}
        render();
        if(await send('codex_radar_visible'))await enterPopup();
      }else {
        await listen?.('codex-radar-visibility',event=>{if(!event.payload&&!pending)expanded(false);});
        await listen?.('codex-radar-dismissed',()=>{operation++;pending=false;expanded(false);});
      }
    },
  };
}
