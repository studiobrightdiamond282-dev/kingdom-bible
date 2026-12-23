const VERSION='kingdom-bible-v1.3.0';
const SHELL=[
  '/', '/index.html','/styles.css','/app.js','/qr.js','/hub-probe.js','/bible-ref.js','/voice.js','/seasonal.js','/quiz-engine.js','/quiz-bank.js','/remote.js','/remote.html',
  '/search-worker.js','/offline.html','/manifest.json','/manifest-christmas.json','/manifest-2027.json','/favicon.png','/favicon-christmas.png','/favicon-2027.png',
  '/assets/logo.png','/assets/logo-hero.png','/assets/logo-christmas.png','/assets/logo-hero-christmas.png','/assets/logo-2027.png','/assets/logo-hero-2027.png','/assets/santa-hat.svg','/assets/fireworks-2027.svg','/icons/icon-192.png','/icons/icon-512.png','/icons/icon-192-christmas.png','/icons/icon-512-christmas.png','/icons/maskable-512-christmas.png','/icons/icon-180-christmas.png','/icons/icon-192-2027.png','/icons/icon-512-2027.png','/icons/maskable-512-2027.png','/icons/icon-180-2027.png','/data/books.json',
  '/data/bibles/kjv/44.json','/data/bibles/kjv/42.json','/data/bibles/kjv/18.json'
];
/* live routes must never be served from cache: a stale verse on a projector is worse than no verse */
const LIVE=['/present','/remote'];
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

  const data=u.pathname.startsWith('/data/');
  e.respondWith(caches.match(r).then(cached=>cached||fetch(r).then(x=>{
    if(x.ok)caches.open(VERSION).then(c=>c.put(r,x.clone()));
    return x;
  })));
});
self.addEventListener('message',e=>{if(e.data?.type==='SKIP_WAITING')self.skipWaiting();if(e.data?.type==='CLEAR_CACHE')e.waitUntil(caches.delete(VERSION))});
