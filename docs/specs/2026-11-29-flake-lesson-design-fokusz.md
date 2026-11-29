# Terv: FLAKE — lesson-design.spec.ts billentyűs fókusz (explorer) hideg szerveren

Feladat: FLAKE-LESSON-DESIGN-FOCUS. Kiváltó: a #S6c-2a lánc (`feat/tgm-s6c2a-sav-abrak`) gate:pr böngészős útja — a
`lesson-design.css` változása miatt a kapu a `lesson-design.spec.ts`-t is futtatja.

## Mért tény (2026-11-29)

- `origin/main` (74679fb0) leválasztott munkafán, vite-tal (`VITE_ENABLE_RUNTIME_PROBE=1`), `-g "billenty"`: az explorer-eset bukik
  `TypeError: Failed to execute 'getComputedStyle' on 'Window': parameter 1 is not of type 'Element'` hibával; az
  `error-context.md` oldalképe: `paragraph: Betöltés…` — a lecke még nem jelent meg.
- `--repeat-each=2`: az 1–2. (hideg) futás bukik, a 3–4. (meleg) zöld. Ok: a teszt a `goto` után várakozás nélkül nyomja a Tab-ot
  (legfeljebb 60-szor); hideg vite-on a lusta modul-fordítás alatt a dokumentumban nincs fókuszálható elem, az `activeElement`
  `null`. A fájl többi tesztje automatikusan váró `expect(...)`-tal indul, ez az egy nem.

## Javítás

- A Tab-ciklus előtt `await expect(page.locator(selected)).toBeVisible()` — a kijelölt lapfül megjelenéséig vár (alapértelmezett
  expect-időkeret). Az állítások (gyűrűszín, szélesség, eltolás, kontraszt ≥ 3:1) változatlanok; lazítás nincs.

## Elfogadás

- WHEN a szerver hideg, THE teszt SHALL a lecke megjelenése után kezdeni a Tab-ciklust (helyben: friss vite-indítás, első futás zöld).
- THE gyűrű-állítások SHALL változatlanok maradni.
