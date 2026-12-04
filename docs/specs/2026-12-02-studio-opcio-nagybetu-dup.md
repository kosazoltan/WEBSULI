# STUDIO-OPCIO-NAGYBETU-DUP — angol nagybetű-kérdés hamis opció-ismétlődése (2026-12-02)

Szülő: P-029. Feladat-DB: `STUDIO-OPCIO-NAGYBETU-DUP` (prio 1).

## Hiba (mérve, élő DB, csak olvasás)
Angol leckék gyártása a végellenőrzésen bukik: `Egyválasztós hiba maradt a leckében, nem publikálható … opció ugyanazt jelenti`.
- `6667ebc4` 3 futás (704fe776 06:31, 95fb7087 06:53, df1ebbbd 07:53 UTC, 12-02), `sections[9].blocks[4]`;
- `13964e02` (1ffd37f7, 12-01 20:16), `sections[9].blocks[3]`.

A bukott kérdés teljes szövege a `studio_jobs.output.lesson` mezőben (job-id = resource_id):

| job | kérdés | opciók | helyes | visszajelzés (a betűméret-változatra) |
|---|---|---|---|---|
| 6667ebc4 | „Hogyan mondod: 12th July?” | the twelfth of July / the twelve of July / the twelfth of july | 0 | „A hónap neve nagy kezdőbetűs: July.” |
| 13964e02 | „Melyik helyes?” | on Tuesday / on tuesday / in Tuesday | 0 | „A napok neve nagy kezdőbetűs.” |

## Gyökérok (két, egymást erősítő hiba)
1. **Felismerés:** a betűméret-változat SZÁNDÉKOS tanítási disztraktor (az angol hónap/nap nagy kezdőbetűje — a modell visszajelzése
   ki is mondja), de a `shared/option-key.ts` `isSpellingPrompt` csak a KÉRDÉS szövegében keres magyar helyesírási kulcsszót.
   A „Melyik helyes?” / „Hogyan mondod …?” kérdés nem illeszkedik → a „July”/„july” pár ismétlődésnek számít.
2. **Nincs javító kör:** a tanítási `check` blokkok egyválasztós ellenőrzése (`lessonSingleChoiceProblems` a `sections`-ön) a szerző
   állomás érvényesítőjében (`single-run/engine.ts` `validateLesson`) NEM fut, csak a végkapun (`resolveChoiceGate`), ahol a
   determinisztikus check-hiba blokkol. A tárolt beszélgetés (`singleRun.conversation.turns`) igazolja: egyik javító üzenet sem
   említi az ismétlődést — a modell sosem kapta meg; így ugyanaz a forrás újrafuttatva mindig ugyanott bukik.

## Javítás
1. `option-key.ts`: `isCaseContrastItem(prompt, feedbackPerOption)` — betűméret-tartalmi a tétel, ha a kérdés helyesírási (eddigi
   szabály + angol „capital letter / uppercase / lowercase / spell(ing|ed) / written correctly”), VAGY a tétel saját opciónkénti
   visszajelzése a kis/nagybetűt nevezi meg (nagybetű, kisbetű, kezdőbetű, „nagy betű”, „kis betű”, capital letter …). Nyelvfüggetlen:
   a döntés a tétel saját magyarázatán múlik, nem a kérdés nyelvén. Az „Alma”/„alma” (betűméretet nem magyarázó tétel) továbbra is ismétlődés.
2. Ugyanez a kulcs mindhárom helyen (ellenőrző `single-choice-check`, kvízséma `lesson-experience`, előfeldolgozó `bank-packet-autofix`),
   hogy egyik lépés se törölje / buktassa, amit a másik megenged.
3. `validateLesson`: a tanítási `check` blokkok egyválasztós hibája javító fordulót kap (a végkapu előtt), a pontos lelettel.

## Elfogadás
- RED-fixture a két valós tétellel: ma ismétlődés-lelet, javítás után nincs.
- „Alma”/„alma” betűméret-magyarázat nélkül továbbra is ismétlődés.
- A szerző érvényesítője a check-blokk egyválasztós hibáját javító fordulóra küldi.
