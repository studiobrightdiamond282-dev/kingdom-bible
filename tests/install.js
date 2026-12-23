#!/usr/bin/env node
'use strict';
const assert=require('assert');
const fs=require('fs');
const path=require('path');
const PwaInstall=require('../public/pwa-install.js');

function fakeWindow({standalone=false,referrer='',userAgent=''}={}){
  const listeners={};
  const env={
    navigator:{standalone,userAgent},
    document:{referrer},
    matchMedia:query=>({matches:standalone&&query==='(display-mode: standalone)'}),
    addEventListener:(name,fn)=>{(listeners[name]||(listeners[name]=[])).push(fn)},
    emit:(name,event={})=>(listeners[name]||[]).forEach(fn=>fn(event)),
  };
  return env;
}

function check(name,fn){
  try{fn();console.log('  PASS',name)}
  catch(error){console.error('  FAIL',name,error.message);process.exitCode=1}
}

(async()=>{
  console.log('\n--- PWA install experience ---');
  check('detects an already-installed standalone app',()=>{
    assert.equal(PwaInstall.isInstalled(fakeWindow({standalone:true})),true);
  });
  check('detects an Android Trusted Web Activity referrer',()=>{
    assert.equal(PwaInstall.isInstalled(fakeWindow({referrer:'android-app://app.kingdombible.app'})),true);
  });
  check('does not claim an app is installed in a regular browser tab',()=>{
    assert.equal(PwaInstall.isInstalled(fakeWindow()),false);
  });

  const unavailable=PwaInstall.create(fakeWindow());
  unavailable.start();
  check('offers manual help when the browser provides no native prompt',()=>{
    assert.deepEqual(unavailable.state(),{installed:false,canPrompt:false});
  });
  assert.equal((await unavailable.prompt()).outcome,'unavailable');

  const promptWindow=fakeWindow();
  const promptManager=PwaInstall.create(promptWindow);
  const states=[];
  promptManager.start(state=>states.push(state));
  let prevented=false,promptCalls=0;
  promptWindow.emit('beforeinstallprompt',{
    preventDefault(){prevented=true},
    prompt(){promptCalls++;return Promise.resolve()},
    userChoice:Promise.resolve({outcome:'accepted'}),
  });
  check('captures an install event and exposes the real browser prompt',()=>{
    assert(prevented);
    assert.deepEqual(promptManager.state(),{installed:false,canPrompt:true});
  });
  const pending=promptManager.prompt();
  check('calls the browser prompt immediately from the install-button gesture',()=>assert.equal(promptCalls,1));
  assert.equal((await pending).outcome,'accepted');
  check('marks the PWA installed after acceptance and hides install actions',()=>{
    assert.deepEqual(promptManager.state(),{installed:true,canPrompt:false});
    assert(states.some(s=>s.canPrompt)&&states.some(s=>s.installed));
  });

  const dismissedWindow=fakeWindow();
  const dismissed=PwaInstall.create(dismissedWindow);
  dismissed.start();
  dismissedWindow.emit('beforeinstallprompt',{
    preventDefault(){},prompt(){return Promise.resolve()},userChoice:Promise.resolve({outcome:'dismissed'}),
  });
  assert.equal((await dismissed.prompt()).outcome,'dismissed');
  check('does not mark a declined install as installed',()=>{
    assert.deepEqual(dismissed.state(),{installed:false,canPrompt:false});
  });

  const installedWindow=fakeWindow();
  const installed=PwaInstall.create(installedWindow);
  installed.start();
  installedWindow.emit('appinstalled');
  check('handles the browser appinstalled event and clears pending prompts',()=>{
    assert.deepEqual(installed.state(),{installed:true,canPrompt:false});
    assert.equal(installed.isInstalled(),true);
  });

  const app=fs.readFileSync(path.join(__dirname,'../public/app.js'),'utf8');
  const html=fs.readFileSync(path.join(__dirname,'../public/index.html'),'utf8');
  const sw=fs.readFileSync(path.join(__dirname,'../public/sw.js'),'utf8');
  const css=fs.readFileSync(path.join(__dirname,'../public/styles.css'),'utf8');
  check('hooks install events before Bible-index loading can delay page setup',()=>{
    const init=app.slice(app.indexOf('async function init()'),app.indexOf('function renderNav()'));
    assert(init.indexOf('preparePwaInstall();')<init.indexOf('await ensureBooksLoaded()'));
    assert(app.includes("fetch('/data/books.json')"),'the index loader uses the service-worker-cached URL');
    assert(html.indexOf('/pwa-install.js')<html.indexOf('/app.js'));
    assert(sw.includes("'/pwa-install.js'"));
  });
  check('replaces the Chrome/download-style toast with in-page instructions',()=>{
    assert(!app.includes('Use your browser menu and choose'));
    assert(app.includes('No separate download is needed'));
    assert(app.includes('How to install'));
  });
  check('does not show install controls once the app is installed',()=>{
    assert(app.includes('row.hidden=state.installed'));
    assert(app.includes('side.hidden=state.installed||!state.canPrompt'));
    assert(css.includes('.install-card[hidden],.setting-row[hidden]{display:none}'));
  });
  check('offers Android, embedded-browser, and iOS install guidance',()=>{
    assert(app.includes('android&&inApp'));
    assert(app.includes('iPhone|iPad|iPod'));
    assert(app.includes('Add to Home Screen'));
  });

  if(!process.exitCode)console.log('PWA install checks passed.');
})().catch(error=>{console.error(error.stack||error);process.exitCode=1});
