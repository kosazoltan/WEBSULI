# TRAP-fájlok union-merge + archív sorvégek (LANC-TRAP-UTKOZES)

Dátum: 2026-11-30 · Feladat: `LANC-TRAP-UTKOZES` · Ág: `chore/trap-union-merge`

## Probléma (mért)

- A párhuzamos PR-ok záró hurka a `.hermes/projekt/TRAP.md` VÉGÉRE fűz sort; minden második PR emiatt DIRTY (főággal ütköző)
  lesz. Az elmúlt 4 napban a `TRAP.md` 27 commitban változott (a leggyakrabban érintett fájl a repóban) — ugyanazon a napon
  több extra main-beolvasztás és CI-kör ment el rá (#693, #708, #710).
- A `.hermes/projekt/archiv/TRAP-archiv.md` blobja 168 sorban `\r\r\n` sorvéget tárol (a git `-text`-nek, azaz binárisnak
  látja: diff/merge nem működik rajta rendesen). Gyökérok: a `zaro-hurok.mjs trap compact` a CRLF-es archívum fejét
  normalizálás nélkül olvasta vissza, majd `\n → \r\n` cserét futtatott rá.

## Döntés

1. `.gitattributes`: `merge=union` CSAK a valóban hozzáfűzős Markdown-fájlokra:
   - `.hermes/projekt/TRAP.md` (táblasorok a végére; a `trap compact` a tábla ELEJÉRŐL visz el sort — nem fedik egymást),
   - `.hermes/projekt/archiv/TRAP-archiv.md` (a `trap compact` a végére fűz),
   - `memory/index.qmd` (a záró hurok `nincs-uj` HTML-megjegyzés-jelölői a végére).
2. NEM kap union-t (indoklással):
   - `kanban/experience.yaml` — a kártyák listaelemek, DE a git union-merge soralapú és a két oldal közös elejét/végét
     összevonja: két azonos `id`-jű, azonos `status`/`date` sorral kezdődő kártyából EGY kártya lesz két `observed:` kulccsal
     (duplikált kulcs, érvénytelen YAML — eldobható próbával mérve, lásd a végrehajtási jegyzetet). Az `experience add` a
     következő `id`-t `max+1`-ként számolja, így párhuzamos ágakon az ütköző azonos `id` a tipikus eset.
   - `memory/manifest.yaml`, `memory/.cogni/*.cogni.yaml` — leképezések (mapping), nem független listaelemek; egy középső
     ütközés unióval csendben duplikált kulcsot adna. A végükre fűzött `# … nincs-uj` jelölő továbbra is ütközhet → külön
     feladat (`LANC-NINCSUJ-JELOLO`: a yaml/cogni réteg jelölője kerüljön egy union-merge-es Markdown-jelölőfájlba).
   - `.hermes/projekt/RETRO/README.md` (statikus leírás), `.hermes/projekt/SZALAK.md` (generált, „Összesen” számlálósorral
     — nem hozzáfűzős), kód és JSON (mindig érvényesnek kell maradnia).
3. A union driver CSAK helyi `git merge`-nél hat; a GitHub mergeability-számítása (DIRTY) és a merge-gomb nem olvassa a
   `merge=union`-t. A lánc két ponton helyben olvaszt: a `lanc-general.sh` lánc-eleje (`main-beolvasztas`:
   `bash D:/tmp/merge-main2.sh` → `git merge -q --no-edit origin/main`), és a `merge-one.sh` DIRTY / C-61 ága
   (`gate:merge` FAIL `mergeStateStatus=DIRTY` → `merge-main2.sh` → `gate:push` → push → új CI). A tényleges beolvasztás
   `gh pr merge --squash --match-head-commit` (GitHub) — oda már ütközésmentes fej érkezik. Hatás: a TRAP-ütközés kézi /
   `doc-both.py`-os feloldása megszűnik; a DIRTY-jelzés miatti egy main-beolvasztás + CI-kör marad (GitHub-korlát).
4. A git a merge alatt a MUNKAFA `.gitattributes`-át olvassa: a már nyitott, régi alapú ágakon az első main-beolvasztás még
   a régi szabállyal fut (a `doc-both.py` tartalék ott is felold), utána az unió él.
5. Sorvég: a repó konvenciója index = LF, munkafa = CRLF (`core.autocrlf=true`); a `.gitattributes` csak a `*.sh`-ra ír elő
   `eol=lf`-et. Az archívum LF-re normalizálva kerül az indexbe. `.hermes/` alatt más `\r\r\n`-es fájl nincs (teljes
   `git ls-files` letapogatás; a találatok többi része PNG/pyc bináris).
6. Őr: `source/tests/repo-sorvegek.test.ts` (külön témafájl, NEM `*-guard.test.ts`, mert csak rögzített fájlokat olvas):
   `.hermes/` és `memory/` alatt nincs `\r\r\n`; a `merge=union` sorok pontosan a fenti három Markdown-fájlra vonatkoznak,
   `.yaml`/`.json`/kódfájlra nem.

## Elfogadás

- [ ] `.gitattributes` union-sorok a 3 fájlra; yaml/json/kód kizárva, indoklás itt.
- [ ] Eldobható helyi próba: két ág eltérő TRAP-sort fűz → tiszta merge; attribútum nélkül ütközik; experience.yaml unióval
      duplikált kulcsot ad.
- [ ] `TRAP-archiv.md` blob LF, 0 db `\r\r\n`; `git ls-files --eol` → `i/lf`.
- [ ] `trap compact` gyökérok javítva (Hermes-agent `scripts/zaro-hurok.mjs`), előtte/utána próbával.
- [ ] Beolvasztás a láncon át.
