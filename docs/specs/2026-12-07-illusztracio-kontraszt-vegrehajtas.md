# ILLUSZTRACIO-KONTRASZT-REJTES — végrehajtás

Terv: `docs/specs/2026-12-07-illusztracio-kontraszt.md`

## Lépések

1. RED: fixture (`source/shared/fixtures/illustration-contrast.ts`, a 15 élő SVG), unit
   (`source/tests/illustration-contrast-display.test.ts`), mérőmód `?illustration-contrast=1` (`LessonRuntimeProbe.tsx`),
   E2E (`source/tests/illustration-contrast.spec.ts`, a `playwright.cycle-labels.config.ts` mérőszerverén).
2. Kód: `source/shared/svg-contrast.ts` (OKLCH-világosság léptetése, megjelenítési mentés), `source/shared/illustration-svg.ts`
   (`display` mód), `IllustrationAnim` / `CardArt` (megjelenítési mód + naplózás elrejtéskor).
3. Ellenőrzés: célzott unit + E2E helyben (nehez.sh, E2E `NEHEZ_KIZAR=1`), `npx tsc --noEmit -p .`, `npm run check:test`, eslint a
   változott fájlokra, `git diff --check`, preflight; élő előtte/utána felmérés.

## Jegyzet

- Élő export (csak olvasva) és a felmérés kimenete a repón kívül: `D:/tmp/illusztracio-kontraszt/`.

## Mérés / ellenőrzés (2026-12-07)

Élő export (csak olvasva, `begin read only; … rollback;`, 0 USD): 960 publikált illusztráció, 225 lecke (anyagonként a legújabb
publikált változat). A 15 érintett ábra SVG-je bájtra azonos a fixture-rel.

| mérés | ELŐTTE | UTÁNA |
|---|---|---|
| offline söprés, mind a 960 élő illusztráció (a megjelenítő kódja) | 945 látható, 15 rejtett | 960 látható, 0 rejtett; a 945 korábban is elfogadott kimenete bájtra azonos; legkisebb feliratkontraszt 4,504:1 |
| a 15 érintett ábra színe | fehér `#b5651d`-n 4,34:1, `#3b82c4`-en 4,06:1 (tintával 4,40), `#4f9d4a`-n 3,36:1 | `#0b0b0b` 4,54:1, `#0c1427` 4,52:1 (pala színezet marad), tinta 5,32:1 |
| élő felmérő (valódi lecke-futtató, 360 + 1366 px, küszöb 4,5:1), 15 érintett | 0/15 kirajzolva (mindkét szélesség) | 15/15 kirajzolva, 0 felirat 4,5:1 alatt |
| élő felmérő, 50 véletlen más illusztráció | 50/50 kirajzolva, 0 hiba | 50/50 kirajzolva, 0 hiba, ábránként változatlan |

Felmérő: a `fix/halmaz-abra-felirat` ág `tests/visual-label-audit.audit.ts`-e eldobható, leválasztott munkafán (ELŐTTE = az ág, az
illusztráció-út azonos a mainnel; UTÁNA = + a megjelenítő-javítás foltja), `VISUAL_AUDIT_MIN_CONTRAST=4.5`, `NEHEZ_KIZAR=1`.
Lista és képek a repón kívül: `D:/tmp/illusztracio-kontraszt/lista.md`, `elotte/kepek/`, `utana/kepek/`.

- RED unit (`node --import tsx --test tests/illustration-contrast-display.test.ts`, javítás előtt) → pass 2 (őrök), fail 4;
  GREEN → 6/6 (15 élő eset, 300 színpár, 300 generált ábra; gyártási módban a 15 továbbra is elutasítva).
- RED E2E (`NEHEZ_KIZAR=1 nehez.sh npx playwright test -c playwright.illustration-contrast.config.ts`, 360 px, világos + sötét)
  → 2 failed (0/2 ábra rajzolódik ki); GREEN → 2 passed. Képek: `D:/tmp/illusztracio-kontraszt/e2e-kepek/`.
- Hibainjektálás a javítás commitja után (tiszta fán, visszaállítva): mentés kikapcsolva → 2/6 fail; irány megfordítva → 4/6;
  megfelelő szín nem marad változatlan → 1/6; króma eldobva → a színpár-tulajdonság átengedte (csak a paletta-teszt fogta) →
  a tulajdonság szigorítva (a színes feliratok ≥ 1/3-a látható színezettel) → 2/6.
- Célzott unit-csomag (illustration-contrast-display, svg-contrast, illustration-svg, lesson-tree-cards, cycle-layout,
  lesson-visual-params) → 55 pass, 0 fail. `npx tsc --noEmit -p .` → 0; eslint `--max-warnings=0` a változott fájlokra → tiszta;
  `npm run check:test` → rc 0 (a preflight lépése, 78,6 s); `git diff --check` → tiszta; `three-phase-check` → OK.
- Ütközés a sorban álló `fix/halmaz-abra-felirat`-tal: közös fájl `explanatory-visuals.tsx`, `LessonRuntimeProbe.tsx` (és a záró
  hurok `TRAP.md` / skill); `git merge-tree --write-tree` → tiszta, ütközés nincs. A megjelenítő-javítás foltja a halmazábra-ágra is
  tisztán alkalmazható (az élő felmérés ezen futott).
- Megfigyelés (nem e tétel): a rajzoló-paletta (`role-skills.ts`: tégla `#b5651d`, víz `#3b82c4`, növény `#4f9d4a`) fehér
  felirattal 4,5:1 alatti; új ábránál a gyártási kapu ezt visszadobja (javítási kör). Ha ez sok kört okoz, külön tétel.
