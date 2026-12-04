# Végrehajtás: P-054 J9 — döntőbíró-indoklás szűrése

Terv: docs/specs/2026-12-02-or-j9-dontobiro-indoklas-szures.md

Ág: `feat/or-j9-dontobiro-indoklas-szures`, munkafa `.claude/worktrees/orj9` (origin/main).

## Lépések
1. Docs-commit (terv + ez a fájl).
2. RED: `source/tests/arbiter-reason-filter.test.ts` — a még nem létező `server/arbiter/reason-filter.ts`-re.
3. Kód: `source/server/arbiter/reason-filter.ts`; bekötés `source/server/arbiter/service.ts` (`judgeOpenAnswer`, `verdictFor`).
4. Ellenőrzés: célzott tesztek (`arbiter-reason-filter`, `arbiter`), tsc, check:test, eslint; élő adat csak olvasva (a tárolt
   61 indoklás mintaszámlálása: 0 találat). Modellhívás nincs.
5. Preflight, lánc (`LANC_NO_MERGE=1`).
