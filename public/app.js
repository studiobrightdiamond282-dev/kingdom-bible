/* KINGDOM BIBLE — Local-first application shell */
'use strict';
const $=(s,r=document)=>r.querySelector(s), $$=(s,r=document)=>[...r.querySelectorAll(s)];
const esc=s=>String(s??'').replace(/[&<>'"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;',"'":'&#39;','"':'&quot;'}[c]));
const clamp=(n,a,b)=>Math.max(a,Math.min(b,n));
const dateKey=(d=new Date())=>{const x=d instanceof Date?d:new Date(d);return `${x.getFullYear()}-${String(x.getMonth()+1).padStart(2,'0')}-${String(x.getDate()).padStart(2,'0')}`};
const today=()=>dateKey(new Date());
const fmtDate=d=>new Intl.DateTimeFormat('en',{weekday:'long',month:'long',day:'numeric'}).format(d||new Date());
const LS='kingdomBible.v1';
const APP_VERSION='1.3.1';
const DEFAULT={profile:{name:'',translation:'kjv',theme:'dark',font:'serif',fontSize:20,lineHeight:1.9,readingTime:'06:30',notifications:false,avatar:'',devotionalTrack:'adult',voice:'device'},reader:{book:44,chapter:8,translation:'kjv',lastVerse:1},bookmarks:{},highlights:{},notes:{},prayers:[],planProgress:{},history:[],favorites:{},aiHistory:[],readingDays:[],chaptersRead:[],installed:false,devotionalDone:[],onboarded:true,ministry:{theme:'royal',church:'KINGDOM BIBLE',speaker:'',sermon:'',current:null,preview:null,hold:false,queue:[],history:[],slides:[]}};
let state=loadState(),books=[],bookCache=new Map(),bookPending=new Map(),xrefCache=new Map(),route='home',selectedVerse=null,pwaInstaller=null,searchWorker=null,searchState={query:'',results:[],total:0,status:''};
/* A fallback is required for older Android System WebView builds that do not
   implement structuredClone. DEFAULT contains only JSON-safe data. */
function cloneDefault(){return typeof structuredClone==='function'?structuredClone(DEFAULT):JSON.parse(JSON.stringify(DEFAULT))}
function loadState(){try{return deepMerge(cloneDefault(),JSON.parse(localStorage.getItem(LS)||'{}'))}catch{return cloneDefault()}}
function deepMerge(a,b){for(const k in b){if(b[k]&&typeof b[k]==='object'&&!Array.isArray(b[k])&&a[k]&&typeof a[k]==='object'&&!Array.isArray(a[k]))deepMerge(a[k],b[k]);else a[k]=b[k]}return a}
function save(){localStorage.setItem(LS,JSON.stringify(state)); updateProfileBits()}
/* Persist without touching the DOM. Voice Mode calls save() several times a
   minute, and updateProfileBits() walks the page each time — a main-thread stall
   in the middle of a service. Nothing visible depends on it. */
function saveQuiet(){try{localStorage.setItem(LS,JSON.stringify(state))}catch{}}
function avatarMarkup(){const n=displayName(),i=esc(n[0]?.toUpperCase()||'R');const src=accountState.avatar||state.profile.avatar;return src?`<img src="${esc(src)}" alt="${esc(n)} profile photo">`:i}
function updateProfileBits(){const n=displayName();$$('#sideName').forEach(x=>x.textContent=n);$$('.avatar').forEach(x=>x.innerHTML=avatarMarkup());document.documentElement.dataset.theme=state.profile.theme;document.documentElement.style.setProperty('--reader-size',state.profile.fontSize+'px');document.documentElement.style.setProperty('--reader-line',state.profile.lineHeight)}
/* The greeting must belong to whoever is signed in, never to whoever built the app.
   A stale name in localStorage would also leak to the next visitor on a shared
   device, so the display name is always re-derived from the signed-in account. */
function displayName(){const n=String(state.profile.name||'').trim();return n||'Reader'}
function syncIdentity(u){if(!u)return;const raw=String(u.name||'').trim()||String(u.email||'').split('@')[0].trim();if(raw&&raw!==state.profile.name){state.profile.name=raw;save()}}
/* ---- account gate ---- */
let accountState={signedIn:false,status:'unknown',daysRemaining:0,plan:'none'};
/* Repaint identity and the trial banner from the account itself.
   It used to re-assign KingdomPremium.onAuth here, which silently REPLACED the
   handler bindGlobal() installs. After that swap, onAuth was a stub that only
   repainted the banner: the sign-in gate never closed on a fresh signup, and a
   sign-out repainted nothing at all. The shell owns onAuth; this only updates
   state and repaints. */
function applyAccount(u){if(u===undefined)return false;window.__kbAccountRevision=(Number(window.__kbAccountRevision)||0)+1;accountState=u?{signedIn:true,status:u.status,daysRemaining:u.daysRemaining||0,plan:u.plan,role:u.role,name:u.name,email:u.email,avatar:u.avatar||'',referralCode:u.referralCode}:{signedIn:false,status:'signed_out',daysRemaining:0,plan:'none'};syncIdentity(u);return true}
/* After a successful sign-in the gate must be torn down explicitly: it hid the
   navigation and set body.gate-open, so simply re-rendering the page left the reader
   staring at the welcome screen with no way to move. */
function clearSignInGate(){document.body.classList.remove('gate-open','auth-checking','auth-unavailable');$$('#desktopNav,#mobileNav,.side-footer').forEach(x=>{if(x)x.style.display=''});const main=$('#main');main?.removeAttribute('aria-busy');const gate=$('.signin-gate');if(gate)gate.remove()}
function freeOnly(){return accountState.status==='expired'||accountState.status==='signed_out'}
/* Returning readers stay on a neutral loading screen while the server confirms
   their session. This keeps a transient sign-in gate from appearing on every reload
   without exposing reader routes or content before verification completes. */
function showAuthChecking(){
  document.body.classList.remove('gate-open','auth-unavailable');
  document.body.classList.add('auth-checking');
  $$('#desktopNav,#mobileNav,.side-footer').forEach(x=>{if(x)x.style.display='none'});
  const main=$('#main');
  if(!main)return;
  main.setAttribute('aria-busy','true');
  let loading=main.querySelector('.loading-screen');
  if(!loading){
    main.innerHTML='<div class="loading-screen"><img src="/assets/logo.png" alt=""><span></span><p>Checking your account…</p></div>';
    loading=main.querySelector('.loading-screen');
  }
  if(loading){
    loading.setAttribute('role','status');
    loading.setAttribute('aria-live','polite');
    const status=loading.querySelector('p');
    if(status)status.textContent='Checking your account…';
  }
}
/* Signed-out visitors must not see any reader content or navigate behind a banner.
   The gate appears only after the account service confirms there is no session. */
function showSignInGate(){
  if(accountState.signedIn){clearSignInGate();return}
  document.body.classList.remove('auth-checking','auth-unavailable');
  const main=$('#main');main?.removeAttribute('aria-busy');
  document.body.classList.add('gate-open');
  $$('#desktopNav,#mobileNav,.side-footer').forEach(x=>{if(x)x.style.display='none'});
  route='home';
  $('#main').innerHTML=`<section class="signin-gate" aria-labelledby="signinTitle">
    <img class="gate-logo" src="/assets/logo.png" alt="" width="104" height="104">
    <div class="eyebrow">WELCOME TO KINGDOM BIBLE</div>
    <h1 id="signinTitle">Sign in to continue</h1>
    <p class="lead">Create an account or sign in before opening the Bible, study tools, prayer journal, and Ministry Mode.</p>
    <div class="gate-actions">
      <button class="primary-btn" type="button" data-open-auth="register">Create a free account</button>
      <button class="secondary-btn" type="button" data-open-auth="login">I already have an account</button>
    </div>
    <p class="gate-note">New accounts receive a 30-day free trial. Notes and reading progress stay in this browser; they are not synced to your account.</p>
  </section>`;
}
/* An unreachable account API is not proof that the reader signed out. Keep private
   content locked, but don't ask for credentials until /api/auth/me confirms that
   this browser has no live session. */
