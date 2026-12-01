# ADMIN-DIZAJN-URES — admin üres állapotok a Websuli Design szerint (V9.1)

Feladat: `ADMIN-DIZAJN-URES` (szülő: `ADMIN-DIZAJN`). Alap: `docs/specs/2026-11-29-admin-dizajn.md` V9.1; mért hiány:
`docs/specs/2026-12-01-admin-dizajn-megfeleles.md`.

## Mért ok

A V9.1 szerint „az üres állapot szövege középre igazított, `--wa-muted`, AA”. Az audit (origin/main 44764921, 17 fül, 1366 px)
11 üres-lista szöveget talált: 9 balra igazított (játékosok, tanulók, hozzárendelések, szülői összesítő, e-mail diagnosztika ×2,
napi emlékeztető, tananyagjavító, …), a Futások fülé `rgb(15, 23, 42)` (nem halk). A #683-ban definiált `.ws-admin .ws-empty`
osztályt egyetlen komponens sem használja — a „mindig ugyanúgy néz ki” szabálynak nincs forrása.

## Követelmény (EARS)

- U1 HA egy admin fül listája / szakasza üres, AKKOR a szöveg a `.ws-empty` osztályú elemen belül van, középre igazított, színe
  `--wa-muted` (`#3D5873`) vagy a vele egyenértékű `--muted-foreground` (HSL-leképezés), AA kontrasztú.
- U2 A szakaszon belüli (kártyán belüli, keskeny) üres állapot a tömör változatot kapja (`ws-empty ws-empty-sm`: kisebb kitöltés),
  a lista-szintű a teljeset (32 px függőleges kitöltés).
- U3 Az admin gyökéren (`.ws-admin`) kívül semmi nem változik (az osztály csak ott hat).
- U4 Funkció, szöveg, `data-testid` nem változik.

## Vizuális elfogadás

- `tests/admin-dizajn.spec.ts` új V9.1 teszt: 1366 px-en minden fülön a látható „Még nincs… / Még nincsenek… / Nincs …”
  blokk-szöveg (`p` / `div`) `.ws-empty`-n belül, középre igazított, halk; legalább 8 ilyen előfordulás (ne legyen üres mérés).
- Előtte / utána kép (1366 + 390): `D:/tmp/admin-qa-shots/main-2026-12-01/` (előtte) és `D:/tmp/admin-qa-shots/ures-utana/`
  (utána) — players, learners, workflows, parent-dashboard, email-debug, emails, lesson-repair.

## Nem cél

Új üres-állapot illusztráció, cselekvésre hívó gomb, szövegváltozás.
