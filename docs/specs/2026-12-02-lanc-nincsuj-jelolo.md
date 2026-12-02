# LANC-NINCSUJ-JELOLO — ütközésmentes záró-hurok jelölők és tapasztalat-kártyák

Feladat-DB: `LANC-NINCSUJ-JELOLO` (szülő: `LANC-TRAP-UTKOZES`). Dátum: 2026-12-02.

## Mért ok

- 2026-12-01: a #739 PR `memory/.cogni/project.cogni.yaml`-on, a #746 PR `kanban/experience.yaml`-on (két ágon azonos
  `id: 24` kártya) ütközött a mainnel. Mindkét fájlt a Hermes-agent `scripts/zaro-hurok.mjs` írja:
  - `nincs-uj --kind trap,yaml,qmd,cogni` → `# zaro-hurok: <ISO> nincs-uj` sort fűz a `memory/manifest.yaml`,
    `memory/.cogni/project.cogni.yaml`, `memory/index.qmd`, `.hermes/projekt/TRAP.md` VÉGÉRE;
  - `experience add` → `- id: <max+1>` kártyát fűz a `kanban/experience.yaml` VÉGÉRE.
- Két párhuzamos ág ugyanazon fájl végére ír → a fájl utolsó sorai mindkét oldalon változnak → `CONFLICT (content)`;
  a `merge=union` YAML-ra nem tehető (duplikált kulcs / azonos `id`, mérve: 2026-11-30-trap-union-merge.md).
- A GitHub a DIRTY-állapotot a `.gitattributes` nélkül számolja → a PR addig nem olvasztható, amíg valaki kézzel nem
  oldja fel; a `merge-main2.sh` (lánc eleje, `merge-one` DIRTY-ág) a yaml-ütközésnél „KÓD-ÜTKÖZÉS”-sel megáll.

## Cél

1. Új jelölő / új kártya soha ne módosítson meglévő, közös fájlt: **bejegyzésenként új fájl**, egyedi névvel
   (időbélyeg + véletlen kivonat), nem sorszámmal.
   - jelölő: `.hermes/projekt/jelolok/<kind>-<ISO-kompakt>-<hash8>.md` (tartalma a régi jelölősor);
   - tapasztalat-kártya: `kanban/experience.d/<ÉÉÉÉHHNN>-<hash8>.yaml`, `id: "<ÉÉÉÉHHNN>-<hash8>"` (nem szám).
   Két ág két különböző fájlt hoz létre → a git merge mindig tiszta (új fájl ↔ új fájl).
2. A checker (`zaro-hurok.mjs check`) és a `tapasztalat.mjs sync` az új helyet ÉS a régi (fájlvégi) jelölőket / az
   `experience.yaml` kártyáit is olvassa (visszafelé kompatibilis, a régi tartalom nem mozdul).
3. Átmeneti (régi formátumú, már nyitott PR-ok): WEBSULI-oldali determinisztikus feloldó
   `scripts/hermes/jelolo-unio.mjs <fájl…>` — csak akkor old fel, ha az ütközés KIZÁRÓLAG
   - `zaro-hurok: … nincs-uj` jelölősorokból áll (unió, időrendben), vagy
   - `kanban/experience.yaml` végére fűzött kártyákból áll (a main kártyái maradnak, az ág kártyái `max(id)+1`-től
     újraszámozva kerülnek utánuk; minden kártya érvényes, egyedi `id`).
   Minden más ütközésnél nem nyúl a fájlhoz, kilépési kód ≠ 0 (a hívó `merge --abort`-tal megáll, mint eddig).
   A `merge-main2.sh` (D:/tmp, a merge-one és a lánc eleje hívja) a fenti fájlokra ezt hívja.

## Elfogadás

- [ ] Két ágból indított szimulált záró hurok (`nincs-uj` + `experience add` mindkét ágon) után `git merge` 0 ütközés
      (Hermes-agent `tests/test-zaro-hurok.mjs`, új szakasz) — előtte mérve: ütközik.
- [ ] A checker az új helyű jelölőt elfogadja (`yaml`/`cogni`/`qmd`/`trap`), a régit is.
- [ ] `tapasztalat.mjs sync` az `experience.d/` kártyáit is felveszi.
- [ ] `jelolo-unio.mjs`: régi formátumú jelölő- és kártya-ütközés feloldva, érvényes YAML, egyedi id-k; idegen ütközésnél
      a fájl érintetlen, rc ≠ 0 (WEBSULI `source/tests/jelolo-unio.test.ts`).

## Nem cél

- A meglévő jelölősorok / kártyák átköltöztetése (a régi tartalom marad; csak új bejegyzés megy új helyre).
- TRAP.md táblasorai (`trap add`): helyi merge-nél a `merge=union` kezeli (LANC-TRAP-UTKOZES).
