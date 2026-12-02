# Tananyag-minőség — a kapuk alapvonala (SK5b, 2026-12-02)

Mérő: `source/scripts/measure/gate-baseline.mts` (P-033-SK5B; terv `docs/specs/2026-12-02-p033-sk5b-kapu-alapvonal.md`).
Futás: 2026-12-02, élő adatbázis CSAK olvasva (egy pillanatkép, ROLLBACK), fizetős hívás nélkül; élő revision 5f9fe779.
Csak összesített számok — azonosító, cím, fejezetcím, idézett minta nincs a kimenetben.

| kapu | mit vizsgál | vizsgált | átmegy | arány | éles mód |
|---|---|---:|---:|---:|---|
| release (SK4) | minden kiadott lecke (anyagonként a legutóbbi publikált változat) | 268 | 211 | 79% | enforce |
| variety (SK2b) | kiadott lecke, a futás program által kiosztott fejezetmintával | 23 | 22 | 96% | report |
| sourceCoverage (SK1) | kiadott lecke, a térképnek van forrásvizuál-leltára | 15 | 1 | 7% | report |
| runBudget (SK3) | minden telemetriás futás; küszöb 12,07 USD / futás, 177,04 USD / nap | 257 | 241 | 94% | jelzés |

## Leggyakoribb bukási okok (lecke / előfordulás)

**release** — 57 bukó lecke:
- 31 / 57: `underscores` egy kidolgozott példa (`example`) `problem` mezőjében
- 14 / 19: `source-file` („a forrás szerint”, „PDF”) a `misconceptions` szövegében
- 5 / 19: `underscores` a kvíz válaszlehetőségeiben (`experience.quiz[].options[]`)
- 5 / 13: `source-file` a kvíz visszajelzésében
- 5 / 8: `source-file` egy blokk visszajelzésében

Kiegészítő mérés (ugyanazon a pillanatképen): 33 leckében van `underscores`-találat a `problem` / `options` mezőben, és **23 lecke
(8,6%) KIZÁRÓLAG emiatt bukik**. A minták kiegészítős feladatok (pl. „Egészítsd ki: My sister ___ at 7 o'clock.”, „___ a
computer.” mint válaszlehetőség) — ez **hamis riasztás**: a kitöltendő hely a feladat része. A kapu `enforce` módban fut, tehát
egy új nyelvi / kiegészítős lecke közzététele emiatt elmaradna (javító kör nélkül). → új tétel: **P-033-SK5C** (a `___`
megengedett a kidolgozott példa feladatában és a kvíz válaszlehetőségeiben; új mutációval). A javítás után a release-arány
várhatóan 234 / 268 (87%).
A `source-file` találatok (20 lecke) valódiak: a gyerek nem látja a forrást, a „forrás szerint” fordulat neki értelmetlen; ezek a
kapu (SK4) előtti leckék.

**variety** — 1 bukó: egy fejezetben a kiosztott ábra hiányzik. Jelzések: 12 / 23 leckében egy ábrafajta aránya 40% fölött;
2 leckében a try-arány 1/3 alatt.

**sourceCoverage** — 14 / 15 bukik: a forrás feladatainak hűsége a minimum alatt (14 lecke), a képes kártya / feladat tételek
aránya a minimum alatt (14), hivatkozó blokk nélküli szabálydoboz (10), táblázat (10), feladat (10). Ez nem hamis riasztás: a
leckék az S3a / S3b (forrásábrák a szerzőnél és a banknál) előtt készültek — ezért a kapu `enforce`-ra váltása (P-028-S3B4)
csak az S3b-1..3 után és új mérés alapján javasolható.

**runBudget** — 14 futás lépte át a futásonkénti 12,07 USD-t, 2 napon ment a napi összeg 177,04 USD fölé (a jelzés naponként
egyszer).

## Következmények

- P-033-SK5C (új, prio 2): release kapu — kiegészítős `___` hamis riasztás (8,6% csak emiatt bukik; enforce módban új lecke
  közzétételét állítaná meg).
- A sourceCoverage `enforce` előtt (P-028-S3B4) ezt a mérőt újra kell futtatni.
- A variety kapu `enforce`-ához (P-030-SK2-ENFORCE, tulajdonosi döntés) a 96% kedvező alap; a 40%-os ábrafajta-jelzés gyakori.
