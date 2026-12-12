# E2E-PR-ERINTETT-SPECEK — PR-on csak az érintett E2E-specek + smoke, teljes készlet éjjel és merge előtt

Tulajdonosi döntés: űrlap 2026-12-04 12:50 (kutatás S8, `D:/tmp/e2e-kutatas-1204.md`): „Igen: PR-on az érintett tesztek +
gyors alapkészlet (10–20 perc), a teljes készlet éjjel és merge előtt”. Feladat-DB: `E2E-PR-ERINTETT-SPECEK`.

## Háttér (mért)

- A lánc PR előtt `npm run gate:full`-t futtat (`scripts/qa/ci-local.mjs`), annak `e2e` jobja a teljes `gate:e2e`
  (`scripts/qa/gate-e2e.mjs`): 1241 teszt, 115 spec, falióra 5289–5377 s (push20 03d372f, 59a1720), + `e2e-kiegeszito` ~300 s.
- Tesztidő-összeg 6168 s; ebből a heavy csoport (1 worker, 5 rész) ~4760 s. Egy átlagos PR 1–5 spec területét érinti.
- S7.3: a FAIL/flaky szabály (flaky = FAIL, retries ≤ 1, 3× azonos bukás → HALT) semmilyen módban nem lazul.

## Cél

PR-kapu: az érintett specek + rögzített smoke (gyors alapkészlet) → 10–20 perc. A teljes készlet: merge előtt (G4.3, merge-one)
és éjjel a mainen. Bármilyen kétség (globális fájl, ismeretlen kiválasztási hiba) → TELJES készlet (biztonságos visszaesés).

## 1. szelet (ez a PR)

### 1a. Kiválasztó: `scripts/qa/e2e-erintett.mjs`

Bemenet: `git diff --name-only <base>...HEAD` (alap `origin/main`), kimenet JSON: `{ scope, reason, specs[], smoke[], why{}, uncovered[] }`.

Döntési sorrend (tiszta függvény `selectSpecs({ files, specFiles, readSpec, importGraph, terkep })`):
1. Üres lista → `teljes` (fail-closed: hibás diff nem lehet „0 teszt”).
2. Minden fájl dokumentum-út (`ci-docs-only.mjs` `isDocsPath`: `**.md`, `docs/**`, `memory/**`, `kanban/**`, …) → `nincs`
   (0 E2E). Ugyanez a szabály, ami a CI docs-only útját adja.
3. Bármely fájl illeszkedik a térkép `globalis` mintáira → `teljes`. Alaplista: `package.json` / lock (gyökér és source),
   `source/playwright*.config.ts`, vite/tsconfig/build-konfig, `source/migrations/**`, `source/shared/schema.ts`,
   `source/server/{db,auth,routes,app-routes,index,vite,storage}.ts`, `source/server/middleware/**`, `source/client/src/App.tsx`
   (router), `main.tsx`, `index.css`, `client/index.html`, `source/client/src/lib/queryClient*`, az E2E-futtató és a kiválasztó
   saját fájljai (`scripts/qa/gate-e2e.mjs`, `e2e-*.mjs|json`, `source/scripts/run-e2e-tests.ts`, `source/tests/e2e-karanten.json`),
   `.npmrc`, `render.yaml`, `vercel.json`.
4. Különben `erintett`: smoke ∪ az alábbi források uniója (minden spec mellé a `why` mező írja, miért került be):
   - **közvetlen**: a változott fájl maga egy `source/tests/**/*.spec.ts`;
   - **import-gráf** (`--only-changed`-szerű): a specek relatív / alias (`@shared/`, `@/`) importjainak tranzitív lezártja
     (statikus `import … from` / `import('…')` elemzés, a `source/` alatt); ha egy változott fájl benne van egy spec lezártjában,
     a spec érintett (teszt-helper, fixture, shared modul);
   - **térkép** (`scripts/qa/e2e-terkep.json` `szabalyok[]`: `minta` glob → `specek` glob-lista): karbantartott,
     könyvtár → spec megfeleltetés (pl. `source/client/src/tornado/**` → `tornado-*.spec.ts`);
   - **név / szöveg**: a változott fájl kulcsszavai (könyvtárnév, fájlnév kebab-alakja, PascalCase komponensnév) — a spec
     fájlnevében (≥ 4 karakteres kebab-kulcs) vagy a spec szövegében (komponensnév, `/route` hivatkozás) — `rg`-egyenértékű
     szövegkeresés node-ban (hordozható, unit-tesztelhető). Általános nevek (`index`, `utils`, `types`, `lib`, `components`, …)
     kizárva.
   - **lefedetlen**: alkalmazásfájl (`source/client|server|shared/**`), amelyre egyik forrás sem adott specet → `uncovered[]`
     lista (a kimenetben és a gate összefoglalójában), és a spec-készlet smoke marad. A térkép bővítésének jelzése; az
     éjjeli teljes futás fogja meg a kimaradt regressziót (S8: „a regresszió a mainen derül ki”).
   - nem dokumentum, nem alkalmazás (pl. `scripts/ops/**`, `.hermes/**`, unit `*.test.ts`) → csak smoke (vagy az import-gráf).

Smoke (`e2e-terkep.json` `smoke[]`, `{ fajl, cim? }` — `cim` regex a teszt címére, hiányában a teljes fájl; mért push20 idők):
`websuli.spec.ts` (főoldal, login-gomb, admin-gomb, 22 teszt, 46 s), `player-entry.spec.ts` (belépés, 10 s),
`home-layout.spec.ts` (főoldal, 5 s), `lesson-loading.spec.ts` (lecke-megnyitás, 21 s), `admin-oldalmenu.spec.ts` (admin, 2 s),
`games-lobby-mobile.spec.ts` / `^M8 /games → ` (minden játék indítása a kártyáról, 7 teszt, ~14 s). Összesen ~100 s tesztidő.

