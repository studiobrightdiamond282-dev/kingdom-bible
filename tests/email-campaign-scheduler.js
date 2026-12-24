'use strict';
const assert=require('node:assert/strict');
const {spawn}=require('node:child_process');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const http=require('node:http');

function listen(server){return new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',()=>resolve(server.address().port))})}
function close(server){return new Promise(resolve=>server.close(()=>resolve()))}
function delay(ms){return new Promise(resolve=>setTimeout(resolve,ms))}
async function freePort(){const server=http.createServer();const port=await listen(server);await close(server);return port}
function readBody(request){return new Promise((resolve,reject)=>{const chunks=[];request.on('data',chunk=>chunks.push(chunk));request.on('end',()=>resolve(Buffer.concat(chunks).toString('utf8')));request.on('error',reject)})}
function json(response,status,value){response.writeHead(status,{'content-type':'application/json'});response.end(JSON.stringify(value))}
async function waitForHealth(base,child){for(let i=0;i<100;i++){if(child.exitCode!==null)throw Error('account server exited before starting');try{const response=await fetch(base+'/health');if(response.ok)return}catch{}await delay(30)}throw Error('account server did not start')}
async function request(base,pathname,{method='GET',headers={},body}={}){
  const response=await fetch(base+pathname,{method,headers:{...(body!==undefined?{'content-type':'application/json'}:{}),...headers},body:body===undefined?undefined:typeof body==='string'?body:JSON.stringify(body)});
  const data=await response.json().catch(()=>({}));
  const cookie=(response.headers.getSetCookie?.()[0]||response.headers.get('set-cookie')||'').match(/kb_session=[^;]+/)?.[0]||'';
  return{response,data,cookie};
}

(async()=>{
  const sent=[],claims=new Map(),unsubscribeCalls=[],unsubscribeTokens=new Set(['a'.repeat(64),'b'.repeat(64)]);
  let revokeProductAfterSnapshot=false;
  const recipient={user_id:'00000000-0000-4000-8000-000000000001',email:'reader@example.test',display_name:'Reader',email_preferences:{
    celebrationOptIn:true,productUpdatesOptIn:true,birthdayMonth:4,birthdayDay:5,timeZone:'Africa/Lagos',
    celebrationUnsubscribeToken:'a'.repeat(64),productUpdatesUnsubscribeToken:'b'.repeat(64)
  }};
  const supabaseServer=http.createServer(async(req,res)=>{
    const url=new URL(req.url,'http://mock');
    if(req.method==='GET'&&url.pathname==='/rest/v1/kingdom_bible_server_state')return json(res,200,[]);
    if(req.method==='POST'&&url.pathname==='/rest/v1/kingdom_bible_server_state')return json(res,201,{});
    if(req.method==='POST'&&url.pathname==='/rest/v1/rpc/kb_email_campaign_recipients'){
      const snapshot=JSON.parse(JSON.stringify(recipient));
      if(revokeProductAfterSnapshot){recipient.email_preferences.productUpdatesOptIn=false;revokeProductAfterSnapshot=false;}
      return json(res,200,[snapshot]);
    }
    if(req.method==='POST'&&url.pathname==='/rest/v1/rpc/kb_product_update_campaign_status'){
      const body=JSON.parse(await readBody(req)),key=recipient.user_id+'|'+body.p_campaign_key,status=claims.get(key),optedIn=recipient.email_preferences.productUpdatesOptIn===true;
      return json(res,200,{pending:!optedIn||status==='sent'?0:1,sent:status==='sent'?1:0,failed:0});
    }
    if(req.method==='POST'&&url.pathname==='/rest/v1/rpc/kb_claim_email_campaign_v2'){
      const body=JSON.parse(await readBody(req)),key=body.p_user_id+'|'+body.p_campaign_key;
      const optIn=body.p_category==='celebration'?recipient.email_preferences.celebrationOptIn:recipient.email_preferences.productUpdatesOptIn;
      const currentToken=body.p_category==='celebration'?recipient.email_preferences.celebrationUnsubscribeToken:recipient.email_preferences.productUpdatesUnsubscribeToken;
      if(optIn!==true||currentToken!==body.p_unsubscribe_token)return json(res,200,false);
      if(claims.get(key)==='sent')return json(res,200,false);
      claims.set(key,'processing');return json(res,200,true);
    }
    if(req.method==='POST'&&url.pathname==='/rest/v1/rpc/kb_complete_email_campaign'){
      const body=JSON.parse(await readBody(req));claims.set(body.p_user_id+'|'+body.p_campaign_key,'sent');return json(res,200,true);
    }
    if(req.method==='POST'&&url.pathname==='/rest/v1/rpc/kb_fail_email_campaign'){
      const body=JSON.parse(await readBody(req));claims.set(body.p_user_id+'|'+body.p_campaign_key,'failed');return json(res,200,true);
    }
    if(req.method==='POST'&&url.pathname==='/rest/v1/rpc/kb_unsubscribe_email'){
      const body=JSON.parse(await readBody(req));unsubscribeCalls.push(body.p_token);return json(res,200,unsubscribeTokens.has(body.p_token)?'celebration':null);
    }
    if(url.pathname==='/rest/v1/account_entitlements')return json(res,201,{});
    return json(res,404,{message:'unhandled mock request',path:url.pathname});
  });
  const mailServer=http.createServer(async(req,res)=>{
    const raw=await readBody(req);
    if(req.method!=='POST'||req.url!=='/emails'||req.headers.authorization!=='Bearer test-email-key')return json(res,401,{message:'bad mail request'});
    try{sent.push({message:JSON.parse(raw),idempotencyKey:req.headers['idempotency-key']||''})}catch{return json(res,400,{message:'invalid json'})}
    return json(res,200,{id:'test-'+sent.length});
  });
  const supabasePort=await listen(supabaseServer),mailPort=await listen(mailServer),serverPort=await freePort(),tempDir=fs.mkdtempSync(path.join(os.tmpdir(),'kb-email-campaign-'));
  const storePath=path.join(tempDir,'premium-store.json');
  const child=spawn(process.execPath,['server.js'],{cwd:path.join(__dirname,'..'),stdio:['ignore','pipe','pipe'],env:{
    ...process.env,NODE_ENV:'test',PORT:String(serverPort),ADMIN_EMAIL:'admin@example.com',ADMIN_PASSWORD:'test-admin-password',
    SUPABASE_URL:'http://127.0.0.1:'+supabasePort,SUPABASE_ANON_KEY:'test-publishable-key',SUPABASE_SERVICE_ROLE_KEY:'test-service-role-key',
    PREMIUM_STORE_PATH:storePath,ANALYTICS_ENABLED:'false',EMAIL_API_KEY:'test-email-key',EMAIL_FROM:'KINGDOM BIBLE <mail@example.test>',
    EMAIL_API_URL:'http://127.0.0.1:'+mailPort+'/emails',EMAIL_CAMPAIGNS_ENABLED:'true',KB_EMAIL_CAMPAIGN_NOW:'2026-04-05T08:00:00.000Z'
  }});
  let logs='';child.stdout.on('data',chunk=>logs+=chunk);child.stderr.on('data',chunk=>logs+=chunk);
  const base='http://127.0.0.1:'+serverPort;
  try{
    await waitForHealth(base,child);
    const unauthorized=await request(base,'/api/internal/email-campaigns/run',{method:'POST',body:{}});
    assert.equal(unauthorized.response.status,401,'the campaign worker rejects public calls without the service-role credential');
    const first=await request(base,'/api/internal/email-campaigns/run',{method:'POST',headers:{authorization:'Bearer test-service-role-key'},body:{}});
    assert.equal(first.response.status,200,first.data.error||'the authorized scheduler run should complete');
    assert.equal(first.data.celebrations.sent,2,'birthday and Easter are delivered on their local celebration date');
    assert.equal(sent.length,2);
    assert(sent.every(item=>item.message.from.includes('KINGDOM BIBLE')));
    assert(sent.some(item=>item.message.subject==='A birthday blessing from KINGDOM BIBLE'));
    assert(sent.some(item=>item.message.subject==='Easter greetings from KINGDOM BIBLE'));
    assert(sent.every(item=>item.message.headers['List-Unsubscribe-Post']==='List-Unsubscribe=One-Click'));
    assert(sent.every(item=>item.message.headers['List-Unsubscribe'].includes('/api/email/unsubscribe?token=')));
    assert(sent.every(item=>/^kb-campaign-[a-f0-9]{40}$/.test(item.idempotencyKey)));

    const repeated=await request(base,'/api/internal/email-campaigns/run',{method:'POST',headers:{authorization:'Bearer test-service-role-key'},body:{}});
    assert.equal(repeated.data.celebrations.sent,0,'the database campaign claim prevents duplicate sends');
    assert.equal(sent.length,2);

    const listPage=await fetch(base+'/api/email/unsubscribe?token='+('a'.repeat(64)));
    assert.equal(listPage.status,200);
    const unsubscribeLanding=await listPage.text();
    assert.match(unsubscribeLanding,/Viewing this page will not unsubscribe you/);
    assert(!/<script\b/i.test(unsubscribeLanding),'the landing page never auto-submits an unsubscribe when link scanners open it');
    assert.equal(unsubscribeCalls.length,0,'a link-scanner GET must not mutate account preferences');
    const unsubscribed=await request(base,'/api/email/unsubscribe?token='+('a'.repeat(64)),{method:'POST',body:'List-Unsubscribe=One-Click',headers:{'content-type':'application/x-www-form-urlencoded'}});
    assert.equal(unsubscribed.response.status,200);
    assert.equal(unsubscribed.data.unsubscribed,true,'one-click unsubscribe updates the matching category');
    assert.equal(unsubscribeCalls.length,1,'only the explicit one-click POST reaches the unsubscribe RPC');

    const privateQueue=await request(base,'/api/admin/email-updates');
    assert([401,403].includes(privateQueue.response.status),'the product-update queue stays private without an administrator session');
    const adminLogin=await request(base,'/api/auth/login',{method:'POST',body:{email:'admin@example.com',password:'test-admin-password'}});
    assert.equal(adminLogin.response.status,200,adminLogin.data.error||'admin needs access to schedule a product update');
    const queue=await request(base,'/api/admin/email-updates',{headers:{cookie:adminLogin.cookie}});
    assert.equal(queue.response.status,200);
    assert.equal(queue.data.deliveryEnabled,true,'the admin portal can show the campaign delivery feature flag without exposing credentials');
    const scheduled=await request(base,'/api/admin/email-updates',{method:'POST',headers:{cookie:adminLogin.cookie},body:{subject:'A new Bible study feature',message:'Explore our new study tools.',scheduledAt:'2026-04-05T08:00:00.000Z'}});
    assert.equal(scheduled.response.status,202,scheduled.data.error||'admin can schedule a product update');
    const updateRun=await request(base,'/api/internal/email-campaigns/run',{method:'POST',headers:{authorization:'Bearer test-service-role-key'},body:{}});
    assert.equal(updateRun.response.status,200);
    assert.equal(updateRun.data.productUpdates[0].sent,1,'only the separate product-update opt-in receives announcements');
    assert.equal(sent.length,3);
    assert.equal(sent[2].message.subject,'A new Bible study feature');
    assert(sent[2].message.html.includes('Unsubscribe from product and feature emails'));
    const updatedQueue=await request(base,'/api/admin/email-updates',{headers:{cookie:adminLogin.cookie}});
    assert.equal(updatedQueue.data.items[0].status,'sent','the campaign remains queued until every eligible recipient has completed its local 9 AM send');
    assert.equal(updatedQueue.data.items[0].recipientCount,1);
    const browserUnsubscribe=await fetch(base+'/api/email/unsubscribe?token='+('b'.repeat(64)),{method:'POST',headers:{accept:'text/html','content-type':'application/x-www-form-urlencoded'},body:'List-Unsubscribe=One-Click'});
    assert.equal(browserUnsubscribe.status,200);
    assert.match(await browserUnsubscribe.text(),/You have been unsubscribed from this email category/,'the visible unsubscribe button gives a confirmation page');

    const secondUpdate=await request(base,'/api/admin/email-updates',{method:'POST',headers:{cookie:adminLogin.cookie},body:{subject:'Consent race check',message:'This should not send after consent changes.',scheduledAt:'2026-04-05T08:00:00.000Z'}});
    assert.equal(secondUpdate.response.status,202);
    revokeProductAfterSnapshot=true;
    const raceRun=await request(base,'/api/internal/email-campaigns/run',{method:'POST',headers:{authorization:'Bearer test-service-role-key'},body:{}});
    assert.equal(raceRun.response.status,200);
    assert.equal(raceRun.data.productUpdates[0].sent,0,'the send claim rechecks current consent after reading its recipient snapshot');
    assert.equal(sent.length,3,'a category turned off before the atomic send claim receives nothing');
    console.log('✓ Protected scheduler, recipient-local 9 AM sends, deduplication, safe unsubscribe, consent recheck, and admin queue');
  }catch(error){console.error((error.stack||error)+'\n\n'+logs);process.exitCode=1}
  finally{
    child.kill('SIGTERM');await new Promise(resolve=>{if(child.exitCode!==null)return resolve();child.once('exit',resolve);setTimeout(()=>{if(child.exitCode===null)child.kill('SIGKILL')},1500)});
    await close(supabaseServer);await close(mailServer);try{fs.rmSync(tempDir,{recursive:true,force:true})}catch{}
  }
})().catch(error=>{console.error(error);process.exitCode=1});
