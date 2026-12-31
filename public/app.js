/* KINGDOM BIBLE — Local-first application shell */
'use strict';
const $=(s,r=document)=>r.querySelector(s), $$=(s,r=document)=>[...r.querySelectorAll(s)];
const esc=s=>String(s??'').replace(/[&<>'"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;',"'":'&#39;','"':'&quot;'}[c]));
const clamp=(n,a,b)=>Math.max(a,Math.min(b,n));
const dateKey=(d=new Date())=>{const x=d instanceof Date?d:new Date(d);return `${x.getFullYear()}-${String(x.getMonth()+1).padStart(2,'0')}-${String(x.getDate()).padStart(2,'0')}`};
const today=()=>dateKey(new Date());
const fmtDate=d=>new Intl.DateTimeFormat('en',{weekday:'long',month:'long',day:'numeric'}).format(d||new Date());
const LS='kingdomBible.v1';
const APP_VERSION='1.4.6';
const DEFAULT={profile:{name:'',translation:'kjv',theme:'dark',font:'serif',fontSize:20,lineHeight:1.9,readingTime:'06:30',notifications:false,avatar:'',devotionalTrack:'adult',voice:'device'},audio:{speed:1,repeatMode:'off',repeatCount:3,sleepMinutes:0,studioVoice:'Fenrir',passageStartVerse:1,passageEndVerse:0,listeningPlanId:'',planProgress:{}},reader:{book:44,chapter:8,translation:'kjv',lastVerse:1},bookmarks:{},highlights:{},notes:{},prayers:[],planProgress:{},history:[],presentationHistory:[],favorites:{},aiHistory:[],readingDays:[],chaptersRead:[],installed:false,devotionalDone:[],onboarded:true,quizStats:{plays:0,best:0,history:[],preferredName:'',lastResult:null},ministry:{theme:'royal',church:'KINGDOM BIBLE',speaker:'',sermon:'',blank:false,timer:{running:false,startedAt:null,elapsedMs:0},feed:{title:'',text:'',theme:'transparent',enabled:false}}};
let activeStorageKey=LS,state=loadState(),accountStorageImportedLegacy=false,books=[],bookCache=new Map(),bookPending=new Map(),xrefCache=new Map(),route='home',selectedVerse=null,pwaInstaller=null,searchWorker=null,searchState={query:'',results:[],total:0,status:''},readerPanelTab='study',serviceTimerInterval=null,quizRun=null,verseStepQueue=Promise.resolve();
/* A fallback is required for older Android System WebView builds that do not
   implement structuredClone. DEFAULT contains only JSON-safe data. */
function cloneDefault(){return typeof structuredClone==='function'?structuredClone(DEFAULT):JSON.parse(JSON.stringify(DEFAULT))}
function loadState(key=activeStorageKey){try{return deepMerge(cloneDefault(),JSON.parse(localStorage.getItem(key)||'{}'))}catch{return cloneDefault()}}
function deepMerge(a,b){for(const k in b){if(b[k]&&typeof b[k]==='object'&&!Array.isArray(b[k])&&a[k]&&typeof a[k]==='object'&&!Array.isArray(a[k]))deepMerge(a[k],b[k]);else a[k]=b[k]}return a}
function accountStorageKey(u){
  if(!u)return LS;
  const id=String(u.authId||u.id||'').trim(),role=String(u.role||'account').trim().toLowerCase(),email=String(u.email||'').trim().toLowerCase();
  const identity=id||`${role}:${email||'unknown'}`;
  return `${LS}:${encodeURIComponent(identity)}`;
}
function switchAccountStorage(u){
  accountStorageImportedLegacy=false;
  const next=accountStorageKey(u);if(next===activeStorageKey)return false;
  window.KingdomCloudSync?.clearIdentity?.();
  try{localStorage.setItem(activeStorageKey,JSON.stringify(state))}catch{}
  if(serviceTimerInterval){clearInterval(serviceTimerInterval);serviceTimerInterval=null}
  const previous=activeStorageKey,legacyId=String(u?.legacyId||'').trim(),legacyKey=legacyId?`${LS}:${encodeURIComponent(legacyId)}`:'';
  if(u&&legacyKey&&next!==legacyKey){try{if(localStorage.getItem(next)==null){const legacyState=localStorage.getItem(legacyKey);if(legacyState!=null){localStorage.setItem(next,legacyState);accountStorageImportedLegacy=true}}}catch{}}
  activeStorageKey=next;state=loadState(activeStorageKey);selectedVerse=null;searchState={query:'',results:[],total:0,status:''};bookCache.clear();bookPending.clear();
  if(u&&previous!==LS&&previous!==next)toast('This device keeps notes, prayers, bookmarks and history separate for each account; nothing was moved to the new account.','');
  return true;
}
function save(){localStorage.setItem(activeStorageKey,JSON.stringify(state));window.KingdomCloudSync?.schedule?.(state);updateProfileBits()}
/* Persist without touching the DOM. Voice Mode calls save() several times a
   minute, and updateProfileBits() walks the page each time — a main-thread stall
   in the middle of a service. Nothing visible depends on it. */
function saveQuiet(){try{localStorage.setItem(activeStorageKey,JSON.stringify(state))}catch{}window.KingdomCloudSync?.schedule?.(state)}
function avatarMarkup(){const n=displayName(),i=esc(n[0]?.toUpperCase()||'R');const src=accountState.avatar||state.profile.avatar;return src?`<img src="${esc(src)}" alt="${esc(n)} profile photo">`:i}
function updateProfileBits(){const n=displayName();$$('#sideName').forEach(x=>x.textContent=n);$$('.avatar').forEach(x=>x.innerHTML=avatarMarkup());document.documentElement.dataset.theme=state.profile.theme;document.documentElement.style.setProperty('--reader-size',state.profile.fontSize+'px');document.documentElement.style.setProperty('--reader-line',state.profile.lineHeight)}
/* The greeting must belong to whoever is signed in, never to whoever built the app.
   A stale name in localStorage would also leak to the next visitor on a shared
   device, so the display name is always re-derived from the signed-in account. */
function displayName(){const n=String(state.profile.name||'').trim();return n||'Reader'}
function syncIdentity(u,queueCloud=true){if(!u)return;const raw=String(u.name||'').trim()||String(u.email||'').split('@')[0].trim();if(raw&&raw!==state.profile.name){state.profile.name=raw;if(queueCloud)save();else{try{localStorage.setItem(activeStorageKey,JSON.stringify(state))}catch{}updateProfileBits()}}}
/* ---- account gate ---- */
let accountState={signedIn:false,status:'unknown',daysRemaining:0,plan:'none'};
/* Repaint identity and the trial banner from the account itself.
   It used to re-assign KingdomPremium.onAuth here, which silently REPLACED the
   handler bindGlobal() installs. After that swap, onAuth was a stub that only
   repainted the banner: the sign-in gate never closed on a fresh signup, and a
   sign-out repainted nothing at all. The shell owns onAuth; this only updates
   state and repaints. */
function applyAccount(u){if(u===undefined)return false;window.__kbAccountRevision=(Number(window.__kbAccountRevision)||0)+1;switchAccountStorage(u);accountState=u?{signedIn:true,status:u.status,daysRemaining:u.daysRemaining||0,plan:u.plan,role:u.role,name:u.name,email:u.email,id:u.id,authId:u.authId||null,legacyId:u.legacyId||u.id||null,avatar:u.avatar||'',referralCode:u.referralCode,offline:!!u.offline,verifiedAt:u.verifiedAt||null}:{signedIn:false,status:'signed_out',daysRemaining:0,plan:'none',offline:false};syncIdentity(u,false);if(u&&accountStorageImportedLegacy){window.KingdomCloudSync?.queueImport?.(u.authId||u.id,state);accountStorageImportedLegacy=false}return true}
async function hydrateAccountWorkspace(u){
  const authId=String(u?.authId||'');if(!authId||!window.KingdomCloudSync?.hydrate)return false;
  try{
    const cloud=window.KingdomCloudSync,merged=await cloud.hydrate(authId,state);
    state=deepMerge(cloneDefault(),merged||{});
    syncIdentity(u,cloud.isHydrated?.(authId)===true);
    try{localStorage.setItem(activeStorageKey,JSON.stringify(state))}catch{}
    updateProfileBits();return true;
  }catch(error){console.warn('Cloud workspace is not available; this device copy remains usable.',error);return false}
}
/* After a successful sign-in the gate must be torn down explicitly: it hid the
   navigation and set body.gate-open, so simply re-rendering the page left the reader
   staring at the welcome screen with no way to move. */
function clearSignInGate(){document.body.classList.remove('gate-open');$$('#desktopNav,#mobileNav,.side-footer').forEach(x=>{if(x)x.style.display=''});const gate=$('.signin-gate');if(gate)gate.remove()}
function freeOnly(){return accountState.status==='expired'||accountState.status==='signed_out'}
/* Signed-out visitors must not see any reader content or navigate behind a banner.
   The gate is shown before account verification and remains until the server confirms
   a session. New accounts receive the existing 30-day trial from the account service. */
function showSignInGate(){
  if(accountState.signedIn){clearSignInGate();return}
  document.body.classList.add('gate-open');
  $$('#desktopNav,#mobileNav,.side-footer').forEach(x=>{if(x)x.style.display='none'});
  route='home';
  $('#main').innerHTML=`<section class="signin-gate" aria-labelledby="signinTitle">
    <img class="gate-logo" src="/assets/logo.png" alt="" width="104" height="104" data-seasonal-logo>
    <div class="eyebrow">WELCOME TO KINGDOM BIBLE</div>
    <h1 id="signinTitle">Sign in to continue</h1>
    <p class="lead">Create an account or sign in before opening the Bible, study tools, prayer journal, and Ministry Mode.</p>
    <div class="gate-actions">
      <button class="primary-btn" type="button" data-open-auth="register">Create a free account</button>
      <button class="secondary-btn" type="button" data-open-auth="login">I already have an account</button>
    </div>
    <p class="gate-note">New accounts receive a 30-day free trial. Your notes, prayers, bookmarks and reading progress are saved on this device first, then synced to your account when you are online.</p>
  </section>`;
}
function paintTrialBanner(){
  const el=$('#trialBanner');if(!el)return;const s=accountState;
  if(!s||s.status==='unknown'||s.status==='signed_out'){el.hidden=true;el.innerHTML='';return}
  const put=(html,wire)=>{el.hidden=false;el.innerHTML=html;wire&&wire()};
  const toPremium=()=>{el.querySelector('[data-open-premium]').onclick=()=>window.KingdomPremium?.open()};
  if(s.status==='trial'&&s.daysRemaining<=7)return put(`<span>⏳ <strong>${s.daysRemaining} day${s.daysRemaining===1?'':'s'} left</strong> in your free trial.</span><button class="secondary-btn small-btn" data-open-premium>Choose a plan</button>`,toPremium);
  if(s.status==='expired')return put(`<span>🔒 Your free trial has ended. You have free reading access.</span><button class="secondary-btn small-btn" data-open-premium>See subscription plans</button>`,toPremium);
  el.hidden=true;el.innerHTML='';
}
const NAV=[['home','⌂','Home'],['bible','▤','Bible'],['quiz','✧','Bible Quiz'],['study','✦','Study'],['search','⌕','Search'],['prayer','♧','Prayer'],['devotional','☼','Devotional'],['plans','◫','Plans'],['ministry','▣','Ministry'],['profile','○','Profile']];
function routeFromHash(hash=location.hash.slice(1)){const name=String(hash||'').split('/')[0];return NAV.some(item=>item[0]===name)?String(hash||''):'home'}
const QUICK=[['bible','▤','Read Bible'],['search','⌕','Search'],['quiz','✧','Daily Quiz'],['study','✦','Study'],['prayer','♧','Pray'],['bible','◉','Listen'],['plans','◇','Memorize'],['study','✏','Sermon'],['ministry','▣','Present']];
const TR={kjv:'KJV',asv:'ASV',web:'WEB',bsb:'BSB',dby:'DBY',ylt:'YLT',gnv:'GNV'};
const TR_INFO={
  kjv:'King James Version · Public domain',
  asv:'American Standard Version (1901) · Public domain',
  web:'World English Bible · Public domain / CC0',
  bsb:'Berean Standard Bible · CC0 / public-domain dedication',
  dby:'Darby Bible (1889) · Public domain',
  ylt:"Young's Literal Translation (1898) · Public domain",
  gnv:'Geneva Bible (1599, original spelling) · Public domain · native verse numbering'
};
/* DAILY DEVOTIONALS — rotating library (public/devotionals.js) with two tracks.
   devotionFor(track, date) picks the calendar-day entry: same topic for
   everyone today, a new one tomorrow. DEVOTIONAL stays a live alias of
   today's entry on the reader's track, so every existing caller (Home card,
   Home offline fallback, Devotional page) keeps working unchanged. */
