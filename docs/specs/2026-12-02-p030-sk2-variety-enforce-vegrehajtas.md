# Végrehajtási jegyzet — P-030-SK2-ENFORCE

Terv: docs/specs/2026-12-02-p030-sk2-variety-enforce.md

## Lépések

1. Docs.
2. RED: `tests/variety-gate-enforce.test.ts` — alapérték `enforce`; egyhangú (mintától eltérő) lecke nem publikálható, a javítókör
   előtte lefut; javított lecke közzétéve; közzététel előtti tiltás `gateStop`-pal; `report` felülírás régi viselkedés.
3. Kód: `gates/config.ts`, `single-run/engine.ts` (`varietyGate` injektálható dep a teszthez, mint a `releaseGate`).

## Mérések

- RED (`56ba1f93`): `tests/variety-gate-enforce.test.ts` → 3/7 (az alapérték `report`; tiltás és javítókör nincs; a
  `jelzés:` / `report` / kapuhiba őrök már a régi kódon is zöldek).
- Kód után: 7/7; a változatossági, egyfutásos motor, kapu- és mutációs tesztfájlok (13 fájl) 219/219.
- `lesson-variety-paths.test.ts`: 11 teszt a tiltó alapértékkel megállt (a mintalecke szándékosan nem követi a kiosztott mintát —
  ezek a változatossági UTAKAT mérik) → a teszt `runDeps` alapja `gateModes: { variety: "report" }` (a 375. sor SK2b-sora is
  `report` módot vár); a tiltó ágat az új tesztfájl méri.
- `npx tsc --noEmit -p .` 0, `npm run check:test` 0, eslint a változott fájlokra 0 hiba (1 régi figyelmeztetés a
  `lesson-variety-paths.test.ts` 390. sorában, nem e PR-é).
- Élő hatás: a kapcsoló kódbeli alapérték → a merge utáni deployjal élesedik (Render/Vercel env-állítás nem kell).

## Mérés és kiegészítés (2026-12-06)

- 0 USD mérés (spec „Mérés a kapcsolás előtt”): téves jelzésarány 1/34 = 2,94% < 5% → a kapcsolás marad `enforce`.
- Ág frissítve `git merge origin/main`-nel (ütközés nélkül).
- Új tesztek a VALÓDI kapuval (stub nélkül): a kiosztott mintát követő, változatos lecke (try dragSort + check) közzétéve, változatossági
  javítókör nélkül; az egyhangú mintalecke (explain, example, animate, recap) javítókört kap a valódi eltérés-szöveggel, és nem publikálható.
- Teszt (`a4b4d394`): a két új teszt a meglévő kódon zöld (a RED a `56ba1f93`-ban volt); hibainjektálás: `variety: "report"` → 2/2
  új teszt bukik; a `varietyRepairProblems` kivétele a szerzői érvényesítőből → az egyhangú-lecke teszt bukik. Visszaállítva.
- Kód: csak a `gates/config.ts` megjegyzése (a mért feltétel); a kapcsoló már `enforce`.

## Eltérés a tervtől

Nincs (a mérés a tulajdonosi feltételt teljesíti).
