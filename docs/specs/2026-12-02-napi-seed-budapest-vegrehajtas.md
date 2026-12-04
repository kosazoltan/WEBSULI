# Napi seed Budapest szerint — végrehajtás

Terv: docs/specs/2026-12-02-napi-seed-budapest.md

1. docs. 2. RED: `tests/game-day-key.test.ts`. 3. Kód: `gameDayKey` + öt lap. 4. Kapuk → lánc (LANC_NO_MERGE=1).

Megjegyzés: a Szökőár lapját a `fix/szokoar-tema-es-sebesseg` ág átírja; a seed-sor ott változatlan, így a két ág egy sorban
nem ütközik (a beolvadás sorrendjétől függetlenül a forrás-őr mindkét esetben a budapesti napot követeli).
