# Végrehajtás: P-029 S4a — a számolási ellenőrző hamis riasztásai

Terv: docs/specs/2026-11-29-p029-s4a-aritmetika-hamis-riasztas.md

Ág: `fix/p029-s4a-aritmetika-hamis-riasztas`, munkafa `.claude/worktrees/p029s4a` (a főágról). Feladat: P-029 (S4a → S4b → SK3).

## Lépések

1. Docs-commit (ez a fájl + a terv).
2. RED: `tests/arithmetic-false-alarms.test.ts` — 11 helyes állítás + 1 mondatba ágyazott eset, 6 ellenpróba + üzenet-ellenőrzés,
   4 helyes kérdés + referencia pár, 2 ellenpróba-teszt. RED-futás: 25 tesztből 18 bukik (a helyes esetek + a `2³ = 9` / `2^3 = 9`
   elnémult ellenpróbái).
3. Kód: `server/studio/tools/arithmetic-claims.ts` (kitevős tag a láncban + `resolvePowers`; betűhöz tapadó lánckezdet kihagyva),
   `shared/answer-value.ts` (`isNonOperationChain`: arány / vegyes szám / tartomány; `withoutArticles` a polinomjelöltek előtt).
4. Ellenőrzés: az új teszt 25/25; a számolási / referencia / polinom modult importáló 15 tesztfájl 163/163; `npx tsc --noEmit -p .`,
   `npm run check:test`, eslint a három fájlon, `tests/no-lookbehind-client.test.ts`; teljes `npm test` a lánc előtt.

## Eltérés a tervtől

- A végrehajtási terv az `answer-value.ts`-ben „kifejezés előtt álló névelőt” említ; a névelőt a polinomjelölt-képzés (`shared/polynomial.ts`)
  olvasta ismeretlennek. A javítás a referencia-ellenőrzés bemenetén maszkol (hosszmegtartó), a közös jelölt-képzést (és így a tanulói
  válasz pontozását) nem módosítja.
- A `2^3 = 9` és `2³ = 9` ellenpróba új: a régi kód ezeket nem ítélte meg (a `^` utáni láncot kihagyta, a `²`-t eldobta) — a
  javítás után valódi hibaként buknak.
- Élő telemetriából konkrét eset nem gyűjthető (maszkolt számjegyek), lásd a terv „Mért tény” szakaszát.
