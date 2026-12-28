# A hibák rögzítése, és a kapu ne fusson feleslegesen – végrehajtás

Terv: docs/specs/2026-12-28-csapdak-kapu-elore.md · Ág: `chore/csapdak-2026-12-28`

1. **`pre-push-gate.test.mjs`:** T1, T2, bukó teszttel kezdve. 2. **`pre-push-gate.mjs`:** a munkafa állapota eldönti, indul-e az egységteszt.
3. **Csapdák:** C-103–C-108 az indexben és a részletek közt, ugyanezek a `TRAP.md` végén és kártyánként az `experience.d` alatt.
4. **`docs/agent-szabalyok.md`:** az önfejlesztési hurok megerősítése. 5. **Ellenőrzés:** kaputesztek, `md-higienia-mutatok`, `gate:push`.
