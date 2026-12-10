# pre-pr: a `gh pr ready` csak a draft-nyitás CI-futása után (PRE-PR-READY-SORREND)

## Mért hiba (2026-12-10, #872)

A `pre-pr.mjs` `gh pr create --draft` után másodperceken belül `gh pr ready`-t hív. A GitHub a két eseményhez tartozó `CI`
futást fordított sorrendben hozta létre: a ready-futás (17:22:24, 48603212810) indult előbb, a draft-nyitásé (17:22:54,
48603342803) később — ez a `concurrency: cancel-in-progress` miatt megszakította a valódi futást (`Lint & Typecheck:
cancelled`), a saját jobjai pedig a `draft != true` feltétel miatt kihagyottak (`skipped`). A fejre így egyetlen sikeres
`Lint & Typecheck` sem maradt; a `gate:merge` háromszor bukott, egy kézi CI-újrafuttatás sem segített (a rerun ugyanazt a
draft-payloadot kapja).

## Követelmény

- R1 `openPr`: a draft PR megnyitása után a `gh pr ready` ELŐTT megvárja, hogy a fej `ci.yml` futása (a draft-nyitásé)
  létrejöjjön (`gh run list --commit <head> --workflow ci.yml`), legfeljebb 12 × 10 s; így a ready-futás jön később, és az
  szakítja meg a (kihagyott jobokból álló) draft-futást, nem fordítva.
- R2 Ha a lekérdezés nem értelmezhető / hibás → nem vár (a régi viselkedés), a naplóba kerül.
- R3 Ha a futás 2 percen belül sem jön létre → `gh pr ready` mégis (naplóval).

## Elfogadás

- `gh-cost-guard.test.mjs`: a `run list` két üres válasz után talál futást; a `pr ready` a harmadik `run list` UTÁN jön, két várakozással.
