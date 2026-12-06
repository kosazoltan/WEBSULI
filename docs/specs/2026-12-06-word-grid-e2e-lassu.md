# WORD-GRID-E2E-LASSU — a 360 px-es szókereső/keresztrejtvény E2E határon járó lassúsága

Előzmény: FLAKE-WORD-GRID-616 (12-04, ág `fix/word-grid-616-flaky`, lánc `wg616` audit-bukás után nem jutott PR-ig).

## Hiba (mért, 2026-12-06)
`source/tests/lesson-word-grid.spec.ts` „review #616: 360 px-en a legnagyobb szókereső és a 15 betűs keresztrejtvény
cellái a blokkon belül, átfedés nélkül” 30 s-os teszt-időtúllépéssel bukik terhelés alatt, és láncokat buktat:

| futás | eredmény |
|---|---|
| szunet-rajz 12-06 03:38 | timedOut 52 s, retry timedOut 36 s |
| e2e-heavy-par 12-06 07:04 (`.gate/e2e-reports/e2e-report-1.json`, heavy 3 worker) | worker 2: timedOut **40,6 s**, retry (worker 4) timedOut **46,4 s** |
| ugyanott, ugyanabban a másodpercben induló testvértesztek (azonos mount) | 1,9 s és 1,3 s |
| éjszakai main (12-06) | 30,1 s |
| 32 korábbi futás mediánja | 12,4 s |

A testvértesztek ugyanazt a `mountBlocks` + `goto` utat járják, terhelés alatt is 1–2 s alatt — a lassúság tehát NEM az
oldalbetöltés, NEM hálózat-várás és NEM fontbetöltés, hanem a teszt saját része. A bukott futás trace-e
(`test-results/…-retry1/trace.zip`) a heavy részekben felülíródott; a lépésidők forrása a 12-04-i műszerezett
spec-másolat (FLAKE-WORD-GRID-616) és a mai, a futtatóban mért mikromérés.

## Mért gyökérok
A teszt a cellák határát és páronkénti átfedését cellánként / páronként EGY-EGY Playwright `expect` hívással
ellenőrzi. A szókereső 14×14 = 196 cella (`buildWordSearch`, determinisztikus), a keresztrejtvény 4×15 = 60 cella:

- átfedés: 196·195/2 + 60·59/2 = 19 110 + 1 770 = 20 880 `expect(overlap, üzenet).toBe(false)`
- határ: 2·(196 + 60) = 512 `expect`
- összesen **21 392 `expect` hívás** egy tesztben.

A Playwright minden `expect`-hez tesztlépést nyit (veremkép-rögzítés, lépés-esemény a munkás → futtató IPC-n, trace-ben
külön bejegyzés `on-first-retry`-nál). Lépésidők:

| lépés (12-04, műszerezett másolat, 3 futás) | idő |
|---|---|
| mount (route + goto) | 0,46–0,68 s |
| szókereső látható | +0,4–0,5 s |
| 196 cella `getBoundingClientRect` | 0,02–0,23 s |
| határ-ellenőrzés (392 expect) | 0,14–0,36 s |
| átfedés tiszta JS-ciklus (19 110 pár, expect nélkül) | **1,0–1,2 ms** |
| átfedés páronkénti `expect`-tel | **7,7–11,5 s** |
| keresztrejtvény (60 cella, 1 770 expect) | 1,25–1,35 s |
| teszt összesen | 10,1–14,8 s |

Mai mikromérés a Playwright-futtatóban (böngésző nélkül, ugyanaz a ciklus, ugyanazok a cellaszámok, üresjáratú gép):
21 392 `expect` = **8 078 ms** (trace bekapcsolva: **9 041 ms**); ugyanaz gyűjtéssel + kindenként 2 `expect`-tel: **3–4 ms**.

Az idő ~85%-a tehát tisztán CPU-kötött `expect`-adminisztráció (≈0,4 ms/hívás). A heavy rész 3 workere mellett a CPU
osztozik, a hívásonkénti költség 3–5×-re nő → 30–50 s; a retry trace-felvétele még lassabb (46,4 s > 40,6 s).

Kizárt gyanúk: viewport-váltás (egyetlen `setViewportSize` a mount előtt), teljes újratöltés (nincs), fix sleep (nincs),
layout-mérő ciklus az appban (a `getBoundingClientRect` egyetlen `evaluateAll`, ≤0,23 s), fontbetöltés / hálózat (a
testvértesztek azonos mounttal 1–2 s).

## Javítás (tesztgyengítés nélkül)
- `source/tests/support/cell-layout.ts`: két tiszta függvény — `cellsOutside(boxes, outer)` és `overlappingPairs(boxes)` —
  ugyanazzal a 0,5 px tűréssel és ugyanazzal a feltétellel, mint a régi ciklus; a hibás cellák / párok listáját adják.
- A spec kindenként EGY `expect(lista, üzenet).toEqual([])` a határra és EGY az átfedésre. Minden cella és minden pár
  ugyanúgy ellenőrzött; bukásnál az üzenet az ÖSSZES hibás cellát/párt felsorolja (több információ, mint az első bukó
  páros `expect`).
- `source/tests/cell-layout.test.ts`: a segéd erejét bizonyítja (határhelyzetek 0,5 px-nél, kilógás balra/jobbra, a
  196-os rácsban beszúrt átfedő cella pontos párjai) — az E2E zöld futása ezt nem tudná igazolni.
- Timeout-emelés, retry, skip, állítás-lazítás NINCS. Az app kódja nem változik (nem az app lassú).

## Elfogadás
- `node --import tsx --test tests/cell-layout.test.ts` zöld; RED: a segéd előtt a teszt modulhiánnyal bukik.
- `npm run check` és `npm run check:test` zöld.
- E2E (fő session): `npx playwright test tests/lesson-word-grid.spec.ts --repeat-each=5 --retries=0` — 15/15 zöld; a 360 px-es
  teszt üresjáratban ~1–2 s (korábban 10–12 s), a heavy terhelés alatt is a testvértesztek 1–3 s-os sávjában.
