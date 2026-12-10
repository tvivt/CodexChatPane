import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

const source=readFileSync(new URL('../src/app.js',import.meta.url),'utf8');
const fit=source.slice(source.indexOf('function fitRecentHeader('),source.indexOf('function recentDaysButton('));
const properties=()=>({values:{},setProperty(key,value){this.values[key]=value;}});
const classes=()=>({add(){},remove(){},toggle(){}});
const status=['all','error','waiting','unread','working','read'].map(key=>({
  dataset:{status:key},style:properties(),count:{textContent:'0'},classList:classes(),
  querySelector(){return this.count;},getBoundingClientRect(){return {width:17+6*Number.parseInt(this.style.values['--recent-count-width']||'2')};},
}));
const control=(width)=>({dataset:{},title:'test',classList:{...classes(),contains:()=>false},getBoundingClientRect:()=>({width}),closest:()=>null,hasAttribute:()=>false});
const calendar=control(25);calendar.classList.contains=name=>name==='recent-days-button';
const projectButtons=[control(18),calendar,control(16),control(14)];
const star=control(20);
const filters=[star,...status];
const controls=[control(24),...projectButtons,...filters,control(20),control(20),control(20)];
const menu={items:[],replaceChildren(){this.items=[];},append(item){this.items.push(item);}};
const more={hidden:true,open:false,querySelector:()=>menu,getBoundingClientRect:()=>({width:20})};
const project={classList:classes(),contains:button=>projectButtons.includes(button)};
const group={childElementCount:filters.length,contains:button=>filters.includes(button),getBoundingClientRect:()=>({width:filters.reduce((sum,button)=>sum+button.getBoundingClientRect().width,10)})};
const dividers=Array.from({length:3},()=>({getBoundingClientRect:()=>({width:5})}));
const header={isConnected:true,clientWidth:300,style:properties(),querySelector(selector){return ({
  '.recent-more':more,'.recent-project-tools':project,'.project-filter-picker':{classList:classes()},
  '.recent-days-button':calendar,'.recent-status-filters':group,'.recent-end-divider':dividers[2],
})[selector];},querySelectorAll(selector){
  if(selector==='.recent-status-filters > button[data-status]')return status;
  if(selector==='.recent-toolbar-divider')return dividers;
  return controls;
}};
const minimums=[];
const context=vm.createContext({header,Math,parseFloat,Number,
  window:{innerWidth:900,__TAURI__:{dpi:{LogicalSize:class {constructor(width,height){this.width=width;this.height=height;}}}}},
  nativeWindow:{setMinSize:size=>{minimums.push(size.width);return Promise.resolve();}},
  WINDOW_WIDTH_MIN:320,WINDOW_HEIGHT_MIN:300,recentWindowMinimum:undefined,recentStatusOptions:status,
  recentCountLayoutWidth:0,recentCountDigits:{},
  getComputedStyle:element=>element===header?{paddingLeft:'2',paddingRight:'2'}:{marginLeft:'0',marginRight:'0'},
  document:{createElement:()=>({append(item){this.label=item.textContent;},setAttribute(){}})},
});
vm.runInContext(fit,context);
const run=()=>vm.runInContext('fitRecentHeader(header)',context);
const widths=()=>Object.fromEntries(status.map(button=>[button.dataset.status,button.style.values['--recent-count-width']]));
const defaults={all:'2ch',error:'2ch',waiting:'2ch',unread:'2ch',working:'2ch',read:'2ch'};
status[0].count.textContent='99';status[5].count.textContent='99';run();
assert.deepEqual(widths(),defaults,'all counts reserve two digits');
assert.equal(minimums.at(-1),843,'window minimum excludes the overflowable calendar');
status[1].count.textContent='100';run();
assert.deepEqual(widths(),{...defaults,error:'3ch'});
assert.equal(minimums.at(-1),849,'only the changed counter increases the required width');
status[1].count.textContent='99';run();
assert.equal(widths().error,'2ch','returning below 100 releases the extra digit without resizing');
status[0].count.textContent='100';run();
assert.equal(widths().all,'3ch');assert.equal(widths().read,'2ch');
status[0].count.textContent='1000';run();assert.equal(widths().all,'4ch');
status[0].count.textContent='99';status[5].count.textContent='100';run();
assert.equal(widths().all,'2ch');assert.equal(widths().read,'3ch');
assert.ok(controls.some(button=>button.hidden),'narrow headers overflow optional actions');
assert.ok(filters.every(button=>!button.hidden),'Star and status controls remain visible');
assert.ok(calendar.hidden,'global calendar moves into overflow');
controls.forEach((button,index)=>{button.title=`control-${index}`;});
const optional=controls.filter(button=>!filters.includes(button));
context.window.innerWidth=320;header.clientWidth=320;run();
const hiddenAt320=optional.filter(button=>button.hidden);
assert.ok(hiddenAt320.length>0&&hiddenAt320.length<optional.length,'320px overflows only the controls that do not fit');
assert.deepEqual(menu.items.map(item=>item.label),optional.slice(-hiddenAt320.length).reverse().map(button=>button.title),'partial overflow collects trailing controls in reverse order');
context.window.innerWidth=250;header.clientWidth=250;run();
assert.ok(optional.every(button=>button.hidden),'ultra-narrow width moves every optional control into overflow');
assert.deepEqual(menu.items.map(item=>item.label),optional.reverse().map(button=>button.title),'menu follows the order in which controls are collected');
console.log('Recent header: independent 99/100 widths, shrink-back, minimum width and narrow overflow passed');
