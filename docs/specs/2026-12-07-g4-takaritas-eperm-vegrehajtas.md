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

## Kapubukás 12-09 08:03 (6e06f24e, gate:full three-phase) — gyökérok és javítás
- Tünet: „G4.1/G4.2: clean simulation …” — várt `[PASS, PASS, WARN]`, kapott `[PASS, PASS, PASS, WARN]`; helyben zöld.
- Gyökérok: a teszt nem hermetikus. A `simulateMerge` a futás elején a `tmpRoot` `g4-<n>-*` maradványait takarítja, és a
  tesztek nagy része nem adott `tmpRoot`-ot → az alapérték a VALÓDI `os.tmpdir()` (`%LOCALAPPDATA%\Temp`). A gépen ott voltak a
  bukott merge-ek régi, jelölő nélküli maradványai (`g4-769-…`, `g4-805-…`, `g4-849-…`, `g4-865-…` stb., > 9 óra) → a takarítás
  eltávolította őket és egy plusz „G4 korábbi temp-munkafa maradványa” PASS-lépést tett az eredmény elejére. A teszt tehát a
  gép állapotától függött, és mellékhatásként a közös Temp-mappából törölt. Utána már nem volt maradvány → helyben zöld.
  A kód viselkedése helyes (a takarítás ezt a lépést kell adja); a hiba a tesztkörnyezetben volt.
- RED (mért, 6e06f24e): `TEMP=TMP=D:/tmp/g4takaritas-redtemp` + benne egy jelölő nélküli, 12-08 10:00-s `g4-786-Stale1` mappa →
  `node --test scripts/ops/gh-cost-guard.test.mjs` → 27 PASS / 1 FAIL, `actual: [ 'PASS', 'PASS', 'PASS', 'WARN' ]` (a kapu
  pontos hibája), és a teszt a beültetett mappát törölte.
- Javítás: minden `simulateMerge`-hívás a tesztben saját `tmpRoot`-ot kap (`sim()` segéd); a G4.1/G4.2 teszt ráadásul
  ellenőrzi, hogy a saját `tmpRoot` a futás után üres (temp-munkafa ÉS tulajdonosi jelölő eltűnt). Ugyanazzal a beültetett
  maradvánnyal: 28/28 PASS, a maradvány érintetlen.

## Review #870 (12-10) — T7–T10 végrehajtás
1. RED: `scripts/ops/gh-cost-guard.test.mjs` — idegen / nem bizonyított maradvány marad; junction a sweepben; sikertelen
   junction-leválasztás; beültetett junction.
2. Kód: `pre-merge.mjs` — `worktreeOwnership` (kétirányú gitdir-kapcsolat), `lstat`-alapú jelöltszűrés, junction-biztos sweep,
   a sikertelen junction-leválasztás megállítja a törlést.
3. Ellenőrzés: célzott teszt, `scripts/qa/gates` tesztjei (nehez.sh), hibabeültetés, preflight.

Mért számok (review #870):
- RED (3d1b891d): `node --test --test-name-pattern="review #870|#860 sweep" scripts/ops/gh-cost-guard.test.mjs` → 5 teszt,
  4 bukás: idegen repó régi jelölő nélküli munkafája törölve (`ENOENT … g4-7-forwt1\work.txt`); a sweep a junction
  leválasztása nélkül indította a törlést (`remove:linked,rm:linked`); sikertelen leválasztás után is futott
  `git worktree remove` + `rmSync`; a beültetett junctionön `merge --abort` + `worktree remove --force` futott. (Ezen a gépen
  a git / Node a junctiont nem követte — a cél tartalma megmaradt —, a védelem így a sorrendre és a leállásra épül, nem erre.)
- GREEN (5634a0a2): `node --test scripts/ops/gh-cost-guard.test.mjs` → 32/32; nehez.sh alatt
  `node --test scripts/qa/*.test.mjs scripts/qa/*/*.test.mjs scripts/ops/*.test.mjs scripts/ops/*/*.test.mjs` → 573/573.
- Hibabeültetés a tiszta munkafán (mind visszaállítva): jelölő nélküli tulajdonbizonyítás ki → 1 bukás; a sweep junction
  nélkül → 1; a sikertelen leválasztás nem állít meg → 1; a jelölős idegen-`.git` ellenőrzés ki → 1; ez + az lstat-szűrés ki →
  2 (a beültetett-link teszt is bukik; egyedül az lstat-szűrés kivétele 0 — a kétirányú gitdir-ellenőrzés is kiszűri: két réteg).
