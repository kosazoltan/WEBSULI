# TGM S3a-1b — az ábrafolt a forrásra kötve (végrehajtás)

Terv: docs/specs/2026-11-29-tgm-s3a1b-abrafolt-forrasra.md

Ág: `feat/tgm-s3a1b-visual-patch-forras`. Munkafa: `.claude/worktrees/s3a1b`. Feladat: P-028-S3A1B.

## Eltérés a régebbi tervtől (TGM-végrehajtás S3a 3–5. lépés)

- 5. lépés („`section-visuals.ts`: forráshoz kötött ábra mellett pótló `process` nem készül”): az `ensureSectionVisuals` már ma sem tesz
  ábrát olyan fejezetbe, ahol van `animate` blokk — a pótlás valódi oka a címke-tisztító, amely a forráshoz kötött blokkot eltünteti.
  Ezért a javítás a `stripUngroundedAnimateLabels` opciója (`sourceBoundIds`); a `section-visuals.ts` nem változik, a viselkedést
  a `section-visuals.test.ts` a teljes lánccal (tisztító → pótló) rögzíti.
- 3/a („nem létező azonosító → a mező törlődik”): csak megadott leltárnál — leltár nélkül a meglévő hívók (pl. tesztek) az
  azonosítót ellenőrzés nélkül kapják vissza, mint eddig.
- 4/a `telemetry.visuals` csak BE kapcsolónál és nem üres leltárnál íródik: a KI futás telemetriája bájtra a főágé marad (vak B1).
  A mező alakja bővül: `fixRound` (volt-e javító forduló) és `failure` (a „nem illeszthető” ág oka — 4/c).
- A javító forduló kulcsa `A PROGRAM ELLENŐRZÉSE (ábrajavítás)` (a forráspótlás mintájára), a mérés az `ábrák` állomáson `fix: true`.

## Lépések

1. docs (ez a két fájl).
2. RED: `tests/visual-patch.test.ts` (E1–E3), `tests/section-visuals.test.ts` (E4), `tests/single-run-engine.test.ts` (E5–E6),
   `tests/run-telemetry.test.ts` (nézetsor).
3. Kód: `visual-patch.ts`, `grounding.ts`, `engine.ts`, `run-telemetry.ts`, `single-run/telemetry.ts`.
4. Futtatás: a fenti tesztfájlok + `source-visuals-flag`, `npm run check:test`, `tsc`, eslint az érintett fájlokon.

## Review #688 javításai (11 szál, mind érvényes)

- A javító kérés az AKTUÁLIS (első folt utáni) blokksort is tartalmazza, az `after` / `replace` arra vonatkozik (Codex, Vercel).
- A `telemetry.visuals.dropped`-ból csak a ténylegesen pótolt első körös sor kerül ki (a beillesztett, azonos azonosítójú blokkok
  száma nőtt); a 12 fölötti, ki nem kért vagy ki nem javított kiesés az eredeti okkal marad (Codex, Vercel, Sourcery).
- A javító foltból csak a kért azonosítójú ábrák illesztődnek (`onlyRequestedVisuals`), a többi kiesés „nem kért ábra” okkal.
- A sikertelen javító forduló (levágott / nem JSON / nem illeszthető) oka a `failure` mezőbe kerül.
- A címke-tisztító kivétele csak az illesztő által forráshoz kötöttként ELFOGADOTT ábrák azonosítója (`boundIds`), nem a teljes
  leltár — a szerző saját, forrás-azonosítós blokkja a régi mércével mérődik.
- A tétel saját fogalmai (ha vannak) és az ábra jelölt fogalmai közt átfedés kell a forráshoz kötéshez.
- Ugyanarra a blokkra több csere: a felülírt ábra kiesésként látszik.
- A forrásábra feliratainak korpusza a tétel leíró mezőit is tartalmazza (cím, kép / kártya tárgya, diagram leírása, feladat képei).
