#!/usr/bin/env node
'use strict';
/* The independent browser-source feed only accepts its own message channel and
   renders user text with textContent, never HTML. */
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const source=fs.readFileSync(require.resolve('../public/feed.js'),'utf8');
const html=fs.readFileSync(require.resolve('../public/feed.html'),'utf8');
const sw=fs.readFileSync(require.resolve('../public/sw.js'),'utf8');
const stored={enabled:true,title:'<img src=x onerror=alert(1)>',text:'<script>bad()</script>Lyrics',theme:'light',updatedAt:100};
const elements={
  feedFrame:{hidden:true,className:'',classList:{toggle(){}}},
  feedTitle:{textContent:'',hidden:false},
  feedText:{textContent:''},
  feedDebug:{hidden:true},
};
const events={},listeners={};let channelName='';
class FakeBroadcastChannel{constructor(name){channelName=name}addEventListener(name,fn){listeners[name]=fn}close(){}}
const context={
  window:{BroadcastChannel:FakeBroadcastChannel,addEventListener:(name,fn)=>{events[name]=fn}},
  BroadcastChannel:FakeBroadcastChannel,
  document:{getElementById:id=>elements[id],body:{classList:{toggle(){}}}},
  localStorage:{getItem:key=>key==='kingdomLyricsFeed'?JSON.stringify(stored):null},
  location:{search:'?debug=1'},URLSearchParams,
};
vm.createContext(context);
vm.runInContext(source,context,{filename:'feed.js'});
assert.equal(channelName,'kingdom-lyrics-feed','feed subscribes only to its independent channel');
assert.equal(elements.feedFrame.hidden,false,'published text is shown');
assert.equal(elements.feedFrame.className,'light','theme is selected from the feed payload');
assert.equal(elements.feedTitle.textContent,stored.title,'heading is inserted as text, not markup');
assert.equal(elements.feedText.textContent,stored.text,'lyrics are inserted as text, not markup');
assert(!Object.hasOwn(elements.feedTitle,'innerHTML'),'receiver never writes HTML into the feed title');
assert(listeners.message,'feed subscribes to channel messages');
listeners.message({data:{enabled:false,title:'',text:'',theme:'transparent',updatedAt:101}});
assert.equal(elements.feedFrame.hidden,true,'a clear message hides the independent source');
assert.equal(elements.feedFrame.className,'transparent','blank feed keeps its chosen background theme');
assert(events.storage&&events.pageshow,'feed also restores from same-origin storage on reload and storage events');
assert(html.includes('id="feedText"')&&html.includes('/feed.js'),'standalone feed page has its own text surface and client');
assert(sw.includes("const LIVE=['/present','/remote','/feed.html']"),'lyrics browser source is network-only and cannot show stale feed content');
console.log('✓ independent lyrics / announcements feed receives only its own channel and renders safe text');
