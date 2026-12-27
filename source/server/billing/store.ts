/**
 * Előfizetés F2 (docs/specs/2026-12-26-elofizetes-f2-adatmodell.md, 5. szerződés) — a számlázás adatbázis-műveletei. Az előfizetés sorát
 * csak a `saveSubscription` írja, a számlázási fiók zára alatt; a tiltott állapotváltás írás nélkül elutasított.
 */
import { createHash } from "node:crypto";
import type { Pool, PoolClient } from "pg";
import type { DueMail, MailSubject } from "./mails";
import {
  GRACE_DAYS, LIVE_STATES, addDays, canTransition,
  type BillingProvider, type ProductCode, type PurchaseProduct, type SubscriptionProduct, type SubscriptionState, type SubscriptionView,
} from "@shared/billing";

export type BillingAddress = { name: string; country: string; postalCode: string; city: string; address: string };
export type SubscriptionInput = {
  accountId: string; provider: BillingProvider; externalId: string; product: SubscriptionProduct; state: SubscriptionState;
  periodStart: Date; periodEnd: Date; cancelAtPeriodEnd: boolean;
};
export type SaveResult = { ok: true } | { ok: false; code: "NO_ACCOUNT" | "ACCOUNT_MISMATCH" | "FORBIDDEN_TRANSITION" | "ALREADY_LIVE" };
export type BillingAccount = { id: string; stripeCustomerId: string | null; address: BillingAddress };
export type OrderStatus = "pending" | "paid" | "expired";
export type Order = { id: string; accountId: string; product: ProductCode; status: OrderStatus; checkoutId: string | null; createdAt: Date };
export type PaymentView = { amountHuf: number; paidAt: Date; invoiceNumber: string | null; stornoNumber: string | null };
export type PurchaseMail = { id: string; ownerId: string; product: PurchaseProduct; amountHuf: number; paidAt: Date };
export type StoredEvent = { id: string; type: string; objectId: string; attempts: number };
const ACCOUNT_SQL = `a.id, a.stripe_customer_id AS "stripeCustomerId",
  json_build_object('name', a.name, 'country', a.country, 'postalCode', a.postal_code, 'city', a.city, 'address', a.address) AS address`;
const ORDER_SQL = `o.id, o.account_id AS "accountId", o.product, o.status, o.checkout_id AS "checkoutId", o.created_at AS "createdAt"`;
const VIEW_SQL = `s.product, s.state, s.period_end AS "periodEnd", s.grace_until AS "graceUntil", s.cancel_at_period_end AS "cancelAtPeriodEnd"`;
/** A „withdrawal” zár alatt „sub” zár kérhető; fordítva nem. */
type LockKind = "checkout" | "sub" | "withdrawal" | "document";
type Row = { id: string; account_id: string; state: SubscriptionState; grace_until: Date | null; disputed_at: Date | null };

/**
 * F3: fióktörlés a HÍVÓ tranzakciójában. Fizetés, előfizetés és nyitott fizetőoldal nélkül a számlázási név és cím is törlődik; különben a sor
 * gazdátlanul megmarad (bizonylatőrzés), és az egyeztetés (service.ts `cancelOrphans`) lemondja, ami még terhelhetne.
 */
export async function releaseBillingOf(client: Pick<PoolClient, "query">, ownerAccountId: string): Promise<void> {
  const { rows } = await client.query<{ id: string }>(`SELECT id FROM billing_accounts WHERE owner_account_id = $1 FOR UPDATE`, [ownerAccountId]);
  if (rows[0]) await deleteUnusedAccounts(client, rows[0].id);
}

