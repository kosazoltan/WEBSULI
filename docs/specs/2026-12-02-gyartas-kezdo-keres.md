# GYARTAS-KEZDO-KERES — az indításkor beírt tulajdonosi kérés útja a gyártásban

Feladat-DB: GYARTAS-KEZDO-KERES. Dátum: 2026-12-02.

## Tulajdonosi észrevétel (szó szerint)
„amikor az elején elindítom és azt mondod, hogy írjam be a kérésemet vagy valamit, az abszolút nem kerül földolgozásra, mert
nagyon sokszor különböző kéréseket írok be a tananyag gyártási folyamatához, hogy milyen legyen, hogy mit emeljen ki, vagy
mire fókuszáljon. De az a szöveg egyáltalán nem kerül előfeldolgozásra és injektálásra sem. …”

## 1. A mért út (fizetős hívás nélkül: kód + élő DB, csak olvasás)

Kliens: `client/src/components/studio/SourceUploadForm.tsx` — „Kérés az ügynöknek” mező (`data-testid="extract-instructions"`,
2000 karakter) → `POST /api/studio/lessons/one-step` `{ instructions }` (a webes út: `web-studio-handoff.ts` a chat-üzenetet
adja `instructions`-ként) → `one-step.ts` (zod, 4000) → `lesson-pipeline-routes.ts` `runOneStepCore` →
`normalizeOwnerInstruction` → `single-run/live.ts` `runSingleUpload({ instruction })` → `single-run/engine.ts`
`runSingleLesson`. Tárolás: `studio_jobs.output.ownerInstruction` (engine 779. sor); folytatás: `live.ts`
`runSingleResume` ebből olvassa vissza.

Élő DB (2026-12-02, `studio_jobs`, utolsó 25 futás): a kérés MINDEN kéréses futásnál tárolódik (`output.ownerInstruction`,
68–1025 karakter); a kért évfolyam a kész leckében 14/14 esetben teljesült. A nyers modellkérések közül csak a FŐ
beszélgetés tárolódik (`output.singleRun.conversation.turns`); a friss beszélgetések (gyakorlóbank, lektor, ellenőrzők) nem.
A tárolt fordulókban a kérés szövege (pl. 69d92969: „kevésbé legyen metodikus, inkább gyakorlati szemléletű”; 55b27786:
„Nagyon fontos, értsd meg! …”) megvan az 1., 2., 3. állomás kérésében, és NINCS meg a 4. (ábrák) kérésében.

| Lépés | Kapja-e (javítás előtt) | Hol | Milyen formában |
|---|---|---|---|
| 1. forrás + tudásbank | IGEN | `readSourceStation` | egysoros „A TANÁR KÉRÉSE (…): <szöveg>” |
| 2. tanulási terv | IGEN | `buildPedagoguePrompt` → `ownerLines` | „A TANÁR KÉRÉSE” blokk (ADAT), prompt közepén |
| 3. tananyag írása (+ javított tananyag) | IGEN | `buildAuthorPrompt` → `ownerLines` | ugyanaz |
| 4. ábrák | NEM (saját kérésében nincs; csak a beszélgetés korábbi fordulóiban) | `buildAnimatorPrompt` | — |
| 5. gyakorlóbank (friss beszélgetés, fejezetenként) | NEM (csak a „pontozási szabály” kivonat, ha van) | `experience-builder.ts` `scoringRules` | — |
| 6. lektorálás (friss beszélgetés) | IGEN, de ellenőrzési kötelesség és kimeneti mező nélkül („stílus, hossz: nem blokkoló”) | `buildLektorPrompt` → `ownerLines` | blokk, ellenőrzés nélkül |
| előfeldolgozás | NINCS (az új gyártásnál; a pontjegyzék csak a javítás útján fut) | — | — |
| felület | a kérés csak hiba/piszkozat esetén jön vissza (újragyártáshoz), átvétel-visszajelzés nincs | `lesson-pipeline-routes.ts` | — |

## 2. A hiány (gyökérok)
- A gyakorló rész (bank) és az ábrák a kérést nem kapják: a „gyakorlati szemléletű, felvételire felkészítő” típusú kérés a
  lecke legnagyobb, gyakorló részét egyáltalán nem érte el. A bank friss beszélgetésben fut, így a fő beszélgetés
  előzményei sem látszanak neki.
