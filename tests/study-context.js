#!/usr/bin/env node
'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const REF=require('../public/bible-ref.js');
const {buildStudyContext,extractReferences,formatStudyContext,queryTerms}=require('../server/study-context.js');

const data=path.join(__dirname,'../data');
const books=JSON.parse(fs.readFileSync(path.join(data,'books.json'),'utf8')).books;
const kjv=JSON.parse(fs.readFileSync(path.join(data,'bible_kjv.json'),'utf8'));
const parseRef=input=>REF.parse(input,books);

const question='WHO BETRAYED JESUS';
const terms=queryTerms(question);
assert(terms.original.includes('betray'),'relationship vocabulary is normalized for local retrieval');
const answerContext=buildStudyContext({question,books,bible:kjv,translation:'kjv',parseRef});
const answerText=formatStudyContext(answerContext);
assert(answerContext.references.includes('Matthew 10:4'),'natural who-question retrieves the passage that names Judas Iscariot');
assert(answerText.includes('Judas Iscariot, who also betrayed him.'),'retrieval contains the Bible text that directly identifies the betrayer');
assert(answerText.includes('Mark 14:10'),'retrieval includes the account of Judas going to the chief priests to betray Jesus');
assert(answerContext.passages.length<=10,'retrieval context remains bounded');
assert(answerContext.passages.every(verse=>verse.translation==='kjv'),'each citation keeps the requested translation');

const selectedVerseContext=buildStudyContext({
  question,
  contextRef:'John 3:16',
  books,
  bible:kjv,
  translation:'kjv',
  parseRef,
});
assert(selectedVerseContext.references.includes('John 3:16'),'reader-selected verse context is retained');
assert(selectedVerseContext.references.includes('Matthew 10:4'),'reader context does not suppress the natural-language question retrieval');

const referenceContext=buildStudyContext({
  question:'Explain John 3:16 in context',
  books,
  bible:kjv,
  translation:'kjv',
  parseRef,
});
assert(referenceContext.references.includes('John 3:16'),'typed Bible references are parsed and supplied to the model');
assert(referenceContext.references.includes('John 3:15')&&referenceContext.references.includes('John 3:17'),'reference retrieval includes surrounding verse context');
assert.deepEqual(extractReferences('Please explain First John 2:5',parseRef).map(item=>item.parsed.book),[61]);

for(const translation of ['asv','web','bsb','dby','ylt','gnv']){
  const bible=JSON.parse(fs.readFileSync(path.join(data,`bible_${translation}.json`),'utf8'));
  const context=buildStudyContext({question,books,bible,translation,parseRef});
  const text=formatStudyContext(context);
  assert(context.references.includes('Matthew 10:4'),`${translation.toUpperCase()} retrieves Matthew 10:4`);
  assert.match(text,/\b(?:Judas|Iudas)(?: the)? Iscariot(?:e)?\b/i,`${translation.toUpperCase()} preserves its local name spelling`);
}

const noMatch=buildStudyContext({question:'zebra xylophone',books,bible:kjv,translation:'kjv',parseRef});
assert.equal(noMatch.passages.length,0,'unmatched questions do not receive unrelated verses');
console.log('✓ Scripture retrieval answers natural-language actor questions with bounded, translation-labelled passages');
