# E2E-KARANTEN — végrehajtás

Terv: docs/specs/2026-12-01-e2e-karanten.md

## Lépések

1. RED: `scripts/qa/e2e-quarantine.test.mjs` (séma-ellenőr, illesztés a tesztlistára, a valódi lista őre, feladat-DB
   ellenőrzés helyben) és `scripts/qa/e2e-shards.test.mjs` (`plan --quarantine` kihagyja, `check --quarantine` nem várja,
   `quarantine-list` / `quarantine-report` parancs) — a modul és a kapcsolók hiányában bukik.
2. Kód: `scripts/qa/e2e-quarantine.mjs` (tiszta függvények), `scripts/qa/e2e-shards.mjs` (`--quarantine` a `plan` / `check`
   parancsban, új `quarantine-list` és `quarantine-report` parancs), `source/tests/e2e-karanten.json` (kezdő lista),
   `.github/workflows/ci.yml` (a szeletek és a számláló-ellenőr `--quarantine`-nel; a kiegészítő részben nem blokkoló
   karantén-lépés + összesítő + artefakt; az őr-teszt a „Háromfázisú rend” jobban), `scripts/qa/gates/gates.config.json`
   (`preflightTests`).
3. Szabály: `docs/agent-szabalyok.md` „E2E-karantén” szakasz.
4. Ellenőrzés: `node --test scripts/qa/e2e-shards.test.mjs scripts/qa/e2e-quarantine.test.mjs scripts/qa/gates/preflight.test.mjs`,
   `git diff --check`, eslint a változott `.mjs` fájlokra, preflight.

## Kezdő lista — mérés (2026-12-01)

Forrás: a CI utolsó 300 futásának (2026-11-27 19:42 – 2026-12-01 12:00, main + PR-ágak) `e2e-json-*` artefaktjai (297 futás
jelentéssel), tesztenként végleges bukás (`unexpected`) és újrapróbával zöld (`flaky`) darabszám; gyűjtő:
`D:/tmp/kar-gyujt.py`, táblázat: `D:/tmp/kar-tabla.py` → `D:/tmp/kar-stat.json`.

| teszt | végleges bukás | flaky | felvétel? |
|---|---|---|---|
| `space-asteroid-play.spec.ts:428` M2 | 4 (main ed7c73a6, b6d8789c, 16030d14; PR d5148e80) | 20 | NEM — a fő session javítja (`fix/flake-e2e-sa-bc715`) |
| `remaining-learning.spec.ts:79` | 7 (11-27 23:44 – 11-28 03:02) | 1 | NEM — #653 (11-28 04:48) óta 0 bukás / 0 flaky (~250 futás) |
| `brainrot-play.spec.ts:113` | 1 (chore/kontextus-dieta, 11-28) | 72 (utolsó: 11-29) | NEM — 1 végleges bukás, 11-29 óta stabil |
| `blockcraft-play.spec.ts:821` vak K1 | 1 (fix/kisfilm-kezdokep-szoveg, 11-28) | 23 | NEM — 1 végleges bukás |
| `blockcraft-play.spec.ts:715` M5 kupon (3 teszt) | 0 | 159 / 132 / 123 | NEM — sosem bukott véglegesen (a retry mindig zöld); javítás: `FLAKE-BC-M5` |

Eredmény: a felvételi szabálynak (≥ 2 független végleges bukás, nem a fő session tétele) jelenleg EGYETLEN teszt sem felel meg —
a kezdő lista üres. A mechanizmus a lista első bejegyzésétől működik; az őr-teszt és a CI-lépések üres listára is futnak
(üres karantén → a lépés „nincs karanténos teszt” sort ír, a böngészőt nem indítja).

## Review #743 (Copilot, 4 szál) — javítva

1. Átfedő kiegészítő konfig: a `playwright.learning-flow.config.ts` a fő konfigos `lesson-fusion.spec.ts`-t is futtatja,
   blokkolóan. Javítás: a kiegészítő rész elején „Karantén-lista” lépés (`quarantine-list --invert-out`, projekt nélküli
   `fájl › címút` sorok), és MINDEN `--config playwright.*.config.ts` futás `--test-list-invert`-tel kihagyja a karanténos
   teszteket (mérve: learning-flow 53 → 52 teszt egy próbabejegyzéssel; üres lista = nincs kihagyás).
2. Időkeret: a karantén-futás saját `timeout-minutes: 25` (a kiegészítő rész ~7 perc, a job kerete 60), az összesítő és a
   feltöltés 5–5 perc — időtúllépő karanténos teszt nem fogyaszthatja el a kötelező job keretét.
3. `taskDbPath`: `LOCALAPPDATA` hiányában `~/AppData/Local` (mint a `feladat.py`), a kihagyást a fájllétezés dönti el.
4. `quarantine-report`: csonka / olvashatatlan jelentésre figyelmeztetés + összesítő („nem futott”), 0-s kilépés; a
   karanténlista érvényessége szigorú marad.

Ellenőrzés: `node --test scripts/qa/e2e-shards.test.mjs scripts/qa/e2e-quarantine.test.mjs scripts/qa/gates/preflight.test.mjs`
→ 37/37; `actionlint` tiszta.

## Eltérés a tervtől

A kiegészítő konfigok `--test-list-invert`-je (review 1.) a tervben nem szerepelt — a terv csak a hat szeletet szűrte.
