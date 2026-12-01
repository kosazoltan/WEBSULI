# Terv: TGM S6c-2b — a négy ábrafajta paraméter-alakja a gyártó promptjában (P-030)

Szülőterv: `docs/specs/2026-11-20-tgm-valtozatossag-abrak.md` 14. szakasz („S6c-2”); előző szelet:
`docs/specs/2026-11-29-tgm-s6c2a-sav-abrak.md` (PR #701, `1fadb861`). Minta: TGM S3a-1a
(`docs/specs/2026-11-29-tgm-s3a1a-forras-fajtak-hirdetese.md`, PR #678 — `SOURCE_VISUAL_PARAMS_CONTRACT`).
Követelmény: P-030 „A leckék ne legyenek monotonok”. Feladat-DB: P-030-S6C2B.

## Mért tény (2026-11-29, főág `a061a950`)

- A `fraction`, `map`, `wordBuilder`, `sentenceParts` a `PROMPT_ANIM_KINDS`-ban HIRDETETT fajta, de a paraméter-alakjuk nincs a
  `VISUAL_PARAMS_CONTRACT`-ban és nincs Zod-sémájuk a `VISUAL_PARAM_SCHEMAS`-ban. A modell így csak találgathatná a mezőket — élesben 0
  előfordulásuk van.
- Az S6c-2a óta (#701) a négy fajtának sávszínű, tűrő megjelenítője van (`shared/variety-visual-layout.ts`:
  `fractionLayout(numerator, denominator)`, `spreadMapSpots(spots[{label,x,y}])` — x/y a doboz százalékában, balról / felülről,
  `wordBuilderView({parts, result})` — a program NEM képez összeolvasott szót, `sentencePartsView({parts})` — `"[szerep] szöveg"`).
- Az ábrakészítő tantárgyi ajánlósora (`subjectKindHintLine`, S6c-1) csak a leírt fajtát ajánlja; a matematika `fraction`, a
  nyelvtan / idegen nyelvek `sentenceParts` / `wordBuilder`, a történelem / földrajz / környezetismeret `map` ajánlása ezért ma kiesik.

## Hatókör (egy PR)

1. `shared/lesson-visual-params.ts`:
   - négy szigorú séma (`fractionParamsSchema`, `mapParamsSchema`, `wordBuilderParamsSchema` a `result` mezővel,
     `sentencePartsParamsSchema`) a megjelenítő korlátaival (`FRACTION_MAX_DENOMINATOR`, `MAP_MAX_SPOTS`, `WORD_MAX_PARTS`,
     `SENTENCE_MAX_PARTS`), külön `VARIETY_VISUAL_PARAM_SCHEMAS` táblában;
   - `VARIETY_VISUAL_PARAM_EXAMPLES` (fajtánként egy érvényes példa) és `VARIETY_VISUAL_PARAMS_CONTRACT` (a példák szó szerint);
   - `visualParamsContract(sourceVisuals, variety = false)`: KI változatosságnál bájtra a régi.
2. `server/studio/step-io.ts`: a szerzői katalógus (és így a séma-javító üzenet), az ábrakészítő és a fejezetenkénti ábratervező a
   futás változatossági állapotát (`effectiveLessonVariety()`) adja át; az ábrakészítő ajánlósora a bővített leírásból dolgozik,
   így a négy fajtát is ajánlhatja.
3. KI kapcsolónál (alapértelmezés tesztben / fejlesztésben, `STUDIO_LESSON_VARIETY=off` élesben) minden prompt bájtra a főágé — a
   `tests/source-visuals-flag.test.ts` rögzített főág-lenyomatai változatlanul zöldek.

## Eltérés a régebbi tervtől

- A szülőterv „Zod-séma a `VISUAL_PARAM_SCHEMAS`-ban” mondata helyett a négy séma külön táblába (`VARIETY_VISUAL_PARAM_SCHEMAS`) kerül.
  Indok: a `VISUAL_PARAM_SCHEMAS`-t a `visualParamProblems` a kapcsolótól függetlenül alkalmazza (ábrafolt-kapu, forrásfedettség), így
  a felvétel KI kapcsolónál is megváltoztatná a gyártás viselkedését (eddig elfogadott, tűrően rajzolt paraméter elutasítása). Ebben a
  szeletben a séma a szerződés példáinak őre; a kapuba kötése (csak BE kapcsolónál) külön döntés.

## Nem része

- A `process` / `timeline` új megjelenése, a kisfilm magas idővonala (S6c-2c, P-030-S6C2C); az SK2 `enforce` váltása.
- `renderedVisualTexts` bővítése (szóépítő `result`, objektum alakú mondatrész): a szerződés csak a `"[szerep] szöveg"` alakot
  hirdeti, ezt a címke-őr ma is olvassa.
- Fizetős élő gyártás (tulajdonosi tiltás) — a hatás mérése az S10 záró mérésében.

## Elfogadás (EARS)

- **B1** — WHEN a változatosság BE, THE szerzői katalógus, a séma-javító üzenet, az ábrakészítő és az ábratervező SHALL tartalmazni a
  négy fajta alakját az érvényes példával (`fraction — `, `map — `, `wordBuilder — `, `sentenceParts — `).
- **B2** — THE szerződés minden példája SHALL átmenni a szigorú sémán, és a séma SHALL elutasítani a megjelenítő korlátain túli
  értéket (25-ös nevező, 9 térképpont, `[szerep]` nélküli mondatrész).
- **B3** — WHEN a változatosság BE, THE ábrakészítő ajánlósora SHALL a matematikánál a `fraction`-t, a magyar nyelvtannál a
  `sentenceParts`-ot és a `wordBuilder`-t, a történelemnél a `map`-et is ajánlani.
- **K1** — WHEN a változatosság KI, THE négy prompt és a katalógus SHALL bájtra azonos lenni a bővítés előttivel (a
  `visualParamsContract(x)` = `visualParamsContract(x, false)`; a főág-lenyomatok változatlanok).
