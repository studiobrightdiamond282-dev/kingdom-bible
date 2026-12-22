#!/usr/bin/env node
'use strict';
/* Prove registration, password login, admin login, and Google login receive
   persistent 30-day cookies and authenticate /api/auth/me after service restarts.
   Also cover rolling renewal, legacy remember:false clients, logout revocation,
   and hashed-token-only storage. */
const assert=require('node:assert/strict');
const crypto=require('node:crypto');
const fs=require('node:fs');
const net=require('node:net');
const os=require('node:os');
const path=require('node:path');
const {spawn}=require('node:child_process');
const root=path.join(__dirname,'..');
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'kb-auth-session-'));
const store=path.join(temp,'premium-store.json');
const adminEmail='session-admin@example.invalid';
const adminPassword='session-admin-test-password';
const googleEmail='session-google@example.invalid';
const googleClientId='session-persistence-test-client';
const googleKid='kingdom-bible-session-test-key';
const password='session-persistence-test-password';
let port,base,child,childOutput='',preloadPath,googleJwk,googlePrivateKey;
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function availablePort(){
  const probe=net.createServer();
  await new Promise((resolve,reject)=>probe.once('error',reject).listen(0,'127.0.0.1',resolve));
  const value=probe.address().port;
  await new Promise(resolve=>probe.close(resolve));
  return value;
}
function startServer(){
  const env={...process.env,PORT:String(port),NODE_ENV:'test',PREMIUM_STORE_PATH:store,
    GOOGLE_SIGNIN:'on',GOOGLE_CLIENT_ID:googleClientId,TEST_GOOGLE_JWK:JSON.stringify(googleJwk),
    ADMIN_EMAIL:adminEmail,ADMIN_PASSWORD:adminPassword,
    EMAIL_API_KEY:'',EMAIL_KEY:'',EMAIL_FROM:'',PAYSTACK_PUBLIC_KEY:'',PAYSTACK_SECRET_KEY:'',AI_API_KEY:''};
  child=spawn(process.execPath,['--require',preloadPath,'server.js'],{cwd:root,env,stdio:['ignore','pipe','pipe']});
  child.stdout.on('data',chunk=>{childOutput+=chunk.toString()});
  child.stderr.on('data',chunk=>{childOutput+=chunk.toString()});
  return child;
}
async function stopServer(){
  if(!child||child.exitCode!==null||child.signalCode)return;
  const current=child;
  await new Promise(resolve=>{
    const killTimer=setTimeout(()=>current.kill('SIGKILL'),2500);
    current.once('exit',()=>{clearTimeout(killTimer);resolve()});
    current.kill('SIGTERM');
  });
  child=null;
}
async function ready(){
  for(let attempt=0;attempt<80;attempt++){
    if(child&&(child.exitCode!==null||child.signalCode))throw Error('server exited before ready:\n'+childOutput);
    try{const response=await fetch(base+'/health');if(response.ok)return}catch{}
    await wait(50);
  }
  throw Error('session persistence test server did not start:\n'+childOutput);
}
async function request(route,options={}){
  const response=await fetch(base+route,{...options,headers:{'content-type':'application/json',...(options.headers||{})}});
  const body=await response.json().catch(()=>({}));
  const cookie=response.headers.getSetCookie?.()[0]||response.headers.get('set-cookie')||'';
  return{response,body,cookie};
}
function cookiePair(result,label){
  const pair=(result.cookie.match(/kb_session=[^;]+/)||[])[0];
  assert(pair,label+' must set an authentication cookie');
  return pair;
}
function assertPersistentCookie(result,label){
  assert.match(result.cookie,/;\s*Expires=[^;]+GMT;/i,label+' must set a persistent Expires date');
  assert.match(result.cookie,/;\s*Max-Age=2592000(?:;|$)/i,label+' must persist for the 30-day server session lifetime');
}
function assertStoredHashedSession(cookie,label,persistent=true){
  const token=decodeURIComponent(cookie.slice('kb_session='.length));
  const expectedHash=crypto.createHash('sha256').update(token).digest('hex');
  const serialized=fs.readFileSync(store,'utf8');
  const saved=JSON.parse(serialized);
  const stored=saved.sessions.find(session=>session.tokenHash===expectedHash);
  assert(stored,label+' must persist only the session token hash');
  assert.equal(stored.persistent,persistent,label+' server-side persistence flag must match its cookie');
  assert.equal(stored.expiresAt-stored.createdAt,30*86400000,label+' server-side expiry must match the 30-day browser cookie');
  assert(!serialized.includes(token),label+' raw bearer token must never be written to the account store');
}
async function assertMe(cookie,expectedEmail,label){
  const me=await request('/api/auth/me',{headers:{cookie}});
  assert.equal(me.response.status,200,label+' should return a successful /me response');
  assert.equal(me.body.user?.email,expectedEmail,label);
  return me.body.user;
}
async function restart(){await stopServer();startServer();await ready()}
function googleCredential(){
  const header=Buffer.from(JSON.stringify({alg:'RS256',typ:'JWT',kid:googleKid})).toString('base64url');
  const now=Math.floor(Date.now()/1000);
  const claims=Buffer.from(JSON.stringify({iss:'https://accounts.google.com',aud:googleClientId,
    sub:'google-session-persistence-subject',email:googleEmail,email_verified:true,
    name:'Google Session Test',iat:now,exp:now+300})).toString('base64url');
  const signed=header+'.'+claims;
  const signature=crypto.sign('RSA-SHA256',Buffer.from(signed),googlePrivateKey).toString('base64url');
  return signed+'.'+signature;
}
async function run(){
  const pair=crypto.generateKeyPairSync('rsa',{modulusLength:2048});
  googlePrivateKey=pair.privateKey;
  googleJwk={...pair.publicKey.export({format:'jwk'}),kid:googleKid,use:'sig',alg:'RS256'};
  preloadPath=path.join(temp,'mock-google-certs.cjs');
  fs.writeFileSync(preloadPath,`'use strict';\nconst originalFetch=global.fetch;\nglobal.fetch=async function(input,...args){\n  const url=typeof input==='string'?input:input&&input.url;\n  if(url==='https://www.googleapis.com/oauth2/v3/certs')return{ok:true,json:async()=>({keys:[JSON.parse(process.env.TEST_GOOGLE_JWK)]})};\n  return originalFetch.call(this,input,...args);\n};\n`);
  port=await availablePort();base='http://127.0.0.1:'+port;
  startServer();await ready();

  const registered=await request('/api/auth/register',{method:'POST',body:JSON.stringify({
    email:'session-persistence@example.invalid',password,name:'Session Test'
  })});
  assert.equal(registered.response.status,201,registered.body.error);
  const registrationCookie=cookiePair(registered,'registration');
  assertPersistentCookie(registered,'registration');
  assertStoredHashedSession(registrationCookie,'registration');
  await assertMe(registrationCookie,'session-persistence@example.invalid','registration session before restart');
  await restart();
  await assertMe(registrationCookie,'session-persistence@example.invalid','registration session after restart');
  const registrationLogout=await request('/api/auth/logout',{method:'POST',headers:{cookie:registrationCookie}});
  assert.equal(registrationLogout.response.status,200);
  assert.match(registrationLogout.cookie,/Max-Age=0/i,'explicit logout must expire the persistent browser cookie');
  await restart();
  const revokedRegistration=await request('/api/auth/me',{headers:{cookie:registrationCookie}});
  assert.equal(revokedRegistration.body.user,null,'registration logout revocation remains effective after restart');

  const passwordLogin=await request('/api/auth/login',{method:'POST',headers:{'x-forwarded-proto':'https'},body:JSON.stringify({
    email:'session-persistence@example.invalid',password
  })});
  assert.equal(passwordLogin.response.status,200,passwordLogin.body.error);
  const passwordCookie=cookiePair(passwordLogin,'password login');
  assertPersistentCookie(passwordLogin,'password login');
  assert.match(passwordLogin.cookie,/;\s*Secure(?:;|$)/i,'HTTPS reverse-proxy sign-in must mark the persistent cookie Secure');
  assertStoredHashedSession(passwordCookie,'password login');
  await assertMe(passwordCookie,'session-persistence@example.invalid','password session before restart');
  await restart();
  await assertMe(passwordCookie,'session-persistence@example.invalid','password session after restart');

  /* A returning active session rolls forward when seven days or less remain. */
  await stopServer();
  const beforeRenewal=JSON.parse(fs.readFileSync(store,'utf8'));
  const passwordToken=decodeURIComponent(passwordCookie.slice('kb_session='.length));
  const passwordHash=crypto.createHash('sha256').update(passwordToken).digest('hex');
  const activeSession=beforeRenewal.sessions.find(session=>session.tokenHash===passwordHash);
  assert(activeSession,'password session must be persisted before renewal');
  activeSession.persistent=true;
  activeSession.expiresAt=Date.now()+6*86400000;
  fs.writeFileSync(store,JSON.stringify(beforeRenewal,null,2));
  startServer();await ready();
  const renewed=await request('/api/auth/me',{headers:{cookie:passwordCookie}});
  assert.equal(renewed.response.status,200,'an existing session must still authenticate on app refresh');
  assert.equal(renewed.body.user?.email,'session-persistence@example.invalid');
  assertPersistentCookie(renewed,'renewed active session');
  let afterRenewal=JSON.parse(fs.readFileSync(store,'utf8'));
  let renewedSession=afterRenewal.sessions.find(session=>session.tokenHash===passwordHash);
  assert.equal(renewedSession.persistent,true,'active sessions remain persistent through renewal');
  assert(renewedSession.expiresAt>Date.now()+29*86400000,'active sessions roll forward for another 30 days');

  /* Upgrade a pre-fix browser-session token even when older clients still send
     remember:false; the server must ignore that opt-out and persist the cookie. */
  await stopServer();
  const beforeLegacyUpgrade=JSON.parse(fs.readFileSync(store,'utf8'));
  const legacySession=beforeLegacyUpgrade.sessions.find(session=>session.tokenHash===passwordHash);
  legacySession.persistent=false;
  legacySession.expiresAt=Date.now()+86400000;
  fs.writeFileSync(store,JSON.stringify(beforeLegacyUpgrade,null,2));
  startServer();await ready();
  const upgraded=await request('/api/auth/me',{headers:{cookie:passwordCookie}});
  assert.equal(upgraded.response.status,200,'a valid legacy session must authenticate on refresh');
  assertPersistentCookie(upgraded,'upgraded legacy session');
  afterRenewal=JSON.parse(fs.readFileSync(store,'utf8'));
  renewedSession=afterRenewal.sessions.find(session=>session.tokenHash===passwordHash);
  assert.equal(renewedSession.persistent,true,'legacy browser sessions are upgraded to persistent on refresh');
  assert(renewedSession.expiresAt>Date.now()+29*86400000,'legacy sessions also renew for another 30 days');
  assert(!fs.readFileSync(store,'utf8').includes(passwordToken),'session renewal still stores only the token hash');

  /* A stale page can submit remember:false; the server deliberately ignores it. */
  const legacyOptOutLogin=await request('/api/auth/login',{method:'POST',body:JSON.stringify({
    email:'session-persistence@example.invalid',password,remember:false
  })});
  assert.equal(legacyOptOutLogin.response.status,200,legacyOptOutLogin.body.error);
  const legacyOptOutCookie=cookiePair(legacyOptOutLogin,'legacy password login request');
  assertPersistentCookie(legacyOptOutLogin,'legacy password login request');
  assertStoredHashedSession(legacyOptOutCookie,'legacy password login request',true);
  await assertMe(legacyOptOutCookie,'session-persistence@example.invalid','legacy-client persistent password session');

  const adminLogin=await request('/api/auth/login',{method:'POST',body:JSON.stringify({email:adminEmail,password:adminPassword})});
  assert.equal(adminLogin.response.status,200,adminLogin.body.error);
  const adminCookie=cookiePair(adminLogin,'administrator login');
  assertPersistentCookie(adminLogin,'administrator login');
  assertStoredHashedSession(adminCookie,'administrator login');
  const adminBeforeRestart=await assertMe(adminCookie,adminEmail,'administrator session before restart');
  assert.equal(adminBeforeRestart.role,'admin');
  await restart();
  const adminAfterRestart=await assertMe(adminCookie,adminEmail,'administrator session after restart');
  assert.equal(adminAfterRestart.role,'admin');

  const credential=googleCredential();
  const googleSignup=await request('/api/auth/google',{method:'POST',body:JSON.stringify({credential})});
  assert.equal(googleSignup.response.status,201,googleSignup.body.error);
  assert.equal(googleSignup.body.user.email,googleEmail);
  const googleSignupCookie=cookiePair(googleSignup,'Google signup');
  assertPersistentCookie(googleSignup,'Google signup');
  assertStoredHashedSession(googleSignupCookie,'Google signup');
  await assertMe(googleSignupCookie,googleEmail,'Google signup session before restart');
  await restart();
  await assertMe(googleSignupCookie,googleEmail,'Google signup session after restart');
  const googleLogout=await request('/api/auth/logout',{method:'POST',headers:{cookie:googleSignupCookie}});
  assert.equal(googleLogout.response.status,200);
  await restart();
  const revokedGoogleSignup=await request('/api/auth/me',{headers:{cookie:googleSignupCookie}});
  assert.equal(revokedGoogleSignup.body.user,null,'Google signup logout revocation remains effective after restart');

  const googleLogin=await request('/api/auth/google',{method:'POST',body:JSON.stringify({credential})});
  assert.equal(googleLogin.response.status,200,googleLogin.body.error);
  const googleLoginCookie=cookiePair(googleLogin,'Google login');
  assertPersistentCookie(googleLogin,'Google login');
  assertStoredHashedSession(googleLoginCookie,'Google login');
  await assertMe(googleLoginCookie,googleEmail,'Google login session before restart');
  await restart();
  await assertMe(googleLoginCookie,googleEmail,'Google login session after restart');

  console.log('✓ Registration, password, admin, and Google sessions persist across restarts, renew while active, and end on explicit logout');
}
run().catch(error=>{console.error(error.stack||error);if(childOutput)console.error(childOutput);process.exitCode=1}).finally(async()=>{
  await stopServer();
  try{fs.rmSync(temp,{recursive:true,force:true})}catch{}
});
