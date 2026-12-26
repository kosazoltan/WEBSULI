# STUDIO-TERKEP-EVFOLYAM-JAVITAS — a tananyagtérkép (forrásjegyzék) évfolyamának javítása a Stúdióban

Feladat-DB: `STUDIO-TERKEP-EVFOLYAM-JAVITAS` (origin: FELKESZ E vizsgálat 12-05). Kapcsolódó: `EGYFUTAS-EVFOLYAM-KERES-KAPU`
(ág `fix/egyfutas-evfolyam-kapu`, 3188f35e — még nem olvadt be): az újragyártás / térképről indítás / folytatás MEGÁLL, ha a
kérés kifejezett évfolyama eltér a betöltött térképétől. Ehhez kell a tulajdonosnak egy út, amivel a térkép évfolyamát javítja.

## Háttér (mért, kód: main 3848e896)

- 2dc12886 („Kristóf Matek – Összefoglaló lecke”): 7–8. osztályos forrásból 4. osztályos térkép (`c53973f8`) lett; minden
  újragyártás ezt örökli: `remakeAsSingleRun` / folytatás (`lesson-pipeline-routes.ts` `/drafts/:jobId/remake`, `/continue`) és
  `/lessons/from-map/:mapId` a térkép `knowledge_maps.classroom` mezőjét használja (`engine.ts` `map.meta.classroom`,
  `pipeline-store.ts` `meta.classroom`).
- Ma NINCS végpont a térkép évfolyamának módosítására: `studioRouter` (`/api/studio`, admin-only) csak fogalmat szerkeszt,
  jóváhagy, újraellenőriz, piszkozatot töröl.

## Séma — mi változik, mi nem (forrásjegyzék = `knowledge_maps` sor; a Stúdió „Haladó: forrásjegyzék” néven mutatja)

| Mező | Mit jelent | Javításkor |
|---|---|---|
| `classroom` | a CÉL-évfolyam: ennek a diákcsoportnak készül a lecke (0–12, `shared/classrooms.ts`) | **változik** |
| `updated_at` | utolsó módosítás | változik |
| `source_files` (fájlnév, fajta, kinyert szöveg, ábraleltár), `source_text` | az EREDETI forrás | változatlan |
| `classification` (`gradeRange`, `reason`, bizonyosság) | a gépi besorolás arról, milyen évfolyamú a FORRÁS maga | változatlan |
| `input_hash`, `model`, `created_by` | eredet / idempotencia | változatlan |
| `km_concepts` (idézet, `verbatim_ok`) | forrásból igazolt fogalmak | változatlan |
| `status`, `approved_by`, `approved_at` | kurátori jóváhagyás | változatlan |

Indoklás: a forrásjegyzék attól hiteles, hogy a forrást (fájlok, átirat, szó szerinti idézetek) és a forrás gépi
évfolyam-becslését változatlanul őrzi — ezek nem írhatók át. A `classroom` viszont nem a forrás tulajdonsága, hanem a gyártás
célja (kinek tanítjuk); a 2dc12886-esetben épp ez volt hibás. Ezért csak ez a mező változik, és a régi érték naplóba kerül.
A jóváhagyás marad: a jóváhagyási kapu (`canApprove`) csak a fogalmakat nézi (forrás-igazolás, átnézés) — azok nem változnak;
a jóváhagyás elvétele csak egy felesleges újra-jóváhagyó kattintást kérne a térképről indításhoz (`from-map` csak jóváhagyott
térképről indul). A `single-run` tartalmi lenyomata (`singleRunMapHash`) nem tartalmazza az évfolyamot, így ugyanarra a forrásra
a javított térkép jön vissza (ez a kívánt).

## Döntés

1. **Végpont:** `PATCH /api/studio/maps/:id/classroom`, törzs `{ "classroom": <egész 0–12>, "expectedClassroom": <egész 0–12> }`. A `studioRouter`-en (a meglévő
   `studioRouter.use(isAuthenticatedAdmin)` minta): belépés nélkül 401, nem-admin 403 (a kezelő le sem fut).
2. **Validáció:** csak egész szám 0–12 (szöveg, tört, hiányzó, tartományon kívüli → 400, magyar üzenet). Nem létező térkép → 404.
3. **Írás:** feltételes `UPDATE knowledge_maps SET classroom = <új>, updated_at = now() WHERE id = <id> AND classroom = <régi>`
   A szerkesztés megnyitásakor látott évfolyam az `expectedClassroom`. Ha a mentés előtt vagy közben változott, a szerver 409-et ad, a szerkesztő bezárja az űrlapot és frissíti a térképet. Egyező kiinduló és célértéknél 200 `unchanged: true` érkezik, írás és napló nélkül.
4. **Napló (audit sor):** `[STUDIO] Térkép évfolyama módosítva: <id> <régi>. → <új>. osztály (admin <userId>, állapot <status>)`
   (`logger.info`, Render-napló). Külön audit-tábla a sémában nincs — új tábla migrációt kérne, ami e tételben tilos/nem kell.
5. **Stúdió-UI:** a térképnézet (`KnowledgeMapEditor`, „Haladó: forrásjegyzék és ellenőrzés” → térkép) fejlécében
   „Évfolyam módosítása” gomb — jóváhagyott térképen is (épp az a gyakori eset). Választó (0–12, `CLASSROOMS` felirat) +
   „Mentés” / „Mégse”; siker után a térkép és a lista frissül, üzenet: az újragyártás és a térképről indított gyártás mostantól az
   új évfolyammal megy.
6. **Megállító üzenet linkje:** a megállító üzenet (`requestedClassroomMismatch`) a még be nem olvadt EGYFUTAS-ágban van — ettől
   NEM függünk; a javítás útja a térképnézet gombja. A link az EGYFUTAS-ág beolvadása után külön kis szeletben adható (a futás
   hibaállapota ma nem hordozza a térkép azonosítóját).
7. **Nincs migráció**, nincs új tábla/oszlop, nincs promptváltozás, nincs modellhívás.

## Elfogadás

- [ ] admin `PATCH … { classroom: 7, expectedClassroom: 4 }` egy 4-es térképen → 200, `classroom: 7`, `previousClassroom: 4`, egy feltételes írás, egy naplósor.
- [ ] érvénytelen évfolyam (−1, 13, 7.5, "7", hiányzó) → 400, írás nélkül.
- [ ] nem létező térkép → 404; közben módosult → 409; azonos évfolyam → 200 `unchanged`, írás és napló nélkül.
- [ ] nem-admin → 403, belépés nélkül → 401 (a valódi `studioRouter`-en); az útvonal a `studioRouter`-en van.
- [ ] Stúdió: térkép megnyitása → „Évfolyam módosítása” → 7 → Mentés → a fejléc „7. osztály” (E2E, mockolt API).
- [ ] a forrás mezői (fájlok, átirat, besorolás, fogalmak, jóváhagyás) nem változnak.
