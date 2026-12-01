# P-028-SOURCEFILE-URES — forrásábra-leltár egyfájlos PDF-feltöltésnél

Követelmény: P-028 („A lecke tartsa meg a forrás-PDF ábráit”). Feladat: `P-028-SOURCEFILE-URES`. Bizonyíték: `D:/tmp/s10/JELENTES.md`
2.1 és 3. szakasz (S10 záró mérés, 2026-11-30).

## Hiba (mérve)

- Egyfájlos PDF-feltöltésnél a vizuális leltár MINDEN tétele kiesik: `hibás alak: sourceFile: String must contain at least 1
  character(s)`. Helyi S10-futás: törtek 9/9, szavak szerkezete 11/11 kiesett; élő 7e4fc6a9 (Opus, ugyanez a PDF): `visualsFound 0 /
  visualsDropped 9`. Több fájlos / webes forrásnál működik (d0068e1f: 9 tétel megmaradt).
- Ok: a modell a csatolmány nevét nem kapja meg szövegben, ezért egy fájlnál `"sourceFile": ""`-t ír. A `shared/source-visuals.ts`
  `sanitizeSourceVisuals` egyfájlos pótlása csak `sourceFile === undefined` esetén tölti ki a fájlnevet, az üres szöveget nem, így a
  séma (`filled(255)`) eldobja a tételt. A fogalmaknál (`server/studio/single-run/engine.ts`) egy fájlnál a név feltétel nélkül a fájlé.
- Következmény: `visualsFound 0`, az ábrafolt (S3a-1b) nem kap forrástételt, a `telemetry.visuals` üres.

## Javítás

- Egyetlen forrásfájlnál a HIÁNYZÓ forrásfájl-jelölés a fájl neve: `undefined`, `null`, üres vagy csak szóközből álló szöveg → az
  egyetlen fájl neve (a „hiányzó” fogalma bővül, a szabály ugyanaz).
- Változatlan: nem üres, de más fájlnév egy fájlnál is `nem létező forrásfájl` (a meglévő mutációs teszt őrzi — a kitalált név
  hibajelzés marad); több fájlnál a hiányzó / üres név továbbra is kiesik (nem egyértelmű).
- Oldal-, azonosító-, korlát- és fogalom-ellenőrzés változatlan.

## Elfogadás

- E1 (RED → zöld): a tárolt S10 nyers leltárral (`tests/fixtures/s10-forrasleltar-egyfajl.json`, a modell valódi válasza) egy fájlnál
  egyetlen tétel sem esik ki `sourceFile` okkal; törtek 9/9 megmarad, mind `sourceFile = tortek.pdf`.
- E2: szavak szerkezete — a `sourceFile` okú kiesés 0; a megmaradt tételek száma a nem-`sourceFile` okú kiesésekkel együtt 11.
- E3: `null` / `"  "` egy fájlnál kitöltődik; két fájlnál az üres név `hibás alak: sourceFile` okkal kiesik (többfájlos viselkedés
  változatlan); egy fájlnál a más név `nem létező forrásfájl`.
- Élő ellenőrzés: a következő élő egyfájlos PDF-generálásnál `telemetry.visuals` / `visualsDropped` = 0 `sourceFile` okkal
  (fizetős generálás ebben a szeletben NEM futhat).
