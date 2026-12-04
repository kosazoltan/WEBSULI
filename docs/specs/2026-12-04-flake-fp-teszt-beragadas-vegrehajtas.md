# FLAKE-FP-HANG — végrehajtás

Terv: docs/specs/2026-12-04-flake-fp-teszt-beragadas.md

## Lépések

1. Docs (ez + terv).
2. RED: `source/tests/fingerprint-load-options.test.ts` — új F3: a kém-környezetben a `load()` szinkron része után nincs új
   `Timeout` / `MessagePort` erőforrás, és a `requestIdleCallback` kétszer parkolt. A régi `window = {}` környezettel piros.
3. Javítás: közös kém-környezet (`withSpyEnvironment`) parkoló `requestIdleCallback`-kel; F2 és F3 ezt használja.
4. Ellenőrzés: a fájl 200× egymás után (60 s külső timeout, futásonként rc + ms), terhelés mellett (24 `node -e 'for(;;){}'`) is;
   teljes unit-suite `nehez.sh` alatt; `npm run check:test`; `git diff --check`; preflight.

## Mérés

(a lánc előtt kitöltve, lásd lent)
