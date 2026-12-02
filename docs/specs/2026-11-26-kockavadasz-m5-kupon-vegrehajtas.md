Terv: `docs/specs/2026-11-26-kockavadasz-m5-kupon.md`

# Végrehajtás — FLAKE-BC-M5

1. Teszt (`blockcraft-play.spec.ts` M5): a kupon-HUD után `probe().couponOnly === 1`-re vár, csak utána nyit rúnazárat.
2. Kód (`BlockCraftQuiz.tsx`, csak a teszt-kampós buildben élő `probe`): `couponOnly: provider.couponOnly ? 1 : 0`.
3. Mérés: az M5 három esete a kapu beállításával.

## CI-mérés (2026-12-01, E2E-KARANTEN mérése)

A CI utolsó 300 futásának (2026-11-27 – 2026-12-01, 297 futás `e2e-json-*` jelentéssel) adatai: az M5 három esete 159 / 132 /
123 futásban volt `flaky` (az első kísérlet bukott, az újrapróba zöld), végleges bukás 0. Az első kísérlet hibaüzenete MIND a
414 esetben azonos alakú: `csak a lecke tételei: grade:g05-math-0xx | mat:e2e-lecke-0 | …` — mindig csak az ELSŐ kérdés
évfolyam-banki, ugyanaz az ok, mint a fenti felmérésben. A main 16030d14 / b6d8789c / ed7c73a6 bukott futásaiban is ez a
„flaky” szerepelt a `space-asteroid-play.spec.ts:428` végleges bukása mellett (FLAKE-E2E-SA-BC715 BC-része).

Új ág (`fix/flake-bc-m5-kupon`, origin/main 44764921 alapon) — a régi `fix/kockavadasz-m5-kupon` ág (PR nélkül, főág-merge
commit-tal) tartalma cherry-pickkel átvéve, a kódkomment angolra fordítva.

Állapot: FLAKE-BC-M5 folyamatban.
