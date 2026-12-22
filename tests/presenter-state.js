#!/usr/bin/env node
/* Unit tests for the presenter queue/history/outline code shared by Ministry Mode. */
const P=require('../public/presenter-state.js');
let pass=0,fail=0;
const ok=(name,condition,extra)=>{if(condition){pass++;console.log('  PASS',name)}else{fail++;console.log('  FAIL',name,extra||'')}};
const verse=(ref,text=ref)=>({kind:'scripture',ref,text,translation:'kjv'});

console.log('\n--- staged presenter state ---');
{
  const m={current:verse('John 3:16'),hold:true,queue:[],history:[]};
  const preview=P.stage(m,verse('Romans 8:28'));
  ok('staging a verse does not change the live output',preview.ref==='Romans 8:28'&&m.current.ref==='John 3:16');
  ok('publishing preview releases hold and promotes it live',P.publish(m,m.preview,100).ref==='Romans 8:28'&&m.hold===false&&m.current.ref==='Romans 8:28');
  ok('previous live verse is added to history',m.history.length===1&&m.history[0].ref==='John 3:16'&&m.history[0].visitedAt===100);
  P.publish(m,verse('Romans 8:28','updated text'),101);
  ok('re-publishing the same reference does not create duplicate history',m.history.length===1);
  P.publish(m,{kind:'slide',id:'slide-1',title:'Trust God',text:'Remember his faithfulness.'},102);
  ok('sermon slides can be staged in the same presenter pipeline',m.current.kind==='slide'&&m.history[0].ref==='Romans 8:28');
}

console.log('\n--- queue operations ---');
{
  const m={queue:[]};
  ok('a Scripture can be queued',P.enqueue(m,verse('John 3:16'))&&m.queue.length===1);
  ok('duplicate Scripture entries are prevented',!P.enqueue(m,verse('John 3:16','different copy'))&&m.queue.length===1);
  ok('queue removal uses the stable item id',P.remove(m,m.queue[0].id)&&m.queue.length===0);
  P.enqueue(m,{kind:'slide',id:'slide-a',title:'Point one',text:'A local sermon point'});
  P.enqueue(m,verse('Psalm 23:1'));
  ok('queue can mix Scripture and sermon slides',m.queue.length===2&&m.queue[0].kind==='slide'&&m.queue[1].kind==='scripture');
  ok('taking the first item preserves queue order',P.take(m).id==='slide-a'&&m.queue[0].ref==='Psalm 23:1');
  for(let i=0;i<P.MAX_QUEUE+4;i++)P.enqueue(m,verse(`Reference ${i}`));
  ok('queue length is bounded',m.queue.length===P.MAX_QUEUE,m.queue.length);
}

console.log('\n--- local outline import parsing ---');
{
  const md='# Sermon title\nOpening words\n\n## Point one\nFirst explanation\n\n## Point two\nSecond explanation';
  const slides=P.parseOutline(md,'service.md');
  ok('Markdown headings become local slides',slides.length===3&&slides[0].title==='Sermon title'&&slides[2].title==='Point two');
  ok('Markdown slide body is retained',slides[1].text==='First explanation');
  const plain=P.parseOutline('Introduction\nWelcome the congregation.\n\nPrayer\nPray for wisdom.','outline.txt');
  ok('plain-text paragraphs become titled points',plain.length===2&&plain[1].title==='Prayer'&&plain[1].text==='Pray for wisdom.');
  const json=P.parseOutline(JSON.stringify({slides:[{title:'Hope',body:'A point',scripture:'Romans 15:13'}]}),'deck.json');
  ok('JSON outline import maps familiar fields',json.length===1&&json[0].title==='Hope'&&json[0].text==='A point'&&json[0].ref==='Romans 15:13');
  ok('oversized imports are rejected',P.parseOutline('x'.repeat(P.MAX_IMPORT_CHARS+1)).length===0);
  ok('empty imports are rejected',P.parseOutline('   ').length===0);
  const deck={slides:[]};for(let i=0;i<P.MAX_SLIDES;i++)P.addSlide(deck,{id:'d'+i,title:'Point '+i,text:'Body'});
  ok('sermon deck limit rejects overflow without deleting earlier slides',P.addSlide(deck,{id:'overflow',title:'Extra',text:'No'})===null&&deck.slides.length===P.MAX_SLIDES&&deck.slides[0].id==='d0');
}

console.log('\n'+pass+' passed, '+fail+' failed');
if(fail)process.exitCode=1;
