#!/usr/bin/env node
'use strict';
/* Keep a returning reader on a neutral check screen until /api/auth/me resolves.
   Network failure is not sign-out: only a confirmed null session may show the gate. */
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const source=fs.readFileSync(path.join(__dirname,'../public/app.js'),'utf8');

function element(){
  const attributes={};
  const classes=new Set();
  return{
    innerHTML:'',textContent:'',hidden:false,style:{},attributes,removed:false,
    classList:{
      add(...names){names.forEach(name=>classes.add(name))},
      remove(...names){names.forEach(name=>classes.delete(name))},
      contains(name){return classes.has(name)},
    },
    setAttribute(name,value){attributes[name]=String(value)},
    getAttribute(name){return Object.hasOwn(attributes,name)?attributes[name]:null},
    removeAttribute(name){delete attributes[name]},
    querySelector(){return null},
    remove(){this.removed=true},
  };
}
function makeApp(loadSession){
  const main=element(),body=element(),desktopNav=element(),mobileNav=element(),sideFooter=element(),retry=element();
  const loading=element(),loadingText=element();
  loading.querySelector=selector=>selector==='p'?loadingText:null;
  main.querySelector=selector=>selector==='.loading-screen'?loading:null;
  main.innerHTML='<div class="loading-screen"><p>Preparing the Word…</p></div>';
  const nodes={'#main':main,'#desktopNav':desktopNav,'#mobileNav':mobileNav,'.side-footer':sideFooter,'#retryAuthConnection':retry};
  const document={
    body,documentElement:element(),
    querySelector(selector){return nodes[selector]||null},
    querySelectorAll(selector){return selector==='#desktopNav,#mobileNav,.side-footer'?[desktopNav,mobileNav,sideFooter]:[]},
    addEventListener(){},
  };
  const context={
    document,window:null,navigator:{onLine:true,userAgent:''},
    location:{href:'https://kingdom-bible.example/',origin:'https://kingdom-bible.example',pathname:'/',search:'',hash:'',reload(){context.reloadCount++}},
    reloadCount:0,
    history:{state:null,pushState(){},replaceState(){}},
    localStorage:{getItem(){return null},setItem(){},removeItem(){}},
    fetch:async()=>({json:async()=>({books:[]})}),
    URL,URLSearchParams,Promise,console:{log(){},warn(){},error(){}},
    setTimeout,clearTimeout,setInterval,clearInterval,addEventListener(){},scrollTo(){},
  };
  context.window=context;
  context.KingdomPremium={load:loadSession};
  const withoutAutoInit=source.replace(/\ninit\(\);\s*$/,'\nglobalThis.__appInit=init;globalThis.__account=()=>accountState;');
  assert.notEqual(withoutAutoInit,source,'the test must hold auto-init and call it after installing controlled stubs');
  vm.createContext(context);
  vm.runInContext(withoutAutoInit,context,{filename:'public/app.js'});
  for(const name of ['updateProfileBits','preparePwaInstall','renderNav','bindGlobal','registerPWA','networkStatus','paintTrialBanner','navigate','presenting']){
    context[name]=name==='presenting'?()=>false:()=>{};
  }
  return{context,main,body,desktopNav,mobileNav,sideFooter,loading,loadingText,retry};
}
async function run(){
  let resolveSession;
  const signedIn=makeApp(()=>new Promise(resolve=>{resolveSession=resolve}));
  const startup=signedIn.context.__appInit();

  assert.equal(signedIn.body.classList.contains('gate-open'),false,
    'a returning user must not be shown the sign-in gate while session verification is pending');
  assert.equal(signedIn.body.classList.contains('auth-checking'),true,
    'startup should keep the shell covered by a neutral session-check state');
  assert.equal(signedIn.main.innerHTML.includes('Sign in to continue'),false,
    'the loading placeholder stays up until account state is known');
  assert.equal(signedIn.main.getAttribute('aria-busy'),'true','assistive technology is told account loading is in progress');
  assert.equal(signedIn.loading.getAttribute('role'),'status','the session-check loading state is announced');
  assert.equal(signedIn.loadingText.textContent,'Checking your account…','the loading state is explicit');

  resolveSession({signedIn:true,status:'trial',daysRemaining:30,plan:'trial',name:'Reader',email:'reader@example.invalid'});
  await startup;
  assert.equal(signedIn.context.__account().signedIn,true,'the validated account is applied');
  assert.equal(signedIn.body.classList.contains('auth-checking'),false,'the checking state is removed after validation');
  assert.equal(signedIn.body.classList.contains('gate-open'),false,'a returning reader stays out of the sign-in gate');

  const signedOut=makeApp(async()=>null);
  await signedOut.context.__appInit();
  assert.equal(signedOut.body.classList.contains('auth-checking'),false,'checking ends when the server confirms a signed-out state');
  assert.equal(signedOut.body.classList.contains('gate-open'),true,'a confirmed signed-out reader still receives the mandatory gate');
  assert.match(signedOut.main.innerHTML,/Sign in to continue/,'the real account gate is shown after verification');

  const unavailable=makeApp(async()=>undefined);
  await unavailable.context.__appInit();
  assert.equal(unavailable.body.classList.contains('gate-open'),false,'an unavailable auth API must not be mistaken for a sign-out');
  assert.equal(unavailable.body.classList.contains('auth-unavailable'),true,'a failed verification leaves the reader on an explicit connection state');
  assert.match(unavailable.main.innerHTML,/Your session hasn.t been signed out/i,'the unavailable screen reassures returning users that no logout was performed');
  assert.match(unavailable.main.innerHTML,/Retry connection/i,'the unavailable screen offers a retry instead of another sign-in prompt');
  assert.equal(typeof unavailable.retry.onclick,'function','the retry control is wired');
  unavailable.retry.onclick();
  assert.equal(unavailable.context.reloadCount,1,'retry reloads the account check without signing the reader out');
  console.log('✓ Startup keeps returning readers signed in, distinguishes outages from sign-out, and gates only confirmed signed-out sessions');
}
run().catch(error=>{console.error(error.stack||error);process.exitCode=1});
