/* Independent lyrics / announcements browser-source receiver.
   This feed has its own channel and storage key; Scripture presentation messages
   never replace its contents. Text is inserted with textContent, not HTML. */
(function(){
  'use strict';
  const frame=document.getElementById('feedFrame');
  const title=document.getElementById('feedTitle');
  const text=document.getElementById('feedText');
  const debug=document.getElementById('feedDebug');
  const KEY='kingdomLyricsFeed';
  const THEMES=new Set(['transparent','dark','light']);
  let lastUpdatedAt=0;
  function readStored(){try{return JSON.parse(localStorage.getItem(KEY)||'null')}catch{return null}}
  function render(payload){
    if(!payload||typeof payload!=='object'||Array.isArray(payload))return;
    const updatedAt=Number(payload.updatedAt)||0;
    if(updatedAt&&updatedAt<lastUpdatedAt)return;
    if(updatedAt)lastUpdatedAt=updatedAt;
    const enabled=payload.enabled===true;
    frame.hidden=!enabled;
    document.body.classList.toggle('feed-active',enabled);
    const theme=THEMES.has(payload.theme)?payload.theme:'transparent';
    frame.className=theme;
    title.textContent=String(payload.title||'').slice(0,120);
    text.textContent=String(payload.text||'').slice(0,6000);
    title.hidden=!title.textContent;
    if(debug)debug.hidden=enabled||!new URLSearchParams(location.search).has('debug');
  }
  render(readStored());
  try{
    if('BroadcastChannel'in window){
      const channel=new BroadcastChannel('kingdom-lyrics-feed');
      channel.addEventListener('message',event=>render(event.data));
    }
  }catch{}
  window.addEventListener('storage',event=>{if(event.key===KEY)render(readStored())});
  window.addEventListener('pageshow',()=>render(readStored()));
})();
