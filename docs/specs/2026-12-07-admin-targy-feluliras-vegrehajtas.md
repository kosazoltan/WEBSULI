# ADMIN-TARGY-FELULIRAS — végrehajtás

Terv: docs/specs/2026-12-07-admin-targy-feluliras.md

## Lépések

1. RED: `source/tests/admin-targy-feluliras.test.ts` — `applySubjectOverride` / `withCurriculum` a felülírással (elsőbbség,
   Egyéb, automatikus, ismeretlen érték), a `PUT /api/html-files/:id/subject` útvonal valódi `isAuthenticatedAdmin`-nel
   (401/403/400/404/200 + gyorsítótár-ürítés + audit), a 0054-es migráció és a Drizzle-séma egyezése;
   `tests/admin-route-guard.test.ts` rögzített admin-végpont; célzott E2E `tests/admin-targy-feluliras.spec.ts` (360 px).
2. Kód: `shared/subject-override.ts`, `server/curriculum/subject-override.ts`, `server/curriculum/index.ts`,
   `server/material-subject.ts`, `server/material-subject-routes.ts`, `server/routes.ts`, `server/storage.ts`,
   `shared/schema.ts`, `migrations/0054_html_files_subject_override.sql`, `client/src/components/FileEditDialog.tsx`,
   `client/src/pages/admin.tsx`, `client/src/components/AdminFileDashboard.tsx` (típus); alkalmazó szkript
   `scripts/content-fix/apply-subject-override.mts` + tételek `docs/specs/2026-12-07-admin-targy-feluliras-tetelek.json`.
3. Ellenőrzés: egyfájlos tesztek, hibainjektálás, `npx tsc --noEmit -p .`, `npm run check:test` (nehez.sh), eslint a változott
   fájlokra, célzott E2E (nehez.sh), dry-run az élő DB-n csak olvasva, preflight; lánc (központi sor — a fő session állítja).

## Eltérés a tervtől

- A `s7-workflow-guard` engedélylistája is bővült (`value:setMaterialSubjectOverride@server/routes.ts`, manual-admin): a
  szkenner a `html_files`-írást a beinjektált `save` függvényen át találja meg.
- A nyilvános `GET /api/html-files/:id` nem adja ki a `subject_override_by` mezőt (admin-auditadat).
- Hibainjektálás után (F6: az őr kivétele a kérést lefagyasztotta, nem bukott) az útvonal ismert admin-azonosító nélkül
  401-et ad, a teszt `fetch`-e 10 s időkorlátot kapott — azóta F6 is állításon bukik.
- E2E: a választólista `zoom-in-95` nyitóanimációja alatt a 44 px-es elem 42 px-nek mérődik; a teszt a beállt méretet méri.
