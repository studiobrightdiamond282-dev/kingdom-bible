#!/usr/bin/env node
'use strict';
/* Re-run the Profile sign-out handler while its request is pending. The user should
   see one in-flight action and one success toast, not duplicate "Signed out" bars. */
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const source=fs.readFileSync(path.join(__dirname,'../public/app.js'),'utf8');
const name='bindProfileSignOutButton';
const start=source.indexOf(`function ${name}(`);
assert.notEqual(start,-1,'Profile sign-out helper must exist');
const open=source.indexOf('{',start);
assert.notEqual(open,-1,'Profile sign-out helper must have a body');
let depth=0,end=-1;
for(let i=open;i<source.length;i++){
  if(source[i]==='{')depth++;
  else if(source[i]==='}'&&--depth===0){end=i+1;break}
}
assert.notEqual(end,-1,'Profile sign-out helper must be balanced');
const button={textContent:'Sign out',disabled:false,onclick:null};
let resolveSignOut,signOutCalls=0;
const signOutPending=new Promise(resolve=>{resolveSignOut=resolve});
const toasts=[];
const sandbox={
  button,
  window:{KingdomPremium:{signOut(){signOutCalls++;return signOutPending}}},
  toast:(...args)=>toasts.push(args),
};
vm.createContext(sandbox);
vm.runInContext(source.slice(start,end),sandbox,{filename:'public/app.js#profile-signout'});
sandbox.bindProfileSignOutButton(button);
const first=button.onclick();
assert.equal(button.disabled,true,'the button is disabled while the request is pending');
assert.equal(button.textContent,'Signing out…','the pending action is visible to the reader');
const duplicate=button.onclick();
assert.equal(signOutCalls,1,'a repeated event must not start a second sign-out');
assert.equal(toasts.length,0,'success is not announced before sign-out finishes');
resolveSignOut();
Promise.all([first,duplicate]).then(()=>{
  assert.equal(toasts.length,1,'only one success toast is shown');
  assert.deepEqual(toasts[0],['Signed out','success']);
  assert.equal(button.disabled,false,'the button is restored after completion');
  assert.equal(button.textContent,'Sign out','the original button label is restored');
  console.log('✓ Profile sign-out stays single-flight and shows one completion toast');
}).catch(error=>{console.error(error.stack||error);process.exitCode=1});
