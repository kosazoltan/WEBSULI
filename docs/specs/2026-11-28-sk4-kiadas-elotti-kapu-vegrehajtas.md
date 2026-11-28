# SK4 — kiadás előtti kapu (végrehajtás)

Terv: docs/specs/2026-11-18-tananyag-gyartas-minoseg-vegrehajtas.md (SK4 szakasz), docs/specs/2026-11-18-tananyag-gyartas-minoseg.md

## Eltérés a tervtől (mért okkal)

- A régi bátorító nyitás NEM tiltott minta: tulajdonosi döntés 2026-11-22 („NINCS LEVÁGÁS”).
- A `**` csak páratlan darabszámban hiba: a szövegmezők markdownt renderelnek (élő mérés: 5588 szándékos félkövér).
- A `___` kérdés-mezőben (question/q/prompt) és `try` blokkban megengedett (kiegészítős feladat; élő: 1065 szándékos).
- A forrásra utaló minták: „PDF”, „a forrás szerint”, „a feltöltött anyag/forrás/dokumentum/fájl/tananyag”. Az „oldalszám” és a
  puszta „feltöltött” kimaradt (élő téves találat: „páros oldalszámú sokszög”, programozásleckék). A `credit`, `svg` gépi mező.
- A kapu szinkron (a `GATE_REGISTRY` szinkron `GateFn`-t vár); a TTS-meglét külön aszinkron részellenőrzés (`releaseTtsCheck`).

## Lépések

1. `server/studio/gates/release-gate.ts`: `releaseGate` (séma, tiltott minták, szabály-verzió + lenyomat), `releaseTtsCheck`
   (en-GB szószedet szó + példamondat → `ttsAudioHash` → `ttsHas`), `FORBIDDEN_PATTERNS` indoklással.
2. `gates/config.ts`: `release: "enforce"`, `ttsPresence: "report"` (S8c előtt nincs szerveroldali hanggyártás).
3. `engine.ts`: a kapu az `upsertLesson` UTÁN, a `publishLesson` ELŐTT; bukás → `gateStop: { gate: "release" }`, `SingleRunError
   ("kiadási kapu")`, közzététel és javító forduló nincs; a kapu kivétele nem állít meg (gateErrors). `live.ts`: `ttsHas`.
4. Tesztek: `tests/release-gate.test.ts` (18), `tests/single-run-engine.test.ts` SK4 (bukás → nincs publikálás, modellhívás nem nő;
   report → közzétesz); az SK1-tesztek a `sourceCoverage` sorokra szűrnek.

## Élő mérés (2026-11-28, 263 publikált lecke, írásvédett)

A 2026-11-20 óta gyártott 18 leckéből 1 bukna („a forrás szerint” a tévhit-szövegben); a régi állomány 68 leckéje bukna (főleg
„a forrás szerint”, nyers URL) — a kapu csak az új gyártásra fut.
