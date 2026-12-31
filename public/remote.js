/* KINGDOM BIBLE — phone ministry remote (no dependencies) */
(function(){
'use strict';
const $=s=>document.querySelector(s);
const KEY='kingdomRemoteCode';
const HISTORY_KEY='kingdomRemoteHistory.v1';
const HISTORY_CLEAR_KEY='kingdomRemoteHistoryClearedAt.v1';
const HISTORY_LIMIT=12;
const TR={kjv:'King James Version',asv:'American Standard Version',web:'World English Bible',bsb:'Berean Standard Bible',dby:'Darby Bible',ylt:"Young's Literal Translation",gnv:'Geneva Bible'};
/* short badges for the live-now strip: 'King James Version' must never render as "VERSION" */
const TRS={kjv:'KJV',asv:'ASV',web:'WEB',bsb:'BSB',dby:'DBY',ylt:'YLT',gnv:'GNV'};
const trLabel=t=>TRS[t]||String(t||'').toUpperCase()||'—';
const escapeHtml=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function loadHistoryClearAt(){
  try{const value=Number(localStorage.getItem(HISTORY_CLEAR_KEY));return Number.isFinite(value)&&value>0?value:0}
  catch{return 0}
}
let historyClearedAt=loadHistoryClearAt();
function normalizeHistoryItem(item){
  const ref=String(item?.ref||'').trim().slice(0,80);
  if(!ref)return null;
  const rawTime=Number(item.presentedAt);
  return{ref,translation:TR[item.translation]?item.translation:'kjv',presentedAt:Number.isFinite(rawTime)&&rawTime>0?rawTime:Date.now()};
}
const historyKey=item=>String(item.ref||'').trim().toLowerCase()+'|'+String(item.translation||'kjv').toLowerCase();
function cleanHistory(items){
  const unique=new Map();
  for(const raw of Array.isArray(items)?items:[]){
    const item=normalizeHistoryItem(raw);if(!item||item.presentedAt<=historyClearedAt)continue;
    const key=historyKey(item),old=unique.get(key);
    if(!old||item.presentedAt>old.presentedAt)unique.set(key,item);
  }
  return[...unique.values()].sort((a,b)=>b.presentedAt-a.presentedAt).slice(0,HISTORY_LIMIT);
}
function loadHistory(){
  try{return cleanHistory(JSON.parse(localStorage.getItem(HISTORY_KEY)||'[]'))}
  catch{return[]}
}
/* Static deployments (e.g. Vercel) have no /api. Start pessimistic and let a real
   response prove otherwise, so a dead hub is never shown as a live connection. */
let hubOnline=false;
let code=(location.search.match(/[?&]code=([A-Za-z0-9]{4,6})/)||[])[1]||localStorage.getItem(KEY)||'';
let tr='kjv', es=null, books=[], busy=false, hubServerTime=0, history=loadHistory();

function toast(msg,kind){
  const t=$('#toast');t.textContent=msg;t.className='remote-toast show '+(kind||'');
  clearTimeout(toast._t);toast._t=setTimeout(()=>t.className='remote-toast',1900);
}
function rememberHubTime(value){const time=Number(value);if(Number.isFinite(time)&&time>hubServerTime)hubServerTime=time}
function historyTime(value){
  try{return new Intl.DateTimeFormat(undefined,{month:'short',day:'numeric',hour:'numeric',minute:'2-digit'}).format(new Date(value))}
  catch{return 'Recent'}
}
function renderHistory(){
  const root=$('#recentHistory');if(!root)return;
  root.innerHTML=history.length?history.map((item,index)=>`<button type="button" class="remote-history-item" data-history-index="${index}" aria-label="Present ${escapeHtml(item.ref)} again"><span><strong>${escapeHtml(item.ref)}</strong><small>${trLabel(item.translation)} · ${escapeHtml(historyTime(item.presentedAt))}</small></span><span class="remote-history-arrow" aria-hidden="true">↗</span></button>`).join(''):'<p class="remote-history-empty">No recently presented verses yet.</p>';
}
function saveHistory(){
  try{if(history.length)localStorage.setItem(HISTORY_KEY,JSON.stringify(history));else localStorage.removeItem(HISTORY_KEY)}catch{}
  renderHistory();
}
function replaceHistory(incoming){history=cleanHistory(incoming);saveHistory()}
function mergeHistory(incoming){history=cleanHistory([...(Array.isArray(incoming)?incoming:[]),...history]);saveHistory()}
function clearRecentHistory(){
  const button=$('#clearRecentHistory');if(button?.disabled)return;
  if(button)button.disabled=true;
  const latest=history.reduce((time,item)=>Math.max(time,item.presentedAt),Math.max(historyClearedAt,hubServerTime,Number(live?.ts)||0));
  if(latest>historyClearedAt){
    historyClearedAt=latest;
    try{localStorage.setItem(HISTORY_CLEAR_KEY,String(historyClearedAt))}catch{}
  }
  replaceHistory([]);
  if(button)button.disabled=false;
  toast('Recent Scriptures cleared','ok');
}
function rememberHistory(presentation){
  if(!presentation||presentation.blank)return;
  const item=normalizeHistoryItem({ref:presentation.ref,translation:presentation.translation,presentedAt:presentation.ts});
  if(!item||history[0]&&historyKey(history[0])===historyKey(item))return;
  mergeHistory([item]);
}
async function api(path,opts){
  let r;
  try{ r=await fetch(path,Object.assign({headers:{'Content-Type':'application/json'}},opts)); }
  catch{ hubOnline=false; throw new Error('Cannot reach the ministry hub'); }
  let d={};try{d=await r.json()}catch{}
  /* A successful status is not proof of a hub: a static host may return the app
     shell for unknown paths. The Node hub's JSON 401/400 responses are real hub
     replies, and /api/verse uses JSON 404 only for an unknown Scripture reference. */
  const isJson=/json/i.test(r.headers.get('content-type')||'');
  const verseMiss=path.startsWith('/api/verse')&&r.status===404&&isJson&&d.error==='Reference not found';
  const appError=[400,401].includes(r.status)&&isJson&&d.ok===false&&typeof d.error==='string';
  if(r.status>=500||!isJson||(r.status===404&&!verseMiss)){
    hubOnline=false;
    throw new Error('The ministry hub is not running on this address.');
  }
  if(!r.ok){
    hubOnline=verseMiss||appError;
    throw new Error(d.error||('HTTP '+r.status));
  }
  hubOnline=true;
  return d;
}
function setLink(on){$('#linkDot').className='remote-dot '+(on?'on':'')}
function showCtl(){ $('#pairPane').hidden=true; $('#ctlPane').hidden=false; }
function showPair(msg){ $('#pairPane').hidden=false; $('#ctlPane').hidden=true; if(msg)$('#pairMsg').textContent=msg; }

async function pair(){
  const c=(code||'').trim().toUpperCase();
  if(c.length<4)return showPair('Enter the 4–6 character service code shown on the presenter screen.');
  $('#pairBtn').disabled=true;$('#pairBtn').textContent='Connecting…';
  try{
    const session=await api('/api/session/status',{method:'POST',body:JSON.stringify({code:c})});
    rememberHubTime(session.serverTime);mergeHistory(session.presentationHistory);
    code=c;localStorage.setItem(KEY,c);showCtl();openStream();
    toast('Connected','ok');
  }catch(e){ showPair(hubOffline(e.message)); }
  finally{ $('#pairBtn').disabled=false;$('#pairBtn').textContent='Connect'; }
}
/* Give different repair steps for a public static site and a local LAN hub. */
function hubOffline(msg){
  if(hubOnline)return msg||'Could not connect.';
  const host=String(location.hostname||'').toLowerCase();
  const bareHost=host.startsWith('[')&&host.endsWith(']')?host.slice(1,-1):host;
  const octets=bareHost.split('.').map(Number);
  const privateIPv4=octets.length===4&&octets.every(n=>Number.isInteger(n)&&n>=0&&n<=255)&&
    (octets[0]===10||(octets[0]===192&&octets[1]===168)||(octets[0]===172&&octets[1]>=16&&octets[1]<=31));
  const local=bareHost==='localhost'||bareHost==='127.0.0.1'||bareHost==='::1'||privateIPv4;
  const prefix=msg?msg+' ':'';
  if(local)return prefix+'The local ministry hub is not responding. On the ministry PC run "npm start", open its LAN address, and keep the phone on the same Wi-Fi. Do not use localhost on the phone.';
  return prefix+'This address does not have the live ministry service. Open the Live Ministry Hub on the presenter, start a session there, then scan its fresh QR or use its full phone link. If the online hub is waking up, wait and reload. For a local service, run "npm start" and use the PC LAN address.';
}

function openStream(){
  if(es){es.close();es=null}
  try{ es=new EventSource('/api/stream?code='+encodeURIComponent(code)); }
  catch(e){ setLink(false); return; }
  es.addEventListener('hello',e=>{
    const snapshot=JSON.parse(e.data);rememberHubTime(snapshot.serverTime);setLink(true);mergeHistory(snapshot.presentationHistory);paint(snapshot.presentation);
  });
  es.addEventListener('presentation',e=>{setLink(true);paint(JSON.parse(e.data))});
  es.addEventListener('history',e=>replaceHistory(JSON.parse(e.data)));
  es.onopen=()=>setLink(true);
  es.onerror=()=>setLink(false);
}

async function act(action){
  if(busy)return{ok:false,error:'Another remote action is still being sent'};busy=true;
  try{
    const result=await api('/api/remote/action',{method:'POST',body:JSON.stringify({code,action})});
    if(result.ok!==true)throw new Error(result.error||'The ministry hub did not confirm the action');
    return{ok:true,result};
  }catch(e){
    const error=e.message||'Failed';toast(hubOffline(error),'err');return{ok:false,error};
  }finally{ setTimeout(()=>busy=false,120); }
}

/* live "on screen now" mirror */
let live={blank:true};
function paint(p){
  if(!p)return;
  live=p;
  rememberHistory(p);
  $('#nowText').textContent=p.blank?'(blank)':(p.text||'Nothing yet');
  $('#nowRef').textContent=p.blank?'':(p.ref||'')+' · '+trLabel(p.translation);
  if(p.theme)[...$('#themeSeg').children].forEach(b=>b.classList.toggle('on',b.dataset.theme===p.theme));
  const bb=document.querySelector('[data-act="blank"]');
  if(bb){bb.textContent=p.blank?'Show screen':'Blank screen';bb.classList.toggle('active',!!p.blank);bb.setAttribute('aria-label',p.blank?'Show the audience screen':'Blank the audience screen');bb.setAttribute('aria-pressed',String(!!p.blank))}
}
function currentTheme(){const on=$('#themeSeg .on');return on?on.dataset.theme:'royal'}
/* ---------- verse sending ---------- */
async function send(){
  const raw=$('#refInput').value.trim();
  const msg=$('#sendMsg');
  if(!raw){msg.textContent='Type a reference such as John 3:16';return}
  msg.textContent='Looking up…';
  let v;
  try{
    v=await api('/api/verse?ref='+encodeURIComponent(raw)+'&tr='+tr);
    if(v.translation!==tr)throw new Error(`The hub returned ${trLabel(v.translation)} instead of ${trLabel(tr)}. No verse was sent.`);
  }catch(e){
    msg.textContent=hubOnline?(e.message==='Reference not found'?`${trLabel(tr)} has no text for that numbered reference, or the passage contains a source omission.`:(e.message||'Reference not found. Try "John 3:16".')):hubOffline(e.message);
    return;
  }
  const result=await act({type:'presentation',payload:{
    ref:v.ref,label:v.label,text:v.text,verses:v.verses,
    book:v.book,chapter:v.chapter,verse:v.verse,verseEnd:v.verseEnd,
    translation:tr,theme:currentTheme(),blank:false
  }});
  if(!result.ok){msg.textContent=result.error||'The selected edition could not be confirmed. No verse was sent.';return}
  msg.textContent='Sent to screen';toast('Sent to screen','ok');
  $('#refInput').value='';$('#suggest').innerHTML='';
}

/* ---------- reference suggestions ---------- */
async function loadBooks(){ try{ books=(await api('/api/books')).books||[] }catch{ books=[] } }
function suggest(q){
  const box=$('#suggest');
  if(!q||!books.length)return box.innerHTML='';
  const s=q.toLowerCase().replace(/\./g,'').trim();
  const hit=books.filter(b=>{
    const n=b.name.toLowerCase();
    return n.startsWith(s)||b.abbr.toLowerCase().replace(/\./g,'')===s||(b.aliases||[]).some(x=>x.toLowerCase()===s);
  }).slice(0,5);
  box.innerHTML=hit.map(b=>`<button type="button" data-b="${b.name}">${b.name}</button>`).join('');
  [...box.children].forEach(el=>el.onclick=()=>{
    $('#refInput').value=el.dataset.b+' ';$('#suggest').innerHTML='';$('#refInput').focus();
  });
}

/* ---------- wiring ---------- */
$('#pairBtn').onclick=pair;
$('#codeInput').oninput=e=>{code=e.target.value.toUpperCase();e.target.value=code};
$('#codeInput').onkeydown=e=>{if(e.key==='Enter')pair()};
$('#sendBtn').onclick=send;
$('#refInput').oninput=e=>suggest(e.target.value);
$('#refInput').onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();send()}};
$('#leaveBtn').onclick=()=>{
  localStorage.removeItem(KEY);if(es)es.close();code='';
  showPair('');$('#codeInput').value='';setLink(false);toast('Disconnected');
};
document.addEventListener('click',e=>{
  const clear=e.target.closest('#clearRecentHistory');
  if(clear){e.preventDefault();clearRecentHistory();return;}
  const recent=e.target.closest('[data-history-index]');
  if(recent){
    const item=history[Number(recent.dataset.historyIndex)];if(!item)return;
    tr=item.translation;[...$('#trSeg').children].forEach(button=>button.classList.toggle('on',button.dataset.tr===tr));
    $('#refInput').value=item.ref;$('#sendMsg').textContent='';send();return;
  }
  const b=e.target.closest('[data-act]');
  if(b){
    const t=b.dataset.act;
    if(t==='blank')return act({type:'blank',blank:!live.blank});
    return act({type:t});
  }
  const th=e.target.closest('#themeSeg [data-theme]');
  if(th){
    [...$('#themeSeg').children].forEach(x=>x.classList.toggle('on',x===th));
    /* keep whatever verse is live, only change the look */
    return act({type:'presentation',payload:{
      ref:live.ref||'',label:live.label||'',text:live.text||'',verses:live.verses||[],
      book:live.book,chapter:live.chapter,verse:live.verse,verseEnd:live.verseEnd,
      church:live.church||'',translation:live.translation||tr,theme:th.dataset.theme,blank:!!live.blank
    }});
  }
  const trb=e.target.closest('#trSeg [data-tr]');
  if(trb){tr=trb.dataset.tr;[...$('#trSeg').children].forEach(x=>x.classList.toggle('on',x===trb));toast('Translation: '+tr.toUpperCase())}
});

