# P-028 SK1c — végrehajtás

Terv: docs/specs/2026-12-02-p028-sk1c-kapu-semahelyes.md

1. docs. 2. RED: `source/tests/source-coverage-schema.test.ts` (a hibás paraméterű tábla / fa ma „megjelent”). 3. Kód:
`whyNotShown` a fajtában illő blokkokból kiveszi a `sourceVisualProblems`-es ábrát. 4. `tests/source-coverage-gate.test.ts`
teljes futás (a meglévő elvárások közül a ki nem rajzolható blokkra mért régi hiány-ok változhat — a végrehajtási jegyzetben
tételesen), tsc, check:test, eslint, preflight.
