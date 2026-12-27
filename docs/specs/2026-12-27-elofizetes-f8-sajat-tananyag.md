# Spec: Előfizetés F8 – saját tananyag a VIP csomagban

> Dátum: 2026-12-27 · Szerző: Claude, Kósa Zoltán megbízásából · Állapot: JÓVÁHAGYVA (tulajdonos: „VIP: saját tananyag”, 2026-12-27)
> Előfeltétel: F1, F2, F3, F6, F7, S2a–S2c.

## 1. Cél

A VIP előfizető szülő havonta egy saját tananyagot kérhet a gyereke tankönyvi vagy füzetlapjaiból. A kész leckét kizárólag a saját családja látja.
Ezzel a VIP csomag árulhatóvá válik.

## 2. NEM cél

- Egyszeri vásárlás (`sajat_1`, `sajat_3`) és csomagváltás Alapról VIP-re: külön szelet. A keret adatmodellje a vásárlást is elbírja.
- Önműködő gyártás: minden kérést admin indít és ad át, mert a gyártás pénzbe kerül, és a kész leckét átadás előtt ember nézi meg.
- Forráslap nélküli („csak téma”) kérés.

## 3. Érintett területek

- Új: `source/shared/own-materials.ts`, `source/server/own-materials/{store,visibility,routes,admin,jobs}.ts`, `source/migrations/0064_own_materials.sql`,
  `source/client/src/components/{OwnMaterials,OwnMaterialsAdminCard,ChildOwnMaterials}.tsx`, `source/client/src/hooks/useOwnMaterials.ts`, tesztek
- Módosul: `source/shared/{billing,schema}.ts`, `source/server/{routes,storage,gameQuizBankService}.ts`, `source/server/billing/{runtime,mails,material-access}.ts`,
  `source/server/player/family-store.ts`, `source/server/studio/lesson-routes.ts`, `source/client/src/{components/FamilyBilling,pages/Family,pages/Home,pages/admin,pages/Preview}.tsx`

## 4. Rögzített döntések

1. **Láthatóság.** `html_files.family_id`: ha ki van töltve, az anyag az adott családé. Ez a tartalomzár kapcsolójától függetlenül mindig érvényes.
   Aki nem láthatja, ugyanazt a 404-et kapja, mint a nem létező anyagra. A család csak az átadott (`done`) anyagot látja, az admin mindig.
2. **Soha nincs nyilvános pillanat.** A gyártás indításakor üres, már családi anyag jön létre, és a meglévő gyártó ebbe készít (ugyanaz az út, mint a régi
   anyagok átalakításánál). Új anyagról szóló értesítő ezért nem megy ki.
3. A családi anyag nem kerül a nyilvános listába, keresőbe, oldaltérképbe, hírlevélbe, emlékeztetőbe, a játékok közös kérdésbankjába és az ingyenes anyagok
   jelölőlistájába. A saját lecke kvízét a lecke jutalomjátéka megkapja, de csak a család kérésére.
4. **Keret.** Kifizetett VIP hónaponként egy egység (éves csomagnál is havonta egy), a következő hónap végéig használható. Egységenként egy sor; a sorhoz
   legfeljebb egy kérés tartozhat, ezért az egyenleg nem lehet negatív. Mindig a leghamarabb lejáró fogy.
5. A kérés beküldésekor fogy az egység. Elutasításkor visszajár, és még legalább 30 napig használható. A szülő a várakozó kérést visszavonhatja.
6. Az elállással megszűnt előfizetés fel nem használt egysége nem használható. Lemondás után a megmaradt egység a lejáratáig igen.
7. Az átadott lecke az előfizetés megszűnése után is a családé marad.
8. **Feltöltés.** 1–5 lap, laponként legfeljebb 4 MB, JPEG, PNG, WebP vagy PDF. A képet a szerver újrakódolja, így a helyadatok és a rejtett adatok elvesznek.
   A feltöltött lapok a kérés lezárása után 30 nappal törlődnek; a félbehagyott kérés egy nap után.
9. Fióktörléskor a család kérései, lapjai és saját tananyagai is véglegesen törlődnek. Az adatletöltésben a kérések szerepelnek.

## 5. Szerződések

```yaml
contract: "submitOwnMaterial – saját tananyag kérése"
date: "2026-12-27"
status: "JÓVÁHAGYVA"
preconditions:
  - "belépett, nem tiltott szülő, megnyitott család; 1–5 elfogadott lap; van felhasználható egység"
postconditions:
  - "a kérés várakozik, pontosan egy egység fogyott; az admin értesítést kap"
invariants:
  - "az egyenleg soha nem negatív; egy egység legfeljebb egy kéréshez tartozik (DB unique)"
  - "egy kifizetett hónaphoz legfeljebb egy egység (DB unique: forrás + hivatkozás)"
error_contracts:
  - "nincs egység -> 409 NO_CREDIT, a kérés piszkozat marad"
  - "nem kép / nem PDF / túl nagy lap -> 400 vagy 413, a lap nem tárolódik"
behavioral:
  - "párhuzamos beküldés a család zára alatt sorosodik; ismételt beküldés nem fogyaszt még egyet"
  - "naplózás: kérés azonosítója; téma, megjegyzés, fájlnév soha"
---
contract: "familyMaterialGuard – családi anyag láthatósága"
date: "2026-12-27"
status: "JÓVÁHAGYVA"
preconditions:
  - "az anyag- vagy leckeazonosítós nyilvános útvonal"
postconditions:
  - "admin, illetve átadott anyagnál a tulajdonos szülő és a gyereke továbbmegy; mindenki más 404"
invariants:
  - "a tartalomzár, a fizetés és az előfizetés állapota nem befolyásolja"
error_contracts:
  - "adatbázishiba -> 500, a tartalom nem megy ki"
```

## 6. Elfogadási kritériumok

| # | Kritérium |
|---|---|
| L1 | Az összes nem admin GET-útvonalat bejárva sem vendég, sem más család szülője vagy gyereke nem kap a családi anyagból címet vagy tartalmat; ellenpróba: a saját család megkapja |
| L2 | A saját szülő és gyerek megnyitja, átadás előtt nem; előfizetés nélkül és bekapcsolt tartalomzárnál is; tiltott szülő és gyereke nem |
| L3 | A gyártó a családi anyagba készít: a lecke nem jelenik meg a listában, értesítő nem indul |
| L4 | Mentésből visszaállítva a családi anyag családi marad; megszűnt család anyaga nem áll vissza |
| K1 | Kifizetett VIP hónaponként egy egység, ismételt és párhuzamos futásnál is; éves csomagnál havonta egy; Alap csomagnál, ki nem fizetett hónapra semmi |
| K2 | Párhuzamos beküldés egy egységgel → egy kérés; elutasítás és visszavonás visszaadja; lejárt és elállt egység nem használható |
| R1 | Hibás, túl nagy, túl sok lap elutasítva; a tárolt képben nincs EXIF; más család kérése 404 |
| R2 | Csak admin láthatja a lapokat, indíthat, adhat át és utasíthat el; dupla indítás egy gyártás |
| R3 | A lapok a lezárás után 30 nappal, a piszkozat egy nap után törlődik; fióktörlésnél minden |
| V1 | A VIP megrendelhető; a felületen a két csomag tartalma és ára egyértelmű |
| V2 | A szülő mobilon is végig tudja vinni a kérést; a gyerek a főoldalon megtalálja a saját leckéjét |