function devLibrary(track){const lib=window.KingdomDevotionals&&(track==='youth'?window.KingdomDevotionals.YOUTH:window.KingdomDevotionals.ADULT);return lib&&lib.length?lib:null}
function dayIndex(n,d){d=d||new Date();const day=Date.UTC(d.getFullYear(),d.getMonth(),d.getDate()),start=Date.UTC(d.getFullYear(),0,0);return Math.floor((day-start)/86400000)%n}
function devotionFor(track,date){const lib=devLibrary(track)||devLibrary(track==='youth'?'adult':'youth');if(!lib)return DEVOTIONAL_FALLBACK;return lib[dayIndex(lib.length,date||new Date())%lib.length]}
function todaysDevotional(date){return devotionFor(state.profile.devotionalTrack||'adult',date)}
const DEVOTIONAL_FALLBACK={title:'Walking by Faith',scripture:'2 Corinthians 5:7',verse:'For we walk by faith, not by sight.',message:[`Faith is not a denial of what we can see. It is a settled confidence that God remains faithful beyond the limits of our present view.`, `Today, choose the next faithful step available to you. Trust the One who sees the whole road.`],reflection:'Where are you being invited to trust God beyond what you can presently see?',prayer:'Lord, steady my heart in Your truth. Help me walk faithfully today. Amen.',action:'Write down one faithful next step, then prayerfully take it today.'};
const DEVOTIONAL=new Proxy({},{get:(t,k)=>todaysDevotional()[k],has:()=>true,ownKeys:()=>Reflect.ownKeys(todaysDevotional()),getOwnPropertyDescriptor:(t,k)=>({enumerable:true,configurable:true,value:todaysDevotional()[k]})});
const PLANS=[{id:'year',icon:'◫',name:'Bible in One Year',days:365,desc:'Journey through the whole Bible with a balanced daily rhythm.'},{id:'nt90',icon:'✦',name:'New Testament in 90 Days',days:90,desc:'Read through the New Testament in a focused three-month journey.'},{id:'gospels30',icon:'☼',name:'Gospels in 30 Days',days:30,desc:'Walk with Jesus through Matthew, Mark, Luke, and John.'},{id:'psalms30',icon:'♬',name:'Psalms in 30 Days',days:30,desc:'Pray and reflect through the book of Psalms.'},{id:'proverbs31',icon:'◇',name:'Proverbs in 31 Days',days:31,desc:'One chapter of biblical wisdom each day.'},{id:'faith7',icon:'♧',name:'7 Days of Faith',days:7,desc:'Key passages for trusting God in every season.'},{id:'prayer7',icon:'○',name:'7 Days of Prayer',days:7,desc:'A Scripture-centered week of growing in prayer.'},{id:'kingdom21',icon:'♕',name:'21 Days of Kingdom Living',days:21,desc:'Explore the values and calling of God’s Kingdom.'},{id:'jesus30',icon:'✧',name:'30 Days with Jesus',days:30,desc:'Daily encounters with the words and works of Christ.'}];
const DICTIONARY={grace:['God’s unmerited favor and active kindness toward humanity. In the New Testament, grace is central to salvation and Christian life.',['Ephesians 2:8-9','Titus 2:11-12','Romans 3:24']],faith:['Trust, confidence, and faithful reliance upon God. Biblical faith includes belief expressed through allegiance and action.',['Hebrews 11:1','Romans 10:17','James 2:17']],covenant:['A solemn, binding relationship established by God, often accompanied by promises, signs, and responsibilities.',['Genesis 17:7','Exodus 24:7-8','Luke 22:20']],atonement:['Reconciliation with God through the dealing with sin; fulfilled for Christians in the sacrificial death of Jesus Christ.',['Leviticus 16:30','Romans 3:25','1 John 2:2']],kingdom:['God’s sovereign reign and rule, announced and embodied in the ministry of Jesus and awaiting final consummation.',['Matthew 6:33','Mark 1:15','Revelation 11:15']],gospel:['The good news of God’s saving work through Jesus Christ—His life, death, resurrection, and lordship.',['Mark 1:1','Romans 1:16','1 Corinthians 15:1-4']],sanctification:['The work of God by which believers are set apart and progressively formed in holiness.',['John 17:17','1 Thessalonians 4:3','Hebrews 12:14']]};
function consumeUpgradeIntent(){
  const url=new URL(location.href);
  if(url.searchParams.get('upgrade')!=='1')return false;
  url.searchParams.delete('upgrade');
  if(typeof history==='undefined'||typeof history.replaceState!=='function')return false;
  try{history.replaceState(history.state,'',url.pathname+url.search+url.hash)}catch{return false}
  return true;
}
function consumeAuthIntent(){
  const url=new URL(location.href),mode=url.searchParams.get('auth');
  if(mode!=='login'&&mode!=='register')return '';
  url.searchParams.delete('auth');
  if(typeof history==='undefined'||typeof history.replaceState!=='function')return mode;
  try{history.replaceState(history.state,'',url.pathname+url.search+url.hash)}catch{return mode}
  return mode;
}
function consumeCloudAuthIntent(){
  try{
    const url=new URL(location.href),mode=url.searchParams.get('auth'),hash=new URLSearchParams(url.hash.replace(/^#/,''));
    const passwordRecovery=mode==='reset'||hash.get('type')==='recovery',confirmation=mode==='confirm';
    if(confirmation||mode==='reset'){
      url.searchParams.delete('auth');
      try{history.replaceState(history.state,'',url.pathname+url.search+url.hash)}catch{}
    }
    return{passwordRecovery,confirmation};
  }catch{return{passwordRecovery:false,confirmation:false}}
}
/* A page-load /me check can be in flight while the reader completes Supabase
   sign-in. Ignore its older answer rather than reverting a newly signed-in state. */
async function resolveInitialAccount(){
  const revision=Number(window.__kbAccountRevision)||0;
  const u=await window.KingdomPremium?.load?.();
  if(revision!==(Number(window.__kbAccountRevision)||0)||u===undefined)return false;
  const applied=applyAccount(u);
  if(u)await hydrateAccountWorkspace(u);
  return applied;
}
let booksPromise=null;
async function ensureBooksLoaded(){
  if(books.length===66)return books;
  if(!booksPromise)booksPromise=(async()=>{
    const response=await fetch('/data/books.json');
    if(!response.ok)throw new Error(`Could not load the Bible book index (HTTP ${response.status}).`);
    const data=await response.json();
    if(!data||!Array.isArray(data.books)||data.books.length!==66||data.books.some((book,index)=>!book||book.id!==index||!Number.isInteger(book.chapters)||book.chapters<1))throw new Error('The Bible book index is incomplete or invalid.');
    books=data.books;return books;
  })().catch(error=>{booksPromise=null;throw error});
  return booksPromise;
}
function initAudioPlayer(){
  const player=window.KingdomAudioPlayer,rootEl=$('#audioPlayerRoot');if(!player||!rootEl)return false;
  return player.init({
    root:rootEl,books,translations:TR,loadBook,parseRef,
    getPrefs:()=>state.audio||(state.audio={speed:1,repeatMode:'off',repeatCount:3,sleepMinutes:0,studioVoice:'Fenrir',passageStartVerse:1,passageEndVerse:0,listeningPlanId:'',planProgress:{}}),
    save,saveQuiet,getReader:()=>({...state.reader}),getMode:()=>state.profile.voice,
    setMode:mode=>{state.profile.voice=mode==='studio'?'studio':'device'},
    planDefinitions:[...PLANS,...(Array.isArray(state.customPlans)?state.customPlans:[]).filter(plan=>plan&&plan.id&&!PLANS.some(item=>item.id===plan.id)).map(plan=>({id:plan.id,name:plan.name||'Custom plan',days:Array.isArray(plan.refs)?plan.refs.length:1}))],
    readPlan:(id,day)=>window.KingdomPlans?.readings?.(id,day,books,state.customPlans||[])||[],
    openModal:modal,closeModal,toast,
    onVerse:position=>{
      const prior=state.reader,book=Number(position.book),chapter=Number(position.chapter),verse=Number(position.verse),translation=position.translation||prior.translation;
      state.reader={...prior,book,chapter,lastVerse:verse,translation};saveQuiet();
      if(route!=='bible')return;
      if(prior.book!==book||prior.chapter!==chapter||prior.translation!==translation){
        Promise.resolve(renderBible()).then(()=>{if(route==='bible'&&state.reader.book===book&&state.reader.chapter===chapter&&state.reader.translation===translation)focusReaderVerse(verse)}).catch(()=>{});
      }else{
        const select=$('#readerVerse');if(select)select.value=String(verse);focusReaderVerse(verse);
      }
    }
  });
}
async function init(){
  const cloudIntent=consumeCloudAuthIntent();
  updateProfileBits();
  /* Capture install prompts early, but keep the reader locked until the server
     confirms an account session. The audience-only /present capture route remains
     public so a presenter can share a projection with a room. */
  preparePwaInstall();
  renderNav();bindGlobal();
  if(presenting()){if(typeof window!=='undefined')window.KingdomAnalytics?.trackPage('presentation');renderPresentation();return}
  showSignInGate();
  registerPWA();networkStatus();
  /* Verify before fetching/rendering any reader route. A failed or unreachable
     account service stays locked; it must never silently become guest access. */
  try{await resolveInitialAccount()}catch{}
  /* A second attempt recovers from a transient/cold-start failure without ever
     flashing the reader behind the gate. It is skipped after a successful sign-in
     and guarded against the same stale-response race as the first request. */
  if(!accountState.signedIn){try{if(await resolveInitialAccount())paintTrialBanner()}catch{}}
  const params=new URLSearchParams(location.search),adminIntent=params.get('admin')==='1',authIntent=consumeAuthIntent();
  if(!accountState.signedIn){
    showSignInGate();paintTrialBanner();
    if(cloudIntent.passwordRecovery)window.KingdomPremium?.openPasswordRecovery?.();
    else if(adminIntent)window.KingdomPremium?.openAuth?.('login');
    else if(cloudIntent.confirmation)window.KingdomPremium?.openAuth?.('login');
    else if(authIntent)window.KingdomPremium?.openAuth?.(authIntent);
    return;
  }
  try{await ensureBooksLoaded()}catch(e){$('#main').innerHTML=`<div class="empty-state"><h3>Unable to load Bible library</h3><p>${esc(e.message)}</p><button class="secondary-btn" id="retryBooks">Try again</button></div>`;$('#retryBooks').onclick=()=>init();return}
  initAudioPlayer();clearSignInGate();paintTrialBanner();
  navigate(routeFromHash(),false);
  const openUpgrade=consumeUpgradeIntent();
  if(adminIntent){if(accountState.role==='admin')location.replace('/admin');else window.KingdomPremium?.openAuth?.('login')}
  else if(cloudIntent.passwordRecovery)window.KingdomPremium?.openPasswordRecovery?.();
  else if(authIntent)window.KingdomPremium?.openAuth?.(authIntent);
  else if(openUpgrade)window.KingdomPremium?.open?.();
}
function renderNav(){
  $('#desktopNav').innerHTML=NAV.map((n,i)=>`${i===8?'<div class="nav-sep">MINISTRY & ACCOUNT</div>':''}<button class="nav-btn" data-route="${n[0]}"><span class="nav-icon">${n[1]}</span>${n[2]}</button>`).join('');
  const mob=NAV.filter(n=>['home','bible','quiz','search','prayer','profile'].includes(n[0]));
  $('#mobileNav').innerHTML=mob.map(n=>`<button class="nav-btn" data-route="${n[0]}"><span class="nav-icon">${n[1]}</span>${n[2]}</button>`).join('');
}
function isShortcutTypingTarget(target){
  for(let el=target;el;el=el.parentElement){
    const tag=String(el.tagName||'').toLowerCase();
    if(tag==='input'||tag==='textarea'||tag==='select')return true;
    const editableAttr=typeof el.getAttribute==='function'?el.getAttribute('contenteditable'):null;
    const role=typeof el.getAttribute==='function'?el.getAttribute('role'):null;
    if(el.isContentEditable===true||(editableAttr!==null&&String(editableAttr).toLowerCase()!=='false')||role==='textbox')return true;
  }
  return false;
}
function scrollByShortcut(direction){
  const modal=$('#modalRoot .modal'),target=modal?.querySelector('.command-results')||modal;
  const distance=Math.max(160,Math.round((target?.clientHeight||window.innerHeight||600)*.75))*direction;
  if(target){
    if(typeof target.scrollBy==='function'){
      try{target.scrollBy({top:distance,behavior:'smooth'});return}catch{}
    }
    target.scrollTop=Math.max(0,(Number(target.scrollTop)||0)+distance);return;
  }
  if(typeof window.scrollBy==='function'){
    try{window.scrollBy({top:distance,behavior:'smooth'});return}catch{}
    window.scrollBy(0,distance);return;
  }
  const scroller=document.scrollingElement||document.documentElement;
  scroller.scrollTop=Math.max(0,(Number(scroller.scrollTop)||0)+distance);
}
function handleKeyboardShortcut(e){
  if(!e||e.defaultPrevented||isShortcutTypingTarget(e.target)||document.body?.classList?.contains('presentation-body'))return;
  const key=String(e.key||'');
  if((e.ctrlKey||e.metaKey)&&!e.altKey&&!e.shiftKey&&key.toLowerCase()==='k'){
    e.preventDefault();openCommand();return;
  }
  if(e.ctrlKey||e.metaKey||e.altKey||e.shiftKey)return;
  const modalOpen=!!$('#modalRoot .modal');
  if(modalOpen){if(key==='ArrowUp'||key==='ArrowDown'){e.preventDefault();scrollByShortcut(key==='ArrowUp'?-1:1)}return}
  if(key==='ArrowRight'||key==='ArrowLeft'){e.preventDefault();queueVerseStep(key==='ArrowRight'?1:-1);return}
  if(key==='ArrowUp'||key==='ArrowDown'){e.preventDefault();scrollByShortcut(key==='ArrowUp'?-1:1);return}
  const shortcut=key.toLowerCase();
  if(shortcut==='b'){e.preventDefault();navigate('bible')}
  else if(shortcut==='s'){e.preventDefault();navigate('search')}
  else if(shortcut==='p'){e.preventDefault();navigate('ministry')}
}
function bindGlobal(){
  document.addEventListener('click',e=>{
    const auth=e.target.closest('[data-open-auth]');
    if(auth){e.preventDefault();window.KingdomPremium?.openAuth?.(auth.dataset.openAuth);return}
    const r=e.target.closest('[data-route]');if(r){e.preventDefault();navigate(r.dataset.route);return}
    const c=e.target.closest('[data-close]');if(c)closeModal();
  });
  /* Premium sign-in (Google, email, register) finishes inside a modal. When it
     succeeds we explicitly drop the required-auth gate and repaint trial details. */
  window.KingdomPremium&&(window.KingdomPremium.onAuth=async u=>{
    /* Signing out immediately returns to the blocking sign-in screen; no reader
       route remains available until a server-confirmed session is restored. */
    if(!u){window.KingdomVoice?.stop?.(true);stopStudio();window.KingdomAudioPlayer?.destroy?.();
      applyAccount(null);updateProfileBits();paintTrialBanner();bindNotifications();showSignInGate();
      if(new URLSearchParams(location.search).get('admin')==='1')window.KingdomPremium?.openAuth?.('login');
      return true;
    }
    applyAccount(u);
    await hydrateAccountWorkspace(u);
    try{await ensureBooksLoaded()}catch(error){
      clearSignInGate();updateProfileBits();paintTrialBanner();bindNotifications();
      $('#main').innerHTML=`<div class="empty-state"><h3>Signed in — Bible library unavailable</h3><p>${esc(error.message||'Reconnect to load the Bible library.')}</p><button class="secondary-btn" id="retryBooks">Try again</button></div>`;
      $('#retryBooks').onclick=async()=>{try{await ensureBooksLoaded();const hash=location.hash.slice(1);navigate(NAV.some(n=>n[0]===hash.split('/')[0])?hash:'home',false)}catch(e){toast(e.message,'error')}};
      toast('You are signed in. Reconnect to load Bible books.','error');return true;
    }
    initAudioPlayer();clearSignInGate();updateProfileBits();paintTrialBanner();bindNotifications();
    const adminLogin=new URLSearchParams(location.search).get('admin')==='1';
    if(adminLogin&&u.role==='admin'){location.replace('/admin');return true}
    if(adminLogin&&u.role!=='admin')toast('This account does not have administrator access','error');
    navigate(routeFromHash(),true);
    return true;
  });
  window.KingdomPremium&&(window.KingdomPremium.onPasswordReset=msg=>{toast(msg||'Password updated successfully','success')});
  $('#commandBtn').onclick=openCommand;$('#quickBtn').onclick=openQuick;$('#themeBtn').onclick=cycleTheme;$('#shortcutsBtn')&&($('#shortcutsBtn').onclick=openShortcutsGuide);$('#backBtn')&&($('#backBtn').onclick=goBack);
  /* ---- notifications ----
   This used to be a permanent "No new notifications" toast, which is the worst
   kind of dead control: it looks live and can never deliver anything. It now shows
   only what is actually true for this account — trial/plan state and referral
   earnings — so the button either has real content or explains why it is empty.
   Server-side admin notifications are a separate, admin-only surface. */
function notifItems(){
  const s=accountState;
  if(!s.signedIn)return{empty:'Sign in to see trial and referral updates.',items:[]};
  const items=[];
  if(s.status==='trial'&&s.daysRemaining!=null)
    items.push({tone:s.daysRemaining<=7?'warn':'info',title:`${s.daysRemaining} day${s.daysRemaining===1?'':'s'} left in your free trial`,
      body:s.daysRemaining<=7?'Choose a plan before access expires.':'Your trial runs until it ends.'});
  else if(s.status==='expired')
    items.push({tone:'warn',title:'Your free trial has ended',body:'Reading stays free. Choose a plan to restore Pro tools.'});
  else if(s.status==='active')
    items.push({tone:'ok',title:`${String(s.plan||'').toUpperCase()} plan active`,body:'Your subscription is running.'});
  if(s.status==='trial')
    items.push({tone:'info',title:'Referral rewards are waiting',body:'Earn ₦100 per verified signup. Share your link from Profile.'});
  return{items,empty:'Nothing new right now. Trial and referral updates appear here.'};
}
function openNotifications(){
  const n=notifItems();
  modal(`<div class="modal-head"><div><div class="eyebrow">UPDATES</div><h2>Notifications</h2><p>Trial status and referral activity for this account.</p></div><button class="close-btn" data-close>×</button></div>
  ${n.items.length?n.items.map(i=>`<div class="notice" style="margin-bottom:10px"><strong>${esc(i.title)}</strong><br>${esc(i.body)}</div>`).join(''):`<p style="color:var(--muted)">${esc(n.empty)}</p>`}
  <div class="modal-actions"><button class="primary-btn" id="notifPlans">View plans</button></div>`,'command-modal');
  const b=$('#notifPlans');if(b)b.onclick=()=>{closeModal();window.KingdomPremium?.open()};
}
function bindNotifications(){
  const btn=$('#notifBtn');if(!btn)return;
  const s=accountState;
  /* a real dot when there is something worth surfacing (trial running low) */
  const urgent=s.signedIn&&((s.status==='trial'&&s.daysRemaining<=7)||s.status==='expired');
  btn.classList.toggle('has-dot',!!urgent);
  btn.setAttribute('aria-label',urgent?'Notifications — action needed':'Notifications');
  btn.onclick=openNotifications;
}
$('#notifBtn')&&bindNotifications();
  window.addEventListener('hashchange',()=>navigate(location.hash.slice(1)||'home',false));
  /* Repaint the on-screen back button on every traversal. hashchange misses the one case
     where two entries share an identical hash (a duplicate push), but popstate
     always fires — so the button never gets stranded visible or invisible. */
  window.addEventListener('popstate',paintBackBtn);
  window.addEventListener('keydown',e=>{
    if(!accountState.signedIn||isShortcutTypingTarget(e.target))return;
    /* Backspace is the delete key the moment a caret is in a field — never
       steal it, or typing would navigate away mid-sentence. */
    if(!e.ctrlKey&&!e.metaKey&&!e.altKey&&!e.shiftKey&&e.key==='Backspace'){e.preventDefault();goBack();return}
    handleKeyboardShortcut(e);
  });let adminHold=null;$$('[data-admin-trigger]').forEach(logo=>{const start=()=>{clearTimeout(adminHold);adminHold=setTimeout(()=>{location.href='/admin'},2500)},cancel=()=>clearTimeout(adminHold);logo.addEventListener('pointerdown',start);logo.addEventListener('pointerup',cancel);logo.addEventListener('pointercancel',cancel);logo.addEventListener('pointerleave',cancel)})
}
/* ---------- back navigation ----------
   The Backspace key and the on-screen back button both land in goBack(). The
   previous page is NOT kept in a shadow stack that can drift out of sync — it
   is the browser's own history, stamped with how many in-app pushes deep the
   current entry is (state.depth). So the browser back button, the keyboard and
   the on-screen button always agree, and back/forward traversal restores the
   right depth for free. depth 0 means this document has no earlier page of its
   own, so "back" falls home instead of leaving the app for a blank tab. */
function presenting(){return location.pathname.startsWith('/present')||new URLSearchParams(location.search).has('present')}
function backDepth(){const s=typeof history!=='undefined'&&history.state;return s&&typeof s.depth==='number'?s.depth:0}
/* The button is a control, not decoration: it is shown only while pressing it
   would actually do something. */
function paintBackBtn(){const b=$('#backBtn');if(b)b.hidden=presenting()||(backDepth()===0&&route==='home')}
function goBack(){
  if(presenting())return;
  /* An open dialog is the page the reader is really on. Backspace dismisses it
     first — like Escape — instead of navigating away underneath it. (This never
     fires while the caret sits in a field; bindGlobal filters that out.) */
  const mr=$('#modalRoot');if(mr&&mr.firstChild){closeModal();return}
  if(backDepth()>0&&typeof history.back==='function'){history.back();return}
  /* No earlier page in this document (a deep link straight to /#bible). Swap the
     entry for Home instead of pushing one — a push would leave Backspace
     ping-ponging between Home and the deep link forever. */
  if(route!=='home'){if(typeof history.replaceState==='function')history.replaceState({depth:0},'','#home');navigate('home',false)}
}
function navigate(to,push=true){if(!accountState.signedIn){showSignInGate();return Promise.resolve(false)}const nextRoute=to.split('/')[0]||'home';if(route==='ministry'&&nextRoute!=='ministry'&&serviceTimerInterval){clearInterval(serviceTimerInterval);serviceTimerInterval=null}route=nextRoute;if(typeof window!=='undefined')window.KingdomAnalytics?.trackPage(route);if(push)history.pushState({depth:backDepth()+1},'','#'+to);$$('.nav-btn').forEach(b=>b.classList.toggle('active',b.dataset.route===route));const info=NAV.find(n=>n[0]===route)||NAV[0];$('#pageTitle').textContent=info[2];$('#pageEyebrow').textContent=route==='ministry'?'MINISTRY MODE':'KINGDOM BIBLE';closeModal();const rendered=renderRoute(to);scrollTo(0,0);paintBackBtn();return rendered}
function renderRoute(full){const m=$('#main');m.innerHTML='<div class="loading-screen"><span></span><p>Opening…</p></div>';const renderers={home:renderHome,bible:renderBible,quiz:renderQuiz,search:renderSearch,study:renderStudy,prayer:renderPrayer,devotional:renderDevotional,plans:renderPlans,ministry:renderMinistry,profile:renderProfile};Promise.resolve(renderers[route]?.(full)).catch(e=>{console.error(e);m.innerHTML=`<div class="empty-state"><div class="empty-icon">!</div><h3>Something went wrong</h3><p>${esc(e.message)}</p><button class="secondary-btn" data-route="home">Return home</button></div>`})}
async function loadBook(tr,bi){
  tr=String(tr||'').toLowerCase();
  if(!Object.prototype.hasOwnProperty.call(TR,tr))throw new Error(`Unsupported Bible translation "${tr||'(empty)'}". Choose a version from the translation list.`);
  if(!Number.isInteger(bi)||!books[bi])throw new Error(`Invalid Bible book index: ${bi}`);
  const key=tr+':'+bi;if(bookCache.has(key))return bookCache.get(key);
  /* Two callers asking for the same unopened book at once (voice dispatch plus
     the next-verse walk) must share one request, not race two fetches. */
  if(bookPending.has(key))return bookPending.get(key);
  const p=(async()=>{
    const response=await fetch(`/data/bibles/${tr}/${bi}.json`);
    if(!response.ok)throw new Error(`Could not load ${TR[tr]} ${books[bi].name} (HTTP ${response.status}). Check your connection and try again.`);
    let d;try{d=await response.json()}catch{throw new Error(`${TR[tr]} ${books[bi].name} data is not valid JSON.`)}
    if(!d||d.translation!==tr||d.book!==bi||!Array.isArray(d.chapters)||d.chapters.length!==books[bi].chapters||d.chapters.some(ch=>!Array.isArray(ch)||!ch.length||ch.some(v=>typeof v!=='string')))
      throw new Error(`${TR[tr]} ${books[bi].name} data is incomplete or belongs to a different version. No other translation was substituted.`);
    bookCache.set(key,d);return d;
  })().finally(()=>bookPending.delete(key));
  bookPending.set(key,p);return p}
/* Warm a whole translation in the background. Voice Preacher Mode resolves a
   reference the instant it is spoken; without this the first mention of an
   unopened book stalls on a network fetch while the preacher waits. */
let warming=new Set();
function warmTranslation(tr){
  tr=String(tr||state.reader.translation||'kjv');
  if(warming.has(tr)||!books.length)return;
  warming.add(tr);
  const idle=typeof requestIdleCallback==='function'?requestIdleCallback:cb=>setTimeout(cb,120);
  let i=0;
  const step=()=>{
    if(i>=books.length){warming.delete(tr);return}
    const bi=i++;
    Promise.resolve(loadBook(tr,bi)).catch(()=>{}).then(()=>idle(step));
  };
  idle(step);
}
async function getVerse(ref,tr=state.reader.translation){
  const p=parseRef(ref);if(!p)return null;
  const translation=String(tr||state.reader.translation||'kjv').toLowerCase(),v=p.verse||1;
  const d=await loadBook(translation,p.book),chapter=d.chapters[p.chapter-1],rawText=chapter?.[v-1];
  const text=typeof rawText==='string'?rawText:'';
  return {...p,verse:v,text,missing:!text.trim(),translation,ref:`${books[p.book].name} ${p.chapter}:${v}`};
}
/* One parser for everything the user can type or say. bible-ref.js understands
   "jn 3 16", "1john2:5", "John 3:16-18", spoken forms and misspellings —
   exact -> prefix -> subsequence -> edit distance, never a blind guess.
   The old exact-match-only regex here was the "Reference not found" bug. */
function parseRef(s){
  if(window.KingdomRef)return window.KingdomRef.parse(s,books);
  s=String(s||'').trim();const m=s.match(/^(.+?)\s+(\d+)(?::(\d+)(?:[-–—](\d+))?)?$/);if(!m)return null;
  const q=m[1].toLowerCase().replace(/\./g,'').trim();
  const bi=books.findIndex(b=>[b.name,b.abbr,...b.aliases].some(a=>a.toLowerCase().replace(/\./g,'')===q));
  if(bi<0)return null;return{book:bi,chapter:+m[2],verse:m[3]?+m[3]:null,verseEnd:m[4]?+m[4]:null};
}
/* Resolve a reference into display-ready verses: a single verse, a range
   ("John 3:16-18") or a whole chapter — the client twin of server.js resolve(),
   so Ministry Mode and Voice Mode work even with no hub (static hosting). */
async function getPassage(ref,tr=state.reader.translation){
  const p=typeof ref==='object'&&ref?ref:parseRef(ref);
  if(!p||!books[p.book])return null;
  const d=await loadBook(tr,p.book),ch=d.chapters[p.chapter-1];
  if(!ch)return null;
  const MAXV=40;let list=[];
  if(p.verse==null)list=ch.slice(0,MAXV).map((t,i)=>({n:i+1,text:t}));
  else{
    if(p.verse>ch.length)return null;
    const end=Math.min(p.verseEnd||p.verse,ch.length,p.verse+MAXV-1);
    for(let i=p.verse;i<=end;i++)list.push({n:i,text:ch[i-1]});
  }
  if(!list.length||list.some(verse=>typeof verse.text!=='string'||!verse.text.trim()))return null;
  const label=`${books[p.book].name} ${p.chapter}`;
  const out=p.verse==null?label:list.length===1?`${label}:${list[0].n}`:`${label}:${list[0].n}-${list[list.length-1].n}`;
  return{book:p.book,chapter:p.chapter,verse:list[0].n,verseEnd:list[list.length-1].n,verses:list,text:list.map(v=>v.text).join(' '),ref:out,label,translation:tr};
}
function markRead(b,c){const id=`${b}:${c}`;if(!state.chaptersRead.includes(id))state.chaptersRead.push(id);if(!state.readingDays.includes(today()))state.readingDays.push(today());save()}
function streak(){let n=0,d=new Date();for(;;){const k=dateKey(d);if(state.readingDays.includes(k)){n++;d.setDate(d.getDate()-1)}else if(n===0&&k===today()){d.setDate(d.getDate()-1)}else break}return n}
function toast(msg,type=''){const x=document.createElement('div');x.className='toast '+type;x.textContent=msg;$('#toastRoot').append(x);setTimeout(()=>x.remove(),3100)}
function modal(html,cls=''){$('#modalRoot').innerHTML=`<div class="modal-backdrop"><div class="modal ${cls}" role="dialog" aria-modal="true">${html}</div></div>`;setTimeout(()=>$('.modal input,.modal textarea')?.focus(),20);$('.modal-backdrop').onclick=e=>{if(e.target.classList.contains('modal-backdrop'))closeModal()}}
function closeModal(){window.KingdomDemo?.dispose?.({restoreFocus:false});$('#modalRoot').innerHTML=''}
function openShortcutsGuide(){
  modal(`<div class="modal-head"><div><div class="eyebrow">QUICK REFERENCE</div><h2>Keyboard shortcuts</h2><p>Navigate Scripture and move around the page without reaching for the mouse.</p></div><button class="close-btn" data-close aria-label="Close keyboard shortcuts guide">×</button></div>
    <ul class="shortcut-list">
      <li class="shortcut-row"><span class="shortcut-keys"><kbd>→</kbd></span><span><strong>Next verse</strong> · opens the reader and crosses chapter/book boundaries</span></li>
      <li class="shortcut-row"><span class="shortcut-keys"><kbd>←</kbd></span><span><strong>Previous verse</strong> · opens the reader and crosses chapter/book boundaries</span></li>
      <li class="shortcut-row"><span class="shortcut-keys"><kbd>↑</kbd></span><span><strong>Scroll up</strong> · moves about three quarters of a screen</span></li>
      <li class="shortcut-row"><span class="shortcut-keys"><kbd>↓</kbd></span><span><strong>Scroll down</strong> · moves about three quarters of a screen</span></li>
      <li class="shortcut-row"><span class="shortcut-keys"><kbd>Ctrl</kbd><span>or</span><kbd>⌘</kbd><span>+</span><kbd>K</kbd></span><span><strong>Command search</strong></span></li>
      <li class="shortcut-row"><span class="shortcut-keys"><kbd>B</kbd></span><span><strong>Open Bible reader</strong></span></li>
      <li class="shortcut-row"><span class="shortcut-keys"><kbd>S</kbd></span><span><strong>Open Search</strong></span></li>
      <li class="shortcut-row"><span class="shortcut-keys"><kbd>P</kbd></span><span><strong>Open Ministry Mode</strong></span></li>
    </ul>
    <div class="notice shortcuts-note">Input, text area, and select fields keep their normal keys. In a dialog, Up/Down scrolls its contents; Left/Right verse navigation and B/S/P wait until the dialog closes. Ctrl/Cmd+K still opens command search outside editable fields.</div>`,'shortcuts-modal');
}
function setTitle(t,e='KINGDOM BIBLE'){$('#pageTitle').textContent=t;$('#pageEyebrow').textContent=e}
function chapterOptions(bi,selected){return Array.from({length:books[bi].chapters},(_,i)=>`<option value="${i+1}" ${i+1===selected?'selected':''}>Chapter ${i+1}</option>`).join('')}
/* A chapter can run past 150 verses (Psalm 119 has 176), so a verse picker is the only
   reliable way to reach a verse instead of scrolling the whole chapter. */
function verseOptions(count,selected){const n=clamp(Number(selected)||1,1,count);return Array.from({length:count},(_,i)=>`<option value="${i+1}" ${i+1===n?'selected':''}>Verse ${i+1}</option>`).join('')}
function focusVerse(v){const el=$('#v'+v);if(!el)return;$$('.verse').forEach(x=>x.classList.remove('jump'));el.classList.add('jump');el.scrollIntoView({behavior:'smooth',block:'center'})}
function goToVerse(v){const sel=$('#readerVerse'),n=clamp(Number(v)||1,1,sel?sel.options.length:1);state.reader.lastVerse=n;save();if(sel)sel.value=String(n);focusVerse(n)}
function translationOptions(sel){return Object.entries(TR).map(([k,v])=>`<option value="${k}" ${k===sel?'selected':''}>${v}</option>`).join('')}

/* HOME */
async function renderHome(){
  setTitle('Home');const dailyRefs=['John 3:16','Psalms 119:105','Proverbs 3:5','Isaiah 41:10','Romans 8:28','Philippians 4:6','Matthew 6:33','Joshua 1:9','2 Corinthians 5:7','Psalms 46:1'];
  const dr=dailyRefs[Math.floor(Date.now()/86400000)%dailyRefs.length],last=state.reader;
  /* A failed verse fetch must not blank Home, but the bundled devotional
     excerpt is not silently labelled as the reader's selected Bible edition. */
  let dv=null;try{dv=await getVerse(dr)}catch(e){console.warn('verse of the day failed',e)}
  dv=dv&&dv.text?dv:{text:DEVOTIONAL.verse,ref:DEVOTIONAL.scripture,translation:null,fallback:true};
  $('#main').innerHTML=`<div class="page">
    <div class="welcome-row"><div><div class="eyebrow">${esc(fmtDate())}</div><h1 class="hero-title">Good ${new Date().getHours()<12?'morning':new Date().getHours()<18?'afternoon':'evening'}, ${esc(displayName())}.</h1><p class="lead">Make space for the Word today.</p></div><div style="display:flex;gap:8px;flex-wrap:wrap"><button class="secondary-btn" id="resumeTop">▤ Continue reading</button><button class="primary-btn" id="homeUpgrade">✦ Try Pro free</button></div></div>
    <div class="home-membership card"><div><div class="eyebrow">KINGDOM BIBLE PRO</div><strong>30 days to build a deeper rhythm</strong><p>Unlock ministry tools, guided study, AI Bible questions, and referral rewards. Read the <a href="/privacy" target="_blank">privacy</a> and <a href="/refund" target="_blank">refund</a> policy before subscribing.</p></div><button class="secondary-btn small-btn" id="homeWhatsApp">WhatsApp support</button></div>
    <div class="daily-grid"><article class="card verse-card"><div class="eyebrow">${dv.fallback?'DEVOTIONAL EXCERPT · NOT A TRANSLATION LOOKUP':'VERSE OF THE DAY · '+TR[dv.translation]}</div><blockquote>"${esc(dv.text)}"</blockquote><cite>— ${esc(dv.ref)}</cite><div class="card-actions"><button class="secondary-btn small-btn" id="dailySave">♡ Save</button><button class="secondary-btn small-btn" id="dailyShare">↗ Share</button><button class="secondary-btn small-btn" id="dailyOpen">Read chapter</button></div></article>
    <div class="today-stack"><article class="card continue-card"><span class="book-mark">${esc(books[last.book].name[0])}</span><div class="eyebrow">CONTINUE READING</div><h3>${esc(books[last.book].name)} ${last.chapter}</h3><p>Resume where you last stopped.</p><button class="text-btn" id="resumeReading">Continue →</button></article><article class="card devotional-card"><div class="eyebrow">TODAY'S DEVOTIONAL · ${esc((state.profile.devotionalTrack||'adult')==='youth'?'YOUTH':'ADULT')}</div><h3>${DEVOTIONAL.title}</h3><p>${DEVOTIONAL.scripture} · 5 min read</p><button class="text-btn" data-route="devotional">Read devotional →</button></article></div></div>
    <div class="section-head"><div><h2>Today with God</h2><p>Personal activity only — never a measure of spiritual worth.</p></div></div>
    <div class="home-stats"><div class="card stat-card"><span class="stat-icon">♨</span><div><strong>${streak()}</strong><small>day reading streak</small></div></div><div class="card stat-card"><span class="stat-icon">▤</span><div><strong>${state.chaptersRead.length}</strong><small>chapters read</small></div></div><div class="card stat-card"><span class="stat-icon">♡</span><div><strong>${Object.keys(state.bookmarks).length}</strong><small>verses saved</small></div></div><div class="card stat-card"><span class="stat-icon">♧</span><div><strong>${state.prayers.length}</strong><small>prayer entries</small></div></div></div>
    <div class="section-head"><div><h2>Quick actions</h2><p>Scripture-centered tools, one tap away.</p></div></div><div class="quick-grid">${QUICK.map(q=>`<button class="quick-card" data-route="${q[0]}"><span>${q[1]}</span><strong>${q[2]}</strong></button>`).join('')}</div>
    <section class="card home-demo-card" aria-labelledby="homeDemoTitle"><div class="home-demo-copy"><div class="eyebrow">KINGDOM BIBLE PRO · PRODUCT PREVIEW</div><h2 id="homeDemoTitle">Read deeper. Serve with confidence.</h2><p>Watch a short visual tour of Scripture reading, focused study, daily plans, prayer, and Ministry Mode. Then explore the features in the guided interactive demo.</p><div class="home-demo-actions"><button class="primary-btn" id="playDemo" type="button">▶ Explore the interactive demo</button><span class="home-demo-duration">34-second video · 1-minute guided tour</span></div></div><figure class="home-demo-media"><video class="home-demo-video" controls preload="none" playsinline poster="/assets/kingdom-bible-product-preview.jpg?v=1.3.0" aria-label="KINGDOM BIBLE product preview showing Scripture reading, study, plans, prayer and Ministry Mode"><source src="/assets/kingdom-bible-product-preview.mp4?v=1.3.0" type="video/mp4">Your browser cannot play this video. Open the guided interactive demo instead.</video><figcaption class="home-demo-video-caption">Illustrative sample screens · no personal account data shown</figcaption><details class="home-demo-transcript"><summary>Read the video transcript</summary><ol><li><strong>A quieter space for Scripture.</strong> Read, study, and serve with tools made to work together.</li><li><strong>Bible reading.</strong> Choose a book, chapter, and translation; save verses and notes.</li><li><strong>Search and study.</strong> Search by word, phrase, or reference, then explore context and related passages.</li><li><strong>Plans and prayer.</strong> Follow a reading plan, track progress, and keep a private prayer journal.</li><li><strong>Ministry Mode.</strong> Prepare an audience display and control it from the presenter screen.</li><li><strong>KINGDOM BIBLE PRO.</strong> Explore voice reading, focused study, and hands-free presentation.</li></ol></details></figure></section>
    <div class="section-head"><div><h2>Your next step</h2><p>A gentle rhythm for today.</p></div></div><div class="card" style="padding:20px;display:flex;gap:16px;align-items:center;flex-wrap:wrap"><div class="stat-icon">◇</div><div style="flex:1;min-width:220px"><strong>Memory verse · ${dv.ref}</strong><p style="margin:4px 0;color:var(--muted);font-size:12px">Read it aloud, hide key words, then recall it from memory.</p></div><button class="secondary-btn" id="memoryStart">Begin practice</button></div>
  </div>`;
  const resume=()=>{state.reader={...last};navigate('bible')};$('#resumeTop').onclick=resume;$('#resumeReading').onclick=resume;$('#homeUpgrade').onclick=()=>window.KingdomPremium?.open();const hw=$('#homeWhatsApp');if(hw)hw.onclick=()=>window.open(window.KingdomPremium?.supportText?.()||'https://wa.me/2348134438808?text=Hello%20KINGDOM%20BIBLE%20support','_blank','noopener');
  $('#dailyOpen').onclick=()=>openReference(dv.ref);$('#dailySave').onclick=()=>{state.bookmarks[dv.ref]={text:dv.text,date:today(),folder:'Favorite Scriptures'};save();toast('Verse saved','success')};$('#dailyShare').onclick=()=>shareText(`${dv.text}\n— ${dv.ref} (${dv.translation?TR[dv.translation]:'Devotional excerpt'})`);$('#memoryStart').onclick=()=>openMemory(dv);$('#playDemo').onclick=()=>{if(window.KingdomDemo?.open)window.KingdomDemo.open();else toast('The guided demo is still loading — please try again in a moment.')};
}

/* DAILY BIBLE QUIZ · 20 questions per local day, replay without limits. */
function quizDateLabel(day=window.KingdomQuiz.dayKey(new Date())){
  const d=new Date(`${day}T12:00:00`);
  return Number.isNaN(d.getTime())?day:new Intl.DateTimeFormat('en',{weekday:'long',year:'numeric',month:'long',day:'numeric'}).format(d);
}
function currentQuizName(){return String(state.quizStats?.preferredName||state.quizStats?.lastResult?.preferredName||state.profile.name||'Bible Explorer').trim()||'Bible Explorer'}
function renderQuiz(full='quiz'){
  setTitle('Bible Quiz','DAILY SCRIPTURE CHALLENGE');
  const page=String(full||'quiz').split('/')[1]||'';
  if(page==='play'){
    if(!quizRun){const day=window.KingdomQuiz.dayKey(new Date());quizRun={day,questions:window.KingdomQuiz.selectDailyQuestions(window.KingdomQuizBank,day),answers:Array(window.KingdomQuiz.DAILY_COUNT).fill(null),index:0,startedAt:Date.now()}}
    renderQuizQuestion();return;
  }
  if(page==='result'&&state.quizStats?.lastResult){renderQuizResult();return}
  renderQuizHome();
}
function renderQuizHome(){
  const stats=state.quizStats||{plays:0,best:0,history:[]},best=Number(stats.best)||0;
  const recent=(stats.history||[]).slice(0,4);
  $('#main').innerHTML=`<div class="page quiz-page">
    <section class="quiz-hero"><div class="quiz-hero-copy"><div class="eyebrow">FRESH SET EVERY DAY · PLAY ANYTIME</div><h1>Know the Word.<br><span>Challenge a friend.</span></h1><p>Take a thoughtful, difficulty-balanced Bible challenge built to test what you remember—and point you back to Scripture.</p><div class="quiz-hero-facts"><span>✧ Exactly 20 questions</span><span>↻ Unlimited replays</span><span>◷ No timer</span></div><button class="primary-btn quiz-start" id="quizStart">Start today’s challenge <span aria-hidden="true">→</span></button><small class="quiz-reset">${esc(quizDateLabel())} · New questions at your local midnight</small></div><div class="quiz-hero-art" aria-hidden="true"><div class="quiz-orbit orbit-a"></div><div class="quiz-orbit orbit-b"></div><div class="quiz-book">📖</div><span class="quiz-spark spark-a">✦</span><span class="quiz-spark spark-b">✧</span><span class="quiz-art-label">20<br>QUESTIONS</span></div></section>
    <div class="quiz-overview-grid"><article class="card quiz-overview-card"><span class="quiz-stat-icon">↻</span><div><strong>${Number(stats.plays)||0}</strong><small>replays on this device</small></div></article><article class="card quiz-overview-card"><span class="quiz-stat-icon">♛</span><div><strong>${best}<small class="quiz-stat-total"> / ${window.KingdomQuiz.DAILY_COUNT}</small></strong><small>personal best</small></div></article><article class="card quiz-overview-card"><span class="quiz-stat-icon">⚡</span><div><strong>5 · 7 · 8</strong><small>easy · medium · hard</small></div></article></div>
    <section class="quiz-how"><div class="section-head"><div><div class="eyebrow">A FAIR, FRIENDLY TEST</div><h2>How the challenge works</h2></div></div><div class="quiz-how-grid"><article><span>01</span><h3>A daily mix</h3><p>Twenty questions rotate from a larger bank, with a range of difficulty and new selections each day.</p></article><article><span>02</span><h3>Think it through</h3><p>Take your time. You can skip a question, move back, and change your answer before submitting.</p></article><article><span>03</span><h3>Share your score</h3><p>See your result, review the references, then download or share a name-personalized certificate.</p></article></div></section>
    <section class="quiz-history-section"><div class="section-head"><div><div class="eyebrow">YOUR PROGRESS</div><h2>Recent attempts</h2></div></div>${recent.length?`<div class="card quiz-history-list">${recent.map(x=>`<div class="quiz-history-row"><span class="quiz-history-date">${esc(quizDateLabel(x.day))}</span><span class="quiz-history-score">${Number(x.correct)||0} / ${Number(x.total)||20}</span><span class="quiz-history-percent">${Number(x.percent)||0}%</span></div>`).join('')}</div>`:'<div class="card quiz-empty-history">Your attempts and best score save here first, then sync to your account when you are online. Start a challenge whenever you’re ready.</div>'}</section>
  </div>`;
  $('#quizStart').onclick=startDailyQuiz;
}
function startDailyQuiz(){
  const day=window.KingdomQuiz.dayKey(new Date());
  quizRun={day,questions:window.KingdomQuiz.selectDailyQuestions(window.KingdomQuizBank,day),answers:Array(window.KingdomQuiz.DAILY_COUNT).fill(null),index:0,startedAt:Date.now()};
  navigate('quiz/play');
}
function renderQuizQuestion(){
  if(!quizRun||!quizRun.questions||quizRun.questions.length!==window.KingdomQuiz.DAILY_COUNT){quizRun=null;renderQuizHome();return}
  const run=quizRun,idx=run.index,q=run.questions[idx],selected=run.answers[idx],count=run.answers.filter(a=>a!==null&&a!==undefined).length;
  const letters=['A','B','C','D'];
  $('#main').innerHTML=`<div class="page quiz-page quiz-play-page"><div class="quiz-play-top"><button class="text-btn" id="quizExit">← Challenge home</button><span class="pill">DAILY CHALLENGE · ${esc(quizDateLabel(run.day))}</span></div><section class="card quiz-question-card"><div class="quiz-progress-head"><div><div class="eyebrow">QUESTION ${idx+1} OF ${window.KingdomQuiz.DAILY_COUNT}</div><h1>Take a moment. Trust what you know.</h1></div><span class="quiz-level level-${esc(q.difficulty)}">${esc(q.difficulty)} level</span></div><div class="quiz-progress" role="progressbar" aria-label="Question progress" aria-valuemin="1" aria-valuemax="${window.KingdomQuiz.DAILY_COUNT}" aria-valuenow="${idx+1}"><span style="width:${Math.round((idx+1)/window.KingdomQuiz.DAILY_COUNT*100)}%"></span></div><p class="quiz-progress-note">${count} answered · ${window.KingdomQuiz.DAILY_COUNT-idx} to go</p><div class="quiz-question-number">${String(idx+1).padStart(2,'0')}</div><h2 class="quiz-question-prompt">${esc(q.prompt)}</h2><div class="quiz-options" role="group" aria-label="Answer choices">${q.options.map((option,i)=>`<button class="quiz-option ${selected===i?'selected':''}" data-quiz-answer="${i}" aria-pressed="${selected===i?'true':'false'}"><span class="quiz-option-letter">${letters[i]}</span><span>${esc(option)}</span><span class="quiz-option-check" aria-hidden="true">${selected===i?'✓':''}</span></button>`).join('')}</div><div class="quiz-question-footer"><button class="secondary-btn" id="quizPrevious" ${idx===0?'disabled':''}>← Previous</button><span class="quiz-selection-hint">${selected===null?'Choose an answer—or skip to return later.':'Your answer is saved for this run.'}</span><button class="primary-btn" id="quizNext">${idx===window.KingdomQuiz.DAILY_COUNT-1?(selected===null?'Finish (skip)':'Finish challenge'):(selected===null?'Skip question':'Next question')} <span aria-hidden="true">→</span></button></div></section><p class="quiz-privacy-note">No timer or leaderboard pressure. Your attempts save on this device first and sync with your account when online.</p></div>`;
  $$('.quiz-option').forEach(b=>b.onclick=()=>{run.answers[idx]=Number(b.dataset.quizAnswer);renderQuizQuestion()});
  $('#quizPrevious').onclick=()=>{if(run.index>0){run.index--;renderQuizQuestion()}};
  $('#quizNext').onclick=()=>{if(run.index<window.KingdomQuiz.DAILY_COUNT-1){run.index++;renderQuizQuestion()}else finishQuiz()};
  $('#quizExit').onclick=()=>navigate('quiz');
}
function finishQuiz(){
  if(!quizRun)return;
  const run=quizRun,summary=window.KingdomQuiz.summarize(run.questions,run.answers),rank=window.KingdomQuiz.rankForScore(summary.correct,summary.total);
  const stats=state.quizStats||(state.quizStats={plays:0,best:0,history:[],preferredName:'',lastResult:null});
  const result={...summary,day:run.day,rank,preferredName:currentQuizName(),answers:run.answers.slice(),questions:run.questions.map(q=>({...q,options:q.options.slice()})),durationSeconds:Math.max(1,Math.round((Date.now()-run.startedAt)/1000)),finishedAt:new Date().toISOString()};
  stats.plays=(Number(stats.plays)||0)+1;stats.best=Math.max(Number(stats.best)||0,summary.correct);stats.lastResult=result;
  stats.history=Array.isArray(stats.history)?stats.history:[];stats.history.unshift({day:run.day,correct:summary.correct,total:summary.total,percent:summary.percent});stats.history=stats.history.slice(0,30);
  if(!stats.preferredName)stats.preferredName=result.preferredName;
  quizRun=null;save();navigate('quiz/result');
}
function renderQuizResult(){
  const r=state.quizStats.lastResult;if(!r){renderQuizHome();return}
  const rank=r.rank||window.KingdomQuiz.rankForScore(r.correct,r.total),questions=Array.isArray(r.questions)?r.questions:[],answers=Array.isArray(r.answers)?r.answers:[];
  const reviews=questions.map((q,i)=>{
    const answer=answers[i],skipped=answer===null||answer===undefined,isCorrect=!skipped&&Number(answer)===Number(q.answer);
    const status=isCorrect?'Correct':skipped?'Skipped':'Incorrect';
    const yourAnswer=skipped?'Skipped':q.options?.[Number(answer)]||'—';
    const correctAnswer=q.options?.[Number(q.answer)]||'—';
    return`<article class="quiz-review-item ${isCorrect?'is-correct':skipped?'is-skipped':'is-wrong'}"><div class="quiz-review-status" role="img" aria-label="${status}">${isCorrect?'✓':skipped?'—':'×'}</div><div class="quiz-review-body"><strong>${i+1}. ${esc(q.prompt)}</strong><span class="quiz-review-label">${status}</span><p><span>Your answer:</span> ${skipped?'<em>Skipped</em>':esc(yourAnswer)}</p><p class="quiz-review-correct"><span>Correct answer:</span> <b>${esc(correctAnswer)}</b></p>${q.reference?`<button class="citation quiz-review-reference" type="button" data-quiz-ref="${esc(q.reference)}">Read ${esc(q.reference)}</button>`:''}</div></article>`
  }).join('');
  $('#main').innerHTML=`<div class="page quiz-page quiz-result-page"><div class="quiz-play-top"><button class="text-btn" id="quizHome">← Challenge home</button><span class="pill">${esc(quizDateLabel(r.day))}</span></div><section class="quiz-result-hero"><div class="quiz-result-laurel" aria-hidden="true">${rank.icon}</div><div class="eyebrow">CHALLENGE COMPLETE</div><h1>${r.correct===r.total?'Flawless recall!':r.correct>=Math.ceil(r.total*.8)?'Excellent work!':'Your next round starts here.'}</h1><p>You finished all ${Number(r.total)||20} questions in today’s Bible challenge.</p><div class="quiz-score-ring" role="img" aria-label="${r.correct} of ${r.total} correct, ${r.percent} percent" style="--score:${Number(r.percent)||0}%"><div><strong>${Number(r.percent)||0}<small>%</small></strong><span>correct</span></div></div><div class="quiz-score-summary"><div><strong>${Number(r.correct)||0}<small> / ${Number(r.total)||20}</small></strong><span>correct answers</span></div><div><strong>${Number(r.points)||0}</strong><span>challenge points</span></div><div><strong>${Number(r.bestStreak)||0}</strong><span>best streak</span></div></div><div class="quiz-rank"><span>${rank.icon}</span><div><strong>${esc(rank.title)}</strong><small>Your challenge title</small></div></div></section>
    <section class="card certificate-panel"><div class="certificate-panel-head"><div><div class="eyebrow">YOUR SHAREABLE CERTIFICATE</div><h2>Challenge your friends</h2><p>Personalize the name, then save or share your result as an image.</p></div><span class="certificate-stamp">✦</span></div><div class="certificate-name-field"><label for="certificateName">Preferred name on certificate</label><input id="certificateName" type="text" maxlength="40" autocomplete="name" value="${esc(currentQuizName())}"/><small>Used for your certificate and synced with your account when online.</small></div><div class="certificate-preview" id="certificatePreview"><img src="${esc(window.KingdomSeasonal?.assets[document.body.dataset.season||'normal']?.logo||'/assets/logo.png')}" alt="" data-seasonal-logo/><div><span>KINGDOM BIBLE · DAILY QUIZ</span><strong id="certificateNamePreview">${esc(currentQuizName())}</strong><b>${Number(r.correct)||0} / ${Number(r.total)||20} CORRECT · ${Number(r.percent)||0}%</b><small>${esc(rank.title)} · ${esc(quizDateLabel(r.day))}</small></div></div><div class="certificate-actions"><button class="primary-btn" id="downloadCertificate">↓ Download certificate</button><button class="secondary-btn" id="shareCertificate">↗ Share result</button></div></section>
    <details open class="card quiz-review"><summary>Answer review · learn from every question <span>${questions.length} questions</span></summary><div class="quiz-review-list">${reviews||'<p>No review data is available for this attempt.</p>'}</div></details><div class="quiz-again-row"><div><strong>Ready for a rematch?</strong><p>Today’s set stays the same. There’s no limit on replays.</p></div><button class="primary-btn" id="quizAgain">Play today’s challenge again ↻</button></div>
  </div>`;
  $('#quizHome').onclick=()=>navigate('quiz');$('#quizAgain').onclick=startDailyQuiz;
  $$('[data-quiz-ref]').forEach(button=>button.onclick=()=>openReference(button.dataset.quizRef));
  const nameInput=$('#certificateName');nameInput.oninput=()=>{const value=nameInput.value.slice(0,40);$('#certificateNamePreview').textContent=value||state.profile.name||'Bible Explorer';state.quizStats.preferredName=value;state.quizStats.lastResult.preferredName=value;save()};
  $('#downloadCertificate').onclick=downloadQuizCertificate;$('#shareCertificate').onclick=shareQuizCertificate;
}
function canvasRoundRect(ctx,x,y,w,h,r){const radius=Math.min(r,w/2,h/2);ctx.beginPath();ctx.moveTo(x+radius,y);ctx.lineTo(x+w-radius,y);ctx.quadraticCurveTo(x+w,y,x+w,y+radius);ctx.lineTo(x+w,y+h-radius);ctx.quadraticCurveTo(x+w,y+h,x+w-radius,y+h);ctx.lineTo(x+radius,y+h);ctx.quadraticCurveTo(x,y+h,x,y+h-radius);ctx.lineTo(x,y+radius);ctx.quadraticCurveTo(x,y,x+radius,y);ctx.closePath()}
async function makeQuizCertificate(){
  const r=state.quizStats?.lastResult;if(!r)throw new Error('Complete a challenge before making a certificate.');
  const canvas=document.createElement('canvas');canvas.width=1400;canvas.height=980;const ctx=canvas.getContext('2d');
  const bg=ctx.createLinearGradient(0,0,1400,980);bg.addColorStop(0,'#071126');bg.addColorStop(.55,'#10234b');bg.addColorStop(1,'#071126');ctx.fillStyle=bg;ctx.fillRect(0,0,1400,980);
  for(let i=0;i<56;i++){const x=(i*193+57)%1400,y=(i*317+39)%980;ctx.fillStyle=i%3===0?'rgba(245,215,120,.42)':'rgba(255,255,255,.16)';ctx.beginPath();ctx.arc(x,y,i%7===0?3:1.5,0,Math.PI*2);ctx.fill()}
  ctx.strokeStyle='#d4af37';ctx.lineWidth=5;canvasRoundRect(ctx,34,34,1332,912,28);ctx.stroke();ctx.strokeStyle='rgba(245,215,120,.38)';ctx.lineWidth=2;canvasRoundRect(ctx,52,52,1296,876,20);ctx.stroke();
  const mode=document.body.dataset.season||window.KingdomSeasonal?.modeForDate(new Date())||'normal',logoPath=window.KingdomSeasonal?.assets[mode]?.logo||'/assets/logo.png';
  try{const image=new Image();image.src=logoPath;if(image.decode)await image.decode();else await new Promise((ok,no)=>{image.onload=ok;image.onerror=no});ctx.drawImage(image,93,72,142,142)}catch{}
  ctx.textAlign='center';ctx.fillStyle='#f5d778';ctx.font='700 22px Arial,sans-serif';ctx.letterSpacing='5px';ctx.fillText('KINGDOM BIBLE  ·  DAILY CHALLENGE',700,116);
  ctx.fillStyle='#f8fafc';ctx.font='700 55px Georgia,serif';ctx.letterSpacing='0px';ctx.fillText('Certificate of Scripture Knowledge',700,274);
  ctx.fillStyle='rgba(226,232,240,.78)';ctx.font='24px Arial,sans-serif';ctx.fillText('Presented to',700,342);
  const name=currentQuizName();let nameSize=68;ctx.fillStyle='#f5d778';ctx.font=`700 ${nameSize}px Georgia,serif`;while(ctx.measureText(name).width>1030&&nameSize>38){nameSize-=2;ctx.font=`700 ${nameSize}px Georgia,serif`}ctx.fillText(name,700,438);
  ctx.strokeStyle='rgba(245,215,120,.52)';ctx.lineWidth=2;ctx.beginPath();ctx.moveTo(255,475);ctx.lineTo(1145,475);ctx.stroke();
  ctx.fillStyle='#f8fafc';ctx.font='700 78px Arial,sans-serif';ctx.fillText(`${Number(r.correct)||0} / ${Number(r.total)||20}`,700,596);
  ctx.fillStyle='#f5d778';ctx.font='700 31px Arial,sans-serif';ctx.fillText(`${Number(r.percent)||0}% CORRECT  ·  ${Number(r.points)||0} POINTS`,700,650);
  const rank=r.rank||window.KingdomQuiz.rankForScore(r.correct,r.total);ctx.fillStyle='#dbeafe';ctx.font='700 26px Arial,sans-serif';ctx.fillText(`${rank.icon}  ${rank.title}`,700,722);
  ctx.fillStyle='rgba(226,232,240,.78)';ctx.font='22px Arial,sans-serif';ctx.fillText(`Completed ${quizDateLabel(r.day)}`,700,802);
  ctx.fillStyle='#f5d778';ctx.font='700 19px Arial,sans-serif';ctx.fillText('20 QUESTIONS  ·  UNLIMITED REPLAYS  ·  CHALLENGE A FRIEND',700,878);
  const blob=await new Promise((resolve,reject)=>canvas.toBlob(b=>b?resolve(b):reject(new Error('Your browser could not create the certificate image.')),'image/png'));
  const slug=name.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'').slice(0,32)||'bible-explorer';
  return new File([blob],`kingdom-bible-certificate-${slug}.png`,{type:'image/png'});
}
async function downloadQuizCertificate(){
  try{const file=await makeQuizCertificate(),url=URL.createObjectURL(file),a=document.createElement('a');a.href=url;a.download=file.name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1500);toast('Certificate downloaded','success')}
  catch(e){toast(e.message||'Could not create certificate','error')}
}
async function shareQuizCertificate(){
  const r=state.quizStats?.lastResult;if(!r)return;
  const text=`${currentQuizName()} scored ${r.correct}/${r.total} (${r.percent}%) in the KINGDOM BIBLE daily challenge. Can you beat that?`;
  try{
    const file=await makeQuizCertificate();
    if(navigator.share&&navigator.canShare?.({files:[file]}))await navigator.share({files:[file],title:'KINGDOM BIBLE Quiz Certificate',text});
    else if(navigator.share)await navigator.share({title:'KINGDOM BIBLE Daily Quiz',text});
    else if(navigator.clipboard?.writeText){await navigator.clipboard.writeText(text);toast('Challenge copied—send it to a friend','success')}
    else{window.prompt('Copy your challenge to share:',text)}
  }catch(e){if(e.name!=='AbortError')toast(e.message||'Sharing is not available here. Try downloading the certificate.','error')}
}

