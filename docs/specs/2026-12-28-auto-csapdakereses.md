# Spec: Önműködő csapdakeresés

> Dátum: 2026-12-28 · Szerző: Claude, Kósa Zoltán megbízásából · Állapot: JÓVÁHAGYVA (tulajdonos, 2026-12-28: „tedd automatikussá”; a `.claude/settings.json` bővítése külön igennel)
> Előfeltétel: docs/specs/2026-12-28-csapdak-kapu-elore.md

## 1. Cél

Hibánál a rögzített csapdák keresése magától induljon, és a szabály a beszélgetés tömörítése után se vesszen el.

## 2. NEM cél

- Tiltás vagy engedélyezés: a meglévő kapuk és tiltó hookok változatlanok.
- A csapda szövegének önműködő megírása: a gyökérok megállapítása az ügynök dolga, a program emlékezteti rá.
- Más ügynökprogram (Codex, Cursor): nekik nincs ilyen eseményük, az `agent-szabalyok.md` köti őket.

## 3. Érintett területek

- Új: `scripts/qa/hooks/trap-search.mjs` és tesztje
- Módosul: `.claude/settings.json`, `scripts/qa/hooks/settings-hooks.test.mjs`, `docs/agent-szabalyok.md`

## 4. Rögzített döntések

1. Források: `TRAP.md` és archívuma, a C-részletek, a tapasztalat-kártyák, a `TUDAS.md` és a gép projektmemóriája. Az SQL ugyanezekből töltődik, ezért külön nem kérdezzük.
2. Csővezetéknél (`… | tail`) a kilépési kód elvész, ezért a kimenetben jelzett bukás (`not ok`, `BUKOTT`, `N failed`, `error TS…`) is hiba. Az üres keresés (`grep`, `git diff`) nem az.
3. Legfeljebb három, egymástól különböző találat; egyetlen közös szó nem találat.
4. A hiba egy sora a nem verziókezelt `.gate/hiba-naplo.jsonl` fájlba kerül, titok és e-mail-cím nélkül. Az utolsó csapdasor óta történt, 72 óránál frissebb hibák látszanak nyitottként.
5. A kereső hibája nem állít meg semmit: mindig 0 a kilépési kód.

## 5. Elfogadási kritériumok

| # | Kritérium |
|---|---|
| K1 | A hibaszöveghez a hozzá tartozó csapda az első találat, a valódi táblán is; ismétlés és idegen találat nincs |
| K2 | Sikertelen parancs és jelzett bukás hiba; üres keresés, megszakítás, fájlolvasás nem |
| K3 | A találat a megoldással együtt az ügynök elé kerül; találat nélkül a rögzítésre emlékeztet |
| K4 | Tömörítés után a szabály, a friss csapdák és a be nem írt hibák visszatérnek |
| K5 | Titok és e-mail-cím nincs a naplóban |
| K6 | Valódi folyamatként, minden könyvtárból fut, és soha nem tilt |
