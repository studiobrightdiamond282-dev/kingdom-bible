#!/usr/bin/env node
'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {gunzipSync}=require('node:zlib');
const root=path.join(__dirname,'..');
const pub=path.join(root,'public');
const ids=['kjv','asv','web','bsb','dby','ylt','gnv'];
const labels={kjv:'KJV',asv:'ASV',web:'WEB',bsb:'BSB',dby:'DBY',ylt:'YLT',gnv:'GNV'};
const books=JSON.parse(fs.readFileSync(path.join(pub,'data/books.json'),'utf8')).books;
const sumVerses=items=>items.reduce((n,book)=>n+book.reduce((m,chapter)=>m+chapter.length,0),0);
const expectedCoverage={
  kjv:{slots:31102,filled:31102},asv:{slots:31102,filled:31086},web:{slots:31103,filled:31098},
  bsb:{slots:31102,filled:31086},dby:{slots:31102,filled:31099},ylt:{slots:31102,filled:31102},
  gnv:{slots:31090,filled:31090}
};
const expectedGaps={
  kjv:[],
  asv:['Matthew 17:21','Matthew 18:11','Matthew 23:14','Mark 7:16','Mark 9:44','Mark 9:46','Mark 11:26','Mark 15:28','Luke 17:36','Luke 23:17','John 5:4','Acts 8:37','Acts 15:34','Acts 24:7','Acts 28:29','Romans 16:24'],
  web:['Luke 17:36','Acts 8:37','Acts 15:34','Acts 24:7','Romans 16:25'],
  bsb:['Matthew 17:21','Matthew 18:11','Matthew 23:14','Mark 7:16','Mark 9:44','Mark 9:46','Mark 11:26','Mark 15:28','Luke 17:36','Luke 23:17','John 5:4','Acts 8:37','Acts 15:34','Acts 24:7','Acts 28:29','Romans 16:24'],
  dby:['Matthew 23:14','Acts 8:37','Acts 15:34'],
  ylt:[],gnv:[]
};
const normalize=text=>String(text||'').replace(/\s+/g,' ').trim();
const raw=path.join(root,'data/raw');
const emptyCoordinates=corpus=>corpus.books.flatMap((book,bi)=>book.flatMap((chapter,ci)=>chapter.flatMap((text,vi)=>
  typeof text==='string'&&!text.trim()?[`${books[bi].name} ${ci+1}:${vi+1}`]:[])));
let verseExample;
for(const id of ids){
  const publicCorpus=JSON.parse(fs.readFileSync(path.join(pub,`data/bible_${id}.json`),'utf8'));
  const serverCorpus=JSON.parse(fs.readFileSync(path.join(root,`data/bible_${id}.json`),'utf8'));
  assert.deepStrictEqual(publicCorpus,serverCorpus,`${id} server/search corpora match`);
  assert.strictEqual(publicCorpus.key,id,`${id} corpus ID`);
  assert.strictEqual(publicCorpus.books.length,66,`${id} covers all books`);
  assert.strictEqual(sumVerses(publicCorpus.books),expectedCoverage[id].slots,`${id} verse slot count is stable`);
  const filled=publicCorpus.books.flat(2).filter(text=>typeof text==='string'&&text.trim()).length;
  assert.strictEqual(filled,expectedCoverage[id].filled,`${id} contains every source verse (only known edition omissions remain empty)`);
  const john316=publicCorpus.books[42][2][15];
  if(id==='dby')assert(john316.startsWith('For God so loved'),'Darby source separators are restored at God boundaries');
  assert(typeof john316==='string'&&john316.length>20,`${id} John 3:16 is present`);
  if(id==='kjv')verseExample=john316;
  else assert.notStrictEqual(john316,verseExample,`${id} is not silently populated with KJV text`);

  const dir=path.join(pub,'data','bibles',id);
  const meta=JSON.parse(fs.readFileSync(path.join(dir,'meta.json'),'utf8'));
  assert.strictEqual(meta.key,id,`${id} metadata ID`);
  assert.strictEqual(meta.bookCount,66,`${id} metadata book count`);
  assert(meta.name&&meta.license,`${id} reader metadata includes edition and license`);
  for(let bi=0;bi<books.length;bi++){
    const file=path.join(dir,`${bi}.json`);
    assert(fs.existsSync(file),`${id} has ${books[bi].name} reader asset`);
    const chapterBook=JSON.parse(fs.readFileSync(file,'utf8'));
    assert.strictEqual(chapterBook.translation,id,`${id}/${bi} translation identity`);
    assert.strictEqual(chapterBook.book,bi,`${id}/${bi} canonical book index`);
    assert.strictEqual(chapterBook.name,books[bi].name,`${id}/${bi} canonical name`);
    assert.strictEqual(chapterBook.chapters.length,books[bi].chapters,`${id}/${bi} chapter count`);
    assert.deepStrictEqual(chapterBook.chapters,publicCorpus.books[bi],`${id}/${bi} reader and search texts agree`);
  }
}

