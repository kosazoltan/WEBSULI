# SPEED-MATH-BOSS-FLAKY — végrehajtás

Terv: docs/specs/2026-12-03-speed-math-boss-flaky.md

1. Mérés (RED): műszerezett spec-másolat (nem commitolt) az integrációs fejen; heavy part 2/5 sorrend 2×, CDP CPU-lassítás,
   24 CPU-terhelő melletti 10× ismétlés → 2/10 bukás a `toHaveCount(0)` várakozáson.
2. Javítás: `source/tests/speed-math-boss.spec.ts` — a választott drón elem-hivatkozása a koppintás előtt; a következő kérdésre
   várás = a megválaszolt drón lekerül a DOM-ból (`waitForFunction`, 10 s keret változatlan).
3. Ellenőrzés: terhelés alatt 20×, a spec 20× (`--retries=0`), cherry-pick az integrációs ágra, ott heavy part 2/5 3×;
   `npm run check:test`, eslint a spec-fájlra.
