# P-028 S3b-4 — a forrás-fedettségi kapu kapcsolója (alapból `report`, mérés után élesíthető)

Feladat: `P-028-S3B4` (szülő: P-028). Forrás: `docs/specs/2026-11-18-tananyag-gyartas-minoseg-vegrehajtas.md` „S3b — …” 7. pont
(az SK1 kapu `report` → `enforce`). Az S3b négy PR: S3b-1 szókeret (#805), S3b-2 szerző + lektor, S3b-3 bank, **S3b-4 (ez)**.

## Mérés az élesítés előtt (2026-12-02, csak olvasás)

`cd source && bash D:/tmp/withlivedb.sh node --import tsx scripts/measure/gate-baseline.mts --json` (SK5b, #807 ága; élő DB,
`default_transaction_read_only`): 268 kiadott lecke, ebből 15 forrásvizuál-leltáros; a `sourceCoverage` kapun **1 / 15 megy át
(7%)**. A fő okok: `exercise` tartalom-hűség a minimum alatt (75 eset / 14 lecke), a „képes kártya / feladat / egyéb ábra”
csoport 80%-a nem teljesül (14 / 14), `ruleBox` / `table` / `exercise` tételre nincs hivatkozó blokk (34 / 30 / 19 eset, 10 lecke).
A mért leckék az S3b-2 (szerző + lektor) és az S3b-3 (bank) ELŐTT készültek; az SK1c (#810) sémahelyes mérése sincs még a főágon.

**Döntés ebben a PR-ban:** az `enforce` NEM kapcsol be (a feladat utasítása: alacsony átmenésnél csak a kapu készül, kikapcsolt
alapértékkel). Mai állapotban élesítve a leltáros gyártások ~93%-a a kapunál állna meg (egy pótló forduló után).
`DÖNTÉS-KELL`: az élesítés időpontja — javaslat: az S3b-2 / S3b-3 / SK1c beolvadása után 3–5 ingyenesen újramérhető (már
legyártott) leltáros lecke után a `gate-baseline.mts` újra; ≥ 80% átmenésnél a Render env `STUDIO_SOURCE_COVERAGE_GATE=enforce`.

## Viselkedés (EARS)

- **E1** — THE `sourceCoverage` kapu alapértelmezett üzemmódja SHALL `report` maradni (`GATE_MODES`).
- **E2** — WHERE a `STUDIO_SOURCE_COVERAGE_GATE` környezeti változó `off` / `report` / `enforce` (kis- / nagybetű, szóköz nem
  számít), THE kapu üzemmódja SHALL ez legyen — kódváltozás és deploy-kód nélkül élesíthető / visszakapcsolható.
- **E3** — IF a változó érvénytelen (pl. `on`, `szigorú`) vagy hiányzik, THEN az alapérték (`report`) marad.
- **E4** — THE futás saját felülírása (`SingleRunDeps.gateModes`, teszt / mérőharness) SHALL a környezeti változót megelőzni.
- **E5** — A többi kapu (`release`, `ttsPresence`, `variety`) üzemmódját a változó NEM érinti.
- **E6** — `enforce` módban a meglévő motorút (egy pótló forduló, utána `gateStop`) változatlan; a `run-gates.mts` az ál-leckéken:
  a teljes lecke átmegy (0), a mai alakú bukik (1) — a meglévő `tests/source-coverage-gate.test.ts` F10 teszt rögzíti.

## Nem cél

A kapu mércéjének változtatása, a Render env beállítása (tulajdonosi döntés), élő gyártás.

## Elfogadás

- `tests/source-coverage-gate-switch.test.ts` (új): E1–E5.
- `tests/source-coverage-gate.test.ts`, `tests/single-run-engine.test.ts` zöld; `npx tsc --noEmit -p .`, `npm run check:test`.
