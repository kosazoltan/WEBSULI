# P-028 S3b-3 — a bank a forrás saját feladataiból és tábláiból is kérdez

Feladat: `P-028-S3B3` (szülő: P-028). Forrás: `docs/specs/2026-11-18-tananyag-gyartas-minoseg-vegrehajtas.md` „S3b — Szókeret,
szerző, lektor, bank a forrástételekkel” 4–5. pont. Az S3b négy PR: S3b-1 szókeret (#805), S3b-2 szerző + lektor, **S3b-3 bank
(ez)**, S3b-4 a fedettségi kapu élesítése.

## Miért (diák-érték)

A gyakorlóbank fejezetenként a tanítás szövegéből és a térkép fogalmaiból épül; a forrás vizuális leltárának `exercise` (a
munkalap saját feladatai) és `table` tételeit nem kapja. Így a bank nem gyakoroltatja a forrás saját feladattípusait, a tanár
által kiadott lap feladatai a gyakorlásból hiányoznak. A diák a saját munkalapja feladataihoz hasonlókat gyakoroljon.

## Viselkedés (EARS)

- **E1** — WHEN a futásnak van leltára, THE motor SHALL fejezetenként összegyűjteni a fejezethez rendelt `exercise` és `table`
  tételeket (a 2. állomás tervének `sections[i].sourceVisualIds` + a lecke `i`. fejezete blokkjainak `sourceVisualId`-ja),
  és a banképítőnek átadni.
- **E2** — WHEN egy bankegység fejezetéhez tartozik ilyen tétel, THE csomagkérés (rendszerprompt) SHALL tartalmazni egy
  „A FORRÁS SAJÁT FELADATAI ÉS TÁBLÁI” adatblokkot a tételekkel és a szabállyal: „ezekből is kérdezz; a képre hivatkozó feladatot
  csak úgy vedd át, hogy a kép tartalma a kérdés szövegében szerepel”. Más fejezet tétele nem kerül bele; más fajta (ruleBox,
  process, diagram, photo …) sem.
- **E3** — THE csomag tartalom-kulcsa (`teaching` → `sourceHash`) SHALL a tételek lenyomatával bővülni, ha van tétel; tétel nélkül
  (leltár nélküli futás, vagy a fejezethez nem tartozik `exercise` / `table`) a kulcs és a kérés bájtra változatlan (a mentett
  csomagok érvényesek maradnak).
- **E4** — Az ábrára hivatkozó banktétel tiltása (`hasFigureReference`) változatlan.

## Nem cél

Szerző / lektor (S3b-2), kapu élesítése (S3b-4). A javító utak (`structured-improvement`, `concept-fix`) a leltárt nem adják át
(a tanításukban változatlan fejezet csomagja amúgy is átvehető) — külön szelet, ha mérés indokolja.

## Elfogadás

- `tests/bank-source-items.test.ts` (új): E1 tiszta függvényen; E2 a banképítő tényleges rendszerpromptján (a fejezet
  feladat-tétele benne, a másik fejezeté nem); E3 a `sourceHash` és a kérés bájtazonossága tétel nélkül, eltérése tétellel.
- `tests/lesson-opener-bank-reuse.test.ts`, `tests/bank-repair.test.ts`, `tests/single-run-engine.test.ts` zöld;
  `npx tsc --noEmit -p .`, `npm run check:test`.
