# Terv: a csak-bank javítás örökli a régi bankterv lazítását (P7C, régi leckék)

## Mért tény (2026-11-28)

- A P7C „következő 10” mérés első leckéje (`40309069`) a csak-bank javításban 42 Opus-hívás (483k be, ebből 233k gyorsítótár; 116k ki
  ≈ 3,5 USD) után a végső `experienceSchema.parse`-on bukott: „agyfeltekek / pupilla_meret / erosites: nincs nyílt feladat” (path []).
- A tárolt lecke tapasztalata sémahelyes (a 165 alacsony arányú lecke mindegyike, `_p7c-prefilter.mts`), de a bankterve
  `limitRelaxed: true`, `trimmedSections: [0,1,3,4,5,8,9,11]`.
- A 165 alacsony arányú régi leckéből **120** bankterve lazított (élő DB, csak olvasás).
- Ok: a `buildLessonExperience` a javításkor friss bankterve számol (`planLessonBank`), a lazítás nélkül; az átvett (változatlan
  tanítású) régi csomagok a szigorú szabályt (fogalmanként nyílt feladat) nem teljesítik → a teljes, kifizetett futás elvész.

## Cél

- Csak-bank javításnál (`keepLegacy`) a jelölt bankterve örökli az eredeti `trimmedSections` és `limitRelaxed` jelölését — a javítás
  nem lehet szigorúbb az átvett régi csomagokra, mint a közzétett lecke volt.

## Nem cél

- A teljes (nem csak-bank) javítás és az új gyártás: ott a bankterv változatlanul friss.
- A lazítás bővítése: csak az eredetiben már meglévő jelölés öröklődik.

## Változatok és döntés

| Változat | Előny | Hátrány |
| --- | --- | --- |
| **A — öröklés `keepLegacy` esetén (VÁLASZTOTT)** | egy pont, determinisztikus; a régi lecke mércéje marad | az újragyártott csomag is a lazított fejezetmércét kapja (a kvóta/arány kapu továbbra is él) |
| B — a lazított fejezetek csomagjainak kötelező újragyártása | szigorúbb bank | ~120 leckénél sokszoros költség |
| C — a lazított leckék kihagyása | nincs kockázat | a 165-ből csak 45 javítható |

## Érintett fájlok

- `source/server/studio/experience-builder.ts` — `inheritLegacyRelaxation(plan, previous, keepLegacy)` és hívása a bankterv után.
- `source/tests/practice-bank-repair.test.ts` — egységteszt.

## Elfogadás (EARS)

- HA `keepLegacy` és az előző bankterv lazított, AKKOR a jelölt bankterve ugyanazt a `trimmedSections`/`limitRelaxed` jelölést viseli.
- HA nincs `keepLegacy` (vagy nincs előző lazítás), AKKOR a bankterv változatlan.
- Élő ellenpróba: a `40309069` lecke csak-bank javítása nem bukik a „nincs nyílt feladat” sémahibán.