/* BIBLE READER */
async function renderBible(){
  const r=state.reader,book=r.book,chapter=r.chapter,translation=r.translation,data=await loadBook(translation,book);
  if(route!=='bible'||state.reader.book!==book||state.reader.chapter!==chapter||state.reader.translation!==translation)return;
  setTitle('Bible');r.chapter=clamp(r.chapter,1,data.chapters.length);const ch=data.chapters[r.chapter-1];markRead(r.book,r.chapter);
  $('#main').innerHTML=`<div class="page reader-layout"><aside class="card book-panel"><h3>OLD TESTAMENT</h3>${books.slice(0,39).map((b,i)=>bookRow(b,i,r.book)).join('')}<h3>NEW TESTAMENT</h3>${books.slice(39).map((b,j)=>bookRow(b,j+39,r.book)).join('')}</aside>
  <section class="reader-main"><div class="reader-toolbar"><select class="reader-select reader-mobile-books" id="readerBook" aria-label="Book">${books.map((b,i)=>`<option value="${i}" ${i===r.book?'selected':''}>${b.name}</option>`).join('')}</select><select class="reader-select" id="readerChapter" aria-label="Chapter">${chapterOptions(r.book,r.chapter)}</select><select class="reader-select reader-verse-select" id="readerVerse" aria-label="Verse">${verseOptions(ch.length,r.lastVerse)}</select><select class="reader-select" id="readerTranslation" aria-label="Translation">${translationOptions(r.translation)}</select><span class="reader-spacer"></span><button class="icon-btn" id="readerAudio" title="Open Audio Bible player" aria-label="Open Audio Bible player">◉</button><button class="icon-btn" id="readerSettings" title="Reading settings">Aa</button></div>
  <article class="card chapter-paper"><div class="chapter-label">${TR[r.translation]} · ${books[r.book].t==='OT'?'OLD':'NEW'} TESTAMENT</div><h1>${books[r.book].name} ${r.chapter}</h1><div class="scripture-text">${ch.map((v,i)=>verseHTML(v,i+1,r)).join(' ')}</div></article>
  <div class="reader-footer"><button class="secondary-btn" id="prevChapter">← Previous</button><span class="pill">${r.chapter} / ${data.chapters.length}</span><button class="secondary-btn" id="nextChapter">Next →</button></div></section>
  <aside class="card study-panel"><div class="study-tabs"><button class="active">Study</button><button>Notes</button><button>Saved</button></div><div id="contextPanel"><div class="eyebrow">CHAPTER CONTEXT</div><h3>${books[r.book].name} ${r.chapter}</h3><p>Select a verse to open study tools, cross references, notes, highlights, and Scripture assistance.</p><button class="secondary-btn small-btn" data-route="study">Open Study Mode</button><h3>Translation</h3><p>${esc(TR_INFO[r.translation]||'Translation details unavailable')}</p></div></aside></div>`;
  $$('.book-row').forEach(b=>b.onclick=()=>changeReader(+b.dataset.book,1));$('#readerBook').onchange=e=>changeReader(+e.target.value,1);$('#readerChapter').onchange=e=>changeReader(r.book,+e.target.value);$('#readerTranslation').onchange=e=>{state.reader.translation=e.target.value;save();renderBible()};
  $$('.verse').forEach(v=>v.onclick=()=>{const n=+v.dataset.v;const sv=$('#readerVerse');if(sv)sv.value=String(n);openVerse(n,ch[n-1])});$('#prevChapter').onclick=()=>stepChapter(-1);$('#nextChapter').onclick=()=>stepChapter(1);$('#readerSettings').onclick=openReaderSettings;$('#readerAudio').onclick=()=>speakChapter(ch,r);
  if($('#readerVerse'))$('#readerVerse').onchange=e=>goToVerse(+e.target.value);
  if(r.lastVerse>1&&r.lastVerse<=ch.length)setTimeout(()=>focusVerse(r.lastVerse),60);
}
function bookRow(b,i,sel){return `<button class="book-row ${i===sel?'active':''}" data-book="${i}"><span>${b.name}</span><small>${b.chapters}</small></button>`}
function verseHTML(text,v,r){const ref=`${books[r.book].name} ${r.chapter}:${v}`,hl=state.highlights[ref]?.color||'';return `<span class="verse ${hl?'hl-'+hl:''}" data-v="${v}" id="v${v}"><sup class="verse-num">${v}</sup>${text?esc(text):'<em style="color:var(--muted);font-family:var(--ui);font-size:.68em">Verse not included in this edition.</em>'}</span>`}
function changeReader(book,chapter){state.reader.book=book;state.reader.chapter=chapter;state.reader.lastVerse=1;save();renderBible();scrollTo(0,0)}
async function stepChapter(d){let {book,chapter}=state.reader;chapter+=d;if(chapter<1){if(book===0)return;book--;chapter=books[book].chapters}else if(chapter>books[book].chapters){if(book===65)return;book++;chapter=1}changeReader(book,chapter)}
function readerVerseAtViewport(){
  if(route==='bible'){
    const viewport=window.innerHeight||document.documentElement.clientHeight||600;
    const anchor=Math.min(Math.max(80,viewport*.16),viewport*.45);
    const visible=$$('.verse').find(el=>{
      if(typeof el.getBoundingClientRect!=='function')return false;
      const rect=el.getBoundingClientRect();return rect.bottom>anchor&&rect.top<viewport;
    });
    const current=Number(visible?.dataset.v);
    if(Number.isInteger(current)&&current>0)return current;
  }
  const selected=Number($('.verse.selected')?.dataset.v);
  return selected>0?selected:(Number(state.reader.lastVerse)||1);
}
function focusReaderVerse(verse){
  const el=$(`#v${verse}`);if(!el)return false;
  $$('.verse.selected').forEach(x=>x.classList.remove('selected'));
  el.classList.add('selected');
  if(typeof el.scrollIntoView==='function')el.scrollIntoView({behavior:'smooth',block:'center'});
  return true;
}
async function stepVerse(direction){
  if(!books.length||!direction)return false;
  const current=state.reader,translation=current.translation||'kjv';
  let book=clamp(Number(current.book)||0,0,books.length-1);
  let chapter=clamp(Number(current.chapter)||1,1,books[book].chapters);
  let data=await loadBook(translation,book);
  if(!Array.isArray(data?.chapters))return false;
  let verses=data.chapters[chapter-1]||[];
  if(!verses.length)return false;
  let verse=clamp(route==='bible'?readerVerseAtViewport():(Number(current.lastVerse)||1),1,verses.length);
  if(direction>0){
    if(verse<verses.length)verse++;
    else if(chapter<data.chapters.length){chapter++;verse=1}
    else if(book<books.length-1){book++;chapter=1;data=await loadBook(translation,book);verse=1}
    else{toast('You are at the last verse in the Bible');return false}
  }else{
    if(verse>1)verse--;
    else if(chapter>1){chapter--;data=await loadBook(translation,book);verse=data.chapters[chapter-1]?.length||1}
    else if(book>0){book--;data=await loadBook(translation,book);chapter=data.chapters.length;verse=data.chapters[chapter-1]?.length||1}
    else{toast('You are at the first verse in the Bible');return false}
  }
  const chapterChanged=book!==current.book||chapter!==current.chapter;
  state.reader={...current,book,chapter,lastVerse:verse};save();
  if(route!=='bible')await navigate('bible');
  else if(chapterChanged)await renderBible();
  focusReaderVerse(verse);return true;
}
function queueVerseStep(direction){
  verseStepQueue=verseStepQueue.then(()=>stepVerse(direction)).catch(error=>{
    console.error('Keyboard verse navigation failed:',error);toast('Could not load that Bible verse','error');
  });
  return verseStepQueue;
}
async function openReference(ref,tr=state.reader.translation){
  const p=parseRef(ref);
  if(!p){toast('Reference not recognized — try "John 3:16"','error');return}
  const translation=String(tr||state.reader.translation||'kjv').toLowerCase();
  if(!Object.prototype.hasOwnProperty.call(TR,translation)){toast(`Unsupported Bible translation "${translation}".`,'error');return}
  try{
    const data=await loadBook(translation,p.book),chapter=data.chapters[p.chapter-1];
    if(!chapter){toast(`${books[p.book].name} ${p.chapter} is not available in ${TR[translation]}.`,'error');return}
    if(p.verse!=null&&p.verse>chapter.length){
      toast(`${TR[translation]} has no separately numbered ${books[p.book].name} ${p.chapter}:${p.verse}; verse numbering differs in this edition.`,'error');return;
    }
  }catch(error){toast(error.message||`Could not load ${TR[translation]} Scripture data.`,'error');return}
  const vv=p.verse||1;state.reader.translation=translation;state.reader.book=p.book;state.reader.chapter=p.chapter;state.reader.lastVerse=vv;save();navigate('bible');setTimeout(()=>focusVerse(vv),350)
}
function openVerse(v,text){const r=state.reader,ref=`${books[r.book].name} ${r.chapter}:${v}`;selectedVerse={ref,text,book:r.book,chapter:r.chapter,verse:v,translation:r.translation};state.reader.lastVerse=v;save();modal(`<div class="verse-sheet"><div class="modal-head"><div><div class="eyebrow">${TR[r.translation]} · SELECTED VERSE</div><h2>${esc(ref)}</h2></div><button class="close-btn" data-close>×</button></div><div class="selected-passage">"${esc(text)}"<cite>${esc(ref)} · ${TR[r.translation]}</cite></div><div class="action-grid"><button class="action-btn" data-vact="bookmark"><span>♡</span>${state.bookmarks[ref]?'Unsave':'Save'}</button><button class="action-btn" data-vact="highlight"><span>▰</span>Highlight</button><button class="action-btn" data-vact="note"><span>✏</span>Note</button><button class="action-btn" data-vact="copy"><span>▢</span>Copy</button><button class="action-btn" data-vact="share"><span>↗</span>Share</button><button class="action-btn" data-vact="compare"><span>◫</span>Compare</button><button class="action-btn" data-vact="xref"><span>↔</span>Cross refs</button><button class="action-btn" data-vact="ai"><span>✦</span>Study</button><button class="action-btn" data-vact="prayer"><span>♧</span>Prayer</button><button class="action-btn" data-vact="memory"><span>◇</span>Memorize</button><button class="action-btn" data-vact="present"><span>↗</span>Present</button><button class="action-btn" data-vact="collection"><span>⊕</span>Collection</button></div></div>`,'verse-modal');$$('[data-vact]').forEach(b=>b.onclick=()=>verseAction(b.dataset.vact))}
async function verseAction(a){const v=selectedVerse;if(a==='bookmark'){if(state.bookmarks[v.ref])delete state.bookmarks[v.ref];else state.bookmarks[v.ref]={text:v.text,date:today(),folder:'Favorite Scriptures'};save();closeModal();toast(state.bookmarks[v.ref]?'Verse saved':'Bookmark removed','success')}
 else if(a==='highlight')openHighlights();else if(a==='note')openNote(v);else if(a==='copy'){await navigator.clipboard.writeText(`"${v.text}" — ${v.ref} (${TR[v.translation]})`);toast('Copied to clipboard');closeModal()}else if(a==='share')shareText(`${v.text}\n— ${v.ref} (${TR[v.translation]})`);else if(a==='compare')openCompare(v);else if(a==='xref')openXrefs(v);else if(a==='ai'){closeModal();state.aiContext=v;save();navigate('study')}else if(a==='prayer'){closeModal();openPrayerForm(v)}else if(a==='memory')openMemory(v);else if(a==='present'){closeModal();state.ministry.current=v;save();navigate('ministry')}else toast('Custom collections are coming soon')}
