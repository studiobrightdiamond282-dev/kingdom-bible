/* KINGDOM BIBLE — deterministic daily quiz selection and scoring (no dependencies). */
(function(root,factory){
  const api=factory();
  if(typeof module==='object'&&module.exports)module.exports=api;
  if(root)root.KingdomQuiz=api;
})(typeof globalThis!=='undefined'?globalThis:this,function(){
  'use strict';
  const DAILY_COUNT=20;
  const DAILY_DIFFICULTY={easy:5,medium:7,hard:8};
  const DIFFICULTIES=['easy','medium','hard'];
  const pad=n=>String(n).padStart(2,'0');

  function dayKey(value){
    if(typeof value==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(value))return value;
    const d=value instanceof Date?value:new Date(value===undefined?Date.now():value);
    if(Number.isNaN(d.getTime()))throw new RangeError('A valid date is required');
    return `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`;
  }
  function hashSeed(text){
    let h=2166136261;
    for(let i=0;i<text.length;i++){h^=text.charCodeAt(i);h=Math.imul(h,16777619)}
    return h>>>0;
  }
  function randomFor(seed){
    let a=hashSeed(seed);
    return()=>{a=(a+0x6D2B79F5)|0;let t=a;t=Math.imul(t^t>>>15,t|1);t^=t+Math.imul(t^t>>>7,t|61);return((t^t>>>14)>>>0)/4294967296};
  }
  function shuffled(items,seed){
    const out=items.slice(),random=randomFor(seed);
    for(let i=out.length-1;i>0;i--){const j=Math.floor(random()*(i+1));[out[i],out[j]]=[out[j],out[i]]}
    return out;
  }
  function selectDailyQuestions(bank,date=Date.now(),count=DAILY_COUNT){
    if(!Array.isArray(bank))throw new TypeError('Question bank must be an array');
    if(!Number.isInteger(count)||count<1)throw new RangeError('Question count must be a positive integer');
    const unique=new Map();
    for(const q of bank){if(q&&typeof q.id==='string'&&!unique.has(q.id))unique.set(q.id,q)}
    const questions=[...unique.values()];
    if(questions.length<count)throw new RangeError(`Need at least ${count} unique questions`);
    const day=dayKey(date),plan=count===DAILY_COUNT?DAILY_DIFFICULTY:{
      easy:Math.round(count*.25),medium:Math.round(count*.35),hard:count-Math.round(count*.25)-Math.round(count*.35)
    };
    const selected=[],used=new Set();
    for(const level of DIFFICULTIES){
      const n=Math.min(plan[level]||0,questions.filter(q=>q.difficulty===level).length);
      const pool=shuffled(questions.filter(q=>q.difficulty===level),`${day}:${level}`);
      for(const q of pool.slice(0,n)){selected.push(q);used.add(q.id)}
    }
    if(selected.length<count){
      const rest=shuffled(questions.filter(q=>!used.has(q.id)),`${day}:reserve`);
      selected.push(...rest.slice(0,count-selected.length));
    }
    return shuffled(selected,`${day}:order`).slice(0,count);
  }
  function summarize(questions,answers){
    const qs=Array.isArray(questions)?questions:[],as=Array.isArray(answers)?answers:[];
    let correct=0,streak=0,bestStreak=0,points=0;
    for(let i=0;i<qs.length;i++){
      if(as[i]!==undefined&&as[i]!==null&&Number(as[i])===Number(qs[i]?.answer)){
        correct++;streak++;bestStreak=Math.max(bestStreak,streak);
        points+=100+(streak>=3?25:0);
      }else streak=0;
    }
    return{correct,total:qs.length,percent:qs.length?Math.round(correct/qs.length*100):0,points,bestStreak};
  }
  function rankForScore(correct,total=DAILY_COUNT){
    if(total>0&&correct===total)return{title:'Perfect Recall',icon:'👑'};
    if(correct>=Math.ceil(total*.8))return{title:'Scripture Sleuth',icon:'🔎'};
    if(correct>=Math.ceil(total*.55))return{title:'Steady Scholar',icon:'📖'};
    return{title:'Word Explorer',icon:'🌱'};
  }
  return{DAILY_COUNT,DAILY_DIFFICULTY,dayKey,selectDailyQuestions,summarize,rankForScore};
});
