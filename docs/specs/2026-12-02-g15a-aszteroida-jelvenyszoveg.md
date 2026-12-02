# G-15a-1 — Aszteroida: a „Hullám 10” jelvény szövege a rövidült pályához (P-021)

Forrás: `docs/specs/2026-11-19-websuli-potlasok-terv.md` G-15a (kanban #85 K.4: „… jelvényszöveg …”), és a J6a végrehajtási
jegyzete (`2026-11-16-jatekok-jatekelmeny-vegrehajtas.md` ~2084: „A `wave_10` jelvény átnevezése / küszöbe orkesztrátor-kérés”).
Feladat-DB: P-021 → P021-G15A-JELVENY. A napi seed (Budapest) a #770-ben.

## Hiba (mért)
A J6a óta a pálya 8 hullám + a 9. hullámban a főellenfél (`physics.ts` `WAVE_COUNT = 8`, `BOSS_WAVE = 9`). A `wave_10` jelvény
szövege („Hullám 10” — „Érj el a 10. hullámig.”, `client/src/lib/achievements.ts:119`) olyan célt ígér, ami a játékban nem
létezik: 10. hullám nincs. A jelvényt a lap a főellenfél legyőzésekor adja (`highestWave: gameWon ? WAVE_COUNT + 2 : …`) — a
feltétel helyes, a gyereknek mutatott szöveg nem.

## Követelmények
- R1 A `wave_10` (azonosító változatlan — a már megszerzett jelvények megmaradnak) címe és leírása a valódi célt mondja: a
  főellenfél legyőzése a 8. hullám után. A leírás nem hivatkozik nem létező 10. hullámra.
- R2 A feltétel változatlan: a főellenfél legyőzése (győzelem) feloldja; vereség a 9. hullámban (főellenfél) nem.
- R3 A `wave_5` („Érj el az 5. hullámig.”) változatlan (elérhető).

## Elfogadás
- [ ] `tests/achievements-asteroid-wave.test.ts`: R1 (szöveg), R2 (győzelem → feloldva; vereség a főellenfélnél → nem), R3.
- [ ] A meglévő `space-asteroid-wiring-guard` és `achievements-timeouts` tesztek zöldek.

## Nem cél (a G-15a többi pontja — külön al-tételek)
Objektum-pool / `InstancedMesh` (K.4/4–5), 4× CPU hosszú feladatok (K.4/8), kétujjas érintéses teszt; G-15b egyujjas mód.
