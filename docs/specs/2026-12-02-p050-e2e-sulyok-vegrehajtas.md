# Végrehajtási jegyzet — P-050 Q-8 maradék (e2e-súlyok)

Terv: docs/specs/2026-12-02-p050-e2e-sulyok.md

## Lépések

1. Mérés: 35/114 spec súly nélkül; mért artefaktum letöltve (`gh run download 46848419594 -n e2e-shard-weights-measured`).
2. RED: `e2e-shards.test.mjs` — „minden követett spec súlyozva”.
3. Súlyfájl csere a mért artefaktumra.

## Mérések

- RED (`25790002`): `node --test --test-name-pattern Q-8 scripts/qa/e2e-shards.test.mjs` → 0 pass / 1 fail (35 súly nélküli spec).
- Súlyfájl csere után: 1 maradt (`game-mobile-quality.spec.ts`) — a tesztjei a `support/game-mobile-quality.ts` modulban vannak
  definiálva, a Playwright oda rendeli őket, és a súlyfájl ezen a néven (bontható) súlyozza → a teszt a support-modul súlyát is
  elfogadja.
- Kód után: `node --test scripts/qa/e2e-shards.test.mjs scripts/qa/e2e-quarantine.test.mjs` → 35/35 pass.

## Eltérés a tervtől

- A support-modulban definiált tesztek (Playwright-fájlhozzárendelés) súlya is elfogadott — mérve, lásd fent.
