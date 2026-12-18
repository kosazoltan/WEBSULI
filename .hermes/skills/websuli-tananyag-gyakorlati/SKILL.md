---
name: websuli-tananyag-gyakorlati
description: Use when producing, repairing or auditing WEBSULI lessons/quizzes. Practice-first balance, no meta questions.
---

# WEBSULI tananyag — gyakorlatias gyártás, javítás, mérés

Tulajdonosi utasítás (2026-11-26): minden tantárgyban egyensúly az **alkalmazás** (használat, felismerés, kiegészítés,
helyes / helytelen / mindkettő döntés, számolás) és a szükséges **fogalmi tudás** között; **nincs meta-kérdés** a
feladatlapról (pontozás, pontszám, feladattípus, a lap felépítése, a játék kezelése). Terv: `docs/specs/2026-11-26-tananyag-gyakorlati.md`.

## Mérce (egy helyen — ne írj párhuzamos szabályt)

- `source/shared/practice-policy.ts` — tételenként `alkalmazas | fogalmi | meta | bizonytalan` (`classifyQuizItem`,
  `classifyOpenTask`); bankonként külön 60–75% igazolt alkalmazás, célérték kétharmad (`practiceTarget`; a kötelező fogalmi párok
  ezt lejjebb szoríthatják — ilyenkor a `practiceTarget` értéke a mérce, nem a 60%); a modell `intent`
  címkéje nem bizonyíték.
- `source/shared/practice-rules.ts` — a promptok közös szövege (`PRACTICE_TEACHING_RULE`, `PRACTICE_BANK_RULE`,
  `SOURCE_SCOPE_RULE`). Új gyártási út ezt kapja, nem saját megfogalmazást.
- `source/shared/source-teaching-scope.ts` — a pontozási / időkeret / laprészlet-szöveg nem tanítandó fogalom
  (`adminConceptProblem`, soronként `adminLineProblem`); a vegyes sor tanítható része marad.

## Hol érvényesül (ne kerüld meg)

| Út | Kapu / viselkedés |
|---|---|
| Stúdió bankcsomag | `experience-builder`: meta → javító kör (P4a); arány `STUDIO_PRACTICE_QUOTA=on` mellett csomagkvóta, az utolsó kísérlet után csak jelzés (P4b/P4c) |
| Kiadott bank | `finalPracticeReport` a jobon; végleges bankban maradt meta megállít — CSAK `STUDIO_PRACTICE_QUOTA=on` mellett (élesben be; kikapcsolva csak jelzés) (P4c) |
| Külön játékkvíz (`generate-quiz`) | Stúdió-leckénél a lecke saját bankja, nincs generálás (P5b); régi HTML-nél tanítható kivonat (`gameQuizSource.ts`), meta-szűrés tételes okkal, legfeljebb 1 célzott pótlás, csak teljes bank cserél (P5a) |
| HTML-javítás záró kapuja | `verifyLessonMethodHtml` → `practiceMetaProblems` (P5b) |
| Tanulói kör | `practice-sampling.ts` (közös keverő) + `lesson-experience-score.ts` (`sampleIds` / `sampleTaskIds`): a 25-ös kvízkör 15–18, a 15-ös nyílt kör 9–11 alkalmazó, ha a készlet engedi (hiánynál a másik csoportból pótol — csak fogalmi bankból 0 is lehet); a szerveres gyakorlásban a csoporton belül az ismétlési rangsor marad (P6) |
| Meglévő lecke javítása | csak meta-hibás régi csomag → célzott tételcsere, a jó tételek azonosítója stabil (P7a); admin „Gyakorlati bankjavítás (a tanítás marad)” = `mode: "practice-bank"` (P7b) |

## Eljárás

1. **Mérés előbb, csak olvasva:** `cd source && npx tsx scripts/measure/practice-audit.mts --db --out <fájl>` (éles DB, `BEGIN READ ONLY`);
   egy leckére `--lesson <json>` / `--html <fájl>`. Bankonként a darabszám és az arány számít, nem a leckeátlag.
