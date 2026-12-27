/** Számlázó-utánzat (F6): saját azonosító alapján keres, számoz, és kérésre elveszti a választ vagy hibázik. */
import { InvoicerError, type DocumentDraft, type Invoicer, type IssuedDocument } from "../../server/billing/documents";

export class FakeInvoicer implements Invoicer {
  readonly name = "utanzat";
  documents = new Map<string, IssuedDocument & { draft: DocumentDraft }>();
  /** Az összes kiállítási kérés, a sikertelenek is. */
  calls = 0;
  /** `lost`: a bizonylat elkészül, de a válasz elvész; `down`: nem érhető el; `address`: hibás cím; `amount`: eltérő végösszeg. */
  mode: "ok" | "lost" | "down" | "address" | "amount" = "ok";

  async find(reference: string): Promise<IssuedDocument | null> {
    if (this.mode === "down") throw new TypeError("fetch failed: Minta Szülő");
    return this.documents.get(reference) ?? null;
  }
  async issue(draft: DocumentDraft): Promise<IssuedDocument> {
    this.calls++;
    if (this.mode === "address") throw new InvoicerError("BAD_ADDRESS", true);
    if (this.documents.has(draft.reference)) throw new Error("dupla bizonylat");
    const n = this.documents.size + 1, made = { number: `WS-${n}`, providerId: `p-${n}`, grossHuf: this.mode === "amount" ? draft.grossHuf - 1 : draft.grossHuf, draft };
    this.documents.set(draft.reference, made);
    if (this.mode === "lost") throw new InvoicerError("TIMEOUT", false);
    return made;
  }
  /** Számlák mínusz sztornók. */
  get balance(): number { return [...this.documents.values()].reduce((sum, d) => sum + (d.draft.kind === "invoice" ? 1 : -1) * d.grossHuf, 0); }
}
