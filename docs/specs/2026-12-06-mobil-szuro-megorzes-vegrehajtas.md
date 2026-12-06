# MOBIL-SZURO-MEGORZES — végrehajtás

Terv: docs/specs/2026-12-06-mobil-szuro-megorzes.md

## Lépések

1. RED: `source/tests/home-filter-session.test.ts` (a modul még nincs → bukik) és `source/tests/home-filter-return.spec.ts`
   (mobil E2E: a szűrő visszatérés után „Mind”-re áll → bukik).
2. Kód: `source/client/src/lib/home-filter-session.ts` + `source/client/src/components/UserFileList.tsx`.
3. Ellenőrzés: célzott unit + a spec helyben, `npm run check`, `npm run check:test` (nehez.sh), eslint a változott fájlokra,
   `git diff --check`, preflight.

## Jegyzet

- Élő mérés (0 USD, csak olvasás): `D:/tmp/mobil-ut/leletek.md` K1.

## Mérés / ellenőrzés (2026-12-06)

- RED: `node --import tsx --test tests/home-filter-session.test.ts` → ERR_MODULE_NOT_FOUND, fail 1 (a modul még nincs).
- GREEN: ugyanez → 4 pass, 0 fail.
- `npm run check` (nehez.sh) → rc 0; `npm run check:test` (nehez.sh) → rc 0.
- Helyi e2e (eldobható Postgres): `home-filter-return.spec.ts` + `home-views.spec.ts` + `gimi-track-home.spec.ts` → 9 passed.
- eslint a 4 új/változott fájlra → tiszta; `git diff --check` → tiszta.
- Az e2e RED-futása elmaradt (a közös nehéz-sort egy másik ügynök kizárólagos kapuja tartotta); a hiba élőben mérve:
  „Vissza” → `pressed:["Mind"], count:279, scrollY:0`; böngésző-vissza → `pressed:["Mind"], scrollY:5157`.

