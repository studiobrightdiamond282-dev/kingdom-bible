#!/usr/bin/env node
'use strict';
/* Voice Preacher Mode timing tests. These use a tiny Web Speech API/DOM double so
   the important contract is exercised without a browser: every interim frame is
   scanned, edge references use their fuses, and dispatch-time locking suppresses
   duplicate recogniser frames. */
const assert=require('assert');
const REF=require('../public/bible-ref.js');
const books=require('../public/data/books.json').books;

class Element{
  constructor(){this.className='';this.innerHTML='';this.textContent='';this.value='';this.onclick=null;this.onchange=null;this.classList={toggle:()=>{}};this.style={}}
  setAttribute(){}
}
const elements=new Map();
for(const id of ['voiceMic','voiceStatus','voiceHint','voiceTranscript','voiceLog','voiceTr','voiceLang','voiceMode','voiceNumStyle','voiceDevice','voiceMeterFill','voiceMeterHint'])elements.set('#'+id,new Element());
global.document={querySelector:s=>elements.get(s)||new Element()};
global.localStorage={getItem:()=>null,setItem:()=>{}};
global.location={hostname:'localhost'};
global.isSecureContext=true;
let recogniser=null;
class FakeSpeechRecognition{
  constructor(){recogniser=this}
  start(){this.started=true}
  stop(){this.stopped=true}
}
global.SpeechRecognition=FakeSpeechRecognition;
global.KingdomRef=REF;
delete require.cache[require.resolve('../public/voice.js')];
require('../public/voice.js');
const Voice=global.KingdomVoice;
Voice.settings.mode='auto'; // The timing tests exercise the instant-send path unless a mode is under test.
const hooks={books,present:hit=>{calls.push(hit);return Promise.resolve({ref:REF.format(hit,books)})},gotoVerse:()=>Promise.resolve({ref:'John 3:16'}),next:()=>Promise.resolve(),prev:()=>Promise.resolve(),blank:()=>Promise.resolve(),show:()=>Promise.resolve(),notify:()=>{}};
let calls=[];

