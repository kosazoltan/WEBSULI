# FLAKE-CLAUDE-STREAM-LIVENESS — végrehajtás

Terv: docs/specs/2026-12-06-flake-claude-stream-liveness.md

## Lépések

1. RED-mérés: a régi tesztfájl másolata 50× `node --import tsx --test` futással, párhuzamos CPU-terhelés alatt
   (`D:/tmp/claudestream-terheles.mjs`, 48 busy-loop worker-szál 24 magon), `nehez.sh` alatt; bukások száma + bukó alteszt.
2. Javítás (egyetlen tesztfájl): `virtualClock(t)` segéd (`t.mock.timers.enable({ apis: ["setTimeout", "Date"] })` +
   1 ms-os léptetés `setImmediate`-lecsorgatással), mind a 8 teszt `drive(p.chat(…))`-ot hív; keretek, szünetek, `idleMs`
   és ellenőrzések változatlanok.
3. Próbahiba (a javítás commitja után, tiszta munkafán): `thinkingProgressTracker` mindig `false` → A1+A3/A3 bukik;
   a tétlenségi őr kikapcsolva → A4-ek bukik; visszaállítás.
4. Zöld-mérés: az új fájl 50× ugyanazon terhelés alatt, 0 bukás.
5. `npm run check`, `npm run check:test` (`nehez.sh`), preflight, lánc-szkript generálása.

## Eredmények

(a mérések után kitöltve)