function openHighlights(){modal(`<div class="modal-head"><div><h2>Highlight verse</h2><p>${esc(selectedVerse.ref)}</p></div><button class="close-btn" data-close>×</button></div><div class="highlight-colors">${['yellow','blue','green','red','purple','orange'].map(c=>`<button class="color-dot" data-color="${c}" style="background:${c==='yellow'?'#facc15':c==='blue'?'#3b82f6':c==='green'?'#22c55e':c==='red'?'#ef4444':c==='purple'?'#a855f7':'#f97316'}" aria-label="${c}"></button>`).join('')}</div><div class="modal-actions"><button class="secondary-btn" id="clearHighlight">Remove highlight</button></div>`);$$('[data-color]').forEach(b=>b.onclick=()=>{state.highlights[selectedVerse.ref]={color:b.dataset.color,text:selectedVerse.text,date:today()};save();closeModal();renderBible();toast('Highlight saved','success')});$('#clearHighlight').onclick=()=>{delete state.highlights[selectedVerse.ref];save();closeModal();renderBible()}}
function openNote(v){const old=state.notes[v.ref]||{};modal(`<div class="modal-head"><div><h2>Scripture note</h2><p>${esc(v.ref)}</p></div><button class="close-btn" data-close>×</button></div><div class="form-grid"><div class="field full"><label>Title</label><input id="noteTitle" value="${esc(old.title||'')}" placeholder="What stood out?"/></div><div class="field full"><label>Note</label><textarea id="noteBody" placeholder="Write your reflection">${esc(old.content||'')}</textarea></div><div class="field full"><label>Tags</label><input id="noteTags" value="${esc((old.tags||[]).join(', '))}" placeholder="faith, study, sermon"/></div></div><div class="modal-actions">${old.content?'<button class="danger-btn" id="deleteNote">Delete</button>':''}<button class="secondary-btn" data-close>Cancel</button><button class="primary-btn" id="saveNote">Save note</button></div>`);$('#saveNote').onclick=()=>{state.notes[v.ref]={title:$('#noteTitle').value.trim()||v.ref,content:$('#noteBody').value.trim(),tags:$('#noteTags').value.split(',').map(x=>x.trim()).filter(Boolean),text:v.text,date:today()};save();closeModal();toast('Note saved','success')};if($('#deleteNote'))$('#deleteNote').onclick=()=>{delete state.notes[v.ref];save();closeModal();toast('Note deleted')}}
async function openCompare(v){
  const vals=await Promise.all(Object.keys(TR).map(async translation=>{
    try{
      const result=await getVerse(v.ref,translation);
      return result||{translation,error:'The reference could not be resolved in this edition.'};
    }catch(error){return{translation,error:error.message||`Could not load ${TR[translation]} Scripture data.`}}
  }));
  modal(`<div class="modal-head"><div><h2>Compare translations</h2><p>${esc(v.ref)} · Seven 66-book editions</p></div><button class="close-btn" data-close>×</button></div><div class="notice">Geneva keeps native verse numbering. This view requests the same numeric reference in each edition; it does not crosswalk differing versification. Missing text and load errors are marked per edition—never substituted.</div>${vals.map(x=>`<div style="padding:14px 0;border-bottom:1px solid var(--line)"><span class="pill">${TR[x.translation]}</span>${x.text&&!x.missing?`<small style="display:block;margin-top:8px;color:var(--muted)">${esc(x.ref)}</small>`:''}<p style="font:17px/1.7 var(--scripture);margin:9px 0">${esc(x.error||(!x.text||x.missing?'This numbered verse is unavailable or omitted in this edition. No text was substituted.':x.text))}</p></div>`).join('')}`)
}
async function loadXrefs(bi){if(xrefCache.has(bi))return xrefCache.get(bi);const d=await(await fetch(`/data/xrefs/${bi}.json`)).json();xrefCache.set(bi,d);return d}
async function openXrefs(v){const d=await loadXrefs(v.book),refs=d[v.ref]||[];modal(`<div class="modal-head"><div><h2>Cross references</h2><p>${esc(v.ref)} · Treasury of Scripture Knowledge</p></div><button class="close-btn" data-close>×</button></div>${refs.length?`<div>${refs.map(r=>`<button class="xref" data-ref="${esc(r.split(',')[0])}">${esc(r)}</button>`).join('')}</div>`:'<div class="empty-state"><p>No cross references are indexed for this verse.</p></div>'}<div class="notice" style="margin-top:15px">Cross references suggest related passages; they are study aids, not part of the Bible text.</div>`);$$('[data-ref]').forEach(b=>b.onclick=()=>openReference(b.dataset.ref))}
function openReaderSettings(){modal(`<div class="modal-head"><div><h2>Reading appearance</h2><p>Make the Bible comfortable to read.</p></div><button class="close-btn" data-close>×</button></div><div class="field"><label>Text size · <span id="fontVal">${state.profile.fontSize}px</span></label><input id="fontRange" type="range" min="15" max="34" value="${state.profile.fontSize}"/></div><div class="field" style="margin-top:16px"><label>Line spacing</label><select id="lineSelect"><option value="1.6">Compact</option><option value="1.9" ${state.profile.lineHeight==1.9?'selected':''}>Comfortable</option><option value="2.2" ${state.profile.lineHeight==2.2?'selected':''}>Spacious</option></select></div><select id="voiceSelect" aria-label="Read-aloud voice"><option value="device" ${state.profile.voice!=='studio'?'selected':''}>Device read-aloud (works offline)</option><option value="studio" ${state.profile.voice==='studio'?'selected':''}>Studio voice (clearer, needs connection and account)</option></select></div><div class="modal-actions"><button class="primary-btn" id="applyReading">Apply</button></div>`);$('#fontRange').oninput=e=>$('#fontVal').textContent=e.target.value+'px';$('#applyReading').onclick=()=>{state.profile.fontSize=+$('#fontRange').value;state.profile.lineHeight=+$('#lineSelect').value;state.profile.voice=$('#voiceSelect').value==='studio'?'studio':'device';save();window.KingdomAudioPlayer?.refresh?.();closeModal();renderBible()}}
/* The reader's toolbar opens the persistent player. It speaks individual
   verses on-device, or a Studio segment with estimated in-clip verse timing. */
function stopStudio(){if(window.KingdomAudioPlayer){window.KingdomAudioPlayer.stop();return true}return false}
function speakChapter(ch,r){initAudioPlayer();const current=state.reader||r;return window.KingdomAudioPlayer?.playChapter(current.book,current.chapter,current.lastVerse||1)}

/* SEARCH */
function renderSearch(){setTitle('Search');$('#main').innerHTML=`<div class="page"><div class="search-hero"><div class="eyebrow">FAST · COMPLETE · OFFLINE-CAPABLE</div><h1>Search the Scriptures</h1><p class="lead" style="margin:auto">Search every verse by word, exact phrase, or reference across public-domain Bible translations.</p><form class="big-search" id="searchForm"><input id="searchBox" value="${esc(searchState.query)}" placeholder='Try "faith", "fear not", or John 3:16' autocomplete="off"/><button class="primary-btn">Search</button></form><div class="search-filters"><button class="filter-chip active" data-test="all">All Bible</button><button class="filter-chip" data-test="ot">Old Testament</button><button class="filter-chip" data-test="nt">New Testament</button><select class="filter-chip" id="searchTr">${translationOptions(state.reader.translation)}</select></div></div><div class="results-wrap" id="searchResults">${renderSearchResults()}</div></div>`;
  let testament='all';$('#searchForm').onsubmit=e=>{e.preventDefault();performSearch($('#searchBox').value,testament,$('#searchTr').value)};$$('[data-test]').forEach(b=>b.onclick=()=>{$$('[data-test]').forEach(x=>x.classList.remove('active'));b.classList.add('active');testament=b.dataset.test;if(searchState.query)performSearch(searchState.query,testament,$('#searchTr').value)});$$('.result-item').forEach(bindResult);const p=parseRef(searchState.query);if(p&&searchState.results.length===0)openReference(searchState.query)
}
function renderSearchResults(){if(searchState.status)return `<div class="empty-state"><p>${esc(searchState.status)}</p></div>`;if(!searchState.query)return `<div class="card"><div class="empty-state"><div class="empty-icon">⌕</div><h3>Find a word, phrase, or passage</h3><p>Exact phrases can be placed in quotation marks. Search loads only when you need it.</p></div></div>`;if(!searchState.results.length)return `<div class="card"><div class="empty-state"><h3>No verses found</h3><p>Check spelling, try fewer words, or select another translation.</p></div></div>`;return `<div class="section-head"><div><h2>${searchState.total.toLocaleString()} result${searchState.total===1?'':'s'}</h2><p>Showing the first ${searchState.results.length}</p></div></div><div class="card">${searchState.results.map((r,i)=>{const a=esc(r.text.slice(0,r.at)),b=esc(r.text.slice(r.at,r.at+r.len)),c=esc(r.text.slice(r.at+r.len));return `<article class="result-item" data-result="${i}"><strong>${r.bookName} ${r.chapter}:${r.verse} · ${TR[r.translation]}</strong><p>${a}<mark>${b}</mark>${c}</p><span class="result-meta">Open verse in Bible reader →</span></article>`}).join('')}</div>`}
function performSearch(q,testament='all',translation=state.reader.translation){q=q.trim();if(!q)return;const ref=parseRef(q);if(ref&&ref.verse!=null){openReference(q,translation);return}searchState={query:q,results:[],total:0,status:'Searching the complete Bible…'};$('#searchResults').innerHTML=renderSearchResults();if(!searchWorker){searchWorker=new Worker('/search-worker.js');searchWorker.onmessage=e=>{if(e.data.type==='status'){searchState.status=e.data.message}else if(e.data.type==='results'){searchState.results=e.data.results;searchState.total=e.data.total;searchState.status='';state.history=[e.data.query,...state.history.filter(x=>x!==e.data.query)].slice(0,10);save()}else searchState.status=e.data.message;const el=$('#searchResults');if(el){el.innerHTML=renderSearchResults();$$('.result-item').forEach(bindResult)}}}searchWorker.postMessage({type:'search',query:q,testament,translation})}
function bindResult(el){el.onclick=()=>{const r=searchState.results[+el.dataset.result];openReference(`${r.bookName} ${r.chapter}:${r.verse}`,r.translation)}}

/* STUDY / SAFE ASSISTANT */
async function renderStudy(){setTitle('Kingdom AI','STUDY ASSISTANT');const context=state.aiContext,aiReady=!!window.KingdomPremium?.config?.()?.aiReady;$('#main').innerHTML=`<div class="page ai-layout"><aside class="card ai-side"><button class="primary-btn ai-new" id="newStudy"> + New study</button><div class="eyebrow">RECENT STUDIES</div><div class="ai-history">${state.aiHistory.length?state.aiHistory.slice(0,12).map((x,i)=>`<button class="history-item" data-ai-history="${i}">✦ ${esc(x.question.slice(0,32))}</button>`).join(''):'<p style="font-size:11px;color:var(--muted);padding:8px">No saved studies yet.</p>'}</div><div class="notice" style="margin-top:15px">KINGDOM AI never claims divine authority. Explanations are study aids and should be tested against Scripture.</div></aside><section class="card ai-main"><div class="ai-header"><div class="ai-mark">K</div><div><strong>KINGDOM AI</strong><div style="font-size:10px;color:var(--muted)"><span class="status-dot"></span> ${aiReady?'AI-assisted study':'Local Scripture study'}</div></div><span class="pill premium-pill" style="margin-left:auto">${aiReady?'AI · MONTHLY ALLOWANCE':'LOCAL · SAFE'}</span></div><div class="ai-messages" id="aiMessages"><div class="ai-welcome"><div class="ai-mark" style="margin:auto;width:55px;height:55px;font-size:24px">K</div><h2>Study Scripture with clarity.</h2><p class="lead" style="margin:auto">${aiReady?'Ask a Bible-study question. AI answers use your signed-in account’s monthly allowance and are processed by the configured provider.':'Ask about a passage or topic. Responses use the public-domain Bible library and TSK cross references on this device.'}</p>${context?`<div class="notice" style="max-width:620px;margin:20px auto;text-align:left"><strong>Verse context:</strong> ${esc(context.ref)} · ${TR[context.translation]}</div>`:''}<div class="prompt-grid">${['Who betrayed Jesus?','What does John 3:16 mean?','Give me Bible verses about faith','Explain Romans 8:28 in context','Create a study on prayer'].map(q=>`<button class="prompt-card" data-prompt="${esc(q)}">${esc(q)}</button>`).join('')}</div></div></div><form class="ai-composer" id="aiForm"><textarea id="aiInput" rows="1" placeholder="Ask a question about Scripture"></textarea><button class="primary-btn">Ask</button></form><div class="ai-disclaimer">${aiReady?'AI-generated study aid · Your question is sent to the configured AI provider; do not include sensitive personal information. Verify interpretation with Scripture and trusted teachers.':'Local Scripture study guide · Uses on-device Bible data and a reviewed topic dictionary; no AI-generated answer is presented.'}</div></section></div>`;$$('[data-prompt]').forEach(b=>b.onclick=()=>{$('#aiInput').value=b.dataset.prompt;$('#aiForm').requestSubmit()});$('#aiForm').onsubmit=e=>{e.preventDefault();answerStudy($('#aiInput').value)};$('#newStudy').onclick=()=>{delete state.aiContext;save();renderStudy()};$$('[data-ai-history]').forEach(b=>b.onclick=()=>showSavedStudy(state.aiHistory[+b.dataset.aiHistory]));if(context)setTimeout(()=>answerStudy(`Explain ${context.ref} in context.`),120)}
function localStudyVerseCards(list){
  return list.map(verse=>`<div style="margin:10px 0;padding:10px 12px;border-left:3px solid #c9a227;background:rgba(255,255,255,.03);border-radius:0 8px 8px 0"><div style="font-family:var(--scripture,Georgia,serif);font-size:16px">${verse.text?'“'+esc(verse.text)+'”':'Open this reference in the Bible reader.'}</div><div style="margin-top:6px"><button class="citation" data-ref="${esc(verse.ref)}">${esc(verse.ref)}</button></div></div>`).join('');
}
function studyFactAnswer(q){
  const text=String(q||'').toLowerCase();
  const asksPerson=/\bwho\b|\bwhich\s+(?:disciple|person|one)\b/.test(text);
  const asksBetrayal=/\b(?:betray(?:al|ed|est|ing|s|er|ers)?|traitor)\b/.test(text);
  const aboutJesus=/\b(?:jesus|christ|messiah)\b|\bson\s+of\s+man\b/.test(text);
  if(!asksPerson||!asksBetrayal||!aboutJesus)return null;
  return{
    answer:'Judas Iscariot was the disciple who betrayed Jesus. Mark 14:10 names Judas Iscariot and records his going to the chief priests to betray Jesus; Luke 22:47–48 describes Judas approaching Jesus at the arrest.',
    refs:['Mark 14:10','Luke 22:47','Luke 22:48','John 18:2']
  };
}
async function answerLocalStudy(q,fallbackMessage=''){
  q=String(q||'').trim();if(!q)return;
  const box=$('#aiMessages');
  box.innerHTML=`<div class="message user">${esc(q)}</div><div class="ai-answer"><p>Studying the passage and related Scriptures…</p></div>`;
  const fact=studyFactAnswer(q);
  const refMatch=q.match(/([1-3]?\s?[A-Za-z]+(?:\s+of\s+[A-Za-z]+)?\s+\d+:\d+)/i);
  let v=null,refs=[];
  if(!fact&&refMatch)try{v=await getVerse(refMatch[1])}catch{}
  if(!fact&&!v&&state.aiContext)v=state.aiContext;
  if(v){try{const d=await loadXrefs(v.book);refs=(d[v.ref]||[]).slice(0,7)}catch{refs=[]}}
  const topic=(q.match(/(?:about|on)\s+([a-z ]+?)[?.]?$/i)||[])[1]?.trim().toLowerCase();
  let html;
  if(fact){
    const factVerses=[];
    for(const ref of fact.refs){
      try{
        const verse=await getVerse(ref,state.reader.translation);
        factVerses.push(verse||{ref,text:'',translation:state.reader.translation});
      }catch{factVerses.push({ref,text:'',translation:state.reader.translation})}
    }
    html=`<div class="message user">${esc(q)}</div><div class="ai-answer"><div class="eyebrow">LOCAL SCRIPTURE ANSWER</div><h3>Direct answer</h3><p>${esc(fact.answer)}</p><h3>Scripture support · ${esc(TR[state.reader.translation]||'KJV')}</h3>${localStudyVerseCards(factVerses)}<p>These passages identify the person and describe the arrest scene. Read the surrounding chapters for the full narrative.</p></div>`;
  }else if(v){
    const key=(v.text.match(/\b(faith|grace|love|kingdom|gospel|covenant)\b/i)||[])[1]?.toLowerCase();
    html=`<div class="message user">${esc(q)}</div><div class="ai-answer"><div class="eyebrow">SCRIPTURE-BASED STUDY</div><h3>Direct answer</h3><p>${studySummary(v)}</p><h3>Bible text</h3><p style="font-family:var(--scripture);font-size:18px">"${esc(v.text)}" <button class="citation" data-ref="${esc(v.ref)}">${esc(v.ref)} · ${TR[v.translation||state.reader.translation]}</button></p><h3>Biblical context</h3><p>This verse should be read within ${esc(books[v.book].name)} ${v.chapter}. Consider the argument or narrative before and after it rather than treating one sentence in isolation.</p>${key&&DICTIONARY[key]?`<h3>Key term · ${key}</h3><p>${DICTIONARY[key][0]}</p>`:''}<h3>Relevant Scriptures</h3><p>${refs.length?refs.map(r=>`<button class="citation" data-ref="${esc(r.split(',')[0])}">${esc(r)}</button>`).join(' '):'No indexed cross references were found for this verse.'}</p><h3>Interpretation note</h3><p>Christian traditions may emphasize different aspects of this passage. The explanation above is a study aid, not a claim to divine authority. Compare translations, examine the full chapter, and consult trusted teachers.</p><h3>Practical application</h3><p>Read the chapter slowly. Write one truth the passage reveals, one response it invites, and one question for further study. Pray in words shaped by the text rather than treating the explanation as Scripture.</p></div>`;
  }else{
    const t=topic&&DICTIONARY[topic]?topic:Object.keys(DICTIONARY).find(k=>q.toLowerCase().includes(k));
    if(t){
      const d=DICTIONARY[t];
      html=`<div class="message user">${esc(q)}</div><div class="ai-answer"><div class="eyebrow">TOPICAL STUDY · ${esc(t.toUpperCase())}</div><h3>Direct answer</h3><p>${esc(d[0])}</p><h3>Relevant Scriptures</h3><p>${d[1].map(r=>`<button class="citation" data-ref="${esc(r)}">${esc(r)}</button>`).join(' ')}</p><h3>Study questions</h3><ul><li>What does each passage reveal about God?</li><li>How does the immediate context refine the topic?</li><li>What faithful response does the text invite?</li></ul><h3>Further study</h3><p>Use Bible Search to examine the word across both Testaments, then compare each result in context.</p><div class="notice">Local Scripture study guide · This is not an AI-generated answer.</div></div>`;
    }else{
      html=`<div class="message user">${esc(q)}</div><div class="ai-answer"><h3>Try a Bible reference or a reviewed topic.</h3><p>For example, ask about faith, grace, prayer, or peace, or open a passage such as John 3:16. For open-ended questions, KINGDOM AI must be enabled on the server.</p><div class="notice">Local Scripture study guide · No AI-generated answer is being presented.</div></div>`;
    }
  }
  box.innerHTML=(fallbackMessage?`<div class="notice" role="status">${esc(fallbackMessage)}</div>`:'')+html;
  $$('.citation',box).forEach(b=>b.onclick=()=>openReference(b.dataset.ref));
  state.aiHistory.unshift({question:q,html:box.innerHTML,date:today(),source:'local'});
  state.aiHistory=state.aiHistory.slice(0,25);
  delete state.aiContext;
  save();
}
async function answerStudy(q){
  q=String(q||'').trim();if(!q)return;
  const aiReady=!!window.KingdomPremium?.config?.()?.aiReady;
  if(!aiReady)return answerLocalStudy(q);
  const box=$('#aiMessages');box.innerHTML=`<div class="message user">${esc(q)}</div><div class="ai-answer"><p>Asking KINGDOM AI…</p></div>`;
  try{
    const response=await fetch('/api/ai/ask',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({question:q,contextRef:String(state.aiContext?.ref||'').slice(0,120),translation:state.aiContext?.translation||state.reader?.translation||'kjv'})});
    const data=await response.json().catch(()=>({}));
    if(!response.ok||data.ok!==true){const error=new Error(data.error||'KINGDOM AI could not answer right now.');error.status=response.status;throw error}
    const answer=String(data.answer||'').trim();if(!answer)throw new Error('KINGDOM AI returned an empty answer.');
    const remaining=Number.isFinite(Number(data.remaining))?Number(data.remaining):null;
    const html=`<div class="message user">${esc(q)}</div><div class="ai-answer"><div class="eyebrow">AI STUDY AID${remaining===null?'':' · '+remaining+' QUESTIONS LEFT THIS MONTH'}</div><h3>Response</h3><p class="study-ai-response">${esc(answer)}</p><div class="notice">AI-generated study aid · Compare the cited passages in context. This is not divine authority or professional advice.</div></div>`;
    box.innerHTML=html;state.aiHistory.unshift({question:q,html,date:today(),source:'ai'});state.aiHistory=state.aiHistory.slice(0,25);delete state.aiContext;save();
  }catch(error){
    if(error.status===401){box.innerHTML=`<div class="message user">${esc(q)}</div><div class="notice" role="alert">Your account session could not be verified. Reload the app and sign in again before using account AI.</div>`;return}
    if(error.status===402){box.innerHTML=`<div class="message user">${esc(q)}</div><div class="notice" role="status"><strong>Your monthly AI allowance is exhausted.</strong> You can still use the local Scripture study guide; it does not use or reset the AI allowance.</div><button class="secondary-btn" id="localStudyFallback">Use local study guide</button>`;$('#localStudyFallback').onclick=()=>answerLocalStudy(q,'This is the local Scripture study guide, not an AI-generated response. It does not use your monthly AI allowance.');return}
    return answerLocalStudy(q,'Remote AI is unavailable right now. The response below is the local Scripture study guide, not an AI-generated answer, and does not use your monthly AI allowance.');
  }
}
window.answerStudy=answerStudy;
function studySummary(v){const t=v.text.toLowerCase();if(t.includes('god so loved'))return 'John 3:16 summarizes God’s love expressed through the giving of His Son, calling for trust in Him and promising eternal life rather than perishing.';if(t.includes('all things work together'))return 'Paul encourages those who love God that God works through every circumstance toward His good purpose; the surrounding passage defines that purpose in terms of being conformed to Christ.';if(t.includes('faith'))return 'This passage highlights trust and faithful reliance upon God. Its immediate chapter gives the specific shape and purpose of that faith.';return `This verse contributes to the message of ${books[v.book].name} by directing attention to God’s character, work, and the response invited from the reader.`}
function showSavedStudy(x){$('#aiMessages').innerHTML=x.html;$$('.citation',$('#aiMessages')).forEach(b=>b.onclick=()=>openReference(b.dataset.ref))}

/* PRAYER */
function renderPrayer(){setTitle('Prayer');$('#main').innerHTML=`<div class="page"><div class="welcome-row"><div><div class="eyebrow">PRIVATE · SCRIPTURE-CENTERED</div><h1 class="hero-title">Prayer Journal</h1><p class="lead">Bring your requests, thanksgiving, and testimonies before God. Entries save on this device first and sync to your account when online.</p></div><button class="primary-btn" id="newPrayer"> + New prayer</button></div><div class="split-layout"><section><div class="section-head"><div><h2>Your prayers</h2><p>${state.prayers.length} private ${state.prayers.length===1?'entry':'entries'}</p></div><div><button class="filter-chip active">All</button></div></div><div class="prayer-list">${state.prayers.length?state.prayers.map((p,i)=>`<article class="card prayer-item"><span class="prayer-status" style="background:${p.status==='Answered'?'var(--success)':p.status==='Waiting'?'var(--warning)':'var(--gold)'}"></span><div><h3>${esc(p.title)}</h3><p>${esc(p.body)}</p><span class="pill">${esc(p.category)}</span> <span class="pill">${esc(p.status)}</span><br><time>${esc(p.date)}</time></div><button class="icon-btn" data-prayer-menu="${i}" aria-label="Edit prayer: ${esc(p.title)}" title="Edit prayer">✎</button></article>`).join(''):`<div class="card empty-state"><div class="empty-icon">♧</div><h3>Your journal is ready</h3><p>Add a private prayer, Scripture-shaped request, or thanksgiving.</p><button class="primary-btn" id="emptyPrayer">Write first prayer</button></div>`}</div></section><aside class="card prayer-side"><div class="eyebrow">A WORD FOR PRAYER</div><blockquote>"Be careful for nothing; but in every thing by prayer and supplication with thanksgiving let your requests be made known unto God."</blockquote><strong style="color:var(--gold)">Philippians 4:6 · KJV</strong><hr style="border:0;border-top:1px solid var(--line);margin:24px 0"><h3>Prayer reminders</h3><p style="font-size:12px;color:var(--muted)">A private in-app reminder appears at your chosen time while Kingdom Bible is open. No system notification is sent.</p><button class="secondary-btn" id="prayerReminder">Set reminder</button></aside></div></div>`;$('#newPrayer').onclick=()=>openPrayerForm();if($('#emptyPrayer'))$('#emptyPrayer').onclick=()=>openPrayerForm();$$('[data-prayer-menu]').forEach(b=>b.onclick=()=>editPrayer(+b.dataset.prayerMenu));$('#prayerReminder').onclick=openReminder}
function openPrayerForm(v=null,p=null,index=-1){modal(`<div class="modal-head"><div><h2>${p?'Edit':'New'} prayer</h2><p>Private to your local profile</p></div><button class="close-btn" data-close>×</button></div>${v?`<div class="notice" style="margin-bottom:14px">Inspired by ${esc(v.ref)}: "${esc(v.text)}"</div>`:''}<div class="form-grid"><div class="field full"><label>Prayer title</label><input id="prayerTitle" value="${esc(p?.title||'')}" placeholder="What are you praying about?"/></div><div class="field full"><label>Prayer</label><textarea id="prayerBody" placeholder="Write your prayer">${esc(p?.body||(v?`Lord, help me live in light of ${v.ref}. `:''))}</textarea></div><div class="field"><label>Category</label><select id="prayerCat">${['Personal','Family','Marriage','Career','Ministry','Finances','Wisdom','Thanksgiving'].map(x=>`<option ${p?.category===x?'selected':''}>${x}</option>`).join('')}</select></div><div class="field"><label>Status</label><select id="prayerStatus">${['Praying','Waiting','Answered'].map(x=>`<option ${p?.status===x?'selected':''}>${x}</option>`).join('')}</select></div></div><div class="modal-actions">${p?'<button class="danger-btn" id="deletePrayer">Delete</button>':''}<button class="secondary-btn" data-close>Cancel</button><button class="primary-btn" id="savePrayer">Save prayer</button></div>`);$('#savePrayer').onclick=()=>{const x={title:$('#prayerTitle').value.trim()||'Untitled prayer',body:$('#prayerBody').value.trim(),category:$('#prayerCat').value,status:$('#prayerStatus').value,date:p?.date||today(),scripture:v?.ref||p?.scripture||''};if(index>=0)state.prayers[index]=x;else state.prayers.unshift(x);save();closeModal();toast('Prayer saved privately','success');if(route==='prayer')renderPrayer()};if($('#deletePrayer'))$('#deletePrayer').onclick=()=>{state.prayers.splice(index,1);save();closeModal();renderPrayer()}}
function editPrayer(i){openPrayerForm(null,state.prayers[i],i)}
function openReminder(){modal(`<div class="modal-head"><div><h2>Prayer reminder</h2><p>Prayer reminder time</p></div><button class="close-btn" data-close>×</button></div><div class="field"><label>Reminder time</label><input type="time" id="reminderTime" value="${state.profile.prayerTime||'07:00'}"></div><div class="notice" style="margin-top:15px">This reminder stays on this device. It appears inside the app at your chosen time while Kingdom Bible is open; no system notification is sent.</div><div class="modal-actions"><button class="primary-btn" id="saveReminder">Save preference</button></div>`);$('#saveReminder').onclick=()=>{state.profile.prayerTime=$('#reminderTime').value;save();closeModal();toast('Reminder preference saved')}}

