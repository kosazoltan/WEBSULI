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
