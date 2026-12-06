# KARTYA-TARGY-FORRAS — végrehajtás

Terv: docs/specs/2026-12-06-kartya-targy-forras.md

## Lépések

1. RED: `source/tests/kartya-targy-forras.test.ts` — a mért esetek (A: 19, C: 6, D: 10 kártya; azonosító, cím, évfolyam,
   tárolt tárgy az élő exportból) a `storedSubjectKey` tiszta függvényen, és `withCurriculum` a tárolttárgy-betöltővel:
   tárolt tárgy elsőbbsége, NAT-sáv, tartalék, kivétel, tanmenet-újraillesztés az új tárgyon belül.
2. Kód: `server/curriculum/stored-subject.ts` (NAT-sáv + kivétellista), `server/curriculum/index.ts` (`withCurriculum`
   harmadik, opcionális betöltője), `server/curriculum/load.ts` (`loadStoredSubjects`), hívók: `server/routes.ts`
   (`/api/html-files`), `server/daily-reminder.ts`.
3. Ellenőrzés: egyfájlos tesztek (új + `curriculum`, `curriculum-hints`), `npm run check`, `npm run check:test`
   (nehez.sh), eslint a változott fájlokra; élő csak-olvasó export + élő API offline előtte/utána diff (279 kártya);
   preflight; lánc (központi sor, LANC_NO_MERGE).

## Eltérés a tervtől

Nincs.