/* Audit every known empty verse slot against the exact checked-in source input.
   No source omission is backfilled from another translation. */
for(const id of ids){
  const corpus=JSON.parse(fs.readFileSync(path.join(pub,`data/bible_${id}.json`),'utf8'));
  assert.deepStrictEqual(emptyCoordinates(corpus),expectedGaps[id],`${id} gap coordinates match the audited source omissions`);
}

const rawKjv=JSON.parse(fs.readFileSync(path.join(raw,'en_kjv.json'),'utf8'));
const kjvCorpus=JSON.parse(fs.readFileSync(path.join(pub,'data/bible_kjv.json'),'utf8'));
const asvRaw=JSON.parse(fs.readFileSync(path.join(raw,'en_asv.json'),'utf8'));
const asvCorpus=JSON.parse(fs.readFileSync(path.join(pub,'data/bible_asv.json'),'utf8'));
const asvGapSet=new Set(expectedGaps.asv);
for(let bi=0;bi<books.length;bi++)for(let ci=0;ci<books[bi].chapters;ci++){
  const kjvSourceChapter=rawKjv[bi].chapters[ci].map(normalize);
  const asvSourceChapter=asvRaw[bi].chapters[ci].map(normalize);
  assert.deepStrictEqual(kjvCorpus.books[bi][ci],kjvSourceChapter,`KJV ${books[bi].name} ${ci+1} matches its checked-in source`);
  const gaps=new Set(expectedGaps.asv.filter(ref=>ref.startsWith(`${books[bi].name} ${ci+1}:`)).map(ref=>Number(ref.split(':')[1])));
  assert.strictEqual(asvSourceChapter.length+gaps.size,kjvSourceChapter.length,
    `ASV ${books[bi].name} ${ci+1} source is shorter only by the recorded omitted references`);
  const rebuilt=[];let sourceIndex=0;
  for(let verse=1;verse<=kjvSourceChapter.length;verse++){
    if(gaps.has(verse))rebuilt.push('');
    else rebuilt.push(asvSourceChapter[sourceIndex++]);
  }
  assert.strictEqual(sourceIndex,asvSourceChapter.length,`ASV ${books[bi].name} ${ci+1} source entries are all accounted for`);
  assert.deepStrictEqual(asvCorpus.books[bi][ci],rebuilt,`ASV ${books[bi].name} ${ci+1} matches its source with only explicit canonical gaps`);
}
assert.strictEqual(asvGapSet.size,16,'ASV has exactly the 16 source-verified canonical omissions');

