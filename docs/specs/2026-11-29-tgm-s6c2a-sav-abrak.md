# Terv: TGM S6c-2a — a négy leíratlan ábrafajta sávszínű megjelenítője (P-030)

Szülőterv: `docs/specs/2026-11-20-tgm-valtozatossag-abrak.md` 14. szakasz („S6c-2”), TGM-végrehajtás S6c
(`docs/specs/2026-11-18-tananyag-gyartas-minoseg-vegrehajtas.md`). Követelmény: P-030 „A leckék ne legyenek monotonok”.

## Mért tény (2026-11-29, a főág kódja)

- P-030 szeletei a kódban: S5a (`lesson-feedback-openers.ts`), S5b (`lesson-opener.ts` `OPENING_FORMS`, `HERO_NAMES`), S6a / S6b
  (`lesson-section-shapes.ts` kiosztás, `tryKind`, `tryShareLow`; `lesson-band.ts` `BAND_VOICES`), S6c-1 (#540,
  `visual-kind-plan.ts`), SK2a (#664, `variety-metrics.ts`, `variety-measure.mts`), SK2b (#674, `gates/variety-gate.ts`, `report`)
  — mind beolvadt. Hiányzik: **S6c-2** (megjelenítők + a szerződés négy új alakja) és az SK2 `enforce` váltása (az S10 záró mérése
  után, tulajdonosi döntés).
- A `fraction`, `map`, `wordBuilder`, `sentenceParts` megjelenítője (`client/src/lesson-runtime/blocks/animate-blocks.tsx`)
  egyszerű dobozsor kódba írt színnel (`#10b981`, `bg-emerald-500`, `bg-sky-100`…), nem a sáv tokenjeivel. A négy fajta nincs a
  `VISUAL_PARAMS_CONTRACT`-ban, ezért élesben 0 előfordulásuk van — a megjelenítő cseréje a kiadott leckéken semleges.
- A régi `feat/tgm-s6c-v2` ág megjelenítője a vak kör leleteivel (L2 hamis összeolvasott szó, L3 áltört rossz egészrésze, L4
  egymást takaró térképpontok) nem olvadt be.

## Bontás (az S6c-2 három PR)

- **S6c-2a (ez a PR):** a négy fajta új, sávszínű megjelenítője + L2 / L3 / L4 javítás + böngészős mérőlecke és mérés. Prompt,
  szerződés, séma NEM változik.
- **S6c-2b:** a `visualParamsContract` négy új alakja (Zod-séma a `VISUAL_PARAM_SCHEMAS`-ban, a `result` mező a szóépítőnél) a
  változatossági kapcsoló mögött; a `subjectKindHintLine` így a négy fajtát is ajánlhatja; prompt-lenyomatok frissítése.
- **S6c-2c:** a `process` és a `timeline` új megjelenése csak jelölt leckén (V22, L1), a fejezet-kisfilm magas idővonala (L5).

## Cél (S6c-2a)

1. Új `client/src/lesson-runtime/blocks/variety-visuals.tsx`: tört (körcikk + egész-sávok + számláló / nevező, áltörtnél vegyes
   szám), térkép (számozott jelölők + jelmagyarázat), szóépítés (színezett szórészek „+” jellel), mondatrészek (színkódolt elemek
   szerepcímkével; azonos szerep = azonos tónus). Szín KIZÁRÓLAG CSS-osztályból (`.vv-*`, `lesson-design.css`), a sáv tokenjeiből
   (`--ws-accent`, `--ws-accent-2`, `--ws-accent-3`, `--ws-mark-*`, `--lesson-*`).
2. Tiszta elrendezés-logika `shared/variety-visual-layout.ts`-ben (node-teszttel mérhető):
   - L3 `fractionLayout(numerator, denominator)`: valódi egészrész és maradék (17/4 → 4 egész + 1/4); legfeljebb 5 teljes sáv,
     a többi egész szövegesen („… és még 2 egész”, a teljes sávok után); a kör a maradékot mutatja.
   - L4 `spreadMapSpots(spots)`: a jelölők a doboz arányában mérve legalább `MAP_MIN_GAP` távolságra kerülnek (determinisztikus
     széttolás, a dobozon belül), legfeljebb 8 pont.
   - L2 `wordBuilderView(params)`: összeolvasott szót a program NEM képez (a magyar illeszkedés — „kéz + -vel = kézzel” — miatt hamis
     lenne); eredmény csak a modell megadott `result` mezőjéből jelenik meg.
   - `sentencePartsView(params)`: `"[szerep] szöveg"` és `{ text, role }` alak; szerepenként állandó tónus.
3. Tűrő olvasás: hibás / hiányzó paraméter → ésszerű alapérték vagy üres ábra, sosem kivétel.
4. Mérőlecke: `/__lesson-runtime-probe?kinds=1` (szokásos) és `?kinds=max` (17/4, 8 egy helyre zsúfolt pont, 6 hosszú szórész,
   8 mondatrész); böngészős mérés `tests/variety-visuals.spec.ts` 360×640, 390×844, 844×390, 1280×800 nézetben.

## Nem cél

- A négy fajta promptba kerülése, séma, kapu (S6c-2b); `process` / `timeline` (S6c-2c); az SK2 `enforce`.

## Elfogadás (EARS)

- **V21a** — THE négy fajta megjelenítője SHALL kódba írt szín nélkül, a sáv tokenjeiből rajzolni (forrás- és CSS-vizsgálat).
- **V21b** — THE `?kinds=1|max` mérőleckén a négy nézetben SHALL NOT oldalszintű vízszintes görgetés, blokkból kilógó ábra, levágott
  szöveg vagy egymást fedő térképjelölő lenni.
- **L2** — WHEN nincs `result`, THE szóépítő SHALL NOT összeolvasott szót mutatni; WHEN van, SHALL azt mutatni.
- **L3** — WHEN a tört áltört (pl. 17/4), THE ábra SHALL a valódi egészrészt (4) és a maradékot (1/4) mutatni; 5 egész fölött a többit szövegesen.
- **L4** — THE széttolt jelölők páronkénti távolsága SHALL ≥ `MAP_MIN_GAP` lenni (8 azonos koordinátájú pontnál is).
- **Tűrés** — WHEN a paraméter hibás (szám helyett szöveg, hiányzó tömb), THE megjelenítő SHALL NOT kivételt dobni.
