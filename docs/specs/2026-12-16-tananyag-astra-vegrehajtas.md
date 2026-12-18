# Az Astra modellcsere végrehajtása

A terv a `docs/specs/2026-12-16-tananyag-astra.md` fájlban olvasható.

1. Felmérjük a közös és a közvetlen modellválasztásokat. Rögzítjük a jelenlegi kérésalakot és az elvárt sorrendet teszttel.
2. A közös modellpárt és a közvetlen gyártóhívásokat átállítjuk. Külön ellenőrizzük a Studio beszélgetést, a webes forrásgyűjtést, a javítást, a kvízeket, a grafikát és a kisfilm útvonalát. A meglévő utasítások és a hang kiválasztása változatlan marad.
3. Ellenőrizzük a kulcs nélküli és az egykulcsos eseteket, a tartalékra váltást, az effort paramétereket és a futásnaplót. A helyi ellenőrzések után külön PR, tiszta összeolvasztás és ellenőrzött kiadás következik. Visszaállási pont az előző éles main.
