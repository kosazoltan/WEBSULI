# pre-pr: a `gh pr ready` csak a draft-nyitás CI-futása után (PRE-PR-READY-SORREND)

## Mért hiba (2026-12-10, #872)

A `pre-pr.mjs` `gh pr create --draft` után másodperceken belül `gh pr ready`-t hív. A GitHub a két eseményhez tartozó `CI`
futást fordított sorrendben hozta létre: a ready-futás (17:22:24, 48603212810) indult előbb, a draft-nyitásé (17:22:54,
48603342803) később — ez a `concurrency: cancel-in-progress` miatt megszakította a valódi futást (`Lint & Typecheck:
cancelled`), a saját jobjai pedig a `draft != true` feltétel miatt kihagyottak (`skipped`). A fejre így egyetlen sikeres
`Lint & Typecheck` sem maradt; a `gate:merge` háromszor bukott, egy kézi CI-újrafuttatás sem segített (a rerun ugyanazt a
draft-payloadot kapja).

## Követelmény (review #874 után átírva: a várakozás helyett egyetlen esemény)

- R1 `openPr`: a PR közvetlenül ready állapotban nyílik (`gh pr create` `--draft` nélkül) — a G3.1 a nyitás ELŐTT igazolta a
  HEAD-re szóló helyi evidence-t, és a leírás teljes; így egy esemény (`opened`) és egy CI-futás van, nincs fordított sorrend.
  (A „draft, amíg a helyi evidence nem egyezik a HEAD-del” szabály teljesül: a nyitáskor már egyezik.)
- R2 Ha a megnyitott PR-on a GitHub más fejet / hiányos leírást tárol (G3.2–G3.4) → `gh pr ready <N> --undo` (draft), rc 1.
- R3 A félbeszakadt korábbi nyitásból maradt draft PR (`finishExisting`) változatlanul ready-re vált (annak draft-futása régen lefutott).
- Nem cél: a CI workflow (`ci.yml` concurrency) módosítása — workflow-változás tulajdonosi jóváhagyást igényelne (G4.5).

## Elfogadás

- `gh-cost-guard.test.mjs`: a nyitás `--draft` és `gh pr ready` nélkül történik; eltérő fejnél `pr ready 9 --undo`, rc 1.
