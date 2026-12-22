#!/usr/bin/env python3
"""Kingdom Bible — data build pipeline.
Converts raw public-domain sources into the app's unified data format."""
import gzip, json, os, re, sys
from collections import OrderedDict

RAW = os.path.join(os.path.dirname(__file__), 'raw')
OUT = os.path.join(os.path.dirname(__file__))
PUBLIC = os.path.join(os.path.dirname(__file__), '..', 'public', 'data')

# Canonical book order (names exactly per product spec)
BOOKS = [
    ("Genesis","OT","Gen",["gen","ge","gn"]), ("Exodus","OT","Exod",["ex","exo","exod"]),
    ("Leviticus","OT","Lev",["lev","lv"]), ("Numbers","OT","Num",["num","nu","nm"]),
    ("Deuteronomy","OT","Deut",["deut","dt","de"]), ("Joshua","OT","Josh",["josh","jos"]),
    ("Judges","OT","Judg",["judg","jdg","jud"]), ("Ruth","OT","Ruth",["ruth","ru"]),
    ("1 Samuel","OT","1 Sam",["1sam","1sa","1s","isam"]), ("2 Samuel","OT","2 Sam",["2sam","2sa","2s","iisam"]),
    ("1 Kings","OT","1 Kgs",["1kings","1kg","1ki","1kin"]), ("2 Kings","OT","2 Kgs",["2kings","2kg","2ki","2kin"]),
    ("1 Chronicles","OT","1 Chr",["1chron","1chr","1ch"]), ("2 Chronicles","OT","2 Chr",["2chron","2chr","2ch"]),
    ("Ezra","OT","Ezra",["ezra","ezr"]), ("Nehemiah","OT","Neh",["neh","ne"]),
    ("Esther","OT","Esth",["esther","est","esth"]), ("Job","OT","Job",["job","jb"]),
    ("Psalms","OT","Ps",["psalm","psalms","ps","psm","pss"]), ("Proverbs","OT","Prov",["prov","pr","proverbs"]),
    ("Ecclesiastes","OT","Eccl",["ecclesiastes","eccl","ecc"]), ("Song of Solomon","OT","Song",["songs","songofsolomon","songofsongs","sos","canticles","song"]),
    ("Isaiah","OT","Isa",["isa","is"]), ("Jeremiah","OT","Jer",["jer","jr"]),
    ("Lamentations","OT","Lam",["lam","lamentations"]), ("Ezekiel","OT","Ezek",["ezek","eze","ezk"]),
    ("Daniel","OT","Dan",["dan","dn"]), ("Hosea","OT","Hos",["hos","ho"]),
    ("Joel","OT","Joel",["joel","joe"]), ("Amos","OT","Amos",["amos","am"]),
    ("Obadiah","OT","Obad",["obad","ob"]), ("Jonah","OT","Jonah",["jonah","jon"]),
    ("Micah","OT","Mic",["mic","micah"]), ("Nahum","OT","Nah",["nah","nahum"]),
    ("Habakkuk","OT","Hab",["hab","habakkuk"]), ("Zephaniah","OT","Zeph",["zeph","zep"]),
    ("Haggai","OT","Hag",["hag","haggai"]), ("Zechariah","OT","Zech",["zech","zec"]),
    ("Malachi","OT","Mal",["mal","malachi"]),
    ("Matthew","NT","Matt",["matt","matthew","mt"]), ("Mark","NT","Mark",["mark","mk","mr"]),
    ("Luke","NT","Luke",["luke","lk","luk"]), ("John","NT","John",["john","jn","joh"]),
    ("Acts","NT","Acts",["acts","act","ac"]), ("Romans","NT","Rom",["rom","romans","ro"]),
    ("1 Corinthians","NT","1 Cor",["1cor","1co","1corinthians","icor"]), ("2 Corinthians","NT","2 Cor",["2cor","2co","2corinthians","iicor"]),
    ("Galatians","NT","Gal",["gal","galatians"]), ("Ephesians","NT","Eph",["eph","ephesians"]),
    ("Philippians","NT","Phil",["phil","php","philippians"]), ("Colossians","NT","Col",["col","colossians"]),
    ("1 Thessalonians","NT","1 Thess",["1thess","1th","1thessalonians"]), ("2 Thessalonians","NT","2 Thess",["2thess","2th","2thessalonians"]),
    ("1 Timothy","NT","1 Tim",["1tim","1ti","1timothy"]), ("2 Timothy","NT","2 Tim",["2tim","2ti","2timothy"]),
    ("Titus","NT","Titus",["titus","tit","ti"]), ("Philemon","NT","Phlm",["philemon","phlm","phm"]),
    ("Hebrews","NT","Heb",["heb","hebrews"]), ("James","NT","Jas",["james","jas","jm"]),
    ("1 Peter","NT","1 Pet",["1pet","1pe","1peter","ipet"]), ("2 Peter","NT","2 Pet",["2pet","2pe","2peter","iipet"]),
    ("1 John","NT","1 John",["1john","1jn","1jo","1jhn"]), ("2 John","NT","2 John",["2john","2jn","2jo"]),
    ("3 John","NT","3 John",["3john","3jn","3jo"]), ("Jude","NT","Jude",["jude","jud"]),
    ("Revelation","NT","Rev",["rev","revelation","re"]),
]

