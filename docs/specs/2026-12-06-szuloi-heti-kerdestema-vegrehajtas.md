# Végrehajtás: SZULOI-HETI-KERDESTEMA — elhibázott kérdéstémák a szülői heti összegzőben

Terv: `docs/specs/2026-12-06-szuloi-heti-kerdestema.md`.

1. **Bukó tesztek:** `source/tests/missed-topics.test.ts` — vágás 80 karakternél szóhatáron, ≤ 3 téma/kör, a gyerek válasza és a
   helyes válasz nincs a tárolt objektumban, `sanitizeMissedTopics` eldobja az idegen kulcsot, üres eset, feladatkör → nincs téma;
   a migráció additív / idempotens és a séma oszlopa egyezik. `source/tests/parent-weekly-digest.test.ts` bővítése — lecke → 1–3
   téma (legújabb kör elöl, egyedi), a levél HTML-je és látható szövege, escape, régi (NULL) sor → nincs témalista.
2. **Zöldre hozás:** `source/migrations/0053_learner_activity_missed_topics.sql`, `source/shared/schema.ts`,
   `source/shared/missed-topics.ts`, `source/shared/parent-weekly-digest.ts`, `source/server/learners.ts`,
   `source/server/lesson-result-email.ts`, `source/server/parent-weekly-digest.ts`.
3. **Ellenőrzés:** célzott tesztek, `npm run check`, `npm run check:test` (nehez.sh), eslint a változott fájlokra,
   `git diff --check`, preflight (`D:/tmp/szuloitema-body.tpl`).
4. **Migráció:** `0053` — tulajdonos 2026-12-05-én jóváhagyta (G4.5). **Élesítés:** a szülő tétel `PARENT_WEEKLY_DIGEST=on`
   kapcsolója; a lánc csak a `feat/szuloi-heti-osszegzo` beolvadása után indul.
