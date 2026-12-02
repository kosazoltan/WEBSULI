# FOTERV-D3 — a forrásleltár döntési fája legfeljebb 3 szint; a mélyebb fa determinisztikusan több fára bomlik

Tulajdonosi döntés (2026-12-02, űrlap): „A forrásfeltárás is legfeljebb 3 szintű döntési fát állítson elő, a mélyebbet két fára
bontsa.”

## Háttér (mért)

- `shared/source-visuals.ts`: `SOURCE_VISUAL_TREE_DEPTH = 4` — a forrásleltár (1. állomás, `visuals`) 4 szintű döntési fát
  enged, a kérés szövege is „legfeljebb 4 szint”.
- `shared/lesson-visual-params.ts`: `DECISION_TREE_MAX_DEPTH = 3`, `DECISION_TREE_MAX_NODES = 13` — a lecke-megjelenítő
  legfeljebb 3 szintet rajzol. A 4 szintű forrásfa így a leckében nem jeleníthető meg hűen.
- Élő mérés (2026-12-02, 355 térkép, csak olvasva): 3 döntési fa, mélység 2 (1) / 3 (2); 4 szintű nincs — a változás
  élő adatot nem tör.
- PR #810 (P-028 SK1c, nyitott): a fedettségi kapu a lejátszóval azonos sémafüggvénnyel ítéli a blokkot. Ütközés: a #810
  tesztje (`C1: 4 szintű döntési fa`) `sourceVisualSchema.parse`-szal 4 szintű FORRÁStételt épít — e PR után ez dob. Amelyik
  később olvad be, annak a tesztet igazítania kell (a forrástétel ≤3 szintű, a 4 szintű csak a blokk). Viselkedési ütközés nincs:
  a kettő egy irányba mutat (a forrásban nem marad nem rajzolható mélység).

## Követelmények

- R1 `SOURCE_VISUAL_TREE_DEPTH = 3` (= `DECISION_TREE_MAX_DEPTH`); a séma a 4 szintű fát elutasítja.
- R2 `sanitizeSourceVisuals`: a 3 szintnél mélyebb, egyébként jó alakú döntési fa NEM esik ki, hanem determinisztikusan
  bomlik: a 3. szinten álló, ágakkal bíró csomópont az eredeti fában levéllé válik (szövege változatlan), a teljes részfája
  (ugyanazzal a gyökérszöveggel) új `decisionTree` tétel lesz `<id>-<n>` azonosítóval (n = 1, 2, … a bejárási sorrendben,
  12 karakteres azonosító-korláton belül). A bontás ismétlődik, amíg minden fa ≤3 szintű.
- R3 Kereszthivatkozás: az eredeti fa `data.continuedIn` listája a folytató fák azonosítóit, a folytató fa `data.continues`
  mezője a szülő azonosítóját tartalmazza; a folytató fa címe „<csomópont szövege> (folytatás)”, oldal, fájl, szerep,
  fogalmak a szülőé (a kivágási keret nem öröklődik).
- R4 A betöltés (`visualsOfSourceFiles`) ugyanígy bont (régi, 4 szintű tárolt térkép sem veszít tételt).
- R5 `SOURCE_VISUALS_SCHEMA_VERSION` 2 → 3 (a térkép-gyorsítótár kulcsa; régi alakú leltár nem jön vissza jelzés nélkül).
- R6 A kérés szövege „legfeljebb 3 szint”; a rögzített prompt-lenyomatok (`tests/source-visuals-flag.test.ts`) frissítve.

## Nem cél

- A 13 csomópontos megjelenítő-korlát érvényesítése a forrásban (külön döntés; a 3 szint × 4 ág 21 csomópont is lehet).

## Elfogadás

- RED: 4 szintű bemenet → ma 1 db 4 szintű tétel; elvárt 2 db ≤3 szintű, kereszthivatkozással.
- 5 szintű lánc → 3 tétel; a 24-es beágyazási korlát és a dobó getter védelme változatlan.
