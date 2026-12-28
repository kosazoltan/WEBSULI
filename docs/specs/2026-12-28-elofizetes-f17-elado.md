# Spec: Előfizetés F17 – az eladó a Gombház 2003 Bt.

> Dátum: 2026-12-28 · Szerző: Claude, Kósa Zoltán megbízásából · Állapot: ELŐKÉSZÍTVE (a könyvelő javaslata, 2026-12-28; élesítés csak a tulajdonos külön döntésével)
> Előfeltétel: F9 (jogi oldalak), F16 (Számlázz.hu).

## 1. Cél

A WebSuli szolgáltatója, a szerződő fél, a számla kiállítója és az adatkezelő ugyanaz a cég legyen: a Gombház 2003 Bt.

## 2. NEM cél

- Áfakulcs a programban: élesítéskor `BILLING_VAT=AAM` a kiszolgálón.
- Stripe- és Számlázz.hu-fiók nyitása: a cég képviselőjének dolga.

## 3. Érintett területek

- `source/shared/legal.ts`, `source/tests/{legal-pages,billing-szamlazz}.test.ts`

## 4. Rögzített döntések

1. A cégadatok a cégbíróság 2026. augusztus 14-i végzéséből valók. Az elérhetőség (e-mail, telefon) változatlan.
2. A székhely és a bíróság azonos a korábbiéval, ezért a békéltető testület és a kormányhivatal sora marad.
3. Csak ez az egy hely (`PROVIDER`) nevezi meg a céget; a lábléc, a levelek és a jogi oldalak innen veszik.
4. Külön ágon marad, amíg a tulajdonos nem dönt. Visszavonása egyetlen változtatás visszavonása.

## 5. Elfogadási kritériumok

| # | Kritérium |
|---|---|
| E1 | Az impresszumban az új cég teljes neve, székhelye, cégjegyzékszáma és adószáma áll |
| E2 | Egyik jogi oldalon és a számlakérésben sem marad a korábbi cég neve vagy száma |
| E3 | A mondatok névelője az új névhez illik |
