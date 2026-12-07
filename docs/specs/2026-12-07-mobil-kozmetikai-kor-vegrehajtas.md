# MOBIL-KOZMETIKAI-KOR — végrehajtás

Terv: docs/specs/2026-12-07-mobil-kozmetikai-kor.md

## Lépések

1. RED: `source/tests/mobil-kozmetika.test.ts` (C1a, C1b, C2, C3b, C5).
2. Kód:
   - C1a: `shared/lesson-experience-score.ts` (`NO_ANSWER_REASON`, `verdictHeadline`, üres válasz a `evaluateOpenAnswer`-ben),
     `client/src/lesson-runtime/LessonExperienceView.tsx` (fejléc).
   - C1b: `shared/hu-part-label.ts` (új), `shared/answer-value.ts` (tanulói üzenetek).
   - C2: `client/src/lesson-runtime/clips/ClipEndContinue.tsx` (új), `Clip2Player.tsx`, `code/CodeClipPlayer.tsx`, CSS.
   - C3b: `server/material-viewport.ts` (új), `server/routes.ts` (teljes HTML ág).
   - C5: `client/src/index.css`, `components/ClassroomBadge.tsx`, `lesson-runtime/clips/code/code-clip.css`.
3. Ellenőrzés: célzott unit, eslint a változott fájlokra, `git diff --check`, preflight (benne check / check:test).

## Jegyzet

- Élő mérés: `D:/tmp/mobil-ut/leletek.md` C1–C6. Tartalmi tételek (C3a, C6) csak listázva.

## Mérés / ellenőrzés (2026-12-07)

- RED: `node --import tsx --test tests/mobil-kozmetika.test.ts` → ERR_MODULE_NOT_FOUND (`shared/hu-part-label`), fail 1;
  `tests/open-answer-short.test.ts` (új elvárások) → 9 pass, 1 fail.
- GREEN: `mobil-kozmetika.test.ts` → 7 pass, 0 fail (a tesztbe a klasszikus JSX-futtatóhoz `globalThis.React` került, mint a
  `pdf-view-header.test.ts`-ben). Próbahiba a javítás commitja után, tiszta munkafán (visszaállítva): az üres-válasz ág törlése
  (C1a), a régi „A(z) … rész” üzenet (C1b), a kódos lejátszóból a Tovább kivétele (C2), a viewport-felülírás kiiktatása (C3b),
  a 11 px visszaírása (C5) — mindegyik a saját tesztjét buktatja.
- Meglévő tesztek igazítása (szándékos viselkedésváltozás): `open-answer-short` (az üres válasz kikerült a „rövid, hiányos”
  listákból, külön „Nem válaszoltál.” elvárást kapott; a részcímke-üzenetek az új szöveget várják), `scoring-v2` (`/A b\) rész/`).
  Az üres-válasz ág a `evaluateOpenAnswerV1`/`V2`-ben van, így a „régi lecke bájtra a v1 pontozót kapja” invariáns
  (`scoring-v2`) és a HTML-referencia paritás (`open-answer-short`, pont + állapot) változatlanul teljesül.
- A változott felületeket érintő 55 unit tesztfájl (pontozók, részcímkék, főoldal, kisfilm, szponzorsáv, útvonal-őrök) → mind
  pass, 0 fail. eslint a 14 változott/új fájlra → tiszta.
- Tartalmi tételek (élő DB-írás nélkül, a lecke-javító útnak): C3a — „English Grammar with Pictures - 4th Grade”
  (`baf280be-54ea-4707-84e4-048b9f089faa`, legacy HTML) ékezet nélküli utasítás; C6 — „Kivonás 10-es átlépéssel - 3. osztály”
  (`c6e58c75…`) 5. fejezet 1. blokk „Az első a Gyakorlófeladat: 742 − 586. A második a Gyakorlófeladat: 680 − 592.”
  (javasolt: „Az első feladat: 742 − 586, a második: 680 − 592.”).
- C4 nem javítva (indok a tervben): a Preview szándékos párhuzamos előtöltése (Review #275) a nem lecke anyagnál 404-et kap.
