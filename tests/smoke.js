#!/usr/bin/env node
const fs=require('fs'),path=require('path'),assert=require('assert');
const root=path.join(__dirname,'..'),pub=path.join(root,'public');
const sumVerses=books=>books.reduce((n,b)=>n+b.reduce((m,c)=>m+c.length,0),0);
const translations=['kjv','asv','web','bsb','dby','ylt','gnv'];
const must=['index.html','styles.css','app.js','sw.js','manifest.json','offline.html','assets/logo.png','data/books.json',...translations.map(tr=>`data/bible_${tr}.json`)];
for(const f of must)assert(fs.existsSync(path.join(pub,f)),`Missing ${f}`);
const books=JSON.parse(fs.readFileSync(path.join(pub,'data/books.json'))).books;
assert.equal(books.length,66);assert.equal(books.reduce((n,b)=>n+b.chapters,0),1189);
const expectedVerseSlots={kjv:31102,asv:31102,web:31103,bsb:31102,dby:31102,ylt:31102,gnv:31090};
for(const tr of translations){const d=JSON.parse(fs.readFileSync(path.join(pub,`data/bible_${tr}.json`)));assert.equal(d.books.length,66);assert.equal(d.books.length,books.length);assert(d.books[42][2][15].length>20,`${tr} John 3:16 missing`);assert.equal(sumVerses(d.books),expectedVerseSlots[tr],`${tr} verse numbering/coverage changed unexpectedly`)}
const kjv=JSON.parse(fs.readFileSync(path.join(pub,'data/bible_kjv.json')));assert.equal(kjv.books.flat(2).length,31102);assert(kjv.books[0][0][0].startsWith('In the beginning'));
const x=JSON.parse(fs.readFileSync(path.join(pub,'data/xrefs/22.json')));assert(x['Isaiah 53:5']?.some(r=>r.startsWith('1 Peter')));
const html=fs.readFileSync(path.join(pub,'index.html'),'utf8'),app=fs.readFileSync(path.join(pub,'app.js'),'utf8');assert(html.includes('KINGDOM BIBLE'));assert(app.includes('renderBible'));assert(app.includes('renderMinistry'));
const confirmationEmail=fs.readFileSync(path.join(root,'supabase/templates/confirm-signup.html'),'utf8'),recoveryEmail=fs.readFileSync(path.join(root,'supabase/templates/recovery.html'),'utf8');for(const [name,template]of [['confirmation',confirmationEmail],['recovery',recoveryEmail]]){assert.match(template,/KINGDOM BIBLE/);assert(template.includes('/assets/logo.png'));assert(template.includes('{{ .ConfirmationURL }}'),`Supabase ${name} template must preserve the secure link`)}
const emailPreferenceScript=fs.readFileSync(path.join(pub,'email-preferences.js'),'utf8'),emailPreferenceSw=fs.readFileSync(path.join(pub,'sw.js'),'utf8');assert(html.includes('/email-preferences.js')&&emailPreferenceSw.includes("'/email-preferences.js'"),'email preferences must be loaded and cached offline');assert(emailPreferenceScript.includes('celebrationUnsubscribeToken')&&emailPreferenceScript.includes('productUpdatesUnsubscribeToken'),'campaign opt-ins create one-click unsubscribe tokens');assert(emailPreferenceScript.includes('Birthday is optional; only month and day are saved'),'birthday UI must not collect a birth year');assert(!/birthYear|birth_year/i.test(emailPreferenceScript),'no birth-year field or persisted birth-year property may be introduced');assert(emailPreferenceScript.includes('if (celebration.checked || product.checked) prefs.timeZone = selectedZone'),'product-only opt-in must persist the recipient time zone too');
/* Audit every UTF-8 site asset (skip binary images/fonts) and the source xref notes
   so replacement glyphs cannot slip back into a page or its build input. */
