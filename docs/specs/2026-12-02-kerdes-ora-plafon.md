# Közös játékhurok — a kérdés-óra a játékidővel azonos plafonnal lép (kanban #114, P-016)

Dátum: 2026-12-02.

## Mért hiba
A meghajtók (`frame(realDtMs, paused)`) két órát léptetnek: a kérdés-órát (`clock`: ezzel jár le a kérdés ablaka, a menet-óra,
a megoldás-kijelzés) a lapról kapott valós képkocka-idővel (a lap `Math.min(250, …)`-szel vágja), a játékidőt a fix lépésű
hurok (`game-engine/play/loop.ts`), amely képkockánként legfeljebb 5 × 1/60 s = 83,3 ms-ot léptet. ~12 fps alatt a kettő
szétcsúszik. Mérve (`tests/game-clock-cap.test.ts`, main): 4 fps-en 6 s alatt a kérdés-óra 6000 ms, a játékidő 2000 ms;
7 fps-en 6000 / 3500 ms — a kérdés ablaka a világhoz képest 1,7–3× gyorsabban fogy (a döntési idő a világban rövidebb, a lejárat
hibázottnak számít).

## Megoldás
`loop.ts`: `MAX_FRAME_REAL_MS` (= 5 × `SIM_STEP_MS`, a hurok képkockánkénti plafonja) és `capFrameMs(dt)`. Minden meghajtó
(Aszteroida, Brain Rot, Gyorsszámolás-torony, Kockavadász-bánya) és a saját órás lapok (Szólétra, PlayLab) ezzel vágják a
képkocka-időt, így ~12 fps alatt az egész játék egyenletesen lassul (a két óra együtt halad), felette semmi nem változik.
A Tornádó a kérdés-órát a sim-lépésben lépteti (már egy órája van). A Szökőár meghajtóját a `fix/szokoar-tema-es-sebesseg` ág
cseréli (`lib/tsunami/water.ts`) — ott a beolvadás után külön szelet (feladat-DB: K114-SZOKOAR).

## Elfogadás
- `tests/game-clock-cap.test.ts`: 4 / 7 / 30 / 60 fps-en a kérdés-óra és a játékidő eltérése ≤ 2 lépés mindhárom meghajtón.
- A meglévő sim- és mag-tesztek zöldek (a sim 60 Hz-en fut, a plafon alatt).
