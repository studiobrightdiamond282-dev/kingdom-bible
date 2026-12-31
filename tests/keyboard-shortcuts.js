#!/usr/bin/env node
const fs=require('fs');
const path=require('path');
const vm=require('vm');
const assert=require('assert');
const root=path.join(__dirname,'..');
const app=fs.readFileSync(path.join(root,'public/app.js'),'utf8');
const html=fs.readFileSync(path.join(root,'public/index.html'),'utf8');
const css=fs.readFileSync(path.join(root,'public/styles.css'),'utf8');
const sw=fs.readFileSync(path.join(root,'public/sw.js'),'utf8');
const readme=fs.readFileSync(path.join(root,'README.md'),'utf8');
let pass=0;
const ok=(description,condition)=>{assert.ok(condition,description);pass++;console.log('  PASS',description)};

console.log('\n--- keyboard shortcuts and guide ---');
const helpersStart=app.indexOf('function isShortcutTypingTarget(');
const helpersEnd=app.indexOf('function bindGlobal(',helpersStart);
assert(helpersStart>=0&&helpersEnd>helpersStart,'keyboard shortcut handlers must be present');
let activeModal=null,presentationBody=false;
const events={commands:0,routes:[],verseSteps:[],windowScrolls:[],modalScrolls:[]};
const doc={
  body:{classList:{contains:name=>name==='presentation-body'&&presentationBody}},
  documentElement:{clientHeight:800},
  scrollingElement:{scrollTop:0},
};
const win={
  innerHeight:800,scrollY:0,
  scrollBy(arg,amount){events.windowScrolls.push(typeof arg==='object'?arg.top:amount)},
  scrollTo(x,y){doc.scrollingElement.scrollTop=y},
};
const context=vm.createContext({
  document:doc,window:win,
  $:selector=>selector==='#modalRoot .modal'?activeModal:null,
  openCommand(){events.commands++},
  navigate(route){events.routes.push(route)},
  queueVerseStep(direction){events.verseSteps.push(direction)},
});
vm.runInContext(app.slice(helpersStart,helpersEnd),context);
const body={tagName:'BODY',parentElement:null};
function element(tag,{parent=null,editable=false,attrs={}}={}){
  return{tagName:tag.toUpperCase(),parentElement:parent,isContentEditable:editable,
    getAttribute(name){return Object.prototype.hasOwnProperty.call(attrs,name)?attrs[name]:null}};
}
function press(key,target=body,modifiers={}){
  const event={key,target,ctrlKey:false,metaKey:false,altKey:false,shiftKey:false,repeat:false,defaultPrevented:false,
    ...modifiers,preventDefault(){this.defaultPrevented=true}};
  context.handleKeyboardShortcut(event);return event;
}

for(const [key,direction] of [['ArrowRight',1],['ArrowLeft',-1]]){
  events.verseSteps.length=0;
  const event=press(key);
  ok(`${key} moves one verse in the expected direction`,event.defaultPrevented&&events.verseSteps[0]===direction);
}
for(const [key,direction] of [['ArrowUp',-1],['ArrowDown',1]]){
  events.windowScrolls.length=0;
  const event=press(key);
  ok(`${key} scrolls the page ${direction<0?'up':'down'} smoothly`,event.defaultPrevented&&events.windowScrolls[0]===direction*600);
}

console.log('\n--- typing fields keep their native keys ---');
for(const field of ['input','textarea','select']){
  events.verseSteps.length=0;events.routes.length=0;events.commands=0;
  const target=element(field);
  const verse=press('ArrowRight',target),route=press('b',target),command=press('k',target,{ctrlKey:true});
  ok(`${field} ignores verse, page, and command shortcuts`,!verse.defaultPrevented&&!route.defaultPrevented&&!command.defaultPrevented&&events.verseSteps.length===0&&events.routes.length===0&&events.commands===0);
}
const editableParent=element('div',{attrs:{contenteditable:''}}),editableChild=element('span',{parent:editableParent});
const editableArrow=press('ArrowLeft',editableChild);
ok('nested contenteditable regions keep arrow keys',!editableArrow.defaultPrevented&&events.verseSteps.length===0);
const textbox=element('div',{attrs:{role:'textbox'}});
const textboxShortcut=press('s',textbox);
ok('accessible textbox widgets also suppress app shortcuts',!textboxShortcut.defaultPrevented&&events.routes.length===0);

console.log('\n--- existing navigation shortcuts remain available ---');
for(const [key,route] of [['b','bible'],['s','search'],['p','ministry']]){
  events.routes.length=0;
  const event=press(key);
  ok(`${key.toUpperCase()} opens ${route}`,event.defaultPrevented&&events.routes[0]===route);
}
events.commands=0;
const ctrlK=press('k',body,{ctrlKey:true});
const cmdK=press('k',body,{metaKey:true});
ok('Ctrl/Cmd+K opens command search',ctrlK.defaultPrevented&&cmdK.defaultPrevented&&events.commands===2);
const modifiedArrow=press('ArrowRight',body,{shiftKey:true});
ok('modified arrow combinations are left to the browser',!modifiedArrow.defaultPrevented);

