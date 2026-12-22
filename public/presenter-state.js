/* KINGDOM BIBLE — local-first presenter queue, history and sermon-outline helpers.
   No network, account, or paid API is used by this module. */
(function(g){
'use strict';
const MAX_QUEUE=60,MAX_HISTORY=40,MAX_SLIDES=60,MAX_IMPORTED_SLIDES=40,MAX_IMPORT_CHARS=100000;
let serial=0;
const text=(v,n=4000)=>String(v??'').trim().slice(0,n);
function id(prefix='item'){
  serial++;
  return `${prefix}-${Date.now().toString(36)}-${serial.toString(36)}`;
}
function ensure(m){
  if(!m||typeof m!=='object')return;
  if(!Array.isArray(m.queue))m.queue=[];
  if(!Array.isArray(m.history))m.history=[];
  if(!Array.isArray(m.slides))m.slides=[];
}
function clone(item){
  if(!item||typeof item!=='object')return null;
  const kind=item.kind==='slide'?'slide':'scripture';
  const out={...item,kind};
  out.id=text(item.id,100)||id(kind);
  out.ref=text(item.ref,120);
  out.label=text(item.label,120);
  out.title=text(item.title,180);
  out.text=text(item.text,4000);
  out.translation=text(item.translation,12)||'kjv';
  out.theme=text(item.theme,24)||'royal';
  out.church=text(item.church,100);
  out.verses=Array.isArray(item.verses)?item.verses.slice(0,40).map(v=>({n:Number(v?.n)||1,text:text(v?.text,1000)})):[];
  if(!out.text&&!item.blank&&!(kind==='slide'&&out.title))return null;
  return out;
}
function key(item){
  if(!item)return '';
  if(item.kind==='slide')return `slide:${item.title||''}:${item.text||''}`;
  return `scripture:${item.ref||''}:${item.translation||'kjv'}`;
}
function stage(m,item){
  ensure(m);const next=clone(item);if(!next)return null;
  m.preview=next;return next;
}
function enqueue(m,item){
  ensure(m);const next=clone(item);if(!next)return false;
  if(m.queue.some(x=>key(x)===key(next)))return false;
  m.queue.push(next);
  if(m.queue.length>MAX_QUEUE)m.queue.splice(0,m.queue.length-MAX_QUEUE);
  return true;
}
function take(m,index=0){
  ensure(m);if(!m.queue.length)return null;
  const i=Math.max(0,Math.min(m.queue.length-1,Number(index)||0));
  return m.queue.splice(i,1)[0]||null;
}
function remove(m,itemId){
  ensure(m);const before=m.queue.length;
  m.queue=m.queue.filter(x=>x.id!==itemId);
  return before!==m.queue.length;
}
function publish(m,item,at=Date.now()){
  ensure(m);const next=clone(item||m.preview);if(!next)return null;
  const previous=clone(m.current);
  if(previous&&key(previous)!==key(next)){
    previous.visitedAt=at;
    m.history=m.history.filter(x=>key(x)!==key(previous));
    m.history.unshift(previous);
    m.history=m.history.slice(0,MAX_HISTORY);
  }
  m.current=next;
  m.preview=clone(next);
  m.hold=false;
  return next;
}
function addSlide(m,slide){
  ensure(m);const next=clone({...slide,kind:'slide'});if(!next)return null;
  const i=m.slides.findIndex(x=>x.id===next.id);
  if(i<0){if(m.slides.length>=MAX_SLIDES)return null;m.slides.push(next)}else m.slides[i]=next;
  return next;
}
function removeSlide(m,slideId){
  ensure(m);const before=m.slides.length;
  m.slides=m.slides.filter(x=>x.id!==slideId);
  return before!==m.slides.length;
}
function parseOutline(raw,filename='Sermon outline'){
  const source=String(raw??'').replace(/^\uFEFF/,'').trim();
  if(!source||source.length>MAX_IMPORT_CHARS)return [];
  const make=(item,i)=>{
    const body=text(item?.text??item?.body??item?.content,1800);
    let title=text(item?.title??item?.heading,180);
    if(!title&&body){title=body.split(/\r?\n/)[0].slice(0,100)}
    return title||body?{id:id('slide'),kind:'slide',title:title||`Point ${i+1}`,text:body,ref:text(item?.ref??item?.scripture,120),label:'Sermon point'}:null;
  };
  if(/^\s*[\[{]/.test(source)){
    try{
      const parsed=JSON.parse(source);
      const list=Array.isArray(parsed)?parsed:(parsed.slides||parsed.points||parsed.outline);
      if(Array.isArray(list))return list.slice(0,MAX_IMPORTED_SLIDES).map(make).filter(Boolean);
    }catch{}
  }
  const lines=source.split(/\r?\n/),groups=[];
  let current=null,preamble=[];
  for(const line of lines){
    const heading=line.match(/^\s{0,3}#{1,3}\s+(.+?)\s*#*\s*$/);
    if(heading){
      if(current)groups.push(current);
      current={title:heading[1].trim(),lines:[]};
    }else if(current)current.lines.push(line);
    else preamble.push(line);
  }
  if(current)groups.push(current);
  if(groups.length){
    const lead=preamble.join('\n').trim();
    if(lead){const [title,...rest]=lead.split(/\r?\n/);groups.unshift({title:title.trim(),lines:rest})}
    return groups.slice(0,MAX_IMPORTED_SLIDES).map((x,i)=>make({title:x.title,text:x.lines.join('\n').trim()},i)).filter(Boolean);
  }
  const paragraphs=source.split(/\n\s*\n+/).map(x=>x.trim()).filter(Boolean);
  if(paragraphs.length>1){
    return paragraphs.slice(0,MAX_IMPORTED_SLIDES).map((block,i)=>{
      const [first,...rest]=block.split(/\r?\n/);
      const title=first.replace(/^\s*(?:[-*•]|\d+[.)])\s*/,'').trim();
      return make({title,text:rest.join('\n').trim()},i);
    }).filter(Boolean);
  }
  const basename=String(filename||'Sermon outline').replace(/\.[^.]+$/,'').replace(/[_-]+/g,' ').trim();
  return [make({title:basename||'Sermon outline',text:source},0)].filter(Boolean);
}
const api={MAX_QUEUE,MAX_HISTORY,MAX_SLIDES,MAX_IMPORTED_SLIDES,MAX_IMPORT_CHARS,id,clone,key,stage,enqueue,take,remove,publish,addSlide,removeSlide,parseOutline};
g.KingdomPresenterState=api;
if(typeof module!=='undefined'&&module.exports)module.exports=api;
})(typeof window!=='undefined'?window:globalThis);
