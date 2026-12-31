#!/usr/bin/env node
'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');

const app=fs.readFileSync(path.join(__dirname,'../public/app.js'),'utf8');
const routeStart=app.indexOf('function routeFromHash('),routeEnd=app.indexOf('\nconst QUICK',routeStart);
assert(routeStart>=0&&routeEnd>routeStart,'deep-link route resolver is defined');
const routeSource=app.slice(routeStart,routeEnd);
const nav=[['home'],['bible'],['study'],['search'],['prayer'],['devotional'],['plans'],['ministry'],['profile']];
const routeContext={NAV:nav,location:{hash:'#ministry'}};
vm.createContext(routeContext);
vm.runInContext(`${routeSource}\nglobalThis.resolveRoute=routeFromHash;`,routeContext,{filename:'routeFromHash.js'});
assert.equal(routeContext.resolveRoute(),'ministry','the current #ministry deep link survives sign-in');
assert.equal(routeContext.resolveRoute('ministry'),'ministry','the Ministry landing route is valid');
assert.equal(routeContext.resolveRoute('bible/44/8'),'bible/44/8','nested Bible deep links are retained intact');
assert.equal(routeContext.resolveRoute('unknown/secret'),'home','unknown routes fail closed to Home');
assert.equal(routeContext.resolveRoute(''),'home','an empty hash defaults to Home');
assert(app.includes('navigate(routeFromHash(),true)'),'the post-auth callback routes from the original hash');
assert(app.includes('navigate(routeFromHash(),false)'),'initial authenticated startup uses the same deep-link resolver');

const premium=fs.readFileSync(path.join(__dirname,'../public/premium.js'),'utf8');
const authStart=premium.indexOf('async function afterAuth(u){'),authEnd=premium.indexOf('\n/* Sign out from anywhere',authStart);
assert(authStart>=0&&authEnd>authStart,'post-auth modal handoff is defined');
const authSource=premium.slice(authStart,authEnd);
(async()=>{
  const accounts=[],events=[];let closed=0,verified=0;
  const authContext={
    g:{KingdomPremium:{onAuth:async user=>{accounts.push(user);events.push('shell');await Promise.resolve();return true}}},
    setUser:user=>{authContext.currentUser=user},
    close:()=>{closed++;events.push('close')},
    location:{search:''},URLSearchParams,
    verifyPendingPayment:async()=>{verified++},
    console,
  };
  vm.createContext(authContext);
  vm.runInContext(`${authSource}\nglobalThis.finishAuth=afterAuth;`,authContext,{filename:'afterAuth.js'});
  const fake={id:'mock-user-1',email:'reader@example.test',status:'trial'};
  assert.equal(await authContext.finishAuth(fake),true,'a mocked account completes post-auth handoff');
  assert.equal(accounts.length,1,'the app shell callback receives the authenticated account');
  assert.equal(authContext.currentUser,fake,'the premium client caches the same mocked account');
  assert.deepEqual(events,['shell','close'],'the modal closes only after the shell accepts the account');
  assert.equal(closed,1,'successful auth closes the modal once');
  assert.equal(verified,0,'ordinary sign-in does not run payment verification');
  assert.equal(await authContext.finishAuth(null),false,'a missing cached account is not treated as sign-out');
  assert.equal(accounts.length,1,'an empty account does not invoke the shell sign-out callback');
  console.log('✓ Mocked sign-in awaits the shell callback and preserves valid auth deep links');
})().catch(error=>{console.error(error.stack||error);process.exitCode=1});
