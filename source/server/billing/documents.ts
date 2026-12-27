/**
 * Előfizetés F6 (docs/specs/2026-12-27-elofizetes-f6-szamlazas.md) — számlák és sztornók kiállítása. A sort a fizetés (store.ts), illetve a
 * visszatérítés lezárása (withdrawals.ts) hozza létre; itt csak a cserélhető számlázó hívása, a pótlás és a javítás van.
 * Napló és adminértesítés: sorazonosító, bizonylatszám, hibakód — név és cím soha.
 */
import type { Pool } from "pg";
import { addDays, type SubscriptionProduct, type VatSetting } from "@shared/billing";
import type { BillingAddress, BillingStore } from "./store";

const MINUTE_MS = 60_000, ALERT_AFTER_DAYS = 1;

export type DocumentKind = "invoice" | "storno";
export type DocumentStatus = "waiting" | "attention" | "issued";
export type DocumentDraft = {
  /** A mi azonosítónk; a számlázónak tárolnia kell, a `find` ez alapján keres. */
  reference: string; kind: DocumentKind; buyer: BillingAddress; email: string | null; product: SubscriptionProduct | null; periodStart: Date | null; periodEnd: Date | null;
  grossHuf: number; vat: VatSetting; paidAt: Date;
  /** Sztornónál az eredeti számla. */
  original: { number: string; providerId: string | null } | null;
};
export type IssuedDocument = { number: string; providerId: string; grossHuf: number };
/** A számlázóprogram felülete: ennyit kell megvalósítania a bekötésnek. */
export interface Invoicer {
  readonly name: string;
  find(reference: string): Promise<IssuedDocument | null>;
  issue(draft: DocumentDraft): Promise<IssuedDocument>;
}
/** `permanent`: ismétléssel nem javul (pl. hibás cím); minden más hiba átmeneti. */
export class InvoicerError extends Error {
  constructor(readonly code: string, readonly permanent: boolean) { super(code); this.name = "InvoicerError"; }
}

type DocumentRow = {
  id: string; kind: DocumentKind; amountHuf: number; buyer: BillingAddress; product: SubscriptionProduct | null; periodStart: Date | null; periodEnd: Date | null; status: DocumentStatus; attempts: number;
  nextRunAt: Date | null; paidAt: Date; email: string | null; originalNumber: string | null; originalProviderId: string | null;
};
export type AdminDocument = { id: string; kind: DocumentKind; amountHuf: number; buyer: BillingAddress; status: DocumentStatus; number: string | null; errorCode: string | null; paidAt: Date; issuedAt: Date | null };
export type CorrectResult = "ok" | "NOT_FOUND" | "ISSUED";

export function createDocumentStore(pool: Pick<Pool, "query">) {
  /** Újra sorra állítás; `buyer` esetén a fizetés minden ki nem állított bizonylatán javított vevőadatokkal. */
  async function reopen(id: string, adminId: string, buyer: BillingAddress | null, now: Date): Promise<CorrectResult> {
    const { rowCount } = await pool.query(
      `UPDATE billing_documents d SET status = 'waiting', attempts = 0, error_code = NULL, next_run_at = $2, buyer = coalesce($4::jsonb, d.buyer), edited_by = $3, edited_at = $2
         FROM billing_documents t WHERE t.id = $1 AND t.status <> 'issued' AND d.status <> 'issued' AND (d.id = t.id OR ($4::jsonb IS NOT NULL AND d.payment_id = t.payment_id))`, [id, now, adminId, buyer && JSON.stringify(buyer)]);
    if (rowCount) return "ok";
    return (await pool.query(`SELECT 1 FROM billing_documents WHERE id = $1`, [id])).rows.length ? "ISSUED" : "NOT_FOUND";
  }
  return {
    /** Esedékes sorok; a sztornó csak a számlája után. */
    async due(now: Date): Promise<string[]> {
      return (await pool.query<{ id: string }>(
        `SELECT d.id FROM billing_documents d WHERE d.status = 'waiting' AND d.next_run_at <= $1
            AND (d.kind = 'invoice' OR EXISTS (SELECT 1 FROM billing_documents o WHERE o.payment_id = d.payment_id AND o.kind = 'invoice' AND o.status = 'issued'))
          ORDER BY d.created_at, d.id LIMIT 50`, [now])).rows.map((r) => r.id);
    },
    async get(id: string): Promise<DocumentRow | null> {
      return (await pool.query<DocumentRow>(
        `SELECT d.id, d.kind, d.amount_huf AS "amountHuf", d.buyer, d.product, d.period_start AS "periodStart", d.period_end AS "periodEnd", d.status, d.attempts, d.next_run_at AS "nextRunAt", p.paid_at AS "paidAt",
                o.number AS "originalNumber", o.provider_id AS "originalProviderId", pa.email
           FROM billing_documents d JOIN billing_payments p ON p.id = d.payment_id JOIN billing_accounts a ON a.id = p.account_id LEFT JOIN player_accounts pa ON pa.id = a.owner_account_id
           LEFT JOIN billing_documents o ON d.kind = 'storno' AND o.payment_id = d.payment_id AND o.kind = 'invoice' WHERE d.id = $1`, [id])).rows[0] ?? null;
    },
    async begin(id: string): Promise<void> { await pool.query(`UPDATE billing_documents SET attempts = attempts + 1 WHERE id = $1`, [id]); },
    async issued(id: string, provider: string, document: IssuedDocument, now: Date): Promise<void> {
      await pool.query(
        `UPDATE billing_documents SET status = 'issued', number = $2, provider = $3, provider_id = $4, issued_at = $5, next_run_at = NULL, error_code = NULL WHERE id = $1`,
        [id, document.number, provider, document.providerId, now]);
    },
    async failed(id: string, code: string, retryAt: Date | null): Promise<void> {
      await pool.query(`UPDATE billing_documents SET status = $2, error_code = $3, next_run_at = $4 WHERE id = $1`, [id, retryAt ? "waiting" : "attention", code, retryAt]);
    },
    /** A 24 óránál régebbi kiállítatlan sorok száma, soronként egyszer jelentve. */
    async takeOverdue(now: Date): Promise<number> {
      return (await pool.query(`UPDATE billing_documents SET alerted_at = $1 WHERE status = 'waiting' AND alerted_at IS NULL AND created_at <= $2`, [now, addDays(now, -ALERT_AFTER_DAYS)])).rowCount ?? 0;
    },
    retry: (id: string, adminId: string, now: Date) => reopen(id, adminId, null, now),
    correct: (id: string, adminId: string, buyer: BillingAddress, now: Date) => reopen(id, adminId, buyer, now),
    /** Az adminnak: a figyelmet kérők elöl, utána a várakozók, végül a kiállítottak. */
    async list(): Promise<AdminDocument[]> {
      return (await pool.query<AdminDocument>(
        `SELECT d.id, d.kind, d.amount_huf AS "amountHuf", d.buyer, d.status, d.number, d.error_code AS "errorCode", p.paid_at AS "paidAt", d.issued_at AS "issuedAt"
           FROM billing_documents d JOIN billing_payments p ON p.id = d.payment_id ORDER BY array_position(ARRAY['attention', 'waiting', 'issued'], d.status::text), d.created_at DESC LIMIT 200`)).rows;
    },
  };
}
export type DocumentStore = ReturnType<typeof createDocumentStore>;

