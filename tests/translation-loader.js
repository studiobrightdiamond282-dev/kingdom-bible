#!/usr/bin/env node
'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const app=fs.readFileSync(require.resolve('../public/app.js'),'utf8');
const start=app.indexOf('async function loadBook(');
const end=app.indexOf('/* Warm a whole translation',start);
assert(start>=0&&end>start,'reader data loader is present');
const loaderSource=app.slice(start,end);
const translationIds=['kjv','asv','web','bsb','dby','ylt','gnv'];
const TR=Object.fromEntries(translationIds.map(id=>[id,id.toUpperCase()]));
const books=JSON.parse(fs.readFileSync(require.resolve('../public/data/books.json'),'utf8')).books;
const fixture=tr=>JSON.parse(fs.readFileSync(require.resolve(`../public/data/bibles/${tr}/42.json`),'utf8'));
function context(fetch){
  const ctx={TR,books,bookCache:new Map(),bookPending:new Map(),fetch};
  vm.createContext(ctx);
  vm.runInContext(loaderSource,ctx,{filename:'app.loadBook'});
  return ctx;
}

(async()=>{
  for(const tr of translationIds){
    const expected=fixture(tr);
    const ctx=context(async url=>({ok:true,json:async()=>expected}));
    const loaded=await ctx.loadBook(tr,42);
    assert.strictEqual(loaded.translation,tr,`${tr} response is kept under its selected translation`);
    assert.strictEqual(loaded.chapters[2][15],expected.chapters[2][15],`${tr} John 3:16 is returned`);
    assert.strictEqual(ctx.bookCache.get(`${tr}:42`),loaded,`${tr} valid data is cached`);
  }

  let pendingResolve,calls=0;
  const concurrent=context(()=>{calls++;return new Promise(resolve=>{pendingResolve=resolve})});
  const a=concurrent.loadBook('kjv',42),b=concurrent.loadBook('kjv',42);
  pendingResolve({ok:true,json:async()=>fixture('kjv')});
  await Promise.all([a,b]);
  assert.strictEqual(calls,1,'concurrent reader/voice requests share a single fetch');

  const missing=context(async()=>({ok:false,status:404}));
  await assert.rejects(missing.loadBook('asv',42),/ASV John \(HTTP 404\)/,'missing ASV assets report a useful HTTP error');
  assert.strictEqual(missing.bookCache.size,0,'failed assets are not cached as Bible text');

  const wrong=context(async()=>({ok:true,json:async()=>fixture('kjv')}));
  await assert.rejects(wrong.loadBook('web',42),/WEB John data is incomplete or belongs to a different version/,
    'a KJV payload cannot silently pass as WEB');
  assert.strictEqual(wrong.bookCache.size,0,'mismatched translation payloads are not cached');

  const malformedFixture=fixture('kjv');malformedFixture.chapters[0][0]=null;
  const malformed=context(async()=>({ok:true,json:async()=>malformedFixture}));
  await assert.rejects(malformed.loadBook('kjv',42),/data is incomplete or belongs to a different version/,
    'malformed verse entries are rejected');
  assert.strictEqual(malformed.bookCache.size,0,'malformed book data is not cached');

  const unsupported=context(async()=>{throw new Error('fetch must not run for unknown editions')});
  await assert.rejects(unsupported.loadBook('niv',42),/Unsupported Bible translation/,
    'an unsupported version ID cannot fall back to KJV');
  console.log('✓ Reader loader fetches all seven editions and rejects missing, mismatched, and unsupported translation data');
})().catch(error=>{console.error(error);process.exitCode=1});