WEB_FILES = ["genesis","exodus","leviticus","numbers","deuteronomy","joshua","judges","ruth","1samuel","2samuel",
"1kings","2kings","1chronicles","2chronicles","ezra","nehemiah","esther","job","psalms","proverbs","ecclesiastes",
"songofsolomon","isaiah","jeremiah","lamentations","ezekiel","daniel","hosea","joel","amos","obadiah","jonah","micah",
"nahum","habakkuk","zephaniah","haggai","zechariah","malachi","matthew","mark","luke","john","acts","romans",
"1corinthians","2corinthians","galatians","ephesians","philippians","colossians","1thessalonians","2thessalonians",
"1timothy","2timothy","titus","philemon","hebrews","james","1peter","2peter","1john","2john","3john","jude","revelation"]

def norm_ws(s):
    return re.sub(r'\s+', ' ', s).strip()

def build_books_meta():
    meta = []
    for i,(name,test,abbr,aliases) in enumerate(BOOKS):
        meta.append({"id": i, "name": name, "abbr": abbr, "t": test, "aliases": aliases})
    return meta

def convert_thiago(fname):
    d = json.load(open(os.path.join(RAW,fname), encoding='utf-8'))
    assert len(d)==66, fname
    books=[]
    for bi,b in enumerate(d):
        expected = BOOKS[bi][0]
        chapters=[]
        for ch in b['chapters']:
            chapters.append([norm_ws(v) for v in ch])
        books.append(chapters)
    return books

def convert_web():
    books=[]
    if len(WEB_FILES) != len(BOOKS):
        raise ValueError(f'web: expected {len(BOOKS)} book files, found {len(WEB_FILES)}')
    for bi, filename in enumerate(WEB_FILES):
        source_path = os.path.join(RAW, 'web', filename + '.json')
        with open(source_path, encoding='utf-8') as f:
            source = json.load(f)
        if not isinstance(source, dict):
            raise ValueError(f'web: {filename} chapter data is not an object')
        chapter_numbers = {}
        for raw_chapter, raw_verses in source.items():
            try:
                chapter_number = int(raw_chapter)
            except (TypeError, ValueError):
                raise ValueError(f'web: non-numeric chapter in {filename}: {raw_chapter}')
            if chapter_number < 1 or chapter_number in chapter_numbers or not isinstance(raw_verses, dict) or not raw_verses:
                raise ValueError(f'web: invalid/duplicate chapter {raw_chapter} in {filename}')
            chapter_numbers[chapter_number] = raw_verses
        if set(chapter_numbers) != set(range(1, len(chapter_numbers) + 1)):
            raise ValueError(f'web: {filename} has missing or non-sequential chapters')
        chapters=[]
        for chapter_number in range(1, len(chapter_numbers) + 1):
            verses = chapter_numbers[chapter_number]
            indexed = {}
            for raw_verse, text in verses.items():
                try:
                    verse_number = int(raw_verse)
                except (TypeError, ValueError):
                    raise ValueError(f'web: non-numeric verse in {filename} {chapter_number}: {raw_verse}')
                if verse_number < 1 or verse_number in indexed or not isinstance(text, str):
                    raise ValueError(f'web: invalid/duplicate verse in {filename} {chapter_number}: {raw_verse}')
                indexed[verse_number] = norm_ws(text)
            if not indexed or set(indexed) != set(range(1, max(indexed) + 1)):
                raise ValueError(f'web: {filename} {chapter_number} has missing numbered verse records')
            chapters.append([indexed[number] for number in range(1, max(indexed) + 1)])
        books.append(chapters)
    return books

