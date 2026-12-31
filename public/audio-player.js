/* KINGDOM BIBLE — persistent Audio Bible player (device + Studio)
   Scripture text stays in the bundled, selected translation. The player never
   records a microphone; Studio receives only the verse text it is asked to read. */
(function(root){
'use strict';
const SPEEDS=[0.75,1,1.25,1.5];
const VOICES=['Aoede','Charon','Fenrir','Kore','Leda','Orus','Puck','Zephyr'];
const CACHE_NAME='kingdom-bible-studio-audio-v1';
const CACHE_PATH='/__kb_audio_cache_v1/';
const MAX_TEXT=3800;
const REPEAT_MODES=['off','verse','passage','reflect'];
let cfg={},playerRoot=null,track=null,audio=null,utterance=null,objectUrl='',auditionAudio=null,auditionUrl='',runId=0;
let isVisible=false,isPlaying=false,isPaused=false,isCollapsed=false,statusMessage='',activeSegment=null;
let sleepUntil=0,sleepTick=null,fadeTick=null,sleepFading=false,reflectTimer=null;
let cacheBusy=false,cacheCancelled=false,cacheStatus='',cacheProgress=0,cacheTotal=0;
let planQueue=null,planStartAt=0,initialised=false,onlineHandler=null,offlineHandler=null;

const $=(selector,scope=playerRoot)=>scope&&scope.querySelector(selector);
const $$=(selector,scope=playerRoot)=>scope?[...scope.querySelectorAll(selector)]:[];
const escapeHtml=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const clamp=(value,min,max)=>Math.max(min,Math.min(max,value));
function prefs(){return typeof cfg.getPrefs==='function'?cfg.getPrefs()||{}:{}}
function save(){try{if(typeof cfg.save==='function')cfg.save()}catch(e){}}
function saveQuiet(){try{if(typeof cfg.saveQuiet==='function')cfg.saveQuiet();else save()}catch(e){}}
function reader(){return typeof cfg.getReader==='function'?cfg.getReader()||{}:{}}
function bookList(){return Array.isArray(cfg.books)?cfg.books:[]}
function translationName(id){return cfg.translations&&cfg.translations[id]||String(id||'').toUpperCase()||'Bible'}
function currentMode(){return typeof cfg.getMode==='function'?cfg.getMode():'device'}
function setMode(mode){if(typeof cfg.setMode==='function')cfg.setMode(mode==='studio'?'studio':'device')}
function currentBookLabel(bi){return bookList()[bi]?.name||'Bible'}
function referenceOf(book,chapter,verse){return `${currentBookLabel(book)} ${chapter}:${verse}`}
function ensurePrefs(){
  const p=prefs();
  if(!SPEEDS.includes(Number(p.speed)))p.speed=1;
  if(!REPEAT_MODES.includes(p.repeatMode))p.repeatMode='off';
  if(!Number.isInteger(Number(p.repeatCount))||Number(p.repeatCount)<1||Number(p.repeatCount)>10)p.repeatCount=3;
  if(![0,5,10,15,30,60].includes(Number(p.sleepMinutes)))p.sleepMinutes=0;
  if(!VOICES.includes(p.studioVoice))p.studioVoice='Fenrir';
  if(!Number.isInteger(Number(p.passageEndVerse))||Number(p.passageEndVerse)<0)p.passageEndVerse=0;
  if(!p.passageRange||typeof p.passageRange!=='object'||Array.isArray(p.passageRange))p.passageRange=null;
  if(!p.planProgress||typeof p.planProgress!=='object'||Array.isArray(p.planProgress))p.planProgress={};
  return p;
}
function notify(message,type){try{if(typeof cfg.toast==='function')cfg.toast(message,type||'')}catch(e){}}
function isOnline(){return typeof navigator==='undefined'||navigator.onLine!==false}
function formatTime(seconds){
  const n=Math.max(0,Math.floor(Number(seconds)||0));
  return `${String(Math.floor(n/60)).padStart(2,'0')}:${String(n%60).padStart(2,'0')}`;
}
function formatRemaining(ms){
  const seconds=Math.max(0,Math.ceil(ms/1000));
  return `${String(Math.floor(seconds/60)).padStart(2,'0')}:${String(seconds%60).padStart(2,'0')}`;
}
function currentLocation(){
  if(track&&track.verses[track.index])return{book:track.book,chapter:track.chapter,verse:track.verses[track.index].n,translation:track.translation};
  const r=reader();return{book:Number(r.book)||0,chapter:Number(r.chapter)||1,verse:Number(r.lastVerse)||1,translation:r.translation||'kjv'};
}
function statusText(){
  if(statusMessage)return statusMessage;
  if(sleepFading)return 'Sleep timer · fading out';
  if(isPlaying)return currentMode()==='studio'?'Studio voice playing':'Device voice playing';
  if(isPaused)return 'Paused';
  if(track)return 'Ready';
  return 'Ready · choose a passage in the Bible reader';
}
function render(){
  if(!playerRoot)return;
  ensurePrefs();
  playerRoot.hidden=!isVisible;
  if(!isVisible)return;
  const p=prefs(),loc=currentLocation(),v=track&&track.verses[track.index],total=track?track.endIndex-track.startIndex+1:0;
  const position=track?clamp(track.index-track.startIndex,0,Math.max(0,total-1)):0;
  const planOptions=(cfg.planDefinitions||[]).map(x=>`<option value="${escapeHtml(x.id)}" ${p.listeningPlanId===x.id?'selected':''}>${escapeHtml(x.name)}</option>`).join('');
  const mode=currentMode();
  playerRoot.innerHTML=`<section class="audio-player${isCollapsed?' is-collapsed':''}" role="region" aria-label="Audio Bible player">
    <div class="audio-player-head">
      <div class="audio-player-title"><span class="audio-player-icon" aria-hidden="true">♫</span><div><strong>Audio Bible</strong><span id="audioPlayerStatus" role="status" aria-live="polite">${escapeHtml(statusText())}</span></div></div>
      <div class="audio-player-head-actions"><span class="pill audio-player-offline" id="audioOfflineState">${isOnline()?'Ready':'Offline'}</span><button id="audioCollapse" class="audio-mini-btn" type="button" aria-label="${isCollapsed?'Expand':'Collapse'} audio player">${isCollapsed?'⌃':'⌄'}</button></div>
    </div>
    <div class="audio-player-body" ${isCollapsed?'hidden':''}>
      <div class="audio-player-track">
        <div class="audio-player-reference" id="audioPlayerReference">${escapeHtml(v?referenceOf(track.book,track.chapter,v.n):'No passage selected')}</div>
        <div class="audio-player-translation" id="audioPlayerTranslation">${escapeHtml(v?translationName(track.translation):'Choose a verse or chapter to begin')}</div>
        <div class="audio-player-progress-wrap"><input id="audioVerseProgress" type="range" min="0" max="${Math.max(0,total-1)}" value="${position}" step="1" aria-label="Current verse progress" ${track?'':'disabled'}><div class="audio-player-progress-label"><span id="audioVerseCount">${track&&v?`Verse ${v.n} · ${position+1} of ${total}`:'Waiting for playback'}</span><span id="audioTimerCount">${sleepUntil?formatRemaining(sleepUntil-Date.now()):'Sleep timer off'}</span></div></div>
      </div>
      <div class="audio-player-controls" aria-label="Playback controls">
        <button type="button" id="audioPrev" class="audio-control-btn" aria-label="Previous verse" title="Previous verse">⏮</button>
        <button type="button" id="audioPlayPause" class="audio-control-btn audio-control-primary" aria-label="${isPlaying?'Pause':isPaused?'Resume':'Play'} audio">${isPlaying?'Ⅱ':isPaused?'▶':'▶'}</button>
        <button type="button" id="audioNext" class="audio-control-btn" aria-label="Next verse" title="Next verse">⏭</button>
        <button type="button" id="audioStop" class="audio-control-btn" aria-label="Stop playback" title="Stop">■</button>
        <label class="audio-control-select"><span>Speed</span><select id="audioSpeed" aria-label="Playback speed">${SPEEDS.map(x=>`<option value="${x}" ${Number(p.speed)===x?'selected':''}>${x}×</option>`).join('')}</select></label>
      </div>
      <div class="audio-player-options">
        <label class="audio-control-select"><span>Voice</span><select id="audioMode" aria-label="Audio voice mode"><option value="device" ${mode!=='studio'?'selected':''}>Device · offline capable</option><option value="studio" ${mode==='studio'?'selected':''}>Studio · online/account</option></select></label>
        <label class="audio-control-select"><span>Repeat</span><select id="audioRepeat" aria-label="Repeat mode"><option value="off" ${p.repeatMode==='off'?'selected':''}>Off</option><option value="verse" ${p.repeatMode==='verse'?'selected':''}>Current verse</option><option value="passage" ${p.repeatMode==='passage'?'selected':''}>Current passage</option><option value="reflect" ${p.repeatMode==='reflect'?'selected':''}>Repeat & Reflect</option></select></label>
        <label class="audio-control-select audio-repeat-count" ${p.repeatMode==='reflect'?'':'hidden'}><span>Reflect plays</span><select id="audioRepeatCount" aria-label="Repeat and reflect playback count">${[2,3,4,5,7,10].map(x=>`<option value="${x}" ${Number(p.repeatCount)===x?'selected':''}>${x} times</option>`).join('')}</select></label>
        <label class="audio-control-select"><span>Sleep timer</span><select id="audioSleep" aria-label="Sleep timer"><option value="0" ${!sleepUntil?'selected':''}>Off</option>${[5,10,15,30,60].map(x=>`<option value="${x}" ${sleepUntil&&Number(p.sleepMinutes)===x?'selected':''}>${x} min</option>`).join('')}</select></label>
        <button type="button" id="audioRangeSettings" class="secondary-btn small-btn">Passage & repeat settings</button>
        <button type="button" id="audioVoiceSettings" class="secondary-btn small-btn">Studio voices · audition</button>
      </div>
      <details class="audio-player-more"><summary>Offline audio and listening plans</summary>
        <div class="audio-more-grid">
          <div class="audio-cache-card"><strong>Studio book audio cache</strong><p id="audioCacheStatus">Cache one book at a time for offline Studio playback. This uses your available Studio allowance and local storage; it does not cache device speech.</p><div class="audio-cache-actions"><button type="button" id="audioCacheBook" class="secondary-btn small-btn" ${currentMode()==='studio'?'':'disabled'}>Save ${escapeHtml(currentBookLabel(loc.book))} offline</button><button type="button" id="audioClearBookCache" class="secondary-btn small-btn">Clear this book</button><button type="button" id="audioCancelCache" class="secondary-btn small-btn" ${cacheBusy?'':'hidden'}>Cancel</button></div>${cacheBusy?`<progress id="audioCacheProgress" max="${Math.max(1,cacheTotal)}" value="${cacheProgress}">${cacheProgress}/${cacheTotal}</progress>`:'<progress id="audioCacheProgress" max="100" value="0" hidden></progress>'}</div>
          <div class="audio-plan-card"><strong>Listening plan</strong><p>Listen through a day from an existing Bible reading plan. Completion saves locally first and syncs with your account when online.</p><div class="audio-plan-row"><select id="audioPlan" aria-label="Audio listening plan"><option value="">No plan selected</option>${planOptions}</select><button type="button" id="audioPlanListen" class="primary-btn small-btn" ${p.listeningPlanId?'':'disabled'}>Listen to today’s readings</button></div><p id="audioPlanStatus" class="audio-plan-status">${escapeHtml(planStatus())}</p></div>
        </div>
      </details>
      <p class="audio-player-footnote">Device speech uses voices available on this device and may work offline. Studio needs an account and server connection unless its audio is cached here. KINGDOM BIBLE does not record preacher audio.</p>
    </div>
  </section>`;
  bindControls();updateUI();
}
function planStatus(){
  const p=prefs(),id=p.listeningPlanId;if(!id)return 'Choose a plan to start an audio listening schedule.';
  const definition=(cfg.planDefinitions||[]).find(item=>item.id===id);
  if(!definition)return 'This listening plan is no longer available.';
  const progress=p.planProgress&&p.planProgress[id]||{};
  const start=Number(progress.startedAt)||Date.now();
  const day=clamp(Math.floor(Math.max(0,Date.now()-start)/86400000),0,Math.max(0,(Number(definition.days)||1)-1));
  const completed=progress.completed&&progress.completed[day];
  const refs=typeof cfg.readPlan==='function'?cfg.readPlan(id,day):[];
  return `Day ${day+1} of ${definition.days}${completed?' · completed':''}${refs.length?' · '+refs.join(', '):''}`;
}
function bindControls(){
  const collapse=$('#audioCollapse');if(collapse)collapse.onclick=()=>{isCollapsed=!isCollapsed;render()};
  const play=$('#audioPlayPause');if(play)play.onclick=()=>isPlaying?pause():isPaused?resume():playCurrent();
  const stopButton=$('#audioStop');if(stopButton)stopButton.onclick=stop;
  const prev=$('#audioPrev');if(prev)prev.onclick=()=>moveVerse(-1);
  const next=$('#audioNext');if(next)next.onclick=()=>moveVerse(1);
  const progress=$('#audioVerseProgress');if(progress)progress.onchange=()=>seekVerse(Number(progress.value));
  const speed=$('#audioSpeed');if(speed)speed.onchange=()=>changeSpeed(Number(speed.value));
  const mode=$('#audioMode');if(mode)mode.onchange=()=>changeMode(mode.value);
  const repeat=$('#audioRepeat');if(repeat)repeat.onchange=()=>{const p=ensurePrefs();p.repeatMode=REPEAT_MODES.includes(repeat.value)?repeat.value:'off';if(p.repeatMode==='reflect'&&!p.repeatCount)p.repeatCount=3;save();const count=$('.audio-repeat-count');if(count)count.hidden=p.repeatMode!=='reflect';statusMessage=p.repeatMode==='reflect'?`Repeat & Reflect · ${p.repeatCount||3} plays`:'Repeat mode updated';updateUI()};
  const repeatCount=$('#audioRepeatCount');if(repeatCount)repeatCount.onchange=()=>{const p=ensurePrefs();p.repeatCount=clamp(Number(repeatCount.value)||3,2,10);save();updateUI()};
  const sleepSelect=$('#audioSleep');if(sleepSelect)sleepSelect.onchange=()=>setSleepTimer(Number(sleepSelect.value)||0);
  const range=$('#audioRangeSettings');if(range)range.onclick=openRangeSettings;
  const voices=$('#audioVoiceSettings');if(voices)voices.onclick=openStudioVoices;
  const cache=$('#audioCacheBook');if(cache)cache.onclick=cacheCurrentBook;
  const clear=$('#audioClearBookCache');if(clear)clear.onclick=clearCurrentBookCache;
  const cancel=$('#audioCancelCache');if(cancel)cancel.onclick=()=>{cacheCancelled=true;cacheStatus='Stopping after the current audio file…';updateCacheStatus()};
  const plan=$('#audioPlan');if(plan)plan.onchange=()=>selectPlan(plan.value);
  const listen=$('#audioPlanListen');if(listen)listen.onclick=playPlanDay;
}
function changeMode(value){
  const wasPlaying=isPlaying,wasPaused=isPaused,index=track?.index;
  if(wasPlaying||wasPaused){runId++;clearPlaybackTimers();try{root.speechSynthesis?.cancel?.()}catch{}utterance=null;releaseAudio();isPlaying=false;isPaused=false}
  setMode(value);ensurePrefs();save();
  statusMessage=value==='studio'?(isOnline()?'Studio selected · server/account required':'Studio selected · cached clips only while offline'):'Device voice selected · availability depends on this device';
  if(track&&Number.isInteger(index))track.index=index;
  if(wasPlaying&&track){isPlaying=true;const id=++runId;void(value==='studio'?playStudioSegment(id,track.index):playDeviceVerse(id,track.index))}
  else if(wasPaused)isPaused=true;
  updateUI();
}
function show(){isVisible=true;isCollapsed=false;root.document?.body?.classList?.add('audio-player-open');render()}
function hide(){isVisible=false;root.document?.body?.classList?.remove('audio-player-open');render()}
function updateUI(){
  if(!playerRoot||!isVisible)return;
  const p=prefs(),v=track&&track.verses[track.index],ref=$('#audioPlayerReference'),tr=$('#audioPlayerTranslation'),count=$('#audioVerseCount'),range=$('#audioVerseProgress'),status=$('#audioPlayerStatus'),timer=$('#audioTimerCount'),offline=$('#audioOfflineState'),play=$('#audioPlayPause'),repeatCount=$('.audio-repeat-count');
  if(ref)ref.textContent=v?referenceOf(track.book,track.chapter,v.n):'No passage selected';
  if(tr)tr.textContent=v?`${translationName(track.translation)} · ${currentMode()==='studio'?'Studio':'Device'}`:'Choose a verse or chapter to begin';
  const total=track?track.endIndex-track.startIndex+1:0,position=track?clamp(track.index-track.startIndex,0,Math.max(0,total-1)):0;
  if(count)count.textContent=track&&v?`Verse ${v.n} · ${position+1} of ${total}`:'Waiting for playback';
  if(range){range.max=String(Math.max(0,total-1));range.value=String(position);range.disabled=!track}
  if(status)status.textContent=statusText();
  if(timer)timer.textContent=sleepUntil?`Sleep ${formatRemaining(sleepUntil-Date.now())}`:'Sleep timer off';
  if(offline){offline.textContent=isOnline()?'Online':'Offline';offline.classList.toggle('is-offline',!isOnline())}
  if(play){play.textContent=isPlaying?'Ⅱ':'▶';play.setAttribute('aria-label',isPlaying?'Pause audio':isPaused?'Resume audio':'Play audio')}
  if(repeatCount)repeatCount.hidden=p.repeatMode!=='reflect';
  const mode=$('#audioMode');if(mode)mode.value=currentMode();
  const repeat=$('#audioRepeat');if(repeat)repeat.value=p.repeatMode||'off';
  const speed=$('#audioSpeed');if(speed)speed.value=String(p.speed||1);
  const planStatusEl=$('#audioPlanStatus');if(planStatusEl)planStatusEl.textContent=planStatus();
  const plan=$('#audioPlan');if(plan)plan.value=p.listeningPlanId||'';
  const listen=$('#audioPlanListen');if(listen)listen.disabled=!p.listeningPlanId;
  updateCacheStatus();updateMediaSession();
}
async function createTrack(book,chapter,translation,startVerse=1,endVerse=0){
  const list=bookList(),bi=Number(book),ci=Number(chapter),tr=String(translation||reader().translation||'kjv').toLowerCase();
  if(!Number.isInteger(bi)||!list[bi]||!Number.isInteger(ci)||ci<1||ci>list[bi].chapters)throw new Error('Choose a real Bible book and chapter.');
  const data=await cfg.loadBook(tr,bi),raw=data.chapters[ci-1];
  if(!Array.isArray(raw)||!raw.length)throw new Error(`${translationName(tr)} ${list[bi].name} ${ci} is not available.`);
  const verses=raw.map((text,index)=>({n:index+1,text:typeof text==='string'?text:''}));
  const first=clamp(Number(startVerse)||1,1,verses.length),last=clamp(Number(endVerse)||verses.length,first,verses.length);
  const startIndex=Math.max(0,verses.findIndex(item=>item.n>=first));
  let endIndex=verses.length-1;for(let i=verses.length-1;i>=0;i--)if(verses[i].n<=last&&verses[i].text.trim()){endIndex=i;break}
  if(endIndex<startIndex)throw new Error('The selected passage has no verse text in this edition.');
  return{book:bi,chapter:ci,translation:tr,verses,startIndex,endIndex,index:startIndex,repeatNo:1};
}
async function playChapter(book,chapter,startVerse=1,endVerse=0){
  try{
    const same=track&&track.book===Number(book)&&track.chapter===Number(chapter)&&track.translation===(reader().translation||'kjv');
    if(same&&isPlaying){pause();return}
    if(same&&isPaused){resume();return}
    stopPlayback(false);
    const loc=reader(),p=ensurePrefs(),savedRange=p.passageRange&&p.passageRange.book===Number(book)&&p.passageRange.chapter===Number(chapter)?p.passageRange:null;
    const start=Number(savedRange?.start)||Number(startVerse)||Number(loc.lastVerse)||1;
    const end=Number(savedRange?.end)||Number(endVerse)||0;
    track=await createTrack(book,chapter,loc.translation||'kjv',start,end);
    track.index=track.startIndex;track.repeatNo=1;planQueue=null;statusMessage='';
    show();await playCurrent();
  }catch(error){statusMessage=String(error.message||error);show();updateUI();notify(statusMessage,'error')}
}
async function playPassage(ref,translation){
  const parsed=typeof cfg.parseRef==='function'?cfg.parseRef(ref):null;
  if(!parsed){statusMessage='This plan reference is not valid in the bundled Bible canon.';updateUI();return false}
  const p=await ensurePrefs();
  track=await createTrack(parsed.book,parsed.chapter,translation||reader().translation||'kjv',parsed.verse||1,parsed.verseEnd||0);
  track.index=track.startIndex;track.repeatNo=1;return true;
}
function currentVerse(){return track&&track.verses[track.index]||null}
function setCurrentIndex(index){
  if(!track)return;
  track.index=clamp(Number(index)||0,track.startIndex,track.endIndex);
  const verse=currentVerse();if(!verse)return;
  if(typeof cfg.onVerse==='function')try{cfg.onVerse({book:track.book,chapter:track.chapter,verse:verse.n,translation:track.translation})}catch(e){}
  const p=ensurePrefs();p.last={book:track.book,chapter:track.chapter,verse:verse.n,translation:track.translation};
  saveQuiet();statusMessage='';updateUI();
}
function nextPlayableIndex(from,direction){
  if(!track)return-1;
  for(let i=from;i>=track.startIndex&&i<=track.endIndex;i+=direction)if(track.verses[i]&&track.verses[i].text.trim())return i;
  return-1;
}
async function playCurrent(){
  if(!track){const r=reader();return playChapter(r.book,r.chapter,r.lastVerse||1)}
  if(isPaused)return resume();
  if(isPlaying)return;
  if(reflectTimer){clearTimeout(reflectTimer);reflectTimer=null}
  const i=nextPlayableIndex(track.index,1);
  if(i<0){statusMessage='No verse text is available to read in this passage.';updateUI();return}
  setCurrentIndex(i);isPlaying=true;isPaused=false;const id=++runId;updateUI();
  if(currentMode()==='studio')return playStudioSegment(id,i);
  return playDeviceVerse(id,i);
}
function playDeviceVerse(id,index){
  if(!('speechSynthesis'in root)||typeof root.SpeechSynthesisUtterance!=='function'){
    isPlaying=false;statusMessage='Device speech is unavailable in this browser. Try Studio while online or use a supported device voice.';updateUI();return false;
  }
  const v=track.verses[index];if(!v||!v.text.trim()){isPlaying=false;statusMessage='This numbered verse has no text in the selected edition.';updateUI();return false}
  let u;try{u=new root.SpeechSynthesisUtterance(v.text)}catch(error){isPlaying=false;statusMessage='Device speech could not start.';updateUI();return false}
  u.rate=Number(prefs().speed)||1;u.volume=1;utterance=u;
  u.onstart=()=>{if(id!==runId)return;isPlaying=true;isPaused=false;updateUI()};
  u.onend=()=>{if(id!==runId||sleepFading)return;utterance=null;void afterVerse(index,id)};
  u.onerror=event=>{if(id!==runId||sleepFading)return;utterance=null;isPlaying=false;isPaused=false;statusMessage=event&&event.error==='canceled'?'Playback stopped':'Device voice ended unexpectedly';updateUI()};
  try{root.speechSynthesis.cancel();root.speechSynthesis.speak(u)}catch(error){isPlaying=false;statusMessage='Device speech could not start. '+String(error.message||'');updateUI();return false}
  return true;
}
function segmentFor(index){
  if(!track)return null;
  const start=nextPlayableIndex(index,1);if(start<0)return null;
  const endLimit=prefs().repeatMode==='verse'?Math.min(track.endIndex,start):track.endIndex;
  let end=start,text='';
  for(let i=start;i<=endLimit;i++){
    const v=track.verses[i];if(!v||!v.text.trim())continue;
    const line=`Verse ${v.n}. ${v.text}`;
    if(text&&text.length+line.length+1>MAX_TEXT)break;
    if(!text&&line.length>MAX_TEXT)throw new Error('This verse is too long for a Studio audio request. Use device speech instead.');
    text+=(text?' ':'')+line;end=i;
  }
  return text?{startIndex:start,endIndex:end,text}:null;
}
function cacheRequest(trackInfo,segment,voice){
  const loc=trackInfo||track;if(!loc)return null;
  const first=loc.verses[segment.startIndex]?.n||1,last=loc.verses[segment.endIndex]?.n||first;
  const url=new URL(`${CACHE_PATH}${loc.translation}/${loc.book}/${loc.chapter}/${first}-${last}/${encodeURIComponent(voice)}.wav`,root.location.origin);
  return new Request(url.href);
}
async function audioCache(){if(!root.caches||typeof root.caches.open!=='function')throw new Error('This browser does not support offline audio storage.');return root.caches.open(CACHE_NAME)}
async function readCachedBlob(request){try{if(!request)return null;const cache=await audioCache(),response=await cache.match(request);return response?await response.blob():null}catch{return null}}
async function writeCachedBlob(request,blob){if(!request||!blob||!root.Response)return false;const cache=await audioCache();await cache.put(request,new root.Response(blob,{headers:{'Content-Type':'audio/wav'}}));return true}
async function fetchStudioBlob(text,voice){
  if(!isOnline())throw new Error('No internet connection. Studio audio works offline only when this passage is cached on this device.');
  const response=await fetch('/api/speak',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({text,voice})});
  if(!response.ok){let data={};try{data=await response.json()}catch{}throw new Error(data.error||`Studio voice unavailable (HTTP ${response.status})`)}
  const blob=await response.blob();if(!blob||!blob.size)throw new Error('Studio voice returned an empty audio file.');
  return blob;
}
function makeBoundaries(segment,duration){
  const weights=[];let total=0;
  for(let i=segment.startIndex;i<=segment.endIndex;i++){
    const verse=track.verses[i];if(!verse||!verse.text.trim())continue;
    const words=(verse.text.match(/[\p{L}\p{N}]+/gu)||[]).length;
    const weight=Math.max(1,words+2);weights.push({index:i,weight});total+=weight;
  }
  let cursor=0;return weights.map(item=>{const start=duration*(cursor/total);cursor+=item.weight;return{index:item.index,start,end:duration*(cursor/total)}});
}
async function waitForDuration(media){
  if(Number.isFinite(media.duration)&&media.duration>0)return;
  await new Promise(resolve=>{
    let done=false;const finish=()=>{if(done)return;done=true;clearTimeout(timer);media.removeEventListener('loadedmetadata',finish);media.removeEventListener('durationchange',finish);resolve()};
    const timer=setTimeout(finish,1800);media.addEventListener('loadedmetadata',finish,{once:true});media.addEventListener('durationchange',finish,{once:true});
  });
}
async function playStudioSegment(id,index){
  let segment;
  try{segment=segmentFor(index)}catch(error){statusMessage=error.message||String(error);isPlaying=false;updateUI();return false}
  if(!segment){isPlaying=false;statusMessage='No verse text is available to read in this passage.';updateUI();return false}
  activeSegment=segment;const voice=ensurePrefs().studioVoice||'Fenrir',request=cacheRequest(track,segment,voice);
  let blob=await readCachedBlob(request),fromCache=!!blob;
  if(!blob){
    try{blob=await fetchStudioBlob(segment.text,voice);await writeCachedBlob(request,blob).catch(()=>false)}
    catch(error){
      if(id!==runId)return false;
      const message=String(error.message||error);
      if('speechSynthesis'in root&&typeof root.SpeechSynthesisUtterance==='function'){
        statusMessage=`Studio unavailable · switching to device voice (${message})`;notify(statusMessage,'error');updateUI();return playDeviceVerse(id,index);
      }
      isPlaying=false;statusMessage=message;updateUI();return false;
    }
  }
  if(id!==runId)return false;
  try{
    objectUrl=root.URL.createObjectURL(blob);audio=new root.Audio(objectUrl);audio.preload='auto';audio.playbackRate=Number(prefs().speed)||1;audio.volume=1;
    audio.onloadedmetadata=()=>{if(id===runId)updateMediaSession()};
    audio.ontimeupdate=()=>{if(id!==runId||!audio)return;syncStudioVerse(audio.currentTime,audio.duration,segment);updateMediaSession()};
    audio.onended=()=>{if(id!==runId||sleepFading)return;const ended=segment.endIndex;releaseAudio();void afterVerse(ended,id)};
    audio.onerror=()=>{if(id!==runId)return;releaseAudio();isPlaying=false;statusMessage=fromCache?'Cached Studio audio could not be decoded.':'Studio audio could not be played by this browser.';updateUI()};
    await audio.play();isPlaying=true;isPaused=false;statusMessage=fromCache?'Playing cached Studio audio':'Studio voice playing · verse timing is estimated from passage length';updateUI();
    await waitForDuration(audio);updateMediaSession();
  }catch(error){releaseAudio();if(id!==runId)return false;isPlaying=false;statusMessage='Studio playback could not start: '+String(error.message||error);updateUI();return false}
  return true;
}
function syncStudioVerse(currentTime,duration,segment){
  if(!Number.isFinite(duration)||duration<=0)return;
  const boundaries=makeBoundaries(segment,duration),hit=boundaries.find(item=>currentTime>=item.start&&currentTime<item.end)||boundaries[boundaries.length-1];
  if(hit&&track&&track.index!==hit.index)setCurrentIndex(hit.index);
}
function releaseAudio(){
  if(audio){try{audio.pause();audio.removeAttribute('src');audio.load()}catch{}audio=null}
  if(objectUrl){try{root.URL.revokeObjectURL(objectUrl)}catch{}objectUrl=''}
  activeSegment=null;
}
function pause(){
  if(!isPlaying)return;
  isPlaying=false;isPaused=true;
  if(audio){try{audio.pause()}catch{}}
  if(utterance&&root.speechSynthesis){try{root.speechSynthesis.pause()}catch{}}
  statusMessage='Paused';updateUI();
}
function resume(){
  if(!isPaused)return playCurrent();
  isPaused=false;isPlaying=true;statusMessage='';
  try{if(audio){audio.playbackRate=Number(prefs().speed)||1;Promise.resolve(audio.play()).catch(error=>{isPlaying=false;isPaused=true;statusMessage='Could not resume Studio playback: '+String(error.message||error);updateUI()})}else if(root.speechSynthesis)root.speechSynthesis.resume()}catch(error){isPlaying=false;isPaused=true;statusMessage='Could not resume playback';}
  updateUI();
}
function clearPlaybackTimers(){if(reflectTimer){clearTimeout(reflectTimer);reflectTimer=null}}
function stopPlayback(keepVisible=true){
  runId++;clearPlaybackTimers();isPlaying=false;isPaused=false;sleepFading=false;
  try{if(root.speechSynthesis)root.speechSynthesis.cancel()}catch{}
  utterance=null;releaseAudio();
  if(!keepVisible){track=null;planQueue=null}
  statusMessage='Stopped';if(keepVisible)isVisible=true;updateMediaSession();if(playerRoot&&isVisible)updateUI();else if(playerRoot&&!isVisible)playerRoot.hidden=true;
}
function stop(){planQueue=null;stopPlayback(true)}
function endOfRange(){return !track||track.index>=track.endIndex}
async function afterVerse(lastIndex,id){
  if(id!==runId||sleepFading||!track)return;
  isPlaying=false;isPaused=false;
  const mode=prefs().repeatMode||'off';
  if(mode==='verse'){
    const current=track.index;statusMessage='Repeating current verse';isPlaying=true;updateUI();return currentMode()==='studio'?playStudioSegment(id,current):playDeviceVerse(id,current);
  }
  if(lastIndex<track.endIndex){
    const next=nextPlayableIndex(lastIndex+1,1);
    if(next>=0){setCurrentIndex(next);isPlaying=true;isPaused=false;return currentMode()==='studio'?playStudioSegment(id,next):playDeviceVerse(id,next)}
  }
  if(mode==='passage'){
    const start=nextPlayableIndex(track.startIndex,1);if(start>=0){track.index=start;track.repeatNo=(track.repeatNo||1)+1;setCurrentIndex(start);isPlaying=true;statusMessage='Repeating current passage';updateUI();return currentMode()==='studio'?playStudioSegment(id,start):playDeviceVerse(id,start)}
  }
  if(mode==='reflect'){
    const p=ensurePrefs(),limit=clamp(Number(p.repeatCount)||3,2,10),played=Number(track.repeatNo)||1;
    if(played<limit){track.repeatNo=played+1;track.index=track.startIndex;const start=nextPlayableIndex(track.index,1);if(start>=0){track.index=start;setCurrentIndex(start);isPlaying=false;isPaused=true;statusMessage=`Reflect · play ${played} of ${limit} complete; resuming in 2 seconds`;updateUI();reflectTimer=setTimeout(()=>{if(id!==runId)return;isPaused=false;isPlaying=true;statusMessage='Repeat & Reflect';void(currentMode()==='studio'?playStudioSegment(id,start):playDeviceVerse(id,start))},2000);return}}
  }
  if(planQueue){await advancePlanQueue(id);return}
  isPlaying=false;isPaused=false;statusMessage='Passage complete';updateUI();
}
async function findCanonVerse(direction){
  if(!track)return null;
  const tr=track.translation,list=bookList();
  let book=track.book,chapter=track.chapter,verse=track.verses[track.index]?.n||1;
  /* Walk canonical coordinates instead of guessing a chapter length. This also
     skips edition-specific empty numbered verses without crossing the canon. */
  for(let attempts=0;attempts<40000;attempts++){
    verse+=direction<0?-1:1;
    if(direction<0&&verse<1){
      if(chapter>1)chapter--;
      else if(book>0){book--;chapter=list[book].chapters}
      else return null;
      const previous=await cfg.loadBook(tr,book);verse=(previous.chapters[chapter-1]||[]).length+1;continue;
    }
    if(book<0||book>=list.length)return null;
    const data=await cfg.loadBook(tr,book),chapterVerses=data.chapters[chapter-1]||[];
    if(direction>0&&verse>chapterVerses.length){
      if(chapter<list[book].chapters){chapter++;verse=0;continue}
      if(book<list.length-1){book++;chapter=1;verse=0;continue}
      return null;
    }
    const text=chapterVerses[verse-1];
    if(typeof text==='string'&&text.trim())return{book,chapter,verse};
  }
  return null;
}
async function moveVerse(direction){
  if(!track){const r=reader();try{track=await createTrack(r.book,r.chapter,r.translation,r.lastVerse||1,0);track.index=track.startIndex}catch(error){statusMessage=error.message||String(error);show();updateUI();return}}
  const wasPlaying=isPlaying,wasPaused=isPaused;runId++;clearPlaybackTimers();isPlaying=false;isPaused=false;try{if(root.speechSynthesis)root.speechSynthesis.cancel()}catch{}utterance=null;releaseAudio();
  const from=track.index+(direction<0?-1:1),local=from>=0&&from<track.verses.length&&from>=track.startIndex&&from<=track.endIndex&&track.verses[from].text.trim()?from:-1;
  if(local>=0){track.index=local;setCurrentIndex(local)}
  else{
    const next=await findCanonVerse(direction<0?-1:1);
    if(!next){statusMessage=direction<0?'Beginning of the Bible':'End of the Bible';updateUI();return}
    const oldTranslation=track.translation;track=await createTrack(next.book,next.chapter,oldTranslation,next.verse,0);track.startIndex=track.index;track.index=track.startIndex;
    if(prefs().repeatMode==='verse')track.endIndex=track.index;
    setCurrentIndex(track.index);
  }
  statusMessage='';show();
  if(wasPlaying){isPlaying=true;const id=++runId;void(currentMode()==='studio'?playStudioSegment(id,track.index):playDeviceVerse(id,track.index))}
  else if(wasPaused){isPaused=true;updateUI()}
  else updateUI();
}
function seekVerse(position){
  if(!track)return;
  const index=clamp(track.startIndex+Number(position),track.startIndex,track.endIndex);
  if(!track.verses[index]||!track.verses[index].text.trim())return;
  const wasPlaying=isPlaying;runId++;clearPlaybackTimers();try{if(root.speechSynthesis)root.speechSynthesis.cancel()}catch{}utterance=null;releaseAudio();track.index=index;setCurrentIndex(index);isPaused=!wasPlaying;isPlaying=false;
  if(wasPlaying){isPaused=false;isPlaying=true;const id=++runId;void(currentMode()==='studio'?playStudioSegment(id,index):playDeviceVerse(id,index))}else updateUI();
}
function changeSpeed(value){
  const p=ensurePrefs();p.speed=SPEEDS.includes(Number(value))?Number(value):1;save();
  if(audio)audio.playbackRate=p.speed;
  if(isPlaying&&utterance){const index=track.index;runId++;try{root.speechSynthesis.cancel()}catch{}utterance=null;isPlaying=true;void playDeviceVerse(runId,index)}
  statusMessage=`Playback speed ${p.speed}×`;updateUI();
}
function setSleepTimer(minutes){
  clearSleepTimer(false);const p=ensurePrefs();p.sleepMinutes=[0,5,10,15,30,60].includes(Number(minutes))?Number(minutes):0;save();
  if(!p.sleepMinutes){statusMessage='Sleep timer cancelled';updateUI();return}
  sleepUntil=Date.now()+p.sleepMinutes*60000;sleepFading=false;
  sleepTick=setInterval(()=>{
    if(!sleepUntil)return;
    const left=sleepUntil-Date.now();if(left<=2000&&!sleepFading)beginSleepFade();
    if(left<=0){clearSleepTimer(false);void stopPlayback(true);statusMessage='Sleep timer ended · playback stopped';updateUI();return}
    const out=$('#audioTimerCount');if(out)out.textContent=`Sleep ${formatRemaining(left)}`;
  },250);
  statusMessage=`Sleep timer set for ${p.sleepMinutes} minutes`;updateUI();
}
function clearSleepTimer(update=true){
  if(sleepTick){clearInterval(sleepTick);sleepTick=null}if(fadeTick){clearInterval(fadeTick);fadeTick=null}
  if(sleepFading){if(audio)try{audio.volume=1}catch{}if(utterance)try{utterance.volume=1}catch{}}
  sleepUntil=0;sleepFading=false;
  if(update)updateUI();
}
function beginSleepFade(){
  sleepFading=true;const started=Date.now(),initialVolume=audio&&Number.isFinite(audio.volume)?audio.volume:1;
  fadeTick=setInterval(()=>{
    const ratio=clamp(1-(Date.now()-started)/2000,0,1);
    if(audio)try{audio.volume=initialVolume*ratio}catch{}
    /* speechSynthesis volume automation is browser-dependent; set it as a best
       effort, then cancel at two seconds so the timer never overruns. */
    if(utterance)try{utterance.volume=ratio}catch{}
    if(Date.now()-started>=2000){if(fadeTick){clearInterval(fadeTick);fadeTick=null}sleepFading=false;void stopPlayback(true);statusMessage='Sleep timer ended';updateUI()}
  },100);
  statusMessage='Sleep timer · fading out';updateUI();
}
async function openRangeSettings(){
  if(!cfg.openModal)return;
  const loc=currentLocation();
  try{
    const data=await cfg.loadBook(loc.translation,loc.book),chap=data.chapters[loc.chapter-1]||[],max=chap.length;
    const start=track&&track.book===loc.book&&track.chapter===loc.chapter?track.verses[track.index]?.n:loc.verse;
    const end=ensurePrefs().passageEndVerse||max;
    cfg.openModal(`<div class="modal-head"><div><div class="eyebrow">AUDIO BIBLE</div><h2>Passage & repeat settings</h2><p>${escapeHtml(currentBookLabel(loc.book))} ${loc.chapter} · ${max} numbered verses</p></div><button class="close-btn" data-close aria-label="Close passage settings">×</button></div><div class="form-grid"><div class="field"><label for="audioRangeStart">Start at verse</label><input id="audioRangeStart" type="number" min="1" max="${max}" value="${clamp(Number(start)||1,1,max)}"></div><div class="field"><label for="audioRangeEnd">End at verse</label><input id="audioRangeEnd" type="number" min="1" max="${max}" value="${clamp(Number(end)||max,1,max)}"></div><div class="field full"><label for="audioRangeRepeatCount">Repeat & Reflect count</label><select id="audioRangeRepeatCount">${[2,3,4,5,7,10].map(x=>`<option value="${x}" ${Number(ensurePrefs().repeatCount)===x?'selected':''}>${x} plays</option>`).join('')}</select></div></div><div class="notice" style="margin-top:12px">The passage range applies to the current chapter. Verse text is read only from the selected bundled translation; unavailable numbered verses are skipped, not invented.</div><div class="modal-actions"><button class="secondary-btn" data-close>Cancel</button><button class="primary-btn" id="audioSaveRange">Save range</button></div>`,'audio-settings-modal');
    const button=document.querySelector('#audioSaveRange');if(button)button.onclick=()=>{
      const a=Number(document.querySelector('#audioRangeStart')?.value),b=Number(document.querySelector('#audioRangeEnd')?.value),n=Number(document.querySelector('#audioRangeRepeatCount')?.value);
      if(!Number.isInteger(a)||!Number.isInteger(b)||a<1||b<a||b>max){notify(`Choose a valid verse range from 1 to ${max}.`,'error');return}
      const p=ensurePrefs();p.passageStartVerse=a;p.passageEndVerse=b;p.passageRange={book:loc.book,chapter:loc.chapter,start:a,end:b};p.repeatCount=clamp(n||3,2,10);save();
      if(track&&track.book===loc.book&&track.chapter===loc.chapter){const replacement=track.verses.map(x=>x);track.startIndex=Math.max(0,replacement.findIndex(x=>x.n>=a));let last=track.startIndex;for(let i=track.verses.length-1;i>=track.startIndex;i--)if(replacement[i].n<=b&&replacement[i].text.trim()){last=i;break}track.endIndex=Math.max(track.startIndex,last);track.index=track.startIndex}
      cfg.closeModal?.();statusMessage=`Passage range saved · ${a}-${b}`;show();updateUI();
    };
  }catch(error){statusMessage=error.message||'Passage settings are unavailable';updateUI()}
}
function openStudioVoices(){
  if(!cfg.openModal)return;
  const selected=ensurePrefs().studioVoice||'Fenrir';
  cfg.openModal(`<div class="modal-head"><div><div class="eyebrow">STUDIO AUDIO</div><h2>Choose a Studio voice</h2><p>Choose a voice, audition a short sample, then save. Studio needs an account and an online TTS server.</p></div><button class="close-btn" data-close aria-label="Close Studio voice settings">×</button></div><div class="field"><label for="studioVoiceSelect">Studio voice</label><select id="studioVoiceSelect">${VOICES.map(name=>`<option value="${name}" ${name===selected?'selected':''}>${name}</option>`).join('')}</select></div><p id="studioVoiceStatus" class="audio-plan-status" role="status" aria-live="polite">Selected voice is saved to your account/device settings.</p><div class="modal-actions"><button type="button" class="secondary-btn" id="studioVoiceAudition">▶ Audition selected voice</button><button type="button" class="primary-btn" id="studioVoiceSave">Save voice</button></div>`,'audio-settings-modal');
  const voice=document.querySelector('#studioVoiceSelect'),status=document.querySelector('#studioVoiceStatus'),audition=document.querySelector('#studioVoiceAudition'),saveButton=document.querySelector('#studioVoiceSave');
  if(audition)audition.onclick=async()=>{
    const chosen=VOICES.includes(voice?.value)?voice.value:'Fenrir';if(status)status.textContent=`Requesting a short ${chosen} sample…`;
    if(isPlaying||isPaused)stopPlayback(true);
    if(auditionAudio)try{auditionAudio.pause()}catch{}
    if(auditionUrl)try{root.URL.revokeObjectURL(auditionUrl)}catch{}
    auditionAudio=null;auditionUrl='';
    try{
      const blob=await fetchStudioBlob('Welcome to the KINGDOM BIBLE Studio voice audition. This short sample lets you hear the selected reading voice.',chosen);
      auditionUrl=root.URL.createObjectURL(blob);const preview=new root.Audio(auditionUrl);auditionAudio=preview;
      if(status)status.textContent=`Playing ${chosen}. This audition uses the same Studio service and allowance as Scripture audio.`;
      const finish=message=>{if(auditionAudio===preview)auditionAudio=null;if(auditionUrl){try{root.URL.revokeObjectURL(auditionUrl)}catch{}auditionUrl=''}if(status)status.textContent=message};
      preview.onended=()=>finish(`${chosen} audition complete.`);
      preview.onerror=()=>finish('The audition audio could not be played.');
      await preview.play();
    }catch(error){if(status)status.textContent=String(error.message||error);}
  };
  if(saveButton)saveButton.onclick=()=>{const p=ensurePrefs();p.studioVoice=VOICES.includes(voice?.value)?voice.value:'Fenrir';save();cfg.closeModal?.();statusMessage=`Studio voice saved · ${p.studioVoice}`;updateUI()};
}
function cacheKeyFor(book,chapter,translation,first,last,voice){return`${String(translation).toLowerCase()}/${book}/${chapter}/${first}-${last}/${encodeURIComponent(voice)}.wav`}
function buildTrackSegments(info){
  const segments=[];let start=info.startIndex;
  while(start<=info.endIndex){
    while(start<=info.endIndex&&!info.verses[start]?.text.trim())start++;
    if(start>info.endIndex)break;
    let end=start,text='';
    for(let i=start;i<=info.endIndex;i++){
      const verse=info.verses[i];if(!verse||!verse.text.trim())continue;
      const line=`Verse ${verse.n}. ${verse.text}`;
      if(text&&text.length+line.length+1>MAX_TEXT)break;
      if(!text&&line.length>MAX_TEXT)throw new Error('A verse is too long for a Studio audio request.');
      text+=(text?' ':'')+line;end=i;
    }
    if(!text)break;
    segments.push({startIndex:start,endIndex:end,text});start=end+1;
  }
  return segments;
}
async function cacheCurrentBook(){
  if(cacheBusy)return;
  if(currentMode()!=='studio'){cacheStatus='Select Studio voice mode before caching audio.';updateCacheStatus();return}
  if(!isOnline()){cacheStatus='Connect to the internet before caching Studio audio.';updateCacheStatus();return}
  const loc=currentLocation(),book=loc.book,translation=loc.translation,voice=ensurePrefs().studioVoice;
  cacheBusy=true;cacheCancelled=false;cacheProgress=0;cacheTotal=0;cacheStatus=`Preparing ${currentBookLabel(book)}…`;updateCacheStatus();
  try{
    const data=await cfg.loadBook(translation,book),chapters=data.chapters||[],work=[];
    for(let chapterIndex=0;chapterIndex<chapters.length;chapterIndex++){
      const info={book,chapter:chapterIndex+1,translation,verses:chapters[chapterIndex].map((text,index)=>({n:index+1,text:typeof text==='string'?text:''})),startIndex:0,endIndex:chapters[chapterIndex].length-1,index:0};
      const segments=buildTrackSegments(info);
      for(const segment of segments)work.push({info,segment});
    }
    cacheTotal=work.length;updateCacheStatus();
    const cache=await audioCache();
    for(const item of work){
      if(cacheCancelled)break;
      const first=item.info.verses[item.segment.startIndex].n,last=item.info.verses[item.segment.endIndex].n;
      const req=new Request(new URL(`${CACHE_PATH}${cacheKeyFor(item.info.book,item.info.chapter,item.info.translation,first,last,voice)}`,root.location.origin).href);
      if(await cache.match(req)){cacheProgress++;continue}
      const blob=await fetchStudioBlob(item.segment.text,voice);
      if(cacheCancelled)break;
      await cache.put(req,new root.Response(blob,{headers:{'Content-Type':'audio/wav'}}));cacheProgress++;cacheStatus=`Caching ${currentBookLabel(book)} · chapter ${item.info.chapter} of ${chapters.length}`;updateCacheStatus();
    }
    if(cacheCancelled)cacheStatus=`Caching cancelled · ${cacheProgress} of ${cacheTotal} audio parts saved.`;
    else cacheStatus=`${currentBookLabel(book)} saved for offline Studio playback · ${cacheProgress} audio parts.`;
  }catch(error){cacheStatus=`Audio cache stopped · ${String(error.message||error)}`}
  finally{cacheBusy=false;cacheCancelled=false;updateCacheStatus();}
}
async function clearCurrentBookCache(){
  try{
    const loc=currentLocation(),cache=await audioCache(),keys=await cache.keys(),prefix=`${CACHE_PATH}${loc.translation}/${loc.book}/`;
    let removed=0;for(const request of keys)if(new URL(request.url).pathname.startsWith(prefix)){await cache.delete(request);removed++}
    cacheStatus=removed?`Removed ${removed} cached Studio audio parts for ${currentBookLabel(loc.book)}.`:`No cached Studio audio found for ${currentBookLabel(loc.book)}.`;
  }catch(error){cacheStatus=String(error.message||error)}updateCacheStatus();
}
async function updateCacheStatus(){
  const el=$('#audioCacheStatus'),bar=$('#audioCacheProgress'),cancel=$('#audioCancelCache'),button=$('#audioCacheBook');
  if(el)el.textContent=cacheStatus||'Cache one book at a time for offline Studio playback. This uses your available Studio allowance and local storage; it does not cache device speech.';
  if(bar){bar.max=Math.max(1,cacheTotal||100);bar.value=cacheBusy?cacheProgress:0;bar.hidden=!cacheBusy}
  if(cancel)cancel.hidden=!cacheBusy;
  if(button){button.disabled=cacheBusy||currentMode()!=='studio';button.textContent=cacheBusy?'Caching…':`Save ${escapeHtml(currentBookLabel(currentLocation().book))} offline`}
}
function sleepPlanDay(id){
  const p=ensurePrefs(),definition=(cfg.planDefinitions||[]).find(item=>item.id===id);
  if(!definition)return null;
  const progress=p.planProgress[id]&&typeof p.planProgress[id]==='object'?p.planProgress[id]:(p.planProgress[id]={});
  if(!Number(progress.startedAt))progress.startedAt=Date.now();
  const day=clamp(Math.floor(Math.max(0,Date.now()-Number(progress.startedAt))/86400000),0,Math.max(0,Number(definition.days)-1));
  return{definition,progress,day};
}
function selectPlan(id){
  const p=ensurePrefs();p.listeningPlanId=id||'';if(id)sleepPlanDay(id);save();updateUI();
}
async function playPlanDay(){
  const id=ensurePrefs().listeningPlanId;if(!id)return;
  const schedule=sleepPlanDay(id);if(!schedule)return;
  const refs=typeof cfg.readPlan==='function'?cfg.readPlan(id,schedule.day):[];
  if(!refs.length){statusMessage='No Scripture readings are available for this listening-plan day.';updateUI();return}
  planQueue={id,day:schedule.day,refs,index:0};
  await startPlanRef(0);
}
async function startPlanRef(index){
  if(!planQueue||index>=planQueue.refs.length){if(planQueue)await completePlanDay();return}
  planQueue.index=index;const ref=planQueue.refs[index],parsed=cfg.parseRef?.(ref);
  if(!parsed){statusMessage=`Plan reference ${ref} is not available in the bundled canon.`;updateUI();return}
  try{
    stopPlayback(true);const info=await createTrack(parsed.book,parsed.chapter,reader().translation||'kjv',parsed.verse||1,parsed.verseEnd||0);
    track=info;track.index=info.startIndex;track.repeatNo=1;show();isPlaying=true;isPaused=false;statusMessage=`Listening plan ${index+1} of ${planQueue.refs.length}`;const id=++runId;setCurrentIndex(track.index);void(currentMode()==='studio'?playStudioSegment(id,track.index):playDeviceVerse(id,track.index));
  }catch(error){statusMessage=String(error.message||error);updateUI()}
}
async function advancePlanQueue(id){
  if(!planQueue)return;
  if(planQueue.index+1<planQueue.refs.length){await startPlanRef(planQueue.index+1);return}
  await completePlanDay(id);
}
async function completePlanDay(){
  if(!planQueue)return;
  const current=planQueue,schedule=sleepPlanDay(current.id);if(schedule){schedule.progress.completed=schedule.progress.completed||{};schedule.progress.completed[current.day]=Date.now();ensurePrefs().planProgress[current.id]=schedule.progress;save();}
  planQueue=null;isPlaying=false;isPaused=false;statusMessage='Listening plan day complete · progress saved on this device and queued for account sync';updateUI();
}
function setOnVerse(callback){if(typeof cfg.onVerse==='function')cfg.onVerse(callback)}
function setSleepTimerOff(){clearSleepTimer(false);const p=ensurePrefs();p.sleepMinutes=0;save();statusMessage='Sleep timer cancelled';updateUI()}
function updateMediaSession(){
  try{
    const nav=root.navigator,session=nav&&nav.mediaSession;if(!session)return;
    const loc=currentLocation(),book=currentBookLabel(loc.book),tr=translationName(loc.translation),verse=track&&track.verses[track.index];
    if(root.MediaMetadata)session.metadata=new root.MediaMetadata({title:verse?referenceOf(loc.book,loc.chapter,verse.n):'Audio Bible',artist:`${book} · ${tr}`,album:'KINGDOM BIBLE'});
    session.playbackState=isPlaying?'playing':isPaused?'paused':'none';
    const actions={play:()=>isPaused?resume():playCurrent(),pause,stop,previoustrack:()=>moveVerse(-1),nexttrack:()=>moveVerse(1)};
    for(const [name,handler] of Object.entries(actions))try{session.setActionHandler(name,handler)}catch{}
    if(audio&&Number.isFinite(audio.duration)&&audio.duration>0&&typeof session.setPositionState==='function')try{session.setPositionState({duration:audio.duration,playbackRate:audio.playbackRate||1,position:Math.max(0,audio.currentTime||0)})}catch{}
  }catch(e){}
}
function init(options){
  cfg=options||cfg;playerRoot=cfg.root||playerRoot;if(!playerRoot)return false;
  ensurePrefs();
  if(!initialised){
    initialised=true;
    onlineHandler=()=>{if(!statusMessage)statusMessage='Online';updateUI()};offlineHandler=()=>{statusMessage='Offline · cached Studio clips and installed device voices may still work';updateUI()};
    root.addEventListener('online',onlineHandler);root.addEventListener('offline',offlineHandler);
  }
  render();return true;
}
function destroy(){
  cacheCancelled=true;stopPlayback(false);clearSleepTimer(false);isVisible=false;isCollapsed=false;statusMessage='';
  if(auditionAudio)try{auditionAudio.pause()}catch{}auditionAudio=null;if(auditionUrl){try{root.URL.revokeObjectURL(auditionUrl)}catch{}auditionUrl=''}
  root.document?.body?.classList?.remove('audio-player-open');
  if(initialised){root.removeEventListener('online',onlineHandler);root.removeEventListener('offline',offlineHandler);initialised=false}
  try{const session=root.navigator?.mediaSession;if(session){for(const name of ['play','pause','stop','previoustrack','nexttrack'])try{session.setActionHandler(name,null)}catch{}session.metadata=null;session.playbackState='none'}}catch{}
  if(playerRoot)playerRoot.hidden=true;
}
function getState(){return{visible:isVisible,playing:isPlaying,paused:isPaused,location:currentLocation(),sleepUntil,cacheBusy,plan:planQueue&&{id:planQueue.id,day:planQueue.day,index:planQueue.index}}}

root.KingdomAudioPlayer={init,destroy,playChapter,playPassage,playPlanDay,stop,stopPlayback,show,hide,moveVerse,setSleepTimer,refresh:updateUI,getState,voices:VOICES,speeds:SPEEDS};
})(typeof window!=='undefined'?window:globalThis);