const walkFiles=dir=>fs.readdirSync(dir,{withFileTypes:true}).flatMap(e=>{
  const f=path.join(dir,e.name);return e.isDirectory()?walkFiles(f):[f];
});
const binaryExts=new Set(['.png','.jpg','.jpeg','.webp','.gif','.ico','.mp4','.webm','.mov','.woff','.woff2','.ttf','.otf']);
const decodeUtf8=new (require('util').TextDecoder)('utf-8',{fatal:true});
for(const f of [...walkFiles(pub),path.join(root,'data/raw/xrefs_kjv.tsv')]){
  if(binaryExts.has(path.extname(f).toLowerCase()))continue;
  const src=decodeUtf8.decode(fs.readFileSync(f));
  assert(!/[\u007f-\u009f\ufffd]/.test(src),`${path.relative(root,f)} must not contain C1 controls or replacement glyphs`);
}
const swSrc0=fs.readFileSync(path.join(pub,'sw.js'),'utf8');

/* ---- ministry remote + vMix capture ---- */
assert(fs.existsSync(path.join(pub,'remote.html')),'Missing remote.html');
assert(fs.existsSync(path.join(pub,'remote.js')),'Missing remote.js');
assert(fs.existsSync(path.join(pub,'qr.js')),'Missing qr.js');
assert(fs.existsSync(path.join(pub,'hub-probe.js')),'Missing hub-probe.js');
assert(html.includes('/qr.js'),'index.html must load qr.js');
/* the probe must load before app.js: app.js reads window.KingdomHub on first paint */
assert(html.includes('/hub-probe.js'),'index.html must load hub-probe.js');
assert(html.indexOf('/hub-probe.js')<html.indexOf('/app.js'),'hub-probe.js must load before app.js');
assert(swSrc0.includes('/hub-probe.js'),'the service worker must precache hub-probe.js');
const remote=fs.readFileSync(path.join(pub,'remote.js'),'utf8');
for(const ep of ['/api/session/status','/api/remote/action','/api/verse','/api/stream']){
  assert(remote.includes(ep)||app.includes(ep),`remote flow missing ${ep}`);
}
const css=fs.readFileSync(path.join(pub,'styles.css'),'utf8');
assert(css.includes('user-select:none'),'presentation capture must block text selection');
assert(css.includes('body.presentation-body'),'presentation capture styles missing');
assert(css.includes('transform-origin:center center'),'presentation block needs a transform origin for long-passage scaling');
assert(css.includes('body.presentation-body.is-debug'),'presentation status dot must be opt-in so it never renders into a vMix capture');
assert(css.includes('.remote-body'),'phone remote styles missing');
assert(css.includes('.connect-card'),'presenter connect card styles missing');
assert(app.includes('connectCardHtml')&&app.includes('drawQR'),'presenter QR wiring missing');

/* ---- back navigation: Backspace key + on-screen ‹ button ----
   .icon-btn paints display:grid, which out-specifies the UA rule for [hidden],
   so the button needs an explicit [hidden] rule or it shows on Home with
   nowhere to go. The depth stamp is what tells goBack() whether a previous
   in-app page exists — without it Backspace would walk out of the document. */
assert(html.includes('id="backBtn"'),'topbar must render the back button');
assert(html.indexOf('id="backBtn"')<html.indexOf('id="pageTitle"'),'the back button must precede the page title');
assert(html.includes('aria-label="Go to previous page"'),'back button needs an accessible name');
assert(css.includes('.back-btn[hidden]{display:none}'),'the back button must actually hide via [hidden]');
assert(app.includes("e.key==='Backspace'"),'Backspace must be wired to go back');
assert(app.includes('function goBack()'),'goBack() missing');
assert(app.includes('if(!accountState.signedIn||isShortcutTypingTarget(e.target))return;'),'Backspace and app shortcuts must never fire while the caret is in a field');
assert(app.includes('history.pushState({depth:'),'navigate() must stamp history depth so back knows the previous in-app page');
assert(app.includes('if(presenting())return;'),'back navigation must stay out of the presentation surface');