Becslés (`--becsles <e2e-results.json>`): spec-enkénti mért tesztidő-összeg a legutóbbi teljes PASS riportból (hiányában
`e2e-shard-weights.json` × tesztszám), normal / 4 worker + heavy / 1 worker + csoportonként ~60 s indítás (build + DB).

### 1b. `gate:e2e --erintett`

- Ugyanaz a zár (nehez + E2E-host zár), ugyanaz a karantén, Windows-kivétel, `--retries 1`, flaky = FAIL, HALT-számláló,
  számláló-ellenőrzés (a SZŰRT listára), összefoglaló, `traps-pending.md`.
- A teljes `--list` JSON-ból `keepTests` szűr a kiválasztott specekre (+ smoke-cím). Részszám: csoportonként a becsült idő
  alapján `ceil(becsült / 20 perc)`, legfeljebb a konfigurált részszám (a 30 perces kemény limit alatt marad).
- `scope=teljes` → a mai teljes út változatlanul. `scope=nincs` → nincs böngésző, exit 0, statisztika 0/0.
- Kimenet: `.gate/e2e-scope.json` (kiválasztás + okok), `.gate/e2e-stats.json` `scope` mezővel.

### 1c. Evidence és PR-szakasz

- `ci-local.mjs`: új kapcsoló `--e2e-erintett` → az `e2e` job `gate-e2e.mjs --erintett` hívással fut; a job `counts`-ába a
  `scope` (a `.gate/e2e-stats.json`-ból). Alap (kapcsoló nélkül) = teljes — a merge-one G4.3 hívása így változatlanul teljes.
- `gate-evidence.mjs`: az `e2e` check kap `e2eScope: 'erintett' | 'teljes' | 'nincs'` mezőt (a felső E1 kulcslista NEM változik,
  `validateEvidence` kulcsrendje marad); hiányzó scope = `teljes` (régi futás).
- `prSection`: `- e2e: P/T (flaky F, scope: erintett)` — a `verify-evidence.mjs` regexe (`e2e … P/T`) változatlanul olvassa.

### 1d. Tesztek (RED → GREEN)

`scripts/qa/e2e-erintett.test.mjs`: docs-only → 0; kliens-komponens → a hozzá tartozó specek + smoke; globális fájl → teljes;
változott spec → önmaga + smoke; helper import-gráfon át; üres lista → teljes; lefedetlen alkalmazásfájl → smoke + `uncovered`.
`gate-evidence.test.mjs`: `e2eScope` a checkben + PR-szakasz. `ci-local.test.mjs`: `--e2e-erintett` → `--erintett` a parancsban.

## 2. szelet (terv — NEM ez a PR; Hermes-agent bekötés a fő sessioné)

1. **Lánc (PR előtt):** a `lanc-general.sh` által generált lánc `npm run gate:full -- --no-fix --no-status --e2e-erintett` +
   `gate:evidence`-et futtasson. A gyors-előkapu (`--only hygiene,…,build`) változatlan. A `scope=teljes` esetén ugyanaz, mint ma.
2. **merge-one.sh (merge előtt, G4.3):** a merge-eredményen a TELJES készlet (`gate:full` kapcsoló nélkül) — a meglévő út; ellenőrzés:
   a G4 evidence `e2eScope` = `teljes`, különben a merge-one blokkol (`G4-E2E-SCOPE`). A `gate:merge` (pre-merge-gate) ugyanezt
   ellenőrzi az evidence-ben.
3. **Éjszakai cron (main, teljes):** Hermes no_agent cron (pl. 02:30), a fő checkout ff-pull után külön munkafán (`wt-uj.sh
   ejjeli-e2e main`-alapú leválasztott fej) `npm run gate:e2e` + `--extra`; eredmény `D:/tmp/ejjeli-e2e/<datum>.json`. FAIL vagy
   flaky → feladat-DB `FLAKE-<spec>-<datum>` tétel (prio 1) a summary első 30 sorával, és a következő nap első alügynöke kapja.
   Teljes PASS → a `e2e-shard-weights` / becslő riport frissítése (a kiválasztó becslése ebből dolgozik).
4. **Árnyékmérés (recall, S8 elfogadás):** 2 hétig az éjjeli teljes futás bukásait visszavetíteni az aznapi PR-ok kiválasztására
   (`e2e-erintett.mjs --base <PR alap> --json` a beolvadt PR-fejekre): elkapta-e volna a kiválasztott halmaz; cél ≥ 95%.
   A kimaradtakból térkép-szabály lesz (`e2e-terkep.json`).
5. `e2e-kiegeszito` (6 külön config, ~300 s): érintett-módban csak akkor fusson, ha a config `testMatch` speceit érinti a
   változás — mérés után, külön kis PR.

## Kockázat

- Kimaradt regresszió a PR-on: a merge előtti teljes kapu (G4.3) MINDEN merge-nél lefut — így a mainre nem kerülhet kimaradt
  bukás; az éjjeli futás a flaky-felderítést adja. A PR-kapu gyorsabb visszajelzés, nem a végső kapu.
- A térkép elavulhat: `uncovered[]` jelzés + árnyékmérés.

## Elfogadás (1. szelet)

- [ ] `node --test scripts/qa/*.test.mjs` zöld, köztük az új kiválasztó-tesztek.
- [ ] `gate:e2e --erintett` ugyanazzal a zárral / szabállyal; evidence `e2eScope`; PR-szakasz scope-pal.
- [ ] 5 ágas mérési táblázat (spec-szám, becsült idő) a végrehajtási jegyzetben.
