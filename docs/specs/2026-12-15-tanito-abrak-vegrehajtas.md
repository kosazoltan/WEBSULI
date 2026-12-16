# Tanító ábrák végrehajtása

Terv: docs/specs/2026-12-15-tanito-abrak.md

1. A docs/specs/2026-12-07-halmaz-abra-felirat-vegrehajtas.md szerinti mérőoldal, tesztek és rajzoló integrációja. A source/shared/lesson-visual-params.ts olvasója a szigorú szerződéshez hasonlóan z.partialRecord kulcsokat használ. A source mappában node --import tsx --test tests/venn-labels.test.ts és a playwright.visual-audit.config.ts mérése előtte és utána. Cél nulla címkeütközés az összes éles halmazábrán.
2. A source/tests/lesson-clips-code.test.ts új esetei külön ellenőrizzék az egyhangú filmet, az egyszerű feliratból álló példát, az ismétlést, a számítás bemutatását és a tárolt anyagok kompatibilitását. Futtatás a source mappában node --import tsx --test tests/lesson-clips-code.test.ts.
3. A source/server/lesson-clips-code.ts meglévő generálási és javító útján alkalmazzuk az új szabályokat. A bemenet és a visszaolvasás szerződése változatlan. A fenti teszt újra zöld, a hanghívást hibás új forgatókönyv esetén hamis szolgáltatóval is kizárjuk.
4. A kiadási kapuk után ellenőrizzük a mobil és asztali megjelenítést. Az offline filmekhez csak helyi eszközt használunk.
