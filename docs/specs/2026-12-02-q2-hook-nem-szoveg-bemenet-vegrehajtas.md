# Végrehajtási jegyzet — FELADAT#31 Q-2 maradék (nem szöveges hook-bemenet)

Terv: docs/specs/2026-12-02-q2-hook-nem-szoveg-bemenet.md

## Lépések

1. Mérés a mainen (`D:/tmp/rev-q2-probe.mjs`, 4 hook × 8 eset) — a terv táblázata.
2. RED: `hook-failure.test.mjs` két új teszt (quality-gates + audit-ok, szöveg `tool_input` és tömb `command`).
3. Kód: a két hook `main` ága.

## Mérések

- RED (`80a9bdc3`): `node --test --test-name-pattern Q-2 hook-failure.test.mjs` → 1 pass / 1 fail
  (`AssertionError: kapu-hook: "git push origin HEAD"` — a szöveg `tool_input` átment).
- Kód után: `node --test scripts/qa/hooks/*.test.mjs` → 68/68 pass; mérőpróba: #158 és #160 mindkét kapu-hooknál DENY
  (153–161 ms), a többi eset változatlan (100 000 karakteres parancs ≤ 318 ms).

## Eltérés a tervtől

- Nincs.
