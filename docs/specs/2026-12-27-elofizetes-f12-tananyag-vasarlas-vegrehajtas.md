# Előfizetés F12 – végrehajtás

Terv: docs/specs/2026-12-27-elofizetes-f12-tananyag-vasarlas.md · Ág: `elofizetes/f12-tananyag-vasarlas`

1. **Adat:** `0065_billing_purchases.sql` (megrendelés vitája és levele, elállás megrendeléshez, keret megrendeléshez); séma; a tesztfuttató is alkalmazza.
2. **Fizetés:** egyszeri ár a listában és az ármásolóban, egyszeri fizetőoldal, átvezetés, vita, visszaigazoló levél.
3. **Elállás:** nyilatkozat a család zára alatt, visszatérítés és sztornó a meglévő úton.
4. **Felület:** közös megrendelőrészek (`CheckoutParts`), vásárlás és elállás a „Saját tananyagok” résznél, admin lista; jogi szövegek.
5. **Teszt:** `billing-purchase-db.integration.ts` (V1–V7), `own-materials.spec.ts` (V8).

## Visszaállítás
A migráció additív; a visszaállító utasítás a fájl fejlécében. A vásárlás a `BILLING_ENABLED` kapcsoló mögött van.
