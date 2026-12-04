# JATEK-WEBGL-HELYREALLITAS — WebGL-vesztés: a böngésző-indítási műtermék megszüntetése és a játékok visszaállása

Feladat-DB: JATEKTESZT-STABIL (al-tétel: FLAKE-BLOCKCRAFT-TWO-FINGER; game-handedness).

## Mért gyökérok (2026-12-03)
1. `blockcraft-two-finger.spec.ts` „két ujj egyszerre”: `--workers=1 --repeat-each=3` mellett 2/3 bukás, diagnosztikai
   másolattal 4/4. Az eseménynapló szerint a két érintés `pointerdown`-ja NEM a joystickra, hanem a `bc-gl-lost` rétegre
   („A grafika leállt”) esett: a játék WebGL-környezete a menet elején elveszett, a réteg (z-index 40) eltakarta a vezérlőket.
2. A vesztés oka NEM a GPU-megosztás: a Playwright fej nélküli Chromiuma ezen a gépen alapból szoftveresen renderel
   (`ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero)))`, az NVIDIA GPU-t nem is használja). Önálló próba
   (`about:blank`, egy WebGL2-környezet, rAF-rajzolás): kifejezett ANGLE-háttér nélkül a böngésző ELSŐ WebGL-környezete
   0,6–0,9 s után elveszik, és ~1 s múlva visszaáll — 10/10 friss böngészőben; `--use-angle=swiftshader
   --enable-unsafe-swiftshader` mellett (ugyanaz a SwiftShader-renderer) 0/10. A GPU-folyamat indulás utáni újraindulása
   (háttér-váltás) a műtermék. Egy munkás (worker) újraindulása után (minden bukás után!) az első WebGL-es teszt ezért
   bukhatott — ez magyarázza, hogy a nehéz csoport 1 munkással is rendszeresen bukott.
3. A korábbi TRAP-feltevés („a GPU-t a helyi Gemma foglalja”) és a „szoftveres WebGL lassítja a szimulációt” következtetés
   téves: a csomag eddig is szoftveresen renderelt. (A lassú képkockánál lassuló játékidőt a JATEK-FIX-IDOLEPES szelet javítja.)

## Döntések
- E2E-környezet: MINDEN spec a kifejezett SwiftShader ANGLE-háttéren fut (egy Playwright-projekt; a game-handedness külön
  projektje megszűnik). Nem lazítás: ugyanaz a renderer, a műtermék (indítási vesztés) nélkül.
- Játék (éles felhasználóknál is előfordul: GPU-reset, driver-frissítés, sok lap):
  - `useThreeScene` (Szökőár, Brain Rot aréna, Létra, Kvíztábla, Matek-torony): a böngésző által visszaállított környezeten
    (`webglcontextrestored`) a jelenet újraépül — eddig a játék a menet hátralévő részében a lapos DOM-tartalékon maradt.
  - Űrhajós (Space Asteroid): natív visszaállításkor a jelenet magától újraépül (mint a „Grafika újraindítása” gombbal); a menet
    szünetben marad, a folytatásról a gyerek dönt (K.4/7 változatlan). Eddig a visszaállított környezet mellett is a gomb kellett.
  - Kockavadász: a `webglcontextrestored` kezelése már megvolt (változatlan).

## Elfogadás
- `space-asteroid-play.spec.ts`: loseContext → restoreContext → a „megakadt” jelzés gomb nélkül eltűnik, a szünet menü vár,
  folytatás után halad a menet.
- `brainrot-play.spec.ts`: loseContext → a vászon rejtve (tartalék); restoreContext → a vászon újra látszik, élő környezettel.
- `blockcraft-two-finger.spec.ts` és `game-handedness.spec.ts` `--workers=1 --repeat-each=10` 0 bukás.
- `gate-e2e.test.mjs`: a konfiguráció egyetlen projektje a kifejezett SwiftShader-háttéren fut.
