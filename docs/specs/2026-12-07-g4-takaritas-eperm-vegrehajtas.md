# G4 temp-munkafa takarítás (EPERM) — végrehajtás

Terv: docs/specs/2026-12-07-g4-takaritas-eperm.md

1. RED: `scripts/ops/gh-cost-guard.test.mjs` — injektált EPERM (exec + fs) a takarításnál; átmeneti zár; maradvány-takarítás;
   árva-folyamat leállítás sorrendje.
2. Kód: `scripts/ops/gh-cost-guard/pre-merge.mjs` — `removeTempWorktree` (lépésenként védett, újrapróbáló), `sweepStaleWorktrees`
   (jelölő + életkor), `reapWorktreeProcesses` (a kapu után), WARN-lépés.
3. Ellenőrzés: célzott teszt (`node --test scripts/ops/gh-cost-guard.test.mjs`), `scripts/qa/gates` tesztjei, eslint a változott
   fájlokra, hibainjektálás (a védelem kivétele → a teszt bukik), preflight.

## Mért számok (kitöltve a kód után)
- RED (e04656c3): `node --test scripts/ops/gh-cost-guard.test.mjs` → 25 teszt, 3 bukás (EPERM: „Got unwanted exception …
  EPERM, Permission denied: '…\Temp\g4-860-…'”; maradvány-takarítás; árva-folyamat sorrend). Az átmeneti-zár teszt a régi kódon
  is zöld (a régi kód nem használja az injektált fs-t) — regressziós őr az újrapróbálásra.
- GREEN (b56938b5 után): 26/26 PASS (+ valódi folyamatlistás reaper-teszt, ≈3,6 s); `scripts/qa/gates/pre-merge-gate.test.mjs`
  35/35 PASS.
- Hibainjektálás a tiszta munkafán (mind visszaállítva): a lépésvédő újradob → 3 bukás; nincs újrapróbálás → 2; a takarítás az
  élő tulajdonost nem nézi → 1; nincs árva-folyamat leállítás → 1.
- A zároló folyamat a #860 14:22-es futásánál utólag nem azonosítható: a napló (`D:/tmp/merge-860.log`) 15:06-kor felülíródott;
  15:10-kor nincs `g4-<n>-` parancssorú élő folyamat és nincs `%TEMP%\g4-*` maradvány. Ezért mindkét valószínű okot kezeli a
  javítás: rövid zár (víruskereső / indexelő) → újrapróbálás; a teljes kapu életben maradt gyereke → folyamatfa-leállítás.
- ESLint: a `scripts/**/*.mjs` a repó lint-kapujában nem lintelhető (`LINTABLE` = `source/(client/src|server)`), nincs mit futtatni.
