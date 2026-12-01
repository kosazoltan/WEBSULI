# GYAK-KVOTA-FELSO-JELZES — a gyakorlati kvóta felső határa jelzés; pontos alkalmazás-kritérium

Feladat: GYAK-KVOTA-KOLTSEG (folytatás, #715 után). Előzmény: `docs/specs/2026-11-30-gyak-kvota-koltseg.md`.

## Tulajdonosi döntés (2026-11-30, űrlap)
1. A gyakorlati kvóta FELSŐ határának (cél-sáv 60–75%) túllépése nem blokkoló lelet: nincs javító kör, a jelzés a telemetriába
   (Render-napló `[EGYFUTÁS] practice-quota-high`) és a kiadott lecke minőségi jelzései közé (`qualityNotes` `practice_high`) kerül.
   Kivétel: 85% feletti alkalmazás-arány — ekkor egy célzott javító kör, mint eddig (`QUOTA_OVER_REPAIR_ROUNDS = 1`).
   Az ALSÓ határ (≥ 60%) blokkoló marad, célzott javítással.
2. A félreosztályozás javítása: a felidéző (`intent="recall"`) kérdés nem számít alkalmazásnak pusztán azért, mert konkrét
   számot, dátumot vagy idézetet tartalmaz.
3. A költség-visszajátszás (`scripts/measure/gyak-kvota-koltseg.mts`) újrafuttatása, az új becsült medián a 13,00 USD és a
   #715 utáni 11,2–11,5 USD mellett.

## Mért háttér
- #715 előtt / után (élő, 11-27…11-29): lecke-medián 13,00 USD; a 187 bukott bankkísérletből 174 csak kvóta, 144 a felső határt
  érinti. A bukássorban a felső határ feletti kvíz gyakran 67–80% (pl. 15 tételből 10 — a fogalompár-maximum miatt „legfeljebb 9”),
  a feladatbankban sok a 86–100% (3/3, 7/6, 8/7).
- Félreosztályozás (élő leckék, `D:/tmp/s10/live-lessons.json`, 22 lecke, 2736 kvízkérdés): a recall-címkéjű kérdések közül 248-at
  számolt alkalmazásnak a #715 osztályozó — okai: hiányos mondat kiegészítése (99), leírt helyzet / „Találós kérdés” (44),
  cselekvő ige / „mekkora”, „hány … van” (43), idézet / szám a kérdésben (35), számot tartalmazó opciók (18), kettőspont utáni rész (9).
  Példák: „Melyik évben történt a chilei földrengés?”, „Ki mondta: „Párizs megér egy misét.”?”, „A magyar ábécé ___ betűből áll.”,
  „Találós kérdés: … Ki vagyok?” — mind felidézés.

## Az alkalmazás pontos kritériuma
Alkalmazás az a tétel, amelyben a tanuló a tudását HASZNÁLJA egy konkrét példán:
- **számol**: két szám közti művelet / egyenlőség a kérdésben (`12 + 8`, `= 20`), vagy mennyiségre kérdez és maga adja az
  adatokat (legalább két szám: „alapja 4 cm, magassága 2 cm. Mekkora a területe?”);
- **dönt / átalakít / kiegészít**: „döntsd el”, „javítsd”, „alakítsd át”, „írd át”, „fordítsd le”, „válaszd el”, „rendezd”,
  „melyik a helyes …”, „helyes elválasztása / írásmódja”;
- **új példán azonosít**: „melyik mondat / alak / szó / példa / változat …” (a „melyik szó hiányzik” fogalmi mondatban nem).
Felidéző címkéjű kérdésnél csak ezek számítanak; a szám, dátum, idézet, leírás, a fogalmi mondat / tanult szólás hiányzó szava,
a kémiai képlet (`CuSO4·5H2O`), a kötőjeles tartomány (`5100–6371 km`) és a betűképlet (`□ − b = c`) önmagában felidézés.
Címke nélküli és alkalmazó (`intent="apply"`) kérdésnél a #715 szabályai maradnak, kiegészítve a megadott esetről való döntéssel
(„Ha …, akkor mi igaz?”, „mire következtethetsz?”, „… vársz?” — eddig „bizonytalan”, nem számított). A nyílt feladatoknak
nincs címkéjük: besorolásuk változatlan.

## Megoldás
- `shared/practice-policy.ts`: `classifyQuizItem` a címkét is átadja; `RECALL_USE` / `ARITH` / `computes` (felidéző címke),
  `CASE` (címke nélkül / apply); `practiceQuotaHardOver(n, a)` (100·a > 85·n, egész aritmetika); a `practiceQuotaProblems`
  felső sora csak 85% fölött; `practiceQuotaFindings` (nem blokkoló, nem `isPracticeQuotaProblem` alakú jelzés);
  `practiceQuotaRepairIssues` sáv feletti cseréje csak 85% fölött; a szerződéssor (`practiceQuotaLine`) a kritériumot és a
  85%-os határt mondja ki; `PRACTICE_POLICY_VERSION` → `2026-11-30.1`.
- `server/studio/experience-builder.ts`: az átvett csomag 75–85%-os bankjára `onToolFix("practice-quota-high", …)`.
- `scripts/measure/gyak-kvota-koltseg.mts`: `replayQuotaPolicy(…, "jelzes")`, `estimateAfterFix({ policy, reclassification })`;
  a fixture `reclassification` mezője a pontos kritérium mért hatása (11-27…11-29 élő leckék: 90 fejezeti kvízbankból 22 a 60%
  alá kerül, 2 a sáv fölül a sávba).

## Kockázat
A pontos kritérium mellett az eddig „alsó határon” álló kvízbankok (a modell recall-címkéjű kiegészítésekkel töltötte ki a
60%-ot) a 60% alá eshetnek → blokkoló, célzott alsó-határ kör. A szerződéssor most kimondja a kritériumot (a modell igazodhat);
a becslés pesszimista változata leckénként 22/10 célzott kört számol fel.

## Elfogadás
- [ ] RED: élő félreosztályozott recall-kérdések → fogalmi; valódi használat (recall-címkével is) → alkalmazás; 75–85% nincs kör,
  jelzés; 85% fölött egy célzott kör; alsó határ blokkoló; a gyártásban 1 hívás + `practice-quota-high`.
- [ ] Visszajátszás: új becsült medián a 13,00 / 11,2–11,5 USD mellett (lásd végrehajtási jegyzet).
- [ ] Lánc → PR → merge → élő próba OK; következő lépés: medián az élő gyártásokon.
