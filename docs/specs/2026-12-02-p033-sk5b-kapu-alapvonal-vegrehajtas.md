# P-033 SK5b — végrehajtás

Terv: docs/specs/2026-12-02-p033-sk5b-kapu-alapvonal.md

1. docs (ez + a terv).
2. RED: `source/tests/gate-baseline.test.ts` — a `server/studio/gates/baseline.ts` még nem létezik.
3. Kód: `server/studio/gates/baseline.ts` (tiszta), `scripts/measure/gate-baseline.mts` (élő, csak olvasva).
4. Mérés: `bash D:/tmp/withlivedb.sh node --import tsx scripts/measure/gate-baseline.mts --out …` → a számok a
   `docs/handoffs/2026-11-18-tananyag-minoseg-kapuk-alapvonal.md`-be.
5. Ellenőrzés: célzott teszt, `npx tsc --noEmit -p .`, `npm run check:test`, eslint, preflight.

## Eltérés a tervtől

- A szülőterv `GATE_REGISTRY`-kaput ír a futáskeretre is; a mainen a futáskeret nem `GateFn` (a bemenete a futás költsége), ezért
  a mérő a `shared/run-budget.ts` `budgetAlerts`-ét hívja ugyanúgy, mint az éles út (SK3b, #782) — azonos küszöbökkel.
- A `variety` kapu csak a program által kiosztott fejezetmintájú futásokon ítél (az éles út is csak ott futtatja); a nyitómese
  blokkszáma a futás `openingForm` mezőjéből (van → 2, nincs → 0).

## Review #807 (12-10) — C1–C5 végrehajtás
1. RED: `source/tests/gate-baseline.test.ts` (C1, C3, C5).
2. Kód: `server/studio/gates/baseline.ts` (`normalizeGateReason`, `releaseRulesOf`, `openerAgnosticVerdict`),
   `scripts/measure/gate-baseline.mts` (C1–C4).
3. Ellenőrzés: célzott teszt, typecheck, lánc.
