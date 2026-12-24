'use strict';
const assert=require('node:assert/strict');
const {spawn}=require('node:child_process');
const crypto=require('node:crypto');
const fs=require('node:fs');
const http=require('node:http');
const net=require('node:net');
const os=require('node:os');
const path=require('node:path');
const root=path.join(__dirname,'..');
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'kb-supabase-store-'));
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function freePort(){const server=net.createServer();await new Promise((resolve,reject)=>server.once('error',reject).listen(0,'127.0.0.1',resolve));const port=server.address().port;await new Promise(resolve=>server.close(resolve));return port}
async function listen(server){await new Promise((resolve,reject)=>server.once('error',reject).listen(0,'127.0.0.1',resolve));return server.address().port}
function json(res,status,data){res.writeHead(status,{'content-type':'application/json'});res.end(JSON.stringify(data))}
async function readJson(req){const chunks=[];for await(const chunk of req)chunks.push(chunk);return JSON.parse(Buffer.concat(chunks).toString('utf8')||'{}')}
let child=null,childOutput='',restServer=null,restState=null,entitlements=[];
async function startService({port,storePath}){
  childOutput='';const servicePort=port||await freePort();
  child=spawn(process.execPath,[path.join(root,'server.js')],{cwd:root,stdio:['ignore','pipe','pipe'],env:{...process.env,NODE_ENV:'test',PORT:String(servicePort),PREMIUM_STORE_PATH:storePath,ADMIN_EMAIL:'owner@example.invalid',ADMIN_PASSWORD:'test-admin-password',SUPABASE_URL:'http://127.0.0.1:'+restServer.address().port,SUPABASE_ANON_KEY:'test-publishable-key',SUPABASE_SERVICE_ROLE_KEY:'test-service-role-secret',SUPABASE_GOOGLE_ENABLED:'false',ANALYTICS_ENABLED:'false'}});
  child.stdout.on('data',chunk=>childOutput+=chunk.toString());child.stderr.on('data',chunk=>childOutput+=chunk.toString());
  const base='http://127.0.0.1:'+servicePort;let healthy=false;
  for(let attempt=0;attempt<100;attempt++){
    if(child.exitCode!==null)throw Error('Render service exited early: '+childOutput);
    try{if((await fetch(base+'/health')).ok){healthy=true;break}}catch{}
    await wait(50);
  }
  assert(healthy,'Render service starts for the isolated store test');
  return{base,storePath};
}
async function stopService(){
  if(!child||child.exitCode!==null){child=null;return}
  const current=child;await new Promise(resolve=>{const timer=setTimeout(()=>current.kill('SIGKILL'),2000);current.once('exit',()=>{clearTimeout(timer);resolve()});current.kill('SIGTERM')});child=null;
}
async function post(base,route,payload){const response=await fetch(base+route,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(payload)});return{response,data:await response.json().catch(()=>({}))}}
function account(id,email,{authId=''}={}){const now=Date.now();return{id,email,name:email.split('@')[0],passwordHash:'legacy-scrypt-hash',passwordSet:true,role:'user',referralCode:'KB'+id.toUpperCase().slice(-8),referredBy:'',referralRewarded:false,trialStartedAt:now,trialEndsAt:now+30*86400000,subscription:null,wallet:{balance:0,ledger:[]},ai:{month:'',used:0},...(authId?{supabaseUserId:authId,authProvider:'supabase'}:{}),createdAt:new Date(now).toISOString()}}
async function run(){
  const apiCalls=[];
  restServer=http.createServer(async(req,res)=>{
    const url=new URL(req.url,'http://rest.test');apiCalls.push({method:req.method,path:url.pathname,apiKey:req.headers.apikey,authorization:req.headers.authorization,prefer:req.headers.prefer});
    if(req.headers.apikey!=='test-service-role-secret'||req.headers.authorization!=='Bearer test-service-role-secret')return json(res,401,{message:'service-role auth required'});
    if(url.pathname==='/rest/v1/kingdom_bible_server_state'&&req.method==='GET')return json(res,200,restState?[restState]:[]);
    if(url.pathname==='/rest/v1/kingdom_bible_server_state'&&req.method==='POST'){
      const row=await readJson(req);restState={...row,updated_at:new Date().toISOString()};return json(res,201,[]);
    }
    if(url.pathname==='/rest/v1/account_entitlements'&&req.method==='POST'){
      const rows=await readJson(req);entitlements=Array.isArray(rows)?rows:[rows];return json(res,201,[]);
    }
    return json(res,404,{message:'not found'});
  });
  await listen(restServer);
  const linkedAuthId='11111111-1111-4111-8111-111111111111';
  const storeOne=path.join(temp,'render-store-one.json'),bootstrapData={users:[account('usr_legacy01','legacy@example.invalid'),account('usr_linked01','linked@example.invalid',{authId:linkedAuthId})],transactions:[],withdrawals:[],audit:[],notifications:[],passwordResets:[],sessions:[],analytics:{daily:{}}};
  fs.writeFileSync(storeOne,JSON.stringify(bootstrapData));
  try{
    const first=await startService({storePath:storeOne});
    const config=await(await fetch(first.base+'/api/premium/config')).json();
    assert.equal(config.ok,true,'API requests wait for premium-store startup migration to finish');
    assert.equal(restState?.store?._supabaseStore?.version,'premium-store-v1','the Render file snapshot bootstraps into the private Supabase row');
    assert.equal(restState.store.users.length,2,'all existing Render accounts are preserved in the private snapshot');
    assert.equal(restState.store.users.find(user=>user.email==='legacy@example.invalid').passwordHash,'legacy-scrypt-hash','the server-only snapshot retains legacy password hashes without browser exposure');
    assert.equal(entitlements.length,1,'only verified Supabase-linked Render identities receive entitlement mirror rows');
    assert.equal(entitlements[0].user_id,linkedAuthId);
    assert.equal(entitlements[0].legacy_account_id,'usr_linked01');
    assert(apiCalls.every(call=>call.apiKey==='test-service-role-secret'&&call.authorization==='Bearer test-service-role-secret'),'server-state and entitlement REST calls use only the server-role credential');
    const runtime=await(await fetch(first.base+'/runtime-config.js')).text();
    assert.doesNotThrow(()=>new Function(runtime),'the dynamically served browser runtime config must be valid JavaScript');
    assert(!runtime.includes('test-service-role-secret'),'the browser runtime config never contains the service-role key');
    assert(!JSON.stringify(config).includes('test-service-role-secret'),'the account API config never contains the service-role key');

    const created=await post(first.base,'/api/auth/register',{email:'new-member@example.invalid',password:'member-test-password',name:'New Member'});
    assert.equal(created.response.status,201,created.data.error||'test member registration succeeds after startup');
    for(let attempt=0;attempt<60&&!restState.store.users.some(user=>user.email==='new-member@example.invalid');attempt++)await wait(25);
    assert(restState.store.users.some(user=>user.email==='new-member@example.invalid'),'later Render account writes are mirrored to the Supabase server-state row');
    await stopService();

    const preserved=JSON.stringify(restState),storeTwo=path.join(temp,'render-store-conflict.json');
    fs.writeFileSync(storeTwo,JSON.stringify({users:[account('usr_conflict01','conflict@example.invalid')],transactions:[],withdrawals:[],audit:[],notifications:[],passwordResets:[],sessions:[],analytics:{daily:{}}}));
    const second=await startService({storePath:storeTwo});
    const secondConfig=await(await fetch(second.base+'/api/premium/config')).json();
    assert.equal(secondConfig.ok,true,'Render continues serving premium configuration while a conflicting store remains local');
    assert.match(childOutput,/unmarked account data|unmarked Render disk/i,'the operator receives an explicit conflict warning rather than an automatic source choice');
    assert.equal(JSON.stringify(restState),preserved,'conflicting unmarked Render data never overwrites the marked Supabase canonical row');
    const localUser=await post(second.base,'/api/auth/register',{email:'local-only@example.invalid',password:'another-test-password'});
    assert.equal(localUser.response.status,201,'the persistent Render file remains available after the safe cutover refusal');
    assert.equal(JSON.parse(fs.readFileSync(storeTwo,'utf8'))._supabaseStore?.version,undefined,'local writes during a cutover conflict must not mark themselves canonical');
    await stopService();
    const third=await startService({storePath:storeTwo});
    const thirdConfig=await(await fetch(third.base+'/api/premium/config')).json();
    assert.equal(thirdConfig.ok,true,'the existing Render store remains serviceable after a restart during conflict resolution');
    assert.match(childOutput,/unmarked account data|unmarked Render disk/i,'restarting after local conflict writes continues to refuse automatic source selection');
    assert.equal(JSON.stringify(restState),preserved,'a later Render restart still cannot overwrite the established Supabase snapshot');
    await stopService();

    const queuedUpdate={id:'email_keep01',subject:'A new feature',message:'A short announcement.',scheduledAt:'2026-04-05T08:00:00.000Z',status:'scheduled',createdAt:new Date().toISOString()};
    restState={store_id:'production',store:{users:[],transactions:[],withdrawals:[],audit:[],notifications:[],passwordResets:[],sessions:[],emailAnnouncements:[],analytics:{daily:{}}},updated_at:new Date().toISOString()};
    const announcementsOnlyPath=path.join(temp,'render-store-announcements-only.json');
    fs.writeFileSync(announcementsOnlyPath,JSON.stringify({users:[],transactions:[],withdrawals:[],audit:[],notifications:[],passwordResets:[],sessions:[],emailAnnouncements:[queuedUpdate],analytics:{daily:{}}}));
    const announcementService=await startService({storePath:announcementsOnlyPath});
    await(await fetch(announcementService.base+'/api/premium/config')).json();
    assert.equal(restState.store.emailAnnouncements[0]?.id,queuedUpdate.id,'a pending product campaign counts as data during an otherwise-empty Supabase bootstrap');
    await stopService();
    console.log('✓ Supabase server-role bootstrap, linked-entitlement mirroring, queued campaign writes, key isolation, and conflict fail-safe');
  }finally{
    await stopService();
    if(restServer)await new Promise(resolve=>restServer.close(resolve));
    fs.rmSync(temp,{recursive:true,force:true});
  }
}
run().catch(error=>{console.error(error.stack||error);process.exitCode=1});
