# KIADAS-FORRASUTALAS-2 — végrehajtás

Terv: docs/specs/2026-12-11-kiadas-forrasutalas-2.md

1. RED: `source/tests/kiadas-forrasutalas-2.test.ts` (R1–R8).
2. Kód: `server/studio/gates/release-gate.ts` (tisztító, idézet-felismerés, kapu-kivétel), `server/studio/single-run/engine.ts` (archívum-szinkron).
3. Ellenőrzés: célzott + release-gate + kiadas-forrasutalas tesztek, typecheck, lánc.
