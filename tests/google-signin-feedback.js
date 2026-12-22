#!/usr/bin/env node
'use strict';
/* Exercise the real Google credential callback with delayed API responses. Mobile
   popup return must be visibly busy, duplicate callbacks must be ignored, and errors
   must restore a retryable form rather than silently returning to sign-in. */
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const source=fs.readFileSync(path.join(__dirname,'../public/premium.js'),'utf8');
const appSource=fs.readFileSync(path.join(__dirname,'../public/app.js'),'utf8');
function extractFunction(text,name){
  const start=text.indexOf(`function ${name}(`);
  assert.notEqual(start,-1,`${name} must exist`);
  const open=text.indexOf('{',start);
  let depth=0;
  for(let i=open;i<text.length;i++){
    if(text[i]==='{')depth++;
    else if(text[i]==='}'&&--depth===0)return text.slice(start,i+1);
  }
  assert.fail(`${name} must be balanced`);
}
function makeAppShell(){
  const events=[],routes=[];
  const button=()=>{
    const node={attributes:{},classNames:new Set(),onclick:null};
    node.classList={toggle(name,enabled){if(enabled)node.classNames.add(name);else node.classNames.delete(name)}};
    node.setAttribute=(name,value)=>{node.attributes[name]=String(value)};
    return node;
  };
  const notifBtn=button();
  const nodes=new Map(['#commandBtn','#quickBtn','#themeBtn','#backBtn'].map(selector=>[selector,button()]));
  nodes.set('#notifBtn',notifBtn);
  const sandbox={
    document:{addEventListener(){},querySelector(selector){return nodes.get(selector)||null}},
    location:{search:''},URLSearchParams,
    window:null,
    KingdomPremium:{},
    accountState:{signedIn:false,status:'unknown',daysRemaining:0,plan:'none'},
    $:selector=>nodes.get(selector)||null,
    $$:()=>[],
    openCommand(){},openQuick(){},cycleTheme(){},goBack(){},paintBackBtn(){},

    applyAccount(user){
      sandbox.accountState=user?{signedIn:true,status:user.status,daysRemaining:user.daysRemaining||0,plan:user.plan,role:user.role}:{signedIn:false,status:'signed_out',daysRemaining:0,plan:'none'};
      events.push(['applyAccount',user]);
    },
    clearSignInGate(){events.push(['clearSignInGate'])},
    updateProfileBits(){events.push(['updateProfileBits'])},
    paintTrialBanner(){events.push(['paintTrialBanner'])},
    navigate:(...args)=>routes.push(args),
    toast(){},
    addEventListener(){},
  };
  sandbox.window=sandbox;
  vm.createContext(sandbox);
  vm.runInContext(extractFunction(appSource,'bindGlobal'),sandbox,{filename:'public/app.js#bindGlobal'});
  sandbox.bindGlobal();
  return{sandbox,events,routes,notifBtn};
}

