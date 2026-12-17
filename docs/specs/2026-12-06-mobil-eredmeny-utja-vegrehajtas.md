# MOBIL-EREDMENY-UTJA — végrehajtás

Terv: docs/specs/2026-12-06-mobil-eredmeny-utja.md

## Lépések

1. RED: `source/tests/lesson-result-summary.test.ts` (összegző + következő-lecke választás; a modulok még nincsenek → bukik) és
   `source/tests/lesson-result-next.spec.ts` (vendég mobil E2E: két gomb, összegző, belépési sor, átvisz / hibákat mutat).
2. Kód: `source/client/src/lesson-runtime/resultSummary.ts` (tiszta összegző), `source/client/src/lib/next-lesson.ts` (tiszta
   választó), `source/client/src/lesson-runtime/lessonNext.tsx` (környezet: a Preview adja a következő tananyagot),
   `LessonExperienceView.tsx` (`Result` + hibaszűrés), `Preview.tsx` (szolgáltató), CSS.
3. Ellenőrzés: célzott unit, `npm run check`, `npm run check:test` (nehez.sh), eslint a változott fájlokra, `git diff --check`,
   preflight; képernyőkép a helyi dev-szerveren 360×640-on (`D:/tmp/mobileredmeny-kep.png`). Az E2E-t a lánc futtatja.

## Jegyzet

- Élő mérés (0 USD, csak olvasás): `D:/tmp/mobil-ut/leletek.md` K4.

## Mérés / ellenőrzés (2026-12-06)

- RED: `node --import tsx --test tests/lesson-result-summary.test.ts` → ERR_MODULE_NOT_FOUND, fail 1 (a modulok még nincsenek).
  A RED után a tesztadat egy tantárgykulcsa javítva (`magyar` → `magyar-nyelvtan`: a `magyar` nem tanmenet-kulcs, „Egyéb”-be esett).
- GREEN: ugyanez → 8 pass, 0 fail. Hibainjektálás (tiszta fán, visszaállítva): tantárgyszűrő nélkül 2 teszt, a `mistakeIds`
  „csak rossz” szűrésével 1 teszt bukik a saját állításán.
- Kapcsolódó unit-fájlok (9 db, a módosított forrásokat olvassák) → mind zöld.
- preflight (`npm run check` + `check:test` + eslint + three-phase + PR-sablon) → ZÖLD.
- Helyi Vite dev-szerver, Playwright 360×640, vendég, a spec mockjaival: „Következő lecke” 71 px, „Hibáim átnézése” 46 px,
  belépési link 44 px, egyik sem takart; „Hibáim átnézése” → 2 látható kérdés (2 hiba) „Helyes válasz”-szal; „Következő lecke” →
  `/preview/lesson-b`; 0 oldalhiba. Képernyőkép: `D:/tmp/mobileredmeny-kep.png`, `D:/tmp/mobileredmeny-kep-hibak.png`.
- Az új E2E-spec helyben NEM futott (feladat-utasítás: a lánc futtatja).
- Belépett tanuló: a szerveres kvíz (`SavedLessonQuiz`) változatlan (csak az azonosítás-lekérdezés beállítása költözött a
  `learnerAuth.ts`-be, azonos viselkedéssel); a feladatok eredménykártyája ugyanaz a komponens → ugyanígy javul, belépési sor nélkül.
