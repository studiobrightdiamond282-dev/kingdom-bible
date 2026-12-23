#!/usr/bin/env node
'use strict';
/* Exercise the real account loader with out-of-order /api/auth/me responses.
   A cold page-load probe must not overwrite a newer authenticated session. */
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const source=fs.readFileSync(path.join(__dirname,'../public/premium.js'),'utf8');
const pending=[];
const location={origin:'https://kingdom-bible.example',search:'',href:'https://kingdom-bible.example/'};
const sandbox={
  fetch(url,options){return new Promise((resolve,reject)=>pending.push({url:String(url),options,resolve,reject}))},
  document:{querySelector(){return null}},
  location,URL,URLSearchParams,Promise,console,setTimeout,clearTimeout,
  localStorage:{getItem(){return null},setItem(){},removeItem(){}},
  navigator:{},
};
sandbox.window=sandbox;
vm.createContext(sandbox);
vm.runInContext(source,sandbox,{filename:'public/premium.js'});
function jsonResponse(value){return{ok:true,json:async()=>value}}
function resolveRequest(index,value){
  const request=pending[index];
  assert(request,'expected fetch call '+index);
  request.resolve(jsonResponse(value));
}
async function run(){
  const oldPageProbe=sandbox.KingdomPremium.load();
  const currentSessionProbe=sandbox.KingdomPremium.load();
  assert.equal(pending.length,4,'two loads each request config and /me');
  resolveRequest(2,{ok:true,googleClientId:'public-client-id'});
  resolveRequest(3,{ok:true,user:{email:'reader@example.invalid',name:'Reader',status:'trial',daysRemaining:30}});
  await currentSessionProbe;
  assert.equal(sandbox.KingdomPremium.user.email,'reader@example.invalid','the newest session is loaded');
  resolveRequest(0,{ok:true,googleClientId:'public-client-id'});
  resolveRequest(1,{ok:true,user:null});
  await oldPageProbe;
  assert.equal(sandbox.KingdomPremium.user.email,'reader@example.invalid','a delayed signed-out response cannot erase the authenticated account');

  const staleSignedInProbe=sandbox.KingdomPremium.load();
  assert.equal(pending.length,6,'a later session probe is also in flight');
  const logout=sandbox.KingdomPremium.signOut();
  assert.equal(pending[6].url,'/api/auth/logout','sign-out revokes the server session');
  resolveRequest(6,{ok:true});
  await logout;
  assert.equal(sandbox.KingdomPremium.user,null,'sign-out clears the cached user immediately after revocation');
  resolveRequest(4,{ok:true,googleClientId:'public-client-id'});
  resolveRequest(5,{ok:true,user:{email:'reader@example.invalid',name:'Reader',status:'trial',daysRemaining:30}});
  await staleSignedInProbe;
  assert.equal(sandbox.KingdomPremium.user,null,'a delayed signed-in response cannot undo an explicit sign-out');

  const restoredSession=sandbox.KingdomPremium.load();
  resolveRequest(7,{ok:true,googleClientId:'public-client-id'});
  resolveRequest(8,{ok:true,user:{email:'reader@example.invalid',name:'Reader',status:'trial',daysRemaining:30}});
  await restoredSession;
  const failedLogout=sandbox.KingdomPremium.signOut();
  assert.equal(pending[9].url,'/api/auth/logout','a second sign-out still asks the server to revoke the session');
  pending[9].reject(new Error('offline'));
  assert.equal(await failedLogout,false,'a failed server revocation is not reported as a successful sign-out');
  assert.equal(sandbox.KingdomPremium.user.email,'reader@example.invalid','the cached account remains signed in until logout is confirmed');
  console.log('✓ Stale /api/auth/me responses cannot undo sign-in or sign-out; failed revocation leaves the account signed in');
}
run().catch(error=>{console.error(error.stack||error);process.exitCode=1});
