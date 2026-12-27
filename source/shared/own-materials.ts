/** Előfizetés F8 (docs/specs/2026-12-27-elofizetes-f8-sajat-tananyag.md) — saját tananyag: korlátok, állapotok, a havi keret. Kliens és szerver. */
export const OWN_MATERIAL_MAX_FILES = 5;
export const OWN_MATERIAL_MAX_BYTES = 4 * 1024 * 1024;
export const OWN_MATERIAL_TYPES = ["image/jpeg", "image/png", "image/webp", "application/pdf"] as const;
/** A feltöltött lapok ennyi nappal a lezárás után törlődnek. */
export const OWN_MATERIAL_FILE_DAYS = 30;
/** Elutasítás után legalább ennyi napig még használható a visszajáró egység. */
export const OWN_MATERIAL_RETURN_DAYS = 30;
/** F12: a megvásárolt egység ennyi hónapig használható. */
export const PURCHASE_MONTHS = 12;
export const OWN_MATERIAL_SUBJECTS = [
  "Matematika", "Magyar nyelv", "Irodalom", "Angol", "Német", "Környezetismeret", "Természettudomány", "Biológia", "Fizika", "Kémia", "Földrajz", "Történelem", "Más tantárgy",
] as const;

export type OwnMaterialStatus = "waiting" | "working" | "done" | "rejected";
export type OwnMaterialView = {
  id: string; grade: number; subject: string; topic: string; note: string; status: OwnMaterialStatus; submittedAt: string; closedAt: string | null;
  /** Csak az átadott lecke azonosítója. */
  materialId: string | null; rejectReason: string | null;
};
export type OwnMaterialsState = { credits: { expiresAt: string }[]; requests: OwnMaterialView[] };

/** N hónappal későbbi időpont (UTC); a rövidebb hónapban az utolsó nap (jan. 31. + 1 hónap = febr. 28.). */
export function addMonths(from: Date, months: number): Date {
  const to = new Date(from);
  to.setUTCDate(1);
  to.setUTCMonth(to.getUTCMonth() + months);
  to.setUTCDate(Math.min(from.getUTCDate(), new Date(Date.UTC(to.getUTCFullYear(), to.getUTCMonth() + 1, 0)).getUTCDate()));
  return to;
}

/** A kifizetett időszak már megkezdett hónapjai; mindegyik egysége a következő hónap végéig él. */
export function vipMonths(period: { start: Date; end: Date }, now: Date): { start: Date; expiresAt: Date }[] {
  const months: { start: Date; expiresAt: Date }[] = [];
  for (let k = 0; k < 12; k++) {
    const start = addMonths(period.start, k);
    if (start > now || start >= period.end) break;
    const expiresAt = addMonths(period.start, k + 2);
    if (expiresAt > now) months.push({ start, expiresAt });
  }
  return months;
}
