'use strict';

/* Small retrieval layer for KINGDOM AI. It supplies verified, local Bible text
   to the configured model so answers are grounded in the app's own canon rather
   than relying only on the model's memory. This module never calls a provider. */
const STOP_WORDS = new Set((
  'a an and are as at be been but by can could did do does for from give had has have how i in is it me my of on or please say show tell that the their them then there these this to was we were what when where which who why will with would you your ' +
  'bible book chapter explain meaning mean verse verses scripture scriptures'
).split(/\s+/));

function normalizeWord(value) {
  let word = String(value || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
  if (word.length > 5 && word.endsWith('ied')) word = word.slice(0, -3) + 'y';
  else if (word.length > 6 && word.endsWith('ying')) word = word.slice(0, -3);
  else if (word.length > 6 && word.endsWith('ing')) word = word.slice(0, -3);
  else if (word.length > 6 && word.endsWith('est')) word = word.slice(0, -3);
  else if (word.length > 4 && word.endsWith('ed')) word = word.slice(0, -2);
  else if (word.length > 4 && word.endsWith('ies')) word = word.slice(0, -3) + 'y';
  else if (word.length > 4 && word.endsWith('es')) word = word.slice(0, -2);
  else if (word.length > 3 && word.endsWith('s')) word = word.slice(0, -1);
  return word;
}

function words(value) {
  return (String(value || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().match(/[a-z0-9]+/g) || [])
    .map(normalizeWord).filter(Boolean);
}

function queryTerms(question) {
  const original = [...new Set(words(question).filter(word => word.length > 2 && !STOP_WORDS.has(word)))].slice(0, 12);
  const terms = new Set(original);
  const q = String(question || '').toLowerCase();
  const entityTerms = [];
  const relationTerms = [];
  // Common Bible fact questions often ask for an actor by a different word than
  // the text uses. The relationship term stays a direct hit, while names are
  // narrower expansions; the model must still see supporting Scripture text.
  if (/\b(?:betray(?:al|ed|est|ing|s|er|ers)?|betrayer|traitor|deliver(?:ed|est|ing|s)?|hand(?:ed)?\s+over|turn(?:ed)?\s+over)\b/.test(q)) {
    const relations = [normalizeWord('betray'), normalizeWord('deliver')];
    if (/\bhand(?:ed)?\s+over\b/.test(q)) relations.push(normalizeWord('hand'));
    if (/\bturn(?:ed)?\s+over\b/.test(q)) relations.push(normalizeWord('turn'));
    relationTerms.push(...relations);
    relations.forEach(term => { terms.add(term); if (!original.includes(term)) original.push(term); });
    entityTerms.push(normalizeWord('Judas'), normalizeWord('Iudas'), normalizeWord('Iscariot'), normalizeWord('Iscariote'));
    entityTerms.forEach(term => terms.add(term));
    if (/\bjesus\b/.test(q)) terms.add(normalizeWord('Iesus'));
  }
  if (/\b(?:den(?:ied|ies|ying|ial|iest)?|deny)\b/.test(q)) {
    const verb = normalizeWord('deny');
    relationTerms.push(verb);
    terms.add(verb);
    if (!original.includes(verb)) original.push(verb);
    entityTerms.push(normalizeWord('Peter'));
    entityTerms.forEach(term => terms.add(term));
  }
  const asksForPerson = /\bwho\b|\bwhich\s+(?:disciple|person|one)\b/.test(q);
  return { original, terms: [...terms].slice(0, 16), entityTerms, relationTerms, requireEntity: asksForPerson && entityTerms.length > 0 };
}

function extractReferences(question, parseRef) {
  if (typeof parseRef !== 'function') return [];
  const pattern = /\b(?:(?:[1-3]|first|second|third)\s+)?[a-z][a-z.'’]*(?:\s+(?:of|and|the)\s+[a-z][a-z.'’]*){0,3}\s+\d{1,3}(?::\d{1,3}(?:\s*[-–]\s*\d{1,3})?)?/gi;
  const found = [];
  for (const match of String(question || '').matchAll(pattern)) {
    const parsed = parseRef(match[0]);
    if (parsed) found.push({ input: match[0], parsed });
    if (found.length >= 3) break;
  }
  return found;
}

function chapterFor(parsed, books, bible) {
  if (!parsed || !Number.isInteger(parsed.book) || !Number.isInteger(parsed.chapter)) return null;
  const book = books[parsed.book];
  const chapters = bible && bible.books && bible.books[parsed.book];
  const chapter = chapters && chapters[parsed.chapter - 1];
  return book && Array.isArray(chapter) ? { book, chapter, bookIndex: parsed.book } : null;
}

function passageFromReference(parsed, books, bible, translation, maxVerses) {
  const found = chapterFor(parsed, books, bible);
  if (!found || !found.chapter.length) return [];
  const targetStart = parsed.verse == null ? 1 : parsed.verse;
  const targetEnd = parsed.verse == null ? Math.min(found.chapter.length, maxVerses) : (parsed.verseEnd || parsed.verse);
  if (targetStart < 1 || targetStart > found.chapter.length || targetEnd < targetStart) return [];

  // Verse questions get one verse of surrounding context on each side. Whole-
  // chapter requests get the first bounded section rather than flooding the API.
  let start = parsed.verse == null ? 1 : Math.max(1, targetStart - 1);
  let end = parsed.verse == null ? Math.min(found.chapter.length, maxVerses) : Math.min(found.chapter.length, targetEnd + 1);
  if (end - start + 1 > maxVerses) {
    start = Math.max(1, targetStart - Math.floor((maxVerses - (targetEnd - targetStart + 1)) / 2));
    end = Math.min(found.chapter.length, start + maxVerses - 1);
    start = Math.max(1, end - maxVerses + 1);
  }

  return Array.from({ length: end - start + 1 }, (_, offset) => {
    const verse = start + offset;
    return {
      bookIndex: found.bookIndex,
      chapter: parsed.chapter,
      verse,
      ref: `${found.book.name} ${parsed.chapter}:${verse}`,
      translation,
      text: String(found.chapter[verse - 1] || ''),
    };
  }).filter(item => item.text.trim());
}

function retrieveMatches(question, books, bible, translation, limit = 3) {
  const { original, terms, entityTerms, relationTerms, requireEntity } = queryTerms(question);
  if (!original.length || !bible || !Array.isArray(bible.books)) return [];
  const originalSet = new Set(original);
  const entitySet = new Set(entityTerms);
  const relationSet = new Set(relationTerms);
  const candidates = [];

  for (let bookIndex = 0; bookIndex < bible.books.length; bookIndex++) {
    const chapters = bible.books[bookIndex] || [];
    for (let chapterIndex = 0; chapterIndex < chapters.length; chapterIndex++) {
      const verses = chapters[chapterIndex] || [];
      for (let verseIndex = 0; verseIndex < verses.length; verseIndex++) {
        const text = String(verses[verseIndex] || '');
        if (!text) continue;
        const verseWords = new Set(words(text));
        let score = 0, directHits = 0, expansionHits = 0, entityHits = 0, relationHits = 0;
        for (const term of terms) {
          if (!verseWords.has(term)) continue;
          if (entitySet.has(term)) entityHits++;
          if (relationSet.has(term)) relationHits++;
          if (originalSet.has(term)) { score += 3; directHits++; }
          else { score += 1.7; expansionHits++; }
        }
        if (!directHits || (requireEntity && (!entityHits || !relationHits))) continue;
        if (directHits > 1) score += 1.5 * (directHits - 1);
        if (directHits && expansionHits) score += 1;
        if (entityHits && relationHits) score += 4 + 6 * entityHits;
        candidates.push({ score, bookIndex, chapter: chapterIndex + 1, verse: verseIndex + 1, translation, text });
      }
    }
  }

  candidates.sort((a, b) => b.score - a.score || a.bookIndex - b.bookIndex || a.chapter - b.chapter || a.verse - b.verse);
  const selected = [];
  const selectedChapters = new Set();
  for (const item of candidates) {
    const chapterKey = `${item.bookIndex}:${item.chapter}`;
    // Prefer distinct surrounding scenes before taking several near-identical
    // hits from the same chapter. A second verse from one chapter is fine once
    // the best passages elsewhere have been represented.
    if (selectedChapters.has(chapterKey) && selected.filter(x => `${x.bookIndex}:${x.chapter}` !== chapterKey).length < limit) continue;
    selected.push(item);
    selectedChapters.add(chapterKey);
    if (selected.length >= limit) break;
  }
  return selected;
}

function buildStudyContext({ question, contextRef = '', translation = 'kjv', books = [], bible, parseRef, maxVerses = 10 } = {}) {
  const selectedTranslation = String(translation || 'kjv').toLowerCase();
  const passages = [];
  const seen = new Set();
  const add = verse => {
    if (!verse || !verse.ref || !verse.text || seen.has(verse.ref) || passages.length >= maxVerses) return;
    seen.add(verse.ref);
    passages.push(verse);
  };

  let contextParsed = null;
  if (contextRef && typeof parseRef === 'function') contextParsed = parseRef(String(contextRef).slice(0, 120));
  const questionRefs = extractReferences(question, parseRef);
  const refs = contextParsed ? [contextParsed] : [];
  for (const item of questionRefs) {
    if (!refs.some(ref => ref.book === item.parsed.book && ref.chapter === item.parsed.chapter && ref.verse === item.parsed.verse && ref.verseEnd === item.parsed.verseEnd)) refs.push(item.parsed);
  }

  if (questionRefs.length) {
    for (const ref of refs.slice(0, 2)) {
      for (const verse of passageFromReference(ref, books, bible, selectedTranslation, maxVerses)) add(verse);
    }
  } else {
    const matches = retrieveMatches(question, books, bible, selectedTranslation, 3);
    if (matches.length) {
      // For a natural-language question, prioritize its relevant passages over
      // an unrelated reader selection. Keep the selected verse itself when space
      // remains so it can still inform the answer without crowding out evidence.
      for (const match of matches) {
        const parsed = { book: match.bookIndex, chapter: match.chapter, verse: match.verse, verseEnd: match.verse };
        for (const verse of passageFromReference(parsed, books, bible, selectedTranslation, 3)) add(verse);
        if (passages.length >= maxVerses) break;
      }
      if (contextParsed) {
        const selectedPassage = passageFromReference(contextParsed, books, bible, selectedTranslation, maxVerses);
        const selectedVerse = selectedPassage.find(verse => contextParsed.verse == null || verse.verse === contextParsed.verse);
        if (selectedVerse) add(selectedVerse);
      }
    } else if (contextParsed) {
      for (const verse of passageFromReference(contextParsed, books, bible, selectedTranslation, maxVerses)) add(verse);
    }
  }

  return {
    translation: selectedTranslation,
    passages,
    references: passages.map(passage => passage.ref),
  };
}

function formatStudyContext(context) {
  if (!context || !Array.isArray(context.passages) || !context.passages.length) return '';
  return context.passages.map(passage => `[${passage.ref} · ${String(passage.translation || 'kjv').toUpperCase()}] ${passage.text}`).join('\n');
}

module.exports = { buildStudyContext, extractReferences, formatStudyContext, normalizeWord, queryTerms, retrieveMatches, words };