def source_book_name(name):
    """Normalize common Scrollmapper names (Roman numerals, Revelation of John)."""
    name = norm_ws(str(name)).replace('.', '')
    name = re.sub(r'\s+of John$', '', name, flags=re.IGNORECASE)
    words = name.split()
    if words and words[0].upper() in {'I', 'II', 'III'}:
        words[0] = {'I': '1', 'II': '2', 'III': '3'}[words[0].upper()]
    return ' '.join(words).casefold()

def convert_scrollmapper(key, expected_chapters):
    """Convert a pinned, per-verse JSON source into the app's ordered arrays."""
    src_path = os.path.join(RAW, 'translations', key + '.json.gz')
    with gzip.open(src_path, 'rt', encoding='utf-8') as f:
        source = json.load(f)
    source_books = source.get('books') if isinstance(source, dict) else None
    if not isinstance(source_books, list) or len(source_books) != len(BOOKS):
        raise ValueError(f'{key}: expected {len(BOOKS)} books in {src_path}')

    converted = []
    for bi, ((expected_name, *_), source_book) in enumerate(zip(BOOKS, source_books)):
        if source_book_name(source_book.get('name')) != source_book_name(expected_name):
            raise ValueError(f'{key}: book order/name mismatch at {bi}: {source_book.get("name")} != {expected_name}')
        chapters = source_book.get('chapters')
        if not isinstance(chapters, list) or len(chapters) != expected_chapters[bi]:
            raise ValueError(f'{key}: {expected_name} has {len(chapters or [])} chapters; expected {expected_chapters[bi]}')
        converted_chapters = []
        for ci, chapter in enumerate(chapters):
            source_verses = chapter.get('verses') if isinstance(chapter, dict) else None
            if not isinstance(source_verses, list) or not source_verses:
                raise ValueError(f'{key}: {expected_name} {ci + 1} has no verse data')
            indexed = {}
            for fallback_n, verse in enumerate(source_verses, 1):
                if not isinstance(verse, dict) or not isinstance(verse.get('text'), str):
                    raise ValueError(f'{key}: malformed verse in {expected_name} {ci + 1}')
                try:
                    number = int(verse.get('verse', fallback_n))
                except (TypeError, ValueError):
                    raise ValueError(f'{key}: non-numeric verse number in {expected_name} {ci + 1}')
                if number < 1 or number > 300 or number in indexed:
                    raise ValueError(f'{key}: invalid/duplicate verse {number} in {expected_name} {ci + 1}')
                text = norm_ws(verse['text'])
                if key == 'dby':
                    # The pinned JSON strips a separator before every standalone God/Godhead token.
                    text = re.sub(r'(?<=[a-z])(?=God(?:head)?\b)', ' ', text)
                indexed[number] = text
            converted_chapters.append([''] * max(indexed))
            for number, text in indexed.items():
                converted_chapters[-1][number - 1] = text
        converted.append(converted_chapters)
    return converted

def convert_geneva_text(expected_chapters):
    """Convert a pinned 1599 Geneva plain-text source with native verse counts."""
    src_path = os.path.join(RAW, 'translations', 'gnv.txt.gz')
    by_name = {source_book_name(name): bi for bi, (name, *_rest) in enumerate(BOOKS)}
    by_name[source_book_name('Psalm')] = 18
    by_name[source_book_name('Song of Songs')] = 21
    rows = [[{} for _ in range(count)] for count in expected_chapters]
    with gzip.open(src_path, 'rt', encoding='utf-8-sig') as f:
        for line_number, raw_line in enumerate(f, 1):
            line = raw_line.rstrip('\r\n')
            if not line.strip() or line in {'GENEVA', '1599 Geneva Bible'}:
                continue
            match = re.match(r'^(.+?)\s+(\d+):(\d+)\t(.+)$', line)
            if not match:
                raise ValueError(f'gnv: malformed source line {line_number}')
            source_name, chapter_text, verse_text, text = match.groups()
            bi = by_name.get(source_book_name(source_name))
            if bi is None:
                raise ValueError(f'gnv: unknown book on source line {line_number}: {source_name}')
            chapter, verse = int(chapter_text), int(verse_text)
            if chapter < 1 or chapter > expected_chapters[bi] or verse < 1 or verse > 300:
                raise ValueError(f'gnv: invalid reference on source line {line_number}: {source_name} {chapter}:{verse}')
            text = norm_ws(text)
            if not text:
                raise ValueError(f'gnv: empty verse on source line {line_number}: {source_name} {chapter}:{verse}')
            chapter_rows = rows[bi][chapter - 1]
            if verse in chapter_rows:
                raise ValueError(f'gnv: duplicate reference on source line {line_number}: {source_name} {chapter}:{verse}')
            chapter_rows[verse] = text

    converted = []
    for bi, chapters in enumerate(rows):
        converted_chapters = []
        for ci, verses in enumerate(chapters):
            if not verses:
                raise ValueError(f'gnv: {BOOKS[bi][0]} {ci + 1} has no verse data')
            expected_numbers = set(range(1, max(verses) + 1))
            if set(verses) != expected_numbers:
                missing = sorted(expected_numbers - set(verses))
                raise ValueError(f'gnv: {BOOKS[bi][0]} {ci + 1} has missing numbered verses: {missing}')
            converted_chapters.append([verses[number] for number in range(1, max(verses) + 1)])
        converted.append(converted_chapters)
    return converted

