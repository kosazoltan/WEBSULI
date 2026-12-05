# Végrehajtás: SZULOI-HETI-OSSZEGZO — szülői heti összegző levél

Terv: `docs/specs/2026-12-05-szuloi-heti-osszegzo.md`.

1. **Bukó tesztek:** `source/tests/parent-weekly-digest.test.ts` — hét-ablak (vasárnap 18:00 Budapest, 17:59:59 / 18:00:00 határ,
   időszámítás-váltás), összesítés (megnyitott / elvégzett lecke, kvíz- és feladatkör, átlag, NULL %), gyenge leckék (< 75%, legjobb
   kör, max 3, link), üres hét, escape; futtató: kapcsoló KI → nincs olvasás / küldés, idempotencia (második futás 0 levél), részleges
   bukás pótlása, minden bukik → hiba, nincs címzett, régi S4 összefoglaló kihagyása BE állapotban.
2. **Zöldre hozás:** `source/shared/parent-weekly-digest.ts`, `source/server/parent-weekly-digest.ts`, `source/server/learner-reports.ts`.
3. **Ellenőrzés:** célzott teszt, `npm run check`, `npm run check:test` (nehez.sh), eslint a változott fájlokra, `git diff --check`,
   preflight.
4. **Migráció:** nincs. **Élesítés:** `PARENT_WEEKLY_DIGEST=on` (tulajdonos).
