# Végrehajtás: TGM S3a-2b — a tesztek ereje és a visszakapcsolás BE → KI

Terv: docs/specs/2026-12-01-tgm-s3a2b-tesztek-visszakapcsolas.md

Ág: `feat/tgm-s3a2b-tesztek-visszakapcsolas`, munkafa `.claude/worktrees/s3a2b` (origin/main 05450287). Feladat: P-028-S3A2B.

## Lépések

1. Docs-commit (terv + ez a fájl).
2. RED: `tests/single-run-engine.test.ts` +3 (J8 — KI futás jóváhagyott / folytatott tervvel és leckével, kérések és közzétett
   lecke összevetve a mezők nélküli futáséval; BE ellenpróba) és `tests/source-visual-test-strength.test.ts` (J9 — F8, S13, S14, S18, S19, E4, E5,
   E7). A J8 tesztek a főágon buknak; a J9 tesztek a főágon zöldek, erejüket a mutáció méri.
3. Kód: `server/studio/single-run/engine.ts` — a futás eleji KI-tisztítás (`withoutSourceVisualRefs`).
4. Ellenőrzés: célzott tesztek, a mutációs újramérés (`D:/tmp/s3a2b-mut.py`), tsc, check:test, eslint, preflight, lánc
   (`LANC_NO_MERGE=1`).

## Eltérés a tervtől

- P4 / P5 új tesztet nem kap: a mutációt a meglévő tesztek már megfogják (mérve, lásd a terv „Mért tény” szakaszát).
- A KI alatt folytatott lecke új fajtájú blokkjai megmaradnak (csak a `sourceVisualId` mező esik le) — lásd a terv „Nem cél” pontját.
