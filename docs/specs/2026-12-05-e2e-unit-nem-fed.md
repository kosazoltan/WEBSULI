# E2E-UNIT-NEM-FED — az E2E és a nehéz CPU-lépések nem fedik egymást

Tulajdonosi döntés (2026-12-05, űrlap): „Ne fedjék egymást: amíg E2E fut, a nehéz CPU-lépések (unit, típusellenőrzés,
build) várnak, és fordítva.” Felülírja a `2026-12-03-e2e-repo-zar.md` „nincs `nehez.sh`-hívás” pontját a `gate-e2e.mjs`-re.

## Mért ok (FLAKE-ADVENT-1205)
- A `fix/e2e-repo-zar` ág `gate:e2e`-je csak a repózárat tartotta; a gqcache-lánc teljes unit-készlete ugyanakkor futott →
  ~45 s-os ablakban a tesztidők 1,5–13×-ra nőttek, 3 adventi teszt flaky lett (retry-n átment).
- A main `gate-e2e.mjs` `holdNehez()`-e kizárólagos nehez-zárat vett, de KÖZÖS `.gate/nehez-held.flag`-gel: a fő E2E tartója
  kilépéskor törölte a frissen indult `--extra` tartó flagjét → „nehez.sh holder exited (0)”.

## Megoldás
1. A `gate:e2e` (teljes és `--extra`) a repózár MELLÉ a Hermes-agent `nehez.sh` KIZÁRÓLAGOS zárát is felveszi
   (`NEHEZ_KIZAR=1` → mind a `NEHEZ_SLOTS` hely; gépszintű: `%LOCALAPPDATA%/hermes/cache/websuli-nehez.lock[.N]`).
   Sorrend: nehez (külső) → repózár (belső): egy `nehez.sh`-ba csomagolt kézi `test:e2e` (1 hely, majd repózárra vár) így
   nem kerül holtpontba velünk. Örökölt futás (`GATE_E2E_LOCK_HELD` élő tartóval) nem kér nehez-zárat (a tartóé már megvan).
   `GATE_E2E_NO_NEHEZ=1` / hiányzó `nehez.sh` → kihagyás naplósorral.
2. A flag futás-egyedi: `.gate/nehez-held.<pid>.flag` (tartalom `held <tartó-pid>`). A tartó csak a SAJÁT tartalmú flagjét
   törli; ha a fájl tartalma már nem az övé, kilép törlés nélkül.
3. A tartó a saját nehez-helyeinek `start` fájlját percenként frissíti (a `nehez.sh` 5400 s-os elárvulás-őre a 1,5–3 órás
   E2E alatt ne vegye el); a repózár életjele változatlan.
4. Az `extraDeadline(lockedAt)` a MINDKÉT zár megszerzése utáni időponttól számol.

## Elfogadás (EARS)
- AMIKOR két tartó egymás után indul, a korábbi kilépése NEM törli a későbbi flagjét.
- AMÍG egy nehez-lépés fut, a `gate:e2e` nem kér repózárat és nem indít E2E-t; AMÍG a `gate:e2e` tartja a zárat, egy
  `nehez.sh` alatti lépés vár.
- AMIKOR mindkét zár megvan, a `lockedAt` ekkor rögzül, és a `--extra` határideje ettől számol.

## Nem cél / nyitott
- A `qa:ci-local` unit-tests / typecheck / build jobja (más lánc kapuja) jelenleg nem `nehez.sh` alatt fut — azt ez a
  változás NEM zárja ki; külön feladat (ci-local jobok nehez-helye).
