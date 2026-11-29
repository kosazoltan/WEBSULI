# TGM S3a-1a — a forrás-ábrafajták hirdetése a gyártó promptjaiban (BE kapcsoló + leltár mellett)

Követelmény: P-028 („A lecke tartsa meg a forrás-PDF ábráit”). Szülőterv: `docs/specs/2026-11-18-tananyag-gyartas-minoseg.md`
(S3 — „Ábrakészítő a forrásra kötve”), végrehajtás: `docs/specs/2026-11-18-tananyag-gyartas-minoseg-vegrehajtas.md` („S3a” szakasz,
B1 / J8 / J11 / vak B1 / tt J7 teendők).

## Miért most, mi hiányzik (mérve a főágon, 2026-11-29)

- A forrás vizuális leltára (S1), a megjelenítők (S2a, S2b) és a fedettségi kapu `report` módban a főágon vannak (#515, #533, #535),
  a modellkimenet határa BE kapcsolónál elfogadja az öt új fajtát (`modelBlockSchema(true)`).
- DE a gyártó (szerző, ábrakészítő, fejezetenkénti ábratervező) promptja a `PROMPT_ANIM_KINDS` listából sorolja az ábrafajtákat, és
  ebben a `table` / `ruleBox` / `compareCards` / `decisionTree` / `pictureCards` NINCS benne, a paraméter-alakjuk sincs a
  `VISUAL_PARAMS_CONTRACT`-ban (őr: `tests/studio-author-catalog.test.ts`). Így BE kapcsolónál a modell a leltár táblázatát nem tudja
  táblázatként visszaadni — a fedettség a hirdetés hiányát méri, nem a gyártó képességét (tt J7). Ez a P-028 első blokkolója.

## Hatókör (S3a-1a — egy PR)

1. `shared/lesson-schema.ts`: `PROMPT_SOURCE_ANIM_KINDS` (az öt forrás-fajta; a `sourceImage` SOHA) és `promptAnimKinds(sourceVisuals)`.
2. `shared/lesson-visual-params.ts`: `SOURCE_VISUAL_PARAMS_CONTRACT` — az öt fajta paraméter-alakja érvényes példával (a példák a
   szigorú sémán átmennek — teszt), plusz a szabályok: nincs `**kiemelés**` cellában / pontban / kártyasorban (J8); a nagy tábla
   bontása kisebb táblákra / kártyákra (J11); a `SOURCE_TABLE_BLOCK_ROWS`-nál hosszabb forrástábla több, azonos `sourceVisualId`-jú
   blokkra (minden sor a fejléc hosszában). `visualParamsContract(sourceVisuals)`.
3. `server/studio/step-io.ts`: a szerzői katalógus (`authorBlockCatalog`), a séma-javító üzenet (`buildSchemaRetryUser`), az
   ábrakészítő (`buildAnimatorPrompt`) és a fejezetenkénti ábratervező (`buildSectionDesignerPrompt`) a bővített listát és szerződést
   kapja, ha a promptba kerülő térképen van rajzolható forrástétel (`map.visuals`, a `photo` nélkül — ugyanaz a feltétel, mint a
   `sourceVisualsBlock`-é; a motor KI kapcsolónál a térképre nem tesz leltárt, így ez a kapcsoló + leltár együttes feltétele).
   Az ábrakészítő és a tervező szabálya: ELŐSZÖR a fejezethez rendelt forrástételek a megfelelő fajtával és `sourceVisualId`-val
   (`table` → table, `process` → process, `decisionTree` → decisionTree, `ruleBox` → ruleBox, `pictureCard` / képes `exercise` →
   pictureCards, `diagram` → a legjobban illő fajta vagy illustration; a `colorCode` a `headerTones` / `tone` mezőkbe), csak utána új
   ábra; a forráshoz kötött ábra nem számít a „legfeljebb 2” korlátba, fejezetenként összesen legfeljebb 4 (a folt-séma ma is 4-et enged).
4. KI állapotban (nincs leltár a térképen) MINDEN prompt bájtra a főágé — a `tests/source-visuals-flag.test.ts` főág-lenyomatai és a
   `studio-author-catalog` két listája változatlanul zöld.

## Nem része (külön szelet, feladat-DB: P-028-S3A1B)

- `visual-patch.ts`: megalapozási korpusz a tétel szövegével, a „felirat nevezze meg a fogalmat” szabály kihagyása forráshoz kötött
  ábránál, `dropped[]` okkal; `engine.ts`: `telemetry.visuals`, egy célzott javító forduló; `section-visuals.ts`: nincs pótló `process`.
- S3a-2 (normalizálás, tesztek ereje, tt J8), S3b (szókeret, szerző, lektor, bank), SK1c (`enforce`), S10/1 mérés (fizetős — nem itt).
- A `role-skills.ts` animator skill „legfeljebb 2” mondata nem változik (mindig aktív szerep-skill: változása minden futás
  lenyomatát mozgatná); a BE-szabály a promptban mondja ki a kivételt.

## Elfogadás

- E1: BE + leltár: mind a négy prompt felsorolja az öt fajtát, és mindegyik alakját tartalmazza; a `sourceImage` sehol.
- E2: a szerződés minden példája átmegy a `VISUAL_PARAM_SCHEMAS` szigorú sémáján (alak ↔ séma egyezés).
- E3: J8, J11, tábla-bontás (`SOURCE_TABLE_BLOCK_ROWS` = 20 a szövegben) és az ábrakészítő „ELŐSZÖR a forrástételek” szabálya BE-n jelen.
- E4: KI (leltár nélkül, illetve csak `photo` tétellel): a négy prompt bájtra azonos a bővítés előttivel.
- E5: `tests/source-visuals-flag.test.ts`, `tests/studio-author-catalog.test.ts` zöld (főág-lenyomatok változatlanok).
