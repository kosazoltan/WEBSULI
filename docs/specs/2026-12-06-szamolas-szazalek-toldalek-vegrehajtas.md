# P-029-S4A-SZAZALEK-HAMIS — végrehajtás

Terv: docs/specs/2026-12-06-szamolas-szazalek-toldalek.md

## Lépések

1. RED: `source/tests/arithmetic-percent-suffix.test.ts` — a mért alakok (`10 / 200 · 100 = 5%-os`, `5%`, `5 %-os`,
   `5%-kal`, `5%-a`, `2,5%-os`, élő minták: `0,1948 · 100 = 19,48%.`, `68,4 : 500 · 100 = 13,68 %.`,
   `112 / 160 · 100 =   70% .`), toldalékos egész (`5-tel`, `12-es`) → `[]`; negatív esetek → jelzés.
2. Kód: `source/server/studio/tools/arithmetic-claims.ts` — a `%`-kal záruló utolsó tag nyers olvasata, ha az előző tag
   100-zal szoroz.
3. Ellenőrzés: célzott tesztek, `npm run check`, `npm run check:test` (nehez.sh), eslint, `git diff --check`, preflight.
4. 0 USD-s visszamérés (élő DB csak olvasva, `begin read only`): publikált leckék bankja `arithmeticClaimProblems`-szel,
   és a „=” + „N%” sorok (leckék + studio_jobs kimenetek) `falseArithmeticClaims`-szel, előtte/utána.

## Mérés

(kitöltve a javítás után)

## Eltérés a tervtől

Nincs.
