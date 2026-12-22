#!/usr/bin/env node
'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const app=fs.readFileSync(path.join(__dirname,'../public/app.js'),'utf8');

assert(app.includes('presentationHistory:[]'),'presentation history has its own local state collection');
assert(!/state\.history\s*=/.test(app.slice(app.indexOf('function recordPresentation'),app.indexOf('function presentationDate'))),
  'presentation history must not overwrite Search history');
const match=app.match(/function recordPresentation\(v\)\{\n[\s\S]*?\n\}/);
assert(match,'the presentation recorder is defined');
let saved=0,refreshed=0;
const context={
  TR:{kjv:'KJV',asv:'ASV',web:'WEB'},
  PRESENTATION_HISTORY_LIMIT:40,
  state:{presentationHistory:[]},
  saveQuiet(){saved++},
  refreshPresentationHistory(){refreshed++}
};
vm.createContext(context);
vm.runInContext(`${match[0]}\nglobalThis.recordPresentation=recordPresentation;`,context);

context.recordPresentation({ref:'John 3:16',translation:'KJV',text:'For God so loved...',ts:100});
assert.equal(context.state.presentationHistory.length,1,'a Scripture send is recorded');
assert.equal(context.state.presentationHistory[0].ref,'John 3:16','the Bible reference is retained');
assert.equal(context.state.presentationHistory[0].translation,'kjv','the translation key is normalized');
assert.equal(context.state.presentationHistory[0].ts,100,'the send timestamp is retained');
assert.equal(Object.hasOwn(context.state.presentationHistory[0],'text'),false,'history stores metadata, not a duplicate copy of Scripture text');

context.recordPresentation({ref:'john 3:16',translation:'kjv',text:'For God so loved...',ts:200});
assert.equal(context.state.presentationHistory.length,1,'a re-send of the same reference is de-duplicated');
assert.equal(context.state.presentationHistory[0].ts,200,'the most recent send moves to the top of history');
const savedBeforeIgnored=saved;
context.recordPresentation({ref:'John 3:16',translation:'kjv',text:'',ts:300});
context.recordPresentation({ref:'John 3:16',translation:'kjv',text:'text',blank:true,ts:300});
context.recordPresentation({ref:'John 3:16',translation:'unknown',text:'text',ts:300});
assert.equal(saved,savedBeforeIgnored,'empty, blank-screen, and unsupported entries are ignored');

for(let i=0;i<45;i++)context.recordPresentation({ref:`Psalm ${i+1}`,translation:'web',text:'text',ts:400+i});
assert.equal(context.state.presentationHistory.length,40,'history is bounded to the most recent 40 distinct references');
assert.equal(context.state.presentationHistory[0].ref,'Psalm 45','new references appear first');
assert(refreshed>0,'saving history refreshes the Ministry history panel when it is visible');

assert(/if\(localDelivered\|\|hubDelivered\)\{[^}]*recordPresentation\(payload\)/.test(app),
  'only a locally or hub-delivered presentation is offered to the history recorder');
assert(app.includes('Recent presentations')&&app.includes('Bible references sent to the audience display'),
  'Ministry Mode labels the recent Bible presentation history clearly');
assert(app.includes('Present again')&&app.includes('getPassage(ref,translation)'),
  'history entries can be replayed after resolving the reference against the selected Bible translation');
assert(app.includes('id="clearPresentationHistory"')&&app.includes('Presentation history cleared'),
  'the local presentation history can be cleared');

console.log('✓ Ministry presentation history records distinct Bible references and supports verified replay');
