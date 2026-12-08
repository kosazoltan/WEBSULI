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

## Review-kör (PR #867, Sourcery, 2026-12-08)

- Előtte `git merge origin/main` (ütközés nélkül, a7bf120c).
- Mért ok (C3b-R1): a régi viewport-regex 20 000 lezáratlan `<meta ` előtagon >1 s (vm-időkorlát), 5 000
  `<meta name=viewport ` előtagon >180 s (a mérőfolyamatot le kellett állítani) — a publikus `/dev/:id` kiszolgálás blokkolható volt.
- RED (00b549b4): `mobil-kozmetika.test.ts` + `open-answer-short.test.ts` → 13 pass, 6 fail (időkorlát; `data-content` átírva a
  valódi `content` helyett; v1 üres válasz „Nem válaszoltál.” a régi rövid-válasz üzenet helyett; a fejléc a válaszszöveget nem
  nézi; az `open-answer-short` v1/v2 üres-válasz elvárásai a főág szerint).
- GREEN (02faac8f): `material-viewport.ts` lineáris szkennelés + attribútum-tokenizáló; a pontozó (v1/v2) üres-válasz ága
  törölve (a főággal bájtra azonos pontozó, `open-answer-2` és lenyomata változatlan — nincs szabályverzió-emelés, nincs
  gyártói prompt-változás); `verdictHeadline(verdict, answer)` + `isBlankAnswer` a nézetben. 19 pass, 0 fail; a lineáris teszt
  4 × 100 000 előtagon ~10 ms.
- Próbahiba a javítás commitja után, tiszta fán (mind visszaállítva): `break` → `continue` a hiányzó `>`-nél (indexOf-os
  újraszkennelés) → a 932a0fc2-ben 100 000 előtagra emelt teszt bukik (időkorlát); `key.endsWith("content")` → data-content
  teszt bukik; v1 / v2 üres-válasz ág visszaírva → 2–2 teszt bukik; a fejléc mindig „Hiányos” → bukik; a nézet ok-sora
  feltétel nélkül → forrásőr bukik; a Tovább gomb `onClick` nélkül → a C2 kattintásteszt bukik.
- Nem javítva (válasz a szálon): a C3b útvonal-teszt továbbra is forrásőr (a `wrapHtmlWithResponsiveContainer` nem exportált;
  a routes.ts importja nehéz) — utókövetés.
