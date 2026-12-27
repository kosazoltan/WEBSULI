/** Előfizetés F14 (docs/specs/2026-12-27-elofizetes-f14-elesitesi-ellenorzo.md) — az élesítési ellenőrzőlista alakja. Kliens és szerver. */
export type ReadinessOwner = "te" | "konyvelo" | "ugyved" | "fejlesztes";
export type ReadinessItem = { id: string; title: string; state: "kesz" | "teendo" | "ismeretlen"; owner: ReadinessOwner; next: string };
export type ReadinessView = { saleOpen: boolean; paywallOn: boolean; items: ReadinessItem[] };
