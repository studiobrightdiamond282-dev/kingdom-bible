#!/usr/bin/env node
'use strict';
/* Exercises the authenticated AI route against a local mock provider only.
   No provider key or live AI request is used by this test. */
const assert=require('node:assert/strict');
const {spawn}=require('node:child_process');
const fs=require('node:fs');
const http=require('node:http');
const net=require('node:net');
const os=require('node:os');
const path=require('node:path');
const root=path.join(__dirname,'..');
const mockKey='study-api-test-key';
const store=path.join(os.tmpdir(),`kingdom-bible-study-api-${process.pid}.json`);
let providerRequests=[];
let queuedResponses=[];
let provider;
let app;
let appPort;
let serverLogs='';

function listen(server,port=0){return new Promise((resolve,reject)=>{server.once('error',reject);server.listen(port,'127.0.0.1',()=>resolve(server.address().port))})}
function close(server){return new Promise(resolve=>{if(!server||!server.listening)return resolve();server.close(()=>resolve())})}
async function freePort(){const socket=net.createServer();const port=await listen(socket);await close(socket);return port}
function providerReply(status=200,content='Judas Iscariot betrayed Jesus.'){
  const data=status===200
    ?{choices:[{message:{content}}]}
    :{error:{message:status===401?'mock provider authentication failed':'mock provider temporarily unavailable'}};
  return{status,data};
}
async function readJson(request){const chunks=[];for await(const chunk of request)chunks.push(chunk);return JSON.parse(Buffer.concat(chunks).toString('utf8')||'{}')}
async function request(pathname,{method='GET',body,cookie=''}={}){
  const headers={};
  if(body!==undefined)headers['content-type']='application/json';
  if(cookie)headers.cookie=cookie;
  const response=await fetch(`http://127.0.0.1:${appPort}${pathname}`,{method,headers,body:body===undefined?undefined:JSON.stringify(body)});
  return{status:response.status,body:await response.json().catch(()=>({})),headers:response.headers};
}
async function waitReady(){
  for(let i=0;i<100;i++){
    if(app.exitCode!==null)throw Error(`study API server exited early (${app.exitCode})`);
    try{const response=await fetch(`http://127.0.0.1:${appPort}/health`);if(response.ok)return}catch{}
    await new Promise(resolve=>setTimeout(resolve,50));
  }
  throw Error('study API test server did not start');
}
async function stopApp(){
  if(!app||app.exitCode!==null)return;
  await new Promise(resolve=>{app.once('exit',resolve);app.kill('SIGTERM')});
}

