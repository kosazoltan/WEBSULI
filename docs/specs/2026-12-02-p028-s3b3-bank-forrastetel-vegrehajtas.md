# P-028 S3b-3 — végrehajtás

Terv: docs/specs/2026-12-02-p028-s3b3-bank-forrastetel.md

1. docs (ez + a terv).
2. RED: `source/tests/bank-source-items.test.ts` — a `server/studio/bank-source-items.ts` modul még nincs; a banképítő a
   `sourceItems` függőséget figyelmen kívül hagyja (a kérésben nincs a forrás feladata).
3. Kód: `server/studio/bank-source-items.ts` (új: `sectionBankSourceItems`, `bankSourceItemsBlock`,
   `bankSourceItemsIdentity`), `server/studio/experience-builder.ts` (`ExperienceBuildDeps.sourceItems`, a `teaching` lenyomat
   és a rendszerprompt adatblokkja), `server/studio/single-run/engine.ts` (a futás leltárából fejezetenként átadja).
4. Ellenőrzés: célzott tesztek, `npx tsc --noEmit -p .`, `npm run check:test`, eslint a változott fájlokra, preflight.

## Eltérés a tervtől

- A 2026-11-18-as terv S3b-je egy PR; a szeletméret-szabály miatt négy részre bontva (P-028-S3B1..S3B4).
- A „fejezethez rendelt” tétel forrása: a 2. állomás tervének `sourceVisualIds` mezője ÉS a lecke blokkjainak `sourceVisualId`-ja
  (a lecke fejezetszáma a tervétől eltérhet, ha a program összevon — a blokk-hivatkozás ezt is lefedi).
- A tétel-lenyomat a `teaching` objektumba feltételesen (spread) kerül — így tétel nélkül a kulcs bájtra a mai.
- A javító utak (`structured-improvement`, `concept-fix`) nem kapják a leltárt (nem cél, lásd a tervet).
