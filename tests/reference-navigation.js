#!/usr/bin/env node
'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const REF=require('../public/bible-ref.js');
const root=path.join(__dirname,'..');
const app=fs.readFileSync(path.join(root,'public/app.js'),'utf8');
const start=app.indexOf('async function openReference(');
const end=app.indexOf('\nfunction openVerse',start);
assert(start>=0&&end>start,'edition-aware reference navigation is present');
assert(app.includes('openReference(q,translation)'),'typed reference searches retain their selected edition');
assert(app.includes('openReference(`${r.bookName} ${r.chapter}:${r.verse}`,r.translation)'),'clicked search results retain their source edition');
const books=JSON.parse(fs.readFileSync(path.join(root,'public/data/books.json'),'utf8')).books;
const TR={kjv:'KJV',asv:'ASV',web:'WEB',bsb:'BSB',dby:'DBY',ylt:'YLT',gnv:'GNV'};
const fixture=(tr,bi)=>JSON.parse(fs.readFileSync(path.join(root,'public/data/bibles',tr,`${bi}.json`),'utf8'));
const loads=[],navigations=[],messages=[],focuses=[];
const state={reader:{translation:'kjv',book:0,chapter:1,lastVerse:1}};
const context={
  TR,books,state,
  parseRef:reference=>REF.parse(reference,books),
  loadBook:async(tr,bi)=>{loads.push([tr,bi]);return fixture(tr,bi)},
  toast:(message,type)=>messages.push([message,type]),
  save:()=>{},navigate:route=>navigations.push(route),
  setTimeout:callback=>callback(),focusVerse:verse=>focuses.push(verse)
};
vm.createContext(context);vm.runInContext(app.slice(start,end),context,{filename:'app.openReference'});

(async()=>{
  await context.openReference('John 3:16','bsb');
  assert.deepStrictEqual(loads[0],['bsb',42],'search navigation loads the selected edition, not the reader default');
  assert.strictEqual(state.reader.translation,'bsb','reference navigation switches the reader to the result edition');
  assert.deepStrictEqual(navigations,['bible'],'a valid reference opens the Bible reader');
  assert.deepStrictEqual(focuses,[16],'the requested verse is focused after navigation');

  const before=state.reader.translation;
  await context.openReference('2 Samuel 1:27','gnv');
  assert.deepStrictEqual(loads[1],['gnv',9],'native-range validation uses the selected Geneva book');
  assert.strictEqual(state.reader.translation,before,'an unavailable Geneva verse does not change the current reader edition');
  assert.strictEqual(navigations.length,1,'an unavailable native reference does not navigate to a misleading verse');
  assert(messages.at(-1)[0].includes('GNV has no separately numbered 2 Samuel 1:27'),'native verse differences are explained to the reader');

  const loadCount=loads.length;
  await context.openReference('John 3:16','niv');
  assert.strictEqual(loads.length,loadCount,'unsupported versions are rejected before loading data');
  assert(messages.at(-1)[0].includes('Unsupported Bible translation'),'unsupported edition IDs fail visibly');

  console.log('✓ Search/reference navigation preserves edition identity and refuses out-of-range Geneva references');
})().catch(error=>{console.error(error);process.exitCode=1});