const webSourceGaps=[];
const webCorpus=JSON.parse(fs.readFileSync(path.join(pub,'data/bible_web.json'),'utf8'));
for(let bi=0;bi<books.length;bi++){
  const source=JSON.parse(fs.readFileSync(path.join(raw,'web',`${books[bi].name.toLowerCase().replace(/\s+/g,'')}.json`),'utf8'));
  const chapterNumbers=Object.keys(source).map(Number).sort((a,b)=>a-b);
  assert.deepStrictEqual(chapterNumbers,Array.from({length:books[bi].chapters},(_,i)=>i+1),`WEB ${books[bi].name} source chapters are sequential`);
  for(const chapterNumber of chapterNumbers){
    const sourceChapter=source[String(chapterNumber)],verseNumbers=Object.keys(sourceChapter).map(Number).sort((a,b)=>a-b);
    assert.deepStrictEqual(verseNumbers,Array.from({length:verseNumbers.length},(_,i)=>i+1),
      `WEB ${books[bi].name} ${chapterNumber} source verse records retain numbered positions`);
    const rebuilt=verseNumbers.map(verse=>{
      const text=normalize(sourceChapter[String(verse)]);
      if(!text)webSourceGaps.push(`${books[bi].name} ${chapterNumber}:${verse}`);
      return text;
    });
    assert.deepStrictEqual(webCorpus.books[bi][chapterNumber-1],rebuilt,
      `WEB ${books[bi].name} ${chapterNumber} retains the source's numbered text and blank records`);
  }
}
assert.deepStrictEqual(webSourceGaps,expectedGaps.web,'WEB empty source records are exactly the audited gap list');

for(const id of ['bsb','dby','ylt']){
  const source=JSON.parse(gunzipSync(fs.readFileSync(path.join(raw,'translations',`${id}.json.gz`))).toString('utf8'));
  const corpus=JSON.parse(fs.readFileSync(path.join(pub,`data/bible_${id}.json`),'utf8'));
  assert.strictEqual(source.books.length,66,`${id} pinned source has the full 66-book canon`);
  const sourceGaps=[];
  for(let bi=0;bi<books.length;bi++){
    assert.strictEqual(source.books[bi].chapters.length,books[bi].chapters,`${id} ${books[bi].name} source chapter count`);
    for(let ci=0;ci<books[bi].chapters;ci++){
      const indexed=new Map();
      for(const [index,verse] of source.books[bi].chapters[ci].verses.entries()){
        const number=Number(verse.verse==null?index+1:verse.verse);
        assert(Number.isInteger(number)&&number>0&&!indexed.has(number),`${id} ${books[bi].name} ${ci+1} has unique numbered source verses`);
        let text=normalize(verse.text);
        if(id==='dby')text=text.replace(/(?<=[a-z])(?=God(?:head)?\b)/g,' ');
        indexed.set(number,text);
      }
      assert(indexed.size>0,`${id} ${books[bi].name} ${ci+1} source is not empty`);
      const max=Math.max(...indexed.keys()),rebuilt=Array(max).fill('');
      for(const [number,text] of indexed){
        rebuilt[number-1]=text;
        if(!text)sourceGaps.push(`${books[bi].name} ${ci+1}:${number}`);
      }
      assert.deepStrictEqual(corpus.books[bi][ci],rebuilt,`${id} ${books[bi].name} ${ci+1} matches its pinned numbered source`);
    }
  }
  assert.deepStrictEqual(sourceGaps,expectedGaps[id],`${id} blank source verse records match the audited omission list`);
}