function showAuthUnavailable(){
  document.body.classList.remove('gate-open','auth-checking');
  document.body.classList.add('auth-unavailable');
  $$('#desktopNav,#mobileNav,.side-footer').forEach(x=>{if(x)x.style.display='none'});
  const main=$('#main');
  if(!main)return;
  main.removeAttribute('aria-busy');
  route='home';
  main.innerHTML=`<section class="signin-gate auth-unavailable-card" role="status" aria-labelledby="authUnavailableTitle">
    <div class="eyebrow">ACCOUNT CONNECTION</div>
    <h1 id="authUnavailableTitle">Your session hasn't been signed out</h1>
    <p class="lead">We couldn't reach the account service to verify your session. Check your connection and try again; you won't need to sign in again unless the server confirms you're signed out.</p>
    <div class="gate-actions"><button class="primary-btn" id="retryAuthConnection" type="button">Retry connection</button></div>
  </section>`;
  const retry=$('#retryAuthConnection');
  if(retry)retry.onclick=()=>window.location.reload();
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
const NAV=[['home','⌂','Home'],['bible','▤','Bible'],['study','✦','Study'],['search','⌕','Search'],['prayer','♧','Prayer'],['devotional','☼','Devotional'],['plans','◫','Plans'],['ministry','▣','Ministry'],['profile','○','Profile']];
const QUICK=[['bible','▤','Read Bible'],['search','⌕','Search'],['study','✦','Study'],['prayer','♧','Pray'],['bible','◉','Listen'],['plans','◇','Memorize'],['study','✏','Sermon'],['ministry','▣','Present']];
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
/* A page-load /me check can be in flight while the reader completes Google
   sign-in. Ignore its older answer rather than reverting a newly signed-in state. */
async function resolveInitialAccount(){
  const revision=Number(window.__kbAccountRevision)||0;
  const u=await window.KingdomPremium?.load?.();
  if(revision!==(Number(window.__kbAccountRevision)||0)||u===undefined)return false;
  return applyAccount(u);
}
async function init(){
  /* Install the verified-auth callback before optional profile/PWA setup. A
     failure in an ancillary startup helper must not leave a successful login
     without a shell handoff; afterAuth can then use the server session on reload. */
  bindGlobal();
  updateProfileBits();
  /* Capture install prompts early, but keep the reader locked until the server
     confirms an account session. The audience-only /present capture route remains
     public so a presenter can share a projection with a room. */
  preparePwaInstall();
  renderNav();
  if(presenting()){if(typeof window!=='undefined')window.KingdomAnalytics?.trackPage('presentation');renderPresentation();return}
  showAuthChecking();
  registerPWA();networkStatus();
  /* Verify before fetching/rendering any reader route. Until the result arrives,
     show only the neutral loading state; only a confirmed signed-out response may
     open the sign-in gate. A network/service failure is not evidence of logout. */
  let accountVerified=false;
  try{accountVerified=await resolveInitialAccount()}catch{}
  /* A second attempt recovers from a transient/cold-start failure without ever
     flashing the reader behind the gate. It is skipped after a confirmed response
     or successful sign-in and guarded against stale-response races. */
  if(!accountVerified&&!accountState.signedIn){try{accountVerified=await resolveInitialAccount()}catch{}}
  const params=new URLSearchParams(location.search),adminIntent=params.get('admin')==='1',authIntent=consumeAuthIntent();
  if(!accountState.signedIn){
    if(!accountVerified&&accountState.status==='unknown'){
      showAuthUnavailable();paintTrialBanner();return;
    }
    showSignInGate();paintTrialBanner();
    if(adminIntent)window.KingdomPremium?.openAuth?.('login');
    else if(authIntent)window.KingdomPremium?.openAuth?.(authIntent);
    return;
  }
  clearSignInGate();paintTrialBanner();
  try{books=(await (await fetch('/data/books.json')).json()).books}catch(e){$('#main').innerHTML=`<div class="empty-state"><h3>Unable to load Bible library</h3><p>${esc(e.message)}</p></div>`;return}
  const hash=location.hash.slice(1),valid=NAV.some(n=>n[0]===hash.split('/')[0]);navigate(valid?hash:'home',false);
  const openUpgrade=consumeUpgradeIntent();
  if(adminIntent){if(accountState.role==='admin')location.replace('/admin');else window.KingdomPremium?.openAuth?.('login')}
  else if(authIntent)window.KingdomPremium?.openAuth?.(authIntent);
  else if(openUpgrade)window.KingdomPremium?.open?.();
}
function renderNav(){
  $('#desktopNav').innerHTML=NAV.map((n,i)=>`${i===7?'<div class="nav-sep">MINISTRY & ACCOUNT</div>':''}<button class="nav-btn" data-route="${n[0]}"><span class="nav-icon">${n[1]}</span>${n[2]}</button>`).join('');
  const mob=NAV.filter(n=>['home','bible','devotional','prayer','profile'].includes(n[0]));
  $('#mobileNav').innerHTML=mob.map(n=>`<button class="nav-btn" data-route="${n[0]}"><span class="nav-icon">${n[1]}</span>${n[2]}</button>`).join('');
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
  window.KingdomPremium&&(window.KingdomPremium.onAuth=u=>{
    /* Signing out immediately returns to the blocking sign-in screen; no reader
       route remains available until a server-confirmed session is restored. */
    if(!u){applyAccount(null);updateProfileBits();paintTrialBanner();bindNotifications();showSignInGate();
      if(new URLSearchParams(location.search).get('admin')==='1')window.KingdomPremium?.openAuth?.('login');
      return}
    applyAccount(u);clearSignInGate();updateProfileBits();paintTrialBanner();bindNotifications();
    const adminLogin=new URLSearchParams(location.search).get('admin')==='1';
    if(adminLogin&&u.role==='admin'){location.replace('/admin');return}
    if(adminLogin&&u.role!=='admin')toast('This account does not have administrator access','error');
    /* A fresh sign-in belongs on Home. Landing on the plan screen made finishing
       the free trial feel like being trapped on a paywall. */
    navigate('home',true);
  });
  window.KingdomPremium&&(window.KingdomPremium.onPasswordReset=msg=>{toast(msg||'Password updated — sign in with your new password','success');window.KingdomPremium.openAuth('login')});
  $('#commandBtn').onclick=openCommand;$('#quickBtn').onclick=openQuick;$('#themeBtn').onclick=cycleTheme;$('#backBtn')&&($('#backBtn').onclick=goBack);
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
    if(!accountState.signedIn)return;
    if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='k'){e.preventDefault();openCommand();return}
    if(e.ctrlKey||e.metaKey||e.altKey)return;
    const t=e.target;
    /* Backspace is the delete key the moment a caret is in a field — never
       steal it, or typing would navigate away mid-sentence. */
    if(t&&(/input|textarea|select/i.test(t.tagName)||t.isContentEditable))return;
    if(e.key==='Backspace'){e.preventDefault();goBack();return}
    if(e.key.toLowerCase()==='b')navigate('bible');
    if(e.key.toLowerCase()==='s')navigate('search');
    if(e.key.toLowerCase()==='p')navigate('ministry');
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
function navigate(to,push=true){if(!accountState.signedIn){showSignInGate();return}route=to.split('/')[0]||'home';if(typeof window!=='undefined')window.KingdomAnalytics?.trackPage(route);if(push)history.pushState({depth:backDepth()+1},'','#'+to);$$('.nav-btn').forEach(b=>b.classList.toggle('active',b.dataset.route===route));const info=NAV.find(n=>n[0]===route)||NAV[0];$('#pageTitle').textContent=info[2];$('#pageEyebrow').textContent=route==='ministry'?'MINISTRY MODE':'KINGDOM BIBLE';closeModal();renderRoute(to);scrollTo(0,0);paintBackBtn()}
function renderRoute(full){const m=$('#main');m.innerHTML='<div class="loading-screen"><span></span><p>Opening…</p></div>';const renderers={home:renderHome,bible:renderBible,search:renderSearch,study:renderStudy,prayer:renderPrayer,devotional:renderDevotional,plans:renderPlans,ministry:renderMinistry,profile:renderProfile};Promise.resolve(renderers[route]?.(full)).catch(e=>{console.error(e);m.innerHTML=`<div class="empty-state"><div class="empty-icon">!</div><h3>Something went wrong</h3><p>${esc(e.message)}</p><button class="secondary-btn" data-route="home">Return home</button></div>`})}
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
    <section class="card home-demo-card" aria-labelledby="homeDemoTitle"><div class="home-demo-copy"><div class="eyebrow">KINGDOM BIBLE PRO · PRODUCT PREVIEW</div><h2 id="homeDemoTitle">Read deeper. Serve with confidence.</h2><p>Watch a short visual tour of Scripture reading, focused study, daily plans, prayer, and Ministry Mode. Then explore the features in the guided interactive demo.</p><div class="home-demo-actions"><button class="primary-btn" id="playDemo" type="button">▶ Explore the interactive demo</button><span class="home-demo-duration">34-second video · 1-minute guided tour</span></div></div><figure class="home-demo-media"><video class="home-demo-video" controls preload="none" playsinline poster="/assets/kingdom-bible-product-preview.jpg?v=1.3.1" aria-label="KINGDOM BIBLE product preview showing Scripture reading, study, plans, prayer and Ministry Mode"><source src="/assets/kingdom-bible-product-preview.mp4?v=1.3.1" type="video/mp4">Your browser cannot play this video. Open the guided interactive demo instead.</video><figcaption class="home-demo-video-caption">Illustrative sample screens · no personal account data shown</figcaption><details class="home-demo-transcript"><summary>Read the video transcript</summary><ol><li><strong>A quieter space for Scripture.</strong> Read, study, and serve with tools made to work together.</li><li><strong>Bible reading.</strong> Choose a book, chapter, and translation; save verses and notes.</li><li><strong>Search and study.</strong> Search by word, phrase, or reference, then explore context and related passages.</li><li><strong>Plans and prayer.</strong> Follow a reading plan, track progress, and keep a private prayer journal.</li><li><strong>Ministry Mode.</strong> Prepare an audience display and control it from the presenter screen.</li><li><strong>KINGDOM BIBLE PRO.</strong> Explore voice reading, focused study, and hands-free presentation.</li></ol></details></figure></section>
    <div class="section-head"><div><h2>Your next step</h2><p>A gentle rhythm for today.</p></div></div><div class="card" style="padding:20px;display:flex;gap:16px;align-items:center;flex-wrap:wrap"><div class="stat-icon">◇</div><div style="flex:1;min-width:220px"><strong>Memory verse · ${dv.ref}</strong><p style="margin:4px 0;color:var(--muted);font-size:12px">Read it aloud, hide key words, then recall it from memory.</p></div><button class="secondary-btn" id="memoryStart">Begin practice</button></div>
  </div>`;
  const resume=()=>{state.reader={...last};navigate('bible')};$('#resumeTop').onclick=resume;$('#resumeReading').onclick=resume;$('#homeUpgrade').onclick=()=>window.KingdomPremium?.open();const hw=$('#homeWhatsApp');if(hw)hw.onclick=()=>window.open(window.KingdomPremium?.supportText?.()||'https://wa.me/2348134438808?text=Hello%20KINGDOM%20BIBLE%20support','_blank','noopener');
  $('#dailyOpen').onclick=()=>openReference(dv.ref);$('#dailySave').onclick=()=>{state.bookmarks[dv.ref]={text:dv.text,date:today(),folder:'Favorite Scriptures'};save();toast('Verse saved','success')};$('#dailyShare').onclick=()=>shareText(`${dv.text}\n— ${dv.ref} (${dv.translation?TR[dv.translation]:'Devotional excerpt'})`);$('#memoryStart').onclick=()=>openMemory(dv);$('#playDemo').onclick=()=>{if(window.KingdomDemo?.open)window.KingdomDemo.open();else toast('The guided demo is still loading — please try again in a moment.')};
}

/* BIBLE READER */
async function renderBible(){
  setTitle('Bible');const r=state.reader, data=await loadBook(r.translation,r.book);r.chapter=clamp(r.chapter,1,data.chapters.length);const ch=data.chapters[r.chapter-1];markRead(r.book,r.chapter);
  $('#main').innerHTML=`<div class="page reader-layout"><aside class="card book-panel"><h3>OLD TESTAMENT</h3>${books.slice(0,39).map((b,i)=>bookRow(b,i,r.book)).join('')}<h3>NEW TESTAMENT</h3>${books.slice(39).map((b,j)=>bookRow(b,j+39,r.book)).join('')}</aside>
  <section class="reader-main"><div class="reader-toolbar"><select class="reader-select reader-mobile-books" id="readerBook" aria-label="Book">${books.map((b,i)=>`<option value="${i}" ${i===r.book?'selected':''}>${b.name}</option>`).join('')}</select><select class="reader-select" id="readerChapter" aria-label="Chapter">${chapterOptions(r.book,r.chapter)}</select><select class="reader-select reader-verse-select" id="readerVerse" aria-label="Verse">${verseOptions(ch.length,r.lastVerse)}</select><select class="reader-select" id="readerTranslation" aria-label="Translation">${translationOptions(r.translation)}</select><span class="reader-spacer"></span><button class="icon-btn" id="readerAudio" title="Read aloud">◉</button><button class="icon-btn" id="readerSettings" title="Reading settings">Aa</button></div>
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
function openReaderSettings(){modal(`<div class="modal-head"><div><h2>Reading appearance</h2><p>Make the Bible comfortable to read.</p></div><button class="close-btn" data-close>×</button></div><div class="field"><label>Text size · <span id="fontVal">${state.profile.fontSize}px</span></label><input id="fontRange" type="range" min="15" max="34" value="${state.profile.fontSize}"/></div><div class="field" style="margin-top:16px"><label>Line spacing</label><select id="lineSelect"><option value="1.6">Compact</option><option value="1.9" ${state.profile.lineHeight==1.9?'selected':''}>Comfortable</option><option value="2.2" ${state.profile.lineHeight==2.2?'selected':''}>Spacious</option></select></div><select id="voiceSelect" aria-label="Read-aloud voice"><option value="device" ${state.profile.voice!=='studio'?'selected':''}>Device read-aloud (works offline)</option><option value="studio" ${state.profile.voice==='studio'?'selected':''}>Studio voice (clearer, needs connection and account)</option></select></div><div class="modal-actions"><button class="primary-btn" id="applyReading">Apply</button></div>`);$('#fontRange').oninput=e=>$('#fontVal').textContent=e.target.value+'px';$('#applyReading').onclick=()=>{state.profile.fontSize=+$('#fontRange').value;state.profile.lineHeight=+$('#lineSelect').value;state.profile.voice=$('#voiceSelect').value==='studio'?'studio':'device';save();closeModal();renderBible()}}
/* Device speechSynthesis is the offline default. Studio voice asks the hub's
   /api/speak proxy (Gemini TTS, cached server-side) for a real WAV; if the hub
   is offline, the account is signed out or the allowance is spent, the chapter
   still gets read aloud on the device voice instead of failing outright. */
let studioAudio=null;
function stopStudio(){if(studioAudio){studioAudio.pause();studioAudio.src='';studioAudio=null;return true}return false}
function deviceSpeak(text){if(!('speechSynthesis'in window)){toast('Device speech is unavailable','error');return}if(speechSynthesis.speaking){speechSynthesis.cancel();toast('Reading stopped');return}const u=new SpeechSynthesisUtterance(text);u.rate=.92;u.onend=()=>toast('Reading complete');speechSynthesis.speak(u);toast('Device read-aloud started. Tap again to stop.')}
async function speakStudio(text){
  if(stopStudio()){toast('Reading stopped');return}
  const btn=$('#readerAudio');if(btn){btn.disabled=true;btn.textContent='…'}
  try{
    const res=await fetch('/api/speak',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({text})});
    if(!res.ok){const d=await res.json().catch(()=>({}));throw new Error(d.error||`HTTP ${res.status}`)}
    const blob=await res.blob();studioAudio=new Audio(URL.createObjectURL(blob));
    studioAudio.onended=()=>{stopStudio();toast('Reading complete')};
    await studioAudio.play();toast('Studio voice started. Tap again to stop.');
  }catch(e){
    stopStudio();
    toast('Studio voice unavailable — using device voice. '+String(e.message||'').slice(0,80),'error');
    deviceSpeak(text);
  }finally{if(btn){btn.disabled=false;btn.textContent='◉'}}
}
function speakChapter(ch,r){const head=`${books[r.book].name} chapter ${r.chapter}. `+ch.map((x,i)=>`Verse ${i+1}. ${x}`).join(' ');if(state.profile.voice==='studio'){speakStudio(head);return}deviceSpeak(head)}

