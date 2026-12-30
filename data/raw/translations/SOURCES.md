# Translation source snapshots

`data/build.py` reads the compressed snapshots in this directory and creates the app's search corpus and per-book reader files. BSB, Darby, and YLT are pinned to `scrollmapper/bible_databases` commit `59b18c5af5845728c275d5b7178ad0d024172b1f`; Geneva uses a separate pinned plain-text source because the Scrollmapper snapshot contained empty verse records. The source repository's MIT license covers its tools/structure, not automatically the Bible text; the translation-specific notices below are the basis for including each text.

| App ID | Edition | Source blob (at pinned commit) | Text license recorded by source |
| --- | --- | --- | --- |
| `bsb` | Berean Standard Bible | [`sources/en/BSB/BSB.json`](https://github.com/scrollmapper/bible_databases/blob/59b18c5af5845728c275d5b7178ad0d024172b1f/sources/en/BSB/BSB.json) · blob `8f2bf6cab1f48af32ccad05cf0aee4cf2cf16c13` | CC0 in the source's [`BSB README`](https://github.com/scrollmapper/bible_databases/blob/59b18c5af5845728c275d5b7178ad0d024172b1f/sources/en/BSB/README.md). |
| `gnv` | Geneva Bible (1599, original spelling) | [`GENEVA.txt`](https://github.com/nigelmsipa/public-domain-bibles/blob/a7d5ae6a2ed164416290d849ec5a36f688181243/GENEVA.txt) · blob `62c0423f0105ecdf2d35165d034470667690da6e` · uncompressed SHA-256 `9df3be70e09857dd8afb0f251a7a2181dc950e4d0d1fc1cdc344a10574529272` | The pinned source project's [`README`](https://github.com/nigelmsipa/public-domain-bibles/blob/a7d5ae6a2ed164416290d849ec5a36f688181243/README.md) lists Geneva (1599) as public domain and advises checking jurisdiction-specific terms. The reader preserves the source's native verse counts rather than adding empty verse placeholders. |
| `dby` | Darby Bible (1889) | [`sources/en/Darby/Darby.json`](https://github.com/scrollmapper/bible_databases/blob/59b18c5af5845728c275d5b7178ad0d024172b1f/sources/en/Darby/Darby.json) · blob `98358f76c90637e8b813c3ad8dec3e3b10f64995` | Public Domain in the source's [`Darby README`](https://github.com/scrollmapper/bible_databases/blob/59b18c5af5845728c275d5b7178ad0d024172b1f/sources/en/Darby/README.md). |
| `ylt` | Young's Literal Translation (1898) | [`sources/en/YLT/YLT.json`](https://github.com/scrollmapper/bible_databases/blob/59b18c5af5845728c275d5b7178ad0d024172b1f/sources/en/YLT/YLT.json) · blob `5f11d6909cd5c7a49fb9b261da381efde7f4966e` | Public Domain in the source's [`YLT README`](https://github.com/scrollmapper/bible_databases/blob/59b18c5af5845728c275d5b7178ad0d024172b1f/sources/en/YLT/README.md). |

The output preserves the published verse text, each edition's numbered verses, and the 66-book scope. Geneva keeps its source's 31,090 verse entries and native chapter/verse ranges; these do not map one-for-one to KJV numbering in a few places, so an unavailable verse reference is not filled with another edition's wording. Text is never silently substituted between editions.

## Audited source-side verse gaps

`node tests/translations.js` compares the generated corpora against the checked-in raw inputs and verifies every remaining empty slot. They are source omissions, not KJV text filled into another edition:

- **ASV (16):** Matthew 17:21, 18:11, 23:14; Mark 7:16, 9:44, 9:46, 11:26, 15:28; Luke 17:36, 23:17; John 5:4; Acts 8:37, 15:34, 24:7, 28:29; Romans 16:24. The checked-in ASV input is sequential and lacks one verse record at each of these coordinates; the build inserts explicit empty canonical slots so later verse numbers do not shift.
- **WEB (5):** Luke 17:36; Acts 8:37, 15:34, 24:7; Romans 16:25. Each is an explicitly numbered empty record in the checked-in per-book JSON input. The converter preserves numeric source coordinates and rejects absent or non-sequential verse records.
- **BSB (16):** Matthew 17:21, 18:11, 23:14; Mark 7:16, 9:44, 9:46, 11:26, 15:28; Luke 17:36, 23:17; John 5:4; Acts 8:37, 15:34, 24:7, 28:29; Romans 16:24. The pinned JSON records these verse numbers with empty text.
- **Darby (3):** Matthew 23:14; Acts 8:37, 15:34. The pinned JSON records these verse numbers with empty text.
- **KJV, YLT, and Geneva:** the checked-in inputs have no empty verse-text entries. Geneva's 31,090 count is source-native; it is not padded to the KJV's 31,102 positions.

The reader labels an empty source slot rather than borrowing text from another translation. API/remote lookups do not return missing individual verse text as if it existed. These source notices are not independent legal advice; public-domain status and edition-specific rights can differ by jurisdiction, so operators should verify the terms that apply where they distribute the app.
