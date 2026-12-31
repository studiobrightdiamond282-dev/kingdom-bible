/* Keep the app release in the cache key and bump the fix suffix when shipped
   front-end changes must invalidate an already-installed offline shell. */
const VERSION='kingdom-bible-v1.4.6-audio-presenter';
const SHELL=[
  '/', '/index.html','/runtime-config.js','/vendor/supabase.js','/cloud-sync.js','/theme-init.js','/styles.css','/demo-tour.css','/demo-tour.js','/audio-player.js','/app.js','/devotionals.js','/reading-plans.js','/auth-fix.js','/profile-fix.js','/email-preferences.js','/reader-fix.js','/study-fix.js','/audit-fix.js','/premium.js','/qr.js','/hub-probe.js','/analytics.js','/privacy-analytics.js','/bible-ref.js','/voice.js','/seasonal.js','/quiz-engine.js','/quiz-bank.js','/pwa-install.js','/remote.js','/remote.html','/admin.html','/privacy.html','/refund.html','/status.html','/status.js',
  '/search-worker.js','/offline.html','/manifest.json','/manifest-christmas.json','/manifest-2027.json','/favicon.svg','/favicon.png','/favicon-christmas.png','/favicon-2027.png',
  '/assets/logo.png','/assets/logo-hero.png','/assets/logo-social.png','/assets/logo-christmas.png','/assets/logo-hero-christmas.png','/assets/logo-2027.png','/assets/logo-hero-2027.png','/assets/santa-hat.svg','/assets/fireworks-2027.svg','/assets/kingdom-bible-product-preview.jpg?v=1.3.0','/icons/icon-192.png','/icons/icon-512.png','/icons/icon-180-christmas.png','/icons/icon-192-christmas.png','/icons/icon-512-christmas.png','/icons/maskable-512-christmas.png','/icons/icon-180-2027.png','/icons/icon-192-2027.png','/icons/icon-512-2027.png','/icons/maskable-512-2027.png','/data/books.json',
  '/data/bibles/kjv/44.json','/data/bibles/kjv/42.json','/data/bibles/kjv/18.json',
  '/data/bibles/asv/42.json','/data/bibles/web/42.json','/data/bibles/bsb/42.json','/data/bibles/dby/42.json','/data/bibles/ylt/42.json','/data/bibles/gnv/42.json'
];
/* live routes must never be served from cache: a stale verse or lyrics feed is worse than a blank source */
const LIVE=['/present','/remote','/feed.html'];
const isLive=u=>LIVE.some(p=>u.pathname===p||u.pathname.startsWith(p+'/')||u.pathname.startsWith(p+'?'));

self.addEventListener('install',e=>e.waitUntil(caches.open(VERSION).then(c=>c.addAll(SHELL)).then(()=>self.skipWaiting())));
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k!==VERSION).map(k=>caches.delete(k)))).then(()=>self.clients.claim())));

self.addEventListener('fetch',e=>{
  const r=e.request,u=new URL(r.url);
  if(r.method!=='GET'||u.origin!==location.origin||u.pathname.startsWith('/api/'))return;

  if(r.mode==='navigate'){
    e.respondWith((async()=>{
      if(isLive(u))return fetch(r);              /* network only */
      try{
        const net=await fetch(r);
        if(net.ok){const c=await caches.open(VERSION);c.put(r,net.clone())}
        return net;
      }catch{
        return (await caches.match(r))||(await caches.match('/index.html'))||(await caches.match('/offline.html'));
      }
    })());
    return;
  }

  /* HTML video seeks use Range requests and return partial (206) responses, which
     CacheStorage cannot store. Keep preview media network-only; its small poster is
     already part of the offline shell cache. */
  if(/\.(mp4|webm|mov)$/i.test(u.pathname)){e.respondWith(fetch(r));return}

  const data=u.pathname.startsWith('/data/');
  e.respondWith(caches.match(r).then(cached=>cached||fetch(r).then(x=>{
    if(x.ok)caches.open(VERSION).then(c=>c.put(r,x.clone()));
    return x;
  })));
});
self.addEventListener('message',e=>{if(e.data?.type==='SKIP_WAITING')self.skipWaiting();if(e.data?.type==='CLEAR_CACHE')e.waitUntil(caches.delete(VERSION))});
