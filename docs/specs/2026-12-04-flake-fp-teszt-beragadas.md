# FLAKE-FP-HANG — a fingerprint-load-options teszt időnkénti végtelen beragadása

Feladat-DB: FLAKE-FP-HANG. Ág: `fix/fp-teszt-beragadas`. Előzmény: `docs/specs/2026-11-29-fp-telemetria-ki.md` (F1/F2).

## Tünet (mért)

- 12-04, fix/e2e-repo-zar lánc `gate:full` unit-tests jobja 10:36 → 13:45 állt; a gyerek
  `node … --import tsx tests\fingerprint-load-options.test.ts` sosem lépett ki (kézzel leölve).
- Korábbi futás: `D:/tmp/ci-local/f9ea9a8d…/unit-tests.log` 1463. sor:
  `✖ tests\fingerprint-load-options.test.ts (1827840.8125ms)`.

## Gyökérok

Az F2 teszt a telepített `@fingerprintjs/fingerprintjs` 5.0.1 `load()`-ját hívja `globalThis.window = {}` mellett. A `load()`:

1. szinkronban `monitor()` (ezt méri a teszt),
2. `await prepareForSources(50)` → `window.requestIdleCallback` nincs → `setTimeout(50)`,
3. utána `loadBuiltinSources` → `mapWithBreaks(sources, …, 16)`: ha két forrás közt `Date.now()` ≥ 16 ms-ot lép, a
   `releaseEventLoop()` egy **új `MessageChannel`-t** nyit és `port1.onmessage`-et állít be. Node-ban az `onmessage`-es port
   **ref-elt erőforrás**, és a könyvtár sosem zárja be → az eseményhurok soha nem ürül ki, a tesztfájl gyerekfolyamata örökre fut
   (CPU nélkül).

A 2–3. lépés a teszt `finally`-ja (környezet-visszaállítás) UTÁN fut. Terheletlen gépen a források DOM nélkül azonnal hibával
térnek vissza (< 16 ms) → 0 csatorna, kilép; terhelt gépen (gate:full, párhuzamos E2E) egy forrás / GC-szünet ≥ 16 ms →
beragadás. Ezért „csak néha”.

Mért bizonyíték (diagnosztikai szkript, `Date.now` 20 ms-os lépéssel = terhelés-modell): 82 `MessageChannel`, aktív erőforrás:
`MessagePort` ×N, a folyamat 8 s-os külső timeoutig sem lép ki (rc=124); `Date.now` stub nélkül 0 csatorna, kilépés ~60 ms.
Reprodukálási arány a valódi tesztfájlon: lásd a végrehajtási jegyzetet.

## Javítás (terv)

A kém-környezet `window`-ja kapjon `requestIdleCallback`-et, amely a visszahívást **eltárolja, de sosem hívja meg**. Így a
`load()` a szinkron `monitor()` után a `prepareForSources`-nál parkol: nincs időzítő, nincs forrás-betöltés, nincs
`MessageChannel`; a függő promise-t nem tartja életben semmi, a fájl determinisztikusan kilép.

Új F3 teszt (regresszió-őr, terhelésfüggetlen): a két `load()`-hívás szinkron része után az aktív erőforrások közt nincs új
`Timeout` / `MessagePort`, és a `requestIdleCallback` pontosan kétszer parkolt. A régi környezetben (`window = {}`) a
`setTimeout(50)` azonnal megjelenik → F3 piros.

F1/F2 állításai változatlanok (FP_LOAD_OPTIONS-szal nincs monitoring-kérés, alapértelmezéssel van). Timeout / skip / retry nincs.

## Elfogadás

- A fájl ≥ 200× egymás után zöld és mindig kilép (mért idők), terhelés mellett is.
- A teljes unit-suite egyszer zöld (`nehez.sh`), `npm run check:test` zöld, `git diff --check` tiszta, preflight zöld.
