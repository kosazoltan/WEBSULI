# KISFILM-NYELVI-UJRAHANG hang-oszlop — végrehajtás

Terv: docs/specs/2026-12-09-kisfilm-nyelvi-ujrahang-hang-oszlop.md

## Lépések

0. `git merge origin/main` (a #866 / 828e2b37 beolvasztása; szöveges ütközés nem volt).
1. RED: `source/tests/kisfilm-nyelvi-ujrahang-hang.test.ts` — `revoiceTodo` natív sor kihagyása, a rögzítő natív címkéje
   (`Anaïs` is), a videós natív újrahang `voice` eredménye, `nativeRevoiceRow` (voice + producer), a szkriptek bekötése,
   `runCapped` (plafon) és `backupAudit` (mentés).
2. Kód: `shared/clip-voice.ts`, `server/lesson-clips-voice.ts`, `server/lesson-clips-providers.ts`, `server/lesson-clips.ts`
   (típus), `server/lesson-clips-lang.ts`, `scripts/kisfilm-nyelvi-lib.ts`, `scripts/kisfilm-nyelvi-ujrahang.mts`,
   `scripts/kisfilm-nyelvi-audit.mts`, `scripts/kisfilm-ujrahang.mts`.
3. Hibabeültetés (tiszta munkafán, a javítás után): a `revoiceTodo` natív-ága kikapcsolva, a `nativeRevoiceRow` producer nélkül,
   a plafon-ellenőrzés kikapcsolva → a teszt bukik; visszaállítás.
4. Ellenőrzés: az új és az érintett egyfájlos tesztek (`kisfilm-klip-hang-tarolas`, `lesson-clip-nyelvi-*`, `kisfilm-nyelvi-lib`),
   `nehez.sh npm run check`, `nehez.sh npm run check:test`, eslint a változott fájlokra, `--dry` futás (ingyenes), preflight.

## Eredmény

- RED 43b790e1: 8/8 bukik; GREEN 39a02047: 8/8 + az érintett nyelvi/hang tesztfájlok zöldek; hibabeültetés: 7 érdemi mutáció, mind elkapva (egy első, `null ?? x` alakú mutáns hatástalan volt — kicserélve).
- Offline bizonyíték (másolaton, ál-kulccsal, `--cap 0`): `jelölés-javítás: 43 kisfilm … 0/43, megállt: költségplafon (0 USD)`,
  mentés `audit.json.bak-20261209T225002Z`; az eredeti `D:/tmp/kisfilm-nyelvi/audit.json` sha256-a változatlan (72361e6e…).
- A felmérés 6. pontja (bővített kör) kód nélkül lefedhető: a `--repair-marks` a nyelvkaput a tárolt jelölésre is lefuttatja,
  így a 39 „rejtett” (foreignUnits=0) kisfilm is a javítandók közé kerül (mérve: 43 = 4 + 39); a 12 új kisfilmet a sima audit
  veszi fel (csak az `audit.json`-ból hiányzókat vizsgálja). Az audit `--cap`-je KUMULATÍV (az `audit.json` totalUsd-jét nézi).

## Éles lépéslista (a merge + deploy UTÁN; fizetős lépések a fő session / tulajdonos jóváhagyásával)

1. `curl -s https://websuli.vip/api/health` → `revision` = a merge-commit. Render env: `LESSON_CLIP_TTS_PRIMARY=openrouter-elevenlabs`.
2. Jelölés-javítás (≈0,3 USD; 43 kisfilm / 184 egység; automatikus mentés):
   `cd source && bash D:/tmp/withrenderkeys.sh npx tsx scripts/kisfilm-nyelvi-audit.mts --repair-marks --cap 1`
   → elvárás: `még hibás 0 kisfilm` (ami marad, a `--dry` listázza, és nem hangosítódik újra).
3. A 12 új (12-06) kisfilm auditja (≈0,02 USD/kisfilm; kumulatív plafon = eddigi totalUsd + 0,5):
   `bash D:/tmp/withlivedb.sh bash D:/tmp/withrenderkeys.sh npx tsx scripts/kisfilm-nyelvi-audit.mts --cap <totalUsd+0.5>`
   (a végén `--repair-marks --cap 0.5`, ha az új kisfilmek közül valamelyik kapus).
4. Száraz futás: `npx tsx scripts/kisfilm-nyelvi-ujrahang.mts --dry` → `nyelvkapu: 0 kisfilm kihagyva`, ≈260–275 kisfilm.
5. Próba: `bash D:/tmp/withlivedb.sh bash D:/tmp/withrenderkeys.sh npx tsx scripts/kisfilm-nyelvi-ujrahang.mts --write --max 3 --cap 1`
   → csak olvasással: a 3 sor `voice` = `openrouter-elevenlabs/<Csaba|Vera>|en=openrouter-elevenlabs-native/Jessica`, `producer` = `revoice`.
6. Teljes: `… --write --cap 15` (folytatható, állapot: `D:/tmp/kisfilm-nyelvi/ujrahang.json`).
7. Visszamérés (csak olvasás): minden nyelvi `ready` kisfilm egységére nyelvkapu = 0 sértés; az újrahangosítottak `voice`-a
   tartalmaz `|<lang>=` részt, `producer = 'revoice'`; az Aoede-áthangoló `--dry`-ja ezeket „kihagyva” számolja.
