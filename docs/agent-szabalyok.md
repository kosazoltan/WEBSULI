# WEBSULI — ügynöki szabályok részletei

Az `AGENTS.md` innen hivatkozik (kontextus-diéta, `docs/specs/2026-11-28-kontextus-dieta.md`). A szöveg a 2026-11-28-i
`AGENTS.md` szó szerinti kivonata; hatályos szabály, csak nem töltődik be minden munkamenetben. Módosításkor az `AGENTS.md`
rövid szabálysorát is igazítsd.

## Alapelvek

- Tananyaggyártás vagy -javítás előtt olvasd el a `docs/lesson-improvement.md` folyamatot. Az évfolyamot a program a forrásból állapítja meg. A javításnál forrásellenőrzés, mentés, séma/fedettség, valódi böngészős próba és alkalmazás utáni visszaolvasás szükséges.

- A felhasználó konkrét feladatából és az érintett forrásfájlokból indulj ki.
- **ChatGPT/Codex programozási protokoll:** [`docs/agent-szabalyok-codex-protokoll.md`](agent-szabalyok-codex-protokoll.md).
- **Felejthető lépés = szkript** (`~/.claude/CLAUDE.md`); az `AGENTS.md` méretkorlátjának őre: `source/tests/context-diet-guard.test.ts`.
- **GH-COST-GUARD v2** (`GITHUB_KOLTSEGVEDELEM_AGENT_SPEC.md`, az `AGENTS.md` beágyazott blokkja): minden teszt, E2E is, helyben; a CI
  csak olcsó megerősítés (`.github/workflows/`, audit: `npm run gate:workflows`, `docs/specs/2026-12-02-gh-cost-guard-ci.md`).
- Kód, teszt, build és célzott ellenőrzés előnyt élvez a széles audittal szemben.
- **Háromfázisú munka kötelező** (tulajdonosi utasítás 2026-09-09): először terv (`docs/specs/`), utána mesterséges intelligencia számára olvasható végrehajtási utasítás (`*-vegrehajtas.md`), majd a javítás / módosítás / bővítés. A 1–2. fázis átugrása tilos. Ha a tulajdonos már kérte a munkát, a 2. fázis után azonnal a 3. következik — ne várj második „mehet” üzenetre. Részletek: `docs/agent-haromfazisu-munka.md`.
- Titkot (API-kulcs, jelszó, token) soha ne írj chatbe, kódba vagy commitba —
  csak környezeti változó / secret-store hivatkozást használj.

## Review guidelines (AI-reviewerek: Codex, Copilot, Vercel Agent)
Tulajdonosi kérés 2026-10-18 (`docs/specs/2026-10-18-atfogo-review.md`): a review ne csak a legutóbbi push diffjét nézze.
- **Kör:** a TELJES PR és a diff által érintett programrészek (hívók, hívottak, közös adatszerkezetek).
- **Szeletes funkciónál** (a PR leírásában „S1–Sn”): a funkció terve (`docs/specs/…`) és a már összevont szeletek is — a
  folyamatot végponttól végpontig vizsgáld.
- **Kötelező szempontok:**
  - adatszerződés a lépések között (mezőnevek, formátumok, típusok);
  - biztonság és adatvédelem: token / titok / személyes adat URL-ben, naplóban, linkben; CSRF / origin; mellékhatás GET-en;
  - regresszió a meglévő folyamatokban: névtelen látogató, bejelentkezett felhasználó, régi anyag, Stúdió-lecke;
  - időzóna és dátumhatár (Europe/Budapest);
  - migráció ↔ Drizzle-séma;
  - indítás / cron / leállítás és e2e-mód.
- **Evidencia:** finding csak fájl:sor hivatkozással és konkrét hibaforgatókönyvvel.
- **Szeletes funkció zárása:** az utolsó szelet összevonása ELŐTT az egész funkció átfogó reviewja kötelező; az eredménye
  PR-kommentként kerül be.
