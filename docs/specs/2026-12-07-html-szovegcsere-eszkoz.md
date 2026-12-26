# HTML-SZOVEGCSERE-ESZKOZ — determinisztikus szövegcsere régi HTML-anyagokhoz (terv)

Tétel: `HTML-SZOVEGCSERE-ESZKOZ` (tulajdonosi döntés 2026-12-07, űrlap): „Írjak egy determinisztikus, 0 USD-s
szövegcsere-eszközt a régi HTML-anyagokhoz (külön PR, a 31 javítás listája előre), majd alkalmazzam.”

## Háttér (mért)
- `baf280be-54ea-4707-84e4-048b9f089faa` („English Grammar with Pictures – 4th Grade”) régi HTML-anyag: a tartalom a
  `html_files.content`-ben él (426 464 karakter), `lessons` sor nincs hozzá (0). 31 magyar felület-szöveg ékezet nélkül áll
  benne (gombok, utasítások, ablakszövegek, jegyek).
- A régi HTML egyetlen mai író útja (`storage.applyImprovedFileToOriginal`, nem-lesson ág) a jelöltet `verifyLessonMethodHtml`
  kapuval ellenőrzi; az élő tartalom ezen szerkezeti okból bukik (nincs inert JSON-bank, nincs `data-lesson-panel` …), így egy
  ékezet-javított másolat is bukna. A kapu általános megkerülése tilos.

## Megoldás
Szűk, külön író út, amely CSAK szövegliterált cserél:

1. `source/server/improve/html-text-fix.ts` (tiszta függvények, a szerver birtokolja az őrt):
   - `planHtmlTextFixes(html, fixes)`: minden `find` PONTOSAN egyszer fordul elő az eredeti HTML-ben, a találatok nem fedik
     egymást, különben hiba (a teljes futás leáll, semmi nem íródik). A cseréket az eredeti pozíciókon, egyszerre alkalmazza.
   - Helyőr: minden csere ténylegesen változó része (a `find`/`replace` közös elő- és utótagja nélkül) egyetlen „szöveghelyen”
     belül van: HTML-szövegcsomópont, attribútumérték, vagy egy `<script>` JavaScript-sztring-/sablonliteráljának belseje.
     Tag, attribútumnév, megjegyzés, `<style>` és a script kódja nem változhat.
   - Szerkezet-őr (`htmlStructureSignature`): parse5-tel a csere előtti és utáni DOM aláírása azonos — elemek sorrendje és
     neve, attribútumkulcsok sorrendje, megjegyzések, `<style>`-tartalom, és a script-tartalom a sztringliterálok belsejét
     kivéve (acorn tokenekkel). Nem elemezhető script (nem JS) teljes szövege része az aláírásnak.
2. `storage.applyHtmlTextFix(fileId, userId, { fixes, expectedContentSha256, notes })` (DatabaseStorage): egy tranzakcióban
   `select … for update`, a jelenlegi tartalom hash-e = a száraz futásban látott hash (különben leáll), a cserét a tranzakción
   belül a fenti tiszta függvényekkel ÚJRA kiszámolja (a hívó nem adhat tetszőleges új HTML-t), teljes mentés a
   `material_improvement_backups`-ba, `html_files.content` frissítése, visszaellenőrzés. A `verifyLessonMethodHtml`-t nem hívja:
   ez az út nem általános HTML-író, hanem csak szövegliterál-csere — ezt az őr és a teszt bizonyítja.
3. `source/scripts/content-fix/apply-html-text-fix.mts` + `html-text-fix-run.ts` (tesztelhető futtató, injektált tárolóval):
   bemenet JSON-lista `{fileId, find, replace[, label]}`; menet: terv minden fájlra → `--dry`: diff kiírás, nincs írás →
   helyi mentés (`--backup-dir`, a teljes eredeti HTML + meta) → `storage.applyHtmlTextFix` → visszaolvasás (a teljes tartalom =
   a tervezett) → naplósor (JSON, stdout + `<backup-dir>/apply-html-text-fix.log`).
4. Javításlista: `source/scripts/content-fix/fixes/baf280be-2026-12-07.json` (31 csere, a PR-leírásban táblázatban).

## Elfogadás
- RED unit-tesztek (`source/tests/html-text-fix.test.ts`): 0 vagy ≥ 2 előfordulás → leáll; átfedő találat → leáll;
  tag-/attribútumnév-/script-kód-változtatás → szerkezet-őr leáll; sztringliterálon belüli csere → megy; a `--dry` nem hív
  írást és nem ment; egy hibás csere esetén egyetlen fájl sem íródik; a valódi baf280be pillanatképen a 31 csere átmegy, és
  az eredmény szerkezete azonos.
- Az angol tartalom nem változik (a cserék magja csak a magyar szövegben van); egy mondaton belül nincs magyar–angol keverés.
- Élő: csak `--dry` (csak-olvasó), a diff `D:/tmp/tartalomfix-1207/baf280be-dry.txt`. Az éles alkalmazás a beolvadás után.
