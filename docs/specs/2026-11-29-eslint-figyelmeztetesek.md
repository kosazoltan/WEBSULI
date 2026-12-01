# FELADAT#269 — ESLint-figyelmeztetések csökkentése (logger / szabály)

Feladat: `FELADAT#269` „[BL] 1163 eslint-figyelmeztetés — logger / szabály”.

## Kiinduló mérés (2026-11-29, `cd source && npx eslint . -f json`, main `0c769cb7`)

A régi „1163” szám elavult: a szerver és a kliens (`client/src`, `server`) már 0 figyelmeztetéssel lintel (`npm run lint`
`--max-warnings 0`). A teljes `source/` fán mért állapot:

- **280 figyelmeztetés**, 132 hiba, 1828 fájl.
- Szabályonként: `no-console` 173, `@typescript-eslint/no-explicit-any` 57, `prefer-const` 16,
  `@typescript-eslint/no-unused-vars` 13, `@typescript-eslint/ban-ts-comment` 9, `no-useless-assignment` 5,
  `no-useless-escape` 4, `@typescript-eslint/no-require-imports` 2, `preserve-caught-error` 1.
- A `no-console` 173-ból 158 a `scripts/**` CLI-szkriptekben és a `tests/**` tesztekben, 15 a
  `client/public/service-worker.js`-ben; a szerverben 0.
- Hibák: `no-undef` 126 — kizárólag sima JS (`.js` / `.mjs`) fájlokban, ahol az ESLint nem ismeri a futtatókörnyezet
  globálisait (`process`, `console`, `URL`, `Buffer`; a service workerben `self`, `caches`, `clients`, `fetch`; a
  böngészőbe injektált mérőkódban `window`, `document`, `performance`).

## Döntések

1. **`no-console` ki a `scripts/**` és `tests/**` alatt (szabály-konfiguráció, nem tömeges átírás).** Indok: ezek
   parancssori eszközök és tesztek, amelyeknek a konzolkimenet a *terméke* (táblázat, mérési eredmény, diagnosztika). A
   projekt-logger (`server/lib/logger.ts`) a szerver futásidejű naplózására való; CLI-kimenetre cserélve megváltozna a
   kimenet formája (viselkedésváltozás), és a szkriptek a szerver-modult húznák be. A szabály a `server/**` és a
   `client/src/**` alatt változatlanul `warn` (ott a CI 0 figyelmeztetést enged), ezt őrteszt rögzíti.
2. **Futtatókörnyezeti globálisok a sima JS-fájlokra (`no-undef` hamis riasztás).** A Node-os `.js`/`.mjs` szkriptek Node-,
   a `client/public/service-worker.js` service-worker-, a `scripts/perf/measure-game-frames.mjs` (a lapba injektált kódot is
   tartalmaz) Node- és böngésző-globálisokat kap. Csak konfiguráció; a `globals` csomag nincs a függőségek között, ezért a
   lista a konfigurációban szerepel (új függőség nélkül). A TypeScript-fájlokra a `no-undef` amúgy is ki van kapcsolva.
3. **Mechanikus, viselkedés-semleges javítások** a maradék figyelmeztetésekre a `scripts/**` és `tests/**` alatt:
   `prefer-const` (`let` → `const`, ahol nincs újra-értékadás), `no-unused-vars` (nem használt import / változó törlése vagy
   `_` előtag), `no-useless-escape` (fölösleges `\` törlése reguláris kifejezésben / sztringben, a jelentés azonos),
   `no-useless-assignment`. A vegyes destrukturálásra (`let { s, t } = …`, ahol csak az egyik kap új értéket) a
   `prefer-const` `destructuring: 'all'` beállítást kapja: a `const` ott csak a kód szétbontásával érhető el, ami nem
   mechanikus. A `no-explicit-any` maradékot nem írjuk át tömegesen (típusmunka, nem mechanikus).
4. **Kizárt fájlok** (más ügynökök dolgoznak rajtuk): `source/server/lesson-clips*.ts`, `source/shared/lesson-clip.ts`,
   `source/shared/clip-style.ts`, `source/server/studio/**`, az eredmény-e-mail kódja, `scripts/qa/gates/**` — és
   óvatosságból a `lesson-clip` nevű tesztek is. Alkalmazáskódot (`server`, `shared`, `client/src`) a PR nem érint.

## Cél és elfogadás

- [x] A figyelmeztetések száma legalább −50% (280 → ≤ 140), szabályonkénti utána-mérés ebben a fájlban.
- [ ] `npm run lint` (client/src + server, max-warnings 0) zöld; `tsc` és `check:test` zöld; teljes unit-tesztkészlet zöld.
- [x] Őrteszt: a `server/**` alatt a `no-console` `warn` marad.
- [ ] Előtte/utána szám a feladat-DB-ben (`FELADAT#269`).

## Utána mérés (2026-11-29, ugyanazzal a paranccsal, a PR ágán)

- **97 figyelmeztetés** (280 → 97, **−65,4%**), **5 hiba** (132 → 5).
- Szabályonként: `no-explicit-any` 57 (változatlan), `no-console` 15 (csak `client/public/service-worker.js`),
  `ban-ts-comment` 9, `no-useless-escape` 4 (`shared/single-choice-check.ts`), `no-unused-vars` 4, `prefer-const` 3,
  `no-require-imports` 2 (`tailwind.config.ts`), `no-useless-assignment` 2, `preserve-caught-error` 1.
- Forrásonként a csökkenés: `no-console` ki a CLI/teszt-fájlokra −158; globálisok −126 hiba; 7 fölöslegessé vált
  `eslint-disable no-console` direktíva törölve; `prefer-const` `destructuring: 'all'` −12 (vegyes `let { s, t }`);
  kézi mechanikus javítás 12 helyen (nem használt import / változó / paraméter, `let` → `const`, fölösleges értékadás).
- Maradék szándékosan nem javítva:
  - `client/public/service-worker.js` (15 `no-console`, 1 `prefer-const`): a fájl bármely bájtjának változása minden
    látogatónál új service-worker-telepítést indít — nem viselkedés-semleges.
  - `shared/single-choice-check.ts`, `tailwind.config.ts`: alkalmazáskód / build-konfiguráció, külön szeletben.
  - `tests/variety-gate.test.ts` (Studio — más ügynök dolgozik rajta), `tests/advent-s5.test.ts` (eredmény-e-mail kód
    tesztje — kizárva).
  - `no-explicit-any` (57, főleg `tests/rt-gateway.test.ts`): valódi típusmunka, nem mechanikus csere.
  - `tests/lesson-variety-paths.test.ts`, `tests/player-account-db.integration.ts` `no-useless-assignment`: a változót egy
    visszahívás / `try` írja, a kezdőérték eltávolítása a hibaágon megváltoztatná az olvasott értéket.
- A hibák maradéka (5): 2 `no-irregular-whitespace` és 1 `no-control-regex` a `shared/` alatt (alkalmazáskód), 1
  `no-control-regex` tesztben (szándékos `\x00`-minta), 1 elemzési hiba a generált `migrations/schema.ts`-ben.
