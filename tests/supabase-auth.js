'use strict';
const assert=require('node:assert/strict');
const {spawn}=require('node:child_process');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const http=require('node:http');

function listen(server){return new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',()=>resolve(server.address().port))})}
function close(server){return new Promise(resolve=>server.close(()=>resolve()))}
async function freePort(){const s=http.createServer();const port=await listen(s);await close(s);return port}
async function waitForHealth(url,child){
  const deadline=Date.now()+8000;
  while(Date.now()<deadline){
    if(child.exitCode!==null)throw Error('Server exited before becoming healthy.');
    try{const response=await fetch(url+'/health');if(response.ok)return}catch{}
    await new Promise(resolve=>setTimeout(resolve,100));
  }
  throw Error('Server did not start before timeout.');
}
async function call(base,pathName,{method='GET',headers={},body}={}){
  const response=await fetch(base+pathName,{method,headers:{...(body!==undefined?{'content-type':'application/json'}:{}),...headers},body:body===undefined?undefined:JSON.stringify(body)});
  const data=await response.json().catch(()=>({}));
  return{response,data,cookie:response.headers.get('set-cookie')||''};
}
function cookieValue(header){return String(header).match(/(?:^|;\s*)kb_session=([^;]+)/)?.[1]||''}
function delay(ms){return new Promise(resolve=>setTimeout(resolve,ms))}
async function waitForWelcome(storePath,authId,deliveries,expectedCount){
  const deadline=Date.now()+2500;
  while(Date.now()<deadline){
    try{
      const store=JSON.parse(fs.readFileSync(storePath,'utf8'));
      const user=store.users.find(entry=>entry.supabaseUserId===authId);
      if(deliveries.length>=expectedCount&&user?.welcomeEmailSentAt)return user;
    }catch{}
    await delay(25);
  }
  throw Error('Welcome email was not delivered and recorded for '+authId);
}

(async()=>{
  const identities={
    'verified-new-access-token':{id:'auth-user-new',email:'new@example.com',email_confirmed_at:'2026-11-18T10:00:00.000Z',user_metadata:{display_name:'New Reader'}},
    'verified-legacy-access-token':{id:'auth-user-legacy',email:'LEGACY@example.com',email_confirmed_at:'2026-11-18T10:00:00.000Z',user_metadata:{display_name:'Legacy Reader'}},
    'verified-referral-access-token':{id:'auth-user-referral',email:'referral-join@example.com',email_confirmed_at:'2026-11-18T10:00:00.000Z',user_metadata:{display_name:'Referral Join'}},
    'unverified-access-token':{id:'auth-user-unverified',email:'unverified@example.com',user_metadata:{display_name:'Unverified'}},
    'administrator-access-token':{id:'auth-user-admin',email:'owner@example.com',email_confirmed_at:'2026-11-18T10:00:00.000Z',user_metadata:{display_name:'Owner'}}
  };
  const authServer=http.createServer((req,res)=>{
    if(req.url!=='/auth/v1/user'||req.method!=='GET'){res.writeHead(404);return res.end('{}')}
    if(req.headers.apikey!=='test-publishable-key'){res.writeHead(401,{'content-type':'application/json'});return res.end(JSON.stringify({message:'Invalid API key'}))}
    const token=String(req.headers.authorization||'').replace(/^Bearer\s+/i,'');
    const identity=identities[token];
    if(!identity){res.writeHead(401,{'content-type':'application/json'});return res.end(JSON.stringify({message:'Invalid token'}))}
    res.writeHead(200,{'content-type':'application/json'});res.end(JSON.stringify(identity));
  });
  const deliveries=[];
  const mailServer=http.createServer((req,res)=>{
    const chunks=[];
    req.on('data',chunk=>chunks.push(chunk));
    req.on('end',()=>{
      if(req.method!=='POST'||req.url!=='/emails'||req.headers.authorization!=='Bearer welcome-test-key'){
        res.writeHead(401,{'content-type':'application/json'});return res.end(JSON.stringify({message:'Invalid mail request'}));
      }
      try{deliveries.push({mail:JSON.parse(Buffer.concat(chunks).toString('utf8')),idempotencyKey:req.headers['idempotency-key']||''})}
      catch{res.writeHead(400);return res.end('{}')}
      res.writeHead(200,{'content-type':'application/json'});res.end(JSON.stringify({id:'test-email-'+deliveries.length}));
    });
  });
  const authPort=await listen(authServer),mailPort=await listen(mailServer),mainPort=await freePort(),base='http://127.0.0.1:'+mainPort;
  const tempDir=fs.mkdtempSync(path.join(os.tmpdir(),'kb-supabase-auth-'));
  const storePath=path.join(tempDir,'premium-store.json');
  const child=spawn(process.execPath,[path.join(__dirname,'..','server.js')],{
    cwd:path.join(__dirname,'..'),stdio:['ignore','pipe','pipe'],
    env:{...process.env,NODE_ENV:'test',PORT:String(mainPort),ADMIN_EMAIL:'owner@example.com',ADMIN_PASSWORD:'test-admin-password',SUPABASE_URL:'http://127.0.0.1:'+authPort,SUPABASE_ANON_KEY:'test-publishable-key',SUPABASE_SERVICE_ROLE_KEY:'',PREMIUM_STORE_PATH:storePath,ANALYTICS_ENABLED:'false',EMAIL_API_KEY:'welcome-test-key',EMAIL_FROM:'KINGDOM BIBLE <welcome@example.test>',EMAIL_API_URL:'http://127.0.0.1:'+mailPort+'/emails'}
  });
  let logs='';child.stdout.on('data',data=>logs+=data);child.stderr.on('data',data=>logs+=data);
  try{
    await waitForHealth(base,child);
    const missing=await call(base,'/api/auth/supabase/session',{method:'POST',body:{}});
    assert.equal(missing.response.status,401,'the bridge requires a Supabase bearer token');
    const invalid=await call(base,'/api/auth/supabase/session',{method:'POST',headers:{authorization:'Bearer rejected-token'},body:{}});
    assert.equal(invalid.response.status,401,'Render must verify the token with Supabase before issuing a cookie');
    const unconfirmed=await call(base,'/api/auth/supabase/session',{method:'POST',headers:{authorization:'Bearer unverified-access-token'},body:{}});
    assert.equal(unconfirmed.response.status,403,'unverified email identities cannot start a trial or link an account');
    assert.equal(unconfirmed.cookie,'','a rejected identity must not receive an account cookie');
    const adminSupabase=await call(base,'/api/auth/supabase/session',{method:'POST',headers:{authorization:'Bearer administrator-access-token'},body:{}});
    assert.equal(adminSupabase.response.status,403,'the Supabase member bridge cannot grant administrator access');

    assert.equal(deliveries.length,0,'unverified, invalid, and administrator identities must not receive member welcome mail');
    const created=await call(base,'/api/auth/supabase/session',{method:'POST',headers:{authorization:'Bearer verified-new-access-token'},body:{}});
    assert.equal(created.response.status,200,created.data.error||'verified Supabase users should receive the Render account session');
    assert.equal(created.data.user.authId,'auth-user-new');
    assert(created.data.user.legacyId.startsWith('usr_'));
    assert.equal(created.data.user.id,created.data.user.legacyId,'Render keeps the legacy account identifier for billing references');
    assert.equal(created.data.user.authProvider,'supabase');
    assert.equal(created.data.user.status,'trial','new confirmed members get the Render-managed trial');
    const welcomed=await waitForWelcome(storePath,'auth-user-new',deliveries,1);
    assert.equal(deliveries[0].mail.subject,'Welcome to KINGDOM BIBLE');
    assert.deepEqual(deliveries[0].mail.to,['new@example.com']);
    assert.match(deliveries[0].mail.html,/assets\/logo\.png/);
    assert.match(deliveries[0].mail.html,/Welcome, New Reader!/);
    assert.match(deliveries[0].idempotencyKey,/^kb-welcome-[a-f0-9]{40}$/);
    assert(welcomed.welcomeEmailSentAt,'successful delivery is saved on the member record');
    const referralJoin=await call(base,'/api/auth/supabase/session',{method:'POST',headers:{authorization:'Bearer verified-referral-access-token'},body:{referralCode:created.data.user.referralCode}});
    assert.equal(referralJoin.response.status,200,referralJoin.data.error||'the verified OAuth callback referral code should be accepted');
    await waitForWelcome(storePath,'auth-user-referral',deliveries,2);
    const linkedStore=JSON.parse(fs.readFileSync(storePath,'utf8'));
    const inviter=linkedStore.users.find(user=>user.id===created.data.user.legacyId);
    const referred=linkedStore.users.find(user=>user.supabaseUserId==='auth-user-referral');
    assert.equal(referred.referredBy,inviter.referralCode,'the signup referral is attributed to the original Render member');
    assert.equal(inviter.wallet.balance,100,'the verified Supabase signup awards the existing referral wallet amount');
    const firstCookie=cookieValue(created.cookie);assert(firstCookie,'successful bridging must set the HttpOnly account cookie');
    assert.match(created.cookie,/HttpOnly/);assert.match(created.cookie,/SameSite=Lax/);assert(Number(created.cookie.match(/Max-Age=(\d+)/)?.[1])>43000,'Supabase-backed server cookies are short-lived and refreshed from Auth');
    const me=await call(base,'/api/auth/me',{headers:{cookie:'kb_session='+firstCookie}});
    assert.equal(me.data.user.authId,'auth-user-new','/me returns the linked Auth identity');

    const renewed=await call(base,'/api/auth/supabase/session',{method:'POST',headers:{authorization:'Bearer verified-new-access-token',cookie:'kb_session='+firstCookie},body:{}});
    assert.equal(renewed.response.status,200);
    await delay(75);
    assert.equal(deliveries.length,2,'refreshing a signed-in session does not send another welcome');
    const secondCookie=cookieValue(renewed.cookie);assert(secondCookie&&secondCookie!==firstCookie,'renewal rotates the server cookie');
    const revokedOld=await call(base,'/api/auth/me',{headers:{cookie:'kb_session='+firstCookie}});
    assert.equal(revokedOld.data.user,null,'rotating a server cookie revokes its prior token');
    const logout=await call(base,'/api/auth/logout',{method:'POST',headers:{cookie:'kb_session='+secondCookie}});
    assert.equal(logout.response.status,200);
    assert.equal((await call(base,'/api/auth/me',{headers:{cookie:'kb_session='+secondCookie}})).data.user,null,'logout revokes the server session');

    const legacy=await call(base,'/api/auth/register',{method:'POST',body:{email:'legacy@example.com',password:'legacy-password',name:'Legacy account'}});
    assert.equal(legacy.response.status,201,'test fixture creates a legacy Render account');
    const legacyId=legacy.data.user.id;
    const linked=await call(base,'/api/auth/supabase/session',{method:'POST',headers:{authorization:'Bearer verified-legacy-access-token'},body:{}});
    assert.equal(linked.response.status,200,linked.data.error||'verified matching email should link the legacy account');
    const legacyWelcome=await waitForWelcome(storePath,'auth-user-legacy',deliveries,3);
    assert(legacyWelcome.welcomeEmailSentAt,'a verified legacy-account sign-in receives and records one welcome');
    assert.equal(linked.data.user.id,legacyId,'linking preserves existing payment/referral identity');
    assert.equal(linked.data.user.authId,'auth-user-legacy');
    assert.equal(linked.data.user.authProvider,'supabase');
    assert.equal(linked.data.linked,true,'the response reports the one-time verified-email link');
    const persisted=JSON.parse(fs.readFileSync(storePath,'utf8')).users.find(user=>user.id===legacyId);
    assert.equal(persisted.supabaseUserId,'auth-user-legacy');
    assert.equal(persisted.passwordHash,'','legacy scrypt password hashes are cleared when Auth is linked');
    assert.equal(persisted.passwordSet,false,'legacy password login is disabled after linking');
    assert.equal((await call(base,'/api/auth/me',{headers:{cookie:'kb_session='+cookieValue(linked.cookie)}})).data.user.authId,'auth-user-legacy');
    console.log('✓ Supabase bearer verification, one-time branded welcome delivery, confirmed-email linking, server cookie rotation, admin boundary, and legacy-hash clearing');
  }finally{
    child.kill('SIGTERM');await new Promise(resolve=>{if(child.exitCode!==null)return resolve();child.once('exit',resolve);setTimeout(()=>{if(child.exitCode===null)child.kill('SIGKILL')},1500)});
    await close(authServer);await close(mailServer);fs.rmSync(tempDir,{recursive:true,force:true});
  }
})().catch(error=>{console.error(error);process.exitCode=1});
