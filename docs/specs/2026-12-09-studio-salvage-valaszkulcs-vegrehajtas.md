# STUDIO-SALVAGE-VALASZKULCS — végrehajtás

Terv: docs/specs/2026-12-09-studio-salvage-valaszkulcs.md

## Mérés

- Helyi reprodukció: `standardFusionFixture` + hibás mintájú `bad-task` + üres javítólisták → `bank-stuck` mentés, a
  `deps.answerKeys` egyszer sem hívódik, a túl megengedő rubrikájú feladat a kész bankban marad.
- Élő DB (csak olvasás, `BEGIN READ ONLY … ROLLBACK`; export a repón kívül): 275 publikált lecke, 33 921 kulcsos tétel —
  0 érvénytelen / hiányzó `correctIndex`, 0 `feedbackPerOption`-hossz eltérés, 7 döntés-`spec` mind pontosan egy `best`-tel.
  Mellékmegfigyelés: 14 tételben a helyes opció kis/nagybetűs változata is opció (pl. „Balaton” / „balaton”) — ezek
  helyesírás-kérdések, szándékosak (pontos szövegegyezés nincs).

## Lépések

1. RED: `source/tests/studio-salvage-valaszkulcs.test.ts` — S1 (elakadásos rendes mentés: a megmentett csomag feladatai
   válaszkulcs-tesztet kapnak, a túl megengedő rubrikájú feladat kikerül, a gyártás nem áll meg), S2 (keret feletti kivétel →
   a mentés elmarad, a hiba a válaszkulcs-leletet nevezi meg), S3 (zöld tesztek → a mentés változatlan).
2. Kód: `server/studio/experience-builder.ts` — `salvageBudget` (a `salvagePacket` kerete, közös), `keyCheckedRescue` a
   `buildUnit`-ban (az `answerKeyBlockers` köré), bekötve a rendes és a javító mentő útra.
3. Ellenőrzés: egyfájlos tesztek (új + `studio-gyartas-megall`), studio motor-tesztek `nehez.sh` alatt, `npm run check`,
   eslint a változott fájlokra, preflight.

## Eredmény

- RED (e222a0c4): S1 „a megmentett csomag feladatai válaszkulcs-tesztet kaptak (tesztelt: [])”, S2 „Missing expected
  rejection”; S3 zöld (regresszió-őr).
- GREEN (0a00617c): `studio-salvage-valaszkulcs` + `studio-gyartas-megall` → 11 pass, 0 fail. A #868 E7 elvárása
  egységesült: a javító út mentésén a válaszkulcs-teszten bukott feladat a keretben kikerül (a gyártás folytatódik, a feladat
  nem jut át); keret feletti bukásnál a mentés elmarad, a hiba a leletet nevezi meg (új eset az E7-ben).
- Hibabeültetés (tiszta fán, visszaállítva): rendes úton nincs kapu → S1+S2 bukik; blokkolónál is átvétel → E7+S1+S2;
  keret + újraellenőrzés nélkül → E7+S2; az elutasított mentés lelete nem kerül a hibalistába → S2.
- Élő DB részletek: tételfajták — 29 571 kvíz, 2 404 `check` blokk, 820 gate, 598 myth, 505 popup, 23 egyéb módszer
  opciókkal; mind a 275 lecke a diák által látott (egyetlen publikált) változat.
