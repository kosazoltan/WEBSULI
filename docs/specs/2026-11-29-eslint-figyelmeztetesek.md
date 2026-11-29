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
   `no-useless-assignment`. A `no-explicit-any` maradékot nem írjuk át tömegesen (típusmunka, nem mechanikus).
4. **Kizárt fájlok** (más ügynökök dolgoznak rajtuk): `source/server/lesson-clips*.ts`, `source/shared/lesson-clip.ts`,
   `source/shared/clip-style.ts`, `source/server/studio/**`, az eredmény-e-mail kódja, `scripts/qa/gates/**` — és
   óvatosságból a `lesson-clip` nevű tesztek is. Alkalmazáskódot (`server`, `shared`, `client/src`) a PR nem érint.

## Cél és elfogadás

- [ ] A figyelmeztetések száma legalább −50% (280 → ≤ 140), szabályonkénti utána-mérés ebben a fájlban.
- [ ] `npm run lint` (client/src + server, max-warnings 0) zöld; `tsc` és `check:test` zöld; teljes unit-tesztkészlet zöld.
- [ ] Őrteszt: a `server/**` alatt a `no-console` `warn` marad.
- [ ] Előtte/utána szám a feladat-DB-ben (`FELADAT#269`).

## Utána mérés

(a végrehajtás után kitöltve)