/* DEVOTIONAL & PLANS */
function renderDevotional(offset){setTitle('Devotional');offset=Number(offset)||0;const track=state.profile.devotionalTrack||'adult';const d=new Date();d.setDate(d.getDate()+offset);const key=dateKey(d);const DV=devotionFor(track,d);const done=(state.devotionalDone||[]).includes(key+':'+track);const lib=devLibrary(track);const idx=lib?dayIndex(lib.length,d):0;const total=lib?lib.length:1;$('#main').innerHTML=`<div class="page"><div class="welcome-row"><div><div class="eyebrow">DAILY DEVOTIONAL · ${esc(fmtDate(d))}</div><h1 class="hero-title">Devotional</h1><p class="lead">A new biblical answer every day — youth and adult tracks.</p></div><div class="dev-controls" style="display:flex;gap:8px;flex-wrap:wrap"><button class="secondary-btn small-btn" id="devTrack" aria-label="Switch track">← ${track==='youth'?'Youth':'Adult'} track</button><button class="secondary-btn small-btn" id="devPrev" aria-label="Yesterday">← Prev</button><button class="secondary-btn small-btn" id="devNext" aria-label="Tomorrow" ${offset>=0?'disabled style="opacity:.4"':''}>Next →</button></div></div><article class="devotional-feature card"><div class="eyebrow">DAY ${idx+1} OF ${total} · ${track==='youth'?'YOUTH':'ADULT'} TRACK${offset!==0?' · BROWSING':''}</div><h1>${esc(DV.title)}</h1><p class="scripture">"${esc(DV.verse)}" — ${esc(DV.scripture)}</p>${DV.question?`<div class="notice" style="margin-top:14px">Today's question: <strong>${esc(DV.question)}</strong></div>`:''}<div style="display:flex;gap:8px;margin-top:25px;flex-wrap:wrap"><button class="primary-btn" id="devSave">${done?'✓ Completed':'Mark completed'}</button><button class="secondary-btn" id="devShare" style="background:rgba(255,255,255,.08);color:white;border-color:rgba(255,255,255,.15)">↗ Share</button></div></article><article class="card devotional-content"><div class="eyebrow">REFLECTION · 5 MIN READ</div><h2>A faithful next step</h2>${DV.message.map(p=>`<p>${esc(p)}</p>`).join('')}<h2>Reflect</h2><p>${esc(DV.reflection)}</p><h2>Prayer</h2><p>${esc(DV.prayer)}</p><h2>Action point</h2><div class="notice">${esc(DV.action)}</div><div style="margin-top:25px"><button class="secondary-btn" id="openDevScripture">Open ${esc(DV.scripture)} in Bible</button></div></article></div>`;$('#devTrack').onclick=()=>{state.profile.devotionalTrack=track==='youth'?'adult':'youth';save();renderDevotional(0);toast((state.profile.devotionalTrack==='youth'?'Youth':'Adult')+' track','success')};$('#devPrev').onclick=()=>renderDevotional(offset-1);const nx=$('#devNext');if(nx&&offset<0)nx.onclick=()=>renderDevotional(offset+1);$('#devSave').onclick=()=>{state.devotionalDone=state.devotionalDone||[];const k=key+':'+track;if(!state.devotionalDone.includes(k))state.devotionalDone.push(k);save();renderDevotional(offset);toast('Devotional completed','success')};$('#devShare').onclick=()=>openDevShareSheet(DV,track);$('#openDevScripture').onclick=()=>openReference(DV.scripture)}
function renderPlans(){
  setTitle('Reading Plans');
  $('#main').innerHTML=`<div class="page"><div class="welcome-row"><div><div class="eyebrow">READ WITH PURPOSE</div><h1 class="hero-title">Reading Plans</h1><p class="lead">Build a steady Scripture rhythm without turning progress into a measure of spiritual worth.</p></div><button class="secondary-btn" id="customPlan">+ Custom plan</button></div><div class="plan-grid">${PLANS.map(p=>{const n=clamp(Number(state.planProgress[p.id])||0,0,p.days),pc=Math.round(n/p.days*100);return `<article class="card plan-card"><div class="plan-icon">${esc(p.icon)}</div><h3>${esc(p.name)}</h3><p>${esc(p.desc)}</p>${p.custom?`<button class="text-btn plan-delete" type="button" data-kb-delplan="${esc(p.id)}" aria-label="Delete custom plan ${esc(p.name)}">Delete custom plan</button>`:''}<div class="plan-meta"><span>${p.days} days</span><span>${n?pc+'% complete':'Not started'}</span></div><div class="progress"><span style="width:${pc}%"></span></div><button class="${n?'secondary-btn':'primary-btn'} small-btn" style="margin-top:13px" data-plan="${esc(p.id)}">${n?'Continue':'Start plan'}</button></article>`}).join('')}</div></div>`;
  $$('[data-plan]').forEach(b=>b.onclick=()=>openPlan(b.dataset.plan));
  $('#customPlan').onclick=()=>openCustomPlan();
}
function planReadings(id,n){return window.KingdomPlans?.readings(id,n,books,state.customPlans||[])||[]}
function planReading(id,n){return planReadings(id,n)[0]||''}
function openPlan(id){
  const p=PLANS.find(x=>x.id===id);if(!p)return toast('Reading plan not found','error');
  const n=clamp(Number(state.planProgress[id])||0,0,p.days),readings=planReadings(id,n);
  const readingHtml=readings.length?readings.map((ref,i)=>`<button class="plan-reading-link" type="button" data-plan-ref="${i}" aria-label="Open ${esc(ref)} in Bible"><span>${esc(ref)}</span><span>Open <span aria-hidden="true">↗</span></span></button>`).join(''):'<p class="plan-reading-empty">Reading schedule is unavailable. Refresh the app and try again.</p>';
  modal(`<div class="modal-head"><div><div class="eyebrow">DAY ${Math.min(n+1,p.days)} OF ${p.days}</div><h2>${esc(p.name)}</h2></div><button class="close-btn" data-close>×</button></div><div class="progress"><span style="width:${Math.round(n/p.days*100)}%"></span></div><div class="card plan-reading-card" style="box-shadow:none;margin-top:18px;padding:18px"><strong>Today’s reading</strong><div class="plan-reading-list">${readingHtml}</div><p class="plan-reading-hint">Open each passage in the Bible, then mark today complete when you’re ready.</p></div><div class="modal-actions"><button class="secondary-btn" data-close>Close</button><button class="primary-btn" id="completePlanDay" ${n>=p.days?'disabled':''}>${n>=p.days?'Plan complete':'Mark day complete'}</button></div>`);
  $$('[data-plan-ref]').forEach(b=>b.onclick=()=>openReference(readings[Number(b.dataset.planRef)]));
  $('#completePlanDay').onclick=()=>{state.planProgress[id]=Math.min(p.days,n+1);save();closeModal();renderPlans();toast('Today’s reading marked complete','success')};
}

/* MINISTRY */
async function upcomingMinistryReferences(current,limit=3){
  if(!current||current.book==null||!current.chapter)return[];
  const refs=[],tr=current.translation||state.reader.translation||'kjv';
  let book=Number(current.book),chapter=Number(current.chapter),verse=Number(current.verseEnd||current.verse)||1;
  try{
    for(let step=0;step<500&&refs.length<limit;step++){
      const data=await loadBook(tr,book),chapterVerses=data.chapters[chapter-1]||[];verse++;
      if(verse>chapterVerses.length){
        if(chapter<books[book].chapters){chapter++;verse=0;continue}
        if(book<books.length-1){book++;chapter=1;verse=0;continue}
        break;
      }
      if(typeof chapterVerses[verse-1]==='string'&&chapterVerses[verse-1].trim())refs.push(`${books[book].name} ${chapter}:${verse}`);
    }
  }catch{}
  return refs;
}
function renderLyricsFeed(){
  const feed=state.ministry.feed&&typeof state.ministry.feed==='object'?state.ministry.feed:(state.ministry.feed={title:'',text:'',theme:'transparent',enabled:false});
  const theme=['transparent','dark','light'].includes(feed.theme)?feed.theme:'transparent';
  return `<section class="card lyrics-feed-card" aria-labelledby="lyricsFeedTitle"><div class="section-head"><div><div class="eyebrow">INDEPENDENT BROWSER SOURCE</div><h2 id="lyricsFeedTitle">Lyrics & announcements feed</h2><p>Separate from Scripture presentation. Publish song lyrics, notices, or service notes without replacing the Bible display.</p></div><span class="pill" id="lyricsFeedState">${feed.enabled?'Feed published':'Feed not published'}</span></div><div class="form-grid"><div class="field"><label for="lyricsFeedHeading">Optional heading</label><input id="lyricsFeedHeading" maxlength="120" value="${esc(feed.title||'')}" placeholder="Announcements · Song title"></div><div class="field"><label for="lyricsFeedTheme">Feed background</label><select id="lyricsFeedTheme"><option value="transparent" ${theme==='transparent'?'selected':''}>Transparent overlay</option><option value="dark" ${theme==='dark'?'selected':''}>Dark</option><option value="light" ${theme==='light'?'selected':''}>Light</option></select></div><div class="field full"><label for="lyricsFeedText">Lyrics or announcement</label><textarea id="lyricsFeedText" maxlength="6000" rows="5" placeholder="Type or paste lyrics or an announcement. Nothing is published until you press Publish feed.">${esc(feed.text||'')}</textarea></div></div><div class="lyrics-feed-actions"><button type="button" class="primary-btn" id="publishLyricsFeed">Publish feed</button><button type="button" class="secondary-btn" id="clearLyricsFeed">Clear feed</button><button type="button" class="secondary-btn" id="openLyricsFeed">Open browser source</button><button type="button" class="secondary-btn" id="copyLyricsFeed">Copy source URL</button></div><p id="lyricsFeedStatus" class="lyrics-feed-status" role="status" aria-live="polite">This source updates through same-origin browser storage and BroadcastChannel. It is independent of the Scripture feed and is not a cross-origin streaming service.</p></section>`;
}
function lyricsFeedUrl(){return new URL('/feed.html',location.href).href}
function broadcastLyricsFeed(payload){
  let delivered=false;
  try{localStorage.setItem('kingdomLyricsFeed',JSON.stringify(payload));delivered=true}catch{}
  try{if('BroadcastChannel'in window){const channel=new BroadcastChannel('kingdom-lyrics-feed');channel.postMessage(payload);channel.close();delivered=true}}catch{}
  return delivered;
}
function bindLyricsFeed(){
  const status=$('#lyricsFeedStatus'),statePill=$('#lyricsFeedState');
  if(state.ministry.feed?.enabled)broadcastLyricsFeed(state.ministry.feed);
  const publish=$('#publishLyricsFeed');if(publish)publish.onclick=()=>{
    const text=$('#lyricsFeedText')?.value.trim()||'',title=$('#lyricsFeedHeading')?.value.trim()||'';
    if(!text){if(status)status.textContent='Enter lyrics or an announcement before publishing.';toast('Nothing to publish.','error');return}
    const theme=['transparent','dark','light'].includes($('#lyricsFeedTheme')?.value)?$('#lyricsFeedTheme').value:'transparent';
    const payload={enabled:true,title:title.slice(0,120),text:text.slice(0,6000),theme,updatedAt:Date.now()};
    state.ministry.feed=payload;save();const delivered=broadcastLyricsFeed(payload);
    if(statePill)statePill.textContent='Feed published';if(status)status.textContent=delivered?'Published to the separate /feed.html browser source. The Scripture audience display was not changed.':'Saved locally, but this browser could not notify an open feed page.';
    toast('Lyrics / announcement feed published independently','success');
  };
  const clear=$('#clearLyricsFeed');if(clear)clear.onclick=()=>{
    const payload={enabled:false,title:'',text:'',theme:$('#lyricsFeedTheme')?.value||'transparent',updatedAt:Date.now()};state.ministry.feed=payload;save();const delivered=broadcastLyricsFeed(payload);
    if($('#lyricsFeedHeading'))$('#lyricsFeedHeading').value='';if($('#lyricsFeedText'))$('#lyricsFeedText').value='';if(statePill)statePill.textContent='Feed cleared';if(status)status.textContent=delivered?'The separate feed is clear. Scripture presentation was not changed.':'Feed state cleared locally.';toast('Independent feed cleared','success');
  };
  const open=$('#openLyricsFeed');if(open)open.onclick=()=>window.open(lyricsFeedUrl(),'kingdomLyricsFeed','width=1280,height=720,noopener');
  const copy=$('#copyLyricsFeed');if(copy)copy.onclick=()=>copyText(lyricsFeedUrl(),'Independent feed URL copied');
}
function renderStageMonitor(current,upcoming=[]){
  const timer=normalizedServiceTimer();
  return `<section class="card stage-monitor" aria-labelledby="stageMonitorTitle"><div class="stage-monitor-head"><div><div class="eyebrow">LIVE STAGE · CONFIDENCE MONITOR</div><h2 id="stageMonitorTitle">Presenter confidence</h2></div><span id="stageMonitorStatus" class="pill ${state.ministry.blank?'':'stage-monitor-ready'}">${state.ministry.blank?'Audience blanked':'Preview ready'}</span></div><div class="stage-monitor-current"><div class="stage-monitor-reference" id="stageMonitorReference">${esc(current?.ref||'No Scripture loaded')}</div><p id="stageMonitorText">${esc(current?.text||'No verified verse is currently queued.')}</p><small id="stageMonitorTranslation">${esc(TR[current?.translation]||String(current?.translation||'').toUpperCase())}</small></div><div class="stage-monitor-next"><strong>Upcoming references</strong><ol id="stageMonitorUpcoming">${upcoming.length?upcoming.map(ref=>`<li>${esc(ref)}</li>`).join(''):'<li>Send a verified verse to see the next references.</li>'}</ol></div><div class="stage-monitor-meta"><span>Theme <strong id="stageMonitorTheme">${esc(state.ministry.theme||'royal')}</strong></span><span>Service timer <strong id="stageServiceTimer">${formatServiceTimer(serviceTimerElapsed(timer))}</strong></span></div></section>`;
}
async function refreshStageMonitor(current){
  const ref=current?.ref,refs=await upcomingMinistryReferences(current,3);
  if(!ref||state.ministry.current?.ref!==ref)return;
  const list=$('#stageMonitorUpcoming');if(list)list.innerHTML=refs.length?refs.map(item=>`<li>${esc(item)}</li>`).join(''):'<li>End of available Bible readings.</li>';
}
async function renderMinistry(){setTitle('Ministry Mode','KINGDOM BIBLE');await loadHub();if(hub().isLive(hubState)){await ensureSession();await loadNet();if(sessionCode)await syncFromHub()}
  /* Get verified Scripture resident before the mic opens. If saved text does
     not match its edition/reference, discard it instead of relabeling it. */
  warmTranslation(state.reader.translation);
  let cur=state.ministry.current||null,ministryNotice='';
  if(cur){
    const currentTranslation=String(cur.translation||'').toLowerCase();
    if(!Object.prototype.hasOwnProperty.call(TR,currentTranslation)||!cur.ref||!cur.text)cur=null;
    else try{
      const verified=await getPassage(cur.ref,currentTranslation);
      if(!verified||verified.text!==cur.text){ministryNotice=`Saved ${TR[currentTranslation]} text did not match its reference; it was not presented.`;cur=null}
      else cur=verified;
    }catch(error){ministryNotice=error.message||`Could not verify saved ${TR[currentTranslation]} text.`;cur=null}
  }
  if(!cur){try{cur=await getVerse('John 3:16');if(!cur||!cur.text)cur=null}catch(error){ministryNotice=error.message||`Could not load ${TR[state.reader.translation]||'selected'} Scripture data.`;console.warn('ministry verse failed',error)}}
  if(!cur){
    const selected=Object.prototype.hasOwnProperty.call(TR,state.reader.translation)?state.reader.translation:'kjv';
    ministryNotice=ministryNotice||`${TR[selected]} Scripture data is unavailable. No other translation was substituted. Use Change Scripture to retry.`;
    cur={text:'',ref:'',translation:selected};
  }
  state.ministry.current=cur;save();let stageUpcoming=[];if(cur?.text)stageUpcoming=await upcomingMinistryReferences(cur,3);$('#main').innerHTML=`<div class="page"><section class="ministry-hero"><div class="eyebrow">PROFESSIONAL SCRIPTURE PRESENTATION</div><h1>Ministry Mode</h1><p>Present Scripture beautifully for services, sermons, Bible studies, projectors, OBS, and vMix browser sources.</p><div style="display:flex;gap:9px;flex-wrap:wrap;margin-top:22px"><button class="primary-btn" id="openDisplay">↗ Open audience display</button><button class="secondary-btn" id="copyDisplay" style="background:rgba(255,255,255,.08);color:white;border-color:rgba(255,255,255,.15)">Copy browser-source URL</button><button class="secondary-btn" id="openManual" style="background:rgba(255,255,255,.08);color:white;border-color:rgba(255,255,255,.15)">ℹ User Manual</button></div></section>${window.KingdomVoice?window.KingdomVoice.cardHtml():''}${renderStageMonitor(cur,stageUpcoming)}${renderLyricsFeed()}${connectCardHtml()}<div class="ministry-grid"><section class="card control-card"><div class="section-head" style="margin:0 0 14px"><div><h2>Presenter control</h2><p>Live preview · updates audience display instantly</p></div><span class="pill">${hub().isLive(hubState)?'<span class="status-dot"></span> Live session':'<span class="status-dot off"></span> This computer only'}</span></div><div class="control-preview ${state.ministry.theme==='light'?'light':state.ministry.theme==='royal'?'royal':''}${state.ministry.blank?' is-blank':''}" id="controlPreview">${ministryNotice?`<div class="notice" role="status">${esc(ministryNotice)}</div>`:''}${state.ministry.blank?'<p class="blank-preview" role="status">Audience display is blank.</p>':cur.text?`<blockquote>“${esc(cur.text)}”</blockquote><cite>${esc(cur.ref)} · ${TR[cur.translation]}</cite>`:'<p role="status">No Scripture text is loaded. Use Change Scripture to retry.</p>'}<div class="church-label">${esc(state.ministry.church)}</div></div><div class="control-actions"><button class="secondary-btn" id="minPrev">← Previous</button><button class="primary-btn" id="minSearch">⌕ Change Scripture</button><button class="secondary-btn" id="minNext">Next →</button><button class="secondary-btn" id="minBlank" aria-pressed="${state.ministry.blank?'true':'false'}">${state.ministry.blank?'Show screen':'Blank screen'}</button></div><p id="ministryStatus" class="ministry-status" role="status" aria-live="polite">${state.ministry.blank?'Audience display is blank.':cur.text?'Audience display showing '+esc(cur.ref)+'.':'No Scripture sent yet.'}</p><div class="form-grid" style="margin-top:16px"><div class="field"><label>Theme</label><select id="minTheme"><option value="royal">Royal Gold</option><option value="dark">Classic Black</option><option value="light">Minimal White</option><option value="sunset">Sunset</option><option value="noir">Noir</option><option value="transparent">Transparent (key)</option></select></div><div class="field"><label>Church / ministry name</label><input id="minChurch" value="${esc(state.ministry.church)}"></div></div></section><aside class="card service-panel"><div class="eyebrow">LIVE SERVICE</div><h2>${esc(state.ministry.sermon||'Sunday Service')}</h2><div class="timer" id="serviceTimer">00:00:00</div><div style="display:flex;gap:8px"><button class="secondary-btn small-btn" id="timerStart" aria-pressed="${state.ministry.timer?.running?'true':'false'}">${state.ministry.timer?.running?'Pause timer':'Start timer'}</button><button class="secondary-btn small-btn" id="timerReset">Reset timer</button></div><div class="connection" style="margin-top:18px"><span class="status-dot${hub().isLive(hubState)?'':' off'}"></span><span>${hub().isLive(hubState)?'Audience display sync is ready':'Audience display syncs on this computer only'}</span></div><div class="section-head"><div><h2>Media quick start</h2></div></div><button class="secondary-btn" style="width:100%;margin-bottom:8px" id="guideVmix">How to use with vMix</button><button class="secondary-btn" style="width:100%" id="guideObs">How to use with OBS</button></aside></div>${renderPresentationHistory()}</div>`;
  $('#minTheme').value=state.ministry.theme;$('#openDisplay').onclick=()=>window.open(displayUrl(),'kingdomPresentation','width=1280,height=720');$('#copyDisplay').onclick=()=>copyText(displayUrl(),'Browser-source URL copied — paste it into vMix / OBS');$('#openManual').onclick=openManual;$('#minSearch').onclick=openMinistrySearch;$('#minPrev').onclick=()=>minStep(-1,false);$('#minNext').onclick=()=>minStep(1,false);$('#minBlank').onclick=toggleMinistryBlank;$('#minTheme').onchange=async e=>{if(sessionCode&&hub().isLive(hubState))await syncFromHub();const current=state.ministry.current||cur;state.ministry.theme=e.target.value;save();await sendPresentation({...current,blank:state.ministry.blank});renderMinistry()};$('#minChurch').onchange=async e=>{if(sessionCode&&hub().isLive(hubState))await syncFromHub();const current=state.ministry.current||cur;state.ministry.church=e.target.value.trim()||'KINGDOM BIBLE';save();await sendPresentation({...current,blank:state.ministry.blank});renderMinistry()};$('#guideVmix').onclick=()=>openGuide('vMix');$('#guideObs').onclick=()=>openGuide('OBS');bindConnectCard();bindTimer();bindVoice();bindLyricsFeed();bindMinistryKeys();bindPresentationHistory()}
/* Recent presentation references stay local to this browser, alongside reading
   history. Keep only metadata; Scripture text is resolved again before replay. */
const PRESENTATION_HISTORY_LIMIT=40;
function recordPresentation(v){
  const ref=String(v?.ref||'').trim(),translation=String(v?.translation||'').toLowerCase();
  if(!ref||!v?.text||v.blank||!Object.prototype.hasOwnProperty.call(TR,translation))return;
  const timestamp=Number(v.ts),entry={ref:ref.slice(0,120),translation,ts:Number.isFinite(timestamp)&&timestamp>0?timestamp:Date.now()};
  const previous=Array.isArray(state.presentationHistory)?state.presentationHistory:[];
  const history=[entry,...previous.filter(item=>!(String(item?.ref||'').toLowerCase()===entry.ref.toLowerCase()&&String(item?.translation||'').toLowerCase()===translation))];
  history.sort((a,b)=>{const aTime=Number(a?.ts),bTime=Number(b?.ts);return(Number.isFinite(bTime)?bTime:0)-(Number.isFinite(aTime)?aTime:0)});
  state.presentationHistory=history.slice(0,PRESENTATION_HISTORY_LIMIT);
  saveQuiet();
  refreshPresentationHistory();
}
function presentationDate(ts){const n=Number(ts);return Number.isFinite(n)&&n>0?new Date(n).toLocaleString():'Date unavailable'}
function renderPresentationHistory(){
  const items=(Array.isArray(state.presentationHistory)?state.presentationHistory:[])
    .map((item,index)=>({item,index}))
    .filter(entry=>entry.item&&typeof entry.item.ref==='string'&&Object.prototype.hasOwnProperty.call(TR,String(entry.item.translation||'').toLowerCase()));
  return `<section class="card presentation-history" aria-labelledby="presentationHistoryTitle"><div class="section-head" style="margin:0 0 14px"><div><h2 id="presentationHistoryTitle">Recent presentations</h2><p>Bible references sent to the audience display</p></div>${items.length?'<button class="secondary-btn small-btn" type="button" id="clearPresentationHistory">Clear history</button>':''}</div>${items.length?`<div class="presentation-history-list">${items.map(({item,index})=>`<button class="presentation-history-item" type="button" data-presentation-history="${index}"><span class="presentation-history-reference"><strong>${esc(item.ref)}</strong><small>${esc(TR[String(item.translation).toLowerCase()])} · ${esc(presentationDate(item.ts))}</small></span><span class="presentation-history-replay">Present again <span aria-hidden="true">↗</span></span></button>`).join('')}</div>`:'<div class="presentation-history-empty"><p>No presentations yet. Scripture you send from Ministry Mode will appear here.</p></div>'}</section>`;
}
function refreshPresentationHistory(){const card=$('.presentation-history');if(card){card.outerHTML=renderPresentationHistory();bindPresentationHistory()}}
function bindPresentationHistory(){
  $$('[data-presentation-history]').forEach(button=>button.onclick=async()=>{
    const item=state.presentationHistory[Number(button.dataset.presentationHistory)];if(!item)return;
    const ref=String(item.ref||'').trim(),translation=String(item.translation||'').toLowerCase();
    if(!ref||!Object.prototype.hasOwnProperty.call(TR,translation)){toast('This history entry is not a valid Bible reference.','error');return}
    let passage;try{passage=await getPassage(ref,translation)}catch(error){toast(error.message||`Could not load ${TR[translation]} Scripture data.`,'error');return}
    if(!passage||!passage.text){toast(`${ref} is not available in ${TR[translation]}.`,'error');return}
    state.ministry.current=passage;saveQuiet();
    const result=await sendPresentation(passage);
    if(!result||result.ok!==true){toast(result&&result.error||'Could not send the passage to the display.','error');return}
    updateMinistryPreview(passage);toast(`${passage.ref} is live`,'success');
  });
  const clear=$('#clearPresentationHistory');
  if(clear)clear.onclick=()=>{state.presentationHistory=[];saveQuiet();refreshPresentationHistory();toast('Presentation history cleared','success')};
}
async function setMinistryBlank(blank){
  /* A phone remote may have changed the verse since this control page rendered.
     Refresh the code-authenticated hub snapshot before sending a blank toggle. */
  if(sessionCode&&hub().isLive(hubState))await syncFromHub();
  const current=state.ministry.current;
  if(!current||!current.text||!current.ref){toast('Load a verified Scripture passage before changing the audience screen.','error');return{ok:false,error:'Send a verse first'}}
  const payload={...current,blank:!!blank};
  const result=await sendPresentation(payload);updateMinistryPreview(payload);
  if(result&&result.ok)toast(payload.blank?'Audience display blanked':'Audience display restored','success');
  else toast(result&&result.error||'Could not update the audience display.','error');
  return result;
}
async function toggleMinistryBlank(){return setMinistryBlank(!state.ministry.blank)}
/* Repaint only the presenter preview — Voice Mode fires many updates per
   minute and a full re-render would flicker and tear down the mic UI. */
function updateMinistryPreview(v){
  if(!v)return;const el=$('#controlPreview');
  const blank=!!v.blank;
  if(el)el.classList.toggle('is-blank',blank);
  if(el)el.innerHTML=`${blank?'<p class="blank-preview" role="status">Audience display is blank.</p>':`<blockquote>“${esc(v.text)}”</blockquote><cite>${esc(v.ref)} · ${TR[v.translation||state.reader.translation]}</cite>`}<div class="church-label">${esc(state.ministry.church)}</div>`;
  const stageRef=$('#stageMonitorReference'),stageText=$('#stageMonitorText'),stageTr=$('#stageMonitorTranslation'),stageTheme=$('#stageMonitorTheme'),stageTimer=$('#stageServiceTimer'),stageStatus=$('#stageMonitorStatus');
  if(stageRef)stageRef.textContent=v.ref||'No Scripture loaded';if(stageText)stageText.textContent=v.text||'No verified verse is currently queued.';if(stageTr)stageTr.textContent=TR[v.translation||state.reader.translation]||String(v.translation||'').toUpperCase();if(stageTheme)stageTheme.textContent=state.ministry.theme||'royal';if(stageTimer)stageTimer.textContent=formatServiceTimer(serviceTimerElapsed());if(stageStatus){stageStatus.textContent=blank?'Audience blanked':'Preview ready';stageStatus.classList.toggle('stage-monitor-ready',!blank)}void refreshStageMonitor(v);
  const button=$('#minBlank');if(button){button.textContent=blank?'Show screen':'Blank screen';button.setAttribute('aria-pressed',String(blank))}
  const status=$('#ministryStatus');if(status)status.textContent=blank?'Audience display blanked.':'Audience display showing '+String(v.ref||'Scripture')+'.';
}
/* resolve + present a parsed reference (used by Voice Preacher Mode) */
async function presentHit(hit,tr){
  const translation=String(tr||state.reader.translation||'kjv').toLowerCase();let v;
  try{v=await getPassage(hit,translation)}catch(error){return{ok:false,error:error.message||`Could not load ${TR[translation]||translation.toUpperCase()} Scripture data.`}}
  if(!v){
    const reference=`${books[hit.book]?.name||'Reference'} ${hit.chapter}${hit.verse?':'+hit.verse+(hit.verseEnd?'-'+hit.verseEnd:''):''}`;
    return{ok:false,error:`${TR[translation]||translation.toUpperCase()} cannot supply every requested verse for ${reference}; this edition may omit a verse or use different numbering. No other edition was substituted.`};
  }
  state.ministry.current=v;saveQuiet();
  const sent=await sendPresentation(v);
  updateMinistryPreview(v);
  return sent&&sent.ok===false?sent:v;
}
/* Arrow-key verse stepping for the presenter. Only active on the Ministry
   page, never inside inputs, and always a quiet preview repaint so the
   Previous/Next buttons stay mounted and cannot shift position. */
let ministryKeysBound=false;
function bindMinistryKeys(){
  if(ministryKeysBound)return;ministryKeysBound=true;
  document.addEventListener('keydown',e=>{
    if(route!=='ministry'||e.ctrlKey||e.metaKey||e.altKey)return;
    const t=e.target;
    if(t&&/INPUT|TEXTAREA|SELECT/.test(t.tagName))return;
    if($('#modalRoot')&&$('#modalRoot').firstChild)return;
    if(e.key==='ArrowRight'){e.preventDefault();minStep(1,true);}
    else if(e.key==='ArrowLeft'){e.preventDefault();minStep(-1,true);}
  });
}

function bindVoice(){
  if(!window.KingdomVoice)return;
  KingdomVoice.bind({
    books,
    translations:Object.keys(TR),
    /* Preload the whole translation while the presenter is still setting up, so
       no reference spoken tonight has to wait on a fetch. */
    warm:tr=>warmTranslation(tr||state.reader.translation),
    warmBook:(tr,bi)=>{try{loadBook(tr||state.reader.translation,bi).catch(()=>{})}catch(e){}},
    present:(hit,tr)=>presentHit(hit,tr),
    /* "now verse 25": jump inside the passage currently on the display */
    gotoVerse:(verse,verseEnd,tr,bookHint)=>{
      const cur=state.ministry.current;
      /* The preacher named a book. If the display is showing a DIFFERENT one,
         resolving against `cur` would put the wrong book on the projector, so
         fall back to the spoken book's own first chapter instead of guessing
         inside the passage that happens to be up. With no book spoken ("...now
         verse 25") the current passage is exactly what is meant. */
      if(!cur||cur.book==null)return null;
      if(bookHint!=null&&cur.book!==bookHint)
        return presentHit({book:bookHint,chapter:1,verse,verseEnd:verseEnd||null},tr||state.reader.translation);
      return presentHit({book:cur.book,chapter:cur.chapter,verse,verseEnd:verseEnd||null},tr||cur.translation);
    },
    next:()=>minStep(1,true),
    prev:()=>minStep(-1,true),
    blank:()=>setMinistryBlank(true),
    show:()=>setMinistryBlank(false),
    notify:toast,
  });
}
async function openMinistrySearch(){
  modal(`<div class="modal-head"><div><h2>Send Scripture live</h2><p>A verse (Romans 8:28), a range (John 3:16-18) or a whole chapter (Psalm 23)</p></div><button class="close-btn" data-close>×</button></div><form id="minRefForm"><div class="field"><label for="minRef">Scripture reference or topic</label><input id="minRef" maxlength="160" placeholder="John 3:16 · jn 3 16 · 1 John 2:5" autocomplete="off"/></div><div class="field" style="margin-top:12px"><label for="minTr">Translation</label><select id="minTr">${translationOptions(state.reader.translation)}</select></div><div class="modal-actions"><button class="primary-btn">Send reference</button></div></form><div id="minSuggestionPanel" class="ministry-suggestion-panel" role="status" aria-live="polite"></div>`);
  const form=$('#minRefForm'),panel=$('#minSuggestionPanel');
  form.onsubmit=async e=>{
    e.preventDefault();const raw=$('#minRef').value.trim(),selectedTranslation=$('#minTr').value,p=parseRef(raw);
    if(!p){
      if(!raw){panel.innerHTML='<p>Enter a Bible reference or describe a topic first.</p>';return}
      panel.innerHTML=`<div class="notice"><strong>No exact reference matched.</strong> You can request related verse suggestions for “${esc(raw)}”. This sends the topic and translation to KINGDOM AI and may use your monthly AI allowance. The suggestions are never sent to the display automatically; each displayed verse must be reviewed and explicitly selected.</div><button type="button" class="secondary-btn" id="requestMinistrySuggestions">Find related verses</button>`;
      $('#requestMinistrySuggestions').onclick=()=>requestMinistrySuggestions(raw,selectedTranslation,panel);
      return;
    }
    let v;try{v=await getPassage(p,selectedTranslation)}catch(error){toast(error.message||`Could not load ${TR[selectedTranslation]} Scripture data.`,'error');return}
    if(!v){toast(`${TR[selectedTranslation]} cannot supply every requested verse for ${books[p.book].name} ${p.chapter}${p.verse?':'+p.verse:''}; this edition may omit the verse or use different numbering. No other edition was substituted.`,'error');return}
    state.ministry.current={...v,blank:false};state.ministry.blank=false;save();const sent=await sendPresentation({...v,blank:false});closeModal();renderMinistry();if(sent&&sent.ok)toast(`${v.ref} is live`,'success');else toast(sent&&sent.error||'Could not send the passage to the display.','error');
  };
}
async function requestMinistrySuggestions(query,translation,panel){
  const exact=parseRef(query);
  if(exact){panel.innerHTML='<p>This text matches a Bible reference. Use Send reference to open it directly; no semantic suggestion was requested.</p>';return}
  panel.innerHTML='<div class="notice" role="status">Looking for related passages in the selected bundled translation… No passage will be presented automatically.</div>';
  try{
    const response=await fetch('/api/ai/ask',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({question:String(query).slice(0,160),translation})});
    const data=await response.json().catch(()=>({}));
    if(!response.ok||data.ok!==true){panel.innerHTML=`<div class="notice" role="status">${esc(data.error||'Related verse suggestions are unavailable right now. You can still enter a direct Bible reference.')}</div>`;return}
    const candidates=[],seen=new Set();
    for(const ref of Array.isArray(data.references)?data.references:[]){
      if(candidates.length>=5)break;
      const parsed=parseRef(ref);if(!parsed||parsed.verse==null)continue;
      try{
        const exactPassage=await getPassage(parsed,translation);
        if(!exactPassage||!exactPassage.text||seen.has(exactPassage.ref))continue;
        seen.add(exactPassage.ref);candidates.push(exactPassage);
      }catch{}
    }
    if(!candidates.length){panel.innerHTML='<div class="notice" role="status">No matching verse text was found in the selected bundled translation. Try a shorter topic or enter a known reference. No verse was sent.</div>';return}
    panel.innerHTML=`<div class="notice">Review these exact passages from ${esc(TR[translation])}. The verse text below was loaded from the bundled Bible. Nothing is live until you press “Present this verse”.</div><div class="ministry-suggestion-list">${candidates.map((item,index)=>`<article class="ministry-suggestion"><div><strong>${esc(item.ref)} · ${esc(TR[translation])}</strong><p>${esc(item.text)}</p></div><button type="button" class="primary-btn small-btn" data-suggestion-present="${index}">Present this verse</button></article>`).join('')}</div>`;
    $$('[data-suggestion-present]',panel).forEach(button=>button.onclick=async()=>{
      const selected=candidates[Number(button.dataset.suggestionPresent)];if(!selected)return;
      button.disabled=true;button.textContent='Sending…';
      const result=await presentHit(selected,translation);
      if(result&&result.ok!==false){closeModal();toast(`${result.ref||selected.ref} is live`,'success')}
      else{button.disabled=false;button.textContent='Present this verse';toast(result&&result.error||'Could not send this verse to the display.','error')}
    });
  }catch(error){panel.innerHTML=`<div class="notice" role="status">${esc(error.message||'Related verse suggestions are unavailable right now. No verse was sent.')}</div>`}
}
/* Delegate step navigation to the server so it can cross chapter and book boundaries.
   Without a hub there is no server to ask, so walk the canon locally from the same
   bundled data — the presenter must never press "Next" on a stage and get nothing. */
