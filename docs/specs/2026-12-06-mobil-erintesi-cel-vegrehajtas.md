# MOBIL-ERINTESI-CEL — végrehajtás

Terv: docs/specs/2026-12-06-mobil-erintesi-cel.md

## Lépések

1. RED: `source/tests/touch-target.test.ts` (a CSS-szabály és az osztály még nincs → bukik) és
   `source/tests/mobile-touch-targets.spec.ts` (mobil E2E: a chipek 33×24, a megosztás-gomb név nélküli → bukik).
2. Kód: `index.css` `.touch-target` (mobil média-lekérdezés) + a vezérlők osztálya, megosztás-gomb `aria-label`.
3. Ellenőrzés: célzott unit, `npm run check`, `npm run check:test` (nehez.sh), eslint a változott fájlokra,
   `git diff --check`, preflight. Az E2E-t a lánc kapuja futtatja.

## Jegyzet

- Élő mérés (0 USD, csak olvasás): `D:/tmp/mobil-ut/leletek.md` K2, `D:/tmp/mobil-ut/2026-12-06/g*-360.json`.

## Mérés / ellenőrzés (2026-12-06)

- RED: `node --import tsx --test tests/touch-target.test.ts` → 0 pass, 4 fail (nincs CSS-szabály, nincs osztály).
- GREEN: ugyanez + `pdf-view-header.test.ts` + `animate-try-kinds.test.ts` → 11 pass, 0 fail.
- A `LikeButton` node-ban nem renderelhető (`queryClient.ts` `import.meta.env`-et olvas) → forrásőr a két állapotra.
- preflight (`--body-file D:/tmp/mobilerintes-body.tpl`) → ZÖLD (benne `npm run check` és `npm run check:test` PASS).
- eslint a 7 új/változott fájlra → tiszta; `git diff --check` → tiszta.
- A meglévő e2e-k boundingBox-állításai (home-views, home-layout, gimi-track-home, preview-navigation, websuli) nem
  korlátozzák a mobil méretet; képernyőkép-összevetéses spec nincs.
- E2E (`mobile-touch-targets.spec.ts`) helyben nem futott (ebben a körben a helyi E2E tilos) — a lánc kapuja futtatja.

## gate:full E2E-bukás elemzése (2026-12-07)

- Lelet: a `gate:full` (HEAD 93684b18) egyetlen bukója `lesson-word-grid.spec.ts` › „review #616: 360 px-en …” —
  **`Test timeout of 30000ms exceeded`** (42,3 s, retry 44,8 s, 4 worker, terhelt gép), nem elrendezési állítás bukott.
- A `.touch-target` osztály egyetlen szórács-elemen sincs (`rg touch-target source/client/src`: a szókereső és a
  keresztrejtvény cellái / mezői nem kapták meg); a teszt csak `wordSearch` + `crossword` blokkot csatol, `fillBlank`-ot nem.
- Célzott futás (NEHEZ_KIZAR=1 nehez.sh, `--retries=0`):
  - HEAD, teljes spec-fájl: 3/3 zöld, a 360 px-es teszt 8,7 s.
  - A/B, `-g 360 --repeat-each=3` (3 párhuzamos példány): HEAD 12,8 / 12,8 / 13,0 s ↔ a javító commit (4255f8dd)
    visszavonásával 12,8 / 12,9 / 13,8 s — azonos; mindkét oldalon minden cella a blokkon belül, átfedés nélkül.
  - `mobile-touch-targets.spec.ts` (HEAD): 3/3 zöld (otthon 360 px, leckefejléc 360 px, asztali 1366 px).
- Gyökérok: a teszt saját lassúsága (≈21 400 cellánkénti / páronkénti `expect`, CPU-kötött) — ugyanez a teszt ugyanígy
  időtúllépéssel bukott `touch-target` nélküli ágakon is (szunet-rajz, e2e-heavy-par lánc). Gazdája a külön
  **WORD-GRID-E2E-LASSU** tétel (ág `fix/word-grid-e2e-lassu`); itt termékkód- vagy tesztváltozás nem indokolt
  (a teszt gyengítése tilos, a másik tétel munkáját ez a PR nem duplikálja).
- WCAG 2.5.8 kivétel nem kell: a 44 px-es minimum a szórácsot nem érinti, a „Hiányzó rész” mezők 44 px-esek maradnak.
- Teendő: a lánc újrafuttatása (a gate:full E2E-lépése terhelésfüggő ezen a teszten, amíg a WORD-GRID-E2E-LASSU be nem olvad).