- A kezelt `agentic-qa-kit` blokkon KÍVÜL áll (review #306), hogy egy kitfrissítés ne írja felül.
- A Sourcery nem ezt a szakaszt követi: a saját szabályai a Sourcery „Review Settings” felületén állíthatók (tulajdonosi teendő),
  ezért az átfogó review teljesítőjének nem számít.


## Háromfázisú munka (kötelező, tulajdonosi utasítás 2026-09-09)

A repo-ban rögzített sorrend: **terv → AI-olvasható végrehajtási utasítás → kód**.
A teljes szabály: `docs/agent-haromfazisu-munka.md`. A Cursor-szabály: `.cursor/rules/haromfazisu-munka.mdc`.

Ez szigorítja a fenti „Terv-először” és spec-kötelezettség blokkot: a terv mellett külön, ügynöknek szóló végrehajtási fájl is kell, mielőtt a kódolás elindul.

## Befejezési mandátum (kötelező, tulajdonosi utasítás 2026-11-01)

Spec, végrehajtási utasítás, javítás, fejlesztés vagy implementáció **félbehagyása tilos**.

- Megkezdett spec / `*-vegrehajtas.md` csak teljesen kidolgozva számít késznek; félig
  elkészített spec leadása eljárási hiba.
- Minden kiadott feladatot a teljes elkészültéig kell vinni: a javítás / módosítás /
  bővítés / implementáció nem állhat meg menet közben.
- **Minden session végén kötelező a teljességellenőrzés**: a beadott kérések tételes
  összevetése az elkészült munkával, és addig kell javítani / fejleszteni, amíg az
  összes kérés nem teljesült.
- Ami objektív blokkoló miatt nem készült el, azt NOT DONE + ok + kockázat jelöléssel
  kell jelenteni (ld. Evidence-before-completion) — de a cél a befejezés, nem a jelentés.
- **Session eleji söprés (2026-11-03):** `git status --short` + kanban `list`. Untracked spec /
  `-vegrehajtas.md` vagy `review`-ban ragadt jegy félbehagyott munka gyanúja: a saját
  végrehajtási utasítása szerint be kell fejezni.
- **Önfejlesztési hurok (tulajdonosi utasítás 2026-11-03):** minden hibából, tévedésből, rossz
  döntésből ugyanabban a körben csapda-bejegyzés lesz a [`docs/agent-csapdak.md`](agent-csapdak.md)
  katalógusban, és ha kell, javul a skill / runbook / kanban-leírás / memória. Várakozás (háttérfolyamat,
  CI, alügynök) alatt ez a kitöltő munka — passzív várakozás helyett.
  **Megerősítés (tulajdonosi utasítás, 2026-12-28, kötelező):** ugyanaz a hiba kétszer nem fordulhat elő. Munka előtt a feladathoz illő
  csapdákat el kell olvasni; minden hiba még ugyanabban a körben bekerül a csapdaindexbe, a `.hermes/projekt/TRAP.md` végére és egy
  `kanban/experience.d/` kártyára. Ha egy hiba megismétlődik, a leírt szabály kevés volt: kapu, teszt vagy kód akadályozza meg.
  **Kiegészítés (tulajdonosi utasítás, 2026-12-29, kötelező):** az ismert hibát már a feladat INDÍTÁSAKOR ki kell zárni, nem utólag javítani.
  A keresés Claude Code-ban önműködő (`scripts/qa/hooks/trap-search.mjs`): a feladat szövegére, fájl szerkesztése előtt és hibánál a hasonló
  csapda, tömörítés után a szabály és a be nem írt hibák jelennek meg; be nem írt hibával a munka nem fejezhető be szó nélkül. Más ügynök a
  terv előtt és hibánál ezt futtatja: `node scripts/qa/hooks/trap-search.mjs --feladat "a feladat és a fájlok neve"`.
- **Érintett tesztek a kapu előtt (C-110):** `node scripts/qa/touched-tests.mjs <alap>` – a módosult, az importáló és a forrást olvasó teszteket futtatja, perceken belül.
- **Windows fejlesztés: kizárólag x64.** A `source/` mappában gépenként `npm.cmd ci`; a `node_modules` másolása tilos. Gyanús natív hibánál `npm run doctor:arch`. A CI `native-arch` jobja x64-en ténylegesen betölti a natív kötéseket, tesztel és buildel.

A mandátum a háromfázisú rend mindhárom fázisára és a kanban-jegyekre is vonatkozik
(`docs/agent-haromfazisu-munka.md`, `docs/kanban.md`). A kezelt `agentic-qa-kit`
blokkon KÍVÜL áll, hogy egy kitfrissítés ne írja felül.

## Minőségkapuk (kötelező, tulajdonosi utasítás 2026-11-17)

> „Először is bármilyen kibocsátás előtt végig futtasd a saját lint kaput. Másrészt pedig minden fejlesztés után automatikusan egy
> független alügynök ellenőrizze az elkészült fejlesztést, hogy ne utólag derüljenek ki a hibák.” — a tulajdonos, 2026-11-17

1. **Lint kapu minden kibocsátás előtt** (commit-sorozat lezárása, push, PR, merge, telepítés): `npm run gate:lint`.
2. **Szakasz-kapu minden fejlesztési szakasz után:** `npm run gate:stage` (lint gyors mód + a változott fájlok egységtesztjei + minden
   őr-teszt). Csak zöld után lehet továbblépni; előbb a helyi hibát kell javítani.
3. **Független ellenőr = helyi GPU-ellenőr** (tulajdonosi döntés 2026-11-23, `docs/specs/2026-11-23-vak-kor-kivezetes.md`): a PR
   megnyitása ELŐTT és minden javító push után `node scripts/qa/gates/local-review.mjs` (2026-12-04 óta OpenRouter `deepseek/deepseek-v4.1-flash`,
   angol megbízás; a GPU szabad az E2E-nek — helyi Gemma csak `--provider ollama`) rögzíti az ítéletet. A felhős „vak kör” (friss alügynök minden fejre, újra-vak körök) **kivezetve**; felhős második
   vélemény csak a script által kockázatosnak jelölt fájloknál, egyszer / PR, ajánlásként. A `high` leletet a kódból ellenőrizd.
4. **A kapuk sorrendje:** `gate:stage` (szakaszonként) → `gate:push` → `local-review.mjs` →
   `gate:pr -- --body-file <leírás.md>` → push + PR → zöld CI → közvetlenül a merge előtt `gate:merge -- <PR>`. A `git push`,
   `gh pr create` és `gh pr merge` előtt a `check-quality-gates` hook a zöld bizonyítékot ellenőrzi.
5. **A kapu megkerülése tilos**, vészkijárat nincs; ha a kapu hibás, a kaput kell javítani (teszttel).
6. **API-költség elve:** előbb az olcsó helyi ellenőrzés; a független ellenőr (és a CI) csak zöld helyi kapuk után indul — ne a
   drága kör fogja meg az olcsó hibát.

A külső (Gemini) „második vélemény” KIKAPCSOLVA (tulajdonosi döntés 2026-12-02, FELADAT#273): `gates.config.json`
`externalReview: false` — a kapuk nem futtatják és nem mutatják, az `external-review.mjs` nem hív fizetős API-t. Ne futtasd, ne
ajánld; visszakapcsolni csak új tulajdonosi döntéssel lehet.

Skillek (`.agents/skills/` forrás, `.claude/skills/` tükör): `websuli-lint-ellenor`, `websuli-fejlesztesi-ellenor`,
`websuli-push-elotti-kapu`, `websuli-pr-elotti-kapu`, `websuli-merge-elotti-kapu`. Runbook: [`docs/minosegkapuk.md`](minosegkapuk.md).
A kezelt `agentic-qa-kit` blokkon KÍVÜL áll, hogy egy kitfrissítés ne írja felül.

## Verifikáció

A változáshoz illő legkisebb ellenőrzési kört futtasd: célzott teszt/lint/typecheck
kódváltozásnál; teljes suite csak PR-kész állapotnál. Ha egy ellenőrzés elbukik,
javítsd az okot, vagy jelentsd a pontos blokkolót — ugyanazt a bukó parancsot
változatlan bemenettel újrafuttatni tilos.

### Élő próba deploy után (automatikus, 2026-11-29)

A lánc a merge után magától futtatja a Hermes-agent `scripts/websuli-lanc/elo-proba.sh <merge-SHA>`-t: élő deploy = commit,
health/revision, rt-állapot, lecke + kisfilm + média, pdf.js worker, Render-napló determinisztikus szabályokkal; bukásnál
automatikus rollback az előző élő deployra, ismeretlen hibasornál GYANUS (rollback nélkül, a lánc megáll). Kézi élő
ellenőrzés helyett ezt használd. Opcionális PR-onkénti próba: `docs/specs/<slug>-elo-proba.txt`, soronként
`URL|várt részszöveg` (a `/`-rel kezdődő az API-hoszthoz) vagy `LOG|regex|N` (N percen belül megjelenik a naplóban).
Részletek: `docs/specs/2026-11-29-elo-proba.md`.

### Böngészős (E2E) teszt-skillek (tulajdonosi utasítás 2026-12-03)

E2E-teszt írásakor, flaky-teszt diagnózisakor és helyi `gate:e2e`-hiba kivizsgálásakor töltsd be a repóba másolt
skilleket: `.hermes/skills/e2e-testing-patterns/SKILL.md` (+ `references/details.md`) és `.hermes/skills/playwright/SKILL.md`.
A repó E2E-futtatása mindig a harnessen át megy (`cd source && npm run test:e2e -- <spec>`; zár, teszt-DB, konfig). A
hivatalos `mcr.microsoft.com/playwright:v1.57.0-noble` Docker-kép CSAK önálló böngészős diagnózisra való (playwright-cli,
egyedi spec a képen belül) — a harness a teszt-DB-hez Docker-démont kér, ezért a képen belül nem fut. A playwright skill
„CLI, nem tesztspec” alapelve az ad-hoc böngészőzésre vonatkozik: helyi `gate:e2e`-hiba diagnózisánál a meglévő spec
futtatása (harnessen át) megengedett és elvárt. A tesztgyengítés tilalma (E2E-spec S7.3) változatlan.

### E2E-karantén (tulajdonosi döntés 2026-12-01)

A PR-hoz nem kapcsolódó, mérten instabil e2e-teszt a `source/tests/e2e-karanten.json` listára kerülhet: a CI hat szelete
kihagyja (nem buktatja a kötelező „Playwright E2E”-t), de az `E2E rész (kiegeszito)` nem blokkoló lépése lefuttatja, és a job
összesítőjében + `::warning::` annotációban látszik. Felvétel csak ha: (1) a PR nem érinti a teszt területét; (2) legalább 2
különböző, egymástól független CI-futásban VÉGLEGESEN bukott (minden újrapróba piros — a csak `flaky` teszt nem blokkol, nem
karanténjelölt); (3) van nyitott feladat-DB tétele (a javításé); (4) `lejarat` ≤ felvétel + 30 nap. A javítás PR-ja ugyanabban
a PR-ban törli a bejegyzést. Lejárt bejegyzésre a CI figyelmeztet; hosszabbítás csak új bizonyítékkal + feladat-DB eseménnyel.
Őr: `scripts/qa/e2e-quarantine.test.mjs` (séma + a tétel létezik, nem lezárt). Részletek: `docs/specs/2026-12-01-e2e-karanten.md`.

## Git

- Feature branch → PR → zöld CI → merge; közbenső commitok lokálisak.
- Push/merge csak akkor, ha a feladat kifejezetten kéri.

## Zárás

A záró jelentés tartalmazza: módosított fájlok, futtatott ellenőrzések (pass/fail),
fennmaradó kockázatok.

## Aktív munkafázis-követés (kötelező, tulajdonosi utasítás 2026-09-05)

Alügynökök, háttérparancsok, python-szkriptek, CI-futások, deployok vagy bármely
kiadott munkafázis futása alatt PASSZÍV VÁRAKOZÁS TILOS. Az orkesztrátor
kötelessége aktívan és proaktívan ellenőrizni a folyamatokat, mert az autonóm
kész-jelzések általában NEM érkeznek meg:

- Háttérfolyamatra `process(action="wait", timeout=...)` vagy rendszeres
  `poll` — soha nem "majd szól magától".
- CI/deploy állapotra ütemezett újralekérdezés (`gh run list/watch`, curl
  próba), a leghosszabb várható futásidőhöz igazított, tokentakarékos
  időközökkel (nem másodpercenként, de nem is órákra magára hagyva).
- Alügynök (delegate/subagent) munkája alatt a transcript/részeredmény
  időszakos ellenőrzése; eltérülésnél azonnali steer.
- Elakadni, megállni, a munkát "várakozásra" hivatkozva felfüggeszteni tilos:
  amíg VAN futtatható következő lépés, azt kell csinálni, és a várakozási
  időt párhuzamos érdemi munkával kitölteni.

## Folytonos működés (tulajdonosi törvény 2026-11-29)

Cél: felejtés, lustaság, hallucináció és lost-in-the-middle nélküli folyamatos fejlesztés. Teljes eljárás: Hermes-skill `folytonos-mukodes`.

- **Utasítás-inbox:** a `folytonossag` Hermes-plugin minden valódi tulajdonosi üzenetet rögzít (`%LOCALAPPDATA%/hermes/projekt-tudas/utasitas-inbox.db`), és minden fordulóba beírja a triázsolatlanokat. A válasz előtt mindet feladathoz kell kötni (`inbox.py triage ID --feladat KÓD`; hiányzó feladat: `feladat.py uj`) vagy indokkal jelölni (`--nem-feladat`).
- **Egyetlen backlog:** a feladat-DB (`scripts/kovetelmeny/feladat.py`); tulajdonosi utasítás-napló: `memoria.py utasitas`.
- **Bizonyíték:** `kesz` / `elesitve` csak `--bizonyitek`-kal (PR + merge SHA, teszteredmény, élő lekérdezés vagy Playwright). Élő állapotról csak friss lekérdezés után lehet állítani.
- **Dizájn-kérés** (kinézet, esztétika) mindig saját feladat vizuális elfogadási feltételekkel és előtte/utána képernyőképpel; funkcionális PR nem zárhatja le (csapda: ADMIN-DIZAJN, 2026-11-29).
- **Napi őr** (Hermes cron, LLM nélkül, `inbox.py orszem`): triázsolatlan utasítás, feladat nélküli utasítás, >3 napja álló feladat, élőben nem ellenőrzött élesítés, bizonyíték nélküli lezárás.
- **Session-váltás (relé, blueprint §6.11):** nagy, lezárt szakasz (lint, merge, push, deploy) után vagy tulajdonosi kérésre
  `bash scripts/hermes/session-relay.sh <jegyzet.md>` → higiénia → handoff + `--check` → ÚJ, a Desktopban LÁTHATÓ session
  (gateway `session.create` + `prompt.submit`, cwd = repó; cron-session TILOS, mert a Desktop nem mutatja) → minden korábban
  indult WEBSULI-session archiválva (`scripts/hermes/session-archive.sh`). A régi session ezután csak záró jelentést ír.
  A relét a munkát végző session MAGA futtatja a záró hurok után (nem cron). Autonóm folytatás: script-only cron (10 perc)
  `scripts/hermes/folytat-cron.sh --idle-min 20` → `folytat.mjs` a relé `aktiv-session.txt`-jében álló sessiont tétlenség
  után `[FOLYTAT]` üzenettel folytattatja; tulajdonosra váró forduló végén `[VÁR-TULAJDONOSRA]`, kész handoff végén
  `[MUNKA-KÉSZ]` (ezeknél nincs nudge). Próba mellékhatás nélkül: `session-relay.sh <jegyzet> --dry-run`.
