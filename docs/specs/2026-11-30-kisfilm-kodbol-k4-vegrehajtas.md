# KISFILM-KODBOL K4 — próba: a pótló szkript memóriaőre (végrehajtás)

Terv: docs/specs/2026-11-30-kisfilm-kodbol.md

## Mért hiba
Az első élő próbafuttatás (3 lecke, `scripts/kisfilm-kod-potlas.mts`) egyetlen fejezet gyártása nélkül megállt: „memóriaőr (605 MB)”.
A helyi `tsx` + drizzle + szolgáltatói kliensek nyugalmi memóriája már induláskor a szerver 512 MB-os abszolút határa fölött van.

## Javítás
- `server/lesson-clips.ts`: `clipRssGrowthExceeded(baseRss, rss)` — a NÖVEKMÉNY a határ (`CLIP_RSS_LIMIT_BYTES`), nem az abszolút érték.
- A pótló szkript induláskor rögzíti a nyugalmi memóriát, és csak az ehhez mért növekedésnél (szivárgás a hosszú soros futásban) áll meg.
- A szerver háttérköre változatlan (abszolút 512 MB).

## Ellenőrzés
- `node --import tsx --test tests/lesson-clips-code.test.ts` (új eset: növekmény-alapú őr).
- Élő próba 3 leckén (≤5 USD), `verify.mjs`.
