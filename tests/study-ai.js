#!/usr/bin/env node
'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');

const source=fs.readFileSync(path.join(__dirname,'../public/app.js'),'utf8');
const indexSource=fs.readFileSync(path.join(__dirname,'../public/index.html'),'utf8');
assert(indexSource.indexOf('/app.js')<indexSource.indexOf('/study-fix.js'),'the runtime test covers the later-loaded Study fix');
const start=source.indexOf('async function answerStudy(q){');
const end=source.indexOf('\nfunction studySummary',start);
assert(start>=0&&end>start,'the account-AI client flow is defined');
const answerStudySource=source.slice(start,end);
const studyFixSource=fs.readFileSync(path.join(__dirname,'../public/study-fix.js'),'utf8');
const factStart=source.indexOf('function studyFactAnswer(q){');
const factEnd=source.indexOf('\nasync function answerLocalStudy(',factStart);
assert(factStart>=0&&factEnd>factStart,'the local factual-answer helper is defined');
const factSource=source.slice(factStart,factEnd);
const cardsStart=source.indexOf('function localStudyVerseCards(list){');
const cardsEnd=source.indexOf('\nfunction studyFactAnswer(',cardsStart);
const localStart=source.indexOf('async function answerLocalStudy(q,');
const localEnd=source.indexOf('\nasync function answerStudy(',localStart);
assert(cardsStart>=0&&cardsEnd>cardsStart&&localStart>=0&&localEnd>localStart,'the local Scripture fallback is defined');
const localFallbackSource=source.slice(cardsStart,cardsEnd)+'\n'+factSource+'\n'+source.slice(localStart,localEnd);
const escapeHtml=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
function harness({aiReady=true,fetchResponse,localResult='local'}={}){
  const box={innerHTML:'',querySelectorAll:()=>[]},localButton={onclick:null};
  const calls=[],localCalls=[];let saved=0;
  const context={
    window:{KingdomPremium:{config:()=>({aiReady})}},
    document:{querySelector:selector=>selector==='#aiMessages'?box:null},
    fetch:async(...args)=>{calls.push(args);return fetchResponse(...args)},
    esc:escapeHtml,
    $:selector=>selector==='#aiMessages'?box:selector==='#localStudyFallback'?localButton:null,
    $$:()=>[],
    TR:{kjv:'KJV'},
    parseRef:()=>null,
    getVerse:async(ref,translation='kjv')=>({ref,text:`Local Scripture text for ${ref}`,translation}),
    loadXrefs:async()=>({}),
    openReference:()=>{},
    state:{aiHistory:[],aiContext:{ref:'John 3:16',translation:'kjv'},reader:{translation:'kjv'}},
    today:()=> '2026-11-18',
    save:()=>{saved++},
    answerLocalStudy:async(...args)=>{localCalls.push(args);return localResult},
  };
  vm.createContext(context);
  vm.runInContext(`${answerStudySource}\nglobalThis.runAnswerStudy=answerStudy;`,context,{filename:'answerStudy.js'});
  return{context,box,localButton,calls,localCalls,get saved(){return saved}};
}