def write_bible(key, books, name, license_note):
    if len(books) != len(BOOKS):
        raise ValueError(f'{key}: expected {len(BOOKS)} books, found {len(books)}')
    doc = {"key":key,"name":name,"license":license_note,"books":books}
    serialized = json.dumps(doc,ensure_ascii=False,separators=(',',':'))
    for root in (OUT, PUBLIC):
        os.makedirs(root, exist_ok=True)
        with open(os.path.join(root, f'bible_{key}.json'),'w',encoding='utf-8') as f:
            f.write(serialized)

    bible_dir = os.path.join(PUBLIC, 'bibles', key)
    os.makedirs(bible_dir, exist_ok=True)
    meta = {"key":key,"name":name,"license":license_note,"bookCount":len(books)}
    with open(os.path.join(bible_dir, 'meta.json'),'w',encoding='utf-8') as f:
        json.dump(meta,f,ensure_ascii=False,separators=(',',':'))
    for bi, chapters in enumerate(books):
        book_doc = {"translation":key,"book":bi,"name":BOOKS[bi][0],"chapters":chapters}
        with open(os.path.join(bible_dir, f'{bi}.json'),'w',encoding='utf-8') as f:
            json.dump(book_doc,f,ensure_ascii=False,separators=(',',':'))

    total_v = sum(len(c) for b in books for c in b)
    total_c = sum(len(b) for b in books)
    print(key, name, 'chapters', total_c, 'verses', total_v)

# ---- xrefs ----
def build_xrefs():
    # Map TSV abbrev -> canonical index
    tsv_books = json.load(open(os.path.join(RAW,'bible_books.json'),encoding='utf-8'))
    abbr2idx = {}
    for b in tsv_books:
        eng = b['abbreviation_eng']
        nm = b['name_eng']
        idx = None
        for i,(name,test,abbr,aliases) in enumerate(BOOKS):
            if name.lower()==nm.lower() or abbr.lower()==eng.lower():
                idx=i; break
        if idx is None:
            print('WARN unmatched tsv book', eng, nm)
        abbr2idx[eng]=idx
    # ref abbreviations used inside references: build from full names too
    idx2name = {i:BOOKS[i][0] for i in range(66)}
    # Build lookup for parsing ref book tokens
    token2name = {}
    for i,(name,test,abbr,aliases) in enumerate(BOOKS):
        low = name.lower()
        token2name[low]=name
        token2name[abbr.lower()]=name
        for a in aliases: token2name[a]=name
        # "1 Samuel" -> "1 samuel", "1samuel"
        token2name[name.lower().replace(' ','')]=name
        token2name[name.lower().replace(' ','')]=name
    # extra historical abbrevs that appear in TSK data
    extra = {"ps":"Psalms","psalm":"Psalms","psalms":"Psalms","psa":"Psalms","pro":"Proverbs","pr":"Proverbs",
    "eccles":"Ecclesiastes","song":"Song of Solomon","cant":"Song of Solomon","isa":"Isaiah","jer":"Jeremiah",
    "lam":"Lamentations","eze":"Ezekiel","dan":"Daniel","hos":"Hosea","joe":"Joel","amo":"Amos","oba":"Obadiah",
    "jon":"Jonah","mic":"Micah","nah":"Nahum","hab":"Habakkuk","zep":"Zephaniah","hag":"Haggai","zec":"Zechariah",
    "mal":"Malachi","mat":"Matthew","mar":"Mark","mrk":"Mark","luk":"Luke","joh":"John","act":"Acts","actsoftheapostles":"Acts",
    "rom":"Romans","1co":"1 Corinthians","2co":"2 Corinthians","gal":"Galatians","eph":"Ephesians","php":"Philippians",
    "col":"Colossians","1th":"1 Thessalonians","2th":"2 Thessalonians","1ti":"1 Timothy","2ti":"2 Timothy","tit":"Titus",
    "phm":"Philemon","heb":"Hebrews","jas":"James","jam":"James","1pe":"1 Peter","2pe":"2 Peter","1jn":"1 John",
    "2jn":"2 John","3jn":"3 John","jud":"Jude","jude":"Jude","rev":"Revelation","gen":"Genesis","exo":"Exodus",
    "ex":"Exodus","lev":"Leviticus","num":"Numbers","deu":"Deuteronomy","jos":"Joshua","jdg":"Judges","rut":"Ruth",
    "1sa":"1 Samuel","2sa":"2 Samuel","1ki":"1 Kings","2ki":"2 Kings","1ch":"1 Chronicles","2ch":"2 Chronicles",
    "ezr":"Ezra","neh":"Nehemiah","est":"Esther","job":"Job","chr":"1 Chronicles"}
    token2name.update({k.lower():v for k,v in extra.items()})

    xrefs = {}
    total_refs=0
    with open(os.path.join(RAW,'xrefs_kjv.tsv'),encoding='utf-8') as f:
        header = f.readline()
        for line in f:
            parts = line.rstrip('\n').split('\t')
            if len(parts)<5: continue
            book,ch,vv,anchor,refs = parts[0],parts[1],parts[2],parts[3],parts[4]
            idx = abbr2idx.get(book)
            if idx is None: continue
            key = f"{idx2name[idx]} {ch}:{vv}"
            lst = xrefs.setdefault(key, [])
            for r in refs.split('|'):
                r=r.strip()
                if not r: continue
                m = re.match(r'^([1-3]?\s?[A-Za-z]+\.?)\s+(\d+.*)$', r)
                if m:
                    tok = m.group(1).lower().replace('.','')
                    rest = m.group(2)
                    bn = token2name.get(tok)
                    if bn:
                        pretty = f"{bn} {rest}"
                        if pretty not in lst:
                            lst.append(pretty); total_refs+=1
    # cap refs per verse at 16, keep order
    capped = {}
    for k,v in xrefs.items():
        capped[k]=v[:16]
    with open(os.path.join(OUT,'xrefs.json'),'w',encoding='utf-8') as f:
        json.dump(capped,f,ensure_ascii=False,separators=(',',':'))
    print('xrefs verses:', len(capped), 'total refs (kept):', sum(len(v) for v in capped.values()))

