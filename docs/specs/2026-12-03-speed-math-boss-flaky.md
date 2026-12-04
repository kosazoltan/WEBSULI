# SPEED-MATH-BOSS-FLAKY — a gyenge-pont teszt a következő kérdésre állapot szerint vár

Feladat-DB: JATEKTESZT-STABIL (az utolsó helyi E2E-flaky: `speed-math-boss.spec.ts:112 › Zéró-robot: a négy válaszcél
közül bármelyik kiválasztható érintéssel`, a heavy part 2/5-ben két teljes futásban 1-1 flaky, elszigetelten 30/30 zöld).

## Mért gyökérok
- A teszt minden választás után `expect(… [data-correct]).toHaveCount(0, { timeout: 10_000 })`-val várt „a következő
  gyenge-pont kérdésig”: egy ÁTMENETI állapotra (épp nincs drón), nem a következő kérdésre.
- A játékban a rossz válasz megoldás-kijelzése 2000 ms (`REVEAL_WRONG_MS`), a következő főellenfél-kérdés a válasz után
  `BOSS_QUESTION_GAP_MS` = 3200 ms játékidővel jön → a drón nélküli ablak ~1,2 s. A JATEK-FIX-IDOLEPES (fix időlépés) óta a
  játékidő lassú képkockánál is a valós idővel halad, így az ablak terhelés alatt sem nyúlik meg (előtte a lassított játékidő
  szélesítette).
- A Playwright `toHaveCount` a várakozás elején 100/250/500 ms, utána 1000 ms-onként kérdez; terhelés alatt egy lekérdezés
  maga is több száz ms. Ha egyik lekérdezés sem esik az ~1,2 s-os üres ablakba, a következő kérdés 4 drónja már fent van
  → `Expected: 0, Received: 4` 10 s után (a kérdés lejárata + kijelzése is belefér).
- Mérés (2026-12-03, integrációs fej ab62a6c4, műszerezett spec-másolat: pointer-, MutationObserver- és képkocka-napló):
  - nyugodt gép: heavy part 2/5 sorrendben 2× (210 teszt) — a spec zöld; CDP CPU-lassítás 4×/8× — 16/16 zöld;
  - 24 CPU-terhelő folyamat mellett (a teljes E2E-futás alatti gépterhelést modellezi): **2/10 bukás**, mindkettő a fenti
    `toHaveCount(0)` sorban; az érintés minden esetben a helyes drónra esett (`pointerdown` célpont = a választott drón), a
    választás `wrong`/`correct` állapota megjelent — nincs takart cél, nincs WebGL-vesztés, nincs szünet-dialógus.
- Következtetés: tesztoldali versenyhelyzet (pollozott átmeneti állapot), nem játékhiba.

## Döntés
A teszt a megválaszolt kérdés saját drónjára vár: a választás előtt elkéri az elem-hivatkozást (a drónok kulcsa a kérdés
azonosítója — a következő kérdés új elemeket renderel), és `waitForFunction(d => !d.isConnected)`-del várja, hogy a
megválaszolt kérdés drónja lekerüljön a DOM-ból. Ez állapot, nem idő; a 10 s-os keret, az összes állítás és a 12 körös
plafon változatlan (nincs timeout-emelés, retry, skip vagy lazítás). A játék kódja nem változik.

## Elfogadás
- RED: a régi várakozással 24 CPU-terhelő mellett a spec bukik (mért 2/10, `Expected: 0, Received: 4`).
- GREEN: ugyanazzal a terheléssel a javított spec 20× zöld; a spec 20× zöld; az integrációs ágon (teljes javcsomag) a heavy
  part 2/5 3× zöld (`--retries 1`, flaky = 0).