(async()=>{
  try{
    provider=http.createServer(async(req,res)=>{
      const body=await readJson(req);
      providerRequests.push({method:req.method,url:req.url,authorization:req.headers.authorization,body});
      const result=queuedResponses.length?queuedResponses.shift():providerReply();
      res.writeHead(result.status,{'content-type':'application/json'});
      res.end(JSON.stringify(result.data));
    });
    const providerPort=await listen(provider);
    appPort=await freePort();
    app=spawn(process.execPath,['server.js'],{
      cwd:root,
      env:{...process.env,NODE_ENV:'test',PORT:String(appPort),ADMIN_PASSWORD:'study-test-admin',PREMIUM_STORE_PATH:store,
        AI_API_KEY:mockKey,AI_API_URL:`http://127.0.0.1:${providerPort}/v1/chat/completions`,AI_MODEL:'study-test-model',
        PAYSTACK_PUBLIC_KEY:'',PAYSTACK_SECRET_KEY:'',EMAIL_API_KEY:'',EMAIL_FROM:''},
      stdio:['ignore','pipe','pipe'],
    });
    app.stdout.on('data',chunk=>{serverLogs+=chunk.toString()});
    app.stderr.on('data',chunk=>{serverLogs+=chunk.toString()});
    await waitReady();

    const config=await request('/api/premium/config');
    assert.equal(config.status,200);
    assert.equal(config.body.aiReady,true,'server reports whether a provider key is configured');
    assert(!JSON.stringify(config.body).includes(mockKey),'the private provider key is never returned to the browser');

    const unauthorized=await request('/api/ai/ask',{method:'POST',body:{question:'WHO BETRAYED JESUS'}});
    assert.equal(unauthorized.status,401,'AI questions require a signed-in session');
    assert.equal(providerRequests.length,0,'unauthenticated requests never reach the provider');

    const registration=await request('/api/auth/register',{method:'POST',body:{email:`study-${process.pid}@example.test`,password:'study-test-password',name:'Study Reader'}});
    assert.equal(registration.status,201,registration.body.error);
    const rawCookies=registration.headers.getSetCookie?registration.headers.getSetCookie():[registration.headers.get('set-cookie')];
    const cookie=String(rawCookies[0]||'').split(';')[0];
    assert.match(cookie,/^kb_session=/,'registration creates an authenticated session');

    const first=await request('/api/ai/ask',{method:'POST',cookie,body:{question:'WHO BETRAYED JESUS',translation:'kjv'}});
    assert.equal(first.status,200,first.body.error);
    assert.equal(first.body.remaining,24,'a successful trial answer consumes one monthly AI question');
    assert.equal(first.body.answer,'Judas Iscariot betrayed Jesus.');
    assert(providerRequests[0].authorization===`Bearer ${mockKey}`,'the provider key is applied only by the server');
    assert.equal(providerRequests[0].body.model,'study-test-model');
    const userPrompt=providerRequests[0].body.messages.find(message=>message.role==='user')?.content||'';
    assert(userPrompt.includes('[Matthew 10:4 · KJV]'),'natural-language questions receive local Scripture retrieval context');
    assert(userPrompt.includes('Judas Iscariot, who also betrayed him.'),'the exact Bible text identifying Judas is given to the provider');
    assert(first.body.references.includes('Matthew 10:4'),'the response includes references retrieved from the local Bible corpus');

    queuedResponses.push(providerReply(401));
    const providerFailure=await request('/api/ai/ask',{method:'POST',cookie,body:{question:'Explain John 3:16',translation:'kjv'}});
    assert.equal(providerFailure.status,502,'provider errors are reported as a controlled API failure');
    assert.match(providerFailure.body.error,/HTTP 401/);
    assert.equal(providerRequests.length,2,'non-retryable provider authentication errors are not retried');

    queuedResponses.push(providerReply(503),providerReply(200,'A careful answer grounded in John 3:16.'));
    const retried=await request('/api/ai/ask',{method:'POST',cookie,body:{question:'Explain John 3:16',translation:'kjv'}});
    assert.equal(retried.status,200,retried.body.error);
    assert.equal(retried.body.remaining,23,'a successful retry is charged once');
    assert.equal(providerRequests.length,4,'a transient 503 gets exactly one retry');

    for(let i=0;i<23;i++){
      const success=await request('/api/ai/ask',{method:'POST',cookie,body:{question:'Explain John 3:16',translation:'kjv'}});
      assert.equal(success.status,200,`trial answer ${i+3} succeeds: ${success.body.error||''}`);
      if(i===22)assert.equal(success.body.remaining,0,'the last available trial answer uses the allowance exactly');
    }
    const callsAtQuota=providerRequests.length;
    const exhausted=await request('/api/ai/ask',{method:'POST',cookie,body:{question:'WHO BETRAYED JESUS',translation:'kjv'}});
    assert.equal(exhausted.status,402,'the monthly allowance is enforced before making another provider call');
    assert.equal(providerRequests.length,callsAtQuota,'quota failures do not reach the provider');

    console.log('✓ Authenticated AI route grounds natural questions in Scripture, retries transient failures, and enforces quota without live provider access');
  }catch(error){
    console.error(error.stack||error);
    if(typeof serverLogs==='string'&&serverLogs)console.error(serverLogs);
    process.exitCode=1;
  }finally{
    await stopApp();
    await close(provider);
    try{fs.unlinkSync(store)}catch{}
  }
})();
