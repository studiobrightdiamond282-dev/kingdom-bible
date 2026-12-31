#!/usr/bin/env node
'use strict';
/* reCAPTCHA v3 integration contract. A local siteverify fixture checks the secret
   remains server-side, each account action uses its own action label, and bad
   scores/hosts/actions fail before account logic runs. */
const assert=require('node:assert/strict');
const {spawn}=require('node:child_process');
const fs=require('node:fs');
const http=require('node:http');
const os=require('node:os');
const path=require('node:path');
const vm=require('node:vm');
const root=path.join(__dirname,'..');
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const json=(res,status,data)=>{res.writeHead(status,{'content-type':'application/json'});res.end(JSON.stringify(data))};
async function listen(server){await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));return server.address().port}
async function freePort(){const server=http.createServer();const port=await listen(server);await new Promise(resolve=>server.close(resolve));return port}
async function readBody(req){const chunks=[];for await(const chunk of req)chunks.push(chunk);return Buffer.concat(chunks).toString('utf8')}
async function startServer(extraEnv={}){
  const port=await freePort(),store=path.join(os.tmpdir(),`kingdom-bible-recaptcha-${process.pid}-${port}.json`);
  const child=spawn(process.execPath,['server.js'],{cwd:root,env:{...process.env,NODE_ENV:'test',PORT:String(port),ADMIN_PASSWORD:'test-admin-password',PREMIUM_STORE_PATH:store,PAYSTACK_PUBLIC_KEY:'',PAYSTACK_SECRET_KEY:'',EMAIL_API_KEY:'',EMAIL_KEY:'',EMAIL_FROM:'',AI_API_KEY:'',RECAPTCHA_SITE_KEY:'',RECAPTCHA_SECRET_KEY:'',RECAPTCHA_ALLOWED_HOSTNAMES:'',...extraEnv},stdio:['ignore','pipe','pipe']});
  let logs='';child.stdout.on('data',chunk=>logs+=chunk);child.stderr.on('data',chunk=>logs+=chunk);
  const base='http://127.0.0.1:'+port;
  async function ready(){for(let i=0;i<80;i++){try{const response=await fetch(base+'/health');if(response.ok)return}catch{}await delay(50)}throw Error('reCAPTCHA test server failed to start: '+logs)}
  await ready();
  return{child,base,store,logs:()=>logs,async request(url,body){const response=await fetch(base+url,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)});return{response,body:await response.json().catch(()=>({}))}},async get(url){const response=await fetch(base+url);return{response,body:await response.json()}},async stop(){child.kill('SIGTERM');await new Promise(resolve=>child.once('exit',resolve));try{fs.unlinkSync(store)}catch{}}};
}
async function verifyClientLoaderWaitsForV3(){
  const source=fs.readFileSync(path.join(root,'public/premium.js'),'utf8'),start=source.indexOf('function loadRecaptcha(){'),end=source.indexOf('\nfunction recaptchaNotice()',start);
  assert(start>=0&&end>start,'the browser CAPTCHA loader is defined');
  let script=null,execution=null;
  const context={
    config:{recaptchaEnabled:true,recaptchaSiteKey:'public-v3-key'},recaptchaReady:null,recaptchaSiteKey:'',g:{},
    document:{createElement:()=>script={},head:{append(node){assert.equal(node,script)}}},setTimeout,clearTimeout,
  };
  vm.createContext(context);
  vm.runInContext(`${source.slice(start,end)}\nglobalThis.testLoad=loadRecaptcha;globalThis.testToken=recaptchaToken;`,context,{filename:'premium-recaptcha-loader.js'});
  const pending=context.testLoad();
  assert(script,'the v3 runtime is loaded on demand');
  assert.match(script.src,/recaptcha\/api\.js\?render=public-v3-key/);
  /* Simulate Google dispatching script.onload before execute has been attached.
     execute only appears during the asynchronous grecaptcha.ready callback. */
  const api={ready(callback){setTimeout(()=>{this.execute=(siteKey,options)=>{execution={siteKey,options};return Promise.resolve('mock-recaptcha-token-12345')};callback()},10)}};
  context.g.grecaptcha=api;script.onload();
  assert.equal(await pending,api,'the loader waits for Google readiness rather than rejecting a valid delayed v3 API');
  assert.equal(await context.testToken('login'),'mock-recaptcha-token-12345');
  assert.equal(JSON.stringify(execution),JSON.stringify({siteKey:'public-v3-key',options:{action:'login'}}));
  console.log('✓ client loader tolerates reCAPTCHA v3 methods attaching after script.onload');
}

