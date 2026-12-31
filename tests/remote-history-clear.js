#!/usr/bin/env node
'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');

const source=fs.readFileSync(path.join(__dirname,'../public/remote.js'),'utf8');
const HISTORY_KEY='kingdomRemoteHistory.v1';
const CLEAR_KEY='kingdomRemoteHistoryClearedAt.v1';

function element(){
  return{
    value:'',textContent:'',innerHTML:'',className:'',hidden:false,disabled:false,children:[],
    classList:{toggle(){}},onclick:null,oninput:null,onkeydown:null
  };
}
function response(body,status=200){
  return{ok:status>=200&&status<300,status,headers:{get:()=> 'application/json'},json:async()=>body};
}
async function boot({storageData=new Map(),hubHistory=[],serverTime=1000}={}){
  const selectors=[
    '#pairBtn','#codeInput','#sendBtn','#refInput','#suggest','#leaveBtn','#pairPane','#ctlPane',
    '#pairMsg','#linkDot','#toast','#sendMsg','#themeSeg','#trSeg','#pairRetry','#nowText','#nowRef',
    '#recentHistoryCard','#recentHistory','#clearRecentHistory'
  ];
  const elements=new Map(selectors.map(selector=>[selector,element()]));
  let clickHandler=null,eventSource=null;
  const requests=[];
  const localStorage={
    getItem:key=>storageData.has(key)?storageData.get(key):null,
    setItem:(key,value)=>storageData.set(key,String(value)),
    removeItem:key=>storageData.delete(key)
  };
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
    location:{search:'?code=ABCD',hostname:'hub.example'},
    localStorage,
    EventSource:FakeEventSource,
    setTimeout:()=>1,
    clearTimeout:()=>{},
    fetch:async(url,options={})=>{
      requests.push(url);
      if(url==='/api/books')return response({ok:true,books:[]});
      if(url==='/api/session/status')return response({
        ok:true,serverTime,presentationHistory:hubHistory,
        presentation:{ref:'',text:'',translation:'kjv',blank:true,ts:serverTime}
      });
      throw new Error(`Unexpected request ${url} ${options.method||'GET'}`);
    }
  };
  vm.createContext(context);
  vm.runInContext(source,context,{filename:'remote.js'});
  for(let i=0;i<40&&!eventSource;i++)await new Promise(resolve=>setImmediate(resolve));
  await new Promise(resolve=>setImmediate(resolve));
  assert(eventSource,'the paired phone should open its live history stream');
  return{elements,storageData,eventSource,clickHandler,requests};
}

(async()=>{
  const oldHistory=[
    {ref:'John 3:16',translation:'kjv',presentedAt:900},
    {ref:'John 3:17',translation:'kjv',presentedAt:950}
  ];
  const storageData=new Map([
    ['kingdomRemoteCode','ABCD'],
    [HISTORY_KEY,JSON.stringify(oldHistory)]
  ]);
  const phone=await boot({storageData,hubHistory:oldHistory,serverTime:1000});
  assert.equal(phone.elements.get('#recentHistoryCard').hidden,false,'recent history should show when it has entries');
  assert(phone.elements.get('#recentHistory').innerHTML.includes('John 3:16'));

  const clearButton=phone.elements.get('#clearRecentHistory');
  phone.clickHandler({
    preventDefault(){},
    target:{closest:selector=>selector==='#clearRecentHistory'?clearButton:null}
  });
  assert.equal(phone.elements.get('#recentHistoryCard').hidden,false,'the X clears entries without collapsing the phone screen');
  assert(phone.elements.get('#recentHistory').innerHTML.includes('No recently presented verses yet.'),'the history area remains visible with an empty state');
  assert.equal(storageData.has(HISTORY_KEY),false,'clearing removes this phone\'s cached recent list');
  assert.equal(Number(storageData.get(CLEAR_KEY)),1000,'the clear marker persists across reloads');

  phone.eventSource.emit('history',oldHistory);
  assert.equal(phone.elements.get('#recentHistoryCard').hidden,false,'older hub history remains filtered while the screen stays open');
  assert(phone.elements.get('#recentHistory').innerHTML.includes('No recently presented verses yet.'));

  const reloaded=await boot({storageData,hubHistory:oldHistory,serverTime:1100});
  assert.equal(reloaded.elements.get('#recentHistoryCard').hidden,false,'the empty history area remains visible after a phone reload');
  assert(reloaded.elements.get('#recentHistory').innerHTML.includes('No recently presented verses yet.'));
  const nextHistory=[...oldHistory,{ref:'John 3:18',translation:'kjv',presentedAt:1101}];
  reloaded.eventSource.emit('history',nextHistory);
  assert.equal(reloaded.elements.get('#recentHistoryCard').hidden,false,'the screen stays open when a new presentation repopulates history');
  assert(reloaded.elements.get('#recentHistory').innerHTML.includes('John 3:18'));
  assert(!reloaded.elements.get('#recentHistory').innerHTML.includes('John 3:16'),'cleared entries do not return alongside new ones');
  assert.equal(storageData.has(HISTORY_KEY),true,'new entries are cached again on this phone');

  console.log('✓ Phone remote X clears only this phone\'s recent history without collapsing the screen; the clear survives reload and new Scriptures repopulate it.');
})().catch(error=>{console.error(error);process.exitCode=1});
