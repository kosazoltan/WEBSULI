# P-028-SOURCEFILE-URES — végrehajtás

Terv: docs/specs/2026-11-30-p028-sourcefile-ures.md

Ág: `fix/p028-sourcefile-ures`. Munkafa: `.claude/worktrees/srcfile`.

## Eltérés a tervtől

- A fogalmak útja (egy fájlnál bármely név a fájlé) helyett a leltárnál csak a hiányzó / üres név pótlódik: a meglévő mutációs teszt
  (`tests/source-visuals.test.ts`, „nem létező forrásfájl: masik.pdf” egy fájlnál) szándékosan őrzi, hogy a kitalált név hibajelzés.

## Lépések

1. docs (ez a két fájl).
2. RED: `tests/source-visuals-egyfajl.test.ts` + `tests/fixtures/s10-forrasleltar-egyfajl.json` (a modell S10-ben tárolt nyers
   `visuals` válasza, törtek + szavak szerkezete; fizetős generálás nélkül).
3. Kód: `shared/source-visuals.ts` — egyfájlos pótlás üres / `null` / szóköz névre is.
4. Futtatás: az új teszt + `source-visuals`, `source-coverage-gate`, `source-image-crops`, `npm run check:test`, `tsc`, eslint,
   `no-lookbehind-client` (shared változik).

## Állapot

- Élő ellenőrzés: a következő élő egyfájlos PDF-generálásnál `telemetry.visuals` dropped = 0 `sourceFile` okkal.
