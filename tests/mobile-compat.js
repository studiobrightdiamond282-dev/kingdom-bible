#!/usr/bin/env node
'use strict';
/* Guard the startup paths used by older Android System WebView builds. This is a
   JavaScript compatibility test, not a substitute for reproducing a native crash. */
const assert=require('assert');
const fs=require('fs');
const path=require('path');
const vm=require('vm');
const root=path.join(__dirname,'..');

function el(){return{innerHTML:'',textContent:'',hidden:false,style:{},attributes:{},classList:{values:new Set(),add(x){this.values.add(x)},remove(x){this.values.delete(x)},contains(x){return this.values.has(x)}},remove(){},querySelector(){return null},setAttribute(name,value){this.attributes[name]=String(value)},getAttribute(name){return this.attributes[name]??null},removeAttribute(name){delete this.attributes[name]}}}
const main=el(),body=el(),stored={value:null};
const document={body,documentElement:el(),querySelector(selector){return selector==='#main'?main:el()},querySelectorAll(){return[]},addEventListener(){}};
const app=fs.readFileSync(path.join(root,'public/app.js'),'utf8');
const withoutInit=app.replace(/\ninit\(\);\s*$/,'\n');
assert.notStrictEqual(withoutInit,app,'test harness must suppress the browser auto-init call');
const context={
  document,window:{},navigator:{onLine:true},location:{pathname:'/',search:'',hash:''},URL,URLSearchParams,
  localStorage:{getItem(){return stored.value},setItem(_key,value){stored.value=value},removeItem(){stored.value=null}},
  /* Explicitly shadow modern structuredClone to model older WebView engines. */
  structuredClone:undefined,history:{state:null,pushState(){},replaceState(){}},
  addEventListener(){},scrollTo(){},setTimeout(){return 0},setInterval(){return 0},clearTimeout(){},clearInterval(){},
  console:{log(){},warn(){},error(){}},
};
vm.createContext(context);
vm.runInContext(withoutInit+'\nglobalThis.__mobile={state:()=>state,cloneDefault,loadState,showAuthChecking,showSignInGate,navigate,route:()=>route,applyAccount,account:()=>accountState};',context,{filename:'public/app.js'});
assert.equal(context.__mobile.state().reader.book,44,'default state must load without structuredClone');
const cloned=context.__mobile.cloneDefault();cloned.profile.theme='sepia';
assert.equal(context.__mobile.cloneDefault().profile.theme,'dark','fallback cloning must not share nested defaults');
stored.value='{broken json';
assert.equal(context.__mobile.loadState().reader.book,44,'corrupt local state must safely fall back to defaults');
context.__mobile.showAuthChecking();
assert(body.classList.contains('auth-checking'),'startup must show a neutral session-check state before auth is known');
assert.equal(main.getAttribute('aria-busy'),'true','the session-check state announces its busy status');
assert(main.innerHTML.includes('Checking your account…'),'the loading placeholder explains what is being checked');
context.__mobile.showSignInGate();
assert.equal(body.classList.contains('auth-checking'),false,'the neutral state ends before the confirmed signed-out gate appears');
assert(body.classList.contains('gate-open'),'signed-out startup must add the full-screen gate');
assert(main.innerHTML.includes('Sign in to continue'),'gate must replace the reader content');
assert(main.innerHTML.includes('data-open-auth="register"')&&main.innerHTML.includes('data-open-auth="login"'),'gate must provide signup and login actions');
assert(main.innerHTML.includes('30-day free trial'),'gate must explain the free month');
context.__mobile.navigate('bible',false);
assert.equal(context.__mobile.route(),'home','a signed-out deep link must not change the active route');
assert(main.innerHTML.includes('Sign in to continue'),'blocked navigation must retain the gate');
context.location.pathname='/present';
context.__mobile.navigate('bible',false);
assert.equal(context.__mobile.route(),'home','the public presentation route must not be a reader-navigation bypass');
assert(main.innerHTML.includes('Sign in to continue'),'reader navigation from a public display must still require sign-in');

async function testNativeBridge(){
  const unhandled=[];
  const onUnhandled=reason=>unhandled.push(reason);
  process.on('unhandledRejection',onUnhandled);
  const window={Capacitor:{getPlatform:()=> 'android',Plugins:{
    SplashScreen:{hide:()=>Promise.reject(new Error('unsupported splash operation'))},
    StatusBar:{setBackgroundColor:()=>Promise.reject(new Error('unsupported status bar operation'))},
    Network:{addListener:()=>{throw new Error('network listener unavailable')}},
  }}};
  const bridge=fs.readFileSync(path.join(root,'public/capacitor-bridge.js'),'utf8');
  vm.runInNewContext(bridge,{window,navigator:{},document:{readyState:'complete'},Promise,setTimeout:fn=>{fn();return 1}});
  assert.equal(window.KingdomNative.ready,true,'native plugin failures must not prevent the bridge from becoming ready');
  assert.equal(window.KingdomNative.platform,'android');
  await new Promise(resolve=>setImmediate(resolve));
  process.removeListener('unhandledRejection',onUnhandled);
  assert.deepStrictEqual(unhandled,[],'native startup plugin errors must be caught, not escape as unhandled rejections');
}

testNativeBridge().then(()=>console.log('✓ older WebView state fallback, mandatory sign-in gate, and guarded native plugin startup'))
  .catch(error=>{console.error(error.stack||error);process.exitCode=1});
