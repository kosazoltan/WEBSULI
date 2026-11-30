# P-030-FAJTA-EGYHANGU — ábrafajta-egyhangúság egy leckén belül

Feladat: `P-030-FAJTA-EGYHANGU` (szülő: P-030) · Eredet: S10 záró mérés (`D:/tmp/s10/JELENTES.md` 2.2 és 3. szakasz).

## Probléma (mért)

- Nyelvtani lecke (A szavak szerkezete, S10): a 12 saját ábrából 12 `wordBuilder` (100%); ugyanerre a PDF-re korábban 081d969f:
  `process` 9/9. A változatossági cél egy fajtára legfeljebb 40% (legalább 5 saját ábránál).
- Ok: a 40% csak (1) egy általános mondat az ábrakészítő promptjában (`subjectKindHintLine`) és (2) utólagos jelzés
  (`kindShareProblems` → `visual_kind_share` minőségi megjegyzés, `variety` kapu `report` módban). Nincs fejezetenkénti terv, és
  nincs javítás: ha minden fejezet címe „képző / jel / rag”, a modell minden fejezetben a legjobban illő fajtát választja.

## Megoldás

1. **Determinisztikus ábrafajta-terv** (`planVisualKinds`, `shared/visual-kind-plan.ts`, tiszta függvény): a vázlat fejezeteiből
   (cím + ábrajavaslatok) fajtánként illeszkedési pontszám (tantárgyi ajánlás sorrendje + tartalmi kulcsszavak), a megengedett
   fajták = tantárgyi ajánlás ∪ általános tartalékok (`process`, `venn`, `timeline`, `barChart`, `illustration`), csak a
   ténylegesen leírt (az ábrakészítőnek elküldött) paraméteralakú fajták. Kiosztás: legalább 5 fejezetnél egy fajta legfeljebb
   ⌊0,4·n⌋ fejezetet kap; a legerősebb illeszkedésű fejezetek kapják elsőként a saját legjobb fajtájukat, a többiek a következő
   illő fajtát. Fejezetenként: tervezett fajta + legfeljebb 2 tartalék.
2. **Prompt**: BE változatosságnál és legalább 5 fejezetnél a szerzői (3.) és az ábrakészítő (4.) kérés egy „ÁBRAFAJTA-TERV”
   sort kap (fejezetenként fajta + tartalék, a felső korlát darabszámmal). KI állapotban és 5-nél kevesebb fejezetnél a kérés
   bájtra a régi.
3. **Javítás (nem teljes újragenerálás)**: az ábrák után, ha egy fajta a saját ábrák > 40%-a (≥ 5 ábra), a program
   determinisztikusan kiválasztja a túlreprezentált ábrákat (a tervben NEM erre a fajtára szánt fejezetekét először) és mindegyikhez
   a következő illő fajtát (`kindRebalanceTargets`). EGY célzott javító forduló („A PROGRAM ELLENŐRZÉSE (ábrafajta-arány)”) csak
   ezeknek az ábráknak az újrarajzolását kéri `replace` alakban; a program csak a kért blokk cseréjét és csak a túlreprezentálttól
   eltérő, megengedett fajtát fogad el, a szokásos ábrafolt-ellenőrzéssel (`applyVisualPatch` + séma + `checkAnimatorResult`).
   Sikertelen forduló → az eredeti ábrák maradnak, a `visual_kind_share` jelzés megmarad. Telemetria: `gates.kindRebalance`.
4. A `variety` kapu és a 40%-os jelzés változatlan (report).

## Elfogadás

- [ ] RED: az S10 tárolt vázlatára (12 fejezet, magyar nyelv) a terv legnagyobb fajta-aránya ≤ 40%, minden fejezetnek van
  terve, a fajták megengedettek; a tárolt S10 leckére (`wordBuilder` 12/12) a javító célok után a legnagyobb arány ≤ 40%.
- [ ] A javító forduló csak a célzott blokkokat cseréli; rossz / túlreprezentált fajtájú válasz → eredeti marad.
- [ ] KI változatosság / < 5 fejezet: kérés bájtra változatlan; sémahelyesség 100% (a csere a meglévő ábrafolt-ellenőrzésen megy).
- [ ] `node --import tsx --test` érintett tesztek, `tsc` 0, `eslint --max-warnings 0`, `no-lookbehind-client`.
- [ ] Következő élő gyártáson visszamérés: max fajta-arány ≤ 40%.
