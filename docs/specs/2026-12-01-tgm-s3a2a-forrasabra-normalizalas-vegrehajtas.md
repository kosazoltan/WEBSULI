# Végrehajtás: TGM S3a-2a — forrásábra-normalizálás a séma előtt

Terv: docs/specs/2026-12-01-tgm-s3a2a-forrasabra-normalizalas.md

Ág: `feat/tgm-s3a2-forrasabra-normalizalas`, munkafa `.claude/worktrees/p028s3a2` (origin/main 2e5ca358). Feladat: P-028-S3A2
(S3a-2a); a második fele új tétel: P-028-S3A2B.

## Lépések

1. Docs-commit (terv + ez a fájl).
2. RED: `tests/source-visual-normalize.test.ts` — J4 esetenként (üres caption / heading / example, üres headerTones, számcella,
   rövid sor, 21 és 40 soros tábla, extra kulcs) + a normalizálhatatlan ellenpróbák; leltár (üres sarokfejléc, számcella, csonka
   sor); teljes lánc leltár → blokk → `sourceVisualProblems`; KI: azonos objektum.
3. Kód: `shared/source-visual-normalize.ts` (új), `shared/lesson-visual-params.ts` (`dropUndrawableSourceVisuals`, fejléc-séma),
   `shared/source-visuals.ts` (normalizálás, fejléc-séma), `server/studio/single-run/engine.ts` (számláló), `shared/run-telemetry.ts`.
4. Ellenőrzés: célzott és érintett tesztek, `tests/source-visuals-flag.test.ts` (KI lenyomatok változatlanok), tsc, check:test,
   eslint, preflight, lánc (`LANC_NO_MERGE=1`).

## Eltérés a tervtől

- A szülőterv a J4 / J5 / J8 / J9 pontot egy szeletben kéri; két PR-ra bontva (a skill szeletbontási szabálya, ~400 soros keret).
- A „121 karakteres cella”, „9 pontos doboz”, „4 kártya” J4-eset normalizálás helyett kiesés marad: tartalomvesztés nélkül nem
  javítható (a leltár saját vágása, `visualsCellsTruncated`, már a forrás-oldalon kezeli a hosszú cellát).