(async()=>{
  {
    const h=harness({fetchResponse:async(url,options)=>({ok:true,status:200,json:async()=>({ok:true,answer:'<script>alert("x")</script>\nRead Romans 8 in context.',remaining:24})})});
    await h.context.runAnswerStudy('Explain John 3:16');
    assert.equal(h.calls.length,1,'configured AI calls the same-origin account endpoint once');
    assert.equal(h.calls[0][0],'/api/ai/ask','the browser does not contact a provider directly');
    const requestBody=JSON.parse(h.calls[0][1].body);
    assert.equal(requestBody.question,'Explain John 3:16','the entered question is sent');
    assert.equal(requestBody.contextRef,'John 3:16','the reader-selected reference is sent without forwarding verse text');
    assert.equal(requestBody.translation,'kjv','the selected translation is included for accurate local citations');
    assert.deepEqual(Object.keys(requestBody).sort(),['contextRef','question','translation'],'only the question and bounded Scripture selection are sent');
    assert(h.box.innerHTML.includes('&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;'),'provider output is escaped before rendering');
    assert(!h.box.innerHTML.includes('<script>alert'),'provider HTML cannot become executable markup');
    assert(h.box.innerHTML.includes('24 QUESTIONS LEFT THIS MONTH'),'the server allowance is shown from its authoritative response');
    assert.equal(h.context.state.aiHistory[0].source,'ai','AI answers are labelled in saved history');
    assert.equal(h.saved,1,'a successful mocked answer is persisted locally');
  }
  {
    const h=harness({aiReady:false,fetchResponse:async()=>{throw Error('must not call network')}});
    await h.context.runAnswerStudy('Bible verses about faith');
    assert.equal(h.calls.length,0,'local mode does not send study questions to a provider');
    assert.equal(h.localCalls[0][0],'Bible verses about faith','local mode retains the reviewed study guide');
  }
  {
    const h=harness({fetchResponse:async()=>({ok:false,status:402,json:async()=>({ok:false,error:'Your AI allowance is exhausted'})})});
    await h.context.runAnswerStudy('Explain grace');
    assert(h.box.innerHTML.includes('monthly AI allowance is exhausted'),'quota denial is reported rather than silently presented as AI');
    assert.equal(h.localCalls.length,0,'quota denial waits for the reader to choose local fallback');
    await h.localButton.onclick();
    assert.equal(h.localCalls.length,1,'the reader can explicitly continue with local study');
    assert.match(h.localCalls[0][1],/does not use your monthly AI allowance/);
  }
  {
    const h=harness({fetchResponse:async()=>({ok:false,status:503,json:async()=>({ok:false,error:'provider offline'})})});
    await h.context.runAnswerStudy('What does John 3:16 mean?');
    assert.equal(h.localCalls.length,1,'provider failure falls back to the local study guide');
    assert.match(h.localCalls[0][1],/not an AI-generated answer/,'fallback is clearly distinguished from generative AI');
  }
  {
    const h=harness({fetchResponse:async()=>({ok:false,status:401,json:async()=>({ok:false,error:'Unauthorized'})})});
    await h.context.runAnswerStudy('Explain faith');
    assert.equal(h.localCalls.length,0,'an expired account session is not bypassed with a silent local answer');
    assert(h.box.innerHTML.includes('Reload the app and sign in again'),'session failure gives a clear recovery path');
  }
  {
    const h=harness({fetchResponse:async()=>({ok:false,status:503,json:async()=>({ok:false,error:'provider offline'})})});
    vm.runInContext(localFallbackSource,h.context,{filename:'app-local-study.js'});
    vm.runInContext(studyFixSource,h.context,{filename:'study-fix.js'});
    await h.context.window.answerStudy('WHO BETRAYED JESUS');
    assert(h.box.innerHTML.includes('Judas Iscariot'),'provider failure still produces the specific local answer');
    assert(h.box.innerHTML.includes('LOCAL SCRIPTURE ANSWER'),'provider fallback is not mislabeled as AI');
    assert.equal(h.context.state.aiHistory[0].source,'local','fallback is labelled as local in history');
  }
  {
    const h=harness({fetchResponse:async()=>({ok:true,status:200,json:async()=>({ok:true,answer:'Judas Iscariot betrayed Jesus.',remaining:24})})});
    const appHandler=h.context.window.answerStudy;
    vm.runInContext(studyFixSource,h.context,{filename:'study-fix.js'});
    assert.notEqual(h.context.window.answerStudy,appHandler,'the later-loaded fix installs an intent wrapper, not a local-only replacement');
    await h.context.window.answerStudy('WHO BETRAYED JESUS');
    assert.equal(h.calls.length,1,'the runtime function delegates to the authenticated app AI handler');
    assert.equal(h.calls[0][0],'/api/ai/ask','the runtime wrapper keeps provider calls on the same-origin API');
    assert(h.box.innerHTML.includes('AI STUDY AID'),'runtime API output remains labelled as AI');
  }
  {
    const h=harness({aiReady:false,fetchResponse:async()=>{throw Error('local mode must not call the API')}});
    vm.runInContext(factSource,h.context,{filename:'study-fact.js'});
    vm.runInContext(studyFixSource,h.context,{filename:'study-fix.js'});
    await h.context.window.answerStudy('WHO BETRAYED JESUS');
    assert.equal(h.calls.length,0,'local fact answers never contact the provider');
    assert(h.box.innerHTML.includes('Judas Iscariot'),'the local response directly names the betrayer');
    assert(h.box.innerHTML.includes('LOCAL SCRIPTURE ANSWER'),'the local fact is not presented as AI');
    assert(h.box.innerHTML.includes('Mark 14:10'),'the local answer includes a verifiable Bible citation');
    assert.equal(h.context.state.aiHistory[0].source,'local','local fact answers are correctly labelled in history');
  }
  console.log('✓ AI study keeps the authenticated API active after the later script, answers the Judas question locally, escapes output, and respects quota/session failures');
})().catch(error=>{console.error(error.stack||error);process.exitCode=1});
