#!/usr/bin/env node
'use strict';
const assert=require('assert');
const fs=require('fs');
const net=require('net');
const path=require('path');
const {spawn}=require('child_process');
const root=path.join(__dirname,'..');

function freePort(){
  return new Promise((resolve,reject)=>{
    const probe=net.createServer();
    probe.once('error',reject);
    probe.listen(0,'127.0.0.1',()=>{
      const port=probe.address().port;
      probe.close(error=>error?reject(error):resolve(port));
    });
  });
}
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function startServer(port){
  const child=spawn(process.execPath,[path.join(root,'server.js')],{
    cwd:root,
    env:{...process.env,PORT:String(port)},
    stdio:['ignore','ignore','pipe']
  });
  let stderr='';child.stderr.on('data',chunk=>{stderr+=chunk.toString()});
  const base=`http://127.0.0.1:${port}`;
  const deadline=Date.now()+8000;
  while(Date.now()<deadline){
    if(child.exitCode!==null)throw new Error(`Server exited before startup: ${stderr}`);
    try{const response=await fetch(base+'/health');if(response.status===200)return{child,base,stderr:()=>stderr}}catch{}
    await sleep(50);
  }
  child.kill('SIGTERM');
  throw new Error(`Server did not start: ${stderr}`);
}
async function readJson(response){
  const text=await response.text();
  return text?JSON.parse(text):null;
}
async function post(base,pathName,body){
  return fetch(base+pathName,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
}
async function readSseEvent(reader,eventName,timeoutMs=4000){
  const deadline=Date.now()+timeoutMs,decoder=new TextDecoder();let buffer='';
  while(Date.now()<deadline&&!buffer.includes(`event: ${eventName}`)){
    const remaining=deadline-Date.now();
    const result=await new Promise(resolve=>{
      const timer=setTimeout(()=>resolve(null),remaining);
      reader.read().then(value=>{clearTimeout(timer);resolve(value)},()=>{clearTimeout(timer);resolve(null)});
    });
    if(!result||result.done)return null;
    buffer+=decoder.decode(result.value,{stream:true});
  }
  const block=buffer.split(String.fromCharCode(10)+String.fromCharCode(10)).find(value=>value.includes(`event: ${eventName}`));
  const data=block?.split(String.fromCharCode(10)).find(line=>line.startsWith('data:'));
  return data?JSON.parse(data.slice(5).trim()):null;
}

(async()=>{
  const source=fs.readFileSync(path.join(root,'server.js'),'utf8');
  const healthRoute=source.indexOf("if(p==='/health'&&(req.method==='GET'||req.method==='HEAD'))");
  const rateLimit=source.indexOf('if(!rate(req,res))return;');
  const staticFallback=source.indexOf("if(!p.startsWith('/api/'))");
  assert(healthRoute>=0&&healthRoute<rateLimit,'/health must bypass request-rate accounting');
  assert(healthRoute<staticFallback,'/health must be registered before static fallback');

  const port=await freePort(),{child,base}=await startServer(port);
  try{
    console.log('\n--- public health endpoint ---');
    const beforeProbe=await readJson(await fetch(base+'/api/network'));
    assert.equal(beforeProbe.sessionActive,false);
    assert.equal(beforeProbe.listeners,0);
    const get=await fetch(base+'/health');
    const getBody=await readJson(get);
    assert.equal(get.status,200);
    assert.match(get.headers.get('content-type')||'',/application\/json/i);
    assert.deepEqual(Object.keys(getBody).sort(),['status','timestamp']);
    assert.equal(getBody.status,'ok');
    assert.equal(new Date(getBody.timestamp).toISOString(),getBody.timestamp);
    console.log('  PASS unauthenticated GET returns only status and ISO timestamp');

    const head=await fetch(base+'/health',{method:'HEAD'});
    assert.equal(head.status,200);
    assert.match(head.headers.get('content-type')||'',/application\/json/i);
    assert.equal(await head.text(),'');
    assert(Number(head.headers.get('content-length'))>0,'HEAD should report the JSON representation length');
    console.log('  PASS HEAD returns 200 with JSON headers and no body');

    const afterProbe=await readJson(await fetch(base+'/api/network'));
    assert.equal(afterProbe.sessionActive,false);
    assert.equal(afterProbe.listeners,0);
    assert.equal(afterProbe.sessionActive,beforeProbe.sessionActive,'health probes must not start a session');
    assert.equal(afterProbe.listeners,beforeProbe.listeners,'health probes must not add stream listeners');
    const publicState=await fetch(base+'/api/state');
    assert.equal(publicState.status,401,'live presentation state must still require its service code');
    assert.equal(Object.hasOwn(await readJson(publicState),'presentationHistory'),false,'public routes must not expose the code-protected session history');
    console.log('  PASS GET/HEAD health probes do not start a session or add listeners');

    console.log('\n--- mobile presentation history ---');
    const started=await readJson(await post(base,'/api/session/start',{}));
    assert.match(started.code,/^[A-Z0-9]{4,6}$/);
    const code=started.code;
    let status=await readJson(await post(base,'/api/session/status',{code}));
    assert.deepEqual(status.presentationHistory,[]);

    const present=async ref=>{
      const verse=await readJson(await fetch(base+'/api/verse?ref='+encodeURIComponent(ref)));
      assert(verse&&verse.ref,`Could not resolve ${ref}`);
      const response=await post(base,'/api/remote/action',{code,action:{type:'presentation',payload:{
        ref:verse.ref,label:verse.label,text:verse.text,verses:verse.verses,
        book:verse.book,chapter:verse.chapter,verse:verse.verse,verseEnd:verse.verseEnd,
        translation:'kjv',theme:'royal',blank:false
      }}});
      assert.equal(response.status,200,`Could not present ${ref}`);
    };
    await present('John 3:16');
    status=await readJson(await post(base,'/api/session/status',{code}));
    assert.deepEqual(status.presentationHistory.map(item=>item.ref),['John 3:16']);

    /* Theme updates can re-send the current verse but must not create duplicates. */
    await present('John 3:16');
    status=await readJson(await post(base,'/api/session/status',{code}));
    assert.deepEqual(status.presentationHistory.map(item=>item.ref),['John 3:16']);

    await post(base,'/api/remote/action',{code,action:{type:'next'}});
    status=await readJson(await post(base,'/api/session/status',{code}));
    assert.deepEqual(status.presentationHistory.map(item=>item.ref),['John 3:17','John 3:16']);

    const controller=new AbortController();
    const stream=await fetch(`${base}/api/stream?code=${encodeURIComponent(code)}`,{signal:controller.signal});
    assert.equal(stream.status,200);
    const reader=stream.body.getReader();
    const hello=await readSseEvent(reader,'hello');
    assert.deepEqual(hello.presentationHistory.map(item=>item.ref),['John 3:17','John 3:16']);
    await post(base,'/api/remote/action',{code,action:{type:'next'}});
    const liveHistory=await readSseEvent(reader,'history');
    assert.deepEqual(liveHistory.map(item=>item.ref),['John 3:18','John 3:17','John 3:16']);
    controller.abort();

    status=await readJson(await post(base,'/api/session/status',{code}));
    const beforeBlank=status.presentationHistory.length;
    const savedPresentation=status.presentation;
    await post(base,'/api/remote/action',{code,action:{type:'blank',blank:true}});
    status=await readJson(await post(base,'/api/session/status',{code}));
    assert.equal(status.presentation.blank,true,'blanking updates the visible state');
    for(const field of ['ref','label','text','verses','book','chapter','verse','verseEnd','translation','theme','church'])
      assert.deepEqual(status.presentation[field],savedPresentation[field],`blanking retains presentation field ${field}`);
    assert.equal(status.presentationHistory.length,beforeBlank,'blanking must not add a history entry');
    await post(base,'/api/remote/action',{code,action:{type:'blank',blank:false}});
    status=await readJson(await post(base,'/api/session/status',{code}));
    assert.equal(status.presentation.blank,false,'Show screen restores the retained presentation');
    assert.equal(status.presentation.text,savedPresentation.text,'Show screen returns the saved Scripture text');
    assert.equal(status.presentation.ref,savedPresentation.ref,'Show screen returns the saved reference');
    assert.equal(status.presentationHistory.length,beforeBlank,'restoring does not add another history entry');
    assert.equal(Object.hasOwn(await readJson(await fetch(base+'/api/state')),'presentationHistory'),false);
    for(let verse=19;verse<=30;verse++)await present(`John 3:${verse}`);
    status=await readJson(await post(base,'/api/session/status',{code}));
    assert.equal(status.presentationHistory.length,12,'hub history must retain no more than 12 distinct passages');
    assert.equal(status.presentationHistory[0].ref,'John 3:30');
    assert.equal(status.presentationHistory[11].ref,'John 3:19');
    console.log('  PASS authenticated session status returns deduplicated recent verses, caps history at 12, while public state does not');

    const remoteHtml=fs.readFileSync(path.join(root,'public/remote.html'),'utf8');
    const remoteJs=fs.readFileSync(path.join(root,'public/remote.js'),'utf8');
    const appJs=fs.readFileSync(path.join(root,'public/app.js'),'utf8');
    assert(remoteHtml.includes('id="recentHistory"'));
    assert(remoteJs.includes('const HISTORY_LIMIT=12')&&remoteJs.includes('mergeHistory'));
    assert(remoteJs.includes("localStorage.setItem(HISTORY_KEY")&&remoteJs.includes("addEventListener('history'"));
    assert(remoteJs.includes('data-history-index')&&remoteJs.includes('send()'));
    assert(remoteHtml.includes('RECENT SCRIPTURES')&&remoteJs.includes('escapeHtml(item.ref)'));
    assert(appJs.includes('renderPresentationHistory')&&appJs.includes('data-presentation-history'));
    console.log('  PASS mobile remote saves recent verses locally and can resend a selected passage');
  }finally{
    child.kill('SIGTERM');
    await Promise.race([new Promise(resolve=>child.once('exit',resolve)),sleep(1500)]);
    if(child.exitCode===null)child.kill('SIGKILL');
  }
  console.log('✓ Health endpoint and mobile presentation history tests passed.');
})().catch(error=>{console.error(error);process.exitCode=1});
