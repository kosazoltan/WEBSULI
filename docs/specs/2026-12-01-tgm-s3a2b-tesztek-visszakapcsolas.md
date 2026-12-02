# Terv: TGM S3a-2b — a tesztek ereje (vak J9) és a visszakapcsolás BE → KI (tt J8)

Követelmény: P-028. Feladat: P-028-S3A2B. Szülőterv: `docs/specs/2026-11-18-tananyag-gyartas-minoseg-vegrehajtas.md` „S3a” — „vak J9”
(451. sor) és „tt J8” (473. sor); előző szelet: `docs/specs/2026-12-01-tgm-s3a2a-forrasabra-normalizalas.md` (#740, beolvadt).

## Mért tény (2026-12-01, főág 05450287)

- **J9 — mutációs mérés** (`D:/tmp/s3a2b-mut.py`, 15 érintett tesztfájl, 220 teszt, alapállapot zöld). A szülőterv nevesített pontjain
  kézi mutáció → teszt-futás:
  - TÚLÉLTE (nincs teszt, amely megfogná): F8 (a telemetria-nézet „kirajzolhatatlan … kivéve” sora elhagyva); S13 (a `compareCards`
    külső `.strict()` elhagyva); S14 (táblacím 160 → 400); S18 (kártyacím 80 → 400, kártyapélda 160 → 400); S19 (dobozcím
    80 → 400); E4 (a „bounded” jelkészletéből a `*` elhagyva); E5 („opened” = mindig igaz, illetve a `*` elhagyva); E7 (a „–”
    gondolatjel a „bounded” jelkészletébe kerül — a „•” lista utáni „–” sor a listát bekezdéssé fordítaná).
  - MEGFOGTA már a meglévő teszt: P4 (`buildSchemaRetryUser` a kapcsoló nélkül — `source-visual-advertising.test.ts`), P5 (a lektor
    leltár-szabálya / hiánylistája — `source-visual-coverage.test.ts`), E4 („bounded” = mindig igaz), E7 (a „–” listajellé válik).
  - A vak ellenőr eredeti mutációs listája nincs a repóban — a pontokat a szülőterv szövege szerint értelmezem, és minden új teszt
    ereje saját mutációval igazolt.
- **J8 — visszakapcsolás:** a `runSingleLesson` a jóváhagyott / mentett tervet (`input.approvedOutline`, `resumePointOf(...).outline`)
  az `approvedOutlineOf`-fal veszi át, a `autofixOutlineVisuals` nélkül — a BE alatt írt `sourceVisualIds` / `skippedVisuals` KI
  állapotban is a szerző promptjába kerül. A mentett lecke (`resumePointOf`) a teljes `lessonSchema`-val olvasódik: a blokkok
  `sourceVisualId`-ja KI állapotban is megmarad és tovább megy (ábrakészítő, lektor, közzététel).

## Cél

1. **J8:** KI kapcsolónál (a futásra rögzített `visualsOn` hamis) a jóváhagyott és a folytatott terv forrástétel-mezői
   (`sections[].sourceVisualIds`, `skippedVisuals`) és a folytatott lecke blokkjainak `sourceVisualId` mezője a futás elején
   lekerül. BE állapotban semmi nem változik.
2. **J9:** tesztek, amelyek a fenti túlélő mutációkat megfogják (F8, S13, S14, S18, S19, E4, E5, E7).

## Nem cél

- A KI alatt folytatott, BE alatt írt lecke új fajtájú (`table` / `ruleBox` / `compareCards`) blokkjainak kivétele — a lejátszó
  KI állapotban is kirajzolja őket, a kivétel tartalomvesztés (külön döntés, ha kell).
- A tárolt leckék (`lessonSchema`) olvasása — az a megjelenítőé, változatlan.

## Elfogadás (EARS)

- **V1** — WHEN a futás KI és a jóváhagyott terv BE alatt írt forrástétel-mezőket hordoz, THE futás kérései SHALL betűre
  azonosak lenni a mezők nélküli terv kéréseivel.
- **V2** — WHEN a futás KI és a folytatott job terve / leckéje forrástétel-mezőt hordoz, THE kérések és a közzétett lecke SHALL
  azonosak lenni a mezők nélküli mentéssel folytatott futáséval.
- **V3** — WHEN a futás BE, THE terv és a lecke forrástétel-mezői SHALL megmaradni (a meglévő BE tesztek zöldek).
- **T1** — a fenti túlélő mutációk mindegyikét SHALL legalább egy teszt megfogni (mutációs újramérés a kódcommit után).
