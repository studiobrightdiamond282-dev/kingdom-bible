/* Calendar-driven KINGDOM BIBLE branding. Everything is local and works offline. */
(function(root,factory){
  const api=factory();
  if(typeof module==='object'&&module.exports)module.exports=api;
  if(root){
    root.KingdomSeasonal=api;
    if(root.document){
      api.apply(root.document,root);
      const refreshAtMidnight=()=>{const now=new Date(),next=new Date(now);next.setHours(24,0,1,0);root.setTimeout(()=>{api.apply(root.document,root);refreshAtMidnight()},Math.max(1000,next-now))};
      refreshAtMidnight();
    }
  }
})(typeof globalThis!=='undefined'?globalThis:this,function(){
  'use strict';
  const assets={
    normal:{logo:'/assets/logo.png',hero:'/assets/logo-hero.png',favicon:'/favicon.png',touch:'/icons/icon-180.png',manifest:'/manifest.json',label:''},
    christmas:{logo:'/assets/logo-christmas.png',hero:'/assets/logo-hero-christmas.png',favicon:'/favicon-christmas.png',touch:'/icons/icon-180-christmas.png',manifest:'/manifest-christmas.json',label:'MERRY CHRISTMAS · '},
    'new-year-2027':{logo:'/assets/logo-2027.png',hero:'/assets/logo-hero-2027.png',favicon:'/favicon-2027.png',touch:'/icons/icon-180-2027.png',manifest:'/manifest-2027.json',label:'WELCOME, 2027 ✨'}
  };
  function localDate(value){
    if(value instanceof Date)return value;
    if(typeof value==='string'&&/^\d{4}-\d\d-\d\d$/.test(value)){
      const[y,m,d]=value.split('-').map(Number);return new Date(y,m-1,d,12);
    }
    const d=new Date(value===undefined?Date.now():value);
    if(Number.isNaN(d.getTime()))throw new RangeError('A valid date is required');
    return d;
  }
  function modeForDate(value){
    const d=localDate(value),year=d.getFullYear(),month=d.getMonth(),day=d.getDate();
    if((year===2026&&month===11&&day===31)||(year===2027&&month===0&&day<=7))return'new-year-2027';
    if(month===11&&day<=30||(month===10&&day>=18))return'christmas';
    return'normal';
  }
  function labelFor(mode,year){
    if(mode==='christmas')return`MERRY CHRISTMAS · ${year}`;
    if(mode==='new-year-2027')return'WELCOME TO 2027 ✨';
    return'';
  }
  function paintPresentation(node,mode=modeForDate(new Date()),value=new Date()){
    if(!node)return;
    const year=localDate(value).getFullYear();
    if(mode==='christmas')node.innerHTML=`<img src="/assets/santa-hat.svg" alt=""><span>SEASON OF HOPE · CHRISTMAS ${year}</span>`;
    else if(mode==='new-year-2027')node.innerHTML='<img src="/assets/fireworks-2027.svg" alt=""><span>WELCOME · 2027</span>';
    else node.textContent='';
    node.hidden=mode==='normal';
  }
  function apply(doc,win,value=new Date()){
    const d=localDate(value),mode=modeForDate(d),files=assets[mode];
    doc.documentElement.dataset.season=mode;
    if(doc.body)doc.body.dataset.season=mode;
    doc.querySelectorAll('[data-seasonal-logo]').forEach(img=>{img.src=files.logo});
    /* Keep the static 1200×630 social card intact. The seasonal hero logos are
       square app artwork, not valid replacements for this absolute share image. */
    doc.querySelectorAll('[data-seasonal-favicon]').forEach(favicon=>{favicon.href=files.favicon;favicon.type='image/png'});
    const touch=doc.querySelector('[data-seasonal-touch]');if(touch)touch.href=files.touch;
    const manifest=doc.querySelector('[data-seasonal-manifest]');if(manifest)manifest.href=files.manifest;
    const theme=doc.querySelector('meta[name="theme-color"]');
    if(theme)theme.content=mode==='christmas'?'#6f1123':mode==='new-year-2027'?'#122052':'#07142f';
    if(doc.title){const base=doc.title.replace(/ · (?:Christmas(?: \d{4})?|2027)$/,'');doc.title=mode==='christmas'?`${base} · Christmas ${d.getFullYear()}`:mode==='new-year-2027'?`${base} · 2027`:base}
    const chip=doc.querySelector('#seasonalChip');
    if(chip){chip.textContent=labelFor(mode,d.getFullYear());chip.hidden=mode==='normal';chip.dataset.season=mode}
    paintPresentation(doc.querySelector('#stageSeasonal'),mode,d);
    return{mode,files,label:labelFor(mode,d.getFullYear())};
  }
  return{assets,modeForDate,labelFor,paintPresentation,apply};
});
