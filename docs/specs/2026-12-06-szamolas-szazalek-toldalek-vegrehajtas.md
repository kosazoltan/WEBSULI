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

0 USD, élő DB csak olvasva (`begin read only` … `rollback`), 2026-12-06; a mérőszkript a munkafa ellenőrzőjét importálta
(előtte: RED-commit fája, utána: javítás).

| Korpusz | Előtte | Utána | Eltűnt | Új |
|---|---|---|---|---|
| Publikált leckék bankja (273 lecke, `arithmeticClaimProblems`, gyártással azonos hívás) | 3 | 3 | 0 | 0 |
| „=” + „N%” sorok (285 lecke minden szövege + 292 studio_jobs kimenet; 507 egyedi sor, `falseArithmeticClaims`) | 73 | 44 | 29 | 0 |

- A publikált bankok 3 jelzése nem százalékos (két tört-bővítés, egy hatvány: „2³ · 2⁴ = 2¹²”) — változatlan.
- Eltűnt (29 jelzés, 11 egyedi alak, mind helyes): pl. `28 / 80 · 100 = 35%`, `112 / 160 · 100 = 70%`,
  `0,1948 · 100 = 19,48%`, `68,4 : 500 · 100 = 13,68 %`, `4 / 80 · 100 = 5%`.
- A megmaradt 44 jelzés átnézve:
  - 3 valódi hiba (`1/4 = 0,14 = 14%`, `1/4 = 0,4`) — helyesen jelez;
  - 19 a `%` mint maradékos-osztás operátor (programozás-lecke: `0 % 2 = 0, 1 % 2 = 1`) — külön hamis-riasztás osztály,
    nem e szelet tárgya;
  - 14 kerekített százalék `=`-vel (`15 / 695 · 100 = 2,16%`, pontosan 2,158…) és 8 kerekített hányados (`50 : 32 = 1,56`)
    — a kerekítés tűrése tulajdonosi döntés (lent).

DÖNTÉS-KELL: a kerekített érték `=`-vel (`… · 100 = 2,16%`) hibának számítson-e (most igen → javítókör, a modell `≈`-re
javít), vagy a kiírt tizedesjegyre kerekítve egyező érték elfogadható legyen. Mért: 22 jelzés / 507 százalékos sor.

## 2. kör — kerekítés + maradékos osztás (tulajdonosi döntés 2026-12-06; ARITM-MODULO-HAMIS)

Terv: docs/specs/2026-12-06-szamolas-szazalek-toldalek.md („2. kör” szakasz).

1. RED: `source/tests/arithmetic-rounding-modulo.test.ts` — kerekítés (`15 / 695 · 100 = 2,16%` / `2,2%` elfogadva,
   `2,15%` hiba; `1/3 = 0,33` / `0,3333` elfogadva, `0,34` hiba; egész `= 2` ahol a valós 2,16 → hiba), modulo
   (`0 % 2 = 0`, `7 % 3 = 1` elfogadva, `7 % 3 = 2` hiba; élő sor `i % 3 kiszámolása: …`).
2. Kód: `source/server/studio/tools/arithmetic-claims.ts`.
3. Ellenőrzés: célzott + kapcsolódó tesztfájlok, `npm run check`, `npm run check:test` (nehez.sh), eslint, `git diff --check`,
   preflight.
4. 0 USD-s visszamérés (élő DB csak olvasva) ugyanazon a korpuszon előtte/utána.

## Eltérés a tervtől

Nincs.
