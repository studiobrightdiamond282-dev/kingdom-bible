#!/usr/bin/env node
'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const source=fs.readFileSync(path.join(__dirname,'../public/remote.js'),'utf8');
const html=fs.readFileSync(path.join(__dirname,'../public/remote.html'),'utf8');

function makeClassList(){
  const values=new Set();
  return{
    contains:name=>values.has(name),
    toggle(name,force){const next=force===undefined?!values.has(name):!!force;if(next)values.add(name);else values.delete(name);return next},
    add:name=>values.add(name),remove:name=>values.delete(name)
  };
}
function element(extra={}){
  return Object.assign({
    value:'',textContent:'',innerHTML:'',className:'',hidden:false,disabled:false,children:[],
    dataset:{},attributes:{},classList:makeClassList(),onclick:null,oninput:null,onkeydown:null,
    setAttribute(name,value){this.attributes[name]=String(value)}
  },extra);
}
function response(body,status=200){
  return{ok:status>=200&&status<300,status,headers:{get:()=> 'application/json'},json:async()=>body};
}

(async()=>{
  const selectors=[
    '#pairBtn','#codeInput','#sendBtn','#refInput','#suggest','#leaveBtn','#pairPane','#ctlPane',
    '#pairMsg','#linkDot','#toast','#sendMsg','#themeSeg','#trSeg','#pairRetry','#nowText','#nowRef',
    '#recentHistory','#clearRecentHistory','[data-act="blank"]'
  ];
  const elements=new Map(selectors.map(selector=>[selector,element()]));
  const requests=[],actions=[];
  let clickHandler=null,eventSource=null;
  let presentation={
    ref:'John 3:16',label:'John 3',text:'For God so loved the world.',
    verses:[{n:16,text:'For God so loved the world.'}],book:42,chapter:3,verse:16,verseEnd:16,
    translation:'kjv',theme:'transparent',church:'Test Chapel',blank:false,ts:1
  };
  const localStorage={getItem:()=>null,setItem(){},removeItem(){}};
  class FakeEventSource{
    constructor(url){this.url=url;this.handlers={};eventSource=this}
    addEventListener(name,handler){this.handlers[name]=handler}
    close(){}
    emit(name,data){this.handlers[name]?.({data:JSON.stringify(data)})}
  }
  const context={
    document:{
      querySelector:selector=>elements.get(selector)||null,
      addEventListener:(name,handler)=>{if(name==='click')clickHandler=handler}
    },
    location:{search:'?code=ABCD',hostname:'hub.example'},localStorage,EventSource:FakeEventSource,
    setTimeout:callback=>{callback();return 1},clearTimeout(){},
    fetch:async(url,options={})=>{
      requests.push(url);
      if(url==='/api/books')return response({ok:true,books:[]});
      if(url==='/api/session/status')return response({ok:true,serverTime:10,presentationHistory:[]});
      if(url==='/api/remote/action'){
        const action=JSON.parse(options.body).action;actions.push(action);
        if(action.type==='blank')presentation={...presentation,blank:!!action.blank,ts:presentation.ts+1};
        eventSource.emit('presentation',presentation);
        return response({ok:true});
      }
      throw new Error(`Unexpected request ${url}`);
    }
  };
  vm.createContext(context);
  vm.runInContext(source,context,{filename:'remote.js'});
  for(let i=0;i<40&&!eventSource;i++)await new Promise(resolve=>setImmediate(resolve));
  await new Promise(resolve=>setImmediate(resolve));
  assert(eventSource,'a paired phone opens its live presentation stream');
  eventSource.emit('hello',{serverTime:10,presentationHistory:[],presentation});

  const button=elements.get('[data-act="blank"]');
  button.dataset.act='blank';
  assert.equal(button.textContent,'Blank screen','the remote starts with a clear full-screen blank action');
  assert.equal(button.attributes['aria-label'],'Blank the audience screen');
  assert.equal(button.attributes['aria-pressed'],'false');
  assert.equal(elements.get('#nowText').textContent,presentation.text,'the phone mirrors the current Scripture before blanking');

  const clickBlank=()=>clickHandler({
    preventDefault(){},target:{closest:selector=>selector==='[data-act]'?button:null}
  });
  await clickBlank();
  assert.deepEqual(actions[0],{type:'blank',blank:true},'the phone sends a blank action for the full audience display');
  assert.equal(presentation.text,'For God so loved the world.','the hub retains its current Scripture while blank');
  assert.equal(presentation.theme,'transparent','the hub retains the previous display theme while blank');
  assert.equal(elements.get('#nowText').textContent,'(blank)','the phone reports the display as blank');
  assert.equal(button.textContent,'Show screen','the remote offers the inverse action');
  assert.equal(button.attributes['aria-label'],'Show the audience screen');
  assert.equal(button.attributes['aria-pressed'],'true');

  await clickBlank();
  assert.deepEqual(actions[1],{type:'blank',blank:false},'the phone sends the matching Show screen action');
  assert.equal(presentation.text,'For God so loved the world.','restoration uses the original retained Scripture');
  assert.equal(presentation.theme,'transparent','restoration keeps the original theme');
  assert.equal(elements.get('#nowText').textContent,'For God so loved the world.','the phone mirrors the restored Scripture');
  assert.equal(elements.get('#nowRef').textContent,'John 3:16 · KJV');
  assert.equal(button.textContent,'Blank screen','the remote can blank the display again');
  assert.equal(button.attributes['aria-label'],'Blank the audience screen');
  assert.equal(button.attributes['aria-pressed'],'false');
  assert(html.includes('data-act="blank" aria-label="Blank the audience screen" aria-pressed="false">Blank screen'),
    'the phone remote ships with an accessible initial blank control');

  console.log('✓ Phone remote blanks and restores the full audience screen while retaining Scripture, theme, and accessible control state.');
})().catch(error=>{console.error(error.stack||error);process.exitCode=1});
