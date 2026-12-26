# STUDIO-TERKEP-EVFOLYAM-JAVITAS — végrehajtás

Terv: docs/specs/2026-12-07-studio-terkep-evfolyam.md

## Lépések

Az évfolyamválasztó megnyitásakor rögzítsük az eredeti évfolyamot. A PATCH kérést ezzel ellenőrizzük a szerver első olvasásakor és a feltételes íráskor is. Hiányzó vagy hibás eredeti évfolyamnál 400-at, időközben megváltozott évfolyamnál 409-et várunk. A böngészős próba a sikeres mentés mellett ellenőrizze, hogy ütközés után frissül a térkép.

1. RED: `source/tests/studio-map-classroom.test.ts` (validáció, végpont-logika hamis tárral, valódi `studioRouter`: 401/403 +
   az útvonal regisztrált) és `source/tests/studio-map-classroom.spec.ts` (E2E, mockolt API: admin évfolyamot állít a térképen).
2. Kód: `source/server/studio/map-classroom.ts` (validáció + logika + DB-tár), `source/server/studio/routes.ts` (útvonal),
   `source/client/src/components/studio/KnowledgeMapEditor.tsx` („Évfolyam módosítása”).
3. Ellenőrzés: célzott unit, eslint a változott fájlokra, preflight (check + check:test); az E2E-t a lánc futtatja.

## Jegyzet

- Nincs migráció, nincs promptváltozás, nincs élő DB-írás, nincs modellhívás.
- S7 írás-őr (`tests/s7-workflow-guard.test.ts`): az új `knowledge_maps`-írás kézi admin-művelet → engedélylista-sor
  (`value:writeMapClassroom@server/studio/map-classroom.ts`, manual-admin). A DB-tár névvel ellátott függvényekből áll: az inline
  `update()` metódus a szkennerben minden `.update(` hívásra illeszkedett volna (mért első futás: 6 hamis `module@…` végpont).

## Mérés / ellenőrzés (2026-12-07)

- RED (b0434779): `node --import tsx --test tests/studio-map-classroom.test.ts` → ERR_MODULE_NOT_FOUND (nincs modul/végpont).
- GREEN (dc10b242): ugyanez → 21 pass / 0 fail; + `s7-workflow-guard`, `admin-access-source-guard`, `admin-route-guard` → 45 pass.
- Hibainjektálás a kódcommit után (másolat/visszaállítás, a fa utána tiszta): tartomány 0–99 → 2 fail; 409-ág nélkül → 1 fail;
  naplósor nélkül → 2 fail; „unchanged” ág nélkül → 1 fail; útvonal törölve → 1 fail.
- eslint (5 fájl) → tiszta; preflight (check, check:test, három-fázis, PR-leírás) → ZÖLD.
- E2E (csak az új spec, nehez.sh, eldobható Postgres): `test:e2e -- studio-map-classroom` → 1 passed (a teljes készletet a lánc futtatja).
- Megállító üzenet linkje: NEM készült — az üzenet a be nem olvadt `fix/egyfutas-evfolyam-kapu` ágban van, és a futás
  hibaállapota nem hordozza a térkép azonosítóját; a javítás útja a térképnézet gombja (követő kis szelet az EGYFUTAS után).
