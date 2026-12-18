# MOBIL-SZURO-MEGORZES — az évfolyamszűrő megmarad, amikor a tanuló a leckéből visszatér

Szülő: MOBIL-TANULOUT-ELO (élő mobil végigjárás, lelet K1). Feladat-DB: `MOBIL-SZURO-MEGORZES`.

## Probléma (mért, élő websuli.vip, 2026-12-06, 360×640, vendég)

főoldal → „Most nem” → „9.” chip (34 anyag) → a 31. kártya (y≈5808 px) → lecke → fejléc „Vissza”:
a főoldal „Mind” szűrővel (279 anyag) és a lap tetején nyílik. Böngésző-/Android-vissza: szintén „Mind”, de a régi
görgetési pozícióra (5157 px) ugrik — más leckék látszanak. Bizonyíték: `D:/tmp/mobil-ut/leletek.md` K1,
`probe-E-back-home-360.png`, `probe-history-back-360.png`.

Ok: `source/client/src/components/UserFileList.tsx` — a `selectedClassroom` / `selectedTrack` csak komponensállapot. Újracsatoláskor
a kezdőérték a tanuló (névkártyán megadott) évfolyama vagy „Mind”, és a `learnerGrade`-effekt az első betöltéskor is erre állítja.

## Cél

- A főoldalon (vendég / tanuló) választott szűrő — évfolyam, „Mind” vagy „Gimi felv.” csoport — ugyanabban a böngészőlapban
  megmarad, ha a tanuló egy leckéből visszatér (fejléc „Vissza” = SPA-navigáció, vagy böngésző-vissza).
- Böngésző-vissza után a szűrt lista azonnal (első rendereléskor) a megőrzött szűrővel jelenik meg, így a böngésző
  görgetés-visszaállítása a tanuló saját listájára esik.

## Nem cél

- Új lapon / új munkamenetben a mai viselkedés marad (tanuló évfolyama vagy „Mind”) — `sessionStorage`, nem `localStorage`.
- Admin (szülő) nézet: változatlan (mindig „Mind”-del nyit, spec 2026-11-03-udvozlo-jatekkartyak-szulo).
- A „Vissza” gomb görgetési pozíciója (SPA-navigáció a lap tetejére) — külön tétel, ha kell.
- Keresőmező tartalmának megőrzése.

## Viselkedés (EARS)

1. HA a tanuló szűrőt választ (chip / „Mind” / „Gimi felv.”), AKKOR a választás a lap `sessionStorage`-ába kerül
   (`websuli:home-filter`, `{ classroom, track }`).
2. AMIKOR a főoldal ugyanabban a lapban újra megnyílik, ÉS van érvényes megőrzött szűrő, AKKOR az az első rendereléstől
   érvényes, és a `learnerGrade` első alkalmazása nem írja felül.
3. HA a megőrzött évfolyamhoz már nincs anyag (vagy a csoport eltűnt), AKKOR a mai alapviselkedés érvényes.
4. HA a tanuló közben a névkártyán évfolyamot vált (`learnerGrade` változik), AKKOR az új évfolyam érvényes, és az kerül megőrzésre.
5. HA a `sessionStorage` nem elérhető (privát mód / tiltás), AKKOR a mai viselkedés marad, hiba nélkül.

## Megoldás

- Új tiszta modul `source/client/src/lib/home-filter-session.ts`: `HOME_FILTER_SESSION_KEY`, `parseHomeFilter(raw)`
  (szigorú érvényesítés), `restorableHomeFilter(saved, hasClassroom, hasTrack)`.
- `UserFileList.tsx`: a megőrzött szűrő beolvasása csatoláskor (`useRef`), kezdőérték + az első `learnerGrade`-alkalmazás
  ezt használja (nem admin), írás effektből, amikor a lista már betöltött.

## Elfogadás

- Unit: `source/tests/home-filter-session.test.ts` (érvényes / sérült / ismeretlen alak, eltűnt évfolyam).
- E2E (mobil 360×640): `source/tests/home-filter-return.spec.ts` — „5.” chip → kártya → `/preview/…` → böngésző-vissza és
  fejléc „Vissza”: az „5.” chip `aria-pressed=true`, a lista csak 5. osztályos; új lapon nincs visszaállítás.
