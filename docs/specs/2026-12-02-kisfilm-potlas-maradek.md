# KISFILM-POTLAS-MARADEK — a 2 bukott próba után végleg kimaradó fejezetek 3. köre

Feladat-DB: `KISFILM-POTLAS-MARADEK` (szülő `KISFILM-KODBOL-POTLAS`, prio 1).

## Mért helyzet (2026-12-02 ~15:00, a pótló naplói: `D:/tmp/kisfilm-kodbol-potlas/<lecke>.json`, `osszesito.json`)
- Halmozott: 1466 kész, 178 sikertelen próba, 57,97 USD (≈0,035 USD / fejezet). Fejezetenként az UTOLSÓ kimenet: 1631 fejezet,
  ebből 164 bukott (95 lecke).
- A bukások oka (utolsó próba):
  | Osztály | db | A #754 kezeli? |
  |---|---|---|
  | B: `say`-hossz (lépés ≤ 100/130/140 karakter, összesen ≤ 900) | 75 | igen — a javító kör minden hosszhibát lát + célzott rövidítő kör |
  | A: teljes hossz > 75 mp (a FIZETETT hang után mérve) | 38 | igen — hang előtti hosszbecslés + rövidítés |
  | C: képi mező sémahossza (`visual.bullets/right/result/...`) | 31 | részben — a javító kör a sémabukásnál is látja a hosszhibákat, de a képi mezőre nincs rövidítő kör |
  | D: sorszám számjeggyel a `say`-ben | 13 | nem |
  | E: egyéb (nem JSON válasz, kitalált szám, markdown, bemutatkozás, sorrend) | 7 | nem |
  A 164-ből ~113 (69%) olyan osztály, amelyet a #754 célzottan javít; a többi (51) véletlenszerű modellhiba, új próbán részben
  átmegy.
- A futó pótló (`futtat3.sh`, 1. kör 2026-12-01 18:07 óta) a #754 ELŐTTI kóddal fut (`CODE_CLIP_VERSION = 1`). A 2. és 3. kör előtt
  `git pull`-t csinál a fő checkoutban → a 2–3. kör már a #754-es kóddal (`CODE_CLIP_VERSION = 2`) fut. A `clipTodo` a régebbi
  kódverzióval bukott sort NULLÁZOTT próbaszámmal veszi újra (`codeVersion !== CODE_CLIP_VERSION → attempts: 0`) — a verzióemelés
  miatt minden eddig kimaradt fejezet jogosult, a 2–3. kör így 2 új próbát ad (#754 kóddal, Nova-hanggal).
- Ami ezután marad: a #754-es kóddal is kétszer bukott fejezet (`codeVersion 2, attempts 2`) — a `CLIP_MAX_ATTEMPTS = 2` miatt
  a pótló sem veszi fel többé. Ez a végleges maradék.

## Gyökérok
A próbaszám-korlát (2) a szerver gyártására méretezett (fizetős hívások korlátja a háttérkörben); a kézi, költségplafonos
pótlásnak nincs módja egy célzott további körre — a verzióemelésen kívül.

## Nem-cél
- Nem változik a szerver háttérkörének `CLIP_MAX_ATTEMPTS = 2` korlátja és a napi keret; nincs új szolgáltató, hangsorrend vagy
  költségmodell; a kész kisfilmet a pótló továbbra sem írja felül; nincs automatikus indítás (a 3. kört a fő session indítja);
  nem lesz elosztott (több gépes) költségkeret — egy kimeneti mappára egy futás (futászár).

## Javítás (egy PR)
1. `clipTodo(lesson, rows, code, maxAttempts = CLIP_MAX_ATTEMPTS)` — a szerver változatlanul 2-vel hívja.
2. `clipBackfillMaxAttempts(raw)`: a pótló `--max-attempts <n>` kapcsolója (alap `CLIP_MAX_ATTEMPTS`; 1–4 egész, különben hiba).
3. `scripts/kisfilm-kod-potlas.mts`: `--max-attempts` a lista-összeállításra és a zár alatti újraolvasásra is.

4. Review-javítás: a pótló futászárat vesz a kimeneti mappára (`.potlas.lock`, pid; élő pid esetén kilép) — így az összesítő és a
   plafon nem versenyez; a `makeAndStoreCodeClip` a fizetős hívás ELŐTT tartósan lefoglalja a próbát (`claimed` sor), megszakításnál
   (abort) visszaadja — újraindítás nem számlázhatja újra ugyanazt a sorszámú próbát.

## 3. kör (futtató: `D:/tmp/kisfilm-kodbol-potlas/futtat4.sh`, NEM indul magától)
- A fő session indítja, ha a `futtat3.sh` végzett. Előfeltétel-őr: nem fut másik pótló; a fő checkout a mainen, tiszta; ha a kód a
  `producer` oszlopot írja (KISFILM-NAPI-KERET-EHEZES), az élő DB-ben az oszlopnak léteznie kell (különben minden írás bukna).
- A főág kódjával, a kód alapértelmezett hangláncával (Gemini Aoede → OpenAI nova; NINCS `LESSON_CLIP_TTS_PRIMARY`), külön
  napló-/összesítő mappában (`kor4/`), költségplafon 15 USD (≈ 164 fejezet × 0,035 × 2 próba ≈ 11,5 USD + tartalék).
- `--max-attempts 3`, ha a főágon már van (különben a kód alapértéke — ekkor csak a verzióemelés miatt jogosult fejezetek).
- Száraz mód: `futtat4.sh --dry` — csak listáz (élő DB csak olvasva, kulcs és fizetős hívás nélkül).

## Elfogadás
- RED: a 2-szer bukott (aktuális kódverziós) fejezetet a `clipTodo` alapból kihagyja, `maxAttempts = 3`-mal felveszi
  (`attempts: 2`); a kapcsoló érvénytelen értéket elutasít.
