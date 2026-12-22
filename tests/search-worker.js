#!/usr/bin/env node
'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const root=path.join(__dirname,'..');
const workerSource=fs.readFileSync(path.join(root,'public/search-worker.js'),'utf8');
const bookIndex=JSON.parse(fs.readFileSync(path.join(root,'public/data/books.json'),'utf8'));
const translationIds=['kjv','asv','web','bsb','dby','ylt','gnv'];
function makeWorker(fetch){
  const messages=[],ctx={fetch,postMessage:message=>messages.push(message)};
  ctx.self=ctx;vm.createContext(ctx);vm.runInContext(workerSource,ctx,{filename:'search-worker.js'});
  return{messages,handle:data=>ctx.self.onmessage({data})};
}
const last=(items,type)=>items.filter(message=>message.type===type).at(-1);
const jsonResponse=data=>({ok:true,status:200,json:async()=>data});

(async()=>{
  for(const translation of translationIds){
    const corpus=JSON.parse(fs.readFileSync(path.join(root,'public','data',`bible_${translation}.json`),'utf8'));
    const text=corpus.books[42][2][15],query=text.split(/\s+/).slice(0,5).join(' ');
    let corpusFetches=0,metadataFetches=0;
    const worker=makeWorker(async url=>{
      if(url==='/data/books.json'){metadataFetches++;return jsonResponse(bookIndex)}
      corpusFetches++;assert.strictEqual(url,`/data/bible_${translation}.json`);
      return jsonResponse(corpus);
    });
    await worker.handle({type:'search',query,translation,limit:1000});
    const result=last(worker.messages,'results');
    assert(result&&result.total>0,`${translation} index returns search results`);
    assert(result.results.some(hit=>hit.book===42&&hit.chapter===3&&hit.verse===16&&hit.translation===translation),
      `${translation} search points to its own John 3:16 text`);
    await worker.handle({type:'search',query:'everlasting life',translation});
    assert.strictEqual(corpusFetches,1,`${translation} corpus is cached after the first load`);
    assert.strictEqual(metadataFetches,1,'canonical book metadata is fetched only once per worker');
  }

  let unsupportedFetches=0;
  const unsupported=makeWorker(async()=>{unsupportedFetches++;throw new Error('unexpected fetch')});
  await unsupported.handle({type:'search',query:'faith',translation:'niv'});
  assert(last(unsupported.messages,'error').message.includes('Unsupported Bible translation'),
    'unsupported versions are reported by the worker');
  assert.strictEqual(unsupportedFetches,0,'unsupported version IDs are never interpolated into a data URL');

  const missing=makeWorker(async url=>url==='/data/books.json'?jsonResponse(bookIndex):{ok:false,status:404,json:async()=>({})});
  await missing.handle({type:'search',query:'faith',translation:'asv'});
  assert(last(missing.messages,'error').message.includes('HTTP 404'),'missing search assets produce an HTTP error');

  const mismatched=makeWorker(async url=>url==='/data/books.json'?jsonResponse(bookIndex):jsonResponse({key:'kjv',books:[]}));
  await mismatched.handle({type:'search',query:'faith',translation:'web'});
  assert(last(mismatched.messages,'error').message.includes('different version'),'mismatched corpora are rejected');

  const malformed=makeWorker(async url=>url==='/data/books.json'?jsonResponse(bookIndex):jsonResponse({key:'web',books:Array.from({length:66},()=>[null])}));
  await malformed.handle({type:'search',query:'faith',translation:'web'});
  assert(last(malformed.messages,'error').message.includes('incomplete'),'malformed verse arrays are rejected');

  const truncated=makeWorker(async url=>url==='/data/books.json'?jsonResponse(bookIndex):jsonResponse({
    key:'web',books:bookIndex.books.map(book=>Array.from({length:book.chapters-1},()=>['text']))
  }));
  await truncated.handle({type:'search',query:'faith',translation:'web'});
  assert(last(truncated.messages,'error').message.includes('incomplete'),'corpora missing canonical chapters are rejected');

  console.log('✓ Search worker indexes all seven selected editions and rejects unsupported, missing, mismatched, malformed, or truncated corpora');
})().catch(error=>{console.error(error);process.exitCode=1});
