# Végrehajtási jegyzet — P-030-SK2-ENFORCE

Terv: docs/specs/2026-12-02-p030-sk2-variety-enforce.md

## Lépések

1. Docs.
2. RED: `tests/variety-gate-enforce.test.ts` — alapérték `enforce`; egyhangú (mintától eltérő) lecke nem publikálható, a javítókör
   előtte lefut; javított lecke közzétéve; közzététel előtti tiltás `gateStop`-pal; `report` felülírás régi viselkedés.
3. Kód: `gates/config.ts`, `single-run/engine.ts` (`varietyGate` injektálható dep a teszthez, mint a `releaseGate`).

## Mérések

(kitöltendő)

## Eltérés a tervtől

Nincs.
