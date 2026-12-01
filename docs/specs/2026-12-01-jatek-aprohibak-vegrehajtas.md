Terv: `docs/specs/2026-12-01-jatek-aprohibak.md`

# Játék-apróhibák (G-4) — végrehajtás

1. RED: `client/src/game-engine/game-test-hooks.ts` (`GameForcePatch.raiderAt`), `client/src/lib/speedMath/core.ts`
   (`forceRaiderAt(nx, ny)` teszt-kampó, a játékmenet nem hívja), `client/src/pages/SpeedQuizMath.tsx` (a `forceState` kezeli);
   `tests/speed-math-play.spec.ts`: „#111” eset — a jó drón közepére fosztogató, majd valódi érintés a drón közepére → válasz.
   Mérés a javítás előtt: bukik (a lenyomás lövés lett, `questionsAnswered` nem nő).
2. GREEN: `SpeedQuizMath.tsx` — a drón `pointerTapHandlers`-éből az `onDown: raiderUnderFinger` kikerül (a segéd és a
   `RAIDER_CORE_PX` is, ha más nem használja).
3. #141: `tests/brainrot-sim.test.ts` `returnCapReached` kommentje.
4. Ellenőrzés: `speed-math-play.spec.ts` teljes, `npx tsc --noEmit -p .`, `npm run check:test`, eslint a változott fájlokra, preflight.

## Mérések (2026-12-01)
- RED (e83c8b59, javítás előtt): `test:e2e -- tests/speed-math-play.spec.ts -g "#111" --repeat-each 3 --workers=1` → 3/3 bukás
  („a drónra koppintás válasz”: várt 1, kapott 0 — a lenyomás lövés lett).
- GREEN (47c3079e) után az első futás a `kills`-mércén bukott (várt 0, kapott 2): a helyes válasz lézere SZÁNDÉKOSAN lelövi a közeli
  fosztogatókat (`core.ts` `applyOutcome`, `result === "correct"` → `damage`) — a mérce hibás volt, nem a javítás; a válasz-mérce
  (`questionsAnswered` +1, helyes) 5/5 zöld. A `kills`-állítás kikerült (a RED a válasz-mércén bukott, az megmaradt).
- Utána: `test:e2e -- tests/speed-math-play.spec.ts --repeat-each 2 --workers=2` → 10 passed; `tsc --noEmit -p .` 0;
  `check:test` 0; eslint a változott fájlokra 0; `node --test tests/brainrot-sim.test.ts` 19/19.

Állapot: kész — kapulánc, PR.
