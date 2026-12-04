# Terv: P-033 SK5a — a kapuk mutációs őre (közös mutációs táblák)

Követelmény: P-033. Feladat: P-033-SK5 (bontás: **SK5a** — ez a PR; **SK5b** — `scripts/measure/gate-baseline.mts` élő,
írásvédett alapvonal + `docs/handoffs/…-kapuk-alapvonal.md`, külön tétel `P-033-SK5B`). Szülőterv:
`docs/specs/2026-11-18-tananyag-gyartas-minoseg-vegrehajtas.md` „SK5” 1. lépés.

Függés: a `runBudget` kapu tiszta függvényei (`shared/run-budget.ts`) a #757 (P-029 SK3a) ágán vannak — ez az ág arról indul;
a #757 beolvadása után a saját commitok `cherry-pick -x`-szel mainről induló ágra kerülnek.

## Bontás indoka

A skill szeletbontási szabálya: a tiszta teszt-/modulrész egy körben beolvad; az élő alapvonal-mérés (írásvédett élő DB) külön
PR, mert a mérés eredménye (hamis riasztás > 20% → kapujavítás) a következő szelet tartalmát alakítja.

## Cél (SK5a)

1. `server/studio/gates/mutations.ts`: a közös típus (`GateMutationTable<I>` = `{ gate, pass(), run(input), mutations: [{ name,
   mutate, expectProblem }] }`) és a táblák gyűjteménye (`GATE_MUTATION_TABLES`), valamint a nem regisztrált (más bemenetű)
   kapuk listája: `NON_REGISTRY_GATES = ["runBudget"]`.
2. Táblák a kapuk mellett: `release-gate.mutations.ts`, `source-coverage-gate.mutations.ts`, `variety-gate.mutations.ts`,
   `run-budget.mutations.ts` — kapunként legalább 3 mutáció, mindegyik a kapu VALÓDI hibaüzenetére illesztett mintával.
3. `tests/gate-mutations.test.ts`:
   - (a) közös futtató: minden tábla átmenő mintája átmegy, minden mutációját a kapu a várt okkal megfogja;
   - (b) **őr**: a `server/studio/gates/*-gate.ts` modulok mind betöltve, a `GATE_REGISTRY` minden kapujához és a
     `NON_REGISTRY_GATES` mindegyikéhez van tábla legalább 3 mutációval — új kapu tábla nélkül a tesztet buktatja;
   - (c) önellenőrzés: egy mutációt nem fogó (hatástalan) kapu-futtató a futtatót buktatja (a futtató nem „mindig zöld”).

## Nem cél (SK5a)

- Élő alapvonal (SK5b). A kapuk küszöbeinek / viselkedésének változása.

## Elfogadás

- **K1** — THE `gate-mutations.test.ts` SHALL minden regisztrált kapura és a `runBudget`-re legalább 3 mutációt futtatni, mind a
  várt okkal elkapva, az átmenő mintát átengedve.
- **K2** — WHEN egy új `*-gate.ts` modul `registerGate`-tel bejegyez egy kaput mutációs tábla nélkül, THE őr SHALL bukni.
- **K3** — WHEN egy kapu egy mutációt nem fog meg, THE futtató SHALL bukni (önellenőrzés).
