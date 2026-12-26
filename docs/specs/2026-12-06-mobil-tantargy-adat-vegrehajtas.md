# Évfolyamjavítás ellenőrzése

A [terv](../../docs/specs/2026-12-06-mobil-tantargy-adat.md) alapján a kihagyási és a mentés utáni feltétel közös, adatbázis nélküli függvényt használjon. A 0 kategória esetén külön ellenőrizzük, hogy a kapcsolt évfolyamok megmaradtak. A pozitív célnál teszteljük az eltérő térképet is.

Az ellenőrzés a source könyvtárból a `node --import tsx --test tests/classroom-fix-state.test.ts` paranccsal végezhető. A korábban elvégzett adatjavítást ne ismételjük meg.
