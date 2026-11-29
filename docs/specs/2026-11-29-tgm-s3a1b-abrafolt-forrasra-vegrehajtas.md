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
