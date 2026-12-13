# G4 temp-munkafa takarítása nem írja felül az eredményt + jelentések megőrzése (G4-TAKARITAS-SZUK)

A #870 (fix/g4-takaritas-eperm, parkolva 12-10) szűk utódja: a folyamat-arató és a régi maradékokat söprő rész nélkül.

## Mért hiba (2026-12-10, #815)

A G4.3 teljes futása után (1245 passed / 0 failed / 1 flaky) a `simulateMerge` `finally` blokkjában a `rmSync` EPERM-mel dobott
(`C:\Users\…\Temp\g4-815-…`): a kivétel felülírta a kapu eredményét („adatgyűjtés (gh / hálózat) FAIL EPERM”), és a G4
jelentés (a flaky teszt neve) a törölt temp-munkafával elveszett. A könyvtár perceken belül kézzel törölhető volt (átmeneti zár).

## Követelmények

- R1 A `finally` egyik lépése (merge --abort, junction, worktree remove, rmSync, prune) sem dobhat: a hiba a lépések végére
  `G4 temp-munkafa takarítása | WARN` sorként kerül (a kapu eredménye változatlan); a `rmSync` rövid újrapróbával fut.
- R2 Ha a G4.3 kapu lefutott, a takarítás ELŐTT a `.gate/` jelentései (`e2e-summary.txt`, `e2e-results.json`, `e2e-stats.json`,
  `e2e-fail-history.json`, `evidence.json`) a `<cacheDir>-jelentes/<merge_result_sha>/` alá másolódnak; a másolás sem dob.

## Elfogadás

- Teszt: dobó `rmSync` + bukó `worktree remove` mellett a G4.3 PASS megmarad, és van `G4 temp-munkafa takarítása` WARN.
- Teszt: `keepGateReports` másol, és hibánál üres listát ad.
