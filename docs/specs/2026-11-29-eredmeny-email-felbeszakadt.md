# Félbeszakadt-kvíz („félbehagyva”) levelek — valós vagy rendszerhiba? (EMAIL-FELBESZAKADT)

Tulajdonosi jelzés (2026-11-29): „Folyamatosan küld e-mailt a Websuli, hogy a kvízek félbeszakadtak. Ez valós információ (nem
csinálja végig a gyermek), vagy rendszerhiba? Tárd fel a gyökerokot, és ha hiba van, javítsd.”

Háttér: `RESULT_PARTIAL_EMAIL=on` és `RESULT_COMBINED_EMAIL=on` 2026-11-25 óta él (B5a/B5b, U4e). A kliens a kvízkör
pillanatképét (`partial: true`) a lap háttérbe kerülésekor / elhagyásakor, a nézet lebontásakor és a kör cseréjekor (R3 — „Új
gyakorlókör”) küldi; a szerver körönként (lecke + kör) 15 percet vár, és ha addig sem újabb pillanatkép, sem végleges beküldés nem
jön UGYANARRA a körre, „félbehagyva” levelet küld a 3 adminnak.

## Mérés (élő DB + Render-napló, 2026-11-24 – 2026-11-29; részletek: `-vegrehajtas.md`)

- 13 „félbehagyva” levél (× 3 admin = 39 e-mail) 17 végleges kvízkör mellett. Mind a 13 pontosan 15:00 perccel a pillanatkép
  után ment ki (egyik sem leállítási ürítésből), körönként egy (duplikátum: 0).
- **8 / 13 hamis jelzés:** ugyanaz az eszköz (ugyanaz a tanuló) ugyanannak a leckének EGY MÁSIK körét végigcsinálta — 7 esetben
  a „félbehagyva” levél kiküldése ELŐTT, 1 esetben 35 percen belül. Tipikus minta: a gyerek 1 rossz válasz után „Új gyakorlókört”
  kér (3 kör 20–40 s alatt, 0 %), majd egy újabb kört 68–92 %-kal befejez — mégis 3 „félbehagyva” levél megy a lecserélt körökről.
- **2 / 13 saját QA:** `HeadlessChrome/143` (Playwright) a „Kémiai képletek” leckén ma 12:43–12:56 között.
- **3 / 13 valós félbehagyás:** a tanuló nem tért vissza a leckére (pl. 1 válasz után 39 s-mal másik leckére lépett).
- 0 eset, amikor a félbehagyottnak jelzett kört később ugyanazon azonosítóval véglegesítették (a képernyőzár / fülváltás utáni
  folytatást a meglévő körönkénti elnyomás helyesen kezeli).

**Következtetés: rendszerhiba (tervezési rés).** Az elnyomás körönkénti, a „félbehagyás” viszont tanulói fogalom: a lecserélt
(újrakezdett) kört a szerver félbehagyásnak veszi, akkor is, ha a gyerek ugyanabban a leckében közben végigcsinált egy kört. A
gépi kliensek (Playwright, botok) pillanatképe is levelet indít.

## Javítás (szerver, kliens- és sémaváltozás nélkül)

1. **Végleges kör elnyomja a tanuló többi várakozó pillanatképét ugyanabban a leckében:** a végleges kvízbeküldés (lecke +
   kilét) törli a kilét összes várakozó „félbehagyva” időzítőjét a leckében, és a már futó / újrapróbára váró kísérlet is
   megáll (változat-kapu). A végleges UTÁN indított új kör pillanatképe továbbra is ütemeződik (valódi félbehagyás).
2. **Leckénként és tanulónként egy várakozó pillanatkép:** az újabb kör pillanatképe (kezdési idő szerint; hiányában érkezés
   szerint) felváltja a régebbi kör várakozóját; a régebbi kör késve érkező pillanatképe nem írja felül az újabbat.
3. **Gépi kliens pillanatképe nem ütemeződik:** `HeadlessChrome`, `Playwright`, bot / crawler / spider / előnézeti (pl.
   `facebookexternalhit`) user-agent esetén 202 `{ queued: false, partial: true, automated: true }`. A végleges beküldés útja
   változatlan.

Várt hatás a mért 13 levélen: 9 elmarad (7 hamis + 2 QA), 4 marad (3 valós + a 35 perces eset, ahol 15 percig nem érkezett
jel a tanulótól — a spec szerint félbehagyás).

## Elfogadás

- Integrációs teszt (DB): (a) A kör pillanatképe, majd ugyanannak a tanulónak B körös véglegese ugyanabban a leckében → 0
  „félbehagyva” levél; (b) A, B, C kör pillanatképe egymás után → legfeljebb egy (a C kör) levél; (c) végleges után indított új
  kör pillanatképe → levél megy; (d) `HeadlessChrome` user-agent pillanatképe → `automated: true`, nincs levél.
- A meglévő B5a-1 / #577 / #613 integrációs és egységtesztek zöldek.
- Élő ellenőrzés a deploy után: az új levelek és pillanatképek összevetése (Render-napló + `lesson_result_emails`), hamis jelzés 0.

## Nem cél / vállalt korlát

- A 15 perces késleltetés és a leállítási ürítés (B6) változatlan; a mért időszakban az ürítés 0 levelet okozott.
- Ha a tanuló „Új gyakorlókört” kér, majd válasz nélkül elhagyja a leckét, a lecserélt kör levele megmarad (ez félbehagyás).
- Több példány közti kizárás továbbra is példányon belüli (kanban #135, egy példány fut).
