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

Következtetés: a modell-alapú lista mért visszahívása 3/11 (27%) — a tulajdonosi szabály (2026-11-29: helyi modell csak ≥ 95%
mért pontossággal kaphat új szerepet) szerint ALAPBÓL KI (`WEBSULI_LR_CHECKLIST=1` csak mérési futáshoz). Helyette
determinisztikus emlékeztető került a preflightba (`botClassHints`, WARN, nem kapu).

## Mérés: determinisztikus bot-hibaosztály emlékeztető (14 PR bot-review-kori diffje, 45 szál)

| Mérőszám | Érték |
|---|---|
| Gépileg felismerhető osztályú szál (regex, újrapróba, mentett állapot, kerekítés, köteg, bizalom, UI, topológia, git) | 31 / 45 |
| Ebből a PR diffjén az emlékeztető jelzett | 21 / 31 (68%) |
| Nem felismerhető osztály (hiányos összevetés, dokumentum-fogyasztó, hatástalan teszt) | 14 / 45 |
| Emlékeztető, amelyhez nem tartozott bot-szál | 9 / 17 |

A jelzés csak emlékeztető (WARN): a szerző a PR előtt nézi meg; döntést nem hoz, így a pontossági küszöb nem vonatkozik rá.
A helyi modellt ebben a feladatban új döntésre nem kötöttük be.

## E2E készenléti őr (a vezérlő gyökérok-lelete alapján)

A lesson-design „billentyűs fókusz” bukásának gyökéroka (hibakép, 2026-11-29): a Tab-ciklus a lusta „Betöltés…” képernyőn
futott — a `document.fonts.ready` nem készenléti jel; terhelés alatt (teljes soros UI-futás) a megjelenés később jön. A konkrét
javítás a #683-ban (feat/admin-dizajn). Általánosítás: `source/tests/e2e-readiness-guard.test.ts` (minden stage-kapuban fut,
`-guard`): `page.goto` után az első billentyű- / egérművelet vagy fókusz- / stílusmérés előtt auto-váró lépés kell. A teljes
spec-készleten egy további találat: `lesson-fusion.spec.ts` B2 (gesztusok a megjelenés előtt → a „nincs kimondás” állítás
terhelés alatt üresen teljesült) — javítva `pronounce-entry` láthatóságra várással. A lesson-design ideiglenesen kivétel
(`PENDING`), a #683 beolvadása után törlendő.

## Eltérés a tervtől

- A 3. kategória (időkeretes lépés terhelés alatt) javítása a lánc-oldalon van (Hermes-agent `nehez.sh` `NEHEZ_KIZAR`, egyszeri
  kizárólagos újrafutás), nem a kapuban — a 480 s-os keret és a tesztek változatlanok.
- A 2. lesson-design kontraszt-bukás (b) napló-bizonyítéka a közös naplóban felülíródott; a gyökérok így nem bizonyított —
  a 4. pont (lánconkénti napló) és a kizárólagos újrafutás a következő esetben eldönti (terhelés vagy sorrendfüggés).
