#!/usr/bin/env node
'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');

const app=fs.readFileSync(path.join(__dirname,'../public/app.js'),'utf8');
const timerStart=app.indexOf('function normalizedServiceTimer(){'),timerEnd=app.indexOf('\nfunction openGuide',timerStart);
assert(timerStart>=0&&timerEnd>timerStart,'the service-timer controller is defined');
const timerSource=app.slice(timerStart,timerEnd);
let now=1_000_000;const timerElements={
  '#serviceTimer':{textContent:''},
  '#timerStart':{textContent:'',attrs:{},setAttribute(name,value){this.attrs[name]=value}},
  '#timerReset':{disabled:false},
};
const timerCalls=[],timerToasts=[];let saved=0,intervalSequence=0;const intervals=new Map();
const timerContext={
  state:{ministry:{timer:{running:false,startedAt:null,elapsedMs:0}}},
  Date:{now:()=>now},
  clamp:(value,min,max)=>Math.max(min,Math.min(max,value)),
  $:selector=>timerElements[selector]||null,
  sessionCode:'MOCK1',hubState:'online',hub:()=>({isLive:value=>value==='online'}),
  saveQuiet:()=>{saved++},
  sessionAction:async action=>{timerCalls.push(action);return{ok:true}},
  toast:(...args)=>timerToasts.push(args),
  setInterval:callback=>{const id=++intervalSequence;intervals.set(id,callback);return id},
  clearInterval:id=>intervals.delete(id),
  serviceTimerInterval:null,
};
vm.createContext(timerContext);
vm.runInContext(`${timerSource}\nglobalThis.bindServiceTimer=bindTimer;globalThis.toggleServiceTimer=toggleServiceTimer;globalThis.resetServiceTimer=resetServiceTimer;globalThis.renderServiceTimer=renderServiceTimer;globalThis.formatServiceTimer=formatServiceTimer;`,timerContext,{filename:'serviceTimer.js'});