/* SEARCH */
function renderSearch(){setTitle('Search');$('#main').innerHTML=`<div class="page"><div class="search-hero"><div class="eyebrow">FAST · COMPLETE · OFFLINE-CAPABLE</div><h1>Search the Scriptures</h1><p class="lead" style="margin:auto">Search every verse by word, exact phrase, or reference across public-domain Bible translations.</p><form class="big-search" id="searchForm"><input id="searchBox" value="${esc(searchState.query)}" placeholder='Try "faith", "fear not", or John 3:16' autocomplete="off"/><button class="primary-btn">Search</button></form><div class="search-filters"><button class="filter-chip active" data-test="all">All Bible</button><button class="filter-chip" data-test="ot">Old Testament</button><button class="filter-chip" data-test="nt">New Testament</button><select class="filter-chip" id="searchTr">${translationOptions(state.reader.translation)}</select></div></div><div class="results-wrap" id="searchResults">${renderSearchResults()}</div></div>`;
  let testament='all';$('#searchForm').onsubmit=e=>{e.preventDefault();performSearch($('#searchBox').value,testament,$('#searchTr').value)};$$('[data-test]').forEach(b=>b.onclick=()=>{$$('[data-test]').forEach(x=>x.classList.remove('active'));b.classList.add('active');testament=b.dataset.test;if(searchState.query)performSearch(searchState.query,testament,$('#searchTr').value)});$$('.result-item').forEach(bindResult);const p=parseRef(searchState.query);if(p&&searchState.results.length===0)openReference(searchState.query)
}
function renderSearchResults(){if(searchState.status)return `<div class="empty-state"><p>${esc(searchState.status)}</p></div>`;if(!searchState.query)return `<div class="card"><div class="empty-state"><div class="empty-icon">⌕</div><h3>Find a word, phrase, or passage</h3><p>Exact phrases can be placed in quotation marks. Search loads only when you need it.</p></div></div>`;if(!searchState.results.length)return `<div class="card"><div class="empty-state"><h3>No verses found</h3><p>Check spelling, try fewer words, or select another translation.</p></div></div>`;return `<div class="section-head"><div><h2>${searchState.total.toLocaleString()} result${searchState.total===1?'':'s'}</h2><p>Showing the first ${searchState.results.length}</p></div></div><div class="card">${searchState.results.map((r,i)=>{const a=esc(r.text.slice(0,r.at)),b=esc(r.text.slice(r.at,r.at+r.len)),c=esc(r.text.slice(r.at+r.len));return `<article class="result-item" data-result="${i}"><strong>${r.bookName} ${r.chapter}:${r.verse} · ${TR[r.translation]}</strong><p>${a}<mark>${b}</mark>${c}</p><span class="result-meta">Open verse in Bible reader →</span></article>`}).join('')}</div>`}
function performSearch(q,testament='all',translation=state.reader.translation){q=q.trim();if(!q)return;const ref=parseRef(q);if(ref&&ref.verse!=null){openReference(q,translation);return}searchState={query:q,results:[],total:0,status:'Searching the complete Bible…'};$('#searchResults').innerHTML=renderSearchResults();if(!searchWorker){searchWorker=new Worker('/search-worker.js');searchWorker.onmessage=e=>{if(e.data.type==='status'){searchState.status=e.data.message}else if(e.data.type==='results'){searchState.results=e.data.results;searchState.total=e.data.total;searchState.status='';state.history=[e.data.query,...state.history.filter(x=>x!==e.data.query)].slice(0,10);save()}else searchState.status=e.data.message;const el=$('#searchResults');if(el){el.innerHTML=renderSearchResults();$$('.result-item').forEach(bindResult)}}}searchWorker.postMessage({type:'search',query:q,testament,translation})}
function bindResult(el){el.onclick=()=>{const r=searchState.results[+el.dataset.result];openReference(`${r.bookName} ${r.chapter}:${r.verse}`,r.translation)}}

/* STUDY / SAFE ASSISTANT */
async function renderStudy(){setTitle('Kingdom AI','STUDY ASSISTANT');const context=state.aiContext;$('#main').innerHTML=`<div class="page ai-layout"><aside class="card ai-side"><button class="primary-btn ai-new" id="newStudy"> + New study</button><div class="eyebrow">RECENT STUDIES</div><div class="ai-history">${state.aiHistory.length?state.aiHistory.slice(0,12).map((x,i)=>`<button class="history-item" data-ai-history="${i}">✦ ${esc(x.question.slice(0,32))}</button>`).join(''):'<p style="font-size:11px;color:var(--muted);padding:8px">No saved studies yet.</p>'}</div><div class="notice" style="margin-top:15px">KINGDOM AI never claims divine authority. Explanations are study aids and should be tested against Scripture.</div></aside><section class="card ai-main"><div class="ai-header"><div class="ai-mark">K</div><div><strong>KINGDOM AI</strong><div style="font-size:10px;color:var(--muted)"><span class="status-dot"></span> Scripture study mode</div></div><span class="pill premium-pill" style="margin-left:auto">LOCAL · SAFE</span></div><div class="ai-messages" id="aiMessages"><div class="ai-welcome"><div class="ai-mark" style="margin:auto;width:55px;height:55px;font-size:24px">K</div><h2>Study Scripture with clarity.</h2><p class="lead" style="margin:auto">Ask about a passage or topic. Responses use the public-domain Bible library and TSK cross references on this device.</p>${context?`<div class="notice" style="max-width:620px;margin:20px auto;text-align:left"><strong>Verse context:</strong> ${esc(context.ref)} · ${TR[context.translation]}</div>`:''}<div class="prompt-grid">${['What does John 3:16 mean?','Give me Bible verses about faith','Explain Romans 8:28 in context','Create a study on prayer'].map(q=>`<button class="prompt-card" data-prompt="${esc(q)}">${esc(q)}</button>`).join('')}</div></div></div><form class="ai-composer" id="aiForm"><textarea id="aiInput" rows="1" placeholder="Ask a question about Scripture"></textarea><button class="primary-btn">Ask</button></form><div class="ai-disclaimer">AI-generated study aid · Bible quotations are labeled · Verify interpretation with Scripture and trusted teachers.</div></section></div>`;$$('[data-prompt]').forEach(b=>b.onclick=()=>{$('#aiInput').value=b.dataset.prompt;$('#aiForm').requestSubmit()});$('#aiForm').onsubmit=e=>{e.preventDefault();answerStudy($('#aiInput').value)};$('#newStudy').onclick=()=>{delete state.aiContext;save();renderStudy()};$$('[data-ai-history]').forEach(b=>b.onclick=()=>showSavedStudy(state.aiHistory[+b.dataset.aiHistory]));if(context)setTimeout(()=>answerStudy(`Explain ${context.ref} in context.`),120)}
async function answerStudy(q){q=q.trim();if(!q)return;const box=$('#aiMessages');box.innerHTML=`<div class="message user">${esc(q)}</div><div class="ai-answer"><p>Studying the passage and related Scriptures…</p></div>`;let refMatch=q.match(/([1-3]?\s?[A-Za-z]+(?:\s+of\s+[A-Za-z]+)?\s+\d+:\d+)/i),v=null,refs=[];if(refMatch)v=await getVerse(refMatch[1]);if(!v&&state.aiContext)v=state.aiContext;if(v){const d=await loadXrefs(v.book);refs=(d[v.ref]||[]).slice(0,7)}const topic=(q.match(/(?:about|on)\s+([a-z ]+?)[?.]?$/i)||[])[1]?.trim().toLowerCase();let html;if(v){const key=(v.text.match(/\b(faith|grace|love|kingdom|gospel|covenant)\b/i)||[])[1]?.toLowerCase();html=`<div class="message user">${esc(q)}</div><div class="ai-answer"><div class="eyebrow">SCRIPTURE-BASED STUDY</div><h3>Direct answer</h3><p>${studySummary(v)}</p><h3>Bible text</h3><p style="font-family:var(--scripture);font-size:18px">"${esc(v.text)}" <button class="citation" data-ref="${esc(v.ref)}">${esc(v.ref)} · ${TR[v.translation||state.reader.translation]}</button></p><h3>Biblical context</h3><p>This verse should be read within ${esc(books[v.book].name)} ${v.chapter}. Consider the argument or narrative before and after it rather than treating one sentence in isolation.</p>${key&&DICTIONARY[key]?`<h3>Key term · ${key}</h3><p>${DICTIONARY[key][0]}</p>`:''}<h3>Relevant Scriptures</h3><p>${refs.length?refs.map(r=>`<button class="citation" data-ref="${esc(r.split(',')[0])}">${esc(r)}</button>`).join(' '):'No indexed cross references were found for this verse.'}</p><h3>Interpretation note</h3><p>Christian traditions may emphasize different aspects of this passage. The explanation above is a study aid, not a claim to divine authority. Compare translations, examine the full chapter, and consult trusted teachers.</p><h3>Practical application</h3><p>Read the chapter slowly. Write one truth the passage reveals, one response it invites, and one question for further study. Pray in words shaped by the text rather than treating the explanation as Scripture.</p></div>`}else{const t=topic&&DICTIONARY[topic]?topic:Object.keys(DICTIONARY).find(k=>q.toLowerCase().includes(k));if(t){const d=DICTIONARY[t];html=`<div class="message user">${esc(q)}</div><div class="ai-answer"><div class="eyebrow">TOPICAL STUDY · ${esc(t.toUpperCase())}</div><h3>Direct answer</h3><p>${esc(d[0])}</p><h3>Relevant Scriptures</h3><p>${d[1].map(r=>`<button class="citation" data-ref="${r}">${r}</button>`).join(' ')}</p><h3>Study questions</h3><ul><li>What does each passage reveal about God?</li><li>How does the immediate context refine the topic?</li><li>What faithful response does the text invite?</li></ul><h3>Further study</h3><p>Use Bible Search to examine the word across both Testaments, then compare each result in context.</p></div>`}else html=`<div class="message user">${esc(q)}</div><div class="ai-answer"><h3>I need a clearer Scripture reference or topic.</h3><p>This local study assistant works from verifiable Bible references and a reviewed topic dictionary. Try "Explain Romans 8:28," "What does John 3:16 mean?" or "Bible verses about grace."</p><div class="notice">Open-ended generative answers are intentionally unavailable in this offline build rather than pretending an external AI service is connected.</div></div>`}box.innerHTML=html;$$('.citation',box).forEach(b=>b.onclick=()=>openReference(b.dataset.ref));state.aiHistory.unshift({question:q,html,date:today()});state.aiHistory=state.aiHistory.slice(0,25);delete state.aiContext;save()}
function studySummary(v){const t=v.text.toLowerCase();if(t.includes('god so loved'))return 'John 3:16 summarizes God’s love expressed through the giving of His Son, calling for trust in Him and promising eternal life rather than perishing.';if(t.includes('all things work together'))return 'Paul encourages those who love God that God works through every circumstance toward His good purpose; the surrounding passage defines that purpose in terms of being conformed to Christ.';if(t.includes('faith'))return 'This passage highlights trust and faithful reliance upon God. Its immediate chapter gives the specific shape and purpose of that faith.';return `This verse contributes to the message of ${books[v.book].name} by directing attention to God’s character, work, and the response invited from the reader.`}
function showSavedStudy(x){$('#aiMessages').innerHTML=x.html;$$('.citation',$('#aiMessages')).forEach(b=>b.onclick=()=>openReference(b.dataset.ref))}

