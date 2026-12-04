# Végrehajtás: P-054 J4 — telepítés utáni füstpróba

Terv: docs/specs/2026-12-02-or-j4-postdeploy-smoke.md

Ág: `feat/or-j4-postdeploy-smoke`, munkafa `.claude/worktrees/orj4` (origin/main).

## Lépések
1. Docs-commit (terv + ez a fájl).
2. RED: `source/tests/postdeploy-smoke.test.ts` — a még nem létező `scripts/smoke/postdeploy.ts`-re.
3. Kód: `source/scripts/smoke/postdeploy.ts`, `source/scripts/smoke/postdeploy-cli.mts`, `package.json` `smoke:postdeploy`.
4. Ellenőrzés: célzott teszt, tsc, check:test, eslint; száraz próba: a CLI az élő (csak olvasó, nyilvános) végpontokon a jelenlegi
   élő revízióval és egy hamis sha-val (bukás várt).
5. Preflight, lánc (`LANC_NO_MERGE=1`).