async function deleteUnusedAccounts(client: Pick<PoolClient, "query">, accountId: string | null): Promise<void> {
  const { rows } = await client.query<{ id: string }>(
    `SELECT a.id FROM billing_accounts a WHERE CASE WHEN $1::text IS NULL THEN a.owner_account_id IS NULL ELSE a.id = $1 END
        AND NOT EXISTS (SELECT 1 FROM billing_payments p WHERE p.account_id = a.id) AND NOT EXISTS (SELECT 1 FROM billing_subscriptions s WHERE s.account_id = a.id)
        AND NOT EXISTS (SELECT 1 FROM billing_orders o WHERE o.account_id = a.id AND o.status = 'pending' AND o.checkout_id IS NOT NULL) FOR UPDATE`, [accountId]);
  const ids = rows.map((r) => r.id);
  if (!ids.length) return;
  await client.query(`DELETE FROM billing_orders WHERE account_id = ANY($1::text[])`, [ids]);
  await client.query(`DELETE FROM billing_accounts WHERE id = ANY($1::text[])`, [ids]);
}

/** Adatletöltés: a számlázási adatok, megrendelések, előfizetések és fizetések — szolgáltatói azonosító nélkül. */
export async function exportBilling(client: Pick<PoolClient, "query">, ownerAccountId: string): Promise<Record<string, unknown> | null> {
  return (await client.query<{ billing: Record<string, unknown> }>(`
    SELECT jsonb_build_object('name', a.name, 'country', a.country, 'postalCode', a.postal_code, 'city', a.city, 'address', a.address, 'createdAt', a.created_at,
      'orders', (SELECT coalesce(jsonb_agg(jsonb_build_object('product', o.product, 'amountHuf', o.amount_huf, 'termsVersion', o.terms_version, 'consentedAt', o.consented_at, 'status', o.status) ORDER BY o.created_at), '[]') FROM billing_orders o WHERE o.account_id = a.id),
      'subscriptions', (SELECT coalesce(jsonb_agg(jsonb_build_object('product', s.product, 'state', s.state, 'periodStart', s.period_start, 'periodEnd', s.period_end, 'cancelAtPeriodEnd', s.cancel_at_period_end) ORDER BY s.created_at), '[]') FROM billing_subscriptions s WHERE s.account_id = a.id),
      'payments', (SELECT coalesce(jsonb_agg(jsonb_build_object('amountHuf', p.amount_huf, 'paidAt', p.paid_at,
        'documents', (SELECT coalesce(jsonb_agg(jsonb_build_object('kind', d.kind, 'number', d.number, 'issuedAt', d.issued_at, 'buyer', d.buyer) ORDER BY d.created_at), '[]') FROM billing_documents d WHERE d.payment_id = p.id)) ORDER BY p.paid_at), '[]') FROM billing_payments p WHERE p.account_id = a.id),
      'withdrawals', (SELECT coalesce(jsonb_agg(jsonb_build_object('product', coalesce(s.product, o.product), 'name', w.name, 'receivedAt', w.received_at, 'refundedAt', w.refunded_at) ORDER BY w.received_at), '[]')
        FROM billing_withdrawals w LEFT JOIN billing_subscriptions s ON s.id = w.subscription_id LEFT JOIN billing_orders o ON o.id = w.order_id WHERE coalesce(s.account_id, o.account_id) = a.id)
    ) AS billing FROM billing_accounts a WHERE a.owner_account_id = $1`, [ownerAccountId])).rows[0]?.billing ?? null;
}