async function minStep(d,quiet){
  if(!hub().isLive(hubState))return localStep(d,quiet);
  const out=await sessionAction({type:d>0?'next':'prev'});
  if(!out||out.ok!==true){
    const error=out&&out.error||'Could not reach the ministry hub';
    if(!quiet)toast(error,'error');
    return{ok:false,error};
  }
  const current=await syncFromHub();
  if(!current){
    const error='The ministry hub changed, but its presentation could not be confirmed';
    if(!quiet)toast(error,'error');
    return{ok:false,error};
  }
  if(quiet)updateMinistryPreview(current);else renderMinistry();
  return current;
}
/* Local equivalent of the hub's next/prev, crossing chapter and book boundaries. */
async function localStep(d,quiet){
  const cur=state.ministry.current;
  const fail=error=>{if(!quiet)toast(error,'error');return{ok:false,error}};
  if(!cur||cur.book==null)return fail('Send a verse first');
  const tr=cur.translation||state.reader.translation;
  /* after a range, "next" continues from the END of the range */
  let bi=cur.book,ch=cur.chapter,v=(d>0?(cur.verseEnd||cur.verse||1):(cur.verse||1))+d;
  if(v<1){
    if(ch===1){if(bi===0)return fail('Start of the Bible');bi--;ch=books[bi].chapters}
    else ch--;
    v=(await loadBook(tr,bi)).chapters[ch-1].length;
  }
  if(v>(await loadBook(tr,bi)).chapters[ch-1].length){
    if(ch>=books[bi].chapters){if(bi>=books.length-1)return fail('End of the Bible');bi++;ch=1}
    else ch++;
    v=1;
  }
  const next=await getPassage({book:bi,chapter:ch,verse:v,verseEnd:null},tr);
  if(!next||!next.text)return fail('Cannot advance');
  state.ministry.current=next;saveQuiet();
  const sent=await sendPresentation(next);
  if(!sent||sent.ok!==true)return fail(sent&&sent.error||'Could not send the verse to the display');
  if(quiet)updateMinistryPreview(next);else renderMinistry();
  return next;
}
async function syncFromHub(){
  if(!sessionCode)return null;
  try{
    const response=await fetch('/api/session/status',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({code:sessionCode})});
    if(!response.ok)return null;
    const d=await response.json(),p=d.presentation;
    if(!d.ok||!p)return null;
    if(p.ref&&p.text)state.ministry.current=p;
    state.ministry.blank=!!p.blank;
    if(p.theme)state.ministry.theme=p.theme;if(p.church)state.ministry.church=p.church;
    if(d.timer&&typeof d.timer==='object')state.ministry.timer={running:!!d.timer.running,startedAt:d.timer.startedAt||null,elapsedMs:Math.max(0,Number(d.timer.elapsedMs)||0)};
    saveQuiet();
    return p.ref&&p.text?p:null;
  }catch{return null}
}
async function sendPresentation(v){const payload={...v,theme:state.ministry.theme,church:state.ministry.church,ts:Date.now()};
  let localDelivered=false,hubDelivered=false,hubError='';
  try{localStorage.setItem('kingdomPresentation',JSON.stringify(payload));localDelivered=true}catch{}
  /* Local screens first: the projector on this computer must not lag behind a
     remote session round trip. */
  try{new BroadcastChannel('kingdom-presentation').postMessage(payload);localDelivered=true}catch{}
  /* A live session drives every paired phone. If the hub dropped offline, keep
     the local presentation working rather than posting through a stale code. */
  if(sessionCode&&hub().isLive(hubState)){
    const out=await sessionAction({type:'presentation',payload:{...payload,book:payload.book,chapter:payload.chapter,verse:payload.verse,verseEnd:payload.verseEnd}});
    if(out&&out.ok===true)hubDelivered=true;
    else hubError=out&&out.error||'Could not reach the ministry hub';
  }
  if(localDelivered||hubDelivered){state.ministry.current=payload;state.ministry.blank=!!payload.blank;saveQuiet();recordPresentation(payload)}
  if(hubError)return{ok:false,error:hubError};
  if(!hubDelivered&&!localDelivered)return{ok:false,error:'Could not send to the display'};
  return{ok:true,presentation:payload};
}

/* ---------- live service session (presenter side) ----------
   The phone remote, the service code, the SSE stream and server-side verse
   resolution all live in the Node hub (server.js). On a static host (Vercel)
   those routes do not exist, so hub-probe.js tells us which world we are in.
   Never infer it from a status code: a static host answers /health with 200 text/html.

   Phone remote and QR always point at the live hub origin:
   - Local PC:    the LAN address printed at startup (http://<lan-ip>:4173)
   - Render cloud: https://kingdom-bible.onrender.com
   Never localhost on the phone — that means the phone itself.
   */
let sessionCode=null,netInfo=null,hubState='checking',sessionError='';
const HUB_PORT=4173;
/* If hub-probe.js ever fails to load, fail closed: never claim a live session, and
   still tell the presenter exactly what to do rather than rendering an empty card. */
const HUB_FALLBACK={PORT:HUB_PORT,isLive:()=>false,probe:async()=>'static',
  describe:()=>({title:'Phone remote needs the ministry hub',
    body:'The live service is served by the ministry computer itself (localhost:4173) or the Render cloud hub.',
    hint:'Run "npm start" on the ministry computer, or use the Live Ministry Hub button to open the Render cloud hub.',
    steps:['Open the KINGDOM BIBLE folder in a terminal.','Run `npm start`.',
           'Open the LAN address it prints, then choose "Check again".',
           'Or tap "Open Live Ministry Hub" to use the cloud hub on Render.'],
    launchUrl:'http://localhost:'+HUB_PORT})};
function hub(){return window.KingdomHub||HUB_FALLBACK}
async function loadHub(){
  try{hubState=await hub().probe()}catch{hubState='static'}
  if(hub().isLive(hubState))await loadNet();
  return hubState;
}
async function loadNet(){try{netInfo=await(await fetch('/api/network',{cache:'no-store'})).json()}catch{netInfo=null}}
/* Pairing links stay on the hub that minted the code. A loopback page needs a
   discovered LAN address for a phone; a public hub uses its own public origin. */
function currentHost(){return String(location.hostname||'').toLowerCase().replace(/^\[|\]$/g,'')}
function isLoopbackHost(){const host=currentHost();return host==='localhost'||host==='127.0.0.1'||host==='::1'}
function isPrivateIPv4Host(){
  const parts=currentHost().split('.').map(Number);
  if(parts.length!==4||parts.some(n=>!Number.isInteger(n)||n<0||n>255))return false;
  return parts[0]===10||(parts[0]===192&&parts[1]===168)||(parts[0]===172&&parts[1]>=16&&parts[1]<=31);
}
function isLocalHubHost(){return isLoopbackHost()||isPrivateIPv4Host()}
function phoneOrigin(){
  if(!isLoopbackHost())return location.origin;
  const a=netInfo&&Array.isArray(netInfo.addresses)&&netInfo.addresses[0];
  return a?`http://${a}:${(netInfo&&netInfo.port)||HUB_PORT}`:null;
}
function hubOrigin(){
  if(isLoopbackHost()){
    const a=netInfo&&Array.isArray(netInfo.addresses)&&netInfo.addresses[0];
    return a?`http://${a}:${(netInfo&&netInfo.port)||HUB_PORT}`:location.origin;
  }
  return location.origin;
}
function remoteUrl(){const origin=phoneOrigin();return origin&&sessionCode?origin+'/remote?code='+encodeURIComponent(sessionCode):''}
function displayUrl(){return hubOrigin()+'/present'+(sessionCode?'?code='+encodeURIComponent(sessionCode):'')}
async function ensureSession(){
  if(sessionCode)return sessionCode;
  if(!hub().isLive(hubState)){
    sessionError='The ministry hub is not available on this site.';
    return null;
  }
  /* Keep the current code across transient transport/server failures. Retire it
     only when the hub explicitly rejects it with 401, or paired phones disconnect. */
  const known=localStorage.getItem('kingdomCode');
  if(known){
    let rejected=false;
    try{
      const response=await fetch('/api/session/status',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({code:known})});
      if(response.status===401)rejected=true;
      else{
        const data=await response.json();
        if(response.ok&&data.ok){sessionCode=known;sessionError='';return sessionCode}
        sessionError=data.error||'Could not verify the saved service code.';
      }
    }catch{sessionError='Could not check the saved service code; it has been kept.'}
    if(!rejected){sessionCode=known;return known}
    localStorage.removeItem('kingdomCode');
  }
  try{
    const response=await fetch('/api/session/start',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({})});
    const data=await response.json();
    if(response.ok&&data.ok&&/^[A-Z0-9]{4,6}$/.test(data.code||'')){
      sessionCode=data.code;localStorage.setItem('kingdomCode',data.code);sessionError='';return data.code;
    }
    sessionError=data.error||'The live hub did not return a service code.';
  }catch{sessionError='Could not reach the live hub to start a service. Check the connection and try again.'}
  return null;
}
async function sessionAction(action){
  if(!sessionCode)return null;
  try{return await(await fetch('/api/remote/action',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({code:sessionCode,action})})).json()}
  catch{return null}
}
async function copyText(t,msg){try{await navigator.clipboard.writeText(t);toast(msg||'Copied')}catch{toast('Copy failed — select manually')}}

/* draw a QR code onto a canvas (quiet zone of 4 modules per spec) */
function drawQR(text,canvas){
  if(!canvas||!window.QR)return false;
  let out;
  try{out=window.QR(text)}catch(e){return false}
  const{matrix,size}=out,quiet=4,total=size+quiet*2,scale=Math.max(2,Math.floor(320/total));
  canvas.width=total*scale;canvas.height=total*scale;
  canvas.style.width=total*scale+'px';canvas.style.height=total*scale+'px';
  const ctx=canvas.getContext('2d');
  ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);
  ctx.fillStyle='#0b1220';
  for(let r=0;r<size;r++)for(let c=0;c<size;c++)
    if(matrix[r][c])ctx.fillRect((c+quiet)*scale,(r+quiet)*scale,scale,scale);
  return true;
}

/* Render is the live ministry hub. Static-reader deployments link to it for
   pairing and presentation; local Node runs remain a separate same-Wi-Fi option.
   Resolve its URL from server config, then the hub probe, then this fallback. */