/* ---- shared reference engine + Voice Preacher Mode ---- */
assert(fs.existsSync(path.join(pub,'bible-ref.js')),'Missing bible-ref.js (shared reference engine)');
assert(fs.existsSync(path.join(pub,'voice.js')),'Missing voice.js (Voice Preacher Mode)');
assert(fs.existsSync(path.join(pub,'premium.js')),'Missing premium.js (accounts and subscriptions)');
assert(fs.existsSync(path.join(pub,'admin.html'))&&fs.existsSync(path.join(pub,'admin-portal.html'))&&fs.existsSync(path.join(pub,'admin.js')),'Missing static admin handoff or gated admin portal');
assert(fs.existsSync(path.join(pub,'privacy.html'))&&fs.existsSync(path.join(pub,'refund.html')),'Missing legal policy pages');
const serverPremiumSrc=fs.readFileSync(path.join(root,'server.js'),'utf8');
const openapi=JSON.parse(fs.readFileSync(path.join(pub,'openapi.json'),'utf8'));
for(const ep of ['/api/payments/initialize','/api/payments/verify','/api/payments/webhook'])assert(openapi.paths[ep],`OpenAPI must document ${ep}`);
for(const ep of ['/api/auth/register','/api/auth/login','/api/payments/initialize','/api/payments/webhook','/api/payments/verify','/api/wallet/withdraw','/api/admin/overview','/api/ai/ask','/api/speak'])assert(serverPremiumSrc.includes(ep),`premium endpoint missing ${ep}`);
assert(serverPremiumSrc.includes('PAYSTACK_SECRET_KEY')&&!serverPremiumSrc.includes('pk_live_15b415df90f55aed4082c964b0fcb61daa642d41'),'live payment credentials must never be hard-coded');
/* Paystack "pass fees to customers" makes the verified amount the GROSS the
   customer paid (Nigeria: 1.5% + NGN 100), so a Silver plan charges 263,960
   kobo instead of 250,000. An exact equality check silently rejected every real
   payment. Guard against that regression coming back. */
assert(!/Number\(d\.data\.amount\)\s*===\s*tx\.amount\s*\*\s*100/.test(serverPremiumSrc),'payment verify must not require Paystack amount to equal the plan price exactly (fees are added when the customer bears them)');
assert(/function validPaystackTransaction[\s\S]*amount>=Number\(tx\.amount\)\*100/.test(serverPremiumSrc),'payment verify and webhook must accept customer-paid Paystack fees while rejecting underpayment');
assert(serverPremiumSrc.includes("createHmac('sha512'")&&serverPremiumSrc.includes('timingSafeEqual(expected,supplied)'),'Paystack webhooks must verify the provider signature in constant time');
/* The administrator portal is protected by an authenticated admin session.
   Both the HTML shell and every admin API must fail closed for non-admin users. */
assert(/function adminGate\(req\)[\s\S]*?sessionRecord\(req\)[\s\S]*?s\.role!==?'admin'/.test(serverPremiumSrc),'admin access must require a session whose role is admin');
assert(/p==='\/admin'/.test(serverPremiumSrc)&&/adminGate\(req\)/.test(serverPremiumSrc),'the /admin page itself must be gated so outsiders cannot load the login form');
assert(/p==='\/admin-portal\.html'/.test(serverPremiumSrc),'the direct authenticated admin-shell path must be gated too');
assert(fs.readFileSync(path.join(pub,'admin.html'),'utf8').includes('https://kingdom-bible.onrender.com/?admin=1'),'the static admin page must link to the live, gated admin route');
assert(fs.readFileSync(path.join(pub,'admin-portal.html'),'utf8').includes('id=\"adminApp\"'),'the Node admin route must retain its private portal shell');
assert(serverPremiumSrc.includes('Administrator access required'),'admin APIs must reject non-admin sessions');
/* Account reset and deletion. Both are destructive, so both must be reachable only by
   their own explicit HTTP method — a GET that removes an account would be catastrophic
   (a prefetch, a crawler, or a link preview could wipe a paying member). */
