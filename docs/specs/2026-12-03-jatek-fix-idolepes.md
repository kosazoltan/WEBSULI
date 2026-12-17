# JATEK-FIX-IDOLEPES — a játékidő lassú képkockánál is a valós idővel halad

Feladat-DB: JATEKTESZT-STABIL (al-szelet; brain-rot M9 844×390, speed-math-boss, brainrot-play időzítés).

## Probléma (mért / dokumentált)
A közös fix lépésű hurok (`client/src/game-engine/play/loop.ts`) képkockánként legfeljebb 5 lépést (5 × 16,7 = 83 ms) futtat,
a képkocka-időt viszont 250 ms-ra vágja (`maxFrameMs`). 12 fps alatt (83 ms-nál hosszabb képkockáknál) ezért a játékidő
lassabb a valós időnél (4 fps-en 1/3-ára esik), miközben a kérdés-óra / menetóra a valós képkocka-időből halad
(`tests/brainrot-core.test.ts` „Main CI 44095911311 utómunka” — „~7 fps alatt a kettő szétcsúszik … jegy — a közös hurok
kérdése”). Lassú telefonon így a gyerek döntési ideje rövidebb, a mozgás lassított.

A helyi E2E-ben (szoftveres WebGL, párhuzamos böngészők) ugyanez a lassított játékidő buktatja a valós időre váró
teszteket (brain-rot M9 844×390: a vadász 10 s alatt nem ér a ketrecbe; speed-math-boss: a megoldás-kijelzés + ritmus-szünet
nem jár le 10 s alatt).

## Döntés
A képkockánkénti lépésplafon alapértéke a képkocka-plafonból következik: `maxSteps = ceil(maxFrameMs / SIM_STEP_MS)`
(250 ms → 15 lépés). Így a játékidő 4 fps-ig (250 ms-os képkockáig) pontosan a valós idővel halad, ugyanúgy, mint a kérdés-óra;
a „spiral of death” elleni védelem megmarad: egy képkocka legfeljebb 250 ms játékidőt futtat (a hosszabb kiesés — háttérlap —
továbbra is eldobva). Eltérés a J0a / K.4/9 tervtől: az „alap 5 lépés” helyett 15 — indok a fenti mért szétcsúszás.

## Elfogadás
- `tests/game-loop.test.ts`: 4, 6, 10 fps-en 1 s valós idő = 60 lépés; 250 ms-os ugrás = 15 lépés; 10 s-os ugrás = 15 lépés
  (eldobva); hitstop után a maradék idő lefut (a plafon alatt).
- A determinizmus-teszt (30/60/144 Hz, egyenetlen) változatlanul zöld.
- `tests/brainrot-core.test.ts` lassú képkockás (250 ms) esetei: a játékidő és a kérdés-óra együtt halad.
- A játékok egységtesztjei (`*-core`, `*-sim`) zöldek.

## Kiegészítés — brain-rot M9 844×390: a teszt élesítés előtt bökött (mért 2026-12-03)
A hurok-javítás után a `game-mobile-quality.spec.ts -g M9 --repeat-each=10 --workers=1` 5/10 bukást adott a brain-rot 844×390
esetén. A bukás hívásnaplója: a rossz ketrecre bökés pillanatában `data-armed="false"`, utána végig `data-state="idle"` (az
élesítés csak később jött). A játék szándékosan nem fogad el élesítés előtti bökést (review #485 B1, `CAGE_ARM_MS`) — a mérő
esetfájlja (`tests/game-mobile-cases/brain-rot-steal.ts` `answerWrong`) ezt nem várta meg, a `brainrot-play.spec.ts` igen
(`data-armed="true"` várakozás). Javítás a tesztben: a bökés előtt állapotra vár (`data-armed="true"`), nem időre; a 10 s-os
várakozás és az állítás változatlan.

Ugyanez a minta a `brainrot-play.spec.ts` „kampó nélkül” esetében (mért 1/30 bukás `--repeat-each=3`: a jó ketrecre bökéskor
`data-armed="false"`): közös `waitArmed()` segéd a négy ketrec-bökés előtt (a „brainrot-play” időzítési flaky gyökéroka).

Második mérés (`brainrot-play --repeat-each=10`): egy RÖGZÍTETT rossz ketrecre várva 5/220 bukás — az a ketrec sosem élesedett,
mert a vadász közepe benne állt (`client/src/lib/brainRot/core.ts`: „csak ha a vadász kint áll”), majd a kérdés másként zárult
(`dim`). Végleges szabály a tesztekben: egy MÁR élesített rossz ketrecet választunk (`[data-correct="false"][data-armed="true"]`),
a jó ketrecre (egyetlen) az élesítést várjuk.

## Visszavonva (mért, 2026-12-03 18:05): a brainrot-play ketrec-várakozás
A `brainrot-play.spec.ts` „kampó nélkül” esetén mindkét várakozó változat ROSSZABB lett (rögzített rossz ketrec: 5/10 futás
bukott; élesített rossz ketrec + jó ketrec élesítésre várva: 6/10 — a jó ketrec `armed=true`, a bökés után `idle`, majd a
ketrecek eltűnnek), az eredeti teszt 1/3. A mag szerint a nyitás után a ketrecbe bökés SZÁNDÉK, élesítéskor azonnal választ
(`core.ts` „Kivétel”), tehát az élesítés előtti bökés nem hiba — a „kampó nélkül” bukásának oka más (jelölt: a jó válasz rövid
`correct` állapota vs. a toHaveAttribute lekérdezési köze, vagy a vadász útja egy másik ketrecen át). A brainrot-play változtatás
visszavonva; a tétel BLOKKOLT, további mérés kell (próba-napló a ketrec-eseményekről). Az M9-esetfájl első változata (a megbökött
rossz ketrec élesítésére vár) mérten 210/210 — az marad.
