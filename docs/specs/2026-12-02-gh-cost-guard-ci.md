# GH-COST-GUARD v2 a WEBSULI workflow-jaiban (R5 / R6 / R12)

Feladat-DB: `GH-COST-GUARD`. Kötelező forrás: `GITHUB_KOLTSEGVEDELEM_AGENT_SPEC.md` (GH-COST-GUARD v2.0.0, a repó gyökerében).
Tulajdonosi utasítás (2026-12-02): „amennyiben a dokumentumban sokkal szigorúbb szabályok vannak, vezesd be itt a repóban”.
Előzmény: PR #842 (`fix/ci-koltseg-csokkentes`, a fő session lezárja) — PR-on / main-pushon csak olcsó jobok, a böngészős kör és
a Windows-job éjjel / kézzel / `cloud-ci` címkére. A spec ennél szigorúbb: E2E Actionsben SOHA (R2.3, R5.16), Windows-futó csak
írásos indoklással és csak main-en (R5.7). Tulajdonosi döntés (2026-12-02 18:06): a CI workflow kézzel KIKAPCSOLVA marad, amíg
ez az olcsó CI el nem készül és át nem megy a helyi kapukon; a visszakapcsolást a fő session végzi. Ez a PR origin/main-re épül
(nem a #842-re). A #842 review-leletei itt: (a) `github.event.pull_request.labels` push-eseményen nem létező objektum — itt nincs
címke-feltétel a CI-ben; (b) a helyi merge-kapu a skipped „Playwright E2E”-t hibának vette — itt a „Playwright E2E” MINDIG fut.

## Mért kiinduló adat (2026-12-01 00:04 – 12-02 15:52 UTC, `gh run list`, 676 futás)

| workflow / esemény | futás / ~40 óra | job-idő futásonként (mért, 4 + 3 minta) |
|---|---|---|
| CI / pull_request | 214 | Háromfázisú 0,3–0,5; Lint 1,5–2,5; Unit 6,5–7,8; DB-integráció 4,3–5,0; E2E-rész ×7 7–33 (átl. ~22); Windows 8–12 (×2 díj); összesítő 0,6–0,8 perc |
| CI / push (main) | 66 | ugyanaz, Háromfázisú nélkül |
| Auto Review / pull_request | 214 | 0,1–0,2 perc |
| Render-beállítás / push + schedule | 66 + 2 | 0,1–0,2 perc |
| Copilot Code Review (dynamic) | 114 | 1,6–1,7 perc — a tulajdonos SZEMÉLYES beállítása (R0.6 / R11: ügynök nem módosítja) |

A számlázás jobonként felfelé kerekített perc. A régi CI-futás ≈ 1 + 3 + 8 + 5 + 7×23 + 2×12 + 1 ≈ **203 számlázott perc**.

## Döntések

1. **E2E ki a CI-ből** (R2.3, R5.16, A13): az `e2e-parts` mátrix (6 szelet + kiegészítő), a karantén-lépések és a szelet-
   összesítő törölve. Az E2E helyben fut (`gate:pr` helyi böngészős kör, a pre-push G2 — másik alügynök, `gate:full`).
2. **Windows-job ki a CI-ből** (R5.7): a fejlesztő gép maga Windows x64; a natív próbát a helyi `gate:push` (`doctor:arch`,
   C-38 kivétel) futtatja. Írásos indoklás a main-en futó Windows-jobra nincs → nincs Windows-futó.
3. **DB-integráció ki a CI-ből** (R2.5: a CI csak lint + typecheck + unit + bizonyíték-ellenőrzés): a `test:learning-db`
   a helyi `gate:pr` lépése (`pre-pr-gate.mjs` „DB-integrációs teszt”).
4. **A kötelező „Playwright E2E” = R5.17 `verify-evidence`** (ubuntu, ≤ 5 perc, függőség-telepítés nélkül): a PR-leírás
   `## Helyi kapu eredmény` szakaszában `head_sha` == a PR fej-SHA, `e2e: <passed>/<total>` (passed == total > 0, flaky 0) és
   `result: PASS` — különben FAIL. A leírást a job az API-ból ÉLŐBEN olvassa (nem az esemény-másolatból), így a leírás
   frissítése után a `gh run rerun` elég, új push nélkül. A job MINDIG fut (nincs `if`, draft PR-en is — ~10 s, telepítés
   nélkül): a skipped kötelező checket a helyi merge-kapu hibának veszi (#842 review). Pushnál a mainre azonnal sikeres.
   Ez az egyetlen eltérés az R5.4-től (draft / bot nem fut) — szándékos, az audit `ALWAYS_RUN_JOBS` listája rögzíti.
5. **Trigger (R5.3)**: `pull_request` (main, `opened, synchronize, reopened, ready_for_review`) + `push` main +
   `workflow_dispatch`; a #842 `labeled` típusa, a `develop` ág és a `schedule` kikerül. `paths-ignore`:
   `**.md, docs/**, memory/**, kanban/**, vault/**, TRAPS.md, .gate/**` (a repó tényleges dokumentum-mappái; a `.hermes/`
   csak `.md`-t tartalmaz → `**.md` fedi).
6. **Draft PR és bot nem fut** (R5.4; kivétel a 4. pont): minden job `if`-je `github.event.pull_request.draft != true && github.actor !=
   'github-actions[bot]'` (pushnál a draft-mező üres → fut).
7. **Concurrency (R5.2)**: `group: ${{ github.workflow }}-${{ github.ref }}`, `cancel-in-progress: true` minden workflow-n
   (deploy-jellegű workflow nincs a repóban — a deployt a helyi ütemező végzi). Ezért a docs-társ workflow NEVE eltér
   („CI (docs)”): azonos névvel közös csoportba kerülne a CI-vel, és vegyes PR-on kölcsönösen megszakítanák egymást.
8. **Docs-PR kötelező checkek** (GitHub: „Handling skipped but required checks”,
   https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-protected-branches/troubleshooting-required-status-checks):
   path-szűrés miatt kimaradt workflow kötelező checkje „Waiting for status” → a PR blokkolt; a hivatalos minta egy fordított
   szűrésű, azonos job-nevű, azonnal sikeres workflow. `ci-docs.yml`: `paths:` = a kizárt lista; egy `detect` job az API-ból
   listázza a PR fájljait, és CSAK ha MINDEN fájl kizárt útvonal (`docs_only=true`), akkor futnak a négy kötelező nevű
   no-op jobok. Vegyes PR-on (ahol a valódi CI is fut) a job-név dinamikusan `docs-noop: …` és a job kimarad — így nincs
   két azonos nevű check, a no-op nem takarhatja el a valódi bukást (a hivatalos minta ezt nem kezeli; eltérés jelentve).
9. **Többi szabály**: minden job `timeout-minutes` ≤ 15; fejléc-komment CEL / TRIGGER / BECSULT_KOLTSEG / FELELOS (Kósa
   Zoltán); artefakt nincs (ha lesz: csak `failure()`, retention ≤ 3); `setup-node` npm-cache az `npm ci`-s jobokon;
   `permissions: contents: read` alap, `pull-requests: read` csak a PR-leírást olvasó jobokon.
10. **Auto Review**: a `cloud-review` címkés felhős review (tulajdonosi döntés 2026-12-02, websuli-kapulanc skill) itt is —
    címke nélkül a job kimarad (0 számlázott perc). `labeled` típus marad (címkézés indítja), `paths-ignore`, concurrency,
    timeout 5, bot-kizárás.
11. **Render-beállítás**: push main (paths-ignore) + napi 1 cron (05:17 UTC, timeout 5) + dispatch; concurrency, fejléc.
12. **R6 statikus audit**: `scripts/qa/gate-workflows.mjs` (`npm run gate:workflows`), A1–A13 táblázat, FAIL ⇒ exit 1,
    `actionlint` ha elérhető (PATH vagy `ACTIONLINT`); a G1.9 hook hívja (másik alügynök köti be). A CI Háromfázisú jobja
    `--no-actionlint`-tel futtatja (a runneren nincs actionlint, telepítése perc).
13. **R12**: a beágyazott blokk szó szerint az `AGENTS.md`-be, az „Alapelvek” után (a kezelt agentic-qa-kit / Codex blokkon
    kívül; CLAUDE.md nincs a repóban). Az AGENTS.md 12 288 B-os keretébe a „Repó-szabályok” sorainak tömörítésével fér
    (Windows x64, verifikáció, aktív követés, felejthető lépés, folytonosság, zárás → `docs/agent-szabalyok.md`, ahol a teljes
    szöveg már megvolt; a „felejthető lépés” sor oda átkerült). A `.hermes.md` tükör a `projekt-tudas-sync.py`
    `render_hermes_md` függvényével újragenerálva (a blokk a tükör szó szerinti magjába esik).
14. **Copilot (R7)**: `.github/copilot-instructions.md` — Copilot coding agent / review nem futtat E2E-t, tesztet, CI-debug-kört.
    `copilot-setup-steps.yml` nincs a repóban.

## Becsült költség (R8.2), mért futásszám mellett (214 PR + 66 push / 40 óra ≈ 3 850 PR + 1 190 push / 30 nap)

| állapot | PR-futás | push-futás | ütemezett | perc / hó |
|---|---|---|---|---|
| előtte (main, mért) | ~203 | ~202 | — | ≈ 1 020 000 (mért 2 nap: 66 643 Linux + 4 652 Windows) |
| #842 után | 1+3+8+5 = 17 | 16 | 30 × 203 | ≈ 90 500 |
| ez a PR | 1+3+8+1 = 13 | 3+8 = 11 | 0 (+ Render 30 × 1) | ≈ 63 200 (docs-PR: 5 perc) |

A becslés a mért (viharos) futásszámmal számol; a G2.8 (≤ 30 push / nap / ügynök, 2026-12-04 óta; a becslés a korábbi 10-es keretre készült) és a
concurrency-megszakítás ezt tovább csökkenti; a repó nyilvános, az Actions-perc ingyenes (tulajdonos 2026-12-06). A > 300 perc / hó (R5.15) miatt a változás EMBERI jóváhagyást kér (G4.5: workflow-fájl változik).

## Ütközés / nyitott pont

- A branch protection (R0.6: ember állítja) változatlan; a négy kötelező név megmarad, a „Playwright E2E” tartalma változik.
- Nyitott PR-ok ugyanazon a `ci.yml`-en (#826 CI-KONKURENCIA, #835 CI-docs-only, #836 saját futtató) — e PR-ral ütköznek és
  részben feleslegesek (DÖNTÉS-KELL a jelentésben).
- A `verify-evidence` a PR-leírás kitöltését igényli: a lánc (G3, másik alügynök) írja a `## Helyi kapu eredmény` szakaszt
  az E1 bizonyítékból. Amíg ez nincs bekötve, a kötelező „Playwright E2E” bukik a szakasz nélküli PR-okon (szándékos: R5.17).
- A G3-ág (`feat/gh-cost-guard-g3g4`, `renderGateSection`) jelenleg `- head_sha:` és `- e2e: <p>/<t> passed` sort ír, de
  `- result: PASS|FAIL` sort NEM, átmeneti módban pedig `e2e: n/a` — ezekre a „Playwright E2E” FAIL. Merge-sorrend:
  G2 evidence (E1) → G3 szakasz `result:` sorral → ez a PR.

## Kiegészítés — E2E-LOCAL-MODEL-USE v1.0.0 (második kötelező spec, tulajdonos 2026-12-02)

- S12: a beágyazott blokk szó szerint az `AGENTS.md`-be, a GH-COST-GUARD blokk után (+ `.hermes.md` tükör). A „Teljes spec:” sor
  a repógyökérbeli `E2E_HELYI_FUTTATAS_MODELLHASZNALAT_SPEC.md`-re mutat — a fájlt a G2-alügynök teszi be. A 12 288 B-os keret a
  „Review guidelines” rövidítésével (a teljes szöveg `docs/agent-szabalyok.md` azonos nevű fejezetében van), valamint két, a
  kezelt Codex-blokkal duplikált Alapelvek-sor (célzott munka, titok) elhagyásával fér.
- S2.2: a `gate:workflows` új `S2.2 E2E sehol` ellenőrzése az A13 (lépés / service) mellett a TELJES workflow-szöveget nézi
  (megjegyzések és `name:` sorok nélkül): böngészős teszteszköz, E2E-szkript, böngésző-gyorsítótár vagy szelet-tervező hivatkozása
  env-ben, `with:`-ben, mátrixban is FAIL.

## Kiegészítés 2 — független audit + tulajdonosi döntések (2026-12-02 este)

Forrás: `D:/tmp/gh-spec-audit/JELENTES.md` (független audit) és a tulajdonos 12-02-i űrlapja.

1. **Spec-frissítés:** `GITHUB_KOLTSEGVEDELEM_AGENT_SPEC.md` 2.1.0 (új R7.1: Copilot code review kérése TILOS) és
   `E2E_HELYI_FUTTATAS_MODELLHASZNALAT_SPEC.md` 1.1.0 a repó gyökerében; az R12 / S12 blokk a 2.1.0 / 1.1.0 szövegére cserélve
   (AGENTS.md + `.hermes.md`, 12 288 B-on belül: a Codex-protokoll mutatója a `docs/agent-szabalyok.md`-be került, két
   markdown-link sima útvonallá vált). `.github/copilot-instructions.md`: R7.1. Helyesbítés: a korábbi „a Copilot review a
   tulajdonos személyes beállítása” feltevés nem igazolt — a spec 2.1.0 szerint a review-kéréseket ügynökök indították
   (`review_requested` a #843 / #844 idővonalán is).
2. **PR-CI tovább szűkül (tulajdonosi döntés):** a CI-ben csak háromfázis-ellenőrzés + lint + típusellenőrzés + két
   bizonyíték-ellenőrző fut. Az egységteszt, a DB-integráció és a kapuk saját tesztjei CSAK helyben (gate:push); a kötelező
   „Unit Tests” checket az új `unit-evidence` job adja: `verify-evidence.mjs --check unit` — a PR-leírás `## Helyi kapu eredmény`
   szakaszában head_sha == PR fej, result PASS és a `unit` sor PASS. Mindig fut (mint a „Playwright E2E”). Main-push: ugyanez.
   A helyi lánc forrása ezentúl `scripts/qa/local-suite.json` (qa-tesztek, unit, integráció, a 6 kiegészítő E2E-konfig) — NEM a
   `ci.yml` (audit 9. pont: a G1G2-ág `ci-local.mjs` / `gate-e2e.mjs --extra` a ci.yml-ből olvasta őket; ezt a G1G2-nek a
   `local-suite.json`-ra kell átállítania, különben a kiegészítő konfigok csendben kimaradnak).
3. **Becslés (R8.2):** ~5–6 számlázott perc / futás (háromfázis 1 + lint/typecheck ~3 + 2 × 1) × ~200–250 futás / hó a G2.8 /
   G3.6 korlátokkal ≈ **1 000–1 500 perc / hó — tulajdonosi jóváhagyás 2026-12-02**. (A 12-01..02-i korlát nélküli
   futásszámmal ~25 000 perc / hó lenne.)
4. **auto-review.yml least privilege:** workflow-szinten `contents: read`, a jobon `pull-requests: write` + `issues: read` (a PR-komment
   a GITHUB_TOKEN-nel `pull-requests: write`-ot kér; az `issues: write` PR-en nem elég és nem is kell). Copilot nem szerepel.
5. **R7.1 kikényszerítés:** `gate:workflows` „R7.1 nincs Copilot-review” ellenőrzés (gh reviewer / `@copilot review` /
   `requested_reviewers` / `copilot_code_review` a workflow-kódban → FAIL); `scripts/qa/repo-rules.json` DENY-szabály a
   `gh … --reviewer|--add-reviewer copilot`, `@copilot review`, `requested_reviewers … copilot`, `requestReviews … copilot` parancsokra.
6. **Merge-sorrend (jóváhagyva):** G1/G2 PR → #843 → #844 → CI vissza. A #844 saját „## Helyi kapu eredmény” szakaszát a #843
   `gate:pr`-je írja a main-re rebase-elt ágon (kézzel írt evidence tilos, R9).
7. **Review-szálak (#844):** a teljes helyi E2E és a DB-integráció kötelezősége a bizonyítékon át: `verify-evidence` elutasítja
   az átmeneti módú szakaszt (csak a G2 `gate:full` E1-bizonyítéka számít), a „Unit Tests” `unit` + `integration` PASS-t kér.
   A ci-docs átnevezésnél a régi útvonalat is nézi; az A7 az `include`-ot felső becslésként számolja.
8. **Integráció a #846 (G1/G2, 207fd687) után (2026-12-03):** a mainen a `scripts/qa/ci-local.mjs` (`gate:full`) a háromfázis-job
   `node --test` sorait még a `ci.yml`-ből olvassa — a szűkített `ci.yml`-ben ilyen sor nincs, így a helyi G2 csendben kihagyná a
   kapuk saját tesztjeit (mért: `ci-local.test.mjs` „hooks” tű bukik a merge után). Javítás: a `three-phase` lépései a
   `local-suite.json` `qaTests` (soronként `node --test <glob>`) és `staticChecks` listájából épülnek; a ci.yml nem forrás.
   A kiegészítő E2E-konfigok forrása a mainen a `scripts/qa/e2e-local-configs.json` (`gate:e2e --extra`); a
   `local-suite.json` `e2eExtraConfigs` listája ezzel azonos kell legyen (őr-teszt, eltérés = bukás).
   Elfogadás: AMIKOR a `ci.yml` nem tartalmaz `node --test` sort, a `gate:full` terve akkor is minden `qaTests` mintát és
   `staticChecks` parancsot futtat; AMIKOR a két E2E-konfiglista eltér, a `local-suite.test.mjs` bukik.
