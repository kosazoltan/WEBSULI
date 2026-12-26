# KARTYA-TARGY-FORRAS — a fájlkártya tantárgya a lecke tárolt tárgyából (NAT-sávokkal)

Feladat-DB: `KARTYA-TARGY-FORRAS` (szülő: `MOBIL-TANTARGY-ADAT`). Felmérés: `D:/tmp/tantargy-adat/lista.md` (2026-12-06).

## Mért ok

Az `/api/html-files` minden listaépítéskor a kártya tantárgyát (`subject`) a CÍMBŐL és a tartalom címsoraiból becsüli
(`server/curriculum/index.ts` `withCurriculum` → `match.ts` `subjectOfMaterial`). A lecke tárolt tárgya (`lessons.json.subject`,
a legutóbb publikált változat) sehol nem számít. Élő mérés (279 kártya, csak-olvasó export + élő API, 2026-12-06):
19 kártya rossz tantárgycsoportban van (pl. „Tömegkommunikáció” 9. o. → matematika, holott a lecke tárolt tárgya
„Magyar nyelv”; „Vizeink – a felszíni vizek” 4. o. → matematika, tárolt „Környezetismeret”).

A tárolt tárgy önmagában nem elég: 9 helyes kártya lecke-tárgya pontatlan (4. o. „Földrajz” / „Természetismeret”,
5. o. „Biológia”) — a NAT 2020 sávjai szerint 1–4. évfolyamon környezetismeret, 5–6. évfolyamon integrált
természettudomány (`termeszetismeret` kulcs) van; ezt a tanmenet-adat is mutatja (`tanmenet-2020.json`: 1–4. o.-ban nincs
biológia/fizika/kémia/földrajz terv, 5–6. o.-ban csak `termeszetismeret`).

## Döntés

1. A kártya tárgya: a lecke tárolt tárgya → `subjectKeyOf` (meglévő determinisztikus kulcsképzés) → NAT-sáv-normalizálás
   a kártya évfolyama szerint:
   - 1–4. évf.: `termeszetismeret`, `foldrajz`, `biologia`, `fizika`, `kemia` → `kornyezetismeret`;
   - 5–6. évf.: `biologia`, `fizika`, `kemia`, `foldrajz`, `kornyezetismeret` → `termeszetismeret`;
   - 0. és 7+. évf.: változatlan.
2. Ha nincs tárolt tárgy, vagy a szöveg nem képezhető kulcsra (pl. „Magyar nyelv és irodalom”, „Erkölcstan”): a mai cím-
   és tartalomalapú becslés marad (tartalék).
3. Ha a kártya tárgya a tárolt tárgy miatt megváltozik, a tanmenet-illesztést (pozíció, címke) újra kell számolni az új
   tárgy terveire szűkítve — különben a magyar kártya „Matematika 9.” tanmenet-címkét viselne. Ahol a tárgy nem változik,
   a kimenet bájtra azonos a maival.
4. Kivétellista (azonosító szerint, a tárolt tárgy figyelmen kívül marad, a mai becslés dönt):
   - C-lista (tulajdonosi döntésre vár, a mai csoport nem változhat): `c6b4656c` Bolyai, `2b4e9607` és `430a770a`
     kompetenciamérés, `vkgBtZ7CbozDWwRVVQvGX` Család és nemzeti identitás, `a417e7b0` Dominik, `a30eff97` Időszámítás.
   - `3d7ac7c5` „Fogalomjegyzék a feltöltött forrásokból”: a tárolt „környezetismeret” gyártási hiba (a tartalom népmese);
     a rendszerben nincs út a publikált lecke tárgyának javítására (az admin fájlszerkesztő címet / leírást / évfolyamot ír,
     a Stúdió-javítás a tárgyat nem módosíthatja) → a kártya a mai magyar-irodalom csoportban marad.
5. A tárolt tárgy egy könnyű, külön lekérdezésből jön (fájlonként a legutóbb publikált lecke `json->>'subject'`), hiba esetén
   üres — a lista nem állhat meg, a tartalék becslés dönt. Az API-válasz alakja nem változik.

## Elfogadás

- Élő adatokon offline (a szerver saját `withCurriculum`-ja): az A-lista 19 kártyájából ≥17 a javasolt tárgyba kerül;
  a D-lista 10 kártyája, a C-lista 6 kártyája és minden más kártya tárgya változatlan; a 279 kártyás előtte/utána diff
  minden változása indokolt.
- RED unit-teszt a mért esetekkel; `npm run check`, `npm run check:test` zöld; preflight zöld.

## Nem cél

- Tárolt tárgy-felülírás admin-felületen (követő: `ADMIN-TARGY-FELULIRAS`, migráció → tulajdonosi jóváhagyás).
- A katalógus (`catalog_lessons`) tárgyának használata — a lecke nélküli kártyák (pl. `2ae90d2b` Suno AI) ezért maradnak
  a cím szerinti becslésnél.