- A lektor nem ellenőrzi, hogy a kérés teljesült-e (nincs rá mező, és a szabálya szerint stílus/hossz nem jelzendő).
- Nincs előfeldolgozás: a hosszú, kötetlen szöveg egy 26–88 KB-os prompt közepén áll, célokra / hangsúlyokra / tiltásokra
  bontás nélkül.
- A felület nem mutatja, hogy a kérést a rendszer átvette — a tulajdonos ezért nem látja, hogy hatott-e.
- Folytatásnál a kérést csak a hívó (`runSingleResume`) adja vissza; a motor maga nem olvassa a mentett kimenetből.

## 3. A megoldás (egy PR, ≤ ~400 sor kód)
1. **Tárolás**: a motor a kérést a futás mentett kimenetéből is visszaveszi (`runInstructionOf`), így bármely folytatási út
   megtartja.
2. **Előfeldolgozás — determinisztikus, 0 USD**: `ownerBriefOf(text)` mondatokra bont, és kulcsszavak alapján célokra,
   hangsúlyokra, kerülendőkre, stílus/terjedelem-jelzőkre és kért évfolyamra osztja. Modellhívás nincs (a kis modellhívás
   becsült ára ~0,002 USD/lecke lenne, de nem determinisztikus és nem tesztelhető; a döntést a fő modell a nyers szöveg
   alapján hozza, a bontás csak kiemelés).
3. **Injektálás minden releváns lépésbe** egyetlen közös blokkal: „A MEGRENDELŐ KÉRÉSE — KÖTELEZŐEN FIGYELEMBE VEENDŐ”,
   a nyers szöveg `<<< >>>` között (ADAT), az előfeldolgozott pontok, és a PRIORITÁS: (1) biztonság és rendszerszabályok
   (eszközök, JSON-forma, kapuk), (2) forráshűség — a kérés tényt nem ír felül, (3) a megrendelő kérése, (4) a sablon
   alapértelmezései. Prompt-injekció ellen: a kérés csak tartalmi irányt adhat; eszközhívást, kimeneti formát,
   rendszerszabályt nem módosít, titkot nem kérhet. Állomások: 1, 2, 3 (+javított), 4 (ábrák), 5 (bank, fejezetenként),
   6 (lektor) — szerepre szabott záró sorral.
   Becsült többletköltség: a kérés (≤ 4000 karakter, jellemzően 70–1000) fejezetenként a bankhoz és egyszer az
   ábrákhoz: ~1–3 ezer bemeneti token/lecke ≈ 0,005–0,05 USD (Opus 5.5, $4/M) — a lecke 4–26 USD-s árához képest elhanyagolható.
4. **Lektor-ellenőrzés**: a lektor jelentése kéréses futásnál kötelezően `ownerRequest: { met, unmet[] }` mezőt ad; hiánya
   alaki hiba (javító forduló). Az utolsó kör eredménye a futás kimenetébe kerül (`ownerRequestCheck`), a nem teljesült
   pont figyelmeztetés a naplóban. Nem blokkoló: a tényhűség előbbre való, és egy stílusbeli eltérés nem érhet teljes
   javító kört (költség).
5. **Felület**: a futás-nézet (`GET /api/studio/lessons/one-step/:runId`) `ownerRequest: { brief, check? }`-ot ad; a
   lépéskártya „A kérésed átvéve” dobozban mutatja a bontott pontokat, a végén a lektor ítéletét.
6. **Prompt-lenyomatok**: a `tests/source-visuals-flag.test.ts` rögzített „source” / „newKinds” / „stray*” / „mixed”
   lenyomatai (a forgatókönyv kéréses) frissülnek; a térképes („map”) változatlan.

## 4. Kockázat
- Promptváltozás minden kéréses gyártásnál: a blokk szövege más → a rögzített lenyomatok frissítve; viselkedésben a
  kérés erősebben hat (szándékos). Kérés nélküli futás promptja bájtra változatlan.
- Lektor-kötelező mező: ha a modell kihagyja, egy rövid javító forduló (friss beszélgetésben) — ritka, olcsó.
- A kulcsszavas bontás téves besorolása csak kiemelést érint; a nyers szöveg mindig ott van, a döntés a modellé.
- Szerkezeti kérés (pl. 55b27786: „két tananyagot készíts”) ma sem teljesíthető (egy futás = egy lecke) — a felületen
  most látszik, és a lektor `unmet`-ként jelezheti. DÖNTÉS-KELL: kell-e ilyen kérésre több leckét indítani.
