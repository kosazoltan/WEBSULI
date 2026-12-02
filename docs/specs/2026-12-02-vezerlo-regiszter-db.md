# Terv: VEZERLO-REGISZTER-DB — vezérlők leltára SQL-ben (1. szelet: séma + indexelő + kereső)

Feladat: `VEZERLO-REGISZTER-DB` (tulajdonosi utasítás #38, 2026-12-01: „a skilleket, szkripteket, hookokat, loopokat és egyéb
vezérlő leírásokat adatbázisban is vezesd”; #39: cronnal folyamatos frissítés). Méret M → bontás:
**1. szelet (ez)** — séma (`vezerlok` + FTS5), indexelő a repó vezérlőire, kereső / lista CLI, tesztek;
**2. szelet** (`VEZERLO-REGISZTER-DB-B`) — a Hermes-cronok (`hermes cron list`) és a Hermes-agent szkriptjei, bekötés a
`1238d0f4e99d` indexelő cronba, szelektív betöltés (a kereső találatából a fájl releváns része).

## Cél (1. szelet)

1. `scripts/kovetelmeny/vezerlo.py` (a `kovetelmenyek.db`-ben, repón kívül; `feladat.connect` útján):
   - tábla `vezerlok(id, fajta, ut, nev, leiras, hash, frissitve)` — `fajta` ∈ skill | szkript | hook | leiras; `UNIQUE(fajta, ut, nev)`;
     FTS5 `vezerlok_fts(nev, leiras, ut)` a keresőhöz (trigger nélkül: az indexelő írja újra).
   - `index [--repo]`: skillek (`.agents|.claude|.hermes/skills/*/SKILL.md` — a frontmatter `name` + `description`), szkriptek
     (`scripts/**` és `source/scripts/**` `.mjs|.js|.ts|.mts|.py|.sh` — az első érdemi fejléc-megjegyzés sor), hookok
     (`.claude/settings.json` — esemény, illesztő, parancs), vezérlő leírások (`AGENTS.md`, `docs/agent-szabalyok.md`,
     `docs/minosegkapuk.md` — a `#` / `##` címsorok). Idempotens: a tartalom-hash változatlan sorhoz nem nyúl, az eltűnt fájl
     sora törlődik; kimenet: új / frissült / törölt / változatlan darabszám.
   - `kereses <szöveg> [--fajta] [--limit]` (FTS5, rangsorolt), `lista [--fajta]`.
2. Maszkolás: a leírás a meglévő `maszk.mask` szűrőn megy át (titok nem kerül a DB-be).

## Elfogadás

- [ ] Hamis repón a négy fajta mind indexelődik; második futás 0 változás; törölt fájl → törölt sor; módosított → frissült.
- [ ] `kereses` a leírás szavára a megfelelő sort adja elsőnek; `--fajta` szűr.
- [ ] A valódi repón az indexelés lefut (darabszámok a végrehajtási jegyzetben).
