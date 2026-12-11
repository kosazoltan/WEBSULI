# EGYFUTAS-EVFOLYAM-KERES-KAPU — a kért évfolyam kikényszerítése az egyfutásos motorban

Feladat-DB: `EGYFUTAS-EVFOLYAM-KERES-KAPU` (origin: FELKESZ E vizsgálat 12-05). Kapcsolódó: `STUDIO-TERKEP-EVFOLYAM-JAVITAS`
(a térkép évfolyamának utólagos javítása — NEM ennek a szeletnek a része).

## Háttér (mért)

- 2dc12886 („Kristóf Matek – Összefoglaló lecke”): a 7–8. osztályos geometriai forrásból 4. osztályos lecke lett, mert a
  forrás-állomás az évfolyamot a modell találgatására bízta; a térkép (`c53973f8`) 4. osztályos maradt, és minden újragyártás
  (`remakeAsSingleRun`, from-map) ezt örökli (`D:/tmp/felkesz-studio-utmutato.md` E szakasz).
- Matek Aréna („10-es átlépés”): 2. osztályos tartalom, a fájlkártya 3. osztályt mutatott.
- Kód (main 3848e896): `source/server/studio/single-run/engine.ts:466` csak a 0–12 tartományt nézi; a tulajdonosi kérés
  évfolyamát (`explicitClassroomOf`, `source-corrections.ts:99`) csak a javító út (`structured-improvement.ts:191`) használja.

## Hol tér el ma az évfolyam (kérés → terv → publikálás)

| Lépés | Az évfolyam forrása ma | Eltérés |
|---|---|---|
| 1. forrás-állomás (`readSourceStation`) | a modell `classroom` mezője | a kérés „2. osztályos …” szövege nem köti |
| térkép mentése (`saveMap`) → forrásjegyzék, katalógus-illesztés (`knowledgeMap`), sorozat, nyitóforma | a térkép `classroom`-ja | az 1. lépés hibáját örökli |
| meglévő térképről / újragyártás / folytatás (`input.mapId`) | a gondozott térkép `classroom`-ja | a kérés évfolyama nem számít |
| 3. szerző → `publishable.classroom` → `publishLesson` (lecke + fájlkártya) | a szerző-modell `classroom` mezője | a térképtől is eltérhet |
| kérés-felismerés (`explicitClassroomOf`) | — | „7.-eseknek” (főnév nélküli sorszámos alak) nem ismert fel |

## Döntés (a meglévő kapuk mintájára)

1. **Új forrásnál javít:** ha a kérés kifejezett évfolyamot nevez meg, a forrás-állomás elfogadott térképe a KÉRT évfolyamot kapja
   (determinisztikusan, javító forduló és fizetős hívás nélkül; naplózva). Minta: a javító út (`structured-improvement.ts`:
   `owner.classroom = asked`) és az `acceptedClassroom` szabály („a modell évfolyama csak akkor, ha egyezik a tanár által
   írttal”). Kért évfolyamnál a hiányzó / érvénytelen modell-évfolyam sem indít javító fordulót.
2. **Meglévő térképnél megáll:** ha a kérés kifejezett évfolyama eltér a betöltött térképétől (from-map, újragyártás,
   folytatás), a futás a job létrehozása és minden modellhívás ELŐTT megáll érthető magyar üzenettel (`SingleRunError`
   „évfolyam”), mert a gondozott, jóváhagyott térkép évfolyamát csendben átírni vagy a leckét a térképtől eltérő évfolyammal
   kiadni a forrásjegyzéket hamisítaná (a térkép-javítás a `STUDIO-TERKEP-EVFOLYAM-JAVITAS` tétel). A Stúdió a hibaszöveget
   megjeleníti (`lesson-pipeline-routes.ts` `updateRun(… error: error.message)`).
3. **Végkapu javít:** kért évfolyamnál a publikálandó lecke `classroom`-ja a kért évfolyam (a szerző-modell eltérése
   determinisztikusan felülírva, naplózva) — így a lecke, a fájlkártya és a térkép egyezik.
4. **Évfolyam nélküli kérésnél** a viselkedés változatlan (nincs megállás, nincs felülírás).
5. Felismerés: a `N.-eseknek` / `N.-osoknak` (pontos sorszám + többes részes eset) alak évfolyam; a pont nélküli „5-ösöknek”
   NEM (iskolai jegy is lehet), az eddigi mért hamis találatok (audit 2026-09-24) változatlanul kizárva.

## Elfogadás

- [ ] „2. osztályos …” kérés, a modell 3-at ad → a térkép és a publikált lecke 2, nincs javító forduló.
- [ ] „7.-eseknek …” kérés → 7 (felismerés + kikényszerítés).
- [ ] évfolyam nélküli kérés → a modell évfolyama marad, a futás nem áll meg.
- [ ] meglévő 3. osztályos térkép + „2. osztályos” kérés → megáll az „évfolyam” állomással, modellhívás és job nélkül.
- [ ] a szerző eltérő `classroom`-ja kért évfolyamnál felülírva a publikáláskor.
- [ ] promptok bájtra változatlanok (nincs lenyomat-frissítés).
