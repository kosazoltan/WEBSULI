# Kisfilm üres lap — végrehajtás

Terv: docs/specs/2026-11-28-kisfilm-kezdokep-ures-lap.md

1. RED: `tests/clip-style.test.ts` — írásos tárgyú leírás → `CLIP_BLANK_SURFACES` a promptban; más jelenet / „booth” → nincs.
2. `shared/clip-style.ts`: `CLIP_WRITING_OBJECT` (szóhatáros minta), `CLIP_BLANK_SURFACES`, a `clipImagePrompt` hozzáfűzi.
3. Ellenőrzés: a kisfilm-tesztek (83/0), tsc 0. Élő igazolás: a következő gyártások `lesson_clips` failed aránya és a Render-napló
   „text: true” sorai (előtte 11 / ~79 seedance-2.0-mini fejezet).

## Review-javítás (#668)

- A tárgyszótár bővül (workbook, handwriting, message, phone, magazine, diaries, menu, calendar, chart); a „board game” / „card game”
  és a testmozgás („exercise”) nem írásos tárgy (negatív előretekintés, illetve csak „exercise book / sheet”).
- A szabály feltételes: „ha valaki ír, csak ceruza az üres lapon” — nem ír elő írást; a térkép is kifejezetten üres.
- `CLIP_PROMPT_VERSION = 2`: a bukott sor `clip` mezője rögzíti az utasítás változatát; régebbi (vagy változat nélküli) bukott sor
  esetén a fejezet újra kap két próbálkozást, azonos változatnál nem. Ellenpróba: a változat-ellenőrzés nélkül a clip-worker teszt 38/1.
- Ellenőrzés: `node --import tsx --test tests/clip-style.test.ts tests/lesson-clip-worker.test.ts` → 46/0; `npx tsc --noEmit` → 0.