assert(/resetUser&&req\.method==='POST'/.test(serverPremiumSrc),'an account reset must require POST');
assert(/deleteUser&&req\.method==='DELETE'/.test(serverPremiumSrc),'account deletion must require DELETE and must never answer a GET');
assert(serverPremiumSrc.includes('dropSessionsFor'),'reset and delete must end the account live sessions, or the change silently does nothing for a signed-in person');
assert(serverPremiumSrc.includes('administrator account cannot be deleted'),'the administrator account must be protected from deletion');
const adminJsSrc=fs.readFileSync(path.join(pub,'admin.js'),'utf8');
assert(adminJsSrc.includes("id:'email-updates'")&&adminJsSrc.includes('adminEmailUpdateForm')&&adminJsSrc.includes('/api/admin/email-updates'),'admins need a gated UI for writing and scheduling product/feature updates');
assert(adminJsSrc.includes('9:00 AM in their saved time zone'),'the scheduling UI must explain recipient-local 9:00 AM delivery');
assert(/data-action="reset-account"/.test(adminJsSrc)&&/data-action="delete-account"/.test(adminJsSrc),'the portal must render reset and delete controls on each account');
assert(/Type the member’s email to confirm/.test(adminJsSrc)&&/confirmEmail/.test(adminJsSrc),'deletion must require the operator to type the email, so a stray click cannot remove a paying member');
const premJsSrc=fs.readFileSync(path.join(pub,'premium.js'),'utf8');
assert(/Continue my free trial/.test(premJsSrc),'a trial user must be able to leave the plan screen and keep using the app');
assert(html.includes('/bible-ref.js'),'index.html must load bible-ref.js');
assert(html.includes('/devotionals.js'),'index.html must load devotionals.js (daily library)');
assert(html.indexOf('/devotionals.js')<html.indexOf('/app.js'),'devotionals.js must load before app.js');
assert(html.includes('/reading-plans.js')&&html.indexOf('/reading-plans.js')<html.indexOf('/app.js'),'reading-plans.js must load before app.js');
assert(html.includes('/voice.js'),'index.html must load voice.js');
assert(html.includes('/premium.js'),'index.html must load premium.js');
assert(html.indexOf('/bible-ref.js')<html.indexOf('/app.js'),'bible-ref.js must load before app.js');
assert(swSrc0.includes('/bible-ref.js')&&swSrc0.includes('/voice.js')&&swSrc0.includes('/premium.js'),'the service worker must precache the reference, voice, and premium modules');
assert(swSrc0.includes('/devotionals.js'),'the service worker must precache the devotionals bundle');
assert(swSrc0.includes('/reading-plans.js'),'the service worker must precache the reading-plan schedule');
assert(!swSrc0.includes('/admin.js'),'the service worker must not precache the server-only admin UI');
assert(app.includes('function devotionFor')&&app.includes('function todaysDevotional'),'app.js must rotate daily devotionals by track');
assert(app.includes('devotionalTrack'),'devotional youth/adult track preference must be wired');
assert(app.includes('id="devTrack"')&&app.includes('id="devPrev"')&&app.includes('id="devNext"'),'devotional page must keep the youth/adult switch plus Prev/Next day buttons');
assert(app.includes("devotionalTrack=track==='youth'?'adult':'youth'"),'the track button must actually switch youth/adult');
assert(app.includes('renderDevotional(offset-1)')&&app.includes('renderDevotional(offset+1)'),'Prev/Next must step backward/forward a day');
assert(css.includes('.dev-controls'),'dev-controls CSS must exist so the buttons survive the small-phone rule');
assert(/\.welcome-row \.dev-controls/.test(css),'devotional controls must be exempt from the ≤580px secondary-btn hide');
assert(app.includes('KingdomRef'),'app.js must use the shared reference engine');
assert(app.includes('bindVoice')&&app.includes('getPassage'),'Voice Mode + passage resolution wiring missing');
assert(app.includes('function openManual')&&app.includes('id=\"openManual\"'),'Ministry page must expose the User Manual');
assert(html.includes('data-admin-trigger')&&app.includes("location.href='/admin'"),'admin portal must use the long-hold logo entrance');
assert(app.includes('id=\"profileManual\"')&&app.includes('data-cmanual'),'Profile row and Ctrl+K palette must expose the User Manual');
for(const phrase of ['wrong mic','Voicemeeter','https://','localhost','vMix','OBS','QR'])assert(app.toLowerCase().includes(phrase.toLowerCase()),`User Manual missing ${phrase}`);
const voiceSrc=fs.readFileSync(path.join(pub,'voice.js'),'utf8');
assert(voiceSrc.includes('FUSE_MS=350')&&voiceSrc.includes('CHAPTER_HOLD_MS=1100'),'Voice Scripture lock fuse timings missing');
assert(voiceSrc.includes('dispatchKeys')&&voiceSrc.includes('dispatchKeys.add(key)'),'Voice dedupe key must lock at dispatch time');
const serverSrc1=fs.readFileSync(path.join(root,'server.js'),'utf8');
assert(serverSrc1.includes("require('./public/bible-ref.js')"),'server.js must use the shared reference engine');
/* Voice Preacher Mode needs the microphone for THIS origin only */
assert(serverSrc1.includes('microphone=(self)'),'server.js must allow microphone for Voice Preacher Mode');
const vercelConfig=JSON.parse(fs.readFileSync(path.join(root,'vercel.json'),'utf8'));
assert.strictEqual(vercelConfig.buildCommand,'node scripts/build-static.js','Vercel must build static legal contacts and the safe admin handoff');
assert.strictEqual(vercelConfig.outputDirectory,'dist','Vercel must serve the generated static output, not template files');
const vercelCfg=JSON.stringify(vercelConfig);
assert(vercelCfg.includes('microphone=(self)'),'vercel.json must allow microphone for Voice Preacher Mode');