2. **Új lecke:** a Stúdió gyártja; utólag a job `practiceAudit` mezőjét nézd. `practice_low` jelzés nem hiba, hanem tétel a javítási listára.
3. **Meglévő Stúdió-lecke meta-tétellel** (régi HTML-leckénél a gomb nincs: HTML-javítás / `generate-quiz`): admin → lecke →
   „Gyakorlati bankjavítás” → a job lefuttatja a séma-, bank- és lektorkapukat → előnézet (a kifogásolt tétel változik; ha a
   csomagban érvénytelen helyes-válasz-index is van, a csomag egésze újraépül — szabályos) → jóváhagyás (biztonsági mentéssel)
   → visszaolvasás (`practice-audit --db`) → valódi böngészős próba egy leckén. Teljes újragyártás csak tanítási hibánál.
4. **Kérdésminta:** konkrét mondaton / adaton / helyzeten cselekvés (helyzethez illő szólás, hiányzó szó a mondat értelméből,
   helyes elválasztás kiválasztása, „Csak A / Csak B / Mindkettő”, adatos számolás, állandó változó a kísérletben, forrásrészlet
   kiválasztása). A puszta besorolás / definíció-felmondás fogalmi tétel — kell, de kisebbségben.

## Csapdák

- A kemény arány-kapu élesben megállította a gyártást (2026-11-27, `d241d7fa`): arányhiány az utolsó kísérlet után **jelzés**, nem megállás; meta-tétel viszont mindig javítandó.
- Meta-gyanús, de tanítási tartalom: sportpontszám, geometriai „pont”, versenypontos szöveges feladat — a mérce negatív kontrolljai; ne szigoríts úgy, hogy ezek kiessenek.
- A kanonikus Stúdió-bankot a játékok olvassák; a régi `game_quiz_items` sor fúziós leckénél nem él — ne generálj mellé.
- Kézi (szkriptes) újragyártás költsége a térkép KÖTELEZŐ fogalmaival arányos (~0,3 USD/fogalom; 18 fogalom ≈ 6,9 USD,
  37 fogalom ≈ 17 USD) — keret előtt a fogalomszámot nézd; hosszú hiteles forrásnál a térképet ~18 kötelezőre gondozd
  (`exam_weight = 'extra'` a többinek) és a meglévő térképről gyárts (runSingleFromMap); plafonnál J5-folytatás a mentett jobból.
- Tömeges csak-bank javítás (P7C, mért 2026-11-30: 110 lecke, 102 élesedett, ≈2,3 USD/lecke, ≈8 perc/lecke SORBAN): jelölt =
  friss `practice-audit --db` alacsony − már bankjavított (`improved_html_files`) − kizárt/rejtett; csak `ok=true` (lektoron
  átment) jelöltet alkalmazz, utána élő visszaolvasás leckénként. Bukás főleg a régi TANÍTÁS tényhibája (a csak-bank mód nem
  javíthatja → kézi `P7C-<id8>` feladat); ~20% a `magas` sávba lő túl. Futtató-minta: `D:/tmp/p7c115/run115.sh` (plafon-őrrel).
- Illusztráció-kontraszt (ILLUSZTRACIO-KONTRASZT-REJTES): a megjelenítő `sanitizeIllustration(svg, { display: true })`-val
  tisztít — a 4,5:1 alatti felirat OKLCH-világossága a jobb végpont felé lép (színezet marad), az ábra NEM tűnik el; a gyártási
  (alap) mód szigorú marad. Megjelenítő-változtatás után offline söprés az élő exporton: strict vs display, a strict által
  elfogadott ábrák kimenete bájtra azonos legyen (mért 12-07: 945/960 azonos, 15 megmentve, 0 rejtett).