console.log('\n--- modal and presentation behavior ---');
activeModal={scrollTop:0,querySelector(){return null},scrollBy(options){events.modalScrolls.push(options.top)}};
events.modalScrolls.length=0;events.windowScrolls.length=0;events.verseSteps.length=0;
const modalScroll=press('ArrowDown');
ok('Up/Down scroll the open modal instead of the page',modalScroll.defaultPrevented&&events.modalScrolls[0]===600&&events.windowScrolls.length===0);
const resultScroller={clientHeight:300,scrollBy(options){events.modalScrolls.push(options.top)}};
activeModal={querySelector:selector=>selector==='.command-results'?resultScroller:null,scrollBy(){events.modalScrolls.push('wrong target')}};
const listScroll=press('ArrowUp');
ok('command search scrolls its results list by that list’s viewport',listScroll.defaultPrevented&&events.modalScrolls.at(-1)===-225);
const modalVerse=press('ArrowRight');
ok('Left/Right do not change verses under a modal',!modalVerse.defaultPrevented&&events.verseSteps.length===0);
activeModal=null;presentationBody=true;
const presentationArrow=press('ArrowRight');
ok('keyboard shortcuts never alter the projector presentation surface',!presentationArrow.defaultPrevented&&events.verseSteps.length===0);
presentationBody=false;

ok('top navigation exposes an accessible keyboard guide button',/id="shortcutsBtn"[^>]*aria-label="Open keyboard shortcuts guide"/.test(html));
ok('header button opens the in-app shortcuts guide',app.includes("$('#shortcutsBtn').onclick=openShortcutsGuide")&&app.includes('function openShortcutsGuide()'));
for(const key of ['ArrowRight','ArrowLeft','ArrowUp','ArrowDown','Ctrl','⌘','shortcut-list'])
  ok(`guide contains ${key}`,app.includes(key));
ok('help button remains visible on narrow screens',css.includes('.top-actions #shortcutsBtn{display:grid}'));
ok('service-worker shell is invalidated for changed front-end features',sw.includes('kingdom-bible-v1.4.6-audio-presenter'));
ok('README documents all added shortcuts',readme.includes('Next verse')&&readme.includes('Previous verse')&&readme.includes('Scroll up/down'));

console.log('\n--- verse navigation across boundaries ---');
const stepStart=app.indexOf('function readerVerseAtViewport(){');
const stepEnd=app.indexOf('function queueVerseStep(',stepStart);
assert(stepStart>=0&&stepEnd>stepStart,'reader verse helpers and stepVerse() must be present');
const sampleBooks=[{chapters:2},{chapters:1}];
const sampleData=[
  {chapters:[['Gen 1:1','Gen 1:2'],['Gen 2:1']]},
  {chapters:[['Ex 1:1']]},
];
const navContext=vm.createContext({
  state:{reader:{book:0,chapter:1,lastVerse:1,translation:'kjv'}},
  books:sampleBooks,route:'bible',renderCount:0,saveCount:0,focuses:[],notices:[],navigations:[],
  window:{innerHeight:800},document:{documentElement:{clientHeight:800}},$:()=>null,$$:()=>[],
  clamp:(n,min,max)=>Math.max(min,Math.min(max,n)),

  async loadBook(_translation,book){return sampleData[book]},
  save(){navContext.saveCount++},
  async renderBible(){navContext.renderCount++},
  focusReaderVerse(verse){navContext.focuses.push(verse)},
  toast(message){navContext.notices.push(message)},
  async navigate(to){navContext.navigations.push(to);navContext.route=to.split('/')[0]||'home'},
});
vm.runInContext(app.slice(stepStart,stepEnd),navContext);
navContext.focusReaderVerse=verse=>navContext.focuses.push(verse);
const move=direction=>vm.runInContext(`stepVerse(${direction})`,navContext);
(async()=>{
  let result=await move(1);
  ok('next verse advances within the chapter',result&&navContext.state.reader.chapter===1&&navContext.state.reader.lastVerse===2&&navContext.focuses.at(-1)===2);
  result=await move(1);
  ok('next verse crosses to the following chapter',result&&navContext.state.reader.chapter===2&&navContext.state.reader.lastVerse===1&&navContext.renderCount===1);
  result=await move(1);
  ok('next verse crosses into the following Bible book',result&&navContext.state.reader.book===1&&navContext.state.reader.chapter===1&&navContext.state.reader.lastVerse===1);
  result=await move(-1);
  ok('previous verse crosses back to the prior book and chapter',result&&navContext.state.reader.book===0&&navContext.state.reader.chapter===2&&navContext.state.reader.lastVerse===1);
  result=await move(-1);
  ok('previous verse crosses to the prior verse in a chapter',result&&navContext.state.reader.chapter===1&&navContext.state.reader.lastVerse===2);
  navContext.state.reader={book:0,chapter:1,lastVerse:1,translation:'kjv'};
  result=await move(-1);
  ok('previous verse stops cleanly at Genesis 1:1',result===false&&navContext.notices.at(-1).includes('first verse'));
  navContext.state.reader={book:1,chapter:1,lastVerse:1,translation:'kjv'};
  result=await move(1);
  ok('next verse stops cleanly at the final Bible verse',result===false&&navContext.notices.at(-1).includes('last verse'));
  navContext.route='home';navContext.state.reader={book:0,chapter:1,lastVerse:1,translation:'kjv'};
  result=await move(1);
  ok('verse navigation opens the Bible reader from another app page',result&&navContext.route==='bible'&&navContext.navigations.at(-1)==='bible');
  console.log(`\n${pass} keyboard shortcut checks passed`);
})().catch(error=>{console.error(error);process.exitCode=1});