function liveHubUrl(){
  try{
    const fromCfg=window.KingdomPremium?.config?.()?.liveHubUrl;
    if(fromCfg&&/^https?:\/\//.test(fromCfg))return String(fromCfg).replace(/\/+$/,'');
  }catch{}
  try{
    const probeUrl=hub()?.LIVE_HUB_URL;
    if(probeUrl&&/^https?:\/\//.test(probeUrl))return String(probeUrl).replace(/\/+$/,'');
  }catch{}
  return 'https://kingdom-bible.onrender.com';
}
function liveHubLink(){
  /* Carry the reader to the live ministry stage, keeping the current launch
     context: same ?source= (pwa / install prompt), landing on #ministry. */
  let src='';
  try{src=new URLSearchParams(location.search).get('source')||''}catch{}
  const q=src?'?source='+encodeURIComponent(src):'';
  return liveHubUrl()+q+'#ministry';
}
function openLiveHub(ev){
  /* Open Render directly instead of guessing whether the sleeping service is
     online. The plain anchor also works without JavaScript; the reader stays
     on this page while the hub starts in a separate tab. */
  const url=liveHubLink();
  try{if(ev&&ev.preventDefault)ev.preventDefault()}catch{}
  window.open(url,'_blank','noopener');
  toast('Opening the Render ministry hub in a new tab. If it is waking up, wait briefly and reload.');
}
/* presenter-facing connection card: code + QR + LAN address
   Three honest states. The old version rendered a green "Live" pill, a dashed
   "------" code and a blank white QR box whenever the hub was missing, which is
   exactly what the static Vercel deployment showed. Never claim a live session
   that does not exist, and never render a placeholder that looks scannable. */
function connectCardHtml(){
  const live=hub().isLive(hubState);
  if(!live){
    const d=hub().describe(hubState)||{};
    const liveUrl=liveHubLink();
    const offlineCard=`<section class="card connect-card hub-offline-card">
  <div class="section-head" style="margin:0 0 14px">
    <div><h2>${esc(d.title||'Connect the ministry hub')}</h2><p>Or present locally on this site — no hub needed</p></div>
    <span class="pill hub-pill-off"><span class="status-dot off"></span> This site only</span>
  </div>
  <div class="connect-body no-qr">
    <div class="connect-info" style="width:100%">
      <p class="hub-lead">${esc(d.body||'')}</p>
      <ol class="hub-steps">${(d.steps||[]).map(s=>`<li>${esc(s).replace(/`([^`]+)`/g,'<code>$1</code>')}</li>`).join('')}</ol>
      <div class="hub-actions">
        <button class="primary-btn small-btn" id="hubRetry">Check again</button>
        <a class="secondary-btn small-btn" href="${esc(d.launchUrl||'http://localhost:'+HUB_PORT)}" id="hubLaunch">Open the local hub</a>
        <a class="primary-btn small-btn" href="${esc(liveUrl)}" target="_blank" rel="noopener" id="openLiveHub">Open Live Ministry Hub</a>
      </div>
      <p class="hint" id="netHint">${esc(d.hint||'')} The QR code, phone remote, vMix and OBS use the live hub that starts the session.</p>
    </div>
  </div></section>`;
    return offlineCard;
  }
  const port=(netInfo&&netInfo.port)||HUB_PORT;
  const origin=phoneOrigin();
  const phoneUrl=sessionCode&&origin?remoteUrl():'';
  const ready=!!phoneUrl;
  const status=!sessionCode?'No service code':!origin?'Needs Wi-Fi':'Phone ready';
  const title=!sessionCode?'Service code not available':!origin?'Phone connection needs Wi-Fi':'Connect a phone remote';
  const phoneHint=ready
    ? (isLocalHubHost()?`Both devices must use this PC's Wi-Fi. If the phone cannot connect, allow Node.js through the firewall on port ${port} and avoid guest Wi-Fi isolation.`:'The presenter and phone are using this live hub. Scan the QR or open the full phone link; the code is included.')
    : !sessionCode
      ? (sessionError||'The live hub did not create a service code. Choose Retry pairing, or open the live hub.')
      : 'No phone-reachable LAN address was found. Connect this computer to Wi-Fi and choose Check again; the QR is hidden rather than pointing at localhost.';
  return `<section class="card connect-card ${ready?'':'hub-offline-card'}">
  <div class="section-head" style="margin:0 0 14px">
    <div><h2>${title}</h2><p>${ready?'Scan the QR or use the direct phone link — it includes the service code.':'The app will not show a fake code or a QR that cannot connect.'}</p></div>
    <span class="pill ${ready?'premium-pill':'hub-pill-off'}"><span class="status-dot${ready?'':' off'}"></span> ${status}</span>
  </div>
  <div class="connect-body ${ready?'':'no-qr'}">
    ${ready?'<div class="qr-wrap"><canvas id="sessionQr" width="160" height="160" aria-label="QR code to open the paired phone remote"></canvas><span class="qr-cap">Scan to open</span></div>':''}
    <div class="connect-info" ${ready?'':'style="width:100%"'}>
      ${sessionCode?`<div class="code-row"><div class="code-box"><label>Service code</label><strong id="sessionCode">${esc(sessionCode)}</strong></div><button class="secondary-btn small-btn" id="copyCode">Copy code</button></div>`:`<p class="hub-lead">${esc(sessionError||'No service code is available yet.')}</p>`}
      ${ready?`<div class="field" style="margin-top:12px"><label>Direct phone link · code included</label><div class="url-row"><input id="sessionUrl" readonly value="${esc(phoneUrl)}" aria-label="Full phone remote link including service code"><button class="secondary-btn small-btn" id="copyUrl">Copy link</button></div><div class="hub-actions" style="margin-top:9px"><a class="secondary-btn small-btn" href="${esc(phoneUrl)}" target="_blank" rel="noopener" id="openPhoneRemote">Open phone remote</a></div></div>`:''}
      ${ready?`<div class="field" style="margin-top:12px"><label>vMix / OBS browser-source URL · same code</label><div class="url-row"><input id="displaySourceUrl" readonly value="${esc(displayUrl())}" aria-label="Audience browser-source URL including the same service code"><button class="secondary-btn small-btn" id="copyDisplaySource">Copy link</button></div><p class="hint">The phone QR/link and audience URL use the same service code. Keep the code in both URLs when saving them in vMix or OBS.</p></div>`:''}
      ${!ready?`<div class="hub-actions" style="margin-top:12px"><button class="primary-btn small-btn" id="hubRetry">${sessionCode?'Check again':'Retry pairing'}</button><a class="secondary-btn small-btn" href="${esc(liveHubLink())}" target="_blank" rel="noopener">Open Live Ministry Hub</a></div>`:''}
      <p class="hint" id="netHint">${esc(phoneHint)}</p>
    </div>
  </div></section>`;
}
function bindConnectCard(){
  const goLive=$('#openLiveHub');
  if(goLive)goLive.onclick=openLiveHub;
  const retry=$('#hubRetry');
  if(retry)retry.onclick=async()=>{
    retry.disabled=true;retry.textContent='Checking…';
    await loadHub();
    if(hub().isLive(hubState))await ensureSession();
    renderMinistry();
    const ready=hub().isLive(hubState)&&!!sessionCode&&!!phoneOrigin();
    toast(ready?'Phone pairing is ready':'The hub or phone connection is still unavailable',ready?'success':'error');
  };
  const urlEl=$('#sessionUrl');
  const full=urlEl&&/^https?:\/\//.test(urlEl.value)?urlEl.value:'';
  if(full&&sessionCode){
    if(!drawQR(full,$('#sessionQr'))){$('.qr-wrap')?.remove();$('.connect-body')?.classList.add('no-qr')}
  }else $('.qr-wrap')?.remove();
  const cc=$('#copyCode');if(cc)cc.onclick=()=>sessionCode&&copyText(sessionCode,'Service code copied');
  const cu=$('#copyUrl');if(cu)cu.onclick=()=>full&&copyText(full,'Full phone link copied');
  const sourceEl=$('#displaySourceUrl');
  const sourceUrl=sourceEl&&(sourceEl.value.startsWith('http://')||sourceEl.value.startsWith('https://'))?sourceEl.value:'';
  const copySource=$('#copyDisplaySource');
  if(copySource)copySource.onclick=()=>sourceUrl&&copyText(sourceUrl,'Browser-source URL copied');
}
function normalizedServiceTimer(){
  const raw=state.ministry.timer;
  const timer=raw&&typeof raw==='object'&&!Array.isArray(raw)?raw:{running:false,startedAt:null,elapsedMs:0};
  timer.running=!!timer.running;
  timer.elapsedMs=Number.isFinite(Number(timer.elapsedMs))?clamp(Math.floor(Number(timer.elapsedMs)),0,30*24*60*60*1000):0;
  timer.startedAt=timer.running&&Number.isFinite(Number(timer.startedAt))?Math.min(Date.now(),Math.max(0,Math.floor(Number(timer.startedAt)))):timer.running?Date.now():null;
  state.ministry.timer=timer;return timer;
}
function serviceTimerElapsed(timer=normalizedServiceTimer()){
  return timer.elapsedMs+(timer.running?Math.max(0,Date.now()-timer.startedAt):0);
}
function formatServiceTimer(milliseconds){
  const total=Math.max(0,Math.floor(Number(milliseconds)||0)/1000),seconds=Math.floor(total);
  return[String(Math.floor(seconds/3600)).padStart(2,'0'),String(Math.floor(seconds/60)%60).padStart(2,'0'),String(seconds%60).padStart(2,'0')].join(':');
}
function renderServiceTimer(){
  const timer=normalizedServiceTimer(),out=$('#serviceTimer'),start=$('#timerStart'),reset=$('#timerReset');
  if(out)out.textContent=formatServiceTimer(serviceTimerElapsed(timer));const stageTimer=$('#stageServiceTimer');if(stageTimer)stageTimer.textContent=formatServiceTimer(serviceTimerElapsed(timer));
  if(start){start.textContent=timer.running?'Pause timer':'Start timer';start.setAttribute('aria-pressed',String(timer.running))}
  if(reset)reset.disabled=!timer.running&&timer.elapsedMs===0;
}
async function persistServiceTimer(){
  const timer=normalizedServiceTimer();saveQuiet();renderServiceTimer();
  if(!sessionCode||!hub().isLive(hubState))return{ok:true,local:true};
  const result=await sessionAction({type:'timer',payload:{running:timer.running,startedAt:timer.startedAt,elapsedMs:timer.elapsedMs}});
  if(!result||result.ok!==true){const error=result&&result.error||'Could not sync the service timer with the ministry hub';toast(error,'error');return{ok:false,error}}
  return result;
}
async function toggleServiceTimer(){
  const timer=normalizedServiceTimer();
  if(timer.running){timer.elapsedMs=serviceTimerElapsed(timer);timer.running=false;timer.startedAt=null}
  else{timer.running=true;timer.startedAt=Date.now()}
  const result=await persistServiceTimer();
  if(timer.running&&!serviceTimerInterval)serviceTimerInterval=setInterval(renderServiceTimer,1000);
  if(!timer.running&&serviceTimerInterval){clearInterval(serviceTimerInterval);serviceTimerInterval=null}
  return result;
}
async function resetServiceTimer(){
  const timer=normalizedServiceTimer();timer.running=false;timer.startedAt=null;timer.elapsedMs=0;
  const result=await persistServiceTimer();
  if(serviceTimerInterval){clearInterval(serviceTimerInterval);serviceTimerInterval=null}
  renderServiceTimer();return result;
}
function bindTimer(){
  const start=$('#timerStart'),reset=$('#timerReset');if(!start||!reset)return;
  start.onclick=toggleServiceTimer;reset.onclick=resetServiceTimer;
  if(serviceTimerInterval){clearInterval(serviceTimerInterval);serviceTimerInterval=null}
  if(normalizedServiceTimer().running)serviceTimerInterval=setInterval(renderServiceTimer,1000);
  renderServiceTimer();
}
function openGuide(type){const vm=type==='vMix';modal(`<div class="modal-head"><div><h2>Use KINGDOM BIBLE with ${type}</h2><p>Browser-source quick start</p></div><button class="close-btn" data-close>×</button></div><div class="guide-steps">${(vm?['Create or open the Ministry Mode session.','Copy the browser-source URL.','Open vMix and choose Add Input → Web Browser.','Paste the URL and set 1920 × 1080.','Open the audience display or presenter control.','Search Scripture and send verses live.']:['Create or open the Ministry Mode session.','Copy the browser-source URL.','In OBS, add a Browser Source.','Paste the URL and set 1920 × 1080.','For transparency, choose the Transparent theme.','Use Presenter Control to send verses live.']).map(x=>`<div class="guide-step">${x}</div>`).join('')}</div><div class="notice" style="margin-top:15px">${vm?'<strong>Readability:</strong> For a full-frame Scripture slide, set Zoom, Zoom X, and Zoom Y to 1.00 and Pan X/Y to 0.00 in the Browser input’s Position tab. Lower Zoom values shrink the whole input. For picture-in-picture, keep the camera on a separate layer. ':''}The presentation route contains no controls and is suitable for capture. Keep this control page private.</div>`)}
/* ---------- audience display (vMix / OBS capture surface) ----------
   The stage is a fixed viewport that must never scroll or crop. Fit inside the
   actual safe area after reserving the New Year artwork at the top and the brand
   gutter at the bottom. Search down to a readable font floor first; if a whole
   chapter still exceeds that area, scale the complete verse/citation block as a
   last resort. Measuring scrollHeight keeps this consistent across capture engines. */
function fitText(box,stage,maxPx,minPx){
  const quote=box.querySelector('blockquote');
  if(!quote)return 0;
  box.style.transform='';
  quote.style.fontSize='';

  const height=stage.clientHeight||0,cs=getComputedStyle(stage);
  const paddingTop=parseFloat(cs.paddingTop)||0,paddingBottom=parseFloat(cs.paddingBottom)||0;
  const cite=box.querySelector('cite'),citeHeight=cite?.offsetHeight||0;
  const brand=stage.querySelector('.presentation-brand'),brandHeight=brand?.offsetHeight||0;
  const seasonal=stage.querySelector('.presentation-seasonal');
  const hasSeasonal=!!seasonal&&!seasonal.hidden;
  const seasonalCap=height*(height<=520?.10:.12);
  const seasonalBottom=hasSeasonal
    ?(seasonal.offsetTop||0)+Math.max(seasonal.offsetHeight||0,seasonalCap)+Math.max(12,height*.02)
    :paddingTop;
  const topSafe=Math.max(paddingTop,seasonalBottom);
  const hint=stage.querySelector('.presentation-hint');
  const hintHeight=hint&&!hint.hidden?hint.offsetHeight||0:0;
  const bottomClearance=Math.max(paddingBottom,brandHeight+height*.06,hintHeight+height*.03);
  const bottomSafe=height-bottomClearance;
  const centerY=(paddingTop+height-paddingBottom)/2;
  /* CSS lifts the New Year verse; include that shift when calculating both edges. */
  const lift=parseFloat(getComputedStyle(box).top)||0;
  const safeHeight=Math.max(80,Math.min(
    2*(centerY+lift-topSafe),
    2*(bottomSafe-centerY-lift)
  ));
  const quoteBudget=Math.max(40,safeHeight-citeHeight);

  let hi=Math.min(maxPx,parseFloat(getComputedStyle(quote).fontSize)||maxPx);
  let lo=minPx;
  if(quote.scrollHeight>quoteBudget){
    for(let i=0;i<8&&hi-lo>1;i++){
      const mid=(hi+lo)/2;
      quote.style.fontSize=mid+'px';
      if(quote.scrollHeight<=quoteBudget)lo=mid;else hi=mid;
    }
    quote.style.fontSize=lo+'px';
  }else quote.style.fontSize=hi+'px';

  /* Scaling is centered on the verse; keep a small rounding margin at the edges. */
  const used=box.scrollHeight;
  if(used>safeHeight){
    const k=Math.max(.001,(safeHeight/used)*.995);
    box.style.transform='scale('+k.toFixed(4)+')';
  }
  return parseFloat(quote.style.fontSize);
}
async function renderPresentation(){
    const DEBUG=/[?&]debug=1/.test(location.search);
    document.body.className='presentation-body'+(DEBUG?' is-debug':'');
    document.body.innerHTML=`<div class="presentation-stage royal" id="stage"><div class="presentation-status" id="stageStatus"></div><div class="presentation-seasonal" id="stageSeasonal" aria-hidden="true" hidden></div><div class="presentation-verse" id="stageVerse"><blockquote>Waiting for Scripture…</blockquote><cite>KINGDOM BIBLE</cite></div><div class="presentation-brand" id="stageBrand">KINGDOM BIBLE</div><div class="presentation-hint" id="stageHint"></div></div>`;
    if(window.KingdomSeasonal)window.KingdomSeasonal.paintPresentation($('#stageSeasonal'),document.body.dataset.season||'normal',new Date());

    /* Belt-and-braces with the CSS: capture browsers still synthesise mouse events. */
    const kill=e=>e.preventDefault();
    document.addEventListener('selectstart',kill);
    document.addEventListener('contextmenu',kill);
    document.addEventListener('dragstart',kill);
    document.addEventListener('mouseup',()=>window.getSelection()&&window.getSelection().removeAllRanges());
    document.addEventListener('selectionchange',()=>{if(document.activeElement&&/INPUT|TEXTAREA/.test(document.activeElement.tagName))return;const s=window.getSelection();if(s&&!s.isCollapsed)s.removeAllRanges()});

    const stage=$('#stage'),verseBox=$('#stageVerse'),brand=$('#stageBrand'),hint=$('#stageHint');
    /* Short verses project HUGE; multi-verse passages get a high ceiling too but
       leave headroom so the auto-fit keeps them inside the capture frame. */
    const fit=p=>verseBox.classList.contains('is-blank')?0:fitText(verseBox,stage,p&&p.multiverse?112:184,20);
    const apply=p=>{
      if(!p)return;
      const isBlank=!!p.blank||!p.text;
      stage.className='presentation-stage '+(p.theme||'royal')+(isBlank?' is-blank':'');
      /* Keep the display's whole frame opaque and text-free while blank, including
         seasonal artwork, the ministry label, debug status, and any other overlays. */
      document.body.className='presentation-body'+(p.theme==='transparent'?' is-key':'')+(isBlank?' is-blank':'')+(DEBUG?' is-debug':'');
      brand.textContent=p.church||'KINGDOM BIBLE';
      if(isBlank){
        verseBox.innerHTML='<blockquote></blockquote><cite></cite>';
        verseBox.classList.toggle('is-blank',true);
      }else{
        const vs=Array.isArray(p.verses)&&p.verses.length?p.verses:null;
        const body=vs?vs.map(v=>`<sup class="vnum">${v.n}</sup>${esc(v.text)}`).join(' '):esc(p.text);
        verseBox.classList.toggle('is-blank',false);
        verseBox.classList.toggle('is-multiverse',!!vs);
        verseBox.innerHTML=`<blockquote>“${body}”</blockquote><cite>${esc(p.ref||p.label||'')} · ${esc(TR[p.translation]||String(p.translation||'').toUpperCase())}</cite>`;
      }
      /* shrink long passages so nothing is ever cropped by the capture frame */
      fit(Object.assign({},p,{multiverse:Array.isArray(p.verses)&&p.verses.length>1}));
    };
    /* vMix and OBS resize the browser input live; seasonal.js also changes the
       artwork at midnight, so both events must re-fit against the current safe area. */
    let fitTimer=null;
    const refit=()=>{clearTimeout(fitTimer);fitTimer=setTimeout(()=>fit({multiverse:verseBox.classList.contains('is-multiverse')}),120)};
    addEventListener('resize',refit);
    if(typeof MutationObserver==='function'){
      const seasonalObserver=new MutationObserver(refit);
      seasonalObserver.observe(document.body,{attributes:true,attributeFilter:['data-season']});
      seasonalObserver.observe($('#stageSeasonal'),{childList:true,subtree:true,attributes:true,attributeFilter:['hidden','src']});
    }

    const requestedCode=new URLSearchParams(location.search).get('code')||'',code=requestedCode||localStorage.getItem('kingdomCode');
    if(code){
      try{
        const d=await(await fetch('/api/session/status',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({code})})).json();
        if(d.ok){apply(d.presentation);hint.textContent='';hint.className='presentation-hint';
          const es=new EventSource('/api/stream?code='+encodeURIComponent(code));
          es.addEventListener('presentation',e=>apply(JSON.parse(e.data)));
          es.addEventListener('hello',e=>{const s=JSON.parse(e.data);apply(s.presentation)});
          es.onerror=()=>{$('#stageStatus').style.background='#dc2626'};
          es.onopen=()=>{$('#stageStatus').style.background='#16a34a'};
          return}
      }catch{}
      if(requestedCode){hint.textContent='Service code not recognised — display access denied';return}
      hint.textContent='Saved service code could not be verified; using this computer only';
    }
    /* Single-computer mode uses only browser-local presentation state. The hub's
       live state is never read from an unauthenticated /api/state request. */
    try{const x=localStorage.getItem('kingdomPresentation');if(x)apply(JSON.parse(x))}catch{}
    if(!code)hint.textContent='Local display · waiting for Scripture';
    window.addEventListener('storage',e=>{if(e.key==='kingdomPresentation'&&e.newValue){try{apply(JSON.parse(e.newValue))}catch{}}});
    try{const bc=new BroadcastChannel('kingdom-presentation');bc.onmessage=e=>apply(e.data)}catch{}
  }

/* PROFILE */
/* Referral links are valid only for signed-in member accounts with a personal
   code. Never turn an administrator or guest's generic app URL into a fake referral. */
function profileReferralLink(acct){
  if(!acct?.signedIn||acct.role==='admin'||!acct.referralCode)return'';
  return location.origin+'/?ref='+encodeURIComponent(acct.referralCode);
}
function profileReferralMarkup(acct,refLink){
  if(acct.role==='admin')return`<div class="eyebrow" style="margin-top:25px">REFERRALS & WALLET</div><p style="color:var(--muted);font-size:13px;margin:6px 0 12px">Administrator accounts do not have a personal referral code or wallet. Sharing the app homepage alone does not track or credit signups. Sign out, then sign in with a standard member account to get a unique referral link.</p>`;
  if(!acct.signedIn)return`<div class="eyebrow" style="margin-top:25px">YOUR REFERRAL LINK</div><p style="color:var(--muted);font-size:13px;margin:6px 0 12px">Sign in to a standard member account to get a personal, trackable referral link. The general app URL does not credit referrals.</p>`;
  if(!acct.referralCode||!refLink)return`<div class="eyebrow" style="margin-top:25px">YOUR REFERRAL LINK</div><p style="color:var(--muted);font-size:13px;margin:6px 0 12px">This account has no personal referral code, so a generic app link cannot track signups. Use a standard member account with a referral code to share a tracked link.</p>`;
  return`<div class="eyebrow" style="margin-top:25px">YOUR REFERRAL LINK</div><p style="color:var(--muted);font-size:13px;margin:6px 0 12px">Share this link. Anyone who opens it and creates an account is credited to you — you earn ₦100 for their signup and 10% of their first subscription payment.</p><div class="referral-link-row"><input id="profileReferral" class="referral-input" readonly value="${esc(refLink)}" aria-label="Your referral link"></div><div class="referral-actions" style="margin-top:10px"><button class="secondary-btn small-btn" id="copyProfileReferral">Copy link</button><button class="primary-btn small-btn" id="shareApp">Share app</button></div><div class="eyebrow" style="margin-top:25px">EARNINGS & WALLET</div><div id="walletPanel"><p style="color:var(--muted);font-size:13px">Loading your referral earnings…</p></div>`;
}
function cloudSyncBadge(){
  const sync=window.KingdomCloudSync?.status?.()||{};
  if(!accountState.signedIn||accountState.role==='admin')return{label:accountState.signedIn?'Account service':'Not signed in',detail:'Personal workspace sync is for member accounts.'};
  if(!sync.configured)return{label:'Local-only',detail:'Supabase workspace sync is not configured on this build.'};
  if(sync.error)return{label:'Sync needs attention',detail:sync.error};
  if(sync.syncing)return{label:'Syncing…',detail:'Saving your latest workspace changes.'};
  if(sync.hasPending)return{label:'Waiting for network',detail:'Your changes are queued safely on this device.'};
  if(sync.hydratedUserId===String(accountState.authId||''))return{label:'Synced',detail:sync.lastSyncAt?'Last cloud save '+new Date(sync.lastSyncAt).toLocaleString():'Your account workspace is ready.'};
  return{label:'Starting…',detail:'Opening your account workspace.'};
}
function paintCloudSyncBadge(){const badge=$('#cloudSyncStatus');if(!badge)return;const info=cloudSyncBadge();badge.textContent=info.label;badge.title=info.detail;badge.classList.toggle('off',info.label==='Local-only'||info.label==='Not signed in'||info.label==='Sync needs attention')}
if(typeof window!=='undefined'&&window.addEventListener)window.addEventListener('kingdom-cloud-sync',paintCloudSyncBadge);
function renderProfile(){setTitle('Profile & Settings');const saved=Object.keys(state.bookmarks);const acct=accountState,refLink=profileReferralLink(acct);$('#main').innerHTML=`<div class="page"><div class="card profile-header"><label class="avatar avatar-upload" title="Upload profile photo">${avatarMarkup()}<input id="profileAvatar" type="file" accept="image/png,image/jpeg,image/webp" hidden></label><div style="flex:1"><h1>${esc(displayName())}</h1><p>${acct.signedIn?'Signed in as '+esc(acct.email||''):'Local profile · Personal data stored on this device'}</p></div><div style="display:flex;gap:8px;flex-wrap:wrap"><button class="secondary-btn" id="editProfile">Edit profile</button>${(acct.avatar||state.profile.avatar)?'<button class="secondary-btn" id="removeAvatar">Remove photo</button>':''}</div></div><div class="profile-layout" style="margin-top:18px"><nav class="card settings-nav"><button class="active">Overview</button><button>Appearance</button><button>Reading</button><button>Privacy</button><button>Data</button></nav><section class="card settings-content"><div class="eyebrow">YOUR LIBRARY</div><div class="home-stats" style="margin:15px 0 25px"><div class="stat-card"><div><strong>${state.chaptersRead.length}</strong><small>chapters</small></div></div><div class="stat-card"><div><strong>${saved.length}</strong><small>saved</small></div></div><div class="stat-card"><div><strong>${Object.keys(state.highlights).length}</strong><small>highlights</small></div></div><div class="stat-card"><div><strong>${Object.keys(state.notes).length}</strong><small>notes</small></div></div></div><div class="eyebrow">APPEARANCE</div><div class="setting-row"><div><h3>Theme</h3><p>Choose a comfortable reading environment.</p></div><div class="theme-options">${['light','dark','sepia','amoled','contrast'].map(t=>`<button class="theme-swatch ${state.profile.theme===t?'active':''}" data-theme-pick="${t}">${t[0].toUpperCase()+t.slice(1)}</button>`).join('')}</div></div><div class="setting-row"><div><h3>Preferred translation</h3><p>Only public-domain translations are included.</p></div><select class="reader-select" id="profileTr">${translationOptions(state.profile.translation)}</select></div><div class="setting-row" id="profileInstallRow"><div><h3>Install KINGDOM BIBLE</h3><p>Add it to your home screen for offline access. No separate download is needed.</p></div><button class="secondary-btn" id="profileInstall">How to install</button></div><div class="eyebrow" style="margin-top:25px">MEMBERSHIP & SUPPORT</div><div class="setting-row"><div><h3>Kingdom Bible Pro</h3><p>${acct.role==='admin'?'Administrator access is complimentary. Referral rewards and withdrawals are available to standard member accounts.':'Start your 30-day trial, choose a plan, earn referral rewards, and manage withdrawals.'}</p></div><button class="primary-btn small-btn" id="profileUpgrade">${acct.role==='admin'?'View access':'View plans'}</button></div>${acct.signedIn?`<div class="setting-row"><div><h3>Account</h3><p>Signed in as ${esc(acct.email||'')}. Signing out removes this session from this browser.</p></div><button class="secondary-btn small-btn" id="profileSignOut">Sign out</button></div>`:''}${profileReferralMarkup(acct,refLink)}<div class="setting-row"><div><h3>Questions or enquiries</h3><p>Contact support directly on WhatsApp.</p></div><button class="secondary-btn small-btn" id="profileWhatsApp">WhatsApp</button></div><div class="eyebrow" style="margin-top:25px">HELP & SETUP</div><div class="setting-row"><div><h3>User Manual</h3><p>Learn navigation, reading, search, ministry, Voice Mode, remote control, and presentation setup.</p></div><button class="secondary-btn" id="profileManual">Open manual</button></div><div class="eyebrow" style="margin-top:25px">PRIVACY & DATA</div><div class="setting-row"><div><h3>Local-first privacy</h3><p>Notes, prayers, bookmarks and reading progress save on this device first. When signed in, they sync to your own account; accounts on a shared device stay separate.</p></div><span class="pill"><span class="status-dot"></span> Private</span></div><div class="setting-row"><div><h3>Export personal data</h3><p>Download your profile data as JSON.</p></div><button class="secondary-btn" id="exportData">Export</button></div><div class="setting-row"><div><h3>Cloud account & sync</h3><p>${acct.role==='admin'?'Administrator access and billing stay on the account service.':acct.signedIn?'Your workspace saves locally first and syncs to your signed-in account when online.':'Sign in to sync your own notes, prayers, bookmarks and reading progress across devices.'}</p></div><span class="pill" id="cloudSyncStatus" aria-live="polite">${esc(cloudSyncBadge().label)}</span></div><div class="setting-row"><div><h3>Clear local data</h3><p>Permanently remove personal activity from this browser.</p></div><button class="danger-btn small-btn" id="clearData">Clear</button></div></section></div></div>`;paintCloudSyncBadge();$('#editProfile').onclick=openEditProfile;$$('[data-theme-pick]').forEach(b=>b.onclick=()=>{state.profile.theme=b.dataset.themePick;save();renderProfile()});$('#profileTr').onchange=e=>{state.profile.translation=e.target.value;state.reader.translation=e.target.value;save();toast('Preferred translation updated')};$('#profileInstall').onclick=installApp;updateInstallControls();$('#profileManual').onclick=openManual;$('#profileUpgrade').onclick=()=>window.KingdomPremium?.open();
  /* Sign-out lives on Profile because that is where a signed-in reader looks for
     it. It used to exist only inside the plan modal, which is one extra tap away
     and easy to miss entirely. */
  const so=$('#profileSignOut');
  if(so)so.onclick=async()=>{so.disabled=true;try{if(await window.KingdomPremium?.signOut?.())toast('Signed out','success')}finally{so.disabled=false}};const pw2=$('#profileWhatsApp');if(pw2)pw2.onclick=()=>window.open(window.KingdomPremium?.supportText?.()||'https://wa.me/2348134438808?text=Hello%20KINGDOM%20BIBLE%20support','_blank','noopener');
  const cr=$('#copyProfileReferral');if(cr)cr.onclick=async()=>{const i=$('#profileReferral');i.select();try{await navigator.clipboard.writeText(refLink)}catch{document.execCommand&&document.execCommand('copy')}toast('Referral link copied','success')};
  const sa=$('#shareApp');if(sa)sa.onclick=()=>window.KingdomPremium?.shareApp?.();
  const rm=$('#removeAvatar');if(rm)rm.onclick=async()=>{state.profile.avatar='';save();if(acct.signedIn){try{await window.KingdomPremium.saveProfile(state.profile.name,'');applyAccount(window.KingdomPremium.user)}catch(e){toast(e.message,'error')}}else renderProfile();toast('Profile photo removed','success')};
  const avatar=$('#profileAvatar');if(avatar)avatar.onchange=async e=>{const f=e.target.files?.[0];if(!f)return;if(f.size>6*1024*1024){toast('Please choose a photo under 6 MB','error');e.target.value='';return}
    try{const dataUrl=await downscaleImage(f,320);
      /* Locally first so the change is instant, then to the account when signed in so
         the photo follows the person to their other device instead of dying here. */
      state.profile.avatar=dataUrl;save();
      if(acct.signedIn){try{const u=await window.KingdomPremium.saveProfile(state.profile.name,dataUrl);applyAccount(u)}catch(err){toast('Saved on this device — '+err.message,'error')}}
      renderProfile();toast('Profile photo updated','success');
    }catch(err){toast(err.message||'Could not read that image','error')}
    finally{e.target.value=''}};
  if(acct.signedIn&&acct.role!=='admin'&&acct.referralCode)loadWalletPanel();
  $('#exportData').onclick=exportData;$('#clearData').onclick=confirmClear}
/* Camera photos are often 4000px wide and several megabytes. The server caps the
   stored image at 512 KB, so shrink to 320px square JPEG first — that is plenty for
   an avatar and keeps localStorage usable. */
