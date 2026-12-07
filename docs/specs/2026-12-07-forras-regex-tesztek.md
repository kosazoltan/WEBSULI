# S9 — Forrás-regex tesztek kiváltása + őr (FORRAS-REGEX-TESZTEK)

Forrás: LANC-ELAKADAS-GYOKEROK (#347) terv S9, hibaosztály K20 (g). Feladat-DB: LANC-ELAKADAS-GYOKEROK (+ új tétel
FORRAS-REGEX-TESZTEK).

## Mért probléma
- 12-06 18:45 a `pgtakaritas` lánc `gate:push`-a a teljes egységteszten bukott (24,4 perc gépidő): a
  `source/tests/e2e-mode.test.ts` 110–112. sora a `source/scripts/run-e2e-tests.ts` FORRÁSSZÖVEGÉT regexszel ellenőrizte
  (`assert.match(harness, /for \(const signal of \["SIGINT", "SIGTERM"\] as const\)/)`) — viselkedést megőrző átírásnál is bukik.
- Felmérés (12-07, heurisztika: a tesztfájl `readFileSync`-kel kódfájlt — `.ts/.tsx/.mjs/.js/.css/.sh/.yml` vagy
  `client/ server/ shared/ scripts/ src/` útvonal — olvas, és `assert.match` / `doesNotMatch` / `toMatch` van benne): 760
  tesztfájlból 222 ilyen (`source/tests` + `scripts/**`). A pontos szám az őr saját felismerése szerint a végrehajtási
  jegyzetben (alapvonal-lista).
- Ezek egy része tudatos szerkezeti őr (pl. `*-wiring-guard`, workflow-őrök), más része viselkedés helyett kódszöveget néz,
  és refaktornál hamisan bukik (pl. `home-cards-modern.test.ts`: a játékkártyák számát a TSX-forrás `className="game-card"`
  előfordulásaiból számolja).

## Döntés
1. **Viselkedés-tesztre átírás** (a mérten törő / megnevezett tesztek):
   - `e2e-mode.test.ts`: a harness jelkezelése kiemelve `source/scripts/e2e-signal-cleanup.ts`-be
     (`installSignalCleanup({ proc, signals, stopTree, getActive, cleanup, release, exit, log })`), a harness ezt hívja. A teszt
     hamis `process`-szel (EventEmitter) küld SIGTERM-et / SIGINT-et, és ellenőrzi: a futó gyerekfa leáll, UTÁNA a takarítás
     (konténer), a zár elengedése és a kilépés (130) fut, egyszer. (Windows-on a valódi SIGTERM nem futtat kezelőt — ezért
     injektált folyamat.)
   - `home-cards-modern.test.ts` első tesztje: a `HomePracticeGames` statikus renderelése (react-dom/server) — 7 `game-card`
     kártya, 3 nehézség-link, nincs `glass-card`. A CSS-érték- és admin-ágak forrásellenőrzése indokló kommenttel marad
     (CSS-értéket böngésző nélkül nem lehet viselkedésként mérni; az admin-ág hookokra épül).
2. **Őr:** `scripts/qa/forras-regex-or.mjs` — bukik, ha egy tesztfájl kódforrást olvas és regexet illeszt rá, KIVÉVE:
   (a) a fájlban `forras-regex-indok: <legalább 20 karakter indok>` komment van; vagy (b) a fájl az alapvonal-listán
   (`scripts/qa/forras-regex-alapvonal.json`, a mai állomány — csak csökkenhet: a listán lévő, már nem jelzett vagy törölt
   fájl is bukás, „vedd ki az alapvonalból”). Bekötés: `source/tests/forras-regex-guard.test.ts` (a `gate:stage` minden
   `*-guard.test.ts`-t futtat) + `gates.config.json` `preflightTests`.

## RED
- Őr-egységteszt fixture-fájlokkal: kódforrás + regex → jelzett; indokló komment → engedett; függvényt hívó teszt / JSON
  fixture → nem jelzett; alapvonalon → engedett; elavult alapvonal-sor → bukás.
- A valódi repón az őr ma 1+ találatot ad alapvonal nélkül (az `e2e-mode.test.ts` 110–112. sora köztük).
- `e2e-mode.test.ts` viselkedés-teszt: a `e2e-signal-cleanup` modul még nincs → bukik; hibainjektálás: a `SIGTERM` kivétele
  a jel-listából → a teszt bukik.

## Elfogadás
Az őr 0 új találattal fut a `gate:stage`-ben; a viselkedés-teszt bukik, ha a SIGTERM-takarítást kiveszik (mutáció);
az alapvonal csak csökkenhet. Kockázat: alacsony. Jóváhagyás: nem kell (nem CI/workflow/kapu-szemantika).
