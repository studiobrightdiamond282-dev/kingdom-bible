#!/usr/bin/env node
'use strict';

/* Exercise the audience display's real presentation handler. The New Year overlay
 * is injected separately from the verse, so a regression here would leave the
 * seasonal art and branding visible when only #stageVerse is cleared. */
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');

const app=fs.readFileSync(path.join(__dirname,'../public/app.js'),'utf8');
const css=fs.readFileSync(path.join(__dirname,'../public/styles.css'),'utf8');
const start=app.indexOf('async function renderPresentation(){');
const end=app.indexOf('\n\n/* PROFILE */',start);
assert(start>=0&&end>start,'renderPresentation() is present in public/app.js');

function classList(){
  const names=new Set();
  return{
    contains:name=>names.has(name),
    toggle(name,force){const enabled=force===undefined?!names.has(name):!!force;if(enabled)names.add(name);else names.delete(name);return enabled},
    add:name=>names.add(name),
    remove:name=>names.delete(name)
  };
}
function element(extra={}){
  return Object.assign({
    className:'',classList:classList(),innerHTML:'',textContent:'',hidden:false,
    style:{},attributes:{},setAttribute(name,value){this.attributes[name]=String(value)},
    querySelector(){return null}
  },extra);
}

const seasonal=element({hidden:true});
const verse=element();
const brand=element();
const hint=element();
const status=element();
const stage=element({querySelector:selector=>selector==='.presentation-brand'?brand:null});
const body={className:'',dataset:{season:'new-year-2027'},innerHTML:''};
const nodes={'#stage':stage,'#stageVerse':verse,'#stageBrand':brand,'#stageHint':hint,'#stageStatus':status,'#stageSeasonal':seasonal};
let stream=null,fitCalls=0;
class FakeEventSource{
  constructor(url){this.url=url;this.handlers={};stream=this}
  addEventListener(name,handler){this.handlers[name]=handler}
  emit(name,data){this.handlers[name]?.({data:JSON.stringify(data)})}
}

const first={
  ref:'Titus 2:14',label:'Titus 2:14',text:'Who gave himself for us.',verses:[],translation:'kjv',
  church:'KINGDOM BIBLE',theme:'transparent',blank:true
};
const context={
  document:{body,activeElement:null,querySelector:selector=>nodes[selector]||null,addEventListener(){}},
  $:selector=>nodes[selector]||null,
  window:{
    KingdomSeasonal:{paintPresentation(node,mode){if(mode==='new-year-2027'){node.hidden=false;node.innerHTML='<img src="/assets/fireworks-2027.svg"><span>WELCOME · 2027</span>'}}},
    getSelection:()=>({isCollapsed:true,removeAllRanges(){}}),addEventListener(){}
  },
  location:{search:'?code=ABCD'},
  URLSearchParams,
  localStorage:{getItem:()=>null},
  fetch:async()=>({json:async()=>({ok:true,presentation:first})}),
  EventSource:FakeEventSource,
  addEventListener(){},setTimeout:()=>1,clearTimeout(){},
  fitText(){fitCalls++;return 120},
  TR:{kjv:'KJV'},esc:value=>String(value).replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char])),
};
vm.createContext(context);
vm.runInContext(app.slice(start,end),context,{filename:'presentation-handler.js'});

(async()=>{
  await context.renderPresentation();
  assert(stream,'the live presentation stream opens for the authenticated display');
  assert(stage.className.split(/\s+/).includes('is-blank'),'blank presentation sets a full-stage blank class');
  assert(body.className.split(/\s+/).includes('is-blank'),'blank presentation marks the body, including transparent themes');
  assert.equal(verse.innerHTML,'<blockquote></blockquote><cite></cite>','the verse itself is cleared while blank');
  assert.equal(seasonal.hidden,false,'the seasonal New Year overlay remains mounted for restoration');
  assert.match(seasonal.innerHTML,/WELCOME · 2027/);
  assert.match(css,/body\.presentation-body\.is-blank \.presentation-stage\{background:#000!important\}/,'blank mode paints a solid black frame over any transparency or seasonal background');
  assert.match(css,/body\.presentation-body\.is-blank \.presentation-stage>\*\{display:none!important\}/,'every text/art layer inside the audience stage is removed from view together');
  assert.match(css,/body\.presentation-body\.is-blank::before,[\s\S]*?\.presentation-stage::after\{display:none!important\}/,'body-level seasonal decoration and stage vignette are hidden too');

  const restored={...first,blank:false};
  stream.emit('presentation',restored);
  assert(!stage.className.split(/\s+/).includes('is-blank'),'Show screen removes the full-stage blank class');
  assert(!body.className.split(/\s+/).includes('is-blank'),'Show screen restores the normal body/theme');
  assert(body.className.split(/\s+/).includes('is-key'),'Show screen restores the original transparent-output setting');
  assert(stage.className.split(/\s+/).includes('transparent'),'Show screen restores the original presentation theme');
  assert.match(verse.innerHTML,/Who gave himself for us/,'Show screen restores the Scripture');
  assert.equal(brand.textContent,'KINGDOM BIBLE','Show screen restores the church label');
  assert.equal(seasonal.hidden,false,'Show screen restores the same seasonal artwork');
  assert(fitCalls>0,'restored text is fitted to the audience frame again');

  console.log('✓ Blank Screen blacks out every audience overlay, including New Year artwork and ministry branding; Show screen restores the full display.');
})().catch(error=>{console.error(error.stack||error);process.exitCode=1});
