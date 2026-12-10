# G4 temp-munkafa takarítása nem buktatja a merge-kaput (LANC-ELAKADAS-GYOKEROK, #860)

## Mért hiba (2026-12-07 14:22, #860)
A `scripts/ops/gh-cost-guard/pre-merge.mjs` `simulateMerge` lefuttatta a G4.3 teljes kaput a merge-eredményen, a G4-cache
(`D:/tmp/gh-push-szamlalo/g4/3adea24a….json`) már meg is íródott — majd a `finally` ág a temp-munkafa
(`%TEMP%\g4-860-d8PrvV`) törlésénél `EPERM, Permission denied`-et dobott. A `finally`-ból kirepülő kivétel felülírta a
visszatérési értéket (a G4.1–G4.3 PASS lépések elvesztek), a `pre-merge-gate.mjs` `catch`-e pedig „adatgyűjtés (gh / hálózat)
FAIL”-ként rögzítette. Kár: ≈2,5 óra (a teljes kapu újrafutása / kézi diagnózis).

Gyökérok: a takarítás lépései (merge --abort, junction-unlink, `git worktree remove --force`, `rmSync`, `git worktree prune`)
nincsenek egyenként védve, és a Windows-fájlzár (rövid ideig élő zárolás: víruskereső / indexelő, vagy a teljes kapu életben
maradt gyerekfolyamata, amelynek a cwd-je vagy nyitott fájlja a temp-munkafában van) egyetlen próbálkozással kivételt dob.
A 14:22-es futás eredeti naplóját a későbbi futás felülírta (`D:/tmp/merge-860.log` 15:06), a zároló folyamat utólag nem
azonosítható; 15:10-kor nincs `g4-<n>-` parancssorú élő folyamat és nincs `g4-*` maradvány a Temp-ben.

## Követelmények
- T1: a takarítás hibája SOHA nem dob kivételt a `simulateMerge`-ből; a már rögzített G4.1–G4.3 eredmény (PASS is) megmarad.
- T2: minden takarítási lépés külön try/catch-ben; a munkafa-eltávolítás rövid visszalépéssel újrapróbál
  (`git worktree remove --force` → `rmSync` (beépített `maxRetries`) → várakozás; 3 kör), a végén `git worktree prune`.
- T3: ha a mappa a próbák után is megmarad: WARN-lépés `G4 temp-munkafa takarítása` — „takarítás elmaradt: <út> (<ok>)”.
  A WARN nem buktat (a gate összesítője csak FAIL-re bukik).
- T4: a futás egy tulajdonos-jelölőt ír a munkafa mellé (`<tmp>/g4-<n>-XXXX.owner`: pid + repó-gyökér). A következő futás
  ELEJE takarítja a `g4-<n>-*` maradványokat, ha nincs élő használójuk: jelölő van és a pid halott (ugyanazon repóhoz), vagy
  jelölő nincs (régi futás) és a mappa régebbi, mint a leghosszabb G4.3 futás (gate:full 4 h + gate:evidence 4 h) + 1 h tartalék (= 9 h).
- T5: a teljes kapu (G4.3 tényleges futása) után a temp-munkafa útját a parancssorában hordozó, életben maradt folyamatok fája
  leáll (`taskkill /T /F`, Windows; POSIX: `kill`), MIELŐTT a takarítás indul; a leállított folyamatok száma a WARN/PASS
  megjegyzésbe kerül (ha volt ilyen, az maga is hiba-jel: a kapu gyereke nem állt le).
- T6: minden külső hatás injektálható (`exec`, `fs`, `sleep`, `reapStrays`, `tmpRoot`, `isAlive`) — a tesztek a valódi Temp-et
  és a valódi folyamatlistát nem érintik.

## Tesztek (RED → GREEN)
- Injektált exec, amely a `worktree remove`-nál EPERM-et dob, + injektált fs, amelynek `rmSync`-je EPERM-et dob → a
  `simulateMerge` nem dob, a G4.3 PASS megmarad, van WARN „takarítás elmaradt” lépés, a próbák száma = 3.
- Átmeneti zár (az első két `rmSync` EPERM, a harmadik sikerül) → nincs WARN, a mappa eltűnt.
- Maradvány-takarítás: halott pid-ű jelölő → eltávolítva; élő pid-ű jelölő → marad; jelölő nélküli friss mappa → marad;
  jelölő nélküli régi mappa → eltávolítva; idegen repó jelölője → marad.
- A G4.3 tényleges futása után a `reapStrays` a temp-munkafa útjával hívódik, a takarítás ELŐTT.

