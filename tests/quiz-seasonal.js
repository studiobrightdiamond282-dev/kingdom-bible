'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const bank=require('../public/quiz-bank.js');
const quiz=require('../public/quiz-engine.js');
const seasonal=require('../public/seasonal.js');

assert.equal(bank.length,60,'the question pool should provide several days of rotation');
assert.equal(new Set(bank.map(q=>q.id)).size,bank.length,'question ids must be unique');
for(const q of bank){
  assert.ok(q.prompt&&q.reference,`${q.id} needs a question and Scripture reference`);
  assert.equal(q.options.length,4,`${q.id} should have four choices`);
  assert.ok(Number.isInteger(q.answer)&&q.answer>=0&&q.answer<q.options.length,`${q.id} answer index is valid`);
  assert.ok(['easy','medium','hard'].includes(q.difficulty),`${q.id} difficulty is valid`);
}

const dates=['2026-11-18','2026-11-19','2026-11-20','2026-12-01','2027-01-01','2027-04-25'];
const daily=dates.map(day=>quiz.selectDailyQuestions(bank,day));
for(let i=0;i<dates.length;i++){
  const set=daily[i];
  assert.equal(set.length,quiz.DAILY_COUNT,`${dates[i]} must have exactly 20 questions`);
  assert.equal(new Set(set.map(q=>q.id)).size,quiz.DAILY_COUNT,`${dates[i]} must not repeat questions`);
  assert.deepEqual(quiz.selectDailyQuestions(bank,dates[i]).map(q=>q.id),set.map(q=>q.id),'the same local day should produce a stable challenge');
  const counts=Object.fromEntries(['easy','medium','hard'].map(level=>[level,set.filter(q=>q.difficulty===level).length]));
  assert.deepEqual(counts,{easy:5,medium:7,hard:8},'daily set should balance difficulty as 5 easy, 7 medium, 8 hard');
}
assert.ok(daily[0].some((q,i)=>q.id!==daily[1][i].id),'the challenge should rotate on the next day');
assert.ok(daily[0].some(q=>!daily[1].some(next=>next.id===q.id)),'adjacent days should not simply repeat the same 20 questions');
assert.throws(()=>quiz.selectDailyQuestions(bank,'2026-11-18',61),/at least 61 unique questions/);

const allCorrect=daily[0].map(q=>q.answer);
assert.deepEqual(quiz.summarize(daily[0],allCorrect),{correct:20,total:20,percent:100,points:2450,bestStreak:20});
const incomplete=allCorrect.slice();incomplete[0]=null;
const incompleteScore=quiz.summarize(daily[0],incomplete);
assert.equal(incompleteScore.correct,19,'a skipped answer must not score as correct');
assert.equal(incompleteScore.total,20);
assert.equal(quiz.rankForScore(20,20).title,'Perfect Recall');
assert.equal(quiz.rankForScore(16,20).title,'Scripture Sleuth');
assert.equal(quiz.rankForScore(11,20).title,'Steady Scholar');
assert.equal(quiz.rankForScore(10,20).title,'Word Explorer');

