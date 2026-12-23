#!/usr/bin/env node
'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const REF=require('../public/bible-ref.js');
const root=path.join(__dirname,'..');
const app=fs.readFileSync(path.join(root,'public/app.js'),'utf8');
const ids=['kjv','asv','web','bsb','dby','ylt','gnv'];
const TR=Object.fromEntries(ids.map(id=>[id,id.toUpperCase()]));
const books=JSON.parse(fs.readFileSync(path.join(root,'public/data/books.json'),'utf8')).books;
const start=app.indexOf('async function getVerse('),end=app.indexOf('/* One parser for everything',start);
const passageStart=app.indexOf('async function getPassage('),passageEnd=app.indexOf('function markRead(',passageStart);
const compareStart=app.indexOf('async function openCompare('),compareEnd=app.indexOf('async function loadXrefs(',compareStart);
assert(start>=0&&end>start&&passageStart>=0&&passageEnd>passageStart&&compareStart>=0&&compareEnd>compareStart,
  'reader verse, passage, and comparison helpers are present');
let failTranslation='',modalHtml='';const loads=[];
const context={
  TR,books,state:{reader:{translation:'kjv'}},
  parseRef:reference=>REF.parse(reference,books),
  esc:value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])),
  modal:html=>{modalHtml=html},
  loadBook:async(translation,book)=>{
    loads.push([translation,book]);
    if(!Object.prototype.hasOwnProperty.call(TR,translation))throw new Error(`Unsupported Bible translation "${translation}".`);
    if(translation===failTranslation)throw new Error(`Could not load ${TR[translation]} ${books[book].name} (HTTP 404).`);
    return JSON.parse(fs.readFileSync(path.join(root,'public/data/bibles',translation,`${book}.json`),'utf8'));
  }
};
vm.createContext(context);
vm.runInContext(app.slice(start,end),context,{filename:'app.getVerse'});
vm.runInContext(app.slice(passageStart,passageEnd),context,{filename:'app.getPassage'});
vm.runInContext(app.slice(compareStart,compareEnd),context,{filename:'app.openCompare'});

(async()=>{
  for(const id of ids){
    const verse=await context.getVerse('John 3:16',id);
    const corpus=JSON.parse(fs.readFileSync(path.join(root,'public/data/bible_'+id+'.json'),'utf8'));
    assert.strictEqual(verse.translation,id,`${id} compare lookup retains edition identity`);
    assert.strictEqual(verse.text,corpus.books[42][2][15],`${id} compare lookup uses its own John 3:16 text`);
    assert.strictEqual(verse.missing,false,`${id} John 3:16 is available`);
  }

  const omitted=await context.getVerse('John 5:4','asv');
  assert.strictEqual(omitted.missing,true,'an explicitly absent ASV verse is represented as missing, not KJV text');
  assert.strictEqual(omitted.text,'','missing edition text is not substituted');
  assert.strictEqual(await context.getPassage('John 5:3-5','asv'),null,
    'a range containing a source omission is refused as a whole instead of silently dropping the missing verse');
  assert.strictEqual((await context.getPassage('John 5:3','asv')).translation,'asv','an available passage still resolves in the selected edition');
  await assert.rejects(context.getVerse('John 3:16','niv'),/Unsupported Bible translation/,
    'unsupported editions fail through the reader comparison loader');

  await context.openCompare({ref:'John 3:16'});
  for(const id of ids)assert(modalHtml.includes(`${id.toUpperCase()}</span>`),`compare displays a dedicated ${id.toUpperCase()} row`);
  assert(modalHtml.includes('does not crosswalk differing versification'),'compare explains that numeric matches are not a versification crosswalk');

  await context.openCompare({ref:'2 Samuel 1:27'});
  assert(modalHtml.includes('This numbered verse is unavailable or omitted in this edition. No text was substituted.'),
    'compare marks Geneva native-numbering gaps rather than borrowing another edition');

  failTranslation='web';
  await context.openCompare({ref:'John 3:16'});
  assert(modalHtml.includes('Could not load WEB John (HTTP 404).'),'one failed translation appears as an edition-specific error instead of aborting comparison');
  assert(modalHtml.includes('For God so loved the world'),'other editions remain visible when one comparison asset fails');

  console.log('✓ Compare view keeps all seven edition identities and visibly marks omitted, native-numbered, and failed translation lookups');
})().catch(error=>{console.error(error);process.exitCode=1});
