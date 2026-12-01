# Játék-apróhibák (G-4): a Neon védőtorony drónkoppintása mindig válasz (#111), Brain Rot tesztsegéd-komment (#141) — 2026-12-01

Szülőterv: `docs/specs/2026-11-19-websuli-potlasok-terv.md` „G-4 — Élő apróhibák” (P-017; kanban #64, #109, #111, #141).
EARS a szülőtervből: WHEN a gyerek a kérdés-drónra koppint THEN válasz születik, nem lövés.

## Felmérés (mérve 2026-12-01, main 44764921)
- **#111 (hiba):** `SpeedQuizMath.tsx` a számdrón `pointerTapHandlers`-ének `onDown` kampója (`raiderUnderFinger`) a lenyomást
  ELNYELI és LÖVÉSSÉ alakítja, ha egy élő fosztogató középpontja 16 px-en belül van az ujj alatt. A drón a kérdés válaszcélja, a
  gyerek a drónra bök — a válasz elvész, és nem látja, miért (kanban: 4×-es CPU-lassításnál 15 koppintásból 4 lett lövés).
- **#141 (dokumentáció):** `tests/brainrot-sim.test.ts` `returnCapReached` segédje csak kupon módban érvényes — a komment nem mondja ki.
- **#64 (élő, kódváltozás nélkül):** a négy pontból kettő korábban javítva (#482, #485); a maradék kettő élőben mérve működik
  (Kockavadász nyitókamera a talajra / rúnaércre néz, nem a lombkoronába; a Szökőárban 22 mp-en belül kérdés jön) —
  `D:/tmp/qa1201/games.mjs`, 1366×800, 390×844, 844×390; lezárás bizonyítékkal, a PR nem érinti.
- **#109:** már lezárva (#483), nincs teendő.

## Cél
1. A számdrónra koppintás MINDIG válasz (a lenyomás nem nyelődik el a drón mögötti fosztogató miatt). A fosztogató lövése a
   játéktér többi részén változatlan (`shootAt` a világ `pointerdown`-ján).
2. Teszt-kampó (csak `VITE_ENABLE_GAME_TEST_HOOKS=1` buildben): `forceState({ raiderAt: { x, y } })` egy élő fosztogatót tesz a
   megadott képernyőpontra — a hiba determinisztikusan reprodukálható.
3. #141: a komment kimondja, hogy a `returnCapReached` csak kupon módban érvényes.

## Nem cél
- A fosztogatók mozgása, a lövés sugara (`RAIDER_HIT_PX`), a közös `pointerTap.ts` API (az `onDown` opció más játéknak megmarad).
- A #111 jegy második fele (Párbaj „Visszavágó” gomb eltűnése koppintáskor) — külön tétel.

## Elfogadás
- [ ] `tests/speed-math-play.spec.ts` új esete: nyitott kérdésnél a jó drón közepére tett fosztogató mellett a drónra koppintás
      válasz (`questionsAnswered` +1, helyes) — a javítás előtt bukik, utána zöld. (A helyes válasz lézere ezután
      szándékosan lelövi a közeli fosztogatót — ez a meglévő játékszabály, nem mérce.)
- [ ] A meglévő `speed-math-play.spec.ts` esetek (lövés a játéktéren, két ujj, elhúzás) zöldek.
- [ ] Éles buildben a kampó nincs (a `forceState` csak teszt-buildben települ — meglévő őr).