## Review #870 (2026-12-10) — a maradvány-takarítás csak a saját, bizonyítottan e repóhoz tartozó munkafát törli
Leletek: Codex P1 PRRT_kwDOQlQ6gc7CE46D + Sourcery PRRT_kwDOQlQ6gc7CE706 (idegen jelölő nélküli `g4-<n>-*` mappa törlése),
Sourcery High PRRT_kwDOQlQ6gc7CE70z (a régi munkafa `source/node_modules` junctionje mellett a sweep junction-kezelés nélkül
töröl → a FŐ checkout node_modules-a veszélyben), Sourcery PRRT_kwDOQlQ6gc7CE703 (a sweep `statSync`-kel követi a beültetett
symlinket / junctiont, és a cél munkafában fut a `git merge --abort` / `worktree remove`).
- T7: a `sweepStaleWorktrees` a jelöltet `lstatSync`-kel vizsgálja; symlink / junction (bármi, ami nem valódi könyvtár) SOHA
  nem jelölt — semmilyen git-parancs és törlés nem fut rajta; „kihagyva” listába kerül (naplózva).
- T8: a jelölő NÉLKÜLI maradvány csak akkor törölhető, ha bizonyíthatóan EHHEZ a repóhoz tartozó git-munkafa: a `<mappa>/.git`
  valódi fájl, `gitdir:` sora a repó közös git-könyvtárának (`git rev-parse --git-common-dir`) `worktrees/<id>` mappájára mutat,
  és ennek `gitdir` fájlja visszamutat a `<mappa>/.git`-re (kétirányú kapcsolat — ugyanaz, amit a `git worktree list` olvas).
  Különben marad, és a „kihagyva” listába kerül.
- T9: a jelölős (e repó gyökerével, halott pid-del) maradványnál, ha van `.git` bejegyzés, annak is e repóra kell mutatnia (T8);
  `.git` nélkül (a félbemaradt `git worktree remove` már törölte) a jelölő elég.
- T10: a sweep is a junction-biztos utat használja: a `source/node_modules` bejegyzést `lstat`-tal nézi, és ha link, a törlés
  ELŐTT leválasztja (unlink, sosem követi). Ha a leválasztás nem sikerül, a mappa törlése EL SEM INDUL (`ok: false`, a
  következő futás újrapróbálja) — ugyanez a szabály a `simulateMerge` saját takarításánál.
- A „kihagyva” lista a „G4 korábbi temp-munkafa maradványa” lépésben WARN-ként jelenik meg (nem buktat; kézi átnézés jele).

Nem-cél (utókövetés, közepes leletek): a folyamat-leállító (PID-újrahasznosítás, kis-nagybetű POSIX-on, leszármazottak,
sikertelen leállítás számolása), a sweep újrapróbálása / folyamatleállítása, a jelölő hitelesítése, az első `rmSync` védelme.

Tesztek (RED → GREEN): idegen repó régi jelölő nélküli munkafája + régi, `.git` nélküli idegen mappa → marad (kihagyva);
e repó régi jelölő nélküli munkafája → törölve; jelölős, de idegen repóra mutató `.git` → marad; maradvány `source/node_modules`
junctionnel egy külső „fő node_modules” mappára → a junction a rekurzív törlés előtt leválasztva, a cél tartalma érintetlen;
sikertelen junction-leválasztás → nincs törlési kísérlet; beültetett junction (`g4-<n>-*` → e repó élő munkafája, hamis
jelölővel) → nem fut rajta git-parancs, a cél munkafa érintetlen.

## Kiegészítés 2026-12-10 — G4-JELENTES (a G4 jelentések megőrzése)

Mért: a #815 G4.3 futása (12-10 15:08) 1245 passed / 0 failed / 1 flaky → FAIL, majd a temp-munkafa törlése EPERM-mel
elfedte; a flaky teszt neve nem volt kideríthető, mert a jelentés (`.gate/e2e-*.json|txt`) csak a törölt temp-munkafában élt.

- R-J1 A teljes kapu lefutása után, a takarítás ELŐTT a `.gate/` jelentései (`e2e-summary.txt`, `e2e-results.json`,
  `e2e-stats.json`, `e2e-fail-history.json`, `evidence.json`) a `<cacheDir>-jelentes/<merge_result_sha>/` alá másolódnak
  (`keepGateReports`); a másolás sosem dob, hiba esetén a kapu eredménye változatlan.
- Teszt: `G4-JELENTES: keepGateReports …` (gh-cost-guard.test.mjs).
