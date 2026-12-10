/* KINGDOM BIBLE — shared Scripture reference engine
   ------------------------------------------------------------------
   One parser for every surface that accepts a Bible reference: the reader,
   Search, Ministry Mode, the phone remote (via server.js) and Voice Preacher
   Mode. It understands what people actually type AND what preachers actually
   say:

     typed    "John 3:16"  "jn 3 16"  "Jn.3.16"  "1john2:5"  "John 3:16-18"
     spoken   "the book of John chapter number one verse three"
              "first John chapter two verse five"
              "Psalm one hundred and nineteen verse one hundred and five"
              "John three sixteen to eighteen"
     sloppy   "jhon 3:16"  "revelations 21 4"  "song of songs 2 1"

   Book matching runs in tiers, strictest first, exactly as the handover note
   demands: exact -> prefix -> subsequence -> edit distance. Free-speech
   scanning (Voice Mode) uses only the strict tiers so a sermon never
   hallucinates a reference; typed input gets the forgiving tiers too.

   Dependency-free and DOM-free so server.js and the Node tests can require it,
   exactly like hub-probe.js. Exposes window.KingdomRef in the browser. */
(function(root,factory){
  'use strict';
  if(typeof module==='object'&&module.exports)module.exports=factory();
  else root.KingdomRef=factory();
})(typeof self!=='undefined'?self:this,function(){
'use strict';

const has=(o,k)=>Object.prototype.hasOwnProperty.call(o,k);
const SMALL={one:1,two:2,three:3,four:4,five:5,six:6,seven:7,eight:8,nine:9,ten:10,
  eleven:11,twelve:12,thirteen:13,fourteen:14,fifteen:15,sixteen:16,seventeen:17,eighteen:18,nineteen:19};
const TENS={twenty:20,thirty:30,forty:40,fifty:50,sixty:60,seventy:70,eighty:80,ninety:90};
const ORDINAL={first:'1',second:'2',third:'3'};
/* words that may follow an ordinal / roman numeral when it names a book */
const NUMBERED=/^(samuel|kings|chronicles|corinthians|thessalonians|timothy|peter|john|epistle|book)/;
/* conversational filler that never changes which verse is meant.
   NOTE: "numbers" (the book) is NOT here — only the singular "number"
   ("chapter number one"). "of"/"the" are also stripped from book names inside
   compact(), so "Song of Solomon" still matches. */
const FILLER=new Set(['the','a','an','holy','book','books','gospel','epistle','letter',
  'according','saint','st','of','to','unto','into','please','open','opened','read','reading',
  'turn','turning','go','going','give','me','us','show','bring','take','from','in','at',
  'with','it','says','say','said','number']);
const RANGE=new Set(['to','through','thru','till','until']);
const VERSEWORD=new Set(['verse','verses','vs','ver','v']);

/* ---- spoken numbers -> digits -------------------------------------------
   Conservative on purpose: "three sixteen" must become "3 16" (chapter then
   verse), never 19. Only real English compounds are merged:
   tens+unit ("twenty three" -> 23) and hundreds ("one hundred and five"). */
function wordsToDigits(toks){
  const out=[];let i=0;
  while(i<toks.length){
    const t=toks[i];
    if(!has(SMALL,t)&&!has(TENS,t)&&t!=='hundred'){out.push(t);i++;continue}
    let val=0,used=0;
    if(has(SMALL,t)){val=SMALL[t];used=1}
    else if(has(TENS,t)){
      val=TENS[t];used=1;
      const nx=toks[i+1];
      if(has(SMALL,nx)&&SMALL[nx]<10){val+=SMALL[nx];used=2}
    }
    else{val=100;used=1} /* bare "hundred" */
    if(toks[i+used]==='hundred'&&val>0&&val<10){
      val*=100;used++;
      let j=i+used;
      if(toks[j]==='and')j++;
      const w=toks[j];
      if(has(TENS,w)){
        val+=TENS[w];j++;
        const nx=toks[j];
        if(has(SMALL,nx)&&SMALL[nx]<10){val+=SMALL[nx];j++}
      }else if(has(SMALL,w)){val+=SMALL[w];j++}
      used=j-i;
    }
    out.push(String(val));i+=used;
  }
  return out;
}

/* ---- normalisation pipeline --------------------------------------------- */
function normalize(input,opts){
  const keepFiller=!!(opts&&opts.keepFiller);
  let s=String(input||'').toLowerCase();
  s=s.replace(/[\u2013\u2014\u2212]/g,'-');          /* en/em dash -> hyphen   */
  s=s.replace(/(\d)\s*[.,]\s*(\d)/g,'$1:$2');        /* "3.16" / "3,16" -> 3:16*/
  s=s.replace(/[^a-z0-9\s:\-]/g,' ');                /* strip punctuation      */
  s=s.replace(/(\d)(st|nd|rd|th)\b/g,'$1');          /* 1st -> 1               */
  s=s.replace(/([a-z])-(?=[a-z])/g,'$1 ');           /* twenty-three           */
  /* A hyphen is only meaningful as a RANGE marker between two digits
     ("John 3:16-18"). Anywhere else it is a stray separator, and leaving it
     in place let compact() glue it onto the book name: "John -3:16" became
     "john3", which prefix-matched "john" and silently answered John 16
     instead of John 3:16. Demote every other hyphen to a space so the input
     is read the way it was meant. */
  s=s.replace(/(\d)-(\d)/g,'$1\u0000$2');            /* protect real ranges    */
  s=s.replace(/-/g,' ');
  s=s.replace(/\u0000/g,'-');
  s=s.replace(/([a-z])(?=\d)/g,'$1 ').replace(/(\d)(?=[a-z])/g,'$1 '); /* 1john */
  let toks=s.split(/\s+/).filter(Boolean);
  /* ordinal words and roman numerals before numbered books */
  for(let i=0;i<toks.length;i++){
    const nxt=toks[i+1]||'';
    if(has(ORDINAL,toks[i])&&NUMBERED.test(nxt))toks[i]=ORDINAL[toks[i]];
    else if(toks[i]==='ii'&&NUMBERED.test(nxt))toks[i]='2';
    else if(toks[i]==='iii'&&NUMBERED.test(nxt))toks[i]='3';
    else if(toks[i]==='i'&&NUMBERED.test(nxt))toks[i]='1';
  }
  toks=wordsToDigits(toks);
  const out=[];
  for(let i=0;i<toks.length;i++){
    const t=toks[i],prev=out[out.length-1]||'',next=toks[i+1]||'';
    if(RANGE.has(t)&&/\d$/.test(prev)&&/^\d/.test(next)){out.push('-');continue}
    if(VERSEWORD.has(t)){out.push(':');continue}
    if(t==='chapter'||t==='chapters')continue;
    if(!keepFiller&&FILLER.has(t))continue;
    out.push(t);
  }
  return out.join(' ')
    .replace(/\s*:\s*/g,':').replace(/:{2,}/g,':')
    .replace(/\s*-\s*/g,'-')
    .replace(/^[:\- ]+/,'').replace(/\s+/g,' ').trim();
}

/* ---- book matching ------------------------------------------------------- */
const _idx=typeof WeakMap!=='undefined'?new WeakMap():null;
function compact(s){
  return String(s||'').toLowerCase().split(/\s+/)
    .filter(w=>w&&w!=='of'&&w!=='the').join('').replace(/[^a-z0-9]/g,'');
}
function index(books){
  if(_idx&&_idx.has(books))return _idx.get(books);
  const ix=books.map((b,i)=>{
    const keys=new Set([compact(b.name)]);
    if(b.abbr)keys.add(compact(b.abbr));
    for(const a of b.aliases||[])keys.add(compact(a));
    keys.delete('');
    return{i,name:compact(b.name),keys:[...keys]};
  });
  if(_idx)_idx.set(books,ix);
  return ix;
}
function isSubseq(a,b){let i=0;for(const ch of b){if(ch===a[i])i++}return i===a.length}
/* Damerau-Levenshtein: a transposed typo ("jhon") must cost 1, not 2 */
function editDist(a,b,max){
  if(Math.abs(a.length-b.length)>max)return max+1;
  const m=a.length,n=b.length;
  let prev2=null,prev=new Array(n+1),cur=new Array(n+1);
  for(let j=0;j<=n;j++)prev[j]=j;
  for(let i=1;i<=m;i++){
    cur[0]=i;let best=cur[0];
    for(let j=1;j<=n;j++){
      cur[j]=Math.min(prev[j]+1,cur[j-1]+1,prev[j-1]+(a[i-1]===b[j-1]?0:1));
      if(i>1&&j>1&&a[i-1]===b[j-2]&&a[i-2]===b[j-1])cur[j]=Math.min(cur[j],prev2[j-2]+1);
      if(cur[j]<best)best=cur[j];
    }
    if(best>max)return max+1;
    prev2=prev;prev=cur;cur=new Array(n+1);
  }
  return prev[n];
}
/* -> book index or -1. opts.fuzzy=false keeps only the strict tiers
   (free-speech scanning); typed input defaults to fuzzy=true. */
function matchBook(q,books,opts){
  const o=opts||{},fuzzy=o.fuzzy!==false,qc=compact(q);
  if(!qc)return -1;
  const ix=index(books);
  for(const e of ix)if(e.keys.indexOf(qc)>=0)return e.i;                 /* exact */
  if(qc.length>=3){                                                     /* prefix */
    const pre=ix.filter(e=>e.name.startsWith(qc)||qc.startsWith(e.name)
      ||e.keys.some(k=>k.length>=3&&k.startsWith(qc)));
    if(pre.length===1)return pre[0].i;
    if(pre.length>1&&!fuzzy)return -1;
  }
  if(!fuzzy)return -1;
  /* Short queries must never reach the fuzzy tiers. At 1-3 characters almost
     every abbreviation in the canon is within edit distance 1, so "abc 1:1"
     resolved to Acts (via the alias "ac") and "x 1:1" to Exodus (via "ex") —
     a confident wrong verse instead of a "Reference not found". A real book
     token needs at least 4 characters before a guess is defensible; below
     that, only the exact and unique-prefix tiers above may match. */
  if(qc.length<4)return -1;
  if(qc.length>=4){                                                     /* subsequence */
    const sub=ix.filter(e=>isSubseq(qc,e.name));
    if(sub.length===1)return sub[0].i;
  }
  const th=qc.length<=4?1:2;                                            /* edit distance */
  let best=th+1,hits=[];
  for(const e of ix){
    const dn=editDist(qc,e.name,th);
    let d=dn;
    for(const k of e.keys){const dk=editDist(qc,k,th);if(dk<d)d=dk}
    if(d<best){best=d;hits=[{i:e.i,onName:dn===d}]}
    else if(d===best)hits.push({i:e.i,onName:dn===d});
  }
  if(best>th)return -1;
  if(hits.length===1)return hits[0].i;
  /* a tie on distance: the full book name outranks an alias ("jhon" is John,
     not Jonah's "jon" alias) — but only when that leaves exactly one book */
  const named=hits.filter(h=>h.onName);
  return named.length===1?named[0].i:-1;
}

/* validate chapter/verse against the canon shape (verse counts are validated
   later against the actual text by the caller) */
function refine(bi,chapter,verse,verseEnd,books){
  const b=books[bi];if(!b)return null;
  /* single-chapter books: "Jude 5" means Jude 1:5 */
  if(b.chapters===1&&chapter>1&&verse==null){verse=chapter;chapter=1}
  if(!(chapter>=1&&chapter<=b.chapters))return null;
  if(verse!=null&&!(verse>=1&&verse<=200))return null;
  if(verseEnd!=null&&(verse==null||verseEnd<=verse||verseEnd>200))verseEnd=null;
  return{book:bi,chapter,verse:verse==null?null:verse,verseEnd:verseEnd==null?null:verseEnd};
}

/* ---- spoken translation switching -----------------------------------------
   Voice aliases may select only text the app actually ships. In particular,
   NKJV/NIV/ESV/AMP are not KJV or WEB aliases; treating them as such showed a
   different Bible while claiming to honour the requested edition. */
const VERSION_ALIASES={
  'king james version':'kjv','king james':'kjv',kjv:'kjv',
  'american standard version':'asv','american standard':'asv',asv:'asv',
  'world english bible':'web','world english':'web',web:'web',
  'berean standard bible':'bsb','berean standard':'bsb',bsb:'bsb',
  'darby bible':'dby','darby translation':'dby',darby:'dby',dby:'dby',
  "young s literal translation":'ylt',"young s literal":'ylt',ylt:'ylt',
  'geneva bible':'gnv',geneva:'gnv',gnv:'gnv'
};
const UNAVAILABLE_VERSION_NAMES=['new king james version','new king james','new kjv','nkjv',
  'new international version','niv','english standard version','esv',
  'amplified bible','amplified version','amplified','amp'];
const UNAVAILABLE_VERSION_LABELS={
  'new king james version':'NKJV','new king james':'NKJV','new kjv':'NKJV',nkjv:'NKJV',
  'new international version':'NIV',niv:'NIV',
  'english standard version':'ESV',esv:'ESV',
  'amplified bible':'AMP','amplified version':'AMP',amplified:'AMP',amp:'AMP'
};
function detectUnavailableVersion(text){
  const s=' '+String(text||'').toLowerCase().replace(/[^a-z\s]/g,' ').replace(/\s+/g,' ').trim()+' ';
  for(const name of UNAVAILABLE_VERSION_NAMES)if(s.indexOf(' '+name+' ')>=0)return UNAVAILABLE_VERSION_LABELS[name];
  return null;
}
function detectVersion(text,known){
  const s=' '+String(text||'').toLowerCase().replace(/[^a-z\s]/g,' ').replace(/\s+/g,' ').trim()+' ';
  const hasName=name=>s.indexOf(' '+name+' ')>=0;
  /* Refuse an explicit unavailable-version request before checking shorter
     aliases ("New King James" contains the words "King James"). */
  if(detectUnavailableVersion(text))return null;
  const keys=Object.keys(VERSION_ALIASES).sort((a,b)=>b.length-a.length);
  for(const k of keys){
    if(hasName(k)){
      const tr=VERSION_ALIASES[k];
      if(!known||known.indexOf(tr)>=0)return tr;
    }
  }
  return null;
}

/* ---- parse one typed/spoken reference ------------------------------------
   opts.numberStyle: 'chapter' (default, unchanged) keeps "Genesis 13" as
   chapter 13; 'split' reads a bare two-digit number as chapter+verse
   ("Genesis 13" -> 1:3). Psalms + explicit "chapter" always stay chapters.
   -> {book, chapter, verse|null, verseEnd|null} or null. verse===null means
   the whole chapter was asked for. */
const REF_RE=/^(.+?)\s+(\d{1,3})(?:[:\s](\d{1,3})(?:-(\d{1,3}))?)?$/;
function parse(input,books,opts){
  if(!Array.isArray(books)||!books.length)return null;
  const rawInput=String(input||'');
  const saidChapter=/\bchapters?\b/i.test(rawInput);
  let s=normalize(input);
  if(!s)return null;
  let m=s.match(REF_RE);
  if(!m){m=s.replace(/:/g,' ').replace(/\s+/g,' ').match(REF_RE);if(!m)return null}
  const bi=matchBook(m[1],books,opts);
  if(bi<0)return null;
  const style=opts&&opts.numberStyle;
  if(style==='split'&&!saidChapter&&m[3]==null&&/^\d{2}$/.test(m[2])){
    const b=books[bi];
    const nm=String((b&&b.name)||'').toLowerCase();
    const isPsalm=(nm==='psalm'||nm==='psalms')||(b&&b.chapters===150);
    if(!isPsalm){
      const c=+m[2][0],v=+m[2][1];
      if(v>=1)return refine(bi,c,v,null,books);
    }
  }
  return refine(bi,+m[2],m[3]?+m[3]:null,m[4]?+m[4]:null,books);
}

/* ---- scan free speech for the most recent reference ----------------------
   Strict book matching only — a sermon must never trigger a fuzzy guess.
   `atEnd` is true when the recognised reference is the last thing in this
   speech frame. Voice Preacher Mode uses it as a fuse: a complete verse that
   is followed by more speech dispatches now, while a reference at the edge of
   a frame gets a short chance to grow before it is sent.
   -> {type:'ref',book,chapter,verse,verseEnd,atEnd}
   -> {type:'verse',verse,verseEnd,atEnd} ("...now verse twenty five" — caller
      resolves it against the verse currently on the display)
   -> null */
const SCAN_RE=/((?:[1-3]\s)?[a-z]+(?:\s[a-z]+){0,2})\s(\d{1,3})(?:[:\s](\d{1,3})(?:-(\d{1,3}))?)?(?=[\s:]|$)/g;
/* The spoken word "verse" becomes a colon in normalize(), so "Jude verse five"
   arrives as "jude:5" with NO whitespace for SCAN_RE to split on. SCAN_RE then
   misses the book entirely and the fallback below reports a bare contextual
   "verse 5" - which app.js resolves inside whatever is already on the projector,
   so preaching Romans 8 and saying "Jude verse five" put ROMANS 8:5 on screen.
   This pattern keeps the book: a single-chapter book is exact (Jude 1:5), and a
   multi-chapter book hands the book on so the display can refuse a mismatch. */
const SCAN_VERSE_RE=/((?:[1-3]\s)?[a-z]+(?:\s[a-z]+){0,2}):(\d{1,3})(?:-(\d{1,3}))?(?=[\s:]|$)/g;
function frameAtEnd(text,s,m,hit){
  /* normalize() removes harmless spoken fillers for matching. Re-run it while
     retaining those words so "John 3:16 with us" is not mistaken for an edge
     reference merely because "with" and "us" are parser filler. */
  const edge=normalize(text,{keepFiller:true});
  if(edge.endsWith(m[0]))return true;
  const markers=[];
  if(hit.verseEnd!=null)markers.push('-'+hit.verseEnd);
  if(hit.verse!=null)markers.push(':'+hit.verse,' '+hit.verse);
  else markers.push(' '+hit.chapter);
  for(const marker of markers){
    const i=edge.lastIndexOf(marker);
    if(i>=0)return edge.slice(i+marker.length).trim()==='';
  }
  return m.index+m[0].length===s.length;
}
function scan(text,books,opts){
  if(!Array.isArray(books)||!books.length)return null;
  const s=normalize(text);
  if(!s)return null;
  const splitNums=!!(opts&&opts.numberStyle==='split');
  const rawSaidChapter=/\bchapters?\b/i.test(String(text||''));
  const splitHit=(bi,num)=>{
    if(!splitNums||rawSaidChapter||num==null||!/^\d{2}$/.test(String(num)))return null;
    const b=books[bi];
    const nm=String((b&&b.name)||'').toLowerCase();
    const isPsalm=(nm==='psalm'||nm==='psalms')||(b&&b.chapters===150);
    if(isPsalm)return null;
    const c=+String(num)[0],v=+String(num)[1];
    if(!(v>=1))return null;
    return refine(bi,c,v,null,books);
  };
  let best=null,m;
  SCAN_RE.lastIndex=0;
  while((m=SCAN_RE.exec(s))){
    const words=m[1].split(' ');
    let hit=null;
    for(let k=0;k<words.length&&!hit;k++){
      const bi=matchBook(words.slice(k).join(' '),books,{fuzzy:false});
      if(bi>=0){
        if(m[3]==null){const sp=splitHit(bi,m[2]);hit=sp||refine(bi,+m[2],m[3]?+m[3]:null,m[4]?+m[4]:null,books)}
        else hit=refine(bi,+m[2],m[3]?+m[3]:null,m[4]?+m[4]:null,books);
      }
    }
    if(hit){
      /* normalize strips punctuation and trailing whitespace, so the end of the
         match is a reliable indication that the recogniser has more words in
         this frame. Do not wait for isFinal: this is deliberately per-frame. */
      best={type:'ref',book:hit.book,chapter:hit.chapter,verse:hit.verse,
        verseEnd:hit.verseEnd,atEnd:frameAtEnd(text,s,m,hit)};
    }
    /* the phrase may have eaten a numbered-book prefix ("reading 1 john 2 5"):
       retry from inside the failed phrase */
    else SCAN_RE.lastIndex=m.index+words[0].length+1;
  }
  if(best)return best;
  /* book:verse ("Jude verse five" -> "jude:5") - see SCAN_VERSE_RE. */
  SCAN_VERSE_RE.lastIndex=0;
  while((m=SCAN_VERSE_RE.exec(s))){
    const words=m[1].split(' '),verse=+m[2],verseEnd=m[3]?+m[3]:null;
    let hit=null;
    for(let k=0;k<words.length&&!hit;k++){
      const bi=matchBook(words.slice(k).join(' '),books,{fuzzy:false});
      if(bi<0)continue;
      if(books[bi].chapters===1){
        /* A one-chapter book has no ambiguity: "Jude verse five" IS Jude 1:5. */
        const r=refine(bi,1,verse,verseEnd,books);
        if(r&&r.verse!=null)hit={type:'ref',book:r.book,chapter:1,verse:r.verse,verseEnd:r.verseEnd,atEnd:frameAtEnd(text,s,m,{chapter:1,verse:r.verse,verseEnd:r.verseEnd})};
      }else if(verse>=1&&verse<=200){
        /* Keep the book on a contextual verse. The presenter decides whether the
           named book is the one on the display; without it the book is lost. */
        const edge=normalize(text,{keepFiller:true});
        const marker=verseEnd&&verseEnd>verse?'-'+verseEnd:':'+verse;
        hit={type:'verse',book:bi,verse,verseEnd:verseEnd&&verseEnd>verse?verseEnd:null,atEnd:edge.endsWith(marker)||edge.endsWith(' '+verse)};
      }
    }
    if(hit)best=hit;
    else SCAN_VERSE_RE.lastIndex=m.index+words[0].length+1;
  }
  if(best)return best;
  let vm=null;
  const vre=/:([0-9]{1,3})(?:-([0-9]{1,3}))?/g;let v;
  while((v=vre.exec(s)))vm=v;
  if(vm){
    const verse=+vm[1],verseEnd=vm[2]?+vm[2]:null,edge=normalize(text,{keepFiller:true});
    const marker=verseEnd&&verseEnd>verse?'-'+verseEnd:':'+verse;
    const atEnd=edge.endsWith(marker)||edge.endsWith(' '+verse);
    if(verse>=1&&verse<=200)return{type:'verse',verse,verseEnd:verseEnd&&verseEnd>verse?verseEnd:null,atEnd};
  }
  return null;
}

/* ---- presenter voice commands --------------------------------------------
   Deliberately narrow phrases so ordinary preaching never fires one.
   Bare "next"/"previous" alone are ALSO commands when the frame holds almost
   nothing else — a preacher saying "next verse" split across interim frames
   ("next…" then "…verse") must still step immediately. Guarded by word-count
   so "the next thing Jesus said" never fires. */
function command(text){
  const s=' '+String(text||'').toLowerCase().replace(/[^a-z\s]/g,' ').replace(/\s+/g,' ').trim()+' ';
  const words=s.trim().split(/\s+/).filter(Boolean);
  const bare=(w)=>words.length<=3&&words[0]===w;
  if(/\b(next|following) (verse|scripture|slide|one)\b/.test(s)||bare('next'))return 'next';
  if(/\b(previous|preceding) (verse|scripture|slide|one)\b/.test(s)||/\bback (one|a) verse\b/.test(s)||/\b(one|a) verse back\b/.test(s)||bare('previous')||bare('back'))return 'prev';
  if(/\b(blank|clear|hide|black) (the |that )?(screen|display|projector)\b/.test(s))return 'blank';
  if(/\b(show|unblank|restore) (the |that )?(screen|display|verse)\b/.test(s)||/\bbring (the verse |it )?back\b/.test(s))return 'show';
  if(/\b(stop|pause|end) (the )?(listening|voice|recognition|dictation|microphone)\b/.test(s))return 'stop';
  return null;
}

/* format a parsed reference back into a canonical string */
function format(p,books){
  if(!p||!books||!books[p.book])return '';
  const base=books[p.book].name+' '+p.chapter;
  if(p.verse==null)return base;
  return base+':'+p.verse+(p.verseEnd?'-'+p.verseEnd:'');
}

return{normalize,parse,scan,command,matchBook,format,wordsToDigits,compact,detectVersion,detectUnavailableVersion,VERSION_ALIASES,VERSION:'1.2.1'};
});
