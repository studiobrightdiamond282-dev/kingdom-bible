#!/usr/bin/env node
'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');

const source=fs.readFileSync(path.join(__dirname,'../public/app.js'),'utf8');
const start=source.indexOf('async function answerStudy(q){');
const end=source.indexOf('\nfunction studySummary',start);
assert(start>=0&&end>start,'the account-AI client flow is defined');
const answerStudySource=source.slice(start,end);
const escapeHtml=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
function harness({aiReady=true,fetchResponse,localResult='local'}={}){
  const box={innerHTML:''},localButton={onclick:null};
  const calls=[],localCalls=[];let saved=0;
  const context={
    window:{KingdomPremium:{config:()=>({aiReady})}},
    fetch:async(...args)=>{calls.push(args);return fetchResponse(...args)},
    esc:escapeHtml,
    $:selector=>selector==='#aiMessages'?box:selector==='#localStudyFallback'?localButton:null,
    state:{aiHistory:[],aiContext:{ref:'John 3:16'}},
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
    assert.equal(JSON.parse(h.calls[0][1].body).question,'Explain John 3:16','only the entered question is sent');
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
  console.log('✓ AI study uses the authenticated monthly endpoint, escapes responses, respects quota/session failures, and labels local fallback');
})().catch(error=>{console.error(error.stack||error);process.exitCode=1});
