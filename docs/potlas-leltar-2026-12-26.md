# Pótlási leltár – 2026-12-26

Források: feladat-adatbázis (`kovetelmenyek.db`, utolsó szinkron 2026-12-25), kanban (`.hermes/kanban.db`, utolsó írás 2026-12-02), a mai
beszélgetések, a helyi ágak és munkafák, `CEL-ES-TERV-2026-12-05.md`, `HANDOFF-2026-12-14.md`. Összevetés: `integracio/2026-12-26` (`57f683d9`).

A feladat-adatbázisban a PR-, terv- és döntéssorokon kívül **265 nyitott sor** van. Közülük **91-nek van nyoma a `main`-ben**; a nyilvántartás a
2026-12-14-i leállás óta nem követte a beolvasztásokat. Az adatbázist ez a munka nem írta (csak olvasási jog).

## 1. Most pótolva (ág: `potlas/2026-12-26`)

| Tétel | Mi készült el | Bizonyíték |
|---|---|---|
| Előfizetés S2d | A családi gyerek eredménylevele a szülőé; szülői kapcsoló; cím nélküli nyomok; törléskor a félretett eredmény is törlődik | `family-result-email-db.integration.ts` 10/10, `family-page.spec.ts` |
| SEC-06b | Kétlépcsős feliratkozás, `SUBSCRIBE_CONFIRM` mögött, alapból KI | `subscribe-email.test.ts`, `subscribe-confirm.spec.ts` |
| P054-J3-DOMAINSZURO | Más projekt visszapattanása nem tilt címet | `resend-webhook.test.ts` |
| P-054-J8C | Az admin próbaértesítés a védett úton megy (a `jmt17.google.com` gazda ügye tulajdonosi döntés) | `material-classroom-db.integration.ts` |
| MOBIL-VIEWPORT-RAWTEXT, MOBIL-DEV-HTML-ROUTE-TESZT | Szkript és megjegyzés szövege érintetlen; teszt a kiszolgált oldalra | `mobil-kozmetika.test.ts`, `material-classroom-db.integration.ts` |
| MOBIL-P3-APROSAGOK | A kereső telefonon 16 px (a szövegjavítás már bent volt) | `subscribe-confirm.spec.ts` |
| STUDIO-BANKJAVITO-METHOD-MEZOK, -ID-NORMALIZALAS | A bankjavító hiányzó mezői és szóközös azonosítói | `bank-repair.test.ts` |
| REVIEW-KOVETO-832 | Stíluslista a kettőspont után nem téma | `lesson-split-scope.test.ts` |
| REVIEW-KOVETO-894 | Idézetkapu három esete; és a „verse 7 versszakból” állítás eddig kicsúszott az ellenőrzésből | `quote-gate.test.ts` |
| REVIEW-KOVETO-882 | Fizetős hangfutás minden kisfilm után ment; a „kész” jelző a szöveghez kötött | `kisfilm-nyelvi-pr882.test.ts` |
| LEARNINGDB-SKIP-OR | Kihagyott adatbázis-teszt nem lehet zöld | `run-learning-db-tests.ts` |

## 2. Az integrációs ágban kész, beolvasztásra vár

Előfizetés S1, S2a, S2b, S2c · SZULOI-HETI-OSSZEGZO, SZULOI-HETI-KERDESTEMA · KARTYA-TARGY-FORRAS · HTML-SZOVEGCSERE-ESZKOZ · P-018-HIBANAPLO ·
STUDIO-TERKEP-EVFOLYAM-JAVITAS · MOBIL-TANTARGY-ADAT (kódrész) · LANC-PARHUZAMOS-3.

## 3. Kész, csak a nyilvántartás maradt nyitva

