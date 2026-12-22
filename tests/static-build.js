#!/usr/bin/env node
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const root = path.join(__dirname, '..');
const dist = path.join(root, 'dist');
const result = spawnSync(process.execPath, [path.join(root, 'scripts/build-static.js')], { cwd: root, encoding: 'utf8' });
assert.strictEqual(result.status, 0, `static build failed:\n${result.stdout}\n${result.stderr}`);

for (const name of ['privacy.html', 'refund.html']) {
  const page = fs.readFileSync(path.join(dist, name), 'utf8');
  assert(!/\{\{WHATSAPP(?:_LINK|_BILLING)?\}\}/.test(page), `${name} has no unresolved WhatsApp placeholders`);
  assert(page.includes('https://wa.me/2348134438808?text='), `${name} has a usable WhatsApp support link`);
  assert(page.includes('+234 813 443 8808'), `${name} displays the shared support number`);
}
const admin = fs.readFileSync(path.join(dist, 'admin.html'), 'utf8');
assert(admin.includes('https://kingdom-bible.onrender.com/?admin=1'), 'static /admin points at the live gated portal');
assert(!/<form\b|admin\.js|admin-portal\.html/.test(admin), 'static /admin does not expose a nonfunctional admin login form');
assert(!fs.existsSync(path.join(dist, 'admin-portal.html')) && !fs.existsSync(path.join(dist, 'admin.js')),
  'the private admin shell and script are excluded from static output');
assert(fs.existsSync(path.join(dist, 'index.html')) && fs.existsSync(path.join(dist, 'sw.js')),
  'the app shell and service worker are in the static output');
assert(fs.existsSync(path.join(dist, 'analytics.js')) && fs.existsSync(path.join(dist, 'privacy-analytics.js')),
  'anonymous analytics and the privacy opt-out are included in the Vercel static build');
const translationIds=['kjv','asv','web','bsb','dby','ylt','gnv'];
const expectedVerseSlots={kjv:31102,asv:31102,web:31103,bsb:31102,dby:31102,ylt:31102,gnv:31090};
const canonicalBooks=JSON.parse(fs.readFileSync(path.join(dist,'data/books.json'),'utf8')).books;
for(const tr of translationIds){
  const corpusPath=path.join(dist,'data',`bible_${tr}.json`);
  assert(fs.existsSync(corpusPath),`static build includes the ${tr.toUpperCase()} search corpus`);
  const corpus=JSON.parse(fs.readFileSync(corpusPath,'utf8'));
  assert.strictEqual(corpus.key,tr,`${tr.toUpperCase()} corpus identifies itself`);
  assert.strictEqual(corpus.books.length,66,`${tr.toUpperCase()} corpus contains the 66 canonical books`);
  const verseSlots=corpus.books.reduce((n,book)=>n+book.reduce((m,chapter)=>m+chapter.length,0),0);
  assert.strictEqual(verseSlots,expectedVerseSlots[tr],`${tr.toUpperCase()} static corpus preserves its expected native verse numbering`);
  assert(corpus.books[42][2][15].length>20,`${tr.toUpperCase()} corpus has John 3:16`);
  const bookDir=path.join(dist,'data','bibles',tr);
  const meta=JSON.parse(fs.readFileSync(path.join(bookDir,'meta.json'),'utf8'));
  assert.strictEqual(meta.key,tr,`${tr.toUpperCase()} reader metadata matches its folder`);
  for(let bi=0;bi<canonicalBooks.length;bi++){
    const pathName=path.join(bookDir,`${bi}.json`);
    assert(fs.existsSync(pathName),`${tr.toUpperCase()} reader build includes ${canonicalBooks[bi].name}`);
    const book=JSON.parse(fs.readFileSync(pathName,'utf8'));
    assert.strictEqual(book.translation,tr,`${tr.toUpperCase()} ${canonicalBooks[bi].name} asset does not masquerade as another version`);
    assert.strictEqual(book.book,bi,`${tr.toUpperCase()} ${canonicalBooks[bi].name} asset has the correct book index`);
    assert.strictEqual(book.chapters.length,canonicalBooks[bi].chapters,`${tr.toUpperCase()} ${canonicalBooks[bi].name} has every chapter`);
  }
}
for (const asset of ['kingdom-bible-product-preview.jpg', 'kingdom-bible-product-preview.mp4']) {
  const built = path.join(dist, 'assets', asset);
  assert(fs.existsSync(built), `static build includes ${asset}`);
  assert.strictEqual(fs.statSync(built).size, fs.statSync(path.join(root, 'public', 'assets', asset)).size,
    `static build preserves the complete ${asset} asset`);
}

const vercel = JSON.parse(fs.readFileSync(path.join(root, 'vercel.json'), 'utf8'));
assert.strictEqual(vercel.buildCommand, 'node scripts/build-static.js');
assert.strictEqual(vercel.outputDirectory, 'dist');
const route = path => vercel.rewrites.find(x => x.source === path)?.destination;
const apiProxy=vercel.rewrites.find(x=>x.source==='/api/(.*)');
assert(apiProxy&&apiProxy.destination==='https://kingdom-bible.onrender.com/api/$1',
  'Vercel must proxy authenticated app APIs to Render so same-origin session cookies work on the static client');
assert(vercel.rewrites.indexOf(apiProxy)<vercel.rewrites.findIndex(x=>x.destination==='/index.html'),
  'the account API proxy must precede the SPA fallback');
const apiHeaders=vercel.headers.find(x=>x.source==='/api/(.*)')?.headers||[];
assert(apiHeaders.some(h=>h.key==='Cache-Control'&&h.value==='no-store'),
  'proxied private account responses must never be cached by the static host');
assert.strictEqual(route('/admin'), '/admin.html');
assert.strictEqual(route('/privacy'), '/privacy.html');
assert.strictEqual(route('/refund'), '/refund.html');
console.log('✓ Vercel static build renders legal contacts and sends /admin to the live gated portal');
