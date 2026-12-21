# A stúdió kódos gyártási módjának bevezetése

A [terv](../../docs/specs/2026-12-21-studio-kodfilm.md) megvalósítása során az admin végpontjain válasszuk ki az új módot. A webes feladat tárolt döntését a gyártásnak és a futás saját mentésének adjuk át. Az első közzétételnél a meglévő coverage mezőbe írjuk a döntést. A lekérdezésnél csak az első változaton szereplő logikai igaz értéket fogadjuk el.

A szerver tesztjeiben külön ellenőrizzük a friss és a mentett webes útvonalat, a feltöltést és a térképet, az átalakítást, a régi videójelölést, a közzétételt, a közvetlen és a sorból történő betöltést, valamint a kép- és videóhívások hiányát. A helyi ellenőrzés és a kiadási kapuk alatt éles gyártást nem indítunk.
