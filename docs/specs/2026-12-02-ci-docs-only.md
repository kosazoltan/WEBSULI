# CI-áteresztés (A): a csak dokumentumot módosító PR-ok kihagyják a nehéz köröket

Feladat: `CI-SAJAT-FUTTATO` (A) rész (2026-12-02). Függés: #826 (`fix/ci-konkurencia`, CI-KONKURENCIA) — erre az ágra épül.
Frissítés (2026-12-02 este): a #842 (`fix/ci-koltseg-csokkentes`, ACTIONS-KOLTSEG-ELSZALADAS) beolvasztva; a #826
concurrency-blokkját a #842 sajátja váltja ki (PR: PR-szám, más esemény: `run_id`) → a #826 fölösleges, a
`ci-concurrency.test.mjs` mindkét alakot elfogadja. A drága jobok (E2E-szeletek, natív) feltétele: docs-only kihagyás ÉS a
#842 éjszakai / kézi / `cloud-ci` köre.

## Mért helyzet (2026-12-02 14:52)
- Egyszerre ~4 PR CI-köre fut; az ingyenes csomag ~20 párhuzamos jobot ad, egy PR-kör ~12 job (three-phase, lint, unit,
  learning-db, native-arch, 6 E2E-szelet + kiegészítő + „Playwright E2E” számláló), egy kör ~50 perc → ~5 PR/óra;
  62 nyitott PR, 21 `queued` futtatás. A záró hurok / TRAP / memória / spec-PR-ok is a teljes kört futtatják.

## Tulajdonosi döntés (2026-12-02, űrlap)
„Mindkettő: saját futtató ezen a gépen (csak a saját ágakra) + a csak dokumentumot módosító PR-ek kihagyják a böngészős és
egységteszteket.”

## Megoldás
- Új első job: `changes` (Változás-osztályozó). Saját szkript (`scripts/qa/ci-changes.mjs`, külső action nélkül):
  `git diff --name-only <base.sha>...<head.sha>`; kimenet `code=true|false`.
- Docs-only útvonalak (a repó tényleges dokumentum-/metaadat-mappái): `docs/**`, `memory/**`, `kanban/**`, `vault/**`
  (Obsidian-jegyzetek), `.hermes/**` (projekt-TRAP, skillek), és a gyökérben lévő `*.md` (pl. `AGENTS.md`, `.hermes.md`).
  Minden más kód: `scripts/`, `source/` (a benne lévő `.md` is), `shared/`, `.github/`, `package*.json`, `.claude/`,
  `.agents/`, `render.yaml` stb. — sosem docs-only.
- Fail-open: nem `pull_request` esemény (a `main`/`develop` push), hiányzó SHA, git-hiba vagy üres lista → `code=true` (teljes kör).
- Docs-only esetén:
  - `Háromfázisú rend`: változatlanul fut (olcsó; a docs-sorrendet és a skill-tükröt nézi).
  - `Lint & Typecheck`, `DB integrációs tesztek`, `Natív futás`, `E2E rész (*)`: kihagyva (`if: needs.changes.outputs.code == 'true'`).
  - `Unit Tests`: fut, de csak a dokumentum-őr tesztekkel (azok a `source/tests/*.test.ts`, amelyek docs-only útvonalat
    olvasnak: memória-index, TRAP-sorvég, kontextus-diéta, md-higiénia, mojibake …) — a lista a szkriptből jön
    (`ci-changes.mjs guard-tests`), üres lista hiba. Így a docs-PR sem ronthatja el a doksi-őröket.
  - `Playwright E2E` (számláló): fut, a `changes` eredményét ellenőrzi (nem `success` → bukik), docs-only esetben zölden
    kilép, a szelet-/számláló-lépések kimaradnak.
- Kötelező ellenőrzések (branch protection, mért: „Háromfázisú rend”, „Lint & Typecheck”, „Unit Tests”, „Playwright E2E”):
  a kihagyott job a GitHubnál `Success`-nek számít („A job that is skipped will report its status as Success. It will not
  prevent a pull request from merging, even if it is a required check.” — docs.github.com, Using conditions to control job
  execution). A számláló-job és a Unit Tests docs-only esetén is ténylegesen fut és zöld.

## Kockázat
- Hibás osztályozás (kód docs-nak látszik) → kimarad a teszt. Védelem: szűk, explicit lista; fail-open; őr-teszt
  (`scripts/qa/ci-changes.test.mjs`) a határesetekre (`source/README.md`, `.claude/settings.json`, `.github/`, `package.json`).
- A `changes` job bukása esetén a függő jobok `skipped` → „zöld”; ezt a „Playwright E2E” számláló fogja meg
  (`needs.changes.result != success` → bukás).
