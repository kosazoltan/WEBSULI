# GROUNDING-RETRO-AUDIT — visszamenőleges, 0 USD-s grounding/fedettségi audit minden publikált leckére

Tulajdonosi döntés: 2026-12-05 (űrlap) — „Igen, futtasd le most”.

## Miért
A 2dc12886 lecke (Kristóf Matek) 4. osztályos számtant tanított 7–8. osztályos geometriai fogalomcímkékkel, és 3 hónapig kint
volt. A fedettségi kapu a 2026-09-06-i `48e75b52` (#196/#197) óta a címkét a blokk szövegéhez köti (`grounding.ts`), de a már
publikált leckéket senki nem mérte újra a szigorított kapuval.

## Mit csinál
- `server/studio/grounding-retro-audit.ts` (tiszta modul + befecskendezett lekérdező): minden `published_at IS NOT NULL` leckére a
  saját térképe (`km_concepts`, `review_state <> 'rejected'`) ellen lefuttatja a MAI kódot, importálva (nem másolva):
  `checkCoverageGate`, `groundingReport` (`server/studio/coverage.ts`, `grounding.ts`), `checkLessonArc` (`shared/lesson-arc.ts`),
  `experienceProblems`, `verifyLessonSkillBank`, `lessonSchema`.
- Leckénként: azonosító, cím, évfolyam, tantárgy, térkép-évfolyam, ítélet (pass/report/fail + okok), címke–szöveg egyezési arány,
  fejezetenkénti kérdésszám (`check` blokkok + bank-kvíz; <5 jelölés), gyakorlóbank megléte, évfolyam-eltérés, megtekintések
  (`material_views`) és kitöltések (`lesson_attempts`).
- `scripts/grounding-retro-audit.mts`: CLI; `pg` kliens, `BEGIN READ ONLY` tranzakció, `ROLLBACK`. Kimenet: `eredmeny.json` +
  `osszegzo.md` (≤10 KB) a `--out` mappába (alap `D:/tmp/grounding-audit`).

## Kategóriák
| Kód | Jelentés | Ítélet |
|---|---|---|
| `CIMKE_HAMIS` | a mérhető címkék kevesebb mint fele megalapozott (Kristóf-típus) | fail |
| `CIMKE_RESZBEN` | van megalapozatlan címke, de az arány ≥ 50% | fail (a mai kapu nem engedné ki) |
| `FEDETTSEG` | hiányzó kulcsfogalom / kiegészítő < 90% / ismeretlen id / üres térkép | fail |
| `EVFOLYAM_ELTERES` | lecke ≠ térkép évfolyam, vagy a fájlkártya évfolyama ≠ lecke | fail |
| `SEMA_HIBA` | a mai `lessonSchema` nem fogadja el | report |
| `NINCS_BANK` | nincs `experience` gyakorlóbank | report |
| `BANK_HIBA` | `experienceProblems` / `verifyLessonSkillBank` lelet | report |
| `PROBA_KEVES_KERDES` | Próbás fejezet 0 < `check` < 5 | report |
| `IV_HIBA` | egyéb `checkLessonArc` lelet | report |

## Nem cél
Semmilyen DB-írás, modellhívás, lecke elrejtése/javítása. A teendőt a tulajdonos dönti el az összegző alapján.

## Elfogadás
- [ ] Unit teszt mock lekérdezővel: Kristóf-típusú lecke `CIMKE_HAMIS`/fail, tiszta lecke pass, évfolyam-eltérés, kevés kérdés, hiányzó bank.
- [ ] A lekérdező `BEGIN READ ONLY`-val indul és `ROLLBACK`-kel zár (tesztelve).
- [ ] Élő futás mind a publikált leckén; `osszegzo.md` ≤ 10 KB.
