# FLAKE-CLAUDE-STREAM-LIVENESS — végrehajtás

Terv: docs/specs/2026-12-06-flake-claude-stream-liveness.md

## Lépések

1. RED-mérés: a régi tesztfájl másolata 50× `node --import tsx --test` futással, CPU-terhelés alatt; bukások száma + bukó
   alteszt (mérőszkriptek: `D:/tmp/claudestream-meres*.sh`, `claudestream-terheles.mjs`, `claudestream-hog.mjs`).
2. Javítás (egyetlen tesztfájl): `virtualClock(t)` segéd (`t.mock.timers.enable({ apis: ["setTimeout", "Date"] })` +
   1 ms-os léptetés `setImmediate`-lecsorgatással), mind a 8 teszt `drive(p.chat(…))`-ot hív; keretek, szünetek, `idleMs`
   és ellenőrzések változatlanok.
3. Próbahiba (a javítás commitja után, tiszta munkafán): `thinkingProgressTracker` mindig `false` → A1+A3/A3 bukik;
   a tétlenségi őr kikapcsolva → A4-ek bukik; visszaállítás.
4. Zöld-mérés: az új fájl 50× ugyanazon terhelés alatt, 0 bukás.
5. `npm run check`, `npm run check:test` (`nehez.sh`), preflight, lánc-szkript generálása.

## Eredmények

| Mérés (50 futás, ha nincs más jelölve) | régi teszt | új teszt |
|---|---|---|
| Egymagos CPU-verseny (affinitás 1, terhelő 40 ms munka / 20 ms alvás, AboveNormal) | **2/50 bukás** (A3, „No stream data for 80ms”) | **0/50** (mind a 8 alteszt zöld) |
| 25 párhuzamos futás × 2 kör, 96 busy-loop szál (24 mag), `nehez.sh` | 0/50 | **0/50** |
| 48 busy-loop szál, soros futás, `nehez.sh` | 0/50 | — |
| 25 párhuzamos × 2, 48 szál | 0/50 | — |
| Teljes egységteszt-csomag párhuzamosan | 0/50 | — |
| 40 ms CPU-leállás a C→F ablakban (diagnosztika) | **50/50 bukás** (csak A3) | **0/50** |
| 20 ms CPU-leállás a C→F ablakban | 0/20 | — |
| 200 ms CPU-leállás a C→F ablakban | — | 0/20 |

Próbahiba (a javítás commitja után, visszaállítva):
- M1 gondolkodás-/aláírás-delta nem haladás → A1+A3 és A3 bukik.
- M2 minden blokk-vég haladás → review #212 (üres szövegblokk) bukik.
- M3 minden esemény (ping/metaadat) nullázza a határidőt → review #212 bukik.
- M4 a tétlenségi őr kikapcsolva → mindkét A4 és a review #212 bukik (a virtuális óra 10 s-os biztonsági határa jelez).

A kapunaplók (valós bukás, 2026-12-06): `D:/tmp/e2erepozar-gyors/c50d2a70…/unit-tests.log` (A3, 126,7 ms),
`D:/tmp/szorend-push.log` (bukó fájl: claude-stream-thinking-liveness.test.ts).
