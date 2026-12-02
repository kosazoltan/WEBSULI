# Végrehajtás: P-054 J6 — fejlesztői USD-plafon

Terv: docs/specs/2026-12-02-or-j6-fejlesztoi-usd-plafon.md

Ág: `feat/or-j6-fejlesztoi-usd-plafon`, munkafa `.claude/worktrees/orj6` (origin/main).

## Lépések
1. Docs-commit (terv + ez a fájl).
2. RED: `source/tests/usd-cap.test.ts` — a még nem létező `scripts/lib/usd-cap.ts`-re.
3. Kód: `source/scripts/lib/usd-cap.ts`; bekötés `scripts/measure/single-run-measure.mts`, `scripts/measure/answer-key-replay.mts`.
4. Ellenőrzés: célzott teszt, tsc, check:test, eslint; száraz próba: `MEASURE_DRY=1`-es mérőfutás nem hív modellt (0 USD),
   a plafon hamis klienssel a tesztben.
5. Preflight, lánc (`LANC_NO_MERGE=1`).
