#!/usr/bin/env node
'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const source=fs.readFileSync(path.join(__dirname,'../public/remote.js'),'utf8');

function element(){return{value:'',textContent:'',innerHTML:'',className:'',hidden:false,disabled:false,children:[],classList:{toggle(){}},onclick:null,oninput:null,onkeydown:null}}
async function run({selected='kjv',verse,action={status:200,body:{ok:true}}}){
  const selectors=['#pairBtn','#codeInput','#sendBtn','#refInput','#suggest','#leaveBtn','#pairPane','#ctlPane','#pairMsg','#linkDot','#toast','#sendMsg','#themeSeg','#trSeg','#pairRetry'];
  const elements=new Map(selectors.map(selector=>[selector,element()]));
  let clickHandler=null,actionPayload=null;
  const requests=[];
  const response=(body,status=200)=>({ok:status>=200&&status<300,status,headers:{get:()=> 'application/json'},json:async()=>body});
  const context={
    document:{querySelector:selector=>elements.get(selector)||null,addEventListener:(name,handler)=>{if(name==='click')clickHandler=handler}},
    location:{search:'',hostname:'hub.example'},localStorage:{getItem:()=>null,setItem:()=>{},removeItem:()=>{}},
    setTimeout:callback=>{callback();return 1},clearTimeout:()=>{},
    fetch:async(url,options={})=>{
      requests.push(url);
      if(url==='/api/books')return response({ok:true,books:[]});
      if(String(url).startsWith('/api/verse?'))return response(verse);
      if(url==='/api/remote/action'){
        actionPayload=JSON.parse(options.body).action.payload;
        return response(action.body,action.status);
      }
      throw new Error(`Unexpected request ${url}`);
    }
  };
  vm.createContext(context);vm.runInContext(source,context,{filename:'remote.js'});
  for(let i=0;i<20&&!requests.includes('/api/books');i++)await new Promise(resolve=>setImmediate(resolve));
  await new Promise(resolve=>setImmediate(resolve));
  if(selected!=='kjv'){
    clickHandler({target:{closest:selector=>selector==='#trSeg [data-tr]'?{dataset:{tr:selected}}:null}});
  }
  elements.get('#refInput').value='John 3:16';
  await elements.get('#sendBtn').onclick();
  return{elements,requests,actionPayload};
}

(async()=>{
  const mismatched=await run({
    selected:'gnv',verse:{ok:true,translation:'kjv',ref:'John 3:16',label:'John 3',text:'KJV text',verses:[],book:42,chapter:3,verse:16,verseEnd:16}
  });
  assert(mismatched.elements.get('#sendMsg').textContent.includes('The hub returned KJV instead of GNV. No verse was sent.'),
    'the remote explains the returned and requested editions and refuses the mismatch');
  assert(!mismatched.requests.includes('/api/remote/action'),'a mismatched API response is never pushed');

  const rejected=await run({
    selected:'bsb',verse:{ok:true,translation:'bsb',ref:'John 3:16',label:'John 3',text:'BSB text',verses:[],book:42,chapter:3,verse:16,verseEnd:16},
    action:{status:400,body:{ok:false,error:'Presentation text does not match the selected Bible translation'}}
  });
  assert(rejected.elements.get('#sendMsg').textContent.includes('does not match the selected Bible translation'),
    'a hub-side edition/content rejection is shown beside the reference input');
  assert(!rejected.elements.get('#toast').textContent.includes('Sent to screen'),
    'a rejected remote action is never announced as successful');

  const accepted=await run({
    selected:'ylt',verse:{ok:true,translation:'ylt',ref:'John 3:16',label:'John 3',text:'YLT text',verses:[],book:42,chapter:3,verse:16,verseEnd:16}
  });
  assert.strictEqual(accepted.actionPayload.translation,'ylt','a matching response is sent with the selected YLT label');
  assert.strictEqual(accepted.actionPayload.text,'YLT text','the selected translation text is preserved in the remote payload');
  assert.strictEqual(accepted.elements.get('#sendMsg').textContent,'Sent to screen','the phone confirms a hub-accepted edition');

  console.log('✓ Phone remote checks edition identity, surfaces hub mismatch errors, and only confirms accepted matching text');
})().catch(error=>{console.error(error);process.exitCode=1});
