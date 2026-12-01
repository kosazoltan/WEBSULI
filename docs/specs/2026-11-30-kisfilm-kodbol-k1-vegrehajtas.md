Terv: `docs/specs/2026-11-30-kisfilm-kodbol.md`

# Végrehajtás — KISFILM-KODBOL K1: jelenet-DSL, szigorú séma, validátor, 18 grafikai változat

1. Docs (a teljes terv + ez a jegyzet).
2. RED teszt-commit: `tests/clip-scene.test.ts` (érvényes fixture átmegy; ismeretlen mező / HTML / `<script>` / nem véges szám /
   rossz szerep-sorrend / hiányzó kötelező lépés / 75 mp fölött / új szám / bemutatkozás bukik; `revealSchedule` mért szóidőhöz,
   annak híján a kimondott szó pozíciójához köt, egyenletes tartalékkal), `tests/clip-variants.test.ts` (≥15 különböző változat, sávonként ≥5, egyedi tengelyek sávon belül,
   szomszédos fejezetek minden tengelyen eltérnek 200 leckén, determinisztikus, sáv-illeszkedés, témaillesztés az 1. fejezetnél).
3. Kód: `shared/clip-scene.ts`, `shared/clip-variants.ts` (tiszta, böngészőben is futó kód; csak előretekintő regex).
4. Ellenőrzés: egyfájlos tesztek, `npm run check:test`, `tsc`, eslint, no-lookbehind-client; lánc → PR → merge → élő próba
   (csak megosztott modul — futó végpont nem változik).

## Eltérés a tervtől
- Tulajdonosi pontosítás menet közben (2026-11-30): a v3-5-8 a végleges 5–8. stílus → a `studio` család 6 változata sötét,
  milliméterpapíros tábla-világ (nem pasztell); a lépésszerkezet a v3 10 soros tanító íve (7–10 lépés, ≤ 75 mp); a lépés
  opcionális `words` mezőt kapott a mért szóidőkhöz.
- `shared/lesson-clip.ts`: a `numbersOf` és a tiltott-szöveg lista exportálva (`CLIP_FORBIDDEN_TEXT`) — a kódos kisfilm ugyanazt
  a kaput használja, nincs másolat.