(async()=>{
  await verifyClientLoaderWaitsForV3();
  const verified=[],used=new Set();
  const tokens=new Map();
  for(const action of ['register','login','google_signin','password_forgot','password_reset'])tokens.set('token-'+action,{success:true,action,score:.9,hostname:'kingdom-bible-wine.vercel.app'});
  tokens.set('low-score',{success:true,action:'register',score:.1,hostname:'kingdom-bible-wine.vercel.app'});
  tokens.set('wrong-action',{success:true,action:'login',score:.9,hostname:'kingdom-bible-wine.vercel.app'});
  tokens.set('wrong-host',{success:true,action:'register',score:.9,hostname:'attacker.example'});
  const verifier=http.createServer(async(req,res)=>{
    const form=new URLSearchParams(await readBody(req)),token=form.get('response');
    verified.push({secret:form.get('secret'),token});
    if(used.has(token))return json(res,200,{success:false,'error-codes':['timeout-or-duplicate']});
    used.add(token);
    return json(res,200,tokens.get(token)||{success:false,'error-codes':['invalid-input-response']});
  });
  const verifierPort=await listen(verifier);
  let app;
  try{
    app=await startServer({RECAPTCHA_SITE_KEY:'public-test-site-key',RECAPTCHA_SECRET_KEY:'server-only-test-secret',RECAPTCHA_MIN_SCORE:'0.5',RECAPTCHA_ALLOWED_HOSTNAMES:'kingdom-bible-wine.vercel.app,kingdom-bible.onrender.com',RECAPTCHA_VERIFY_URL:`http://127.0.0.1:${verifierPort}/siteverify`});
    const config=await app.get('/api/premium/config');
    assert.equal(config.body.recaptchaEnabled,true);
    assert.equal(config.body.recaptchaSiteKey,'public-test-site-key');
    assert(!('recaptchaSecretKey' in config.body),'the reCAPTCHA secret is never returned by public config');
    assert(!JSON.stringify(config.body).includes('server-only-test-secret'),'public config contains no reCAPTCHA secret');

    const missing=[
      ['/api/auth/register',{email:'missing@example.com',password:'a-secure-password'}],
      ['/api/auth/login',{email:'missing@example.com',password:'a-secure-password'}],
      ['/api/auth/google',{credential:'invalid'}],
      ['/api/auth/password/forgot',{email:'member@example.com'}],
      ['/api/auth/password/reset',{email:'member@example.com',code:'123456',newPassword:'another-password'}],
    ];
    for(const[url,body]of missing){
      const result=await app.request(url,body);
      assert.equal(result.response.status,400,url+' must reject a missing CAPTCHA token');
      assert.match(result.body.error,/reCAPTCHA/i,url+' should explain the missing verification');
    }
    assert.equal(verified.length,0,'missing tokens are rejected without contacting Google');

    for(const token of ['low-score','wrong-action','wrong-host']){
      const result=await app.request('/api/auth/register',{email:token+'@example.com',password:'a-secure-password',recaptchaToken:token});
      assert.equal(result.response.status,400,token+' must be rejected');
      assert.match(result.body.error,/reCAPTCHA/i);
    }
    const wrongAction=await app.request('/api/auth/login',{email:'member@example.com',password:'a-secure-password',recaptchaToken:'wrong-action'});
    assert.equal(wrongAction.response.status,400,'a token issued for another action is not interchangeable');

    const signup=await app.request('/api/auth/register',{email:'member@example.com',password:'member-password',name:'Member',recaptchaToken:'token-register'});
    assert.equal(signup.response.status,201,signup.body.error);
    const login=await app.request('/api/auth/login',{email:'member@example.com',password:'member-password',recaptchaToken:'token-login'});
    assert.equal(login.response.status,200,login.body.error);
    assert(login.body.user,'a valid login token allows the normal account flow to proceed');

    const google=await app.request('/api/auth/google',{credential:'invalid',recaptchaToken:'token-google_signin'});
    assert.equal(google.response.status,400);
    assert(!/reCAPTCHA/i.test(google.body.error),'a valid Google-sign-in CAPTCHA reaches Google credential validation');
    const forgot=await app.request('/api/auth/password/forgot',{email:'member@example.com',recaptchaToken:'token-password_forgot'});
    assert.equal(forgot.response.status,202,forgot.body.error);
    const reset=await app.request('/api/auth/password/reset',{email:'member@example.com',code:'123456',newPassword:'another-password',recaptchaToken:'token-password_reset'});
    assert.equal(reset.response.status,400);
    assert(!/reCAPTCHA/i.test(reset.body.error),'a valid password-reset CAPTCHA reaches reset-code validation');

    const duplicate=await app.request('/api/auth/register',{email:'duplicate-token@example.com',password:'a-secure-password',recaptchaToken:'token-register'});
    assert.equal(duplicate.response.status,400,'Google one-use/duplicate-token failures are rejected');
    assert(verified.length>=9);
    assert(verified.every(call=>call.secret==='server-only-test-secret'),'only the server sends the secret to siteverify');

    const source=fs.readFileSync(path.join(root,'server.js'),'utf8'),vercel=JSON.parse(fs.readFileSync(path.join(root,'vercel.json'),'utf8'));
    const serverCsp=source.match(/Content-Security-Policy',`([^`]+)`/)[1];
    const vercelCsp=vercel.headers.flatMap(block=>block.headers||[]).find(header=>header.key==='Content-Security-Policy').value;
    for(const csp of [serverCsp,vercelCsp]){
      assert(csp.includes('https://www.google.com/recaptcha/'),'CSP permits the reCAPTCHA script/frame origin');
      assert(csp.includes('https://www.gstatic.com/recaptcha/'),'CSP permits the reCAPTCHA static runtime');
      assert(csp.includes('https://recaptcha.google.com/recaptcha/'),'CSP permits the verification frame');
    }
    const client=fs.readFileSync(path.join(root,'public/premium.js'),'utf8');
    assert(client.includes("recaptchaToken('login')")&&client.includes("api('/api/auth/login'"),'only the configured administrator fallback requests a login CAPTCHA; member auth is handled by Supabase');
    assert(client.includes('https://www.google.com/recaptcha/api.js?render='),'the client loads reCAPTCHA v3 lazily with the public site key');
    assert(!client.includes('RECAPTCHA_SECRET_KEY'),'browser code cannot read or embed the reCAPTCHA secret');
    assert(!client.includes("recaptchaToken('register')")&&!client.includes("recaptchaToken('google_signin')"),'member signup and Google OAuth no longer depend on the legacy Render CAPTCHA flow');
    console.log('✓ legacy account routes enforce reCAPTCHA server-side; the app uses CAPTCHA only for configured administrator fallback, with secrets private and CSP constrained');
  }catch(error){console.error(error.stack||error);process.exitCode=1}
  finally{
    if(app)await app.stop();
    await new Promise(resolve=>verifier.close(resolve));
  }

  let partial;
  try{
    partial=await startServer({RECAPTCHA_SITE_KEY:'only-the-public-key',RECAPTCHA_SECRET_KEY:'',RECAPTCHA_ALLOWED_HOSTNAMES:'kingdom-bible-wine.vercel.app'});
    const config=await partial.get('/api/premium/config');
    assert.equal(config.body.recaptchaEnabled,false,'an incomplete key pair is never exposed as enabled');
    assert.equal(config.body.recaptchaSiteKey,'','the public key is withheld until the whole config is ready');
    const denied=await partial.request('/api/auth/register',{email:'member@example.com',password:'member-password'});
    assert.equal(denied.response.status,503,'partial CAPTCHA config fails closed on account actions');
    assert.match(denied.body.error,/not fully configured/i);
    console.log('✓ partially configured reCAPTCHA fails closed instead of bypassing account verification');
  }catch(error){console.error(error.stack||error);process.exitCode=1}
  finally{if(partial)await partial.stop()}
})().catch(error=>{console.error(error.stack||error);process.exitCode=1});
