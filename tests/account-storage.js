#!/usr/bin/env node
'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');

const source=fs.readFileSync(path.join(__dirname,'../public/app.js'),'utf8');
const start=source.indexOf('function accountStorageKey(u){');
const end=source.indexOf('\nfunction save(){',start);
assert(start>=0&&end>start,'account-scoped storage helpers are defined');
const helpers=source.slice(start,end);
const DEFAULT={profile:{name:'',theme:'dark'},notes:{},prayers:[],bookmarks:{},history:[],presentationHistory:[],ministry:{timer:{running:false,startedAt:null,elapsedMs:0}}};
function makeHarness(){
  const data=new Map(),toasts=[];let cleared=0;
  const merge=(target,source)=>{for(const key of Object.keys(source||{})){const value=source[key];if(value&&typeof value==='object'&&!Array.isArray(value)&&target[key]&&typeof target[key]==='object'&&!Array.isArray(target[key]))merge(target[key],value);else target[key]=value}return target};
  const context={
    LS:'kingdomBible.v1',activeStorageKey:'kingdomBible.v1',DEFAULT,
    state:JSON.parse(JSON.stringify(DEFAULT)),selectedVerse:{ref:'Psalm 23:1'},searchState:{query:'old',results:[1]},
    bookCache:new Map([['kjv:0',{}]]),bookPending:new Map([['kjv:0',Promise.resolve()]]),serviceTimerInterval:7,
    localStorage:{getItem:key=>data.has(key)?data.get(key):null,setItem:(key,value)=>data.set(key,String(value)),removeItem:key=>data.delete(key)},
    cloneDefault:()=>JSON.parse(JSON.stringify(DEFAULT)),
    deepMerge:merge,
    loadState(key='kingdomBible.v1'){try{return merge(JSON.parse(JSON.stringify(DEFAULT)),JSON.parse(data.get(key)||'{}'))}catch{return JSON.parse(JSON.stringify(DEFAULT))}},
    clearInterval:id=>{if(id===7)cleared++},
    toast:(...args)=>toasts.push(args),
  };
  vm.createContext(context);
  vm.runInContext(`${helpers}\nglobalThis.accountStorageKey=accountStorageKey;globalThis.switchAccountStorage=switchAccountStorage;`,context,{filename:'account-storage.js'});
  return{context,data,toasts,get cleared(){return cleared}};
}

const h=makeHarness(),c=h.context;
const legacy={notes:{'John 3:16':{text:'Old unassigned note'}},prayers:[{title:'Old local prayer'}],bookmarks:{'Psalm 23:1':true}};
h.data.set('kingdomBible.v1',JSON.stringify(legacy));c.state=c.deepMerge(c.cloneDefault(),legacy);
assert.equal(c.accountStorageKey({id:'user-A'}),'kingdomBible.v1:user-A','the account identifier selects a stable local namespace');
assert.equal(c.switchAccountStorage({id:'user-A'}),true,'sign-in switches into the account-specific namespace');
assert.deepEqual(Array.from(c.state.prayers),[],'pre-existing unassigned local data is not silently assigned to the first account');
const savedLegacy=JSON.parse(h.data.get('kingdomBible.v1'));
assert.equal(savedLegacy.notes['John 3:16'].text,'Old unassigned note','legacy notes remain preserved in their original device-local namespace');
assert.equal(savedLegacy.prayers[0].title,'Old local prayer','legacy prayers remain preserved separately from the new account');
c.state.notes={'John 3:16':{text:'Account A private note'}};c.state.prayers=[{title:'Account A prayer'}];
assert.equal(c.switchAccountStorage({id:'user-B'}),true,'switching accounts saves the old account before loading the next');
assert.deepEqual(Array.from(Object.keys(c.state.notes)),[],'account B cannot see account A notes');
assert.deepEqual(Array.from(c.state.prayers),[],'account B cannot see account A prayers');
assert.equal(JSON.parse(h.data.get('kingdomBible.v1:user-A')).notes['John 3:16'].text,'Account A private note','account A data is saved under account A only');
assert.equal(h.cleared,1,'switching accounts clears the old account timer repaint interval');
assert.equal(c.selectedVerse,null,'selected verse context is cleared on an account switch');
assert.equal(c.searchState.query,'','search state is cleared on an account switch');
assert.equal(c.bookCache.size,0,'translation cache is cleared when account context changes');
assert(h.toasts.some(entry=>String(entry[0]).includes('separate for each account')),'switching between signed-in accounts explains the privacy boundary');
c.state.notes={'Romans 8:28':{text:'Account B note'}};
c.switchAccountStorage({id:'user-A'});
assert.equal(c.state.notes['John 3:16'].text,'Account A private note','returning to account A restores only account A data');
assert.equal(c.state.notes['Romans 8:28'],undefined,'account B data remains inaccessible from account A');
c.switchAccountStorage(null);
assert.equal(c.activeStorageKey,'kingdomBible.v1','sign-out returns to the unassigned local namespace');
assert.equal(c.state.notes['John 3:16'].text,'Old unassigned note','sign-out restores only the pre-existing unassigned device data');
assert.equal(c.state.notes['Romans 8:28'],undefined,'signed-in account B data is not exposed in the unassigned profile');
assert.deepEqual(Array.from(c.state.prayers),[{title:'Old local prayer'}],'sign-out restores the separately preserved legacy device data');
assert.equal(c.switchAccountStorage(null),false,'reapplying the current signed-out identity does not discard unsaved state');
const admin={role:'admin',email:'Admin@Example.com'};
assert.equal(c.accountStorageKey(admin),'kingdomBible.v1:admin%3Aadmin%40example.com','the configured administrator has a stable account namespace even though the admin session has no user id');
assert.notEqual(c.accountStorageKey(admin),'kingdomBible.v1','an administrator must never fall back to the unassigned legacy device data');
c.switchAccountStorage(admin);
assert.equal(c.state.notes['John 3:16'],undefined,'the administrator cannot see unassigned legacy notes');
c.state.notes={'Proverbs 3:5':{text:'Admin-only local note'}};
c.switchAccountStorage({id:'user-A'});
assert.equal(c.state.notes['Proverbs 3:5'],undefined,'member accounts cannot see administrator-local notes');
c.switchAccountStorage(null);
assert.equal(c.state.notes['John 3:16'].text,'Old unassigned note','administrator sign-out restores legacy data without moving it');
assert.equal(c.accountStorageKey({id:'user/one'}),'kingdomBible.v1:user%2Fone','special characters cannot collide with key delimiters');
assert(source.includes('switchAccountStorage(u);'),'the account callback applies storage isolation before rendering account details');
assert(source.includes('localStorage.removeItem(activeStorageKey)'),'Clear local data removes only the active account namespace');
assert(!/localStorage\.removeItem\(LS\)/.test(source),'clearing one account cannot erase or expose another account’s local data');
console.log('✓ Local notes, prayers, history, and settings stay isolated across mocked account switches');
