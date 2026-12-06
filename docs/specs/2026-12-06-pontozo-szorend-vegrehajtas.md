# Pontozó szórend- és ragozástűrés — végrehajtás

Terv: docs/specs/2026-12-06-pontozo-szorend.md

Feladat-DB: `PONTOZO-SZOREND-MERES` · Ág: `fix/pontozo-szorend` · Munkafa: `.claude/worktrees/szorend`

## Mérés (0 USD, csak-olvasó)

- Export: közzétett leckék anyagonként legfrissebb változata, `begin read only; … rollback;` (psql `json_agg` → JSON-fájl,
  a repón kívül). 272 lecke, 16 159 feladat, 1 474 `requiredPhrases`-os feladat.
- Mérőszkript: `source/scripts/measure/pontozo-szorend-meres.mts --in <export> --out <eredmény>` — a valódi
  `evaluateOpenAnswer` fut a mintaválasz determinisztikus változatain (családok a szkript fejkommentjében).
- Nyelv-címke a méréshez a pontozótól FÜGGETLENÜL: lecke-cím / kérdés (angol, francia…) + idegen funkciószó a kifejezésben.

## Lépések

1. Docs (ez + a terv).
2. RED: `tests/pontozo-szorend.test.ts` — mért pozitív és negatív esetek.
3. Javítás: `phraseHit` magyar, darabonként sorrend-független ága (tagmondat + ablak), `accentAgrees` / `ee_accentOk`
   véghangzó-nyúlás, `unitPresent` ragozott betűs egység.
4. Utómérés ugyanazon az exporton (előtte / utána táblázat lent).

## Eredmény

(a javítás után kitöltve)