export function createDocumentRunner(deps: {
  store: DocumentStore; locks: Pick<BillingStore, "withLock">; invoicer: () => Invoicer | null; vat: () => VatSetting | null;
  notify: (subject: string, detail: string) => void; log: (message: string) => void;
}) {
  const { store } = deps;

  const run = (id: string, invoicer: Invoicer, vat: VatSetting, now: Date): Promise<void> => deps.locks.withLock("document", id, async () => {
    const row = await store.get(id);
    if (row?.status !== "waiting" || !row.nextRunAt || row.nextRunAt > now) return;
    await store.begin(id);
    try {
      // Minden kiállítás előtt keresünk: az előző futás válasza elveszhetett.
      const issued = await invoicer.find(id) ?? await invoicer.issue({
        reference: id, kind: row.kind, buyer: row.buyer, email: row.email, product: row.product, periodStart: row.periodStart, periodEnd: row.periodEnd, grossHuf: row.amountHuf, vat, paidAt: row.paidAt,
        original: row.originalNumber ? { number: row.originalNumber, providerId: row.originalProviderId } : null,
      });
      if (!issued.number || issued.grossHuf !== row.amountHuf) throw new InvoicerError("AMOUNT_MISMATCH", true);
      await store.issued(id, invoicer.name, issued, now);
      deps.log(`[BILLING] bizonylat kiállítva: ${id} ${issued.number}`);
    } catch (error) {
      const code = error instanceof InvoicerError && /^[A-Z0-9_]{1,64}$/.test(error.code) ? error.code : "INTERNAL", permanent = error instanceof InvoicerError && error.permanent;
      await store.failed(id, code, permanent ? null : new Date(now.getTime() + Math.min(2 ** (row.attempts + 1), 360) * MINUTE_MS));
      deps.log(`[BILLING] bizonylat ${id}: ${code}${permanent ? ", figyelmet kér" : ""}`);
      if (permanent) deps.notify("Egy számla figyelmet kér", `Bizonylat: ${id}, ok: ${code}. Javítsd az admin felületen, a „Szülői összesítő” fülön!`);
    }
  });

  return {
    async runDue(now: Date = new Date()): Promise<void> {
      const overdue = await store.takeOverdue(now), invoicer = deps.invoicer(), vat = deps.vat();
      if (overdue) deps.notify("Kiállítatlan számla", `${overdue} bizonylat több mint egy napja vár kiállításra.${invoicer && vat ? "" : " A számlázó vagy az áfabeállítás hiányzik."}`);
      if (!invoicer || !vat) return;
      for (const id of await store.due(now)) {
        try { await run(id, invoicer, vat, now); } catch (error) { deps.log(`[BILLING] bizonylat ${id}: ${error instanceof Error ? error.name : "hiba"}`); }
      }
    },
  };
}
