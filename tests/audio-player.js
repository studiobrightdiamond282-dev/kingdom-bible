#!/usr/bin/env node
'use strict';
/* Browserless contract checks for the persistent verse player. The Speech
   Synthesis double makes playback order, boundary stepping, preferences, and
   Media Session wiring deterministic without audio hardware or network access. */
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');

const source=fs.readFileSync(require.resolve('../public/audio-player.js'),'utf8');
const data=[
  {chapters:[['In the beginning.','And the earth.',''],['Chapter two, verse one.','Chapter two, verse two.']]},
  {chapters:[['Exodus begins.']]},
];
const books=[{id:0,name:'Genesis',chapters:2},{id:1,name:'Exodus',chapters:1}];
const prefs={speed:1,repeatMode:'off',repeatCount:3,sleepMinutes:0,studioVoice:'Fenrir',passageStartVerse:1,passageEndVerse:0,listeningPlanId:'',planProgress:{}};
const nodes=new Map();
function element(){return{innerHTML:'',textContent:'',value:'',hidden:false,disabled:false,onclick:null,onchange:null,oninput:null,onended:null,attrs:{},classList:{toggle(){},add(){},remove(){}},setAttribute(k,v){this.attrs[k]=v},querySelector(){return element()},querySelectorAll(){return[]}}}
const mount=element();mount.querySelector=selector=>{if(!nodes.has(selector))nodes.set(selector,element());return nodes.get(selector)};mount.querySelectorAll=()=>[];
const bodyClasses=new Set();
const sessionHandlers={};
const mediaSession={metadata:null,playbackState:'none',setActionHandler(name,handler){sessionHandlers[name]=handler}};
let activeUtterance=null,speechPaused=false,saveCount=0,quietSaveCount=0;
const synthesis={cancel(){},speak(utterance){activeUtterance=utterance;if(typeof utterance.onstart==='function')utterance.onstart()},pause(){speechPaused=true},resume(){speechPaused=false}};
class Utterance{constructor(text){this.text=text;this.rate=1;this.volume=1}}
const root={
  navigator:{onLine:true,mediaSession},
  document:{body:{classList:{add:name=>bodyClasses.add(name),remove:name=>bodyClasses.delete(name)}}},
  speechSynthesis:synthesis,SpeechSynthesisUtterance:Utterance,
  addEventListener(){},removeEventListener(){},
  MediaMetadata:class{constructor(value){Object.assign(this,value)}},
  URL:{createObjectURL:()=> 'blob:audio-test',revokeObjectURL(){}},
  Audio:class{},
  location:{origin:'https://example.test'},
  caches:{open:async()=>({match:async()=>null,put:async()=>{}})},
  Request:class{constructor(url){this.url=url}},
  Response:class{},
};
const context={window:root,navigator:root.navigator,Date,Math,Promise,console,setTimeout,clearTimeout,setInterval,clearInterval,URL,Request:root.Request,Response:root.Response,fetch:async()=>{throw new Error('network must not be used by device playback')}};
vm.createContext(context);
vm.runInContext(source,context,{filename:'audio-player.js'});
const player=root.KingdomAudioPlayer;
assert(player,'the audio player exports its public module');
const positions=[];
player.init({
  root:mount,books,translations:{kjv:'KJV'},loadBook:async(_translation,index)=>data[index],
  getPrefs:()=>prefs,save:()=>{saveCount++},saveQuiet:()=>{quietSaveCount++},
  getReader:()=>({book:0,chapter:1,translation:'kjv',lastVerse:1}),getMode:()=> 'device',
  setMode(){},parseRef:()=>null,toast:()=>{},planDefinitions:[],readPlan:()=>[],
  onVerse:location=>positions.push(location),
});
assert.equal(mount.hidden,true,'player stays hidden until the reader or user opens it');

(async()=>{
  await player.playChapter(0,1,1);
  assert(mount.innerHTML.includes('Audio Bible player'),'opening playback renders the persistent player shell');
  assert.equal(player.getState().playing,true,'device playback starts for a real bundled verse');
  assert.equal(player.getState().location.verse,1,'track starts at the requested verse');
  assert.equal(activeUtterance.text,'In the beginning.','device speech receives the exact bundled verse text');
  assert.equal(positions[0].ref,undefined,'verse callback receives only the canon position');
  assert.equal(positions[0].book,0);assert.equal(positions[0].chapter,1);assert.equal(positions[0].verse,1);
  assert(bodyClasses.has('audio-player-open'),'opening playback reserves visible space for the persistent player');
  assert.equal(typeof sessionHandlers.play,'function','Media Session play handler is registered');
  assert.equal(typeof sessionHandlers.pause,'function','Media Session pause handler is registered');
  assert.equal(typeof sessionHandlers.nexttrack,'function','Media Session skip-forward handler is registered');
  assert.equal(typeof sessionHandlers.previoustrack,'function','Media Session skip-back handler is registered');

  activeUtterance.onend();
  assert.equal(player.getState().location.verse,2,'end of one verse advances and highlights the next numbered verse');
  assert.equal(activeUtterance.text,'And the earth.','each device utterance contains only its canonical verse');
  await player.moveVerse(-1);
  assert.equal(player.getState().location.verse,1,'previous-verse navigation works inside a chapter');
  await player.moveVerse(1);
  assert.equal(player.getState().location.verse,2,'next-verse navigation works inside a chapter');
  await player.moveVerse(1);
  assert.equal(player.getState().location.chapter,2,'next-verse navigation crosses a chapter boundary');
  assert.equal(player.getState().location.verse,1,'boundary navigation lands on the first available verse');
  await player.moveVerse(-1);
  assert.equal(player.getState().location.chapter,1,'previous-verse navigation crosses back to the prior chapter');
  assert.equal(player.getState().location.verse,2,'previous-verse navigation skips an empty numbered verse without inventing text');

  const speed=mount.querySelector('#audioSpeed');speed.value='0.75';speed.onchange();
  assert.equal(prefs.speed,0.75,'0.75× speed persists to the audio preferences');
  const repeat=mount.querySelector('#audioRepeat');repeat.value='reflect';repeat.onchange();
  assert.equal(prefs.repeatMode,'reflect','Repeat & Reflect setting persists');
  assert.equal(prefs.repeatCount,3,'Repeat & Reflect defaults to three plays');
  const sleep=mount.querySelector('#audioSleep');sleep.value='5';sleep.onchange();
  assert(player.getState().sleepUntil>Date.now(),'sleep timer starts and exposes a countdown deadline');
  sleep.value='0';sleep.onchange();
  assert.equal(player.getState().sleepUntil,0,'sleep timer can be cancelled');
  assert(saveCount>=3,'user settings persist through the app adapter');
  assert(quietSaveCount>=3,'verse progress persists locally through the app adapter');

  mount.querySelector('#audioStop').onclick();
  assert.equal(player.getState().playing,false,'Stop halts speech');
  assert.equal(player.getState().visible,true,'Stop leaves the persistent player available');
  player.destroy();
  assert.equal(player.getState().visible,false,'destroy hides the player on account sign-out');
  assert(!bodyClasses.has('audio-player-open'),'destroy removes the player layout reservation');
  assert.equal(sessionHandlers.play,null,'sign-out clears Media Session handlers');
  console.log('✓ Audio player playback, verse boundaries, controls, persistence, Media Session, and sign-out cleanup');
})().catch(error=>{console.error(error.stack||error);process.exitCode=1});
