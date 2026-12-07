# STUDIO-TERKEP-EVFOLYAM-JAVITAS — végrehajtás

Terv: docs/specs/2026-12-07-studio-terkep-evfolyam.md

## Lépések

1. RED: `source/tests/studio-map-classroom.test.ts` (validáció, végpont-logika hamis tárral, valódi `studioRouter`: 401/403 +
   az útvonal regisztrált) és `source/tests/studio-map-classroom.spec.ts` (E2E, mockolt API: admin évfolyamot állít a térképen).
2. Kód: `source/server/studio/map-classroom.ts` (validáció + logika + DB-tár), `source/server/studio/routes.ts` (útvonal),
   `source/client/src/components/studio/KnowledgeMapEditor.tsx` („Évfolyam módosítása”).
3. Ellenőrzés: célzott unit, eslint a változott fájlokra, preflight (check + check:test); az E2E-t a lánc futtatja.

## Jegyzet

- Nincs migráció, nincs promptváltozás, nincs élő DB-írás, nincs modellhívás.
