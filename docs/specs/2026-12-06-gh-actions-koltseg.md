# GH-ACTIONS-KOLTSEG-1206 — a WEBSULI GitHub Actions-költségének mérése (2026-12-04 – 12-06)

Tulajdonosi döntés (2026-12-06, űrlap): „Igen, nézd meg és csökkentsd a WEBSULI Actions-futásait.”
Kiváltó adat: a `gh-koltseg-figyelo.py` cron (4cffe0979bec) 12-06-i sora — havi nettó 649,66 USD (Copilot 461,69,
Actions 187,96), tegnap 21,57 USD Actions, „Top repók: bestpostplanner 279,21, szamlaautomatizalas 142,77, WEBSULI 125,30”.

## Mérési források (csak olvasás)

- `gh run list -R kosazoltan/WEBSULI -L 300` → 63 futás 12-04 00:00 UTC óta; jobonként `actions/runs/<id>/jobs?filter=all`
  (`started_at` / `completed_at`, `labels`, `run_attempt`) — 181 job-bejegyzés; számlázott perc = jobonként felfelé kerekítve.
- Számlázási API: `gh api "/users/kosazoltan/settings/billing/usage?year=2026&month=12"` (napi × repó × SKU) és
  `…/usage/summary?year=2026&month=12&repository=kosazoltan/WEBSULI`. A régi `/settings/billing/actions` HTTP 410.

## 1. Mért futások workflow × esemény szerint (12-04 – 12-06, UTC)

Runner: minden job `ubuntu-latest` (Windows / macOS / nagy runner: 0). USD = bruttó, 0,006 USD/perc (a számlázási API
`pricePerUnit` értéke Linuxra; a feladatban említett 0,008 helyett).

| Workflow | Esemény | Futás | Számlázott perc | Bruttó USD | Nettó USD |
|---|---|---:|---:|---:|---:|
| CI | pull_request | 14 | 71 | 0,43 | 0 |
| CI | push (main) | 8 | 32 | 0,19 | 0 |
| CI (docs) | pull_request | 11 | 14 | 0,08 | 0 |
| Render-beállítás | push (main) | 8 | 8 | 0,05 | 0 |
| Render-beállítás | schedule (napi 1) | 3 | 3 | 0,02 | 0 |
| Auto Review | pull_request | 19 | 0 (mind `skipped`, nincs `cloud-review` címke) | 0 | 0 |
| **Összesen** | | **63** | **128** | **0,77** | **0** |

Napi bontás (jobmérés): 12-04 25 perc, 12-05 80 perc, 12-06 (reggelig) 23 perc. A számlázási API ugyanerre:
12-04 25, 12-05 80, 12-06 17 Linux-perc — egyezik. Havi vetület: ~1 300 perc — a ci.yml fejlécében jóváhagyott
1 000–1 500 perc/hó sávban.

Jobonként (CI, pull_request): Lint & Typecheck 13 × 2 perc, Háromfázisú rend 13 × 1, „Unit Tests” (bizonyíték) 16 × 1,
„Playwright E2E” (bizonyíték) 16 × 1. Böngészős E2E, unit-futás, matrix, artifact-feltöltés NINCS.

## 2. A 12-05-i 21,57 USD-ből mennyi a WEBSULI

**0,00 USD.** A WEBSULI nyilvános (PUBLIC) repó — az Actions-perce teljes egészében kedvezményes (`discountAmount =
grossAmount`, `netAmount = 0`) a hónap minden napján, a 12-01–02-i 46 784 Linux + 3 724 Windows percre is.
12-05 nettó Actions repónként: bestpostplanner 16,40 · valutavalto-program 3,11 · newugyvitel 1,42 ·
szamlaautomatizalas 0,50 · eps-connect 0,06 (összesen 21,57 — a cron értékével egyezik).

**A „WEBSULI 125,30” nem Actions:** a `usage/summary` szerint ez `copilot_ai_unit` (Copilot AI Credits) nettó összege,
napi bontásban 12-01 20,40 · 12-02 104,58 · 12-03 0,32 · 12-04-től 0. A cron „Top repók” sora a Copilot- és
Actions-költséget repónként összevonja, a címke ezért félrevezető (külön Copilot / Actions oszlop kellene). A Copilot-
review kérése 12-03 óta tilos (GH-COST-GUARD R7.1) — azóta a WEBSULI Copilot-költsége 0.

Havi nettó repónként (12-01–06): bestpostplanner Copilot 177,93 + Actions 102,55 · szamlaautomatizalas Copilot 127,36 +
Actions 15,43 · WEBSULI Copilot 125,30 + Actions 0 · valutavalto-program Actions 59,70 + Copilot 25,89 · newugyvitel
Actions 10,09. A WEBSULI-n kívüli repókat ez a feladat nem módosítja (csak jelzés).

## 3. Felesleg a költség-szabályhoz (R5 / R7.2) mérve

| # | Megfigyelés (mért) | Perc / 3 nap | Bruttó USD/hó | Nettó USD/hó | Döntés |
|---|---|---:|---:|---:|---|
| F1 | Lánc-PR első CI-futása: a két bizonyíték-job bukik (a PR-leírás „## Helyi kapu eredmény” szakasza a push után kerül be), majd a merge-one 1× `rerun --failed` — 8/14 PR-futás | 4 (rerun; a bukott első futás percei a sikeresét váltják ki) | ~0,25 | 0 | Nem workflow-ügy: a lánc a leírást a PR nyitása előtt is beírhatná (Hermes-agent `websuli-lanc`, fő session) |
| F2 | push:main CI a beolvadás után ugyanazon a fán (lint 2 + bizonyíték 2 perc) | 32 | ~1,9 | 0 | A szabály (R5: „PR to main + push main”) megengedi; marad |
| F3 | Render-beállítás push + napi cron ugyanarra a SHA-ra (12-06 126e4dc1) | 1/nap | ~0,2 | 0 | cron ≤ 1/nap, megengedett; marad |
| F4 | Auto Review 19 futás, mind `skipped` | 0 | 0 | 0 | — |
| F5 | Concurrency-törlés 3× (azonos SHA-n két PR-esemény) | 0–1 | — | 0 | Működik, ahogy kell |

Szabálymegfelelés: minden job `ubuntu-latest`, `timeout-minutes` 2–15, minden workflow-ban `concurrency` +
`cancel-in-progress`, docs-útvonalak `paths-ignore`-ral, draft/bot kizárva (a két kötelező bizonyíték-check kivételével,
szándékosan), cron napi 1, nincs E2E/unit/matrix/artifact. Vercel-előnézet nem Actions-perc; Sourcery/Codex/Vercel bot csak
`cloud-review` címkén indul (12-04–06: 0 indítás).

## Döntés

Workflow-módosítás NEM indokolt: a WEBSULI Actions nettó költsége 0 USD (nyilvános repó), a teljes bruttó
keret ~1 300 perc ≈ 7,8 USD/hó (ebből a mért felesleg ~0,25 USD/hó), és minden workflow megfelel a GH-COST-GUARD v2.1 R5/R7.2 alakjának. Workflow-PR-t nem nyitunk (az maga
CI-futást és tulajdonosi jóváhagyást kérne ~0 megtakarításért).

A tényleges Actions-költség 12-05-én a bestpostplanner (76%) és a valutavalto-program (14%) — ezeket a tulajdonos külön
döntésével, a saját repójukban kell vizsgálni. Javasolt (csak jelzés, más repó): a `gh-koltseg-figyelo.py` „Top repók”
sora Copilot és Actions szerint bontva jelenjen meg.
