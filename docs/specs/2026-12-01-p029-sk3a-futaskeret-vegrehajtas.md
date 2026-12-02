# Végrehajtás: P-029 SK3a — futáskeret (tiszta modul, körkorlátok egy helyen, alapvonal)

Terv: docs/specs/2026-12-01-p029-sk3a-futaskeret.md

Ág: `feat/p029-sk3a-futaskeret`, munkafa `.claude/worktrees/sk3a` (origin/main 05450287). Feladat: P-029-SK3A; a motorbekötés
P-029-SK3B.

## Lépések

1. Docs-commit (terv + ez a fájl).
2. RED: `tests/run-budget.test.ts` (K1–K5; a modul hiányzik a főágon).
3. Kód: `shared/run-budget.ts` (új), `server/studio/single-run/engine.ts` és `server/studio/experience-builder.ts` (állandók),
   `scripts/measure/run-budget-baseline.mts` (új).
4. Élő alapvonal (írásvédett, `D:/tmp/withlivedb.sh`), a küszöbök beállítása a mért 95. percentilisből; a mért számok a PR-leírásba.
5. Ellenőrzés: célzott tesztek, tsc, check:test, eslint, preflight, lánc (`LANC_NO_MERGE=1`).

## Eltérés a tervtől

- A szülőterv `cached: 0.2` árat ír; a repó saját Opus 5.5-árszámítása (`scripts/content-review/lib.ts`) a gyorsítótár-olvasást a
  bemeneti ár 10%-ával (0,4 USD / M) számolja — ezt követem (egy konstans, a jelzés küszöbe ugyanezzel az árral mért).
- A szülőterv egy PR-t ír; két szeletre bontva (tiszta modul + mérés ↔ motorbekötés), a skill szabálya szerint.