Egyenként a kódban ellenőrizve: MOBIL-KIERTEKELES-LATOTER (`revealInViewport.ts`), STUDIO-SALVAGE-VALASZKULCS, MOBIL-PDF-PREVIEW
(`preview-redirect.ts`), MOBIL-EREDMENY-UTJA (`next-lesson.ts`), PERF-MERO-GRADE-VALIDACIO, JATEK-VEZERLO-OLDALCSERE (#905),
HALMAZ-ABRA-FELIRAT-ATFEDES (#904), KISFILM-AKCENTUS-HANGCSERE kódrésze (#918).

Commit alapján (a `main` naplójában a tétel kódjával): STUDIO-GYARTAS-MEGALL, STUDIO-RESUME-BANK-UJRA, IDEZET-KAPU-TOBB-MU, WEB-GYARTAS-MELLEKLET,
KIADAS-FORRASUTALAS-2, EGYFUTAS-EVFOLYAM-KERES-KAPU, IRODALOM-SZOVEG-AUTO-LETOLTES, ADMIN-TARGY-FELULIRAS, PONTOZO-SZOREND-MERES,
ARITM-MODULO-HAMIS, P-029-S4A-SZAZALEK-HAMIS, RESULT-RAGADOS-SOR-KIS-KEPERNYO, MOBIL-SZAM-NEVELO, MOBIL-KOZMETIKAI-KOR, KISFILM-NAPI-KERET-EHEZES,
KISFILM-KLIP-HANG-TAROLAS, KISFILM-HOSSZ-UTOLAGOS-ROVIDITES, KISFILM-NYELVI-SZEGMENS-OSSZEVONAS, LEARNING-DB-GYORSITAS, HAROMFAZIS-NEMLINEARIS,
MERGE-SKIPPED-CHECK, PRE-PR-READY-SORREND, G43-NAPLO, E2E-K5-FLAKY, PROC-TREE-VEZERLOKARAKTER, SEC-04, SEC-04b-4, FUGGOSEG-MEGELOZES.
Lezárás a gépen: `feladat.py szinkron`, majd tételenként `feladat.py allapot <KÓD> … --bizonyitek <SHA>`.

## 4. Innen nem végezhető el

| Mi kell hozzá | Tételek |
|---|---|
| A windowsos gép | Az integrációs ág teljes kapuja, PR, beolvasztás, élesítés; a 3. pont lezárása; Hermes- és lánctételek (E2E-*, NEHEZ-*, LANC-*, SESSION-*, S3B4-AUTO-*) |
| Éles adat írása vagy adminbelépés | MOBIL-KVIZ-HIANYOS-KERDES, MOBIL-KIEG-KETERTELMU, MOBIL-TANTARGY-ADAT (6 döntés), SEC-06-PROBACIM-TORLES, ABRA-EGYEB-FELIRAT, FELKESZ-ANYAGOK-BEFEJEZES |
| Fizetős futás | KISFILM-NYELVI-UJRAHANG (~8 USD), KISFILM-KODBOL-POTLAS maradéka, P7C-MARADEK-115 (~400 USD), S10-MERES, FELADAT#265 |
| Tulajdonosi döntés | P-054-J10B / J10C (megőrzési söprés; 2026-12-16 óta esedékes), IRODALOM-IDEZET-ENFORCE, P-028-S3B4, P-030-SK2-ENFORCE, P-051-C, P-045-Q5, SEC-01 |

## 5. Tudatosan későbbre hagyva

- **Játékok** (tulajdonos, 2026-11-26: a sor végén): P-009-S3, P-012 – P-016, P-018, P-019 (JM7c – JM11), P-021, K-031 – K-040, FOTERV-D5.
- **Főverziós függőségek:** SEC-04b, SEC-04b-3c, SEC-04b-5, FUGGOSEG-AUDIT-C3-VITE8, FUGGOSEG-LEGACY-PEER-DEPS, FUGGOSEG-MODERATE-QS-ARCHIVER.
- **Nagy források feldolgozása:** BL-S3, BL-S4 – mérés kell a mai Stúdión.
- **Ingadozó tesztek és kapuk:** FLAKE-*, FLAKY-KARANTEN, GATE-*, G43-UJRAHASZNALAS, REVIEW-KOVETO-887, REVIEW-KOVETO-888, P-045, P-051, P-053, P-060.
- **KERDESBANK-TIER-SZURES-NELKUL:** a kliensoldali szűrést a `game-quiz-contract.test.ts` írja elő; elvetésre javasolt.
- **P-054-J7B:** az előfeltétele (J7 írásőr, #786) nincs a `main`-ben; önálló terv kell.

## 6. Más projekt

A NORA fejlesztése a tulajdonos 2026-12-26-i kérésére áll; ez a munka nem nyúlt hozzá.
