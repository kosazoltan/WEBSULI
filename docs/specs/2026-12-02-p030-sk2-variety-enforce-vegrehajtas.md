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

## Eltérés a tervtől

Nincs.
