# Végrehajtás: EMAIL-FELBESZAKADT-DEPLOY — DB-s átadás deploykor

Terv: `docs/specs/2026-12-02-eredmeny-email-atadas.md`

## Lépések
1. Docs (ez + terv).
2. RED: `tests/lesson-result-handoff-db.integration.ts` — két példány = a `server/lesson-result-email.ts` két külön modulpéldánya
   (`?instance=b` import), közös eldobható Postgres, saját Express-szerver példányonként. Esetek: 6beb5fda- és c7f6626f-idővonal
   (hamis levél nem mehet), valódi félbehagyás (átadás → átvétel → egy levél a hátralévő késleltetéssel), két átvevő → egy levél.
   A meglévő B6-teszt („leállításkor azonnal kimegy”) az új döntés szerint átírva (átadás, levél nincs).
3. Kód: `shared/schema.ts` (két tábla), `migrations/0050_…sql`, `server/lesson-result-email.ts` (átadás, átvétel/poller, tartós
   végleges-nyom, foglalás), `server/index.ts` (poller indítása kapcsoló mögött), `scripts/run-learning-db-tests.ts` (migráció
   kétszer + új tesztfájl).
4. Kapuk: célzott unit + `test:learning-db` (nehez.sh), `npx tsc --noEmit -p .`, `npm run check:test`, eslint, preflight.

## Eltérés a tervtől
- B6 (2026-11-25) R14 és 5. pont a „félbehagyva” levélre felülírva (tulajdonosi döntés 2026-12-02).