if __name__=='__main__':
    meta = build_books_meta()
    # attach chapter counts from KJV
    kjv_books = convert_thiago('en_kjv.json')
    for i,b in enumerate(meta):
        b['chapters'] = len(kjv_books[i])
    books_doc = json.dumps({"books":meta},ensure_ascii=False,separators=(',',':'))
    for root in (OUT, PUBLIC):
        os.makedirs(root, exist_ok=True)
        with open(os.path.join(root,'books.json'),'w',encoding='utf-8') as f:
            f.write(books_doc)
    print('books.json written,', sum(b['chapters'] for b in meta), 'chapters')
    write_bible('kjv', kjv_books, 'King James Version', 'Public Domain (1611, Cambridge tradition)')
    asv_books = convert_thiago('en_asv.json')
    # The ASV critical-text edition omits these traditional verse numbers.
    # Preserve canonical numbering with empty slots; the UI labels them editorially.
    asv_omissions = {
        39:{17:[21],18:[11],23:[14]}, 40:{7:[16],9:[44,46],11:[26],15:[28]},
        41:{17:[36],23:[17]}, 42:{5:[4]}, 43:{8:[37],15:[34],24:[7],28:[29]}, 44:{16:[24]}
    }
    for bi, chapters in asv_omissions.items():
        for ch, verses in chapters.items():
            for verse in verses:
                asv_books[bi][ch-1].insert(verse-1, '')
    write_bible('asv', asv_books, 'American Standard Version', 'Public Domain (1901)')
    write_bible('web', convert_web(), 'World English Bible', 'Public Domain / CC0 (modern English)')

    chapter_counts = [len(book) for book in kjv_books]
    public_sources = [
        ('bsb', 'Berean Standard Bible', 'CC0 1.0 / public-domain dedication (2023)'),
        ('dby', 'Darby Bible', 'Public Domain (1889 translation)'),
        ('ylt', "Young's Literal Translation", 'Public Domain (1898)'),
        ('gnv', 'Geneva Bible (1599)', 'Public Domain'),
    ]
    for key, name, license_note in public_sources:
        converted = convert_geneva_text(chapter_counts) if key == 'gnv' else convert_scrollmapper(key, chapter_counts)
        write_bible(key, converted, name, license_note)
    build_xrefs()