const gnvSource=gunzipSync(fs.readFileSync(path.join(raw,'translations','gnv.txt.gz'))).toString('utf8').replace(/^\uFEFF/,'');
const gnvCorpus=JSON.parse(fs.readFileSync(path.join(pub,'data/bible_gnv.json'),'utf8'));
const gnvBookIndex=new Map(books.map((book,index)=>[book.name,index]));
gnvBookIndex.set('Psalm',18);gnvBookIndex.set('Song of Songs',21);
const seenGeneva=new Set();let genevaRows=0;
for(const line of gnvSource.split(/\r?\n/)){
  if(!line.trim()||line==='GENEVA'||line==='1599 Geneva Bible')continue;
  const match=line.match(/^(.+?)\s+(\d+):(\d+)\t(.+)$/);
  assert(match,`Geneva source line has a valid numbered reference: ${line.slice(0,80)}`);
  const [,name,chapterText,verseText,sourceText]=match,bi=gnvBookIndex.get(name),chapter=Number(chapterText),verse=Number(verseText);
  assert(Number.isInteger(bi)&&Number.isInteger(chapter)&&Number.isInteger(verse),`Geneva source reference is canonical: ${name} ${chapter}:${verse}`);
  const key=`${bi}:${chapter}:${verse}`;assert(!seenGeneva.has(key),`Geneva source reference is unique: ${name} ${chapter}:${verse}`);seenGeneva.add(key);
  assert.strictEqual(gnvCorpus.books[bi][chapter-1][verse-1],normalize(sourceText),`Geneva ${name} ${chapter}:${verse} matches its pinned source`);
  genevaRows++;
}
assert.strictEqual(genevaRows,expectedCoverage.gnv.filled,'Geneva output retains every source-native numbered verse');

const app=fs.readFileSync(path.join(pub,'app.js'),'utf8');
const server=fs.readFileSync(path.join(root,'server.js'),'utf8');
const voice=fs.readFileSync(path.join(pub,'voice.js'),'utf8');
const worker=fs.readFileSync(path.join(pub,'search-worker.js'),'utf8');
const remote=fs.readFileSync(path.join(pub,'remote.html'),'utf8');
const remoteClient=fs.readFileSync(path.join(pub,'remote.js'),'utf8');
const sw=fs.readFileSync(path.join(pub,'sw.js'),'utf8');
const sourceNotes=fs.readFileSync(path.join(root,'data/raw/translations/SOURCES.md'),'utf8');
const openapi=JSON.parse(fs.readFileSync(path.join(pub,'openapi.json'),'utf8'));
const allowlist=server.match(/const TRANSLATIONS=\[([^\]]+)\]/)?.[1]||'';
for(const id of ids){
  assert(app.includes(`${id}:'${labels[id]}'`),`reader exposes ${labels[id]}`);
  assert(allowlist.includes(`'${id}'`),`server accepts ${id}`);
  assert(voice.includes(`value="${id}"`),`Voice Mode exposes ${id}`);
  assert(worker.includes(`'${id}'`),`search worker supports ${id}`);
  assert(remote.includes(`data-tr="${id}"`),`phone remote exposes ${id}`);
  assert(sw.includes(`/data/bibles/${id}/42.json`),`offline shell includes a John chapter for ${id}`);
  if(!['kjv','asv','web'].includes(id))assert(sourceNotes.includes(`| \`${id}\` |`),`${id} source/licensing notice is recorded`);
}
assert.deepStrictEqual(openapi.components.schemas.Presentation.properties.translation.enum,ids,
  'OpenAPI documents exactly the versions the API serves for live presentation');
const verseOperation=openapi.paths['/api/verse'].get;
assert.deepStrictEqual(verseOperation.parameters.find(parameter=>parameter.name==='tr').schema.enum,ids,
  'OpenAPI documents exactly the versions the verse endpoint serves');
assert(verseOperation.responses['400'],'OpenAPI documents explicit unsupported-version rejection');
assert(app.includes('No other translation was substituted.'),'reader explicitly rejects mismatched translation payloads');
assert(remoteClient.includes('if(v.translation!==tr)'),'phone remote checks the API response edition before sending its text');
assert(remoteClient.includes("translation:live.translation||tr"),'phone theme changes preserve the edition of the currently displayed text');
assert(remoteClient.includes("if(!result.ok){msg.textContent=result.error"),'phone remote does not claim success when the hub rejects an edition mismatch');
console.log('✓ Seven Bible editions: source-audited gaps, 66 reader assets each, matching search/API corpora, UI selectors and licensing metadata');