/* Play Store sensitive-permission guard: no Notification.requestPermission anywhere */
for(const f of ['app.js','remote.js','sw.js']){
  const src=fs.readFileSync(path.join(pub,f),'utf8');
  assert(!/Notification\s*\.\s*requestPermission/.test(src),`${f} must not request notification permission (Play Store sensitive-permission warning)`);
}
assert(fs.existsSync(path.join(pub,'.well-known/assetlinks.json')),'Digital Asset Links missing (required for Play Store TWA verification)');
/* a placeholder fingerprint silently fails Play verification, so it must not ship */
const al=JSON.parse(fs.readFileSync(path.join(pub,'.well-known/assetlinks.json'),'utf8'));
assert(!/REPLACE_WITH|TODO|YOUR_/.test(JSON.stringify(al)),'assetlinks.json still contains a placeholder fingerprint');
assert(fs.existsSync(path.join(root,'scripts/assetlinks.js')),'run "npm run assetlinks -- <keystore>" to generate the release fingerprint');
assert(fs.existsSync(path.join(pub,'.well-known/assetlinks.json')),'assetlinks.json must be served');
const mf=JSON.parse(fs.readFileSync(path.join(pub,'manifest.json'),'utf8'));
assert(mf.icons.some(i=>i.purpose==='maskable'),'manifest needs a maskable icon');
assert(mf.icons.some(i=>i.sizes==='512x512'),'manifest needs a 512x512 icon');
assert(mf.name&&mf.short_name&&mf.start_url&&mf.display,'manifest is incomplete');

/* version must not drift between the package, the service worker and the server */
const pkg=JSON.parse(fs.readFileSync(path.join(root,'package.json'),'utf8'));
const swSrc=fs.readFileSync(path.join(pub,'sw.js'),'utf8');
const serverSrc=fs.readFileSync(path.join(root,'server.js'),'utf8');
assert.equal(pkg.version,'1.4.6','package.json version');
assert(serverSrc.includes("VERSION='"+pkg.version+"'"),'server.js must report the same version as package.json');
assert(app.includes("APP_VERSION='"+pkg.version+"'"),'app.js must report the same version as package.json');
assert.equal(JSON.parse(fs.readFileSync(path.join(pub,'openapi.json'),'utf8')).info.version,pkg.version,'OpenAPI version must match package.json');
const swVersion=(swSrc.match(/const VERSION='([^']+)'/)||[])[1]||'';
assert(swVersion.startsWith(`kingdom-bible-v${pkg.version}-`),'sw.js cache key must include the app version plus a revision so installed clients fetch shipped fixes');

/* service worker must never serve a cached verse to the live projector */
const sw=fs.readFileSync(path.join(pub,'sw.js'),'utf8');
assert(sw.includes('/present')&&sw.includes('network only'),'service worker must treat /present as network-only');
assert(app.includes("fetch('/data/books.json')")&&sw.includes("'/data/books.json'"),'the book-index request must match the service-worker shell cache for offline startup');

