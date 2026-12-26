# Spec: Előfizetés F9a – ingyenes és fizetős tananyagok jelölése

> Dátum: 2026-12-26 · Szerző: Claude, Kósa Zoltán megbízásából · Állapot: JÓVÁHAGYVA (tulajdonos, 2026-12-26 este: „Te javasolsz, én döntök”)
> Előfeltétel: F1 (docs/specs/2026-12-26-elofizetes-f1-tartalomzar.md).

## 1. Cél

A tulajdonos az admin felületen kiválassza, melyik tananyag marad ingyenes; a többi egyszerre legyen fizetős.

## 2. NEM cél

- A zár bekapcsolása. A konkrét öt tananyag kiválasztása (tulajdonosi döntés). Lakatjel a nyilvános listán.

## 3. Érintett területek

- Új: `source/server/billing/material-access.ts`, `source/client/src/components/MaterialAccessCard.tsx`, tesztek
- Módosul: `source/shared/schema.ts`, `source/server/routes.ts`, `source/client/src/pages/admin.tsx`

## 4. Rögzített döntések

1. Egy mentés az egész listát beállítja, egy tranzakcióban: a kijelölt anyag ingyenes, minden más fizetős. Legalább egy ingyenes kell.
2. „Legyen minden ingyenes” egy gombbal visszaállítható.
3. Ha már van fizetős anyag, az ezután keletkező új anyag is fizetős: új lecke nem maradhat véletlenül ingyen.
4. Az oldal kiírja, hogy a zár éppen hat-e.

## 5. Elfogadási kritériumok

| # | Kritérium |
|---|---|
| J1 | Mentés után pontosan a kijelöltek ingyenesek; ismeretlen azonosítónál semmi nem változik |
| J2 | Csak admin érheti el |
| J3 | Fizetős anyagok mellett az új anyag fizetős, egyébként ingyenes; a mentésből visszaállított jelölés marad |
| J4 | A mentés előtt látszik, hány anyag lesz ingyenes és hány fizetős |
