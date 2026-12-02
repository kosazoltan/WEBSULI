# P-054 J10B — végrehajtási jegyzet

Terv: docs/specs/2026-12-02-megorzesi-javaslat.md

1. docs: javaslat + mérés (élő DB, csak olvasva).
2. RED: `source/tests/retention-sweep.test.ts` — a modul hiánya miatt bukik.
3. Kód: `source/server/retention-sweep.ts` + bekötés `server/index.ts`-be (alapérték `off`).
4. Ellenőrzés: célzott teszt, `npx tsc --noEmit -p .`, `npm run check:test`, eslint, preflight.

Eltérés a tervtől: nincs. Éles törlés NINCS; minden szabály `approved: false`.
