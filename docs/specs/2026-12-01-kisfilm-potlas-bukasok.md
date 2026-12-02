# KISFILM-POTLAS-BUKASOK — a kódos kisfilm-pótlás bukásainak gyökérokai és javítása

Feladat-DB: `KISFILM-POTLAS-BUKASOK`. Mérés: az élő pótlás naplója (`D:/tmp/kisfilm-kodbol-potlas/run-v3-1.log`, Nova-hang,
2026-12-01 23:15-ig: 380 kész, 72 bukott, 15,9 USD).

## Mért okok

### 1. „A kisfilm legfeljebb 75 mp lehet (most 76–93 mp)” — 22 bukás, mindegyik a FIZETETT hang után
- A tempó-igazítás fut: a naplóban 0 „tempó-átalakítás sikertelen” figyelmeztetés; az ffmpeg a PATH-on van (`FFMPEG_PATH` nincs
  beállítva, a `mp3Tempo` a `ffmpeg`-et hívja). Helyi próba (`mp3Tempo` + `mp3DurationMs`, ffmpeg-gel gyártott 24 kHz-es mp3):
  10 080 ms → ×1,05: 9 613 ms, ×1,18: 8 568 ms (elvárt 9 600 / 8 542) — a hosszmérés helyes. A 299 kész fejezetből 24-nek a nyers
  hangja (alsó becslés) 78,75 s fölött volt, ezek ×1,05-tel nem fértek volna be → az adaptív faktor ténylegesen ×1,18-ig gyorsít.
- A „most N mp” a lépések `ms`-ének összege (a GYORSÍTOTT mp3 keretszámolt hossza). Minden bukásnál N ≥ 76 → a nyers hang ≥ 89,7 s,
  azaz a ×1,18-as plafon sem elég.
- Gyökérok: a hosszkorlát (studio/cinema 900, play 700 karakter) a `say` SZÁMJEGYES szövegét méri, a hangmodell viszont a
  `spokenHu` kiolvasott szövegét kapja („3845” → 28 karakter kimondva). A bukott fejezetek kimondott szövege medián 953, legfeljebb
  1256 karakter volt. Mért beszédtempó (3526 Nova-hívás): ms ≈ 1080 · lépés + 78 · kimondott karakter (medián 11,45 karakter/s);
  a becslés hibája 42 tiszta fejezeten: átlag −1,3 s, szórás 2,6 s, max +5,8 s.

### 2. Szöveghossz: „összesen legfeljebb 900 karakter” (6×), „N. lépés legfeljebb 130 karakter” (5×) — 3 szöveghívás után
- A javító körök egyszerre egy hibaosztályt látnak: ha a válasz a sémán (zod) bukik (pl. `visual.right` > 60 karakter — ez a 2.
  kör leggyakoribb oka), a szerkezeti kapu (lépés- és összhossz) NEM fut, és a `lengthHint` is üres (csak sémahelyes válaszra
  számol). A `say`-hosszhibát a modell így csak a 3. (utolsó) körben látja, vagy addig sem.
- A modell karakterre pontosan nem számol: a 3. körben megkapott „7. lépés 135 > 130” után is 135 maradt (mért).

### 3. Egyéb (nem e szelet): 2× „Expected object, received null” (nem JSON válasz), 2× lépéssorrend, 2× üres visual mező.

## Javítás (egy PR — a diff < 400 sor)
1. **Hang előtti időbecslés + célzott rövidítő kör** (`server/lesson-clips-code.ts`): `estimateNarrationMs` (mért együtthatók);
   ha a becslés > `CODE_NARRATION_BUDGET_MS` (84 s nyers = ×1,18-cal 71,2 s, a +5,8 s-os legnagyobb becslési hibával is ≤ 75 s
   közelében), EGY olcsó szöveghívás (~0,003 USD) csak a `say` mezőket kéri rövidebben, lépésenként megadott karakterkerettel
   (`{"say":[…]}`). Az eredményt a meglévő validátor (`codeClipProblems`) ellenőrzi; hibás / nem rövidebb válasznál az eredeti
   marad (a ×1,18-as tempó és a 75 s-os kapu változatlan). A hang csak ezután készül → nem vész el fizetett hang.
2. **Javító kör minden hosszhibát lát**: sémabukásnál is a nyers JSON `say`-hosszai alapján bekerül a lépés-/összhossz-hiba és a
   hossz-segítség (lépésenkénti hossz, szükséges rövidítés).
3. **Utolsó, célzott hossz-kör**: ha a 3 kör után CSAK `say`-hosszhiba marad, ugyanaz a rövidítő hívás a túl hosszú lépéseket a
   kerethez igazítja (determinisztikus visszaellenőrzéssel).

Nem változik: `CODE_CLIP_LIMITS` (a tárolt kisfilmek sémája), a tempóplafon (×1,18), a 75 s-os kapu.

## Várható hatás
A 72 bukásból 22 (75 s) a hang előtt rövidítéssel elkerülhető (nyers ≥ 89,7 s ↔ becslés ≥ ~84 s), a 11 hosszbukás nagy része a
célzott körrel; ~33/72 bukás (a teljes 452-ből ~7 százalékpont) — várt bukási arány ~16% → ~9%. Költség: a kész fejezetek ~5%-a (mérve 14/299)
(becslés > 84 s) kap egy +0,003 USD-s hívást.