/* the presenter must not fall back to a code-less, localhost-only display URL */
assert(!/window\.open\('\/present'/.test(app),'presenter must open the LAN display URL with the service code');

/* ---- required account access: no reader route renders before sign-in ---- */
assert(/function showSignInGate\(\)/.test(app),'signed-out users must receive a full-screen account gate');
assert(/if\(!accountState\.signedIn\)\{showSignInGate\(\);return\s*(?:Promise\.resolve\(false\))?\}/.test(app),'route navigation must fail closed while signed out');
assert(/window\.addEventListener\('keydown',e=>\{\s*if\(!accountState\.signedIn\|\|isShortcutTypingTarget\(e\.target\)\)return/.test(app),'keyboard shortcuts must not open app features behind the sign-in gate or while typing');
const initSrc=app.slice(app.indexOf('async function init()'),app.indexOf('function renderNav()'));
assert(/showSignInGate\(\);\s*registerPWA\(\);networkStatus\(\);/.test(initSrc),'the gate appears before account loading while install and network support still initialize');
assert(/if\(!accountState\.signedIn\)\{[\s\S]*?showSignInGate\(\);[\s\S]*?return/.test(initSrc),'init() must not render a reader route without a verified account');
assert(/presenting\(\)\)[\s\S]*?renderPresentation\(\);return/.test(initSrc),'the capture-only audience display remains usable for projection');
assert(/data-open-auth="register"/.test(app)&&/data-open-auth="login"/.test(app),'the account gate offers both registration and sign-in');
assert(/New accounts receive a 30-day free trial/.test(app),'the gate explains the included free month');
assert(/Your notes, prayers, bookmarks and reading progress are saved on this device first, then synced to your account when you are online/.test(app),'the gate accurately discloses local-first account workspace sync');
assert(/Sign-in is required before opening the reader/.test(fs.readFileSync(path.join(pub,'offline.html'),'utf8')),'the offline fallback must not promise access that requires account verification');
assert(!/Bible reading is free/.test(app),'signed-out users must not be promised guest reader access');
assert(/registerPWA\(\);networkStatus\(\);/.test(initSrc),'the service worker and network status still initialize while the gate is shown');
assert(css.includes('body.gate-open .quick-fab,body.gate-open #trialBanner{display:none!important}')&&css.includes('body.gate-open #trialBanner'),'application controls and trial banners stay hidden behind the gate');
assert(/function cloneDefault\(\).*typeof structuredClone/.test(app),'app state has a JSON fallback for older Android WebViews');

/* ---- Google sign-in must actually be reachable under the CSP ---- */
assert(/function openAuth\(mode\)/.test(premJsSrc),'premium.js must offer a direct sign-in/sign-up entry point');
assert(/g\.KingdomPremium=\{open,openAuth/.test(premJsSrc),'openAuth must be exported on window.KingdomPremium');
assert(premJsSrc.includes("if(apiState!=='online'){showAccountServiceNotice(intent);return}user?account():auth(intent)"),'openAuth must preserve the requested sign-in mode and explain account-service failures');
for(const [name,src] of [['server.js',serverSrc1],['vercel.json',vercelCfg]]){
  assert(/script-src[^;]*https:\/\/accounts\.google\.com/.test(src),`${name} CSP must allow the Google Identity Services script`);
  assert(/connect-src[^;]*https:\/\/accounts\.google\.com/.test(src),`${name} CSP must allow Google sign-in network calls`);
  assert(/frame-src[^;]*https:\/\/accounts\.google\.com/.test(src),`${name} CSP must allow the Google sign-in popup frame`);
  assert(/style-src[^;]*https:\/\/accounts\.gstatic\.com/.test(src),`${name} CSP must allow Google's button stylesheet`);
}

/* ---- home: the personal dashboard, not a marketing explainer ---- */
assert(app.includes('async function renderHome()'),'renderHome must still be defined');
assert(app.includes('function renderMinistry()'),'Ministry Mode must still be defined');
assert(app.includes('KingdomPremium?.open()')&&app.includes('KingdomPremium?.supportText?.()'),'Premium upgrade + WhatsApp support must stay wired from home');
/* The explainer landing page replaced this screen once and was removed again on
   the owner's instruction. Pin its absence so it cannot silently come back:
   the home screen must stay the reader's own dashboard, not a product pitch. */
for(const dead of ['kbx-home','kbx-hero','KBX_PILLARS','KBX_DEMOS','KINGDOM BIBLE EXPLAINER HOME','bindHomeWalkthrough','initHomeReveal'])
  assert(!app.includes(dead),`the removed explainer home must not return: ${dead}`);
assert(!css.includes('kbx-'),'the explainer home CSS must not return');
assert(!app.includes('READ THE WORD.')&&!app.includes('START READING'),'home must not be the explainer hero copy');
for(const id of ['resumeTop','resumeReading','homeUpgrade','homeWhatsApp','dailySave','dailyShare','dailyOpen','memoryStart'])
  assert(app.includes(`id="${id}"`),`home must keep #${id}`);
/* Every panel the dashboard is built from, so it cannot be gutted to a stub. */
for(const c of ['welcome-row','home-membership','daily-grid','verse-card','today-stack','continue-card','devotional-card','home-stats','stat-card','quick-grid','quick-card','section-head'])
  assert(app.includes(c),`home markup must include .${c}`);
for(const c of ['.welcome-row','.daily-grid','.verse-card','.continue-card','.devotional-card','.home-stats','.stat-card','.quick-grid','.quick-card','.home-membership'])
  assert(css.includes(c),`styles.css must still define ${c}`);
for(const s of ['Good ${','VERSE OF THE DAY','CONTINUE READING',"TODAY'S DEVOTIONAL",'Today with God','Quick actions','Your next step','day reading streak','chapters read','verses saved','prayer entries'])
  assert(app.includes(s),`home is missing the dashboard copy "${s}"`);
/* The dashboard must read its verse from the Bible data and greet the signed-in
   reader by name; a hardcoded verse here would quietly go stale or be wrong. */
const homeBlock=app.slice(app.indexOf('async function renderHome()'),app.indexOf('/* BIBLE READER */'));
assert(homeBlock.includes('getVerse(dr)'),'the verse of the day must be resolved from the Bible data');
/* A failed verse fetch must never blank Home ("Something went wrong / Failed to
   fetch"). The render must survive a throwing/null getVerse via its bundled
   devotional fallback. Regression pin for the 2026-10-09 outage. */
assert(/try\{dv=await getVerse\(dr\)\}catch/.test(homeBlock.replace(/\s+/g,''))||homeBlock.includes("verse of the day failed"),'home must survive a failed verse-of-the-day fetch');
assert(homeBlock.includes('DEVOTIONAL.verse'),'home fallback verse must come from the bundled devotional');
assert(homeBlock.includes('DEVOTIONAL EXCERPT · NOT A TRANSLATION LOOKUP'),'offline devotional fallback must not be mislabeled as the selected Bible translation');
assert(homeBlock.includes('displayName()'),'home must greet the signed-in reader by name');
assert(/Thy word is a lamp/.test(homeBlock)===false,'home must not hardcode Bible text');
assert(/book-mark/.test(homeBlock),'the continue-reading card must show the book initial');
assert(app.includes("const NAV=[['home'"),'Home must remain the first navigation entry');
assert(app.includes("navigate('home')")||app.includes("'home'"),'sign-in must still land on Home');

console.log('✓ 66 canonical books');console.log('✓ 1,189 chapters');console.log('✓ 31,102 KJV verses');
console.log('✓ KJV, ASV, WEB, BSB, DBY, YLT and GNV data available');console.log('✓ Cross references validated');
console.log('✓ PWA shell, manifest and asset links present');
console.log('✓ Ministry remote (QR, pairing, LAN) wired');
console.log('✓ Shared reference engine + Voice Preacher Mode wired');
console.log('✓ No sensitive-permission requests');
console.log('✓ Version aligned across package, server and service worker');
console.log('All smoke tests passed.');
