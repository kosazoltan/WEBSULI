# KISFILM-NYELVI-NATIV-HANG — nyelvkapu (akcentus-tilalom) — végrehajtási jegyzet

Terv: docs/specs/2026-12-03-kisfilm-nyelvi-nativ-hang.md („Nyelvkapu” szakasz, 8–13. pont)

## Sorrend
1. docs (ez + a terv „Nyelvkapu” szakasza) → 2. RED teszt (`tests/kisfilm-nyelvkapu.test.ts` + a meglévő tesztek fixture-jei, ahol
   jelöletlen angol szó maradt a magyar részben: `lesson-clip-nyelvi-nativ-hang`, `kisfilm-nyelvi-lib`) → 3. kód:
   `shared/clip-lang-gate.ts` (kapu), `server/lesson-clips-code.ts` (újrajelölő kör + bukás `nyelvkapu` okkal, rövidítés-őr),
   `server/lesson-clips-lang.ts` (hanglánc-őr), `scripts/kisfilm-nyelvi-lib.ts` + `kisfilm-nyelvi-ujrahang.mts` +
   `kisfilm-nyelvi-audit.mts` (ugyanaz a kapu).

## Mérés (hálózat nélkül)
- A meglévő audit-JSON (276 kisfilm, 2035 egység) a kapun: 43 kisfilm / 184 egység sértés; a mintázott találatok mind valódiak
  (jelöletlen „she”, „are”, „I”, „have”, francia „il / je / tu”). Egy téves találat („December 24” kifejezés-tétel a magyar
  „december 24”-re) → szabály: kifejezés-tétel csak nem-magyar írásmódú szóval vagy funkciószóval.

## Eltérés a tervtől
- Az „egyszer újrapróbál” a gyártásban egy külön, célzott újrajelölő hívás (nem a forgatókönyv-javító körök része), hogy a
  többi kapu és a meglévő javító kör viselkedése ne változzon.
- A meglévő teszt-fixture-ök jelöletlen „he, she, it” / „she play” részeit jelölni kellett — a tulajdonosi szabály szerint
  ezek akcentusos hibák voltak.
