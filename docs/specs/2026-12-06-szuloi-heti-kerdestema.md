# Szülői heti összegző — elhibázott kérdéstémák (SZULOI-HETI-KERDESTEMA)

Tulajdonosi döntés (2026-12-05, űrlap, **a migráció jóváhagyva**, G4.5): a heti összegző „Mit érdemes ismételni” része a lecke
címe mellett a konkrét kérdéstémákat is mutassa — kvízkörönként legfeljebb 3 elhibázott kérdés témája / első 80 karaktere tárolva,
**a gyerek válasza nélkül** (adatvédelem). Szülő tétel: SZULOI-HETI-OSSZEGZO (`docs/specs/2026-12-05-szuloi-heti-osszegzo.md`,
annak „Javasolt, adatvédelmileg arányos bővítés” pontja). Ez a szelet a `feat/szuloi-heti-osszegzo` ágra épül.

## Mért kiindulás

- A kvízkör eredménye a `learner_activity` táblába `kind = 'result'` sorként kerül (`server/learners.ts`
  `recordLearnerActivity`), két helyről: `server/lesson-result-email.ts` `sendLessonResultOnce` (egyrészes kör, a pontozott
  `GradedQuiz`-zal) és `recordQuizActivity` (kétrészes lecke párosított kvízrésze, eddig csak a százalékkal). A régi HTML-anyagok
  eredménye (`server/routes.ts` material-result) kérdésszintű adatot nem hordoz — ott a téma üres marad.
- A pontozó (`shared/lesson-result-email.ts` `gradeQuiz`) a hibás kérdéseket `wrong: { question, picked, correct }` alakban adja;
  a `picked` a gyerek válasza — ez **sosem** tárolható és sosem kerülhet a levélbe.
- A kvízkérdés (`shared/lesson-experience.ts` `experienceQuizSchema`) a `sectionIndex`-szel a lecke fejezetéhez kötött; a fejezet
  címe `lesson.sections[sectionIndex].heading` — ez a „téma” (fejezetcímke).

## Megoldás

1. **Migráció `source/migrations/0053_learner_activity_missed_topics.sql`** (additív, idempotens, NULL-ozható):
   `ALTER TABLE learner_activity ADD COLUMN IF NOT EXISTS missed_topics jsonb;` — a 365 napos törlés és a tanuló törlésekor
   lefutó kaszkád így a témákra is érvényes. (0051 = kisfilm napi keret, 0052 = kisfilm klip-hang ágon foglalt → 0053.)
   A szülő spec `weak_items text[]` javaslata helyett jsonb: a téma és a kérdésrészlet két külön mező.
2. **Tiszta modul `source/shared/missed-topics.ts`:**
   - `MissedTopic = { topic: string | null; question: string }` — más mező nincs (a válasz, a helyes válasz nem).
   - `questionSnippet(text)`: szóközök összevonása; ≤ 80 karakter változatlan; hosszabbnál az első 80 karakteren belüli utolsó
     szóhatáron vág és `…`-ot tesz (szóhatár hiányában 80 karakternél vág).
   - `missedQuizTopics(lesson, graded)`: csak kvízkörre; a `wrong` sorrendjében, a kérdés szövegével a lecke kvízkérdéséhez
     kötve a fejezetcím (`topic`, szintén vágva) + a kérdésrészlet; kérdésrészletre egyedi; legfeljebb 3; nincs hiba → `[]`.
   - `sanitizeMissedTopics(value)`: írás ÉS olvasás előtt — csak a két szövegmező marad (minden más kulcs, pl. `picked`, eldobva),
     újravágás, legfeljebb 3; üres → `null`.
3. **Tárolás:** `recordLearnerActivity` új, opcionális `missedTopics` mezője (`sanitizeMissedTopics`-on át); a két kvízes hívás
   átadja a `missedQuizTopics` eredményét (`recordQuizActivity` a párosított kvízrész `GradedQuiz`-át kapja a százalék helyett).
4. **Levél:** `shared/parent-weekly-digest.ts` — `DigestActivity.missedTopics`, `DigestLesson.topics` (a lecke heti köreiből, a
   legújabb kör elöl, egyedi, legfeljebb 3). A „Mit érdemes ismételni” blokkban a lecke alatt beágyazott lista:
   `<strong>Fejezet</strong>: „kérdés első 80 karaktere…”` (téma nélkül csak a kérdésrészlet). Minden szöveg escape-elve.
   `server/parent-weekly-digest.ts` a `missed_topics` oszlopot is betölti (sanitize-on át).

## Adatvédelem (kimondva)

A gyerek kiválasztott válasza (`picked`) és a helyes válasz (`correct`) nem kerül sem a DB-be, sem a levélbe; a tárolt adat a
tananyag saját szövege (fejezetcím + a kérdés eleje), körönként legfeljebb 3 elem, a meglévő 365 napos megőrzéssel.

## Nem cél

- A régi HTML-anyagok (material-result) kérdésszintű bontása; a feladatkörök (nyílt válaszok) témái.
- Visszamenőleges kitöltés — a migráció előtti sorokban a mező NULL (a levél ilyenkor a régi, leckeszintű sort mutatja).

## Elfogadás

- Kvízkörönként legfeljebb 3 téma tárolódik; a gyerek válasza sehol (tárolt objektum, levél) nem jelenik meg.
- 80 karakteres vágás szóhatáron, `…`-tal; üres eset (minden jó / régi sor) → nincs témalista.
- A levél HTML-je és látható szövege a leckénként 1–3 témát mutatja, escape-elve.
- A migráció additív, idempotens (`IF NOT EXISTS`), és a Drizzle-séma oszlopa egyezik vele.