function frame(text,isFinal=false){
  recogniser.onresult({resultIndex:0,results:[Object.assign({isFinal}, {'0':{transcript:text}})]});
}
function wait(ms){return new Promise(resolve=>setTimeout(resolve,ms))}
async function main(){
  Voice.bind(hooks);
  assert(['off','suggest','auto'].includes(Voice.settings.mode),'Voice Preacher Mode exposes one of the three supported follow modes');
  assert(Voice.cardHtml().includes('id="voiceMode"')&&Voice.cardHtml().includes('Suggest · stage for review')&&Voice.cardHtml().includes('Auto · send live'),'Voice Mode UI offers Off, Suggest, and Auto');

  /* Off keeps the transcript running but never executes Scripture or voice commands. */
  Voice.settings.mode='off';calls=[];Voice.start();frame('John 3:16 for the next point');
  assert.equal(calls.length,0,'Off mode never sends Scripture');
  assert(elements.get('#voiceTranscript').innerHTML.includes('John 3:16'),'Off mode still shows the live transcript');
  frame('next verse');
  assert.equal(calls.length,0,'Off mode is transcript-only, including voice commands');
  Voice.stop(true);

  /* Suggest prepares a preview without sending to On Air. */
  const suggested=[];
  Voice.bind(Object.assign({},hooks,{suggest:hit=>{suggested.push(hit);return Promise.resolve({ref:'John 3:16'})}}));
  Voice.settings.mode='suggest';calls=[];Voice.start();frame('John 3:16 for the next point');await wait(0);
  assert.equal(suggested.length,1,'Suggest mode stages the recognised passage');
  assert.equal(calls.length,0,'Suggest mode does not send the passage live');
  assert(elements.get('#voiceLog').innerHTML.includes('staged in Preview'),'Suggest mode explains where the passage went');
  Voice.stop(true);
  Voice.settings.mode='auto';
  Voice.bind(hooks);
  Voice.start();
  assert(recogniser,'Voice Mode started a recogniser double');

  /* More words after a complete verse means no pause/final result is needed. */
  frame('John 3:16 for the next point');
  assert.equal(calls.length,1,'a complete interim reference followed by speech dispatches immediately');
  Voice.stop(true);

  /* A verse at the edge gets only the 350 ms fuse. */
  calls=[];Voice.start();frame('John 3:16');
  assert.equal(calls.length,0,'edge verse waits for its short fuse');
  await wait(380);
  assert.equal(calls.length,1,'edge verse dispatches after 350 ms');
  Voice.stop(true);

  /* Chapter-only references get the longer 1.1 s hold for a following verse. */
  calls=[];Voice.start();frame('John 3');
  await wait(400);
  assert.equal(calls.length,0,'chapter-only reference is held while a verse may follow');
  await wait(760);
  assert.equal(calls.length,1,'chapter-only reference dispatches after 1.1 s');
  Voice.stop(true);

  /* Dispatch-time locking wins even when the first display send is still pending. */
  calls=[];Voice.start();
  frame('John 3:16 for the next point');
  frame('John 3:16 for the next point');
  assert.equal(calls.length,1,'the same verse is locked at dispatch and cannot fire twice');
  Voice.stop(true);

  /* A reference split across a recogniser restart is still resolved: Chrome ends
     a session on its own, and "the book of" must not be lost with it. */
  calls=[];Voice.start();
  const firstRun=recogniser;
  frame('the book of',true);
  firstRun.onend();                      /* Chrome closed the session itself */
  await wait(120);
  assert(recogniser&&recogniser!==firstRun,'the recogniser restarted with a fresh session');
  frame('John 3:16 for the next point');
  assert.equal(calls.length,1,'a reference spanning a recogniser restart still reaches the display');
  Voice.stop(true);

  /* Waiting for a reference must never throw the listening session away. */
  calls=[];Voice.start();
  const ended=recogniser;
  ended.onend();
  await wait(120);
  assert(recogniser&&recogniser!==ended,'the recogniser restarts promptly after an unexpected end');
  assert.equal(ended.stopped,undefined,'a restart never stops the recogniser it replaced');
  assert.equal(recogniser.stopped,undefined,'the live recogniser keeps listening');
  Voice.stop(true);

  /* ---- the book must survive "Jude verse five" ------------------------------
     Regression: the spoken word "verse" becomes a colon, so "jude:5" had no
     whitespace for the scanner and the book was DISCARDED, leaving a bare
     contextual "verse 5" that app.js resolved inside whatever was on screen —
     preaching Romans 8 and saying "Jude verse five" put ROMANS 8:5 up. */
  calls=[];Voice.start();
  frame('Jude verse five for the next point');
  assert.equal(calls.length,1,'Jude verse five reached the display');
  const jude=calls[0];
  assert.equal(jude.type,'ref','a named single-chapter book resolves as a full reference, not a bare verse');
  assert.equal(jude.chapter,1,'Jude has one chapter');
  assert.equal(jude.verse,5,'and it is verse 5');
  Voice.stop(true);

  /* The named book must travel to the display so a mismatch can be refused. */
  let seen=null;
  Voice.bind(Object.assign({},hooks,{gotoVerse:(v,ve,tr,bookHint)=>{seen={verse:v,book:bookHint};return Promise.resolve({ref:'x'})}}));
  calls=[];Voice.start();
  frame('John verse sixteen for the next point');
  assert(seen&&seen.verse===16,'verse 16 was passed to the display');
  assert(seen&&seen.book!=null,'the spoken book was passed to the display instead of being dropped');
  Voice.stop(true);

  /* Two different books at the same verse number must not be swallowed as
     duplicates of one another by the dedupe key. */
  Voice.bind(hooks);calls=[];Voice.start();
  frame('Jude verse five for the next point');
  frame('Philemon verse five for the next point');
  assert.equal(calls.length,2,'the same verse number in two books is not a duplicate');
  Voice.stop(true);

  /* A bare "verse 5" with no book still means the passage on the display. */
  Voice.bind(Object.assign({},hooks,{gotoVerse:(v,ve,tr,bookHint)=>{seen={verse:v,book:bookHint};return Promise.resolve({ref:'x'})}}));
  seen=null;calls=[];Voice.start();
  frame('now verse sixteen for the next point');
  assert(seen&&seen.verse===16,'a bare verse number still resolves inside the current passage');
  assert(seen&&seen.book==null,'with no book spoken, no book hint is invented');
  Voice.stop(true);

  /* ---- spoken numbers, alternatives, versions, prefetch (safe slice) ---- */
  const R2=require('../public/bible-ref.js');
  assert.equal(R2.parse('Genesis 13',books).verse,null,'default keeps Genesis 13 as chapter 13');
  assert.equal(R2.parse('Genesis 13',books).chapter,13,'default chapter is 13');
  const split=R2.parse('Genesis 13',books,{numberStyle:'split'});
  assert(split&&split.chapter===1&&split.verse===3,'split mode reads Genesis 13 as 1:3');
  assert.equal(R2.parse('Psalm 23',books,{numberStyle:'split'}).verse,null,'Psalms never split');
  assert.equal(R2.parse('Genesis chapter 13',books,{numberStyle:'split'}).verse,null,'explicit chapter never splits');
  const translations=['kjv','asv','web','bsb','dby','ylt','gnv'];
  assert.equal(R2.detectVersion('read it in the world english bible',translations),'web','spoken version detected');
  assert.equal(R2.detectVersion('read it in the Berean Standard Bible',translations),'bsb','new public-domain version detected');
  assert.equal(R2.detectVersion("read it in Young's Literal Translation",translations),'ylt','punctuated translation name detected');
  assert.equal(R2.detectVersion('our text for tonight',translations),null,'no version invented from plain speech');
  const unavailableLabels={NKJV:'NKJV','New King James Version':'NKJV',NIV:'NIV','New International Version':'NIV',ESV:'ESV','English Standard Version':'ESV',AMP:'AMP','Amplified Bible':'AMP'};
  for(const requested of Object.keys(unavailableLabels)){
    assert.equal(R2.detectVersion('read it in the '+requested,translations),null,requested+' must not silently map to a different translation');
    assert.equal(R2.detectUnavailableVersion('read it in the '+requested),unavailableLabels[requested],requested+' is identified as unavailable');
  }
  const spokenEditions=[
    ['kjv','King James Version'],['asv','American Standard Version'],['web','World English Bible'],
    ['bsb','Berean Standard Bible'],['dby','Darby Bible'],['ylt',"Young's Literal Translation"],['gnv','Geneva Bible']
  ];
  const spokenSelections=[];
  Voice.bind(Object.assign({},hooks,{present:(hit,tr)=>{spokenSelections.push(tr);return Promise.resolve({ref:REF.format(hit,books)})}}));
  for(const [id,name] of spokenEditions){
    Voice.stop(true);Voice.settings.tr='';Voice.start();frame(`John 3:16 in the ${name} for the next point`);
    assert.strictEqual(spokenSelections.at(-1),id,`Voice Mode resolves a spoken ${id.toUpperCase()} request to the matching edition`);
  }
  Voice.stop(true);
  const voiceWarnings=[];Voice.bind(Object.assign({},hooks,{notify:(message,type)=>voiceWarnings.push({message,type})}));calls=[];Voice.start();
  frame('Read John 3:16 in the NIV');
  assert.equal(calls.length,0,'an explicit request for an unavailable version blocks the otherwise valid reference');
  assert(elements.get('#voiceLog').innerHTML.includes('NIV is not bundled'),'Voice Mode visibly explains the unavailable edition');
  assert(voiceWarnings.some(x=>x.message.includes('no verse was sent')&&x.type==='error'),'Voice Mode reports that it sent no substituted verse');
  Voice.stop(true);
  Voice.bind(hooks);calls=[];Voice.start();
  recogniser.onresult({resultIndex:0,results:[Object.assign({isFinal:false},{length:2,'0':{transcript:'the lion 3 16 for the next point'},'1':{transcript:'John 3:16 for the next point'}})]});
  assert.equal(calls.length,1,'an alternative that resolves wins over a miss');
  assert.equal(calls[0]&&calls[0].book,42,'and it is John');
  Voice.stop(true);
  let warmed=null;
  Voice.bind(Object.assign({},hooks,{warmBook:(tr,bi)=>{warmed=bi}}));
  calls=[];Voice.start();
  frame('John 3:16 for the next point');
  assert.equal(warmed,42,'the spoken book is prefetched at parse time');
  Voice.stop(true);

  /* ---- preacher flow: Joshua 1:1 -> next -> previous, memory stays on ----
     Interim "next" must step immediately (not only on final results), and a
     repeated verse must re-display after the 6 s memory window. */
  const R3=require('../public/bible-ref.js');
  assert.equal(R3.command('next'), 'next', 'bare "next" is a command');
  assert.equal(R3.command('previous'), 'prev', 'bare "previous" is a command');
  assert.equal(R3.command('the next thing Jesus said was wonderful'), null, 'preaching prose is never a command');
  const flow={presented:[],nexted:0,preved:0};
  Voice.bind({
    books,
    present:hit=>{flow.presented.push(hit);return Promise.resolve({ref:R3.format(hit,books)})},
    gotoVerse:()=>Promise.resolve({ref:'x'}),
    next:()=>{flow.nexted++;return Promise.resolve()},
    prev:()=>{flow.preved++;return Promise.resolve()},
    blank:()=>Promise.resolve(),show:()=>Promise.resolve(),notify:()=>{},
  });
  Voice.start();
  frame('Joshua chapter one verse one says be strong');
  assert(flow.presented.length===1&&flow.presented[0].book===5&&flow.presented[0].chapter===1&&flow.presented[0].verse===1,'Joshua 1:1 displays from an interim frame');
  frame('next');
  assert.equal(flow.nexted,1,'interim "next" steps immediately');
  frame('previous');
  assert.equal(flow.preved,1,'interim "previous" steps immediately');
  Voice.stop(true);

  /* A final command must not fire again when restart-recovery scans its tail. */
  let nextCalls=0;
  Voice.bind({books,next:()=>{nextCalls++;return Promise.resolve({ok:true})},prev:()=>Promise.resolve({ok:true}),blank:()=>Promise.resolve({ok:true}),show:()=>Promise.resolve({ok:true}),notify:()=>{}});
  Voice.start();
  frame('next verse',true);
  await wait(0);
  assert.equal(nextCalls,1,'a final next-verse command runs once, not again from the tail scan');
  Voice.stop(true);

  /* A settled hub/local failure must not be reported as a successful spoken
     command; blank/show still confirm successful hook results. */
  const commandNotices=[];
  Voice.bind({
    books,
    present:hit=>Promise.resolve({ref:REF.format(hit,books)}),
    gotoVerse:()=>Promise.resolve({ref:'John 3:16'}),
    next:()=>Promise.resolve({ok:false,error:'End of Bible'}),
    prev:()=>Promise.reject(new Error('hub unavailable')),
    blank:()=>Promise.resolve({ok:true}),
    show:()=>Promise.resolve({ok:true}),
    notify:(message,type)=>commandNotices.push({message,type}),
  });
  Voice.start();
  frame('next');
  await wait(0);
  assert(elements.get('#voiceLog').innerHTML.includes('Next verse failed: End of Bible'),
    'a next boundary error is logged as a failure, not success');
  frame('previous');
  await wait(0);
  assert(elements.get('#voiceLog').innerHTML.includes('Previous verse failed: hub unavailable'),
    'a rejected previous hook is surfaced as a failure');
  frame('blank screen');
  await wait(0);
  assert(elements.get('#voiceLog').innerHTML.includes('Screen blanked (voice command)'),
    'a successful blank hook is logged');
  frame('show the verse');
  await wait(0);
  assert(elements.get('#voiceLog').innerHTML.includes('Verse restored (voice command)'),
    'a successful restore hook is logged');
  frame('stop listening');
  assert.equal(Voice.listening(),false,'spoken stop still shuts down the recogniser');
  assert.equal(recogniser.onresult,null,'stop clears late result callbacks');

  console.log('✓ Voice Preacher Mode interim timing, fuses, dedupe, restart recovery, spoken-book preservation, and command outcomes');
}
main().catch(err=>{console.error(err.stack||err);process.exitCode=1});
