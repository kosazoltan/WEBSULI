# TGM S3a-1a — a forrás-ábrafajták hirdetése (végrehajtás)

Terv: docs/specs/2026-11-29-tgm-s3a1a-forras-fajtak-hirdetese.md

Ág: `feat/tgm-s3a-abrakeszito-forrasra`. Munkafa: `.claude/worktrees/s3a-forras`.

## Eltérés a régebbi tervtől

- A TGM-végrehajtás S3a 1–6. lépése és a review-teendők egy PR-ban 400 sor fölött vannak; a 2026-11-20-i (be nem olvasztott,
  `3e9d2e4e`) szeletterv S3a-1 / S3a-2 / S3b bontását követve az S3a-1 tovább bomlik: **S3a-1a** (hirdetés + ábrakészítő-szabály, ez a
  PR) és **S3a-1b** (`visual-patch` korpusz, `dropped[]`, `telemetry.visuals`, javító forduló, pótlás-tiltás).
- A kapcsolófüggés feltétele a promptba kerülő térkép leltára (`map.visuals`, `photo` nélkül), nem a környezeti változó közvetlen
  olvasása: a motor KI kapcsolónál nem tesz leltárt a térképre (`engine.ts` `visuals = visualsOn ? … : []`), a befecskendezett
  `SingleRunDeps.sourceVisuals` így automatikusan érvényes, és a `sourceVisualsBlock` is ezt a feltételt használja.
- A `role-skills.ts` „legfeljebb 2” mondata marad (indok a tervben).

## Lépések

1. docs (ez a két fájl).
2. RED: `tests/source-visual-advertising.test.ts` — E1–E4.
3. Kód: `lesson-schema.ts`, `lesson-visual-params.ts`, `step-io.ts`.
4. Futtatás: az új teszt + `studio-author-catalog`, `source-visuals-flag`, `lesson-visual-params`, `studio-role-skills`,
   `npm run check:test`, `tsc`.