- Háttérben futó `npx tsx` gyártás leállítása Windows-on: a bash kilövése NEM állítja le a node-ot (tovább költ) — PowerShell
  `Get-CimInstance Win32_Process` parancssor-szűrés + `Stop-Process`, utána a `studio_jobs` sor `error` + `finished_at`,
  különben az active-runs-guard aktív futást lát.
- Kézzel írt `requiredPhrases` (pl. párosítás „felcserélt ne kapjon 1-et”): a kifejezés szavai EGYMÁS UTÁN, PONTOSAN illeszkednek
  (ékezet nélkül; a `:` és `-` műveleti token marad) — a szabad magyar szórendű helyes válasz így 0,5-öt kap. Élesítés ELŐTT a valódi
  `evaluateOpenAnswer`-rel mérj ≥4 helyes (más szórend/ragozás, ≥ minWords szó) + ≥2 felcserélt + 1 hiányos válaszon; párosításnál
  „ok + 0–3 kötőszó + következmény” generált alternatívák, fordított szórend csak egyértelmű (okozza / pedig) formában.
  Minta: `D:/tmp/p7c-buszok4/{gen.py,probe.mts,answers.json}`; élesítés `apply-text-fix.mts` (feltételes, mentéssel).
- Néhány hibás banktétel (pl. „a saját mintaválasz nem kap teljes pontot”) NEM fizetős bankkör: előbb a valódi pontozón
  (`evaluateOpenAnswer`) mérd az okot, és determinisztikus tételcserével javíts (`apply-text-fix.mts` → `applyStructuredImprovement`, 0 USD; `--dry` csak-olvasó DB-vel előbb).
  FIGYELEM: a szkript jelenleg a `feat/p7c-szovegcsere` ágon van (a mainen nincs); az ág szervere/sémája elmaradhat a mainétől →
  élő írás ELŐTT rebase/merge a jelenlegi mainre (vagy a szkript beolvadása után onnan futtasd), különben elavult kapukkal ír. Mért ok (GROUNDING-RETRO-AUDIT 12-05): a
  típusos részeredmény mértékegységét a pontozó csak puszta alakban fogadja („360 nap” jó; „360 napot”, „365 napos”, „150 ezer
  évvel” fél/0 pont) — a minta ezt írja; a másoló feladat mintája = a kérdés → 0 pont (kérdéssé írd át). A fedettségi kapu
  (`assertRepairTeaching`) a tételcserét és a csak-bank kört is megállítja, ha a lecke a térkép szűk része — ott DÖNTÉS-KELL.
- Leckecím-cserét is ugyanez az eszköz visz (`path: "title"`, egész érték `from`/`to`; élő írás `withlivedb.sh env -u PGOPTIONS`,
  a próba `--dry` a read-only PGOPTIONS-szal): az `applyStructuredImprovement` a fájlkártya címét (`html_files.title`) is a lecke
  címére írja (az évfolyamát nem). A tananyagtérkép (`knowledge_maps.title`) címére NINCS író kódút (sem API, sem admin UI) —
  kézi SQL helyett tulajdonosi útmutató / DÖNTÉS-KELL. Publikus visszaolvasás: `/api/lessons/by-file/<id>` + `X-Websuli-Scoring` fejléc.
- Régi (legacy) HTML anyag szövegére (`html_files.content`, nincs `lessons` sor) az `apply-text-fix.mts` NEM ír (csak `lessons.json`),
  a HTML-apply út (`applyImprovedFileToOriginal`) pedig `verifyLessonMethodHtml`-lel kapuz, amin a régi anyag szerkezetileg bukik
  (mért 12-07, baf280be: ≥ 8 hiba) — ékezet-/szövegjavítás ott BLOKKOLT + DÖNTÉS-KELL (új legacy-HTML eszköz PR-ral), kézi SQL soha.
  Kiegészítő (`fillBlank`) javításnál a teljes `spec`-et cseréld (`from`/`to`: text + answers együtt), és mérd a
  `shared/fill-blank-math.ts` `fillBlankSpecProblems`-ével (0 hiba); a mentés mellékhatása az `art.mascot` újraszámolása.
