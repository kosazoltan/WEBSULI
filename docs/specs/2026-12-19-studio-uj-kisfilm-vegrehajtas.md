# Végrehajtás az új kisfilmekhez

A feladat terve a [stúdióvideók leírása](../../docs/specs/2026-12-19-studio-uj-kisfilm.md).

1. A studio/lesson-pipeline-routes.ts és a webes átadás csak az admin új indítását jelöli. A single-run/live.ts és engine.ts továbbítja a jelölést. A pipeline-store.ts az új anyag létrehozásakor, a közzététellel közös tranzakcióban tárolja.
2. A lesson-clips-db.ts a kiszolgálás és a háttérmunka számára is ugyanazt az állapotot adja vissza. A lesson-clips.ts csak jelölt leckén választja a videós ágat. A lesson-clips-providers.ts meglévő képből videót előállító útját használjuk.
3. Ellenőrzés helyettesített szolgáltatókkal. A régi lecke, a folytatás, a kész klip, a hibás próbák, a tiltás és az új videó kiválasztása külön teszteset. A kiadáskor kizárólag állapotlekérdezés és költségmentes visszamérés fut.
4. Visszavonáshoz a kódváltoztatás visszavonható. A már tárolt videók formátuma változatlan.
