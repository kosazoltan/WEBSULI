# KIADAS-FORRASUTALAS — végrehajtás

Terv: docs/specs/2026-12-10-kiadas-forrasutalas.md

1. RED: `source/tests/kiadas-forrasutalas.test.ts` (R1–R3).
2. Kód: `server/studio/gates/release-gate.ts` (`scrubSourceReferences`), `server/studio/single-run/engine.ts` (hívás a kiadási kapu előtt).
3. Ellenőrzés: célzott + release-gate tesztek, typecheck, lánc.
