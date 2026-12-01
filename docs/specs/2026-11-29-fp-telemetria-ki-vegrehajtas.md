# FP-TELEMETRIA-KI — végrehajtás

Terv: docs/specs/2026-11-29-fp-telemetria-ki.md

## Lépések

1. RED: `tests/fingerprint-load-options.test.ts` (F1, F2) — az `FP_LOAD_OPTIONS` még nincs exportálva.
2. `client/src/lib/fingerprintCache.ts`: `FP_LOAD_OPTIONS` konstans, a `load` ezzel hívva.
3. Ellenőrzés: teszt, `tsc`, `check:test`, eslint; beolvadás után élő Playwright (F3).

4. Review #690: az opció fagyasztott (`Object.freeze`, `Readonly`); az F2 a könyvtár viselkedését méri (XMLHttpRequest-kém,
   rögzített `Math.random`), nem csak a sztringek jelenlétét.

## Eltérés a tervtől

- Nincs.
