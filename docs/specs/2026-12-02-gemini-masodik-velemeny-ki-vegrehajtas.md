# Végrehajtás: Gemini „második vélemény” kikapcsolása (FELADAT#273)

> Terv: `docs/specs/2026-12-02-gemini-masodik-velemeny-ki.md` · Ág: `fix/gemini-masodik-velemeny-ki` · Munkafa: `gemini-ki`

1. Docs (ez a commit): terv + végrehajtási jegyzet.
2. RED teszt-commit: `pre-merge-gate.test.mjs`, `pre-pr-gate.test.mjs`, `external-review.test.mjs`, `lib.test.mjs` — mért
   bukás a kódváltozás előtt.
3. Kód: `gates.config.json` `externalReview: false`; `lib.mjs` `externalReviewEnabled`; `pre-merge-gate.mjs`,
   `pre-pr-gate.mjs`, `external-review.mjs` kapcsoló; `local-review.mjs` szöveg; docs + skill.
4. Ellenőrzés: célzott `node --test`, `npm run check:test`, eslint a változott fájlokra, preflight; lánc `LANC_NO_MERGE=1`.

## Hermes-agent lánc

`rg -n "external-review|Gemini" D:/repo/Hermes-agent/scripts/websuli-lanc/` → 0 találat: a lánc nem hívja a külső ellenőrt,
ott nincs változás.
