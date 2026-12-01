# ADMIN-DIZAJN-KEDVELES — a fájlkártya kedvelés-gombja az admin ikon-gombrendszerben (V5.4)

Feladat: `ADMIN-DIZAJN-KEDVELES` (szülő: `ADMIN-DIZAJN`). Alap: `docs/specs/2026-11-29-admin-dizajn.md` V5.4; mért hiány:
`docs/specs/2026-12-01-admin-dizajn-megfeleles.md` (az `ADMIN-DIZAJN-URES` PR-ban; audit origin/main 44764921).

## Mért ok

V5.4: „Műveletek: egy elsődleges »Megnyitás« gomb és azonos méretű, keret nélküli ikon-gombok akadálymentes névvel.” Az admin
Fájlok fülén a kártya ikon-gombjai 36 × 36 px-es keret nélküli (ghost) gombok, de a kedvelés-gomb (`LikeButton`,
`button-like-<id>`) `outline` + `sm` + `h-6 text-[10px]`: **keretes, 61 × 32 px**, kedvelt állapotban `variant="default"` →
**tömör kék**, vagyis a kártyán egy második „elsődleges” gomb jelenik meg. A `LikeButton` a nyilvános oldalon (főoldali
lista, PDF-nézet) is fut — ott a kinézet tulajdonosi döntés nélkül nem változhat.

## Követelmény (EARS)

- K1 HA a kedvelés-gomb az admin fájlkártyán (`.ws-admin .ws-file-card`) jelenik meg, AKKOR keret és háttér nélküli (ghost), magassága
  azonos a kártya többi ikon-gombjával (36 px asztalon; 1024 px alatt ≥ 44 px), felirata (szív + szám) `--wa-text` színű, AA.
- K2 HA a tananyag kedvelt, AKKOR a gomb a kártyán sem tömör kék: háttér nélküli, a szív kitöltött, a szív és a szám
  `--wa-primary` színű; a kártyán egyetlen tömör elsődleges gomb marad (Megnyitás).
- K3 Hoverre a többi ikon-gombbal egyező lágy háttér (`--wa-neutral-soft`).
- K4 Az admin gyökéren kívül (főoldal, PDF-nézet) a `LikeButton` kinézete változatlan; funkció, `aria-label`, `data-testid` változatlan.

## Vizuális elfogadás

- `tests/admin-dizajn.spec.ts` V5–V8 teszt bővítése: 1366 px-en a kedvelés-gomb kerete 0 / átlátszó, háttere átlátszó, magassága =
  a szerkesztés-gomb magassága; kedvelt állapotban (`/api/likes/...` ál-válasz) sem `rgb(34, 100, 147)` a háttér; 390 px-en ≥ 44 px.
- Előtte / utána kép (Fájlok fül, 1366 + 390): `D:/tmp/admin-qa-shots/main-2026-12-01/{1366,390}-files.png` (előtte) és
  `D:/tmp/admin-qa-shots/kedveles-utana/` (utána).

## Nem cél

A nyilvános kedvelés-gomb újratervezése; a kedvelés működése.
