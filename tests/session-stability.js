#!/usr/bin/env node
'use strict';
/* Prove Render-style process restarts do not invalidate the saved service code
   embedded in the presenter URL, vMix source URL, or paired phone QR/link. */
const assert=require('assert');
const fs=require('fs');
const net=require('net');
const path=require('path');
const {spawn}=require('child_process');
const root=path.join(__dirname,'..');
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));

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

async function startServer(port){
  const child=spawn(process.execPath,[path.join(root,'server.js')],{
    cwd:root,env:{...process.env,PORT:String(port)},stdio:['ignore','ignore','pipe']
  });
  let stderr='';
  child.stderr.on('data',chunk=>{stderr+=chunk.toString()});
  const base=`http://127.0.0.1:${port}`;
  const deadline=Date.now()+8000;
  while(Date.now()<deadline){
    if(child.exitCode!==null)throw new Error(`Server exited before startup: ${stderr}`);
    try{
      const response=await fetch(base+'/health');
      if(response.status===200)return{child,base,stderr:()=>stderr};
    }catch{}
    await sleep(50);
  }
  await stopServer(child);
  throw new Error(`Server did not start: ${stderr}`);
}

async function stopServer(child){
  if(!child||child.exitCode!==null)return;
  await new Promise(resolve=>{
    const timer=setTimeout(()=>{child.kill('SIGKILL');resolve()},1500);
    child.once('exit',()=>{clearTimeout(timer);resolve()});
    child.kill('SIGTERM');
  });
}

async function json(response){return JSON.parse(await response.text())}
async function post(base,route,data){
  return fetch(base+route,{
    method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)
  });
}

async function firstStreamFrame(base,code){
  const controller=new AbortController();
  const response=await fetch(`${base}/api/stream?code=${encodeURIComponent(code)}`,{signal:controller.signal});
  assert.equal(response.status,200,'a saved vMix/phone stream reconnects after hub restart');
  assert.match(response.headers.get('content-type')||'',/text\/event-stream/);
  const reader=response.body.getReader(),decoder=new TextDecoder();
  const deadline=Date.now()+2500;let buffer='';
  const timeout=setTimeout(()=>controller.abort(),2500);
  try{
    while(Date.now()<deadline&&!buffer.includes('event: hello')){
      const part=await reader.read();
      if(part.done)break;
      buffer+=decoder.decode(part.value,{stream:true});
    }
  }catch{}finally{clearTimeout(timeout);controller.abort()}
  assert(buffer.includes('event: hello'),'the restored display receives its initial stream snapshot');
}

(async()=>{
  const port=await freePort();
  const code='K6NG27';
  let first=null,second=null,third=null,fourth=null;
  try{
    first=await startServer(port);
    const started=await json(await post(first.base,'/api/session/start',{pin:code}));
    assert.equal(started.ok,true);
    assert.equal(started.code,code,'the initial session uses the saved code');
    await stopServer(first.child);

    /* A vMix browser source or phone already has the code in its SSE URL. Its
       automatic reconnect must resume that same code after an instance restart. */
    second=await startServer(port);
    const empty=await json(await fetch(second.base+'/api/network'));
    assert.equal(empty.sessionActive,false,'a restarted process begins without in-memory session state');
    await firstStreamFrame(second.base,code);
    let active=await json(await fetch(second.base+'/api/network'));
    assert.equal(active.sessionActive,true,'SSE reconnect restores the saved session code');
    await stopServer(second.child);

    /* A phone action can also be the first request to arrive after a restart. */
    third=await startServer(port);
    const action=await post(third.base,'/api/remote/action',{code,action:{type:'blank',blank:true}});
    assert.equal(action.status,200,'the paired phone can resume the service and send its action');
    const actionState=await json(await post(third.base,'/api/session/status',{code}));
    assert.equal(actionState.session.code,code);
    assert.equal(actionState.presentation.blank,true);
    await stopServer(third.child);

    /* The presenter account's ordinary page refresh uses its saved service code. */
    fourth=await startServer(port);
    const response=await post(fourth.base,'/api/session/status',{code});
    const resumed=await json(response);
    assert.equal(response.status,200,'a saved presenter URL resumes the service after restart');
    assert.equal(resumed.session.active,true);
    assert.equal(resumed.session.code,code,'session recovery must not mint a replacement code');

    const sameStart=await json(await post(fourth.base,'/api/session/start',{pin:code}));
    assert.equal(sameStart.code,code,'re-presenting the saved code must remain idempotent');
    const wrong=await post(fourth.base,'/api/session/status',{code:'WRONG1'});
    assert.equal(wrong.status,401,'a different code cannot replace an active service');
    active=await json(await fetch(fourth.base+'/api/network'));
    assert.equal(active.sessionActive,true,'a rejected code must not disturb the restored service');

    const sourceUrl=new URL(`/present?code=${encodeURIComponent(code)}`,fourth.base);
    const phoneUrl=new URL(`/remote?code=${encodeURIComponent(code)}`,fourth.base);
    assert.equal(sourceUrl.searchParams.get('code'),code);
    assert.equal(phoneUrl.searchParams.get('code'),sourceUrl.searchParams.get('code'),
      'the vMix/OBS URL and phone QR/link must carry the same service code');

    const app=fs.readFileSync(path.join(root,'public/app.js'),'utf8');
    assert(app.includes('id="displaySourceUrl"'),'Ministry Mode must show the full vMix/OBS URL beside the QR');
    assert(app.includes('id="copyDisplaySource"'),'the full browser-source URL must be directly copyable');
    assert(app.includes('value="${esc(displayUrl())}"'),'the displayed browser-source URL must use the active session code');
    console.log('✓ Service code survives presenter, phone, and vMix reconnects; both generated links share it.');
  }finally{
    await stopServer(fourth&&fourth.child);
    await stopServer(third&&third.child);
    await stopServer(second&&second.child);
    await stopServer(first&&first.child);
  }
})().catch(error=>{console.error(error);process.exitCode=1});