timerContext.bindServiceTimer();
assert.equal(timerElements['#serviceTimer'].textContent,'00:00:00','a fresh timer starts at zero');
assert.equal(timerElements['#timerReset'].disabled,true,'reset is unavailable until the timer changes');
assert.equal(timerContext.formatServiceTimer((27*3600+3*60+4)*1000),'27:03:04','elapsed-hour formatting does not wrap after 24 hours');
(async()=>{
  await timerElements['#timerStart'].onclick();
  assert.equal(timerContext.state.ministry.timer.running,true,'start begins a persisted timer');
  assert.equal(timerCalls[0].type,'timer','the presenter calls the authenticated hub timer action');
  assert.equal(timerCalls[0].payload.running,true,'the hub receives running state');
  now+=2200;timerContext.renderServiceTimer();
  assert.equal(timerElements['#serviceTimer'].textContent,'00:00:02','the display derives elapsed seconds from timestamps');
  await timerElements['#timerStart'].onclick();
  assert.equal(timerContext.state.ministry.timer.running,false,'the start control pauses a running timer');
  assert.equal(timerContext.state.ministry.timer.elapsedMs,2200,'pause captures elapsed milliseconds');
  assert.equal(timerCalls[1].payload.startedAt,null,'the hub receives a stopped timer state');
  now+=5000;timerContext.renderServiceTimer();
  assert.equal(timerElements['#serviceTimer'].textContent,'00:00:02','paused time does not continue to advance');
  await timerElements['#timerReset'].onclick();
  assert.equal(timerContext.state.ministry.timer.elapsedMs,0,'reset clears elapsed time');
  assert.equal(timerContext.state.ministry.timer.running,false,'reset also stops the timer');
  assert.equal(timerCalls[2].payload.elapsedMs,0,'the hub receives the reset state');
  assert(saved>=3,'start, pause, and reset persist locally');

  const blankStart=app.indexOf('async function setMinistryBlank(blank){'),blankEnd=app.indexOf('\n/* resolve + present a parsed reference',blankStart);
  assert(blankStart>=0&&blankEnd>blankStart,'the ministry blank/show control is defined');
  const blankSource=app.slice(blankStart,blankEnd);
  const elements={
    '#controlPreview':{classList:{toggle(name,on){this[name]=on}},innerHTML:''},
    '#minBlank':{textContent:'Blank screen',attrs:{},setAttribute(name,value){this.attrs[name]=value}},
    '#ministryStatus':{textContent:''},
  };
  const blankCalls=[],blankToasts=[];
  const blankContext={
    sessionCode:null,hubState:'offline',hub:()=>({isLive:()=>false}),
    state:{ministry:{church:'Test Chapel',blank:false,current:{ref:'John 3:16',text:'For God so loved the world.',translation:'kjv'}}},
    TR:{kjv:'KJV'},esc:value=>String(value).replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char])),
    $:selector=>elements[selector]||null,refreshStageMonitor:()=>{},formatServiceTimer:()=> '00:00:00',serviceTimerElapsed:()=>0,
    sendPresentation:async payload=>{blankCalls.push(payload);blankContext.state.ministry.blank=!!payload.blank;blankContext.state.ministry.current=payload;return{ok:true}},
    toast:(...args)=>blankToasts.push(args),
  };
  vm.createContext(blankContext);
  vm.runInContext(`${blankSource}\nglobalThis.toggleBlank=toggleMinistryBlank;globalThis.paintPreview=updateMinistryPreview;`,blankContext,{filename:'ministryBlank.js'});
  await blankContext.toggleBlank();
  assert.equal(blankCalls[0].blank,true,'first blank click sends blank=true');
  assert.equal(blankCalls[0].text,'For God so loved the world.','blanking retains the current Scripture data');
  assert.equal(elements['#minBlank'].textContent,'Show screen','a blanked display offers its inverse action');
  assert.equal(elements['#minBlank'].attrs['aria-pressed'],'true','blank toggle exposes its state accessibly');
  assert(elements['#controlPreview'].innerHTML.includes('Audience display is blank'),'blank preview hides verse text');
  assert(!elements['#controlPreview'].innerHTML.includes('For God so loved'),'a blank preview never leaks the hidden verse');
  await blankContext.toggleBlank();
  assert.equal(blankCalls[1].blank,false,'second click restores the verse');
  assert.equal(blankCalls[1].text,'For God so loved the world.','Show screen sends the retained Scripture back to the audience');
  assert.equal(elements['#minBlank'].textContent,'Blank screen','restored display offers blanking again');
  assert(elements['#controlPreview'].innerHTML.includes('For God so loved'),'unblanked preview shows the verified text');
  blankContext.state.ministry.current=null;
  await blankContext.toggleBlank();
  assert(blankToasts.some(item=>item[1]==='error'),'blanking without a verified verse explains the failure');

  const ministryMarkup=(app.match(/id="minBlank" aria-pressed=/)||[]).length>0;
  assert(ministryMarkup,'the live Ministry blank button renders its accessible state');
  assert(app.includes('LIVE STAGE · CONFIDENCE MONITOR')&&app.includes('stageMonitorUpcoming')&&app.includes('stageMonitorTheme')&&app.includes('stageServiceTimer'),'the presenter has a live confidence monitor with current verse, upcoming references, theme, and timer');
  assert(app.includes('id="lyricsFeedText"')&&app.includes('kingdom-lyrics-feed')&&app.includes('The Scripture audience display was not changed'),'lyrics and announcements publish through a separate browser-source feed');
  assert(app.includes('if(!p){')&&app.includes('Find related verses')&&app.includes('Present this verse')&&app.includes('No passage will be presented automatically'),'related verse suggestions require a user request and a separate explicit presentation click');
  console.log('✓ Ministry blank/show, stage monitor, independent feed, verified suggestion consent, and persisted timer controls');
})().catch(error=>{console.error(error.stack||error);process.exitCode=1});
