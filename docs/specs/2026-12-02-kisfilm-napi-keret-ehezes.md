# KISFILM-NAPI-KERET-EHEZES — a pótló ne egye el a szerver napi kisfilm-keretét

Feladat-DB: `KISFILM-NAPI-KERET-EHEZES` (szülő `KISFILM-KODBOL-POTLAS`, prio 1).

## Mért hiba (élő DB, 2026-12-02, csak olvasva)
- A szerver háttérköre (`runClipRound`) a napi plafont (`LESSON_CLIP_DAILY_LIMIT`, élesben 5 lecke/nap) a
  `lessonsToday()`-ből számolja: a `lesson_clips` mai (UTC) napon frissített sorainak DISZTINKT leckéi — gyártótól függetlenül.
- A helyi pótló (`scripts/kisfilm-kod-potlas.mts`) és az Aoede-újrahangosítás (`scripts/kisfilm-ujrahang.mts`) ugyanebbe a
  táblába ír (`origin = 'auto'`, ugyanaz a `model`): 2026-12-01-én 66, 2026-12-02-án 123 lecke kapott frissített sort.
  A plafon így minden nap a nap elején betelik, a szerver a FRISS leckét kihagyja.
- Bizonyíték: a `6f01b5a5-7720-4d7a-bf8e-d66a104c084b` lecke (Kémia 9., publikálva 2026-12-02 06:23) — 0 kisfilm-sor.
- A gyártási lista a `CLIP_FRESH_DAYS` (3 nap) ablak: aki ebből kiesik, a szerver már soha nem pótolja (csak a kézi pótló).
- Publikálási ütem (élő, 20 nap): napi 1–5 lecke.

## Gyökérok
1. A napi keret nem a SZERVER saját gyártását méri, hanem minden írást a táblába.
2. A gyártási ablak azonos a „friss” (kliensnek `pending`) ablakkal — a keret-éhezés miatt kimaradt lecke végleg kiesik.

## Javítás (egy PR)
1. Új oszlop: `lesson_clips.producer` (`server` | `backfill` | `revoice`, NULL = régi sor) — migráció `0051` (a `0050` a mainen foglalt), Drizzle-séma.
2. `ClipStore.upsert` kötelező `producer` mezőt kap; a `dbClipStore.upsert` írja. A szerver köre `server`, a pótló `backfill`,
   az újrahangosítás `revoice` jelöléssel ír (`makeAndStoreCodeClip` `job.producer`).
3. `lessonsToday()` csak a `producer = 'server'` sorokat számolja. A régi (NULL) sorok nem számítanak — a telepítés napján a
   szerver legfeljebb egy napi keretnyi (5 lecke) gyártást végezhet a már aznap megtörténtek fölött (vállalt, korlátos).
4. Gyártási ablak: `CLIP_CATCHUP_DAYS = 14` — a szerver a legutóbbi 14 nap publikált leckéinek hiányzó kisfilmjeit gyártja
   (a legfrissebb elöl, a napi kerettel). A kliens `pending` jelzése marad a 3 napos `CLIP_FRESH_DAYS`-en.
   A `freshLessons` lekérdezés felső korlátja 50 → 100 (napi ≤5 publikálás × 14 nap = ≤70).

Nem változik: a napi keret értéke, a médiakeret, a memóriaőr, a próbaszám (`CLIP_MAX_ATTEMPTS`), a zár.

## Elfogadás
- RED: (a) a szerver köre `producer: "server"`-rel ír; (b) a 3 napnál régebbi (5 napos), kisfilm nélküli lecke a körben gyártást
  kap; (c) integrációs: `lessonsToday()` csak a szerver sorát adja vissza (backfill / revoice / NULL nem), a migráció és a séma
  egyezik.
- Merge után: a pótlandó friss leckék (a jelentésben listázva) a következő szerver-körben gyártást kapnak.
