# KISFILM-KODBOL K5 — teljes pótlás (végrehajtás)

Terv: docs/specs/2026-11-30-kisfilm-kodbol.md

## Futtatás
- Futtató: `D:/tmp/kisfilm-kodbol-potlas/futtat.sh` (főági checkoutból, soros, folytatható; legfeljebb 3 kör, de fejezetenként
  legfeljebb 2 próba (`CLIP_MAX_ATTEMPTS=2`): a 2. kör az egyszer bukott fejezeteket próbálja újra, a 3. kör csak a megszakadt futást
  folytatja). A javítások előtti bukások 1 próbát használtak el, így az újrapróbájuk már az új kóddal fut (a futtató a javítások
  beolvadásáig szünetel), halmozott plafon 149 USD (a próbával együtt < 150), médiakeret- és memóriaőr-megállás.
- Napló: `D:/tmp/kisfilm-kodbol-potlas/<lecke>.json`, `osszesito.json`, `run-<kör>.log`, `futtato.log`; mentés előtte:
  `backup/lesson_clips-20261130.csv` (320 sor).
- Száraz futás (2026-11-30): 229 lecke / 2001 fejezet vár.

## Mért első kör (első 15 fejezet)
- ~1 fejezet / perc, 0,029 USD / fejezet átlag; 5/15 bukás: 4× az összkarakter-plafon (815, 848, 872, 1025 > 800), 1× szerep-sorrend
  (`proof` az `example` után), 1× 75 s-os határ.

## Javítás (ebben a PR-ban)
- `shared/clip-scene.ts`: összkarakter-plafon play 620 → 700, studio/cinema 800 → 900. Indok (mérve K3): 1000 karakter = 88 s nyers
  hang; 900 karakter ≈ 79 s → ×1,08 tempóval 73 s (a ×1,18-as plafonon belül), így a 75 s-os hangkapu továbbra is tart.
- `server/lesson-clips-code.ts`: a modell lépéseit a tanító szerepsorrend szerint stabilan rendezzük a kapu előtt (a nyitány
  első, az összefoglaló utolsó marad) — a sorrend-hiba nem kerül fizetős javító körbe.
- A futó első kör a régi kóddal halad; a 2. kör (újrapróba) a beolvadt kódot futtatja (a futtató minden kör előtt frissíti a
  főági checkoutot).

## Ellenőrzés
- `node --import tsx --test tests/clip-scene.test.ts tests/lesson-clips-code.test.ts` (új: rendezés, új plafon).
