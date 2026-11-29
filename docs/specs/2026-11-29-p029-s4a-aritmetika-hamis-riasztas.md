# Terv: P-029 S4a — a számolási ellenőrző hamis riasztásai

Szülőterv: `docs/specs/2026-11-18-tananyag-gyartas-minoseg.md` „S4 — Olcsó, szkriptes javítások” (S4a) és a 3.4 szakasz;
végrehajtási lépések: `docs/specs/2026-11-18-tananyag-gyartas-minoseg-vegrehajtas.md` „S4a” (547. sor). Feladat: P-029
(sorrend S4a → S4b → SK3). Elfogadás: E22.

## Mért tény (2026-11-29, főág a061a950)

- `tests/arithmetic-false-alarms.test.ts` nem létezett. A végrehajtási terv 1. pontjának eseteiből szintetikus bemenettel a
  `falseArithmeticClaims` 11-ből 10 helyes állításra hibát adott (`49 = 7²`, `168 = 2³ · 3 · 7`, `12 = 2² · 3`, `45 = 5 · 3²`,
  `CO2 = 44`, `CH4 = 16`, `O2 = 32`, `ΔH1 = −120 kJ/mol`, `Q1 = −200 kJ`, `E2 = −70`); a `2^3 = 8` csak azért nem bukott, mert a
  `^` utáni láncot egyáltalán nem ítélte meg — így a hamis `2^3 = 9` és `2³ = 9` sem bukott (elnémult valódi hiba).
- A `referenceValueProblems` a négy helyes kérdés + referencia párból mind a négyre hibát adott (méretarány `1 : 50 000` osztásként,
  a `4 2/7` vegyes szám tört része önálló kifejezésként, a `10–11` tartomány kivonásként, az „a −3(x − 4)” névelője ismeretlenként).
- Élő telemetria (csak olvasva, `lesson_workflow_runs`): 28 futás tartalmaz „hibás számítás” jelzést, de a pillanatképben a
  számjegyek maszkoltak (`#`), konkrét esetet nem adnak — a regressziós készlet a 3.4 szakasz reprodukált bemenetosztályaira épül.

## Cél

1. Kitevő: a felső indexes (`²`, `³` …) és a `^` kitevő a lánctag része, hatványként értékelődik (az üzenetben az eredeti alak
   marad: „49 = 6² (helyesen: 49)”).
2. Betűhöz közvetlenül tapadó számjegy (vegyjel, indexelt jel) nem önálló szám — a lánc ilyen ponton nem indul.
3. A kérdés kifejezésének kiolvasása: arány / méretarány (`arány` szó előtte), vegyes szám tört része, szóköz nélküli nagykötőjeles
   NÖVEKVŐ tartomány nem műveleti lánc; a próza-szó utáni „a” / „az” névelő a polinomjelölt előtt nem ismeretlen.
4. Ellenpróbák változatlanul hibát adnak: `7 · 8 = 54`, `49 = 6²`, `2³ = 9`, `2^3 = 9`, `3/4 + 1/4 = 2`, `12 = 2² · 5`;
   „Mennyi 12 · 12?” + `124`; „Mennyi 20 − 7?” + `12`; „Mennyi 84 : 4?” + `20`.

## Nem cél

- Zárójeles kifejezés értékelése, a pontozó (`gradeTypedAnswers`) viselkedése, a `shared/polynomial.ts` jelölt-képzése (a névelő
  kiszűrése csak a referencia-ellenőrzés bemenetén történik, hosszmegtartó maszkolással).
- S4b (idézet-áthelyezés, zárt világ-lista, szókeret-mondat, `telemetry.fixReasons`) — külön PR.

## Elfogadás

- [ ] E22: a 3.4 hét bemenetosztálya (kitevő, vegyjel, jelindex, arány, vegyes szám, tartomány, névelő) nem ad hibát; a valódi
  számolási hibák felismerése megmarad (ellenpróba-készlet ugyanabban a tesztfájlban).
- [ ] Regresszió: `tests/source-arithmetic-corrections.test.ts`, `tests/single-choice-arithmetic-t5.test.ts` és a számolási /
  referencia-ellenőrzőt importáló többi teszt zöld; `tests/no-lookbehind-client.test.ts` zöld.