assert.equal(seasonal.modeForDate('2026-11-17'),'normal');
assert.equal(seasonal.modeForDate('2026-11-18'),'christmas');
assert.equal(seasonal.modeForDate('2026-12-30'),'christmas');
assert.equal(seasonal.modeForDate('2026-12-31'),'new-year-2027');
assert.equal(seasonal.modeForDate('2027-01-01'),'new-year-2027');
assert.equal(seasonal.modeForDate('2027-01-07'),'new-year-2027');
assert.equal(seasonal.modeForDate('2027-01-08'),'normal');
assert.equal(seasonal.modeForDate('2027-12-18'),'christmas');
assert.equal(seasonal.labelFor('new-year-2027',2027),'WELCOME TO 2027 ✨');
const seasonalCss=fs.readFileSync(path.join(__dirname,'..','public','styles.css'),'utf8');
assert(seasonalCss.includes('top:.75vh'),'the 2027 presentation writeup should sit closer to the top edge');
assert(seasonalCss.includes('max-height:12vh'),'the New Year artwork should be reduced from its previous 17vh height');
assert(seasonalCss.includes('max-height:10vh'),'the artwork should shrink further in short landscape capture windows');
assert.equal((seasonalCss.match(/\.presentation-stage \.presentation-seasonal\{position:absolute/g)||[]).length,1,'the presentation should have one authoritative seasonal banner layout');
const logo={src:''},theme={content:''},favicon={href:'',type:''},touch={href:''},manifest={href:''},og={content:'https://kingdom-bible-wine.vercel.app/assets/logo-social.png'},twitter={content:'https://kingdom-bible-wine.vercel.app/assets/logo-social.png'},chip={textContent:'',hidden:true,dataset:{}},stage={innerHTML:'',textContent:'',hidden:true};
const fakeDoc={documentElement:{dataset:{}},body:{dataset:{}},title:'KINGDOM BIBLE',querySelectorAll:s=>s==='[data-seasonal-logo]'?[logo]:s==='[data-seasonal-favicon]'?[favicon]:[],querySelector:s=>({'meta[property="og:image"]':og,'meta[name="twitter:image"]':twitter,'[data-seasonal-touch]':touch,'[data-seasonal-manifest]':manifest,'meta[name="theme-color"]':theme,'#seasonalChip':chip,'#stageSeasonal':stage}[s]||null)};
const appliedNewYear=seasonal.apply(fakeDoc,null,'2026-12-31');
assert.equal(appliedNewYear.mode,'new-year-2027');assert.equal(logo.src,'/assets/logo-2027.png');assert.equal(favicon.href,'/favicon-2027.png');assert.equal(touch.href,'/icons/icon-180-2027.png');assert.equal(manifest.href,'/manifest-2027.json');assert.equal(og.content,'https://kingdom-bible-wine.vercel.app/assets/logo-social.png');assert.equal(twitter.content,'https://kingdom-bible-wine.vercel.app/assets/logo-social.png');assert.equal(favicon.type,'image/png');assert.equal(theme.content,'#122052');assert.match(fakeDoc.title,/2027/);assert.match(stage.innerHTML,/fireworks-2027/);assert.match(chip.textContent,/2027/);
const appliedChristmas=seasonal.apply(fakeDoc,null,'2026-12-25');
assert.equal(appliedChristmas.mode,'christmas');assert.equal(logo.src,'/assets/logo-christmas.png');assert.equal(favicon.href,'/favicon-christmas.png');assert.equal(manifest.href,'/manifest-christmas.json');assert.equal(theme.content,'#6f1123');assert.match(stage.innerHTML,/santa-hat/);assert.match(fakeDoc.title,/Christmas 2026/);
const appliedNormal=seasonal.apply(fakeDoc,null,'2027-01-08');assert.equal(appliedNormal.mode,'normal');assert.equal(chip.hidden,true);assert.equal(fakeDoc.title,'KINGDOM BIBLE');
for(const file of ['/assets/logo-christmas.png','/assets/logo-2027.png','/favicon-christmas.png','/favicon-2027.png','/manifest-christmas.json','/manifest-2027.json','/icons/icon-512-christmas.png','/icons/icon-512-2027.png']){
  assert.ok(fs.existsSync(path.join(__dirname,'..','public',file.slice(1))),`seasonal asset ${file} must exist`);
}


const index=fs.readFileSync(path.join(__dirname,'..','public','index.html'),'utf8');
const app=fs.readFileSync(path.join(__dirname,'..','public','app.js'),'utf8');
const sw=fs.readFileSync(path.join(__dirname,'..','public','sw.js'),'utf8');
for(const script of ['/seasonal.js','/quiz-engine.js','/quiz-bank.js']){
  assert.ok(index.includes(`<script src="${script}" defer></script>`),`${script} must be loaded by the app shell`);
  assert.ok(sw.includes(`'${script}'`),`${script} must be included in the offline shell cache`);
}
assert.ok(app.includes('quiz:renderQuiz'),'the authenticated app router must expose the quiz route');
assert.ok(app.includes("['quiz','✧','Bible Quiz']"),'desktop and mobile navigation must expose the quiz route');
assert.match(app,/<details open class="card quiz-review"/,'quiz answer review is expanded immediately after each attempt');
assert(app.includes('Your answer:')&&app.includes('Correct answer:'),'review distinguishes the submitted answer from the correct answer');
assert(app.includes('openReference(button.dataset.quizRef)'),'review references open in the Bible reader');
assert.ok(index.includes('data-seasonal-manifest')&&index.includes('data-seasonal-logo'),'the main shell must expose seasonal manifest and logo targets');

/* Render a completed attempt in isolation and assert the user-facing review is
   expanded, labels correct/wrong/skipped answers, and can open cited Scripture. */
const renderStart=app.indexOf('function renderQuizResult(){'),renderEnd=app.indexOf('\nfunction canvasRoundRect',renderStart);
assert(renderStart>=0&&renderEnd>renderStart,'quiz result renderer is present');
const resultMain={innerHTML:''},resultElements=new Map(),opened=[];
for(const id of ['#quizHome','#quizAgain','#certificateName','#certificateNamePreview','#downloadCertificate','#shareCertificate'])resultElements.set(id,{value:'Reader',textContent:''});
const refButtons=['Genesis 6:14','Mark 12:28','John 3:16'].map(ref=>({dataset:{quizRef:ref},onclick:null}));
const resultContext={
  window:{KingdomQuiz:{rankForScore:()=>({icon:'✧',title:'Word Explorer'})},KingdomSeasonal:{assets:{normal:{logo:'/assets/logo.png'}}}},
  document:{body:{dataset:{season:'normal'}}},
  state:{profile:{name:'Reader'},quizStats:{lastResult:{day:'2026-11-18',correct:1,total:3,percent:33,points:100,bestStreak:1,answers:[1,1,null],questions:[
    {prompt:'Who built the ark?',options:['Moses','Noah','David','Peter'],answer:1,reference:'Genesis 6:14'},
    {prompt:'Who denied Jesus?',options:['Peter','John','Paul','Thomas'],answer:0,reference:'Mark 14:66-72'},
    {prompt:'What did Jesus promise?',options:['A crown','A harvest','Eternal life','A kingdom'],answer:2,reference:'John 3:16'}
  ]}}},
  $:selector=>selector==='#main'?resultMain:(resultElements.get(selector)||{}),
  $$:selector=>selector==='[data-quiz-ref]'?refButtons:[],
  esc:value=>String(value??''),quizDateLabel:()=> 'November 18, 2026',currentQuizName:()=> 'Reader',
  navigate:()=>{},startDailyQuiz:()=>{},downloadQuizCertificate:()=>{},shareQuizCertificate:()=>{},save:()=>{},
  openReference:ref=>opened.push(ref),
};
vm.createContext(resultContext);
vm.runInContext(`${app.slice(renderStart,renderEnd)}\nglobalThis.renderQuizResult=renderQuizResult;`,resultContext,{filename:'renderQuizResult.js'});
resultContext.renderQuizResult();
assert.match(resultMain.innerHTML,/<details open class="card quiz-review"/,'completed quiz review is visible without opening a disclosure');
assert.match(resultMain.innerHTML,/quiz-review-label">Correct</,'correct answers are explicitly labeled');
assert.match(resultMain.innerHTML,/quiz-review-label">Incorrect</,'wrong answers are explicitly labeled');
assert.match(resultMain.innerHTML,/quiz-review-label">Skipped</,'skipped answers are explicitly labeled');
assert.match(resultMain.innerHTML,/Your answer:<\/span> Noah/,"review displays the player's selected answer");
assert.match(resultMain.innerHTML,/Correct answer:<\/span> <b>Noah<\/b>/,'review displays the correct answer');
assert.match(resultMain.innerHTML,/Your answer:<\/span> <em>Skipped<\/em>/,'review distinguishes a skipped answer');
assert.match(resultMain.innerHTML,/data-quiz-ref="Genesis 6:14">Read Genesis 6:14/,'each Scripture citation is an actionable reader link');
refButtons[0].onclick();assert.deepEqual(opened,['Genesis 6:14'],'a reference link opens the cited passage in the Bible reader');

console.log('Quiz and seasonal tests passed: daily rotation, scoring, automatically visible answer review, Scripture links, seasonal dates/assets, app integration, and offline dependencies.');