/* PRAYER */
function renderPrayer(){setTitle('Prayer');$('#main').innerHTML=`<div class="page"><div class="welcome-row"><div><div class="eyebrow">PRIVATE · SCRIPTURE-CENTERED</div><h1 class="hero-title">Prayer Journal</h1><p class="lead">Bring your requests, thanksgiving, and testimonies before God. Entries stay on this device.</p></div><button class="primary-btn" id="newPrayer"> + New prayer</button></div><div class="split-layout"><section><div class="section-head"><div><h2>Your prayers</h2><p>${state.prayers.length} private ${state.prayers.length===1?'entry':'entries'}</p></div><div><button class="filter-chip active">All</button></div></div><div class="prayer-list">${state.prayers.length?state.prayers.map((p,i)=>`<article class="card prayer-item"><span class="prayer-status" style="background:${p.status==='Answered'?'var(--success)':p.status==='Waiting'?'var(--warning)':'var(--gold)'}"></span><div><h3>${esc(p.title)}</h3><p>${esc(p.body)}</p><span class="pill">${esc(p.category)}</span> <span class="pill">${esc(p.status)}</span><br><time>${esc(p.date)}</time></div><button class="icon-btn" data-prayer-menu="${i}" aria-label="Edit prayer: ${esc(p.title)}" title="Edit prayer">✎</button></article>`).join(''):`<div class="card empty-state"><div class="empty-icon">♧</div><h3>Your journal is ready</h3><p>Add a private prayer, Scripture-shaped request, or thanksgiving.</p><button class="primary-btn" id="emptyPrayer">Write first prayer</button></div>`}</div></section><aside class="card prayer-side"><div class="eyebrow">A WORD FOR PRAYER</div><blockquote>"Be careful for nothing; but in every thing by prayer and supplication with thanksgiving let your requests be made known unto God."</blockquote><strong style="color:var(--gold)">Philippians 4:6 · KJV</strong><hr style="border:0;border-top:1px solid var(--line);margin:24px 0"><h3>Prayer reminders</h3><p style="font-size:12px;color:var(--muted)">A private in-app reminder appears at your chosen time while Kingdom Bible is open. No system notification is sent.</p><button class="secondary-btn" id="prayerReminder">Set reminder</button></aside></div></div>`;$('#newPrayer').onclick=()=>openPrayerForm();if($('#emptyPrayer'))$('#emptyPrayer').onclick=()=>openPrayerForm();$$('[data-prayer-menu]').forEach(b=>b.onclick=()=>editPrayer(+b.dataset.prayerMenu));$('#prayerReminder').onclick=openReminder}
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
async function renderMinistry(){
  setTitle('Ministry Mode','KINGDOM BIBLE');
  await loadHub();
  if(hub().isLive(hubState)){await ensureSession();if(sessionCode)await syncFromHub()}
  const m=state.ministry;let ministryNotice='';
  if(!hub().isLive(hubState)&&!m.current){try{const savedLive=JSON.parse(localStorage.getItem('kingdomPresentation')||'null');if(savedLive?.text||savedLive?.kind==='slide')m.current=savedLive}catch{}}
  /* Never present a stale cached Scripture under a different edition/reference.
     Local and server snapshots both pass this check before the presenter sees them. */
  let cur=m.current||null;
  if(cur&&cur.kind!=='slide'){
    const currentTranslation=String(cur.translation||'').toLowerCase();
    if(!Object.prototype.hasOwnProperty.call(TR,currentTranslation)||!cur.ref||!cur.text){
      ministryNotice='Saved Scripture text could not be verified against a supported translation and reference; it was not presented. No other translation was substituted.';cur=null;
    }else try{
      const verified=await getPassage(cur.ref,currentTranslation);
      if(!verified||verified.text!==cur.text){ministryNotice=`Saved ${TR[currentTranslation]} text did not match its reference; it was not presented. No other translation was substituted.`;cur=null}
      else cur={...cur,...verified,kind:'scripture'};
    }catch(error){ministryNotice=error.message||`Could not verify saved ${TR[currentTranslation]} text.`;cur=null;console.warn('ministry verse failed',error)}
  }
  m.current=cur;
  if(m.preview&&m.preview.kind!=='slide'){
    const tr=String(m.preview.translation||'').toLowerCase();
    try{const verified=TR[tr]&&m.preview.ref?await getPassage(m.preview.ref,tr):null;if(verified&&verified.text===m.preview.text)m.preview={...m.preview,...verified,kind:'scripture'};else m.preview=null}
    catch{m.preview=null}
  }
  if(!m.preview){try{m.preview=m.current||await getVerse('John 3:16')}catch(error){ministryNotice=ministryNotice||error.message||'No Scripture text is loaded. Use Change Scripture to retry.';console.warn('ministry verse failed',error)}}
  if(!m.preview)ministryNotice=ministryNotice||'No Scripture text is loaded. Use Change Scripture to retry.';
  if(!Array.isArray(m.queue))m.queue=[];
  if(!Array.isArray(m.history))m.history=[];
  if(!Array.isArray(m.slides))m.slides=[];
  save();
  $('#main').innerHTML=`<div class="page ministry-page">
    <section class="ministry-hero"><div class="eyebrow">PROFESSIONAL SCRIPTURE PRESENTATION</div><h1>Ministry Mode</h1><p>Prepare your next passage or sermon point in Preview, then choose exactly when it reaches the audience. Queue and service history stay on this device.</p><div class="ministry-hero-actions"><button class="primary-btn" id="openDisplay">▣ Open audience display</button><button class="secondary-btn" id="copyDisplay">Copy browser-source URL</button><button class="secondary-btn" id="openManual">ℹ User Manual</button></div></section>
    ${window.KingdomVoice?window.KingdomVoice.cardHtml():''}
    ${connectCardHtml()}
    ${ministryNotice?`<div class="notice" role="status">${esc(ministryNotice)}</div>`:''}
    <div class="ministry-grid">
      <section class="card control-card">
        <div class="section-head" style="margin:0 0 15px"><div><h2>Presenter console</h2><p>Preview and live output are separate until you go live.</p></div><span class="pill">${hub().isLive(hubState)?'<span class="status-dot"></span> Live session':'<span class="status-dot off"></span> This computer only'}</span></div>
        <div class="presenter-panes">
          <section class="presenter-pane"><div class="presenter-pane-head"><span class="pane-label">PREVIEW</span><span class="pill preview-pill" id="previewBadge">Staged</span></div><div class="control-preview" id="previewCard"></div><div class="control-actions presenter-actions"><button class="primary-btn" id="publishPreview">Go live</button><button class="secondary-btn" id="queuePreview">＋ Queue</button><button class="secondary-btn" id="comparePreview">Compare</button><button class="secondary-btn" id="minSearch">⌕ Scripture</button></div></section>
          <section class="presenter-pane on-air-pane"><div class="presenter-pane-head"><span class="pane-label"><i class="on-air-dot"></i> ON AIR</span><span class="pill" id="liveBadge">${m.current?'Showing live output':'Nothing live yet'}</span></div><div class="control-preview" id="liveCard"></div><div class="control-actions presenter-actions"><button class="secondary-btn" id="minPrev">← Previous</button><button class="secondary-btn" id="minNext">Next →</button><button class="secondary-btn" id="minBlank">Blank</button><button class="secondary-btn" id="holdOutput">${m.hold?'Resume changes':'Hold output'}</button></div></section>
        </div>
        <div class="form-grid presenter-look" style="margin-top:17px"><div class="field"><label>Theme for preview</label><select id="minTheme"><option value="royal">Royal Gold</option><option value="dark">Classic Black</option><option value="light">Minimal White</option><option value="sunset">Sunset</option><option value="noir">Noir</option><option value="transparent">Transparent (key)</option></select></div><div class="field"><label>Church / ministry name</label><input id="minChurch" value="${esc(m.church)}"></div></div>
      </section>
      <aside class="card service-panel"><div class="eyebrow">LIVE SERVICE</div><h2>${esc(m.sermon||'Sunday Service')}</h2><div class="timer" id="serviceTimer">00:00:00</div><div class="service-timer-actions"><button class="secondary-btn small-btn" id="timerStart">Start timer</button><button class="secondary-btn small-btn" id="timerReset">Reset</button></div><div class="connection" style="margin-top:18px"><span class="status-dot${hub().isLive(hubState)?'':' off'}"></span><span>${hub().isLive(hubState)?'Audience display sync is ready':'Audience display syncs on this computer only'}</span></div><div class="section-head"><div><h2>Media quick start</h2></div></div><button class="secondary-btn service-guide-btn" id="guideVmix">How to use with vMix</button><button class="secondary-btn service-guide-btn" id="guideObs">How to use with OBS</button></aside>
    </div>
    <div class="ministry-workspace">
      <section class="card ministry-list-card"><div class="section-head ministry-list-head"><div><div class="eyebrow">SERVICE RUN SHEET</div><h2>Scripture queue <span class="count-pill" id="queueCount">0</span></h2><p>Queue passages and sermon points before they are needed.</p></div><button class="primary-btn small-btn" id="playNextQueue">Go live with next</button></div><div class="ministry-list" id="ministryQueue"></div></section>
      <section class="card ministry-list-card"><div class="section-head ministry-list-head"><div><div class="eyebrow">LOCAL SERMON DECK</div><h2>Sermon points <span class="count-pill" id="slideCount">0</span></h2><p>Create projector-ready title and point slides. Saved only in this browser.</p></div><div class="deck-actions"><button class="secondary-btn small-btn" id="importOutline">Import outline</button><button class="primary-btn small-btn" id="addSermonPoint">＋ Add point</button></div></div><div class="ministry-list" id="sermonDeck"></div><div class="import-note">Imports supported: plain text, Markdown, and JSON outlines. PowerPoint, PDF, Word, and image files are not parsed in this build; no file leaves your device.</div></section>
    </div>
    <details class="card ministry-history"><summary><span><strong>Recent live history</strong><small>Restore a recently presented passage or point.</small></span><span class="count-pill" id="historyCount">0</span></summary><div class="ministry-list" id="ministryHistory"></div></details>
  </div>`;
  $('#minTheme').value=m.theme;
  updateMinistryPreview(m.preview);
  updateMinistryLive(m.current);
  renderMinistryLists();
  watchPresenterStream();
  $('#openDisplay').onclick=()=>window.open(displayUrl(),'kingdomPresentation','width=1280,height=720');
  $('#copyDisplay').onclick=()=>copyText(displayUrl(),'Browser-source URL copied — paste it into vMix / OBS');
  $('#openManual').onclick=openManual;
  $('#minSearch').onclick=openMinistrySearch;
  $('#publishPreview').onclick=publishPreview;
  $('#queuePreview').onclick=queuePreview;
  $('#comparePreview').onclick=()=>{
    const v=m.preview,p=v&&parseRef(v.ref);
    if(!v||v.kind==='slide'||!p||p.verse==null||p.verseEnd&&p.verseEnd!==p.verse)return toast('Choose a single Scripture verse to compare','error');
    openCompare(v);
  };
  $('#minPrev').onclick=()=>minStep(-1);
  $('#minNext').onclick=()=>minStep(1);
  $('#minBlank').onclick=blankLive;
  $('#holdOutput').onclick=toggleOutputHold;
  $('#minTheme').onchange=e=>{m.theme=e.target.value;if(m.preview)stagePresentation({...m.preview,theme:m.theme});else save()};
  $('#minChurch').onchange=e=>{m.church=e.target.value.trim()||'KINGDOM BIBLE';if(m.preview)stagePresentation({...m.preview,church:m.church});else save()};
  $('#addSermonPoint').onclick=()=>openSermonPoint();
  $('#importOutline').onclick=openOutlineImport;
  $('#playNextQueue').onclick=publishNextQueued;
  $('#guideVmix').onclick=()=>openGuide('vMix');
  $('#guideObs').onclick=()=>openGuide('OBS');
  bindConnectCard();bindTimer();bindVoice();
}
function presenterMarkup(v,emptyLabel){
  if(!v)return `<div class="presenter-empty"><span>▣</span><strong>${esc(emptyLabel)}</strong><small>Nothing is being projected yet.</small></div>`;
  if(v.blank)return `<div class="presenter-empty"><span>◼</span><strong>Screen blanked</strong><small>${esc(v.ref||v.title||'Output is held on black')}</small></div>`;
  if(v.kind==='slide')return `<div class="presenter-slide-copy"><span class="presenter-slide-label">SERMON POINT</span><blockquote>${esc(v.title||'Sermon point')}</blockquote><p>${esc(v.text||'')}</p><cite>${esc(v.ref||'KINGDOM BIBLE')}</cite></div>`;
  return `<blockquote>“${esc(v.text||'')}”</blockquote><cite>${esc(v.ref||'')} · ${TR[v.translation||state.reader.translation]||''}</cite><div class="church-label">${esc(v.church||state.ministry.church)}</div>`;
}
function setPresenterTheme(el,theme){
  if(!el)return;
  for(const t of ['royal','dark','light','sunset','noir','transparent'])el.classList.toggle(t,t===theme);
}
function updateMinistryPreview(v){
  const el=$('#previewCard');if(!el)return;
  setPresenterTheme(el,v?.theme||state.ministry.theme);
  el.innerHTML=presenterMarkup(v,'No preview selected');
  const badge=$('#previewBadge');if(badge)badge.textContent=v?.kind==='slide'?'Sermon point staged':'Staged for review';
}
function updateMinistryLive(v){
  const el=$('#liveCard');if(!el)return;
  setPresenterTheme(el,v?.theme||state.ministry.theme);
  el.innerHTML=presenterMarkup(v,'No live slide');
  const badge=$('#liveBadge');if(badge)badge.textContent=state.ministry.hold?'HOLDING':(v?(v.kind==='slide'?'Sermon point live':'Live output'):'Nothing live yet');
  const hold=$('#holdOutput');if(hold){hold.textContent=state.ministry.hold?'Resume changes':'Hold output';hold.classList.toggle('hold-active',!!state.ministry.hold)}
}
function stagePresentation(v){
  const item=window.KingdomPresenterState?.stage(state.ministry,v);
  if(!item)return false;
  save();updateMinistryPreview(item);updateMinistryLive(state.ministry.current);
  return item;
}
function previewItem(v){
  return {...v,theme:state.ministry.theme,church:state.ministry.church,translation:v.translation||state.reader.translation};
}
function queuePreview(){
  const v=state.ministry.preview;if(!v)return toast('Choose a Scripture or sermon point first','error');
  const ok=window.KingdomPresenterState?.enqueue(state.ministry,previewItem(v));
  save();renderMinistryLists();toast(ok?'Added to the service queue':'That item is already queued',ok?'success':'');
}
async function publishPreview(){
  const v=state.ministry.preview;if(!v)return toast('Choose a Scripture or sermon point first','error');
  const sent=await sendPresentation(previewItem(v),{force:true});if(!sent)return;
  const key=window.KingdomPresenterState.key(v);
  state.ministry.queue=state.ministry.queue.filter(x=>window.KingdomPresenterState.key(x)!==key);
  save();renderMinistryLists();
  toast(`${v.kind==='slide'?v.title:v.ref} is live`,'success');
}
async function blankLive(){
  const v=state.ministry.current||state.ministry.preview;
  if(!v)return toast('Choose a Scripture first','error');
  const sent=await sendPresentation({...v,blank:true});
  if(sent)toast('Audience screen blanked');
  else if(state.ministry.hold)toast('Blank screen staged. Release the hold and Go Live to publish it.');
}
async function toggleOutputHold(){
  const next=!state.ministry.hold;
  let hubConfirmed=true;
  if(sessionCode){const out=await sessionAction({type:'hold',hold:next});if(out?.ok===false)return toast(out.error||'Could not change the live hold state','error');hubConfirmed=!!out}
  state.ministry.hold=next;save();updateMinistryLive(state.ministry.current);
  if(!hubConfirmed)toast(next?'This browser is holding changes, but the hub did not confirm the hold.':'Local hold released; check the ministry hub connection.','error');
  else toast(next?'Live output is held. Presenter and remote changes are paused.':'Output hold released. Go Live to send the current preview.');
}
async function publishNextQueued(){
  const item=window.KingdomPresenterState?.take(state.ministry,0);
  if(!item){toast('The service queue is empty');return{ok:false,error:'The service queue is empty'}}
  stagePresentation(item);
  if(!await sendPresentation(previewItem(item),{force:true})){
    window.KingdomPresenterState.enqueue(state.ministry,item);save();renderMinistryLists();
    return{ok:false,error:'Could not publish the next queued item'};
  }
  renderMinistryLists();toast(`${item.kind==='slide'?item.title:item.ref} is live`,'success');
  return{ok:true,presentation:item};
}
function renderMinistryLists(){
  const m=state.ministry;
  const queue=$('#ministryQueue');
  if(queue){
    $('#queueCount').textContent=String(m.queue.length);
    queue.innerHTML=m.queue.length?m.queue.map((v,i)=>`<article class="ministry-list-item"><span class="list-index">${String(i+1).padStart(2,'0')}</span><div class="list-item-copy"><strong>${esc(v.kind==='slide'?v.title:v.ref||'Scripture')}</strong><small>${esc((v.kind==='slide'?v.text:v.text||'').slice(0,110))}</small></div><div class="list-item-actions"><button class="secondary-btn small-btn" data-queue-preview="${esc(v.id)}">Preview</button><button class="icon-btn list-remove" data-queue-remove="${esc(v.id)}" aria-label="Remove from queue">×</button></div></article>`).join(''):'<div class="list-empty">Your queue is empty. Preview Scripture or a sermon point, then add it here.</div>';
    queue.onclick=e=>{const preview=e.target.closest('[data-queue-preview]'),remove=e.target.closest('[data-queue-remove]');if(preview){const item=m.queue.find(x=>x.id===preview.dataset.queuePreview);if(item)stagePresentation(item)}if(remove){window.KingdomPresenterState.remove(m,remove.dataset.queueRemove);save();renderMinistryLists()}};
  }
  const deck=$('#sermonDeck');
  if(deck){
    $('#slideCount').textContent=String(m.slides.length);
    deck.innerHTML=m.slides.length?m.slides.map((v,i)=>`<article class="ministry-list-item"><span class="list-index">${String(i+1).padStart(2,'0')}</span><div class="list-item-copy"><strong>${esc(v.title)}</strong><small>${esc((v.text||v.ref||'').slice(0,110))}</small></div><div class="list-item-actions"><button class="secondary-btn small-btn" data-slide-preview="${esc(v.id)}">Preview</button><button class="secondary-btn small-btn" data-slide-queue="${esc(v.id)}">Queue</button><button class="icon-btn list-remove" data-slide-edit="${esc(v.id)}" aria-label="Edit slide">✎</button><button class="icon-btn list-remove" data-slide-remove="${esc(v.id)}" aria-label="Delete slide">×</button></div></article>`).join(''):'<div class="list-empty">No sermon points yet. Add one or import a local text, Markdown, or JSON outline.</div>';
    deck.onclick=e=>{
      const preview=e.target.closest('[data-slide-preview]'),queueBtn=e.target.closest('[data-slide-queue]'),edit=e.target.closest('[data-slide-edit]'),remove=e.target.closest('[data-slide-remove]');
      if(preview){const slide=m.slides.find(x=>x.id===preview.dataset.slidePreview);if(slide)stagePresentation(slidePresentation(slide))}
      if(queueBtn){const slide=m.slides.find(x=>x.id===queueBtn.dataset.slideQueue);if(slide){const ok=window.KingdomPresenterState.enqueue(m,slidePresentation(slide));save();renderMinistryLists();toast(ok?'Sermon point added to queue':'That point is already queued',ok?'success':'')}}
      if(edit){const slide=m.slides.find(x=>x.id===edit.dataset.slideEdit);if(slide)openSermonPoint(slide)}
      if(remove){window.KingdomPresenterState.removeSlide(m,remove.dataset.slideRemove);save();renderMinistryLists()}
    };
  }
  const history=$('#ministryHistory');
  if(history){
    $('#historyCount').textContent=String(m.history.length);
    history.innerHTML=m.history.length?m.history.slice(0,8).map(v=>`<article class="ministry-list-item"><span class="history-mark">↶</span><div class="list-item-copy"><strong>${esc(v.kind==='slide'?v.title:v.ref||'Scripture')}</strong><small>${esc(v.kind==='slide'?v.text||'Sermon point':v.text||'')} · ${esc(v.translation||'')}</small></div><div class="list-item-actions"><button class="secondary-btn small-btn" data-history-preview="${esc(v.id)}">Preview</button></div></article>`).join(''):'<div class="list-empty">Recently presented passages and points will appear here.</div>';
    history.onclick=e=>{const b=e.target.closest('[data-history-preview]');if(b){const item=m.history.find(x=>x.id===b.dataset.historyPreview);if(item)stagePresentation(item)}};
  }
}
function slidePresentation(slide){
  return {...slide,kind:'slide',label:'Sermon point',translation:state.reader.translation,theme:state.ministry.theme,church:state.ministry.church,blank:false};
}
function openSermonPoint(existing=null){
  const old=existing||{id:window.KingdomPresenterState.id('slide'),title:'',text:'',ref:''};
  modal(`<div class="modal-head"><div><div class="eyebrow">LOCAL SERMON DECK</div><h2>${existing?'Edit':'Add'} sermon point</h2><p>This slide is saved only in this browser.</p></div><button class="close-btn" data-close>×</button></div><div class="form-grid"><div class="field full"><label>Slide title</label><input id="slideTitle" maxlength="180" value="${esc(old.title)}" placeholder="e.g. Faith in the waiting season"></div><div class="field full"><label>Point or supporting text</label><textarea id="slideText" maxlength="1800" placeholder="Keep the wording clear and readable from the back of the room.">${esc(old.text)}</textarea></div><div class="field full"><label>Optional Scripture reference</label><input id="slideRef" value="${esc(old.ref||'')}" placeholder="Romans 8:28"></div></div><div class="modal-actions"><button class="secondary-btn" data-close>Cancel</button><button class="primary-btn" id="saveSermonPoint">Save point</button></div>`);
  $('#saveSermonPoint').onclick=()=>{
    const title=$('#slideTitle').value.trim(),text=$('#slideText').value.trim(),rawRef=$('#slideRef').value.trim();
    if(!title&&!text)return toast('Add a slide title or point','error');
    let ref='';if(rawRef){const parsed=parseRef(rawRef);if(!parsed)return toast('Check the Scripture reference (for example, Romans 8:28)','error');ref=window.KingdomRef.format(parsed,books)}
    const slide=window.KingdomPresenterState.addSlide(state.ministry,{...old,kind:'slide',title:title||text.slice(0,80),text,ref,label:'Sermon point'});
    if(!slide)return toast('This slide could not be saved','error');
    save();closeModal();renderMinistryLists();toast('Sermon point saved locally','success');
  };
}
function openOutlineImport(){
  modal(`<div class="modal-head"><div><div class="eyebrow">PRIVATE · ON THIS DEVICE</div><h2>Import a sermon outline</h2><p>Choose a plain-text, Markdown, or JSON outline. The file is read in this browser and is never uploaded.</p></div><button class="close-btn" data-close>×</button></div><div class="field"><label>Outline file · up to 100 KB</label><input id="outlineFile" type="file" accept=".txt,.md,.markdown,.json,text/plain,text/markdown,application/json"></div><div class="notice" style="margin-top:14px">PowerPoint, PDF, Word, and image files are not supported by this importer yet.</div><div class="modal-actions"><button class="secondary-btn" data-close>Cancel</button><button class="primary-btn" id="readOutline">Import slides</button></div>`);
  $('#readOutline').onclick=async()=>{
    const file=$('#outlineFile').files?.[0];if(!file)return toast('Choose a text, Markdown, or JSON file','error');
    if(file.size>window.KingdomPresenterState.MAX_IMPORT_CHARS)return toast('That file is larger than 100 KB','error');
    let raw;try{raw=await file.text()}catch{return toast('Could not read that file','error')}
    const slides=window.KingdomPresenterState.parseOutline(raw,file.name);
    if(!slides.length)return toast('No usable slide headings or text were found','error');
    let imported=0;for(const slide of slides)if(window.KingdomPresenterState.addSlide(state.ministry,slide))imported++;
    if(!imported)return toast(`The local sermon deck is full (maximum ${window.KingdomPresenterState.MAX_SLIDES} points)`, 'error');
    save();closeModal();renderMinistryLists();toast(`${imported} sermon point${imported===1?'':'s'} imported locally`,'success');
  };
}
/* Resolve a recognised reference; Auto mode sends it, Suggest mode stages it. */
function resolveVoiceTarget(hit){
  if(!hit?.ctx)return hit;
  const base=state.ministry.current||state.ministry.preview;
  if(!base||base.book==null)return null;
  return{book:base.book,chapter:base.chapter,verse:hit.verse,verseEnd:hit.verseEnd||null};
}
async function presentHit(hit,tr){
  const target=resolveVoiceTarget(hit);if(!target)return null;
  const v=await getPassage(target,tr||state.reader.translation);
  if(!v)return null;
  const sent=await sendPresentation(v);
  return {...v,staged:!sent,failed:!sent&&!state.ministry.hold};
}
async function suggestHit(hit,tr){
  const target=resolveVoiceTarget(hit);if(!target)return null;
  const v=await getPassage(target,tr||state.reader.translation);
  if(!v)return null;
  stagePresentation(v);
  return {...v,suggested:true};
}
function bindVoice(){
  if(!window.KingdomVoice)return;
  KingdomVoice.bind({
    books,
    present:(hit,tr)=>presentHit(hit,tr),
    suggest:(hit,tr)=>suggestHit(hit,tr),
    /* "…now verse 25": use the current Scripture, or the staged preview if none is live */
    gotoVerse:(verse,verseEnd,tr,bookHint)=>{
      const cur=state.ministry.current||state.ministry.preview;
      if(bookHint==null&&(!cur||cur.book==null))return null;
      const book=bookHint==null?cur.book:bookHint;
      const chapter=bookHint!=null&&cur?.book!==bookHint?1:(cur?.chapter||1);
      return presentHit({book,chapter,verse,verseEnd:verseEnd||null},tr||cur?.translation||state.reader.translation);
    },
    next:()=>minStep(1,true),
    prev:()=>minStep(-1,true),
    blank:async()=>{const c=state.ministry.current||state.ministry.preview;if(!c)return{ok:false,error:'Choose a Scripture or sermon point first'};const sent=await sendPresentation({...c,blank:true});return sent?{ok:true}:state.ministry.hold?{ok:true,staged:true}:{ok:false,error:'Could not blank the audience display'}},
    show:async()=>{const c=state.ministry.current||state.ministry.preview;if(!c)return{ok:false,error:'Choose a Scripture or sermon point first'};const sent=await sendPresentation({...c,blank:false});return sent?{ok:true}:state.ministry.hold?{ok:true,staged:true}:{ok:false,error:'Could not restore the audience display'}},
    isHeld:()=>state.ministry.hold,
    notify:toast,
  });
}
async function openMinistrySearch(){
  modal(`<div class="modal-head"><div><h2>Choose Scripture</h2><p>Preview a verse, range, or whole chapter before it reaches the audience.</p></div><button class="close-btn" data-close>×</button></div><form id="minRefForm"><div class="field"><label>Scripture reference</label><input id="minRef" placeholder="John 3:16 · jn 3 16 · 1 John 2:5 · Psalm 23"/></div><div class="field" style="margin-top:12px"><label>Translation</label><select id="minTr">${translationOptions(state.reader.translation)}</select></div><div class="modal-actions"><button type="button" class="secondary-btn" id="queueRef">Add to queue</button><button class="primary-btn">Preview passage</button></div></form>`);
  const resolveInput=async()=>{
    const raw=$('#minRef').value.trim(),p=parseRef(raw);
    if(!p){toast(`Could not recognise “${raw}” — try a form like John 3:16 or jn 3 16`,'error');return null}
    const v=await getPassage(p,$('#minTr').value);
    if(!v)toast(`${books[p.book].name} ${p.chapter}${p.verse?':'+p.verse:''} is outside this chapter`,'error');
    return v;
  };
  $('#minRefForm').onsubmit=async e=>{e.preventDefault();const v=await resolveInput();if(!v)return;stagePresentation(v);closeModal();toast(`${v.ref} staged in Preview`,'success')};
  $('#queueRef').onclick=async()=>{const v=await resolveInput();if(!v)return;const ok=window.KingdomPresenterState.enqueue(state.ministry,previewItem(v));save();renderMinistryLists();closeModal();toast(ok?`${v.ref} added to the queue`:'That Scripture is already queued',ok?'success':'')};
}
async function minStep(d,quiet){
  const m=state.ministry;
  const basis=m.hold?(m.preview||m.current):(m.current||m.preview);
  if(basis?.kind==='slide'){
    if(d>0){
      if(m.hold){const next=m.queue[0];if(next){stagePresentation(next);return{ok:true,staged:true}}return{ok:false,error:'Queue a point to preview next'}}
      return publishNextQueued();
    }
    const previous=m.history[0];if(!previous)return{ok:false,error:'No earlier live item in history'};
    if(m.hold){stagePresentation(previous);return{ok:true,staged:true}}
    const sent=await sendPresentation(previous,{force:true});
    return sent?previous:{ok:false,error:'Could not restore the earlier item'};
  }
  if(!hub().isLive(hubState)||m.hold||!m.current||m.current.book==null)return localStep(d,quiet);
  const out=await sessionAction({type:d>0?'next':'prev'});
  if(!out||out.ok!==true){
    const error=out&&out.error||'Could not reach the ministry hub';
    if(!quiet)toast(error,'error');
    return{ok:false,error};
  }
  const updated=await syncFromHub();
  if(!updated){
    const error='The ministry hub changed, but its presentation could not be confirmed';
    if(!quiet)toast(error,'error');
    return{ok:false,error};
  }
  if(quiet){updateMinistryPreview(state.ministry.preview);updateMinistryLive(state.ministry.current)}
  else renderMinistry();
  return updated;
}
/* Local equivalent of next/prev, crossing chapter and book boundaries. */
async function localStep(d,quiet){
  const m=state.ministry,cur=m.hold?(m.preview||m.current):(m.current||m.preview);
  const fail=error=>{if(!quiet)toast(error,'error');return{ok:false,error}};
  if(!cur||cur.book==null)return fail('Choose a Scripture passage first');
  const tr=cur.translation||state.reader.translation;
  try{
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
    const sent=await sendPresentation(next);
    if(!sent&&!m.hold)return fail('Could not send the verse to the display');
    if(quiet){updateMinistryPreview(state.ministry.preview);updateMinistryLive(state.ministry.current)}
    else renderMinistry();
    return sent?next:{ok:true,staged:true};
  }catch(error){return fail(error.message||'Could not load the next Scripture verse')}
}
function acceptHubPresentation(p,remoteHold){
  const m=state.ministry,previous=m.current,staged=m.preview;
  const pending=!!(staged&&(!previous||window.KingdomPresenterState.key(staged)!==window.KingdomPresenterState.key(previous)));
  const live=p&&(p.ref||p.kind==='slide')?window.KingdomPresenterState.publish(m,p):null;
  if(remoteHold!==undefined)m.hold=!!remoteHold;
  if(pending&&live&&window.KingdomPresenterState.key(staged)!==window.KingdomPresenterState.key(live))m.preview=staged;
  else if(live){if(p.theme)m.theme=p.theme;if(p.church)m.church=p.church}
  save();
  updateMinistryLive(m.current);
  if(!pending)updateMinistryPreview(m.preview);
  renderMinistryLists();
  return live;
}
async function syncFromHub(){
  if(!sessionCode)return null;
  try{
    const d=await(await fetch('/api/session/status',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({code:sessionCode})})).json();
    return acceptHubPresentation(d.presentation,d.hold);
  }catch{}
  return null;
}
function watchPresenterStream(){
  if(!sessionCode||!window.EventSource)return;
  if(presenterEvents){try{presenterEvents.close()}catch{}presenterEvents=null}
  presenterEvents=new EventSource('/api/stream?code='+encodeURIComponent(sessionCode));
  presenterEvents.addEventListener('hello',e=>{try{const d=JSON.parse(e.data);acceptHubPresentation(d.presentation,d.hold)}catch{}});
  presenterEvents.addEventListener('presentation',e=>{try{acceptHubPresentation(JSON.parse(e.data))}catch{}});
  presenterEvents.addEventListener('hold',e=>{try{state.ministry.hold=!!JSON.parse(e.data).hold;save();updateMinistryLive(state.ministry.current)}catch{}});
}
async function sendPresentation(v,{force=false}={}){
  if(!v)return false;
  const m=state.ministry,now=Date.now();
  const candidate={...v,theme:v.theme||m.theme,church:v.church||m.church,ts:now};
  if(m.hold&&!force){stagePresentation(candidate);return false}
  if(sessionCode&&force&&m.hold){
    const released=await sessionAction({type:'hold',hold:false});
    if(!released){stagePresentation(candidate);toast('The hub could not confirm that output hold was released','error');return false}
    if(released.ok===false){toast(released.error||'Could not release output hold','error');return false}
  }
  let hubReply=null;
  if(sessionCode){
    hubReply=await sessionAction({type:'presentation',payload:candidate});
    if(hubReply?.ok===false){
      if(/on hold/i.test(hubReply.error||'')){m.hold=true;stagePresentation(candidate)}
      toast(hubReply.error||'The ministry hub rejected this slide','error');return false;
    }
  }
  const live=window.KingdomPresenterState.publish(m,candidate,now);
  if(!live)return false;
  const payload={...live,theme:live.theme||m.theme,church:live.church||m.church,ts:now};
  save();
  localStorage.setItem('kingdomPresentation',JSON.stringify(payload));
  /* A live hub drives every paired device; BroadcastChannel covers same-device displays. */
  try{new BroadcastChannel('kingdom-presentation').postMessage(payload)}catch{}
  updateMinistryPreview(live);updateMinistryLive(live);renderMinistryLists();
  if(sessionCode&&!hubReply)toast('Sent on this device, but the ministry hub did not confirm the update','error');
  return true;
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
let sessionCode=null,netInfo=null,hubState='checking',sessionError='',presenterEvents=null;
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
function liveHubCardHtml(){
  const url=liveHubLink();
  return `<section class="card connect-card live-hub-card">
  <div class="section-head" style="margin:0 0 14px">
    <div><h2>Live Ministry Hub</h2><p>Render service for phone pairing and live Bible presentation</p></div>
    <span class="pill">Render hub</span>
  </div>
  <div class="connect-body"><div class="connect-info" style="width:100%">
    <p class="hub-lead">This static reader cannot create a service code. Open the Render hub before starting the presentation, then use the QR and display URL from that same hub.</p>
    <div class="hub-actions">
      <a class="primary-btn small-btn" href="${esc(url)}" target="_blank" rel="noopener" id="openLiveHub">Open Live Ministry Hub</a>
      <button class="secondary-btn small-btn" id="copyLiveHub">Copy live link</button>
    </div>
    <p class="hint">If Render is waking up, wait briefly and reload the new tab; this reader remains available.</p>
  </div></div></section>`;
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
    return `${liveHubCardHtml()}${offlineCard}`;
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
      ${!ready?`<div class="hub-actions" style="margin-top:12px"><button class="primary-btn small-btn" id="hubRetry">${sessionCode?'Check again':'Retry pairing'}</button><a class="secondary-btn small-btn" href="${esc(liveHubLink())}" target="_blank" rel="noopener">Open Live Ministry Hub</a></div>`:''}
      <p class="hint" id="netHint">${esc(phoneHint)}</p>
    </div>
  </div></section>`;
}
function bindConnectCard(){
  const goLive=$('#openLiveHub');
  if(goLive)goLive.onclick=openLiveHub;
  const liveBtn=$('#copyLiveHub');
  if(liveBtn)liveBtn.onclick=()=>copyText(liveHubLink(),'Live ministry link copied');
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
}
function bindTimer(){let sec=0,id=null;const out=$('#serviceTimer'),draw=()=>out.textContent=new Date(sec*1000).toISOString().slice(11,19);$('#timerStart').onclick=e=>{if(id){clearInterval(id);id=null;e.target.textContent='Start timer'}else{id=setInterval(()=>{sec++;draw()},1000);e.target.textContent='Pause'}};$('#timerReset').onclick=()=>{sec=0;draw()}}
function openGuide(type){const vm=type==='vMix';modal(`<div class="modal-head"><div><h2>Use KINGDOM BIBLE with ${type}</h2><p>Browser-source quick start</p></div><button class="close-btn" data-close>×</button></div><div class="guide-steps">${(vm?['Create or open the Ministry Mode session.','Copy the browser-source URL.','Open vMix and choose Add Input → Web Browser.','Paste the URL and set 1920 × 1080.','Open the audience display or presenter control.','Search Scripture and send verses live.']:['Create or open the Ministry Mode session.','Copy the browser-source URL.','In OBS, add a Browser Source.','Paste the URL and set 1920 × 1080.','For transparency, choose the Transparent theme.','Use Presenter Control to send verses live.']).map(x=>`<div class="guide-step">${x}</div>`).join('')}</div><div class="notice" style="margin-top:15px">${vm?'<strong>Readability:</strong> For a full-frame Scripture slide, set Zoom, Zoom X, and Zoom Y to 1.00 and Pan X/Y to 0.00 in the Browser input’s Position tab. Lower Zoom values shrink the whole input. For picture-in-picture, keep the camera on a separate layer. ':''}The presentation route contains no controls and is suitable for capture. Keep this control page private.</div>`)}
/* ---------- audience display (vMix / OBS capture surface) ----------
   The stage is a fixed viewport that must never scroll or crop: a verse that runs off
   the bottom is a bug on a projector. Fitting happens in two stages.
   1. Search the font size (binary search) down to a readability floor, so ordinary
      passages stay as large as possible.
   2. If even the floor overflows — a whole chapter in a small browser source, say —
      scale the whole block down uniformly with a transform, which is the only way to
      keep long text inside the frame without making it unreadably small line-by-line.
   Measuring scrollHeight after each trial keeps this reliable across the different
   engines vMix and OBS ship. */
function fitText(box,stage,maxPx,minPx){
  const quote=box.querySelector('blockquote');
  if(!quote)return 0;
  box.style.transform='';
  quote.style.fontSize='';
  /* the block must fit inside the stage minus the citation and brand gutters */
  const cs=getComputedStyle(stage);
  const chrome=(parseFloat(cs.paddingTop)||0)+(parseFloat(cs.paddingBottom)||0)
    +(box.querySelector('cite')?.offsetHeight||0)+(stage.querySelector('.presentation-brand')?.offsetHeight||0);
  const budget=Math.max(80,stage.clientHeight-chrome-(stage.clientHeight*0.06));
  let hi=Math.min(maxPx,parseFloat(getComputedStyle(quote).fontSize)||maxPx);
  let lo=minPx;
  if(quote.scrollHeight>budget){
    for(let i=0;i<8&&hi-lo>1;i++){
      const mid=(hi+lo)/2;
      quote.style.fontSize=mid+'px';
      if(quote.scrollHeight<=budget)lo=mid;else hi=mid;
    }
    quote.style.fontSize=lo+'px';
  }else quote.style.fontSize=hi+'px';
  /* stage 2: the floor did not save us, so scale the rendered block to the frame.
     The 0.995 keeps sub-pixel rounding on the safe side of the budget. */
  const used=box.scrollHeight;
  if(used>budget){
    const k=Math.max(0.2,(budget/used)*0.995);
    box.style.transform='scale('+k.toFixed(4)+')';
  }
  return parseFloat(quote.style.fontSize);
}
async function renderPresentation(){
    const DEBUG=/[?&]debug=1/.test(location.search);
    document.body.className='presentation-body'+(DEBUG?' is-debug':'');
    document.body.innerHTML=`<div class="presentation-stage royal" id="stage"><div class="presentation-status" id="stageStatus"></div><div class="presentation-verse" id="stageVerse"><blockquote>Waiting for Scripture…</blockquote><cite>KINGDOM BIBLE</cite></div><div class="presentation-brand" id="stageBrand">KINGDOM BIBLE</div><div class="presentation-hint" id="stageHint"></div></div>`;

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
      stage.className='presentation-stage '+(p.theme||'royal');
      /* the keying theme must clear the body too or vMix composites #020617 behind the verse */
      document.body.className='presentation-body'+(p.theme==='transparent'?' is-key':'')+(DEBUG?' is-debug':'');
      brand.textContent=p.church||'KINGDOM BIBLE';
      if(p.blank||(!p.text&&p.kind!=='slide')){
        verseBox.innerHTML='<blockquote></blockquote><cite></cite>';
        verseBox.classList.toggle('is-blank',true);
        verseBox.classList.toggle('is-slide',false);
        verseBox.classList.toggle('is-multiverse',false);
      }else if(p.kind==='slide'){
        const body=esc(p.text||'').replace(/\n/g,'<br>');
        verseBox.classList.toggle('is-blank',false);
        verseBox.classList.toggle('is-slide',true);
        verseBox.classList.toggle('is-multiverse',false);
        verseBox.innerHTML=`<div class="presentation-slide-copy"><span class="presentation-slide-label">${esc(p.label||'SERMON POINT')}</span><blockquote>${esc(p.title||'Sermon point')}</blockquote>${body?`<p>${body}</p>`:''}</div><cite>${esc(p.ref||'Sermon notes')}</cite>`;
      }else{
        const vs=Array.isArray(p.verses)&&p.verses.length?p.verses:null;
        const body=vs?vs.map(v=>`<sup class="vnum">${v.n}</sup>${esc(v.text)}`).join(' '):esc(p.text);
        verseBox.classList.toggle('is-blank',false);
        verseBox.classList.toggle('is-slide',false);
        verseBox.classList.toggle('is-multiverse',!!vs);
        verseBox.innerHTML=`<blockquote>“${body}”</blockquote><cite>${esc(p.ref||p.label||'')} · ${esc(TR[p.translation]||String(p.translation||'').toUpperCase())}</cite>`;
      }
      /* shrink long passages so nothing is ever cropped by the capture frame */
      fit(Object.assign({},p,{multiverse:Array.isArray(p.verses)&&p.verses.length>1}));
    };
    /* vMix and OBS resize the browser input live; re-fit so nothing is ever cropped */
    let fitTimer=null;
    addEventListener('resize',()=>{clearTimeout(fitTimer);fitTimer=setTimeout(()=>fit({multiverse:verseBox.classList.contains('is-multiverse')}),120)});

    const code=new URLSearchParams(location.search).get('code')||localStorage.getItem('kingdomCode');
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
      hint.textContent='Session code not recognised — showing saved verse';
    }
    /* single-PC fallback (no service code in use) */
    try{
      const d=await(await fetch('/api/state')).json();
      if(d.presentation&&d.presentation.text)apply(d.presentation);
      else{const x=localStorage.getItem('kingdomPresentation');if(x)apply(JSON.parse(x))}
    }catch{const x=localStorage.getItem('kingdomPresentation');if(x)apply(JSON.parse(x))}
    window.addEventListener('storage',e=>{if(e.key==='kingdomPresentation')apply(JSON.parse(e.newValue))});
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
function bindProfileSignOutButton(button){
  if(!button)return;
  let pending=false;
  const label=button.textContent;
  button.onclick=async()=>{
    if(pending||button.disabled)return;
    pending=true;
    button.disabled=true;
    button.textContent='Signing out…';
    try{
      await window.KingdomPremium?.signOut?.();
      toast('Signed out','success');
    }finally{
      pending=false;
      button.disabled=false;
      button.textContent=label;
    }
  };
}
function renderProfile(){setTitle('Profile & Settings');const saved=Object.keys(state.bookmarks);const acct=accountState,refLink=profileReferralLink(acct);$('#main').innerHTML=`<div class="page"><div class="card profile-header"><label class="avatar avatar-upload" title="Upload profile photo">${avatarMarkup()}<input id="profileAvatar" type="file" accept="image/png,image/jpeg,image/webp" hidden></label><div style="flex:1"><h1>${esc(displayName())}</h1><p>${acct.signedIn?'Signed in as '+esc(acct.email||''):'Local profile · Personal data stored on this device'}</p></div><div style="display:flex;gap:8px;flex-wrap:wrap"><button class="secondary-btn" id="editProfile">Edit profile</button>${(acct.avatar||state.profile.avatar)?'<button class="secondary-btn" id="removeAvatar">Remove photo</button>':''}</div></div><div class="profile-layout" style="margin-top:18px"><nav class="card settings-nav"><button class="active">Overview</button><button>Appearance</button><button>Reading</button><button>Privacy</button><button>Data</button></nav><section class="card settings-content"><div class="eyebrow">YOUR LIBRARY</div><div class="home-stats" style="margin:15px 0 25px"><div class="stat-card"><div><strong>${state.chaptersRead.length}</strong><small>chapters</small></div></div><div class="stat-card"><div><strong>${saved.length}</strong><small>saved</small></div></div><div class="stat-card"><div><strong>${Object.keys(state.highlights).length}</strong><small>highlights</small></div></div><div class="stat-card"><div><strong>${Object.keys(state.notes).length}</strong><small>notes</small></div></div></div><div class="eyebrow">APPEARANCE</div><div class="setting-row"><div><h3>Theme</h3><p>Choose a comfortable reading environment.</p></div><div class="theme-options">${['light','dark','sepia','amoled','contrast'].map(t=>`<button class="theme-swatch ${state.profile.theme===t?'active':''}" data-theme-pick="${t}">${t[0].toUpperCase()+t.slice(1)}</button>`).join('')}</div></div><div class="setting-row"><div><h3>Preferred translation</h3><p>Only public-domain translations are included.</p></div><select class="reader-select" id="profileTr">${translationOptions(state.profile.translation)}</select></div><div class="setting-row" id="profileInstallRow"><div><h3>Install KINGDOM BIBLE</h3><p>Add it to your home screen for offline access. No separate download is needed.</p></div><button class="secondary-btn" id="profileInstall">How to install</button></div><div class="eyebrow" style="margin-top:25px">MEMBERSHIP & SUPPORT</div><div class="setting-row"><div><h3>Kingdom Bible Pro</h3><p>${acct.role==='admin'?'Administrator access is complimentary. Referral rewards and withdrawals are available to standard member accounts.':'Start your 30-day trial, choose a plan, earn referral rewards, and manage withdrawals.'}</p></div><button class="primary-btn small-btn" id="profileUpgrade">${acct.role==='admin'?'View access':'View plans'}</button></div>${acct.signedIn?`<div class="setting-row"><div><h3>Account</h3><p>Signed in as ${esc(acct.email||'')}. Signing out removes this session from this browser.</p></div><button class="secondary-btn small-btn" id="profileSignOut">Sign out</button></div>`:''}${profileReferralMarkup(acct,refLink)}<div class="setting-row"><div><h3>Questions or enquiries</h3><p>Contact support directly on WhatsApp.</p></div><button class="secondary-btn small-btn" id="profileWhatsApp">WhatsApp</button></div><div class="eyebrow" style="margin-top:25px">HELP & SETUP</div><div class="setting-row"><div><h3>User Manual</h3><p>Learn navigation, reading, search, ministry, Voice Mode, remote control, and presentation setup.</p></div><button class="secondary-btn" id="profileManual">Open manual</button></div><div class="eyebrow" style="margin-top:25px">PRIVACY & DATA</div><div class="setting-row"><div><h3>Local-first privacy</h3><p>Notes, prayers, bookmarks, and history remain in this browser.</p></div><span class="pill"><span class="status-dot"></span> Private</span></div><div class="setting-row"><div><h3>Export personal data</h3><p>Download your profile data as JSON.</p></div><button class="secondary-btn" id="exportData">Export</button></div><div class="setting-row"><div><h3>Cloud account & sync</h3><p>${acct.role==='admin'?'Administrator access is available on this account; referral wallets belong to standard member accounts.':acct.signedIn?'Your account, profile photo and referral wallet follow you when you sign in on another device.':'Sign in to carry your profile photo and referral wallet across devices.'}</p></div><span class="pill"><span class="status-dot${acct.signedIn?'':' off'}"></span> ${acct.signedIn?'Connected':'Not signed in'}</span></div><div class="setting-row"><div><h3>Clear local data</h3><p>Permanently remove personal activity from this browser.</p></div><button class="danger-btn small-btn" id="clearData">Clear</button></div></section></div></div>`;$('#editProfile').onclick=openEditProfile;$$('[data-theme-pick]').forEach(b=>b.onclick=()=>{state.profile.theme=b.dataset.themePick;save();renderProfile()});$('#profileTr').onchange=e=>{state.profile.translation=e.target.value;state.reader.translation=e.target.value;save();toast('Preferred translation updated')};$('#profileInstall').onclick=installApp;updateInstallControls();$('#profileManual').onclick=openManual;$('#profileUpgrade').onclick=()=>window.KingdomPremium?.open();
  /* Sign-out lives on Profile because that is where a signed-in reader looks for
     it. It used to exist only inside the plan modal, which is one extra tap away
     and easy to miss entirely. */
  const so=$('#profileSignOut');
  bindProfileSignOutButton(so);
  const pw2=$('#profileWhatsApp');if(pw2)pw2.onclick=()=>window.open(window.KingdomPremium?.supportText?.()||'https://wa.me/2348134438808?text=Hello%20KINGDOM%20BIBLE%20support','_blank','noopener');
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
function confirmClear(){modal(`<div class="modal-head"><div><h2>Clear local data?</h2><p>This cannot be undone.</p></div><button class="close-btn" data-close>×</button></div><p>This permanently removes bookmarks, notes, highlights, prayer entries, reading progress, and settings from this browser.</p><div class="modal-actions"><button class="secondary-btn" data-close>Cancel</button><button class="danger-btn" id="confirmClear">Clear everything</button></div>`);$('#confirmClear').onclick=()=>{localStorage.removeItem(LS);state=cloneDefault();save();closeModal();navigate('home');toast('Local data cleared')}}

/* MEMORY, COMMANDS, PWA */
function openMemory(v){let step=0;const words=v.text.split(' ');const draw=()=>{const hidden=words.map((w,i)=>step===0?w:step===1&&i%4===0?'_____':step===2&&i%2===0?'_____':step>=3?'_____':w).join(' ');modal(`<div class="modal-head"><div><div class="eyebrow">MEMORY PRACTICE · STEP ${step+1} OF 4</div><h2>${esc(v.ref)}</h2></div><button class="close-btn" data-close>×</button></div><div class="selected-passage" style="font:21px/1.9 var(--scripture)">${esc(hidden)}</div><p style="color:var(--muted);font-size:12px">${['Read the verse aloud slowly.','Recall the missing words.','More words are now hidden.','Recite the entire verse from memory.'][step]}</p><div class="modal-actions"><button class="secondary-btn" id="memoryReveal">Reveal</button><button class="primary-btn" id="memoryNext">${step===3?'Finish':'Next step'}</button></div>`);$('#memoryReveal').onclick=()=>{$('.selected-passage').textContent=v.text};$('#memoryNext').onclick=()=>{if(step<3){step++;draw()}else{closeModal();toast('Practice complete — keep returning to the Word','success')}}};draw()}
function openManual(){modal(`<div class="modal-head"><div><div class="eyebrow">KINGDOM BIBLE · USER MANUAL</div><h2>Read, study, and present the Word</h2><p>A practical guide for the reader, ministry team, and presentation operator.</p></div><button class="close-btn" data-close>×</button></div><div class="manual-content">
  <section><h3>Navigation</h3><p>Use the sidebar on desktop or the bottom navigation on a phone. Home gives you today’s activity; Bible opens the reader; Study, Prayer, Devotional, Plans, Ministry, and Profile keep those tools one tap away. The top search button opens the command palette.</p><p><strong>Keyboard:</strong> press <kbd>Ctrl</kbd> + <kbd>K</kbd> (or <kbd>⌘ K</kbd> on Mac) for navigation, recent searches, and this manual. The quick-action <strong>+</strong> button is available on smaller screens.</p></section>
  <section><h3>Reading the Bible</h3><p>Open <strong>Bible</strong>, choose a book and chapter, then select KJV, ASV, WEB, BSB, DBY, YLT, or GNV. Use the chapter arrows to move through the canon. Reader settings control font, size, line spacing, and theme.</p><p>Select a verse to bookmark it, highlight it, add a note, share it, or use it to start a prayer. Your reading activity and personal notes stay in this browser.</p></section>
  <section><h3>Search and Scripture references</h3><p>Search by words or phrases in <strong>Search</strong>. You can also type references such as <strong>John 3:16</strong>, <strong>Jn 3 16</strong>, <strong>1 John 2:5</strong>, a range, or a whole chapter. Select a result to open it in the reader. Recent searches are available from the <kbd>Ctrl</kbd> + <kbd>K</kbd> palette.</p></section>
  <section><h3>Ministry setup</h3><p>Open <strong>Ministry</strong> to set the church name, translation, display theme, and live service. Choose <strong>Change Scripture</strong> to send a verse, range, or chapter to the audience display. <strong>Open audience display</strong> opens a clean capture surface; <strong>Copy browser-source URL</strong> copies the coded display address.</p><p>For online phone control, open the Render ministry hub and start Ministry Mode there. For a same-Wi-Fi/offline service, run <code>npm start</code> on the ministry computer and open its LAN address. For microphone use, the page must be <code>https://</code> or localhost.</p></section>
  <section><h3>Voice Preacher Mode</h3><p>On the Ministry page, open Voice Preacher Mode in Chrome or Edge, allow the microphone, and tap the mic. It scans interim speech frames: a complete book, chapter, and verse can reach the display while you keep speaking. Untick instant send if an operator should approve each reference first.</p><p><strong>Mic troubleshooting:</strong> If the wrong mic is selected, open the browser site settings and choose the intended microphone, not a webcam or a disconnected headset. In Windows/macOS sound settings, select the real input or the correct Voicemeeter output, confirm the input meter moves, and close other apps holding the mic. In Voicemeeter, check the hardware input, routing bus, mute buttons, and sample rate; then reload the page and allow the microphone again.</p><p><strong>Secure page:</strong> microphone access requires <code>https://</code> or <code>http://localhost</code>. A plain <code>http://192.168.x.x</code> LAN address cannot use Voice Mode. The phone remote can still use the LAN address.</p></section>
  <section><h3>Phone remote and QR pairing</h3><p>Start a live session in Ministry. Scan the QR code shown in <strong>Connect a phone remote</strong>, or type the full phone link, then enter the 4–6 character service code. On Render, the phone can connect over Wi-Fi or mobile data; for a local hub, keep the phone and ministry computer on the same Wi-Fi. The remote can send Scripture, move to the next or previous verse, blank the display, and change the look.</p><p>If it will not connect, turn off guest-network client isolation and allow Node.js through the computer’s firewall on the displayed port. Do not use <code>localhost</code> on the phone: it means the phone itself.</p></section>
  <section><h3>Pro membership, referrals, and support</h3><p>Choose <strong>Try Pro free</strong> on Home or open Profile → <strong>View plans</strong>. Every new account starts with 30 days; the app warns you when seven days remain. Plans are monthly and payments are processed through Paystack. The referral code in your account can earn ₦100 for a verified signup and 10% of the referred user’s first successful subscription payment. Wallet withdrawals start at ₦1,000, are reviewed by the administrator, and target payment within three working days.</p><p>Use <strong>WhatsApp support</strong> for enquiries, billing, privacy, or refund questions. Holding the Kingdom Bible logo for 2.5 seconds opens the admin sign-in page; only the configured administrator credentials can enter.</p></section>
  <section><h3>vMix and OBS</h3><p>In Ministry, copy the <strong>browser-source URL</strong>. In vMix choose <strong>Add Input → Web Browser</strong>; in OBS add a <strong>Browser Source</strong>. Paste the URL, use 1920 × 1080, and keep the service code in the URL. Do not paste a localhost address into vMix or OBS when they run on another machine.</p><p>Use the Transparent theme for a keyed overlay. The presentation route has no controls and is designed for capture; keep the presenter control page private.</p></section>
</div>`,'manual-modal')}
function openCommand(){const items=[...NAV,...QUICK.filter(q=>!NAV.some(n=>n[0]===q[0])),['manual','ℹ','User Manual']];modal(`<input class="command-input" id="commandInput" placeholder="Search Scripture or go to a feature"/><div class="command-results" id="commandResults"><div class="command-group">NAVIGATE</div>${items.map(x=>x[0]==='manual'?`<button class="command-item" data-cmanual><span>${x[1]}</span><strong>${x[2]}</strong><small>Open</small></button>`:`<button class="command-item" data-croute="${x[0]}"><span>${x[1]}</span><strong>${x[2]}</strong><small>Open</small></button>`).join('')}<div class="command-group">RECENT SEARCHES</div>${state.history.slice(0,4).map(x=>`<button class="command-item" data-csearch="${esc(x)}"><span>⌕</span><strong>${esc(x)}</strong><small>Search</small></button>`).join('')}</div>`,'command-modal');const input=$('#commandInput');input.oninput=()=>{const q=input.value.toLowerCase();$$('.command-item').forEach(x=>x.hidden=!x.textContent.toLowerCase().includes(q))};$$('[data-croute]').forEach(b=>b.onclick=()=>navigate(b.dataset.croute));$$('[data-cmanual]').forEach(b=>b.onclick=openManual);$$('[data-csearch]').forEach(b=>b.onclick=()=>{searchState.query=b.dataset.csearch;navigate('search');setTimeout(()=>performSearch(b.dataset.csearch),50)});input.onkeydown=e=>{if(e.key==='Enter'&&input.value.trim()){searchState.query=input.value.trim();navigate('search');setTimeout(()=>performSearch(input.value.trim()),50)}}}
function openQuick(){if($('.quick-menu')){closeModal();return}modal(`<div class="eyebrow" style="padding:8px">QUICK ACTIONS</div>${[['search','⌕','Search Bible'],['prayer','♧','Start prayer'],['bible','✏','Add Scripture note'],['study','✦','Start study'],['ministry','▣','Start presentation']].map(x=>`<button data-route="${x[0]}"><span>${x[1]}</span>${x[2]}</button>`).join('')}`,'quick-menu')}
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