/* ---------- boot ---------- */
(async function(){
  $('#codeInput').value=code;
  await loadBooks();
  renderHistory();
  if(code){
    try{ const session=await api('/api/session/status',{method:'POST',body:JSON.stringify({code})});rememberHubTime(session.serverTime);mergeHistory(session.presentationHistory);showCtl();openStream(); }
    catch{ showPair(hubOnline?'Previous session expired. Enter the current code.':hubOffline('')); }
  } else showPair(hubOnline?'Enter the service code shown in Ministry Mode.':hubOffline(''));
  if(!hubOnline)setLink(false);
  /* the hub may simply not have been started yet, so offer a way to try again
     without reloading the phone mid-service */
  const retry=$('#pairRetry');
  if(retry)retry.onclick=async()=>{
    retry.disabled=true;retry.textContent='Checking…';
    try{
      await loadBooks();
      const c=(code||'').trim();
      if(c){const session=await api('/api/session/status',{method:'POST',body:JSON.stringify({code:c})});rememberHubTime(session.serverTime);mergeHistory(session.presentationHistory);showCtl();openStream();}
      else showPair('The ministry hub is running. Enter the code shown on the presenter screen.');
    }catch(e){ showPair(hubOffline(e.message)); }
    finally{ retry.disabled=false;retry.textContent='Check again'; }
  };
})();
})();