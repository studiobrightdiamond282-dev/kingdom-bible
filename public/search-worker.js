'use strict';
const TRANSLATIONS=new Set(['kjv','asv','web','bsb','dby','ylt','gnv']);
const BOOK_NAMES=['Genesis','Exodus','Leviticus','Numbers','Deuteronomy','Joshua','Judges','Ruth','1 Samuel','2 Samuel','1 Kings','2 Kings','1 Chronicles','2 Chronicles','Ezra','Nehemiah','Esther','Job','Psalms','Proverbs','Ecclesiastes','Song of Solomon','Isaiah','Jeremiah','Lamentations','Ezekiel','Daniel','Hosea','Joel','Amos','Obadiah','Jonah','Micah','Nahum','Habakkuk','Zephaniah','Haggai','Zechariah','Malachi','Matthew','Mark','Luke','John','Acts','Romans','1 Corinthians','2 Corinthians','Galatians','Ephesians','Philippians','Colossians','1 Thessalonians','2 Thessalonians','1 Timothy','2 Timothy','Titus','Philemon','Hebrews','James','1 Peter','2 Peter','1 John','2 John','3 John','Jude','Revelation'];
const cache=Object.create(null),pending=Object.create(null);
let booksPromise=null;
async function loadBooks(){
  if(!booksPromise)booksPromise=(async()=>{
    const response=await fetch('/data/books.json');
    if(!response.ok)throw new Error(`Could not load the Bible book index (HTTP ${response.status}).`);
    let data;
    try{data=await response.json()}catch{throw new Error('The Bible book index is not valid JSON.')}
    if(!data||!Array.isArray(data.books)||data.books.length!==BOOK_NAMES.length||
      data.books.some((book,index)=>!book||book.id!==index||book.name!==BOOK_NAMES[index]||!Number.isInteger(book.chapters)||book.chapters<1))
      throw new Error('The Bible book index is incomplete or has an unexpected canon.');
    return data.books;
  })().catch(error=>{booksPromise=null;throw error});
  return booksPromise;
}
async function loadBible(translation){
  if(cache[translation])return cache[translation];
  if(!pending[translation])pending[translation]=(async()=>{
    const books=await loadBooks();
    const response=await fetch(`/data/bible_${translation}.json`);
    if(!response.ok)throw new Error(`Could not load the ${translation.toUpperCase()} search index (HTTP ${response.status}).`);
    let data;
    try{data=await response.json()}catch{throw new Error(`The ${translation.toUpperCase()} search index is not valid JSON.`)}
    if(!data||data.key!==translation||!Array.isArray(data.books)||data.books.length!==books.length||
      data.books.some((book,index)=>!Array.isArray(book)||book.length!==books[index].chapters||
        book.some(chapter=>!Array.isArray(chapter)||!chapter.length||chapter.some(text=>typeof text!=='string'))))
      throw new Error(`The ${translation.toUpperCase()} search index is incomplete or belongs to a different version.`);
    cache[translation]=data;
    return data;
  })().finally(()=>delete pending[translation]);
  return pending[translation];
}
self.onmessage=async e=>{
  const {type,query,translation='kjv',testament='all',book='all',limit=120}=e.data||{};
  if(type!=='search')return;
  const q=String(query||'').trim(),tr=String(translation||'').toLowerCase();
  if(!TRANSLATIONS.has(tr)){postMessage({type:'error',query,message:`Unsupported Bible translation "${tr||'(empty)'}".`});return}
  if(!q){postMessage({type:'results',query,results:[],total:0});return}
  try{
    if(!cache[tr])postMessage({type:'status',message:`Loading ${tr.toUpperCase()} index…`});
    const d=await loadBible(tr),exact=/^".*"$/.test(q);
    const needle=(exact?q.slice(1,-1):q).toLowerCase(),results=[];let total=0;
    for(let bi=0;bi<d.books.length;bi++){
      if(testament==='ot'&&bi>38||testament==='nt'&&bi<39)continue;
      if(book!=='all'&&Number(book)!==bi)continue;
      for(let ci=0;ci<d.books[bi].length;ci++)for(let vi=0;vi<d.books[bi][ci].length;vi++){
        const text=d.books[bi][ci][vi],at=text.toLowerCase().indexOf(needle);
        if(at>=0){total++;if(results.length<limit)results.push({book:bi,bookName:BOOK_NAMES[bi],chapter:ci+1,verse:vi+1,text,at,len:needle.length,translation:tr});}
      }
    }
    postMessage({type:'results',query,results,total});
  }catch(error){postMessage({type:'error',query,message:String(error.message||error)});}
};
