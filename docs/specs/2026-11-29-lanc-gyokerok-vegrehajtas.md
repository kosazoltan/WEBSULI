# LANC-GYOKEROK végrehajtás

Terv: docs/specs/2026-11-29-lanc-gyokerok.md

Ág: `fix/lanc-gyokerok`. Sorrend: docs → RED tesztek → javítás.

1. RED: `scripts/qa/gates/pre-merge-gate.test.mjs` — `fetchRtWithFallback`: az első hoszt hálózati hibája után a második
   válaszol (a jegyzetben a hoszt); HTTP-hibánál nincs tartalék; mindkét hálózati hiba → hiba.
2. RED: `scripts/qa/gates/local-review.test.mjs` — `reviewChunk` injektált hívóval: az első értelmezhetetlen válasz után a
   második kérés MÁS (javító újrakérdezés, eltérő seed); a prompt tartalmazza az ismétlődő hibaosztály-listát.
3. RED: `scripts/qa/gates/lib.test.mjs` — `writeLog` a `WEBSULI_GATE_LOG_DIR` könyvtárba is ír.
4. RED: `scripts/qa/gates/preflight.test.mjs` — a gyors előellenőrzés lépéslistája (lint gyors mód, három-fázis, PR-leírás,
   repó-szintű őr-tesztek a `gates.config.json` `preflightTests` listájából).
5. Javítás: `pre-merge-gate.mjs` (`rtStatusFallbackUrls`), `local-review.mjs` (újrakérdezés, `REVIEW_CHECKLIST`),
   `lib.mjs` (`writeLog`), új `preflight.mjs`, `gates.config.json`.
6. Mérés: ellenőrzőlista nélkül / vele, 3 korábbi PR bot-review-kori fején — a botok leleteinek hány %-át találja.

| Parancs | Várt kimenet |
|---|---|
| `node --test scripts/qa/gates/pre-merge-gate.test.mjs scripts/qa/gates/local-review.test.mjs scripts/qa/gates/lib.test.mjs scripts/qa/gates/preflight.test.mjs` | `fail 0` |
| `node scripts/qa/gates/preflight.mjs --body-file <sablon>` | `preflight: ZÖLD` |

## Mérés: ellenőrzőlista a helyi ellenőrben (3 PR, a bot-review-kori fejen, `gemma4:26b`)

A botok egyedi leletei (azonos téma több bottól = 1) és amit a helyi ellenőr talált (régi prompt = origin/main, új = ellenőrzőlistával):

| PR (fej) | Bot: egyedi lelet | Régi prompt | Új prompt |
|---|---|---|---|
| #682 (491c2d33) | 3 (bemutatkozás-regex hétköznapi mondatra illeszkedik ×3 bot; régi worker régi prompttal; kimerült fejezet sosem kap kisfilmet) | 0 (homályos írásjel-megjegyzés) | 1 (regex hamis találat konkrét hétköznapi mondattal) |
| #668 (a1de24ae) | 6 (írás-regex szűk / tág, térkép, nem tervezett írásmozdulat, kimerült fejezet, hatástalan teszt, igazolatlan éles számok) | 0 (nincs lelet) | 1 (írás-regex hamis találat nem írásos szövegkörnyezetben) |
| #674 (f00e83b4) | 2 (hiányzó zárófejezet nincs vizsgálva; beszúrt ábra a nyitóblokkok között hamis eltérés) | 0 | részleges 1 (a nyitóblokk-logika hibás összevetése) |
| Összesen | 11 | 0 / 11 | 2 + 1 részleges / 11 |

Következtetés: a leggyakoribb osztályt (regex / heurisztika, 9/45) az ellenőrzőlista már a PR előtt megtalálja; a fájlokon
átívelő állapot-hibákat (régi worker, kimerült sor, hiányzó zárófejezet) a fájlonként néző helyi modell nem látja — ezekre a
meglévő külső második vélemény (`external-review.mjs`) a PR előtt ajánlott. Futásidő változatlan (2–7 s / PR).

## Eltérés a tervtől

- A 3. kategória (időkeretes lépés terhelés alatt) javítása a lánc-oldalon van (Hermes-agent `nehez.sh` `NEHEZ_KIZAR`, egyszeri
  kizárólagos újrafutás), nem a kapuban — a 480 s-os keret és a tesztek változatlanok.
- A 2. lesson-design kontraszt-bukás (b) napló-bizonyítéka a közös naplóban felülíródott; a gyökérok így nem bizonyított —
  a 4. pont (lánconkénti napló) és a kizárólagos újrafutás a következő esetben eldönti (terhelés vagy sorrendfüggés).