function downscaleImage(file,max){
  return new Promise((resolve,reject)=>{
    const reader=new FileReader();
    reader.onerror=()=>reject(Error('Could not read that image'));
    reader.onload=()=>{
      const img=new Image();
      img.onerror=()=>reject(Error('That file is not a readable image'));
      img.onload=()=>{
        const side=Math.min(img.width,img.height);
        const c=document.createElement('canvas');
        c.width=c.height=Math.min(max,side);
        c.getContext('2d').drawImage(img,(img.width-side)/2,(img.height-side)/2,side,side,0,0,c.width,c.height);
        /* PNG keeps transparency for logos; JPEG is much smaller for photographs. */
        const isPhoto=/jpe?g/i.test(file.type)||!file.type;
        resolve(isPhoto?c.toDataURL('image/jpeg',0.86):c.toDataURL('image/png'));
      };
      img.src=String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}
/* ---------- referral earnings & wallet ----------
   People who invite others must be able to SEE what they earned and withdraw it once it
   clears the ₦1,000 minimum. The balance shown is the withdrawable one; anything an
   administrator is still reviewing is listed separately so it is never counted twice. */
const naira=n=>'₦'+Number(n||0).toLocaleString();
async function loadWalletPanel(){
  const box=$('#walletPanel');if(!box)return;
  if(!accountState.signedIn){box.innerHTML='<p style="color:var(--muted);font-size:13px">Sign in to see your referral earnings and withdraw them.</p>';return}
  try{
    const d=await window.KingdomPremium.wallet();
    const r=d.referral||{};
    const rows=(d.ledger||[]).slice(0,6).map(x=>`<div class="ledger-row"><span>${esc(x.description||x.type)}<small>${esc((x.date||'').slice(0,10))}</small></span><strong class="${Number(x.amount)>=0?'gain':'loss'}">${Number(x.amount)>=0?'+':'-'}${naira(Math.abs(x.amount))}</strong></div>`).join('');
    const wds=(d.withdrawals||[]).slice(0,4).map(w=>`<div class="ledger-row"><span>Withdrawal<small>${esc((w.requestedAt||'').slice(0,10))}</small></span><strong>${naira(w.amount)} · ${esc(w.status)}</strong></div>`).join('');
    const progress=Math.min(100,Math.round((r.balance/r.minWithdrawal)*100));
    box.innerHTML=`<div class="wallet-card"><div class="wallet-balance"><strong>${naira(r.balance)}</strong><small>available to withdraw</small></div><div class="home-stats" style="margin:14px 0"><div class="stat-card"><div><strong>${r.invited||0}</strong><small>people invited</small></div></div><div class="stat-card"><div><strong>${naira(r.totalEarned||0)}</strong><small>total earned</small></div></div><div class="stat-card"><div><strong>${naira(r.paidNaira||0)}</strong><small>paid out</small></div></div></div><div class="wallet-progress"><div class="wallet-bar"><span style="width:${progress}%"></span></div><small>${r.canWithdraw?'You can withdraw now.':'Earn '+naira(r.shortfall||0)+' more to reach the '+naira(r.minWithdrawal||1000)+' minimum.'}</small></div>${r.pendingNaira?'<p style="color:var(--muted);font-size:12px">'+naira(r.pendingNaira)+' is pending administrator review.</p>':''}<button class="primary-btn small-btn" id="withdrawNow" ${r.canWithdraw?'':'disabled'}>Withdraw earnings</button>${rows?'<div class="ledger">'+rows+wds+'</div>':'<p style="color:var(--muted);font-size:12px;margin-top:12px">No referral earnings yet. Share your link to get started.</p>'}</div>`;
    const w=$('#withdrawNow');if(w)w.onclick=()=>window.KingdomPremium?.open();
  }catch(e){box.innerHTML=`<p style="color:var(--muted);font-size:13px">${esc(e.message||'Could not load your wallet')}</p>`}
}
function openEditProfile(){modal(`<div class="modal-head"><div><h2>Edit profile</h2><p>Personalize your local experience.</p></div><button class="close-btn" data-close>×</button></div><div class="form-grid"><div class="field full"><label>Name</label><input id="profileName" value="${esc(state.profile.name)}"></div><div class="field"><label>Reading time</label><input type="time" id="profileTime" value="${state.profile.readingTime}"></div><div class="field"><label>Translation</label><select id="editTr">${translationOptions(state.profile.translation)}</select></div></div><div class="modal-actions"><button class="primary-btn" id="saveProfile">Save profile</button></div>`);$('#saveProfile').onclick=()=>{state.profile.name=$('#profileName').value.trim()||'Reader';state.profile.readingTime=$('#profileTime').value;state.profile.translation=$('#editTr').value;save();closeModal();renderProfile();toast('Profile updated','success')}}
function exportData(){const blob=new Blob([JSON.stringify({...state,exportedAt:new Date().toISOString(),app:'KINGDOM BIBLE v'+(window.KingdomPremium?.config?.()?.appVersion||APP_VERSION)},null,2)],{type:'application/json'}),a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=`kingdom-bible-data-${today()}.json`;a.click();URL.revokeObjectURL(a.href);toast('Personal data exported')}
function confirmClear(){modal(`<div class="modal-head"><div><h2>Clear this account’s data?</h2><p>This cannot be undone.</p></div><button class="close-btn" data-close>×</button></div><p>This clears this account’s bookmarks, notes, highlights, prayers, reading progress, study history, and settings from the current device and its cloud workspace. Other accounts are not affected; other devices will receive the cleared workspace when they next sync.</p><div class="modal-actions"><button class="secondary-btn" data-close>Cancel</button><button class="danger-btn" id="confirmClear">Clear everything</button></div>`);$('#confirmClear').onclick=()=>{try{localStorage.removeItem(activeStorageKey);localStorage.removeItem('kingdomPresentation')}catch{}state=cloneDefault();syncIdentity(accountState.signedIn?{name:accountState.name,email:accountState.email}:null);save();closeModal();navigate('home');toast('This account’s workspace cleared','success')}}

/* MEMORY, COMMANDS, PWA */
function openMemory(v){let step=0;const words=v.text.split(' ');const draw=()=>{const hidden=words.map((w,i)=>step===0?w:step===1&&i%4===0?'_____':step===2&&i%2===0?'_____':step>=3?'_____':w).join(' ');modal(`<div class="modal-head"><div><div class="eyebrow">MEMORY PRACTICE · STEP ${step+1} OF 4</div><h2>${esc(v.ref)}</h2></div><button class="close-btn" data-close>×</button></div><div class="selected-passage" style="font:21px/1.9 var(--scripture)">${esc(hidden)}</div><p style="color:var(--muted);font-size:12px">${['Read the verse aloud slowly.','Recall the missing words.','More words are now hidden.','Recite the entire verse from memory.'][step]}</p><div class="modal-actions"><button class="secondary-btn" id="memoryReveal">Reveal</button><button class="primary-btn" id="memoryNext">${step===3?'Finish':'Next step'}</button></div>`);$('#memoryReveal').onclick=()=>{$('.selected-passage').textContent=v.text};$('#memoryNext').onclick=()=>{if(step<3){step++;draw()}else{closeModal();toast('Practice complete — keep returning to the Word','success')}}};draw()}
function openManual(){modal(`<div class="modal-head"><div><div class="eyebrow">KINGDOM BIBLE · USER MANUAL</div><h2>Read, study, and present the Word</h2><p>A practical guide for the reader, ministry team, and presentation operator.</p></div><button class="close-btn" data-close>×</button></div><div class="manual-content">
  <section><h3>Navigation</h3><p>Use the sidebar on desktop or the bottom navigation on a phone. Home gives you today’s activity; Bible opens the reader; Study, Prayer, Devotional, Plans, Ministry, and Profile keep those tools one tap away. The top search button opens the command palette.</p><p><strong>Keyboard:</strong> press <kbd>Ctrl</kbd> + <kbd>K</kbd> (or <kbd>⌘ K</kbd> on Mac) for navigation, recent searches, and this manual. The quick-action <strong>+</strong> button is available on smaller screens.</p></section>
  <section><h3>Reading the Bible</h3><p>Open <strong>Bible</strong>, choose a book and chapter, then select KJV, ASV, WEB, BSB, DBY, YLT, or GNV. Use the chapter arrows to move through the canon. Reader settings control font, size, line spacing, and theme.</p><p>Select a verse to bookmark it, highlight it, add a note, share it, or use it to start a prayer. Your reading activity and personal notes save in this browser first, then sync to your signed-in account when online.</p></section>
  <section><h3>Search and Scripture references</h3><p>Search by words or phrases in <strong>Search</strong>. You can also type references such as <strong>John 3:16</strong>, <strong>Jn 3 16</strong>, <strong>1 John 2:5</strong>, a range, or a whole chapter. Select a result to open it in the reader. Recent searches are available from the <kbd>Ctrl</kbd> + <kbd>K</kbd> palette.</p></section>
  <section><h3>Ministry setup</h3><p>Open <strong>Ministry</strong> to set the church name, translation, display theme, and live service. Choose <strong>Change Scripture</strong> to send a verse, range, or chapter to the audience display. <strong>Open audience display</strong> opens a clean capture surface; <strong>Copy browser-source URL</strong> copies the coded display address.</p><p>For online phone control, open the Render ministry hub and start Ministry Mode there. For a same-Wi-Fi/offline service, run <code>npm start</code> on the ministry computer and open its LAN address. For microphone use, the page must be <code>https://</code> or localhost.</p></section>
  <section><h3>Voice Preacher Mode</h3><p>On the Ministry page, open Voice Preacher Mode in Chrome or Edge, allow the microphone, and tap the mic. It scans interim speech frames: a complete book, chapter, and verse can reach the display while you keep speaking. Untick instant send if an operator should approve each reference first.</p><p><strong>Mic troubleshooting:</strong> If the wrong mic is selected, open the browser site settings and choose the intended microphone, not a webcam or a disconnected headset. In Windows/macOS sound settings, select the real input or the correct Voicemeeter output, confirm the input meter moves, and close other apps holding the mic. In Voicemeeter, check the hardware input, routing bus, mute buttons, and sample rate; then reload the page and allow the microphone again.</p><p><strong>Secure page:</strong> microphone access requires <code>https://</code> or <code>http://localhost</code>. A plain <code>http://192.168.x.x</code> LAN address cannot use Voice Mode. The phone remote can still use the LAN address.</p></section>
  <section><h3>Phone remote and QR pairing</h3><p>Start a live session in Ministry. Scan the QR code shown in <strong>Connect a phone remote</strong>, or type the full phone link, then enter the 4–6 character service code. On Render, the phone can connect over Wi-Fi or mobile data; for a local hub, keep the phone and ministry computer on the same Wi-Fi. The remote can send Scripture, move to the next or previous verse, blank the display, and change the look.</p><p>If it will not connect, turn off guest-network client isolation and allow Node.js through the computer’s firewall on the displayed port. Do not use <code>localhost</code> on the phone: it means the phone itself.</p></section>
  <section><h3>Pro membership, referrals, and support</h3><p>Choose <strong>Try Pro free</strong> on Home or open Profile → <strong>View plans</strong>. Every new account starts with 30 days; the app warns you when seven days remain. Plans are monthly and payments are processed through Paystack. The referral code in your account can earn ₦100 for a verified signup and 10% of the referred user’s first successful subscription payment. Wallet withdrawals start at ₦1,000, are reviewed by the administrator, and target payment within three working days.</p><p>Use <strong>WhatsApp support</strong> for enquiries, billing, privacy, or refund questions. Holding the Kingdom Bible logo for 2.5 seconds opens the admin sign-in page; only the configured administrator credentials can enter.</p></section>
  <section><h3>vMix and OBS</h3><p>In Ministry, copy the <strong>browser-source URL</strong>. In vMix choose <strong>Add Input → Web Browser</strong>; in OBS add a <strong>Browser Source</strong>. Paste the URL, use 1920 × 1080, and keep the service code in the URL. Do not paste a localhost address into vMix or OBS when they run on another machine.</p><p>Use the Transparent theme for a keyed overlay. The presentation route has no controls and is designed for capture; keep the presenter control page private.</p></section>
</div>`,'manual-modal')}
function openCommand(){const items=[...NAV,...QUICK.filter(q=>!NAV.some(n=>n[0]===q[0])),['manual','ℹ','User Manual']];modal(`<input class="command-input" id="commandInput" placeholder="Search Scripture or go to a feature"/><div class="command-results" id="commandResults"><div class="command-group">NAVIGATE</div>${items.map(x=>x[0]==='manual'?`<button class="command-item" data-cmanual><span>${x[1]}</span><strong>${x[2]}</strong><small>Open</small></button>`:`<button class="command-item" data-croute="${x[0]}"><span>${x[1]}</span><strong>${x[2]}</strong><small>Open</small></button>`).join('')}<div class="command-group">RECENT SEARCHES</div>${state.history.slice(0,4).map(x=>`<button class="command-item" data-csearch="${esc(x)}"><span>⌕</span><strong>${esc(x)}</strong><small>Search</small></button>`).join('')}</div>`,'command-modal');const input=$('#commandInput');input.oninput=()=>{const q=input.value.toLowerCase();$$('.command-item').forEach(x=>x.hidden=!x.textContent.toLowerCase().includes(q))};$$('[data-croute]').forEach(b=>b.onclick=()=>navigate(b.dataset.croute));$$('[data-cmanual]').forEach(b=>b.onclick=openManual);$$('[data-csearch]').forEach(b=>b.onclick=()=>{searchState.query=b.dataset.csearch;navigate('search');setTimeout(()=>performSearch(b.dataset.csearch),50)});input.onkeydown=e=>{if(e.key==='Enter'&&input.value.trim()){searchState.query=input.value.trim();navigate('search');setTimeout(()=>performSearch(input.value.trim()),50)}}}
function openQuick(){if($('.quick-menu')){closeModal();return}modal(`<div class="eyebrow" style="padding:8px">QUICK ACTIONS</div>${[['search','⌕','Search Bible'],['quiz','✧','Daily Bible Quiz'],['prayer','♧','Start prayer'],['bible','✏','Add Scripture note'],['study','✦','Start study'],['ministry','▣','Start presentation']].map(x=>`<button data-route="${x[0]}"><span>${x[1]}</span>${x[2]}</button>`).join('')}`,'quick-menu')}
function cycleTheme(){const a=['dark','light','sepia','amoled'],i=a.indexOf(state.profile.theme);state.profile.theme=a[(i+1)%a.length];save();toast(`${state.profile.theme[0].toUpperCase()+state.profile.theme.slice(1)} theme`)}
async function shareText(text){/* Every share carries the reader's referral link so inviting someone always credits the inviter. */const body=text+'\n\nRead with me on KINGDOM BIBLE:\n'+(window.KingdomPremium?.referralLink?.()||location.origin+'/');if(navigator.share)try{await navigator.share({title:'KINGDOM BIBLE',text:body,url:window.KingdomPremium?.referralLink?.()||location.origin+'/'});closeModal();return}catch{}try{await navigator.clipboard.writeText(body);toast('Copied — your referral link is attached','success')}catch{toast('Copy failed','error')}closeModal()}
/* ---------- devotional share sheet: full text + multi-page logo card ----------
   Text shares carry the WHOLE devotional (every teaching paragraph, Reflect,
   Prayer, Action point) in one message. The 1080×1350 image card cannot hold the
   full teaching on one page, so it is laid out and split into 3-4 pages; every
   page carries the logo, a PAGE x / N counter and the referral footer. */
function devShareStrings(DV,track){
  const url=window.KingdomPremium?.referralLink?.()||location.origin+'/';
  const short=`${DV.title}\n"${DV.verse}" — ${DV.scripture}\n\n${DV.action}`;
  const parts=[DV.title,`"${DV.verse}" — ${DV.scripture}`];
  if(DV.question)parts.push(`Today's question: ${DV.question}`);
  (DV.message||[]).forEach(p=>parts.push(p));
  parts.push(`Reflect\n${DV.reflection}`);
  parts.push(`Prayer\n${DV.prayer}`);
  parts.push(`Action point\n${DV.action}`);
  parts.push(`Read with me on KINGDOM BIBLE (${track==='youth'?'Youth':'Adult'} track):\n${url}`);
  return{url,short,body:parts.join('\n\n')};
}
function devWrapLines(g,text,font,maxW){
  g.font=font;
  const words=String(text).split(/\s+/);let line='',lines=[];
  for(const w of words){const t=line?line+' '+w:w;if(g.measureText(t).width>maxW&&line){lines.push(line);line=w}else line=t}
  if(line)lines.push(line);
  return lines.length?lines:[''];
}
function devCardImage(src){return new Promise(res=>{const img=new Image();img.onload=()=>res(img);img.onerror=()=>res(null);img.src=src+(src.includes('?')?'&':'?')+'cb='+Date.now()})}
/* The full teaching does not fit one 1080×1350 page — lay it out once, paginate
   into as many pages as the text needs (3-4 in practice), then paint each page. */
function devCardFlow(DV,s){
  s=s||1;const F=[],r=n=>Math.round(n*s);
  const tx=(text,size,o)=>{o=o||{};F.push({kind:'text',text,font:(o.bold?'bold ':'')+(o.italic?'italic ':'')+r(size)+'px Georgia, serif',color:o.color||'rgba(255,255,255,.86)',lh:r(o.lh||size+14),space:r(o.space||0),keep:!!o.keep})};
  tx(DV.title,66,{bold:true,color:'#ffffff',lh:80});
  tx('"'+DV.verse+'"',40,{italic:true,color:'rgba(255,255,255,.92)',lh:54,space:36});
  tx('— '+DV.scripture,32,{bold:true,color:'#f4d68a',lh:44,space:14});
  if(DV.question){tx("TODAY'S QUESTION",28,{bold:true,color:'rgba(255,255,255,.66)',lh:40,space:36,keep:true});tx(DV.question,34,{color:'#ffffff',lh:46,space:8})}
  (DV.message||[]).forEach(p=>tx(p,34,{lh:48,space:32}));
  tx('Reflect',44,{bold:true,color:'#f4d68a',lh:56,space:44,keep:true});
  tx(DV.reflection,34,{lh:46,space:8});
  tx('Prayer',44,{bold:true,color:'#f4d68a',lh:56,space:44,keep:true});
  tx(DV.prayer,34,{lh:46,space:8});
  F.push({kind:'box',text:DV.action,font:'bold '+r(26)+'px Georgia, serif',textFont:r(32)+'px Georgia, serif',lh:r(44),space:r(44),pad:r(26),labelH:r(36)});
  return F;
}
function devCardLayout(g,flow){
  for(const b of flow){
    if(b.kind==='box'){b.lines=devWrapLines(g,b.text,b.textFont,888);b.h=b.pad*2+b.labelH+b.lines.length*b.lh}
    else b.lines=devWrapLines(g,b.text,b.font,912);
  }
  const pages=[];const BOTTOM=1190;let page={top:380,items:[]},y=380;
  const newPage=()=>{pages.push(page);page={top:300,items:[]};y=300};
  for(let bi=0;bi<flow.length;bi++){
    const b=flow[bi],next=flow[bi+1];
    let sp=y>page.top?b.space:0;
    if(b.kind==='box'){
      if(y+sp+b.h>BOTTOM&&page.items.length){newPage();sp=0}
      y+=sp;page.items.push({b,box:true,y});y+=b.h;continue;
    }
    /* heading stays with the line beneath it; long blocks need 2 lines of room */
    if(b.keep&&next&&y+sp+b.lh+(next.kind==='box'?next.h:next.lh)>BOTTOM&&page.items.length){newPage();sp=0}
    if(!b.keep&&b.lines.length>=3&&y+sp+2*b.lh>BOTTOM&&page.items.length){newPage();sp=0}
    y+=sp;
    for(let i=0;i<b.lines.length;i++){
      if(y+b.lh>BOTTOM&&page.items.length)newPage();
      page.items.push({b,i,y});y+=b.lh;
    }
  }
  pages.push(page);
  return pages;
}
function devPaintPage(g,pages,idx,logo,track,total){
  const bg=g.createLinearGradient(0,0,1080,1350);bg.addColorStop(0,'#0a1128');bg.addColorStop(.6,'#12204a');bg.addColorStop(1,'#1b2a56');
  g.fillStyle=bg;g.fillRect(0,0,1080,1350);
  g.strokeStyle='rgba(244,214,138,.5)';g.lineWidth=4;g.strokeRect(36,36,1008,1278);
  g.textAlign='left';
  if(idx===0){
    if(logo){try{g.drawImage(logo,84,84,150,150)}catch(e){}}
    g.fillStyle='#f4d68a';g.font='bold 40px Georgia, serif';g.fillText('KINGDOM BIBLE',266,150);
    g.fillStyle='rgba(255,255,255,.72)';g.font='26px Georgia, serif';
    g.fillText(`DAILY DEVOTIONAL · ${track==='youth'?'YOUTH':'ADULT'} TRACK`,266,192);
    g.fillStyle='#f4d68a';g.fillRect(84,286,180,5);
    if(total>1){g.fillStyle='rgba(244,214,138,.9)';g.font='bold 26px Georgia, serif';g.textAlign='right';g.fillText(`PAGE 1 / ${total}`,996,150);g.textAlign='left'}
  }else{
    g.fillStyle='#f4d68a';g.font='bold 36px Georgia, serif';g.fillText('KINGDOM BIBLE',84,124);
    g.fillStyle='rgba(255,255,255,.72)';g.font='26px Georgia, serif';g.fillText('DAILY DEVOTIONAL · CONTINUED',84,168);
    g.fillStyle='rgba(244,214,138,.9)';g.font='bold 26px Georgia, serif';g.textAlign='right';g.fillText(`PAGE ${idx+1} / ${total}`,996,124);g.textAlign='left';
    g.fillStyle='#f4d68a';g.fillRect(84,224,180,5);
  }
  for(const it of pages[idx].items){
    const b=it.b;
    if(it.box){
      g.fillStyle='rgba(244,214,138,.16)';g.fillRect(64,it.y,952,b.h);
      g.strokeStyle='rgba(244,214,138,.55)';g.lineWidth=2;g.strokeRect(64,it.y,952,b.h);
      g.fillStyle='#f4d68a';g.font=b.font;g.fillText("TODAY'S STEP",96,it.y+b.pad+Math.round(b.labelH*.75));
      g.fillStyle='#ffffff';g.font=b.textFont;
      b.lines.forEach((l,i)=>g.fillText(l,96,it.y+b.pad+b.labelH+i*b.lh+Math.round(b.lh*.75)));
    }else{g.font=b.font;g.fillStyle=b.color;g.fillText(b.lines[it.i],84,it.y+Math.round(b.lh*.75))}
  }
  g.fillStyle='rgba(255,255,255,.55)';g.font='24px Georgia, serif';
  g.fillText(fmtDate(new Date()),84,1268);
  g.textAlign='right';g.fillText('Read with me on KINGDOM BIBLE',996,1268);g.textAlign='left';
}
async function devShareCardBlobs(DV,track){
  const logo=await devCardImage('assets/logo.png');
  const m=document.createElement('canvas');m.width=1080;m.height=1350;
  const g=m.getContext('2d');
  let pages=devCardLayout(g,devCardFlow(DV,1));
  if(pages.length>4)pages=devCardLayout(g,devCardFlow(DV,.85)); /* safety: never exceed 4 pages */
  const blobs=[];
  for(let i=0;i<pages.length;i++){
    const c=document.createElement('canvas');c.width=1080;c.height=1350;
    devPaintPage(c.getContext('2d'),pages,i,logo,track,pages.length);
    blobs.push(await new Promise(res=>c.toBlob(res,'image/png')));
  }
  return blobs;
}
async function shareDevCard(DV,track){
  try{
    const blobs=await devShareCardBlobs(DV,track);if(!blobs.length)throw new Error('no blob');
    const n=blobs.length;
    const files=blobs.map((b,i)=>new File([b],`kingdom-devotional-${i+1}-of-${n}.png`,{type:'image/png'}));
    let shared=false;
    if(navigator.share){
      try{
        await navigator.share({files,title:'KINGDOM BIBLE',text:`${DV.title} — full daily devotional card (${n} page${n>1?'s':''})`});
        shared=true;
      }catch(e){
        if(e&&e.name==='AbortError')throw e;
        try{
          await navigator.share({files,title:'KINGDOM BIBLE',text:`${DV.title} — full daily devotional card (${n} page${n>1?'s':''})`});
          shared=true;
        }catch(e2){
          if(e2&&e2.name!=='AbortError')throw e2;
        }
      }
    }
    if(shared)return;
    /* Fallback: save every page so no part of the message is lost. */
    blobs.forEach((b,i)=>setTimeout(()=>{
      const a=document.createElement('a');a.href=URL.createObjectURL(b);a.download=`kingdom-devotional-${i+1}-of-${n}.png`;
      document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),4000);
    },i*700));
    toast(n>1?`Saved ${n} cards — share them in order (page 1 of ${n} first)`:'Card saved — share it from your gallery','success');
  }catch(err){if(err&&err.name!=='AbortError')toast('Could not build the card','error')}
}
function openDevShareSheet(DV,track){
  const{url,short,body}=devShareStrings(DV,track);
  modal(`<div class="modal-head"><div><div class="eyebrow">SHARE · ${track==='youth'?'YOUTH':'ADULT'} TRACK</div><h2>${esc(DV.title)}</h2></div><button class="close-btn" data-close>×</button></div>
  <div style="display:grid;gap:10px;margin-top:14px"><button class="primary-btn" id="shareCardBtn">🖼 Share full card (all pages)</button><button class="secondary-btn" id="shareTextBtn">↗ Share full devotional text</button><button class="secondary-btn" id="copyDevBtn">⧉ Copy full text + link</button></div>
  <div class="eyebrow" style="margin-top:18px">SHARE TO</div>
  <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin-top:8px"><button class="secondary-btn" data-share="wa">WhatsApp</button><button class="secondary-btn" data-share="fb">Facebook</button><button class="secondary-btn" data-share="x">X / Twitter</button><button class="secondary-btn" data-share="tg">Telegram</button><button class="secondary-btn" data-share="li">LinkedIn</button><button class="secondary-btn" data-share="mail">Email</button></div>
  <p style="color:var(--muted);font-size:12px;margin-top:14px">Copy, WhatsApp, Telegram and Email carry the full devotional; X and Facebook show a short preview (platform limits). Every share carries your personal referral link, so new readers are credited to you.</p>`);
  $('#shareCardBtn').onclick=()=>shareDevCard(DV,track);
  $('#shareTextBtn').onclick=async()=>{
    if(navigator.share)try{await navigator.share({title:'KINGDOM BIBLE',text:body,url});closeModal();return}catch(e){if(e&&e.name==='AbortError')return}
    try{await navigator.clipboard.writeText(body);toast('Copied — referral link attached','success')}catch{toast('Copy failed','error')}
  };
  $('#copyDevBtn').onclick=async()=>{try{await navigator.clipboard.writeText(body);toast('Copied — referral link attached','success')}catch{toast('Copy failed','error')}};
  $$('[data-share]').forEach(b=>b.onclick=()=>{
    const k=b.dataset.share;let u='';
    if(k==='wa')u='https://wa.me/?text='+encodeURIComponent(body);
    else if(k==='fb')u='https://www.facebook.com/sharer/sharer.php?u='+encodeURIComponent(url)+'&quote='+encodeURIComponent(short);
    else if(k==='x')u='https://twitter.com/intent/tweet?text='+encodeURIComponent(short+'\n'+url);
    else if(k==='tg')u='https://t.me/share/url?url='+encodeURIComponent(url)+'&text='+encodeURIComponent(body);
    else if(k==='li')u='https://www.linkedin.com/sharing/share-offsite/?url='+encodeURIComponent(url);
    else if(k==='mail')u='mailto:?subject='+encodeURIComponent('Daily Devotional — '+DV.title)+'&body='+encodeURIComponent(body);
    if(k==='mail')location.href=u;else window.open(u,'_blank','noopener');
  });
}
/* ---------- app update notification ----------
   A new release only reaches the reader once the service worker swaps. Without this the
   ministry laptop can keep serving a cached shell for weeks, and the symptom is simply
   "the new features are not showing". We surface the pending worker as a dismissible
   banner and reload exactly once when it takes control. */
let updateWorker=null;
function showUpdateBanner(){
  if($('#updateBanner'))return;
  const bar=document.createElement('div');
  bar.id='updateBanner';bar.className='update-banner';
  bar.innerHTML=`<span>✨ A new version of KINGDOM BIBLE is ready.</span><button class="primary-btn small-btn" id="applyUpdate">Update now</button><button class="icon-btn" id="dismissUpdate" aria-label="Dismiss">×</button>`;
  document.body.append(bar);
  bar.querySelector('#applyUpdate').onclick=()=>{
    bar.remove();
    /* Tell the waiting worker to activate now, then let controllerchange reload. */
    if(updateWorker)updateWorker.postMessage({type:'SKIP_WAITING'});
    else location.reload();
  };
  bar.querySelector('#dismissUpdate').onclick=()=>bar.remove();
}
function registerPWA(){
  if('serviceWorker'in navigator){
    navigator.serviceWorker.register('/sw.js').then(reg=>{
      /* `updatefound` only tells us a new worker is downloading; the banner belongs on
         `installed`, and only when a worker is already in control (otherwise this is the
         very first install, which needs no announcement). */
      reg.addEventListener('updatefound',()=>{
        const w=reg.installing;if(!w)return;
        updateWorker=w;
        w.addEventListener('statechange',()=>{
          if(w.state==='installed'&&navigator.serviceWorker.controller)showUpdateBanner();
        });
      });
    }).catch(console.warn);
    /* Fires after the new worker activates and takes over the page. */
    let reloaded=false;
    navigator.serviceWorker.addEventListener('controllerchange',()=>{
      if(reloaded)return;reloaded=true;location.reload();
    });
  }
}
function preparePwaInstall(){
  if(!pwaInstaller&&window.KingdomPwaInstall)pwaInstaller=window.KingdomPwaInstall.create(window);
  if(pwaInstaller)pwaInstaller.start(updateInstallControls);
  const side=$('#installBtn');if(side)side.onclick=installApp;
  updateInstallControls();
}
function updateInstallControls(){
  const state=pwaInstaller?pwaInstaller.state():{installed:false,canPrompt:false};
  const side=$('#installBtn');if(side)side.hidden=state.installed||!state.canPrompt;
  const row=$('#profileInstallRow');if(row)row.hidden=state.installed;
  const profile=$('#profileInstall');
  if(profile){
    profile.textContent=state.canPrompt?'Install app':'How to install';
    profile.setAttribute('aria-label',state.canPrompt?'Install KINGDOM BIBLE now':'Show steps to add KINGDOM BIBLE to your home screen');
  }
}
function installHelpInstructions(){
  const ua=navigator.userAgent||'';
  const ios=/iPhone|iPad|iPod/i.test(ua)||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1);
  const android=/Android/i.test(ua);
  const inApp=/;\s*wv\)|FBAN|FBAV|Instagram|Line\/|WhatsApp|Twitter|Telegram|MicroMessenger|Snapchat|TikTok/i.test(ua);
  if(ios){
    if(inApp)return'This page is open inside another app. Use its menu to open this page in Safari, then tap Share and choose “Add to Home Screen.” No separate download is needed.';
    return'In your browser, tap Share and choose “Add to Home Screen.” If that option is unavailable, open this page in Safari and use Share → “Add to Home Screen.” No separate download is needed.';
  }
  if(android&&inApp)return'This page is open inside another app. Use its menu to open it in your device’s browser, then choose “Install app” or “Add to Home Screen” from that browser’s menu. No separate download is needed.';
  if(android)return'Open the menu in the browser you are using and choose “Install app” or “Add to Home Screen.” This adds KINGDOM BIBLE from this page; no separate download is needed.';
  if(inApp)return'This page is open inside another app. Use its menu to open it in your device’s browser, then choose “Install app” or “Add to Home Screen” there. No separate download is needed.';
  return'Open this browser’s menu or Share option and choose “Install app” or “Add to Home Screen.” The exact wording varies by browser; no separate download is needed.';
}
function showInstallHelp(){
  modal(`<div class="modal-head"><div><h2>Install KINGDOM BIBLE</h2><p>Add it to your device from this page</p></div><button class="close-btn" data-close aria-label="Close">×</button></div><p>${esc(installHelpInstructions())}</p><div class="modal-actions"><button class="primary-btn" data-close>Got it</button></div>`);
}
async function installApp(){
  if(pwaInstaller&&pwaInstaller.isInstalled()){
    updateInstallControls();toast('KINGDOM BIBLE is already installed on this device.');return;
  }
  const result=pwaInstaller?await pwaInstaller.prompt():{outcome:'unavailable'};
  if(result.outcome==='accepted'){
    updateInstallControls();toast('KINGDOM BIBLE was added to your device.','success');return;
  }
  if(result.outcome==='installed'){
    updateInstallControls();toast('KINGDOM BIBLE is already installed on this device.');return;
  }
  if(result.outcome==='dismissed')return;
  showInstallHelp();
}
function networkStatus(){const draw=()=>$('#offlineBar').hidden=navigator.onLine;addEventListener('online',draw);addEventListener('offline',draw);draw()}
init();