export function createBillingStore(pool: Pick<Pool, "query" | "connect">) {
  const queues: Record<LockKind, Promise<unknown>> = { checkout: Promise.resolve(), sub: Promise.resolve(), withdrawal: Promise.resolve(), document: Promise.resolve() };
  async function transaction<T>(work: (client: PoolClient) => Promise<T>): Promise<T> {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const result = await work(client);
      await client.query("COMMIT");
      return result;
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw error;
    } finally { client.release(); }
  }

  return {
    /** A szülő számlázási fiókja; ismételve a név és a cím frissül. */
    async ensureAccount(ownerAccountId: string, to: BillingAddress): Promise<string> {
      return (await pool.query<{ id: string }>(
        `INSERT INTO billing_accounts (owner_account_id, name, country, postal_code, city, address) VALUES ($1, $2, $3, $4, $5, $6)
         ON CONFLICT (owner_account_id) DO UPDATE SET name = EXCLUDED.name, country = EXCLUDED.country, postal_code = EXCLUDED.postal_code,
           city = EXCLUDED.city, address = EXCLUDED.address, updated_at = now() RETURNING id`,
        [ownerAccountId, to.name, to.country, to.postalCode, to.city, to.address],
      )).rows[0]!.id;
    },

    saveSubscription: (input: SubscriptionInput, now: Date = new Date()): Promise<SaveResult> => transaction(async (client) => {
      if (!(await client.query(`SELECT 1 FROM billing_accounts WHERE id = $1 FOR UPDATE`, [input.accountId])).rows.length) return { ok: false, code: "NO_ACCOUNT" };
      const find = async () => (await client.query<Row>(
        `SELECT id, account_id, state, grace_until, disputed_at FROM billing_subscriptions WHERE provider = $1 AND external_id = $2`, [input.provider, input.externalId],
      )).rows[0];
      const current = await find();
      if (current && current.account_id !== input.accountId) return { ok: false, code: "ACCOUNT_MISMATCH" };
      // A meg nem fizetett előfizetés lezárása lejárat, nem lejárt hozzáférés (a szolgáltató mindkettőre „canceled”-et mondhat).
      // Elállás után a megszűnés oka az elállás (F7); az ismételt jelzés is ezt az állapotot adja.
      const revoked = input.state === "ended" && current && ["active", "past_due", "suspended", "revoked"].includes(current.state)
        && (await client.query(`SELECT 1 FROM billing_withdrawals WHERE subscription_id = $1`, [current.id])).rows.length > 0;
      const state = current?.state === "pending" && input.state === "ended" ? "expired" : revoked ? "revoked"
        : current?.disputed_at && (input.state === "active" || input.state === "past_due") ? "suspended" : input.state; // F6: vitatott fizetés
      // A türelmi idő az első sikertelen próbától számít: ismételt jelzés nem tolja ki.
      const graceUntil = state === "past_due" ? current?.grace_until ?? addDays(now, GRACE_DAYS) : null;
      const values = [input.product, state, input.periodStart, input.periodEnd, graceUntil, input.cancelAtPeriodEnd];
      if (current) {
        const same = current.state === state;
        if (!same && !canTransition(current.state, state)) return { ok: false, code: "FORBIDDEN_TRANSITION" };
        if (same && !(LIVE_STATES as readonly string[]).includes(current.state)) return { ok: true };
        await client.query(
          `UPDATE billing_subscriptions SET product = $1, state = $2, period_start = $3, period_end = $4, grace_until = $5, cancel_at_period_end = $6, updated_at = now() WHERE id = $7`,
          [...values, current.id],
        );
        return { ok: true };
      }
      // Az egyediséget az adatbázis dönti el (külső azonosító, egy élő sor); az ütközés okát utána olvassuk ki.
      const { rowCount } = await client.query(
        `INSERT INTO billing_subscriptions (product, state, period_start, period_end, grace_until, cancel_at_period_end, account_id, provider, external_id)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) ON CONFLICT DO NOTHING`,
        [...values, input.accountId, input.provider, input.externalId],
      );
      if (rowCount) return { ok: true };
      return { ok: false, code: await find() ? "ACCOUNT_MISMATCH" : "ALREADY_LIVE" };
    }),

    /**
     * Kizárólagos futás kulcsonként, példányok között is; a munka maga más kapcsolatokon dolgozik. A várakozók nem fognak kapcsolatot:
     * fajtánként egyszerre egy futás kér zárat, különben a sorban állók elvehetnék a zár birtokosa elől a kapcsolatokat.
     */
    withLock<T>(kind: LockKind, key: string, work: () => Promise<T>): Promise<T> {
      const run = () => transaction(async (client) => {
        await client.query(`SELECT pg_advisory_xact_lock($1::bigint)`, [createHash("sha256").update(`billing|${kind}|${key}`).digest().readBigInt64BE(0).toString()]);
        return work();
      });
      const result = queues[kind].then(run, run);
      queues[kind] = result.catch(() => undefined);
      return result;
    },

    async accountOf(ownerAccountId: string): Promise<BillingAccount | null> {
      return (await pool.query<BillingAccount>(`SELECT ${ACCOUNT_SQL} FROM billing_accounts a WHERE a.owner_account_id = $1`, [ownerAccountId])).rows[0] ?? null;
    },
    async accountIdByCustomer(customerId: string): Promise<string | null> {
      return (await pool.query<{ id: string }>(`SELECT id FROM billing_accounts WHERE stripe_customer_id = $1`, [customerId])).rows[0]?.id ?? null;
    },
    async setCustomer(accountId: string, customerId: string): Promise<void> {
      await pool.query(`UPDATE billing_accounts SET stripe_customer_id = $2, updated_at = now() WHERE id = $1 AND stripe_customer_id IS NULL`, [accountId, customerId]);
    },

    /** A megrendelés az ismétlésvédő kulccsal; ismételt kulcsnál a meglévő sor jön vissza, változtatás nélkül. */
    async createOrder(input: { accountId: string; product: ProductCode; amountHuf: number; priceVersion: string; termsVersion: string; idempotencyKey: string; at: Date }): Promise<Order> {
      await pool.query(
        `INSERT INTO billing_orders (account_id, product, amount_huf, price_version, terms_version, consented_at, idempotency_key, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $6) ON CONFLICT (idempotency_key) DO NOTHING`,
        [input.accountId, input.product, input.amountHuf, input.priceVersion, input.termsVersion, input.at, input.idempotencyKey]);
      return (await pool.query<Order>(`SELECT ${ORDER_SQL} FROM billing_orders o WHERE o.idempotency_key = $1`, [input.idempotencyKey])).rows[0]!;
    },
    async setCheckout(orderId: string, checkoutId: string): Promise<void> {
      await pool.query(`UPDATE billing_orders SET checkout_id = $2 WHERE id = $1`, [orderId, checkoutId]);
    },
    async closeOrder(orderId: string, status: Exclude<OrderStatus, "pending">): Promise<void> {
      await pool.query(`UPDATE billing_orders SET status = $2 WHERE id = $1 AND status = 'pending'`, [orderId, status]);
    },
    async orderByCheckout(checkoutId: string): Promise<Order | null> {
      return (await pool.query<Order>(`SELECT ${ORDER_SQL} FROM billing_orders o WHERE o.checkout_id = $1`, [checkoutId])).rows[0] ?? null;
    },
    async orderOf(ownerAccountId: string, orderId: string): Promise<Order | null> {
      return (await pool.query<Order>(`SELECT ${ORDER_SQL} FROM billing_orders o JOIN billing_accounts a ON a.id = o.account_id WHERE a.owner_account_id = $1 AND o.id = $2`, [ownerAccountId, orderId])).rows[0] ?? null;
    },
    /** Függő megrendelések: egy fióké, vagy `createdBefore` előttiek; gazdátlan fióknál a kortól függetlenül. */
    async pendingOrders(filter: { accountId: string } | { createdBefore: Date }): Promise<(Order & { orphan: boolean })[]> {
      const [where, value] = "accountId" in filter ? ["o.account_id = $1", filter.accountId] : ["(o.created_at < $1 OR a.owner_account_id IS NULL)", filter.createdBefore];
      return (await pool.query<Order & { orphan: boolean }>(
        `SELECT ${ORDER_SQL}, a.owner_account_id IS NULL AS orphan FROM billing_orders o JOIN billing_accounts a ON a.id = o.account_id
          WHERE o.status = 'pending' AND ${where} ORDER BY o.created_at LIMIT 200`, [value])).rows;
    },

    /** F6: a vevő a bankjánál vitatja a fizetést (vagy a vita lezárult); az állapotot a következő `saveSubscription` vezeti át. Ismeretlen előfizetés → hamis. */
    async setDispute(externalId: string, openedAt: Date | null): Promise<boolean> {
      return (await pool.query(`UPDATE billing_subscriptions SET disputed_at = $2 WHERE provider = 'stripe' AND external_id = $1`, [externalId, openedAt])).rowCount === 1;
    },

    /** F12: az egyszeri vásárlás vitája; ismeretlen fizetés → hamis. */
    async setOrderDispute(paymentIntent: string, openedAt: Date | null): Promise<boolean> {
      return (await pool.query(`UPDATE billing_orders SET disputed_at = $2 WHERE id = (SELECT order_id FROM billing_payments WHERE provider = 'stripe' AND external_id = $1 AND order_id IS NOT NULL)`, [paymentIntent, openedAt])).rowCount === 1;
    },
    /** F12: a kiküldendő vásárlás-visszaigazolások lefoglalása 10 percre, legfeljebb 8 próba; régi (visszaállított) vásárlásé nem megy ki utólag. */
    async claimPurchaseMails(now: Date): Promise<PurchaseMail[]> {
      return (await pool.query<PurchaseMail>(
        `UPDATE billing_orders o SET mail_attempts = o.mail_attempts + 1, mail_next_at = $1::timestamptz + interval '10 minutes' FROM billing_accounts a, player_accounts p, billing_payments b
          WHERE a.id = o.account_id AND p.id = a.owner_account_id AND p.banned_at IS NULL AND b.order_id = o.id AND o.status = 'paid' AND o.mailed_at IS NULL AND o.mail_attempts < 8
            AND (o.mail_next_at IS NULL OR o.mail_next_at <= $1) AND b.paid_at > $1::timestamptz - interval '3 days'
          RETURNING o.id, p.id AS "ownerId", o.product, b.amount_huf AS "amountHuf", b.paid_at AS "paidAt"`, [now])).rows;
    },
    async purchaseMailed(orderId: string, now: Date): Promise<void> { await pool.query(`UPDATE billing_orders SET mailed_at = $2 WHERE id = $1`, [orderId, now]); },

    /** A fizetés és a számlasora egy utasításban (F6); ismételt fizetésnél egyik sem íródik. */
    async recordPayment(input: { accountId: string; provider: BillingProvider; externalId: string; subscriptionExternalId: string | null; orderId?: string; amountHuf: number; paidAt: Date }): Promise<boolean> {
      return (await pool.query(
        `WITH paid AS (
           INSERT INTO billing_payments (account_id, provider, external_id, subscription_id, amount_huf, paid_at, order_id)
           VALUES ($1, $2::varchar, $3, (SELECT id FROM billing_subscriptions WHERE provider = $2::varchar AND external_id = $4), $5, $6, $7) ON CONFLICT (provider, external_id) DO NOTHING
           RETURNING id, account_id, subscription_id, order_id, amount_huf)
         INSERT INTO billing_documents (payment_id, kind, amount_huf, buyer, product, period_start, period_end)
         SELECT paid.id, 'invoice', paid.amount_huf, jsonb_build_object('name', a.name, 'country', a.country, 'postalCode', a.postal_code, 'city', a.city, 'address', a.address), coalesce(s.product, o.product), s.period_start, s.period_end
           FROM paid JOIN billing_accounts a ON a.id = paid.account_id LEFT JOIN billing_subscriptions s ON s.id = paid.subscription_id LEFT JOIN billing_orders o ON o.id = paid.order_id`,
        [input.accountId, input.provider, input.externalId, input.subscriptionExternalId, input.amountHuf, input.paidAt, input.orderId ?? null])).rowCount === 1;
    },
    async paymentsOf(ownerAccountId: string): Promise<PaymentView[]> {
      return (await pool.query<PaymentView>(`SELECT p.amount_huf AS "amountHuf", p.paid_at AS "paidAt", i.number AS "invoiceNumber", r.number AS "stornoNumber" FROM billing_payments p JOIN billing_accounts a ON a.id = p.account_id
         LEFT JOIN billing_documents i ON i.payment_id = p.id AND i.kind = 'invoice' LEFT JOIN billing_documents r ON r.payment_id = p.id AND r.kind = 'storno' WHERE a.owner_account_id = $1 ORDER BY p.paid_at DESC LIMIT 100`, [ownerAccountId])).rows;
    },

    async saveEvent(event: { provider: BillingProvider; eventId: string; type: string; objectId: string }): Promise<void> {
      await pool.query(`INSERT INTO billing_events (provider, event_id, type, object_id) VALUES ($1, $2, $3, $4) ON CONFLICT (provider, event_id) DO NOTHING`, [event.provider, event.eventId, event.type, event.objectId]);
    },
    /** Esedékes események lefoglalása 2 percre: egy eseményt egyszerre egy futás dolgoz fel, elhalt futás után újra sorra kerül. */
    async claimEvents(now: Date, limit = 20): Promise<StoredEvent[]> {
      return (await pool.query<StoredEvent>(
        `UPDATE billing_events SET attempts = attempts + 1, next_attempt_at = $1::timestamptz + interval '2 minutes' WHERE id IN (
           SELECT id FROM billing_events WHERE provider = 'stripe' AND processed_at IS NULL AND (next_attempt_at IS NULL OR next_attempt_at <= $1) ORDER BY received_at, id LIMIT $2 FOR UPDATE SKIP LOCKED)
         RETURNING id, type, object_id AS "objectId", attempts`, [now, limit])).rows;
    },
    async finishEvent(id: string, now: Date, errorCode: string | null): Promise<void> {
      await pool.query(`UPDATE billing_events SET processed_at = $2, error_code = $3, next_attempt_at = NULL WHERE id = $1`, [id, now, errorCode]);
    },
    async retryEvent(id: string, at: Date, errorCode: string): Promise<void> {
      await pool.query(`UPDATE billing_events SET next_attempt_at = $2, error_code = $3 WHERE id = $1`, [id, at, errorCode]);
    },

    /** Az élő Stripe-előfizetések, amelyeket `before` óta nem írtunk; a gazdátlan és a tiltott fióké mindig. */
    async subscriptionsToCheck(before: Date): Promise<{ externalId: string; orphan: boolean; banned: boolean; cancelAtPeriodEnd: boolean }[]> {
      return (await pool.query<{ externalId: string; orphan: boolean; banned: boolean; cancelAtPeriodEnd: boolean }>(
        `SELECT s.external_id AS "externalId", a.owner_account_id IS NULL AS orphan, p.banned_at IS NOT NULL AS banned, s.cancel_at_period_end AS "cancelAtPeriodEnd"
           FROM billing_subscriptions s JOIN billing_accounts a ON a.id = s.account_id LEFT JOIN player_accounts p ON p.id = a.owner_account_id
          WHERE s.provider = 'stripe' AND s.state = ANY($2::text[]) AND (s.updated_at < $1 OR a.owner_account_id IS NULL OR (p.banned_at IS NOT NULL AND NOT s.cancel_at_period_end))
          ORDER BY (a.owner_account_id IS NULL) DESC, s.updated_at LIMIT 500`, [before, [...LIVE_STATES]])).rows;
    },
    async liveExternalIdOf(ownerAccountId: string): Promise<{ externalId: string; accountId: string } | null> {
      return (await pool.query<{ externalId: string; accountId: string }>(
        `SELECT s.external_id AS "externalId", a.id AS "accountId" FROM billing_subscriptions s JOIN billing_accounts a ON a.id = s.account_id
          WHERE a.owner_account_id = $1 AND s.provider = 'stripe' AND s.state = ANY($2::text[])`, [ownerAccountId, [...LIVE_STATES]])).rows[0] ?? null;
    },
    /** F5: az élő Stripe-előfizetések a levelekhez; törölt és tiltott fiók nincs köztük. */
    async mailCandidates(): Promise<(MailSubject & { id: string; externalId: string; ownerId: string })[]> {
      return (await pool.query<MailSubject & { id: string; externalId: string; ownerId: string }>(
        `SELECT s.id, s.external_id AS "externalId", s.created_at AS "createdAt", p.id AS "ownerId", ${VIEW_SQL} FROM billing_subscriptions s JOIN billing_accounts a ON a.id = s.account_id
           JOIN player_accounts p ON p.id = a.owner_account_id AND p.banned_at IS NULL WHERE s.provider = 'stripe' AND s.state IN ('active', 'past_due') ORDER BY s.created_at`)).rows;
    },
    /** A levél lefoglalása: igaz, ha most kell küldeni. A sikertelen küldés 10 perc után újra foglalható, legfeljebb 8-szor. */
    async claimMail(subscriptionId: string, mail: DueMail, now: Date): Promise<boolean> {
      return (await pool.query(
        `INSERT INTO billing_mails (subscription_id, kind, period_key, claimed_at) VALUES ($1, $2, $3, $4)
         ON CONFLICT (subscription_id, kind, period_key) DO UPDATE SET attempts = billing_mails.attempts + 1, claimed_at = EXCLUDED.claimed_at
           WHERE billing_mails.sent_at IS NULL AND billing_mails.attempts < 8 AND billing_mails.claimed_at <= EXCLUDED.claimed_at - interval '10 minutes'`,
        [subscriptionId, mail.kind, mail.periodKey, now])).rowCount === 1;
    },
    async mailSent(subscriptionId: string, mail: DueMail, now: Date): Promise<void> {
      await pool.query(`UPDATE billing_mails SET sent_at = $4 WHERE subscription_id = $1 AND kind = $2 AND period_key = $3`, [subscriptionId, mail.kind, mail.periodKey, now]);
    },
    /** Visszavont lemondás után egy újabb lemondás megint visszaigazolást kap. */
    async forgetCancelMails(): Promise<void> {
      await pool.query(`DELETE FROM billing_mails m USING billing_subscriptions s WHERE s.id = m.subscription_id AND m.kind = 'cancelled' AND NOT s.cancel_at_period_end`);
    },

    /** Gazdátlan, fizetés nélküli számlázási adatok törlése. */
    dropUnusedOrphans: (): Promise<void> => transaction((client) => deleteUnusedAccounts(client, null)),

    /** A szülői fiók élő előfizetése; nincs, vagy a fiók tiltott → null. */
    async liveSubscriptionOf(ownerAccountId: string): Promise<SubscriptionView | null> {
      return (await pool.query<SubscriptionView>(
        `SELECT ${VIEW_SQL} FROM billing_subscriptions s JOIN billing_accounts a ON a.id = s.account_id
           JOIN player_accounts p ON p.id = a.owner_account_id AND p.banned_at IS NULL
          WHERE p.id = $1 AND s.state = ANY($2::text[])`, [ownerAccountId, [...LIVE_STATES]],
      )).rows[0] ?? null;
    },

    /** F1: a tanuló családi gyerek-e, és a (nem tiltott) szülője élő előfizetése. Nincs ilyen tanuló → null. */
    async accessOfLearner(learnerId: string): Promise<{ familyManaged: boolean; subscription: SubscriptionView | null } | null> {
      const row = (await pool.query<Partial<SubscriptionView> & { familyManaged: boolean }>(
        `SELECT l.family_managed AS "familyManaged", ${VIEW_SQL} FROM learners l
           LEFT JOIN family_children c ON c.learner_id = l.id LEFT JOIN families f ON f.id = c.family_id
           LEFT JOIN player_accounts p ON p.id = f.owner_account_id AND p.banned_at IS NULL
           LEFT JOIN billing_accounts a ON a.owner_account_id = p.id
           LEFT JOIN billing_subscriptions s ON s.account_id = a.id AND s.state = ANY($2::text[])
          WHERE l.id = $1`, [learnerId, [...LIVE_STATES]],
      )).rows[0];
      if (!row) return null;
      const { familyManaged, ...subscription } = row;
      return { familyManaged, subscription: subscription.product ? subscription as SubscriptionView : null };
    },
  };
}
export type BillingStore = ReturnType<typeof createBillingStore>;