class FakeElement{
  constructor(tag='div'){
    this.tagName=tag.toUpperCase();
    this.children=[];
    this.attributes={};
    this.parentNode=null;
    this.style={};
    this.disabled=false;
    this.className='';
    this.textContent='';
    this.clientWidth=300;
    this._innerHTML='';
  }
  set innerHTML(value){
    this._innerHTML=String(value);
    if(!value){for(const child of this.children)child.parentNode=null;this.children=[]}
  }
  get innerHTML(){return this._innerHTML}
  append(child){
    if(child.parentNode)child.parentNode.removeChild(child);
    child.parentNode=this;
    this.children.push(child);
    return child;
  }
  removeChild(child){
    const index=this.children.indexOf(child);
    if(index>=0)this.children.splice(index,1);
    child.parentNode=null;
    return child;
  }
  querySelector(selector){
    for(const child of this.children){
      const matches=selector[0]==='.'
        ?String(child.className).split(/\s+/).includes(selector.slice(1))
        :selector==='button[type="submit"]'&&child.tagName==='BUTTON'&&child.getAttribute('type')==='submit';
      if(matches)return child;
      const nested=child.querySelector(selector);
      if(nested)return nested;
    }
    return null;
  }
  closest(selector){
    let node=this;
    while(node){
      if(selector==='form'&&node.tagName==='FORM')return node;
      node=node.parentNode;
    }
    return null;
  }
  setAttribute(name,value){this.attributes[name]=String(value)}
  getAttribute(name){return Object.hasOwn(this.attributes,name)?this.attributes[name]:null}
  removeAttribute(name){delete this.attributes[name]}
  remove(){if(this.parentNode)this.parentNode.removeChild(this)}
}
function jsonResponse(body,ok=true){return{ok,json:async()=>body}}
function makeHarness(onAuth){
  const root=new FakeElement();
  const form=new FakeElement('form');
  const host=new FakeElement();
  host.className='google-mount';
  const submit=new FakeElement('button');
  submit.setAttribute('type','submit');
  form.append(host);
  form.append(submit);
  const requests=[];
  let credentialCallback=null;
  const googleId={
    initialize(options){credentialCallback=options.callback},
    renderButton(mount){mount.rendered=true}
  };
  let reloadCount=0;
  const sandbox={
    fetch(url,options={}){
      url=String(url);
      if(url==='/api/premium/config')return Promise.resolve(jsonResponse({ok:true,googleClientId:'test-client',googleSignInEnabled:true}));
      if(url==='/api/auth/me')return Promise.resolve(jsonResponse({ok:true,user:null}));
      if(url==='/api/auth/google')return new Promise(resolve=>requests.push({resolve,options}));
      return Promise.reject(new Error('Unexpected fetch: '+url));
    },
    document:{querySelector(selector){return selector==='#modalRoot'?root:null},createElement(tag){return new FakeElement(tag)},head:{append(){}}},
    location:{origin:'https://kingdom-bible.example',search:'',href:'https://kingdom-bible.example/',reload(){reloadCount++}},
    localStorage:{getItem(){return null},setItem(){},removeItem(){}},
    navigator:{},URL,URLSearchParams,Promise,console:{log(){},warn(){},error(){}},setTimeout,clearTimeout,___getReloadCount:()=>reloadCount,
  };
  sandbox.window=sandbox;
  sandbox.google={accounts:{id:googleId}};
  sandbox.onAuth=onAuth||null;
  vm.createContext(sandbox);
  vm.runInContext(source,sandbox,{filename:'public/premium.js'});
  const ready=sandbox.KingdomPremium.load().then(()=>sandbox.KingdomPremium.googleButton(host));
  return{
    sandbox,root,form,host,submit,requests,ready,
    get callback(){return credentialCallback},
    resolvePost(index,body,ok=true){
      assert(requests[index],'expected Google auth request '+index);
      requests[index].resolve(jsonResponse(body,ok));
    }
  };
}
async function flush(){for(let i=0;i<12;i++)await Promise.resolve()}
async function run(){
  const initStart=appSource.indexOf('async function init(){');
  const initEnd=appSource.indexOf('\nfunction renderNav()',initStart);
  const initSource=appSource.slice(initStart,initEnd);
  assert(initSource.indexOf('bindGlobal();')>=0&&initSource.indexOf('bindGlobal();')<initSource.indexOf('updateProfileBits();'),
    'the shell auth callback is installed before profile/PWA startup can fail');
  const app=makeAppShell();
  let authCallbacks=0;
  const h=makeHarness(user=>{if(user){authCallbacks++;app.sandbox.KingdomPremium.onAuth(user)}});
  await h.ready;
  await flush();
  assert.equal(typeof h.callback,'function','Google Identity Services callback is initialized');

  const first=h.callback({credential:'first-test-credential'});
  assert.equal(h.requests.length,1,'one credential is posted for server verification');
  assert.equal(h.host.getAttribute('aria-busy'),'true','Google button announces its pending state');
  assert.equal(h.form.getAttribute('aria-busy'),'true','the sign-in form announces its pending state');
  assert.equal(h.host.querySelector('.google-signin-status')?.textContent,'Verifying your Google sign-in…','the reader gets visible progress feedback');
  assert.equal(h.host.style.pointerEvents,'none','the Google button cannot start another attempt while pending');
  assert.equal(h.submit.disabled,true,'email submit is paused while Google verification is pending');

  const duplicate=h.callback({credential:'duplicate-test-credential'});
  await duplicate;
  assert.equal(h.requests.length,1,'a duplicate callback cannot create a second login request');
  h.resolvePost(0,{ok:false,error:'Google verification is temporarily unavailable'},false);
  await first;
  assert.equal(h.host.getAttribute('aria-busy'),null,'the host leaves its busy state after failure');
  assert.equal(h.form.getAttribute('aria-busy'),null,'the form leaves its busy state after failure');
  assert.equal(h.host.querySelector('.google-signin-status'),null,'progress copy is removed after failure');
  assert.equal(h.submit.disabled,false,'email sign-in is available again after failure');
  assert.equal(h.host.querySelector('.premium-form-error')?.textContent,'Google verification is temporarily unavailable','the failure is shown in the form');

  const retry=h.callback({credential:'retry-test-credential'});
  assert.equal(h.requests.length,2,'a failed attempt can be retried');
  assert.equal(h.host.getAttribute('aria-busy'),'true','retry shows progress again');
  h.resolvePost(1,{ok:true,user:{email:'reader@example.invalid',name:'Reader',status:'trial',daysRemaining:30}});
  await retry;
  assert.equal(authCallbacks,1,'a valid retry hands the verified account to the app once');
  assert.equal(app.sandbox.accountState.signedIn,true,'the real app auth handler accepts the verified account');
  assert(app.events.some(([name])=>name==='clearSignInGate'),'the real app auth handler removes the blocking sign-in gate');
  assert.equal(app.routes.length,1,'the real app auth handler opens the reader route');
  assert.equal(app.routes[0][0],'home','successful sign-in lands on Home');
  assert.equal(app.routes[0][1],true,'Home is added to navigation history after sign-in');
  assert.equal(h.root.innerHTML,'','successful sign-in closes the modal');
  assert.equal(h.host.getAttribute('aria-busy'),null,'the Google host is cleaned up after success');

  const missingHandler=makeHarness(null);
  await missingHandler.ready;
  await flush();
  const unhandled=missingHandler.callback({credential:'verified-but-no-shell-handler'});
  missingHandler.resolvePost(0,{ok:true,user:{email:'reader@example.invalid',name:'Reader',status:'trial',daysRemaining:30}});
  await unhandled;
  await new Promise(resolve=>setTimeout(resolve,0));
  assert.equal(missingHandler.root.innerHTML,'','verified sign-in closes the modal even when the shell callback is unavailable');
  assert.equal(missingHandler.sandbox.___getReloadCount(),1,'verified sign-in reloads into the app session restore when the shell callback is unavailable');
  assert.equal(missingHandler.host.querySelector('.premium-form-error'),null,'a successful server login is not presented as a failed sign-in');

  const missingUser=makeHarness(null);
  await missingUser.ready;
  await flush();
  const recovered=missingUser.callback({credential:'verified-without-cached-user'});
  missingUser.resolvePost(0,{ok:true});
  await recovered;
  await new Promise(resolve=>setTimeout(resolve,0));
  assert.equal(missingUser.sandbox.___getReloadCount(),1,'a successful auth response without a cached user retries through server session restore');
  assert.equal(missingUser.host.querySelector('.premium-form-error'),null,'a missing cached user after server verification is not shown as bad credentials');

  const brokenHandler=makeHarness(()=>{throw new Error('shell handoff failed')});
  await brokenHandler.ready;
  await flush();
  const crashed=brokenHandler.callback({credential:'verified-but-shell-crashed'});
  brokenHandler.resolvePost(0,{ok:true,user:{email:'reader@example.invalid',name:'Reader',status:'trial',daysRemaining:30}});
  await crashed;
  await new Promise(resolve=>setTimeout(resolve,0));
  assert.equal(brokenHandler.sandbox.___getReloadCount(),1,'a throwing shell callback also restores the verified session through startup');
  assert.equal(brokenHandler.root.innerHTML,'','the reader is not left on an authentication form after a shell exception');
  assert.equal(brokenHandler.host.querySelector('.premium-form-error'),null,'a shell exception is not reported as bad credentials after server verification');
  console.log('✓ Google sign-in opens the app, ignores duplicates, and recovers verified sessions when shell handoff fails');
}
run().catch(error=>{console.error(error.stack||error);process.exitCode=1});
