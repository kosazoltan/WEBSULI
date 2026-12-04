# E2E-PR-ERINTETT-SPECEK — végrehajtás (1. szelet)

Terv: docs/specs/2026-12-04-e2e-pr-erintett-specek.md

1. RED: `scripts/qa/e2e-erintett.test.mjs` (kiválasztó: docs-only → 0, kliens-komponens → specek + smoke, globális → teljes,
   változott spec → önmaga + smoke, helper import-gráf, üres → teljes, lefedetlen → smoke + uncovered), `gate-evidence.test.mjs`
   (`e2eScope` + PR-szakasz), `ci-local.test.mjs` (`--e2e-erintett`). A modul hiányában / régi viselkedésnél bukik.
2. Kód: `scripts/qa/e2e-erintett.mjs` + `scripts/qa/e2e-terkep.json`; `gate-e2e.mjs --erintett`; `gate-evidence.mjs` e2eScope;
   `ci-local.mjs --e2e-erintett`.
3. Ellenőrzés: `node --test scripts/qa/*.test.mjs` és `cd source && npm run check:test` (nehez.sh), `git diff --check`, preflight.
4. Mérés: a kiválasztó 5 meglévő ágon (E2E futtatás nélkül), becslés a push20 teljes PASS riportjából.

## Mérés (2026-12-04, E2E futtatás nélkül)

`node scripts/qa/e2e-erintett.mjs --head <ág> --becsles <push20 .gate/e2e-results.json>` (03d372f, teljes PASS, 1241 teszt);
becslés = normal tesztidő / 4 worker + heavy tesztidő (1 worker) + részenként 60 s indítás. Kalibráció: a teljes készletre
a becslés 90,2 perc, a mért falióra 88,2 perc (5289 s). Az `e2e-kiegeszito` (~5 perc) minden módban változatlanul fut.

| ág | változott fájl | scope | ok | kiválasztott spec (+6 smoke) | teszt | normal s | heavy s | becsült falióra |
|---|---|---|---|---|---|---|---|---|
| fix/gq-cache-determinisztikus | 4 | erintett | import-gráf: `shared/game-quiz-contract.ts` | 1 (word-ladder-readability) | 62 | 84 | 809 | ~16 perc |
| fix/szokoar-ujra | 122 | erintett | térkép `game-engine/**` + közvetlen specek | 14 | 446 | 117 | 1534 | ~29 perc |
| feat/kisfilm-nyelvi-de-fr | 33 | erintett | import (`shared/clip-*`) + térkép; lefedetlen: `shared/hu-numbers.ts` | 2 (lesson-clips, lesson-clips-code) | 84 | 84 | 68 | ~3,5 perc |
| fix/kisfilm-napi-keret | 15 | teljes | globális: `source/migrations/0051_lesson_clip_producer.sql` | — | 1241 | 1408 | 4761 | ~90 perc |
| perf/e2e-heavy-parhuzam | 5 | teljes | globális: `scripts/qa/e2e-local-configs.json` | — | 1241 | 1408 | 4761 | ~90 perc |

Megfigyelések:
- 3/5 ág a 10–20 perces célon belül vagy alatta; a `game-engine/**`-t érintő széles játék-PR (szökőár) ~29 perc — a közös
  játékmotor valóban minden játék-specet érint, ott a nyereség 90 → 29 perc.
- A gate kódútja (keepByFile + részszám) a push20 `e2e-list.json`-on szárazon: gq-cache normal 45 / heavy 17 teszt, 1+1 rész;
  szökőár 49 / 398, 1+2 rész; teljes 544 / 698, 1+5 rész (változatlan).
- Az első mérés a `core` kulcsot részszóként a `jm0-game-score-privacy`-re illesztette (`gamescore` ⊃ `core`) → javítva:
  név-kulcs csak teljes kebab-tokensorra illeszkedik (`nameHasKey`, teszttel), `core`/`state`/… általános.

## Eltérés a tervtől

- PR-szakasz: a `scope` csak nem-teljes módnál kerül az e2e-sorba (`- e2e: P/T (flaky F, scope: erintett)`); teljes módnál a sor
  bájtra azonos a korábbival (a meglévő `gh-cost-guard` / `verify-evidence` tesztek és olvasók változatlanok). Az evidence JSON
  `e2eScope` mezője mindig ott van.
