# KIADAS-FORRASUTALAS-2 — a kitisztítás maradék rései (#875 utókövetés)

Feladat-DB: KIADAS-FORRASUTALAS-2 (szülő: GYARTAS-ALL-1210, tulajdonos #361: a gyártás nem állhat meg egy fordulat miatt).
Előzmény: docs/specs/2026-12-10-kiadas-forrasutalas.md (#875, 731697c2, élesben).

## Cél
A gyártás ne álljon meg egy forrásutaló fordulat / nyers URL miatt; a hiteles idézet és a pontozási szabály közben ne változzon.

## Nem-cél
- A „PDF” szó tisztítása (jelentése gépileg nem állítható vissza; marad kapu-hiba).
- Általános Markdown-értelmező: csak a `[címke](URL "cím")` link-forma tisztul.
- Az archívum szerkezetének vagy a pontozó logikájának módosítása.

## Elfogadás (EARS)
- WHEN a szöveg nyers / formázott URL-t tartalmaz (kód, csúcsos, link — kiegyensúlyozott zárójellel vagy címmel is), THE tisztító SHALL az URL-t (és a címet) eltávolítani és a link címkéjét megtartani.
- WHEN a szöveg beágyazott („…„…”…”), »…« vagy sortörésen átnyúló "…" idézetet tartalmaz, THE tisztító SHALL az idézetet érintetlenül hagyni, és a kapu SHALL nem jelezni az idézeten belüli forrásutalást.
- WHEN a tisztítás megváltoztatja egy feladat kérdését, mintáját vagy pontozási mezőjét, THE archívum SHALL a (szekció, azonosító) párral azonosított bejegyzésben a végleges értékeket tartalmazni, a már nem létező mintát törölve.
- IF a tisztítás után a mezőben nem marad betű vagy szám, THEN az eredeti SHALL megmaradni.
- WHILE az előkészített hangú nyelv szószedete szerepel, THE tisztító SHALL a szószedetet nem módosítani.

## Mért rések (Sourcery, #875 2. kör)
1. Nagybetűs „A Feltöltött Anyag” — a tisztító kis/nagybetű-érzékeny, a kapu nem → a futás megáll.
2. Formázott URL (`` `https://…` ``, `<https://…>`, `[szöveg](https://…)`, csillag az URL-ben) — a tisztító nem veszi ki → `raw-url` → megáll.
3. Idézőjelen belüli „a forrás szerint” — a tisztító érintetlenül hagyja (helyes: hiteles idézet), a kapu viszont jelzi → megáll.
4. Beágyazott / vegyes idézőjel („… "…" …”) — a védelem csak az idézet egy részét fedi, a többit átírhatja.
5. Mondatkezdő fordulat után gondolatjel / kiemelés („A forrás szerint — **fontos** …”) — a következő szó kisbetűs marad.
6. Csak írásjel maradó mező („https://x.hu.” → „.”) — írásjel kerül ki tartalomként.
7. A tisztítás a válaszkulcs-archívum véglegesítése UTÁN fut → az archív kérdés eltér a lecke kérdésétől.
8. Az előkészített hangú (en-GB) szószedet tisztítása után a hang-lenyomat nem egyezik → enforce módban megáll.

## Döntések
- R1: a „feltöltött …” fordulat kis/nagybetű-függetlenül tisztul, a nagybetű megmarad („A Feltöltött Anyag” → „A Tananyag”).
- R2: kód-, csúcsos- és markdown-link URL kimarad (a link szövege marad); csillag az URL-en belül is URL.
- R3+R4: az idézet (a külső idézőjeltől a hozzá tartozó zárójelig, beágyazással) érintetlen; a kapu az idézeten BELÜLI
  „a forrás szerint” / „a feltöltött …” fordulatot nem jelzi (idézett szöveg, nem a modell hivatkozása). URL és „PDF” idézetben is hiba.
- R5: gondolatjel / kiemelés után is nagybetű.
- R6: betű és szám nélküli eredmény = üres → az eredeti marad (a kapu jelez).
- R7: a tisztítás után az archív bejegyzések kérdése (és mintája) a végleges feladatéhoz igazodik (azonosító szerint).
- R8: előkészített hangú nyelvnél a szószedet nem tisztul (a hang a gyártott szöveghez készült); ott a kapu dönt (változatlan).
