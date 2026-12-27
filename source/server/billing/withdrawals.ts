/**
 * Előfizetés F7 (docs/specs/2026-12-26-elofizetes-f7-elallas.md) — elállás és visszatérítés. A nyilatkozatot a `declare` rögzíti, szolgáltatói
 * hívás nélkül; minden további teendő (elismervény, leállítás, visszatérítés, emlékeztető) a `run`, nyilatkozatonként zár alatt, ismételhetően.
 * F12: egyszeri vásárlástól ugyanígy lehet elállni, amíg egyetlen egysége sincs felhasználva; ott nincs mit leállítani a szolgáltatónál.
 * Napló és adminértesítés: csak azonosító és hibakód.
 */
import type { Pool, PoolClient } from "pg";
import { addDays, fromProviderAmount, refundDeadline, toProviderAmount, withdrawalDeadline, type ProductCode, type PurchaseProduct } from "@shared/billing";
import { buildWithdrawalMail } from "./mails";
import { StripeError, type StripeClient, type StripeRefund } from "./stripe-client";
import type { BillingStore } from "./store";

const MINUTE_MS = 60_000, REMIND_AFTER_DAYS = 7, REMIND_EVERY_DAYS = 2;
/** A Stripe felől ezek nem csökkentik a visszatéríthető összeget. */
const DEAD = ["failed", "canceled"];

export type DeclareResult = { ok: true; id: string } | { ok: false; code: "NO_SUBSCRIPTION" | "WITHDRAWAL_EXPIRED" };
export type DeclarePurchaseResult = { ok: true; id: string } | { ok: false; code: "NO_PURCHASE" | "PURCHASE_USED" | "WITHDRAWAL_EXPIRED" };
export type ApproveResult = "ok" | "NOT_FOUND" | "ALREADY";
export type WithdrawalStatus = { receivedAt: Date; refundBy: Date; refundedAt: Date | null; stopped: boolean };
/** A szülőnek: amitől még elállhat (`withdrawUntil`), amiből már kért (`used`), illetve a friss elállás. */
export type PurchaseView = { id: string; product: PurchaseProduct; paidAt: Date; withdrawUntil: Date | null; used: boolean; withdrawal: { receivedAt: Date; refundBy: Date; refundedAt: Date | null } | null };
export type AdminWithdrawal = { id: string; name: string; product: ProductCode; receivedAt: Date; refundBy: Date; stoppedAt: Date | null; approvedAt: Date | null; failedAt: Date | null; refundedAt: Date | null; amountHuf: number; externalId: string };
type Withdrawal = {
  id: string; subscriptionId: string | null; orderId: string | null; externalId: string; ownerId: string | null; product: ProductCode; name: string; receivedAt: Date; ackSentAt: Date | null; stoppedAt: Date | null;
  approvedAt: Date | null; approvedBy: string | null; failedAt: Date | null; refundedAt: Date | null; refundMailAt: Date | null; attempts: number; nextRunAt: Date | null;
};
const ROW_SQL = `SELECT w.id, w.subscription_id AS "subscriptionId", w.order_id AS "orderId", a.owner_account_id AS "ownerId", coalesce(s.product, o.product) AS product,
  coalesce(s.external_id, (SELECT p.external_id FROM billing_payments p WHERE p.order_id = o.id LIMIT 1)) AS "externalId", w.name, w.received_at AS "receivedAt",
  w.ack_sent_at AS "ackSentAt", w.stopped_at AS "stoppedAt", w.approved_at AS "approvedAt", w.approved_by AS "approvedBy", w.failed_at AS "failedAt", w.refunded_at AS "refundedAt",
  w.refund_mail_at AS "refundMailAt", w.attempts, w.next_run_at AS "nextRunAt"
  FROM billing_withdrawals w LEFT JOIN billing_subscriptions s ON s.id = w.subscription_id LEFT JOIN billing_orders o ON o.id = w.order_id
  JOIN billing_accounts a ON a.id = coalesce(s.account_id, o.account_id)`;

export function createWithdrawalStore(pool: Pick<Pool, "query" | "connect">) {
  return {
    /** Az elállás határideje az élő előfizetésre; nincs mitől elállni, vagy már elállt → null. */
    async deadlineOf(ownerAccountId: string): Promise<Date | null> {
      const { rows } = await pool.query<{ createdAt: Date }>(
        `SELECT s.created_at AS "createdAt" FROM billing_subscriptions s JOIN billing_accounts a ON a.id = s.account_id
          WHERE a.owner_account_id = $1 AND s.state IN ('active', 'past_due') AND NOT EXISTS (SELECT 1 FROM billing_withdrawals w WHERE w.subscription_id = s.id)`, [ownerAccountId]);
      return rows[0] ? withdrawalDeadline(rows[0].createdAt) : null;
    },

    /** A nyilatkozat rögzítése; ismételt beküldés (akár a leállítás után) a meglévőt adja. */
    async declare(ownerAccountId: string, name: string, now: Date): Promise<DeclareResult> {
      const client: PoolClient = await pool.connect();
      try {
        await client.query("BEGIN");
        const latest = (await client.query<{ id: string; createdAt: Date; live: boolean; withdrawalId: string | null; receivedAt: Date | null }>(
          `SELECT s.id, s.created_at AS "createdAt", s.state IN ('active', 'past_due') AS live, w.id AS "withdrawalId", w.received_at AS "receivedAt"
             FROM billing_accounts a JOIN billing_subscriptions s ON s.account_id = a.id LEFT JOIN billing_withdrawals w ON w.subscription_id = s.id
            WHERE a.owner_account_id = $1 AND (s.state IN ('active', 'past_due') OR w.id IS NOT NULL) ORDER BY live DESC, w.received_at DESC NULLS LAST LIMIT 1 FOR UPDATE OF a`, [ownerAccountId])).rows[0];
        let result: DeclareResult;
        if (latest?.withdrawalId) result = latest.live || now < addDays(latest.receivedAt!, 1) ? { ok: true, id: latest.withdrawalId } : { ok: false, code: "NO_SUBSCRIPTION" };
        else if (!latest) result = { ok: false, code: "NO_SUBSCRIPTION" };
        else if (now >= withdrawalDeadline(latest.createdAt)) result = { ok: false, code: "WITHDRAWAL_EXPIRED" };
        else {
          // Párhuzamos beküldésnél a várakozó a zár előtti képet látja: az ütközés a meglévő sort adja vissza.
          result = { ok: true, id: (await client.query<{ id: string }>(
            `INSERT INTO billing_withdrawals (subscription_id, name, received_at, next_run_at) VALUES ($1, $2, $3, $3)
             ON CONFLICT (subscription_id) DO UPDATE SET subscription_id = EXCLUDED.subscription_id RETURNING id`, [latest.id, name, now])).rows[0]!.id };
        }
        await client.query("COMMIT");
        return result;
      } catch (error) {
        await client.query("ROLLBACK").catch(() => undefined);
        throw error;
      } finally { client.release(); }
    },

    /** F12: elállás egy egyszeri vásárlástól. A kérés beküldésével azonos (családi) zár alatt: vagy az egyik, vagy a másik érvényesül. */
    async declarePurchase(ownerAccountId: string, orderId: string, name: string, now: Date): Promise<DeclarePurchaseResult> {
      const client: PoolClient = await pool.connect();
      try {
        await client.query("BEGIN");
        await client.query(`SELECT id FROM families WHERE owner_account_id = $1 FOR UPDATE`, [ownerAccountId]);
        const order = (await client.query<{ paidAt: Date; closed: boolean; used: boolean; withdrawalId: string | null }>(
          `SELECT p.paid_at AS "paidAt", o.disputed_at IS NOT NULL AS closed, w.id AS "withdrawalId", EXISTS (SELECT 1 FROM own_material_credits c WHERE c.order_id = o.id AND c.request_id IS NOT NULL) AS used
             FROM billing_orders o JOIN billing_accounts a ON a.id = o.account_id JOIN billing_payments p ON p.order_id = o.id LEFT JOIN billing_withdrawals w ON w.order_id = o.id
            WHERE a.owner_account_id = $1 AND o.id = $2 AND o.status = 'paid' FOR UPDATE OF o`, [ownerAccountId, orderId])).rows[0];
        let result: DeclarePurchaseResult;
        if (order?.withdrawalId) result = { ok: true, id: order.withdrawalId };
        else if (!order || order.closed) result = { ok: false, code: "NO_PURCHASE" };
        else if (now >= withdrawalDeadline(order.paidAt)) result = { ok: false, code: "WITHDRAWAL_EXPIRED" };
        else if (order.used) result = { ok: false, code: "PURCHASE_USED" };
        else result = { ok: true, id: (await client.query<{ id: string }>(
          `INSERT INTO billing_withdrawals (order_id, name, received_at, next_run_at) VALUES ($1, $2, $3, $3) ON CONFLICT (order_id) DO UPDATE SET order_id = EXCLUDED.order_id RETURNING id`, [orderId, name, now])).rows[0]!.id };
        await client.query("COMMIT");
        return result;
      } catch (error) {
        await client.query("ROLLBACK").catch(() => undefined);
        throw error;
      } finally { client.release(); }
    },

    /** F12: a szülő egyszeri vásárlásai, amíg elállhat tőlük, illetve az elállás visszatérítése után 30 napig. */
    async purchasesOf(ownerAccountId: string, now: Date): Promise<PurchaseView[]> {
      const { rows } = await pool.query<{ id: string; product: PurchaseProduct; paidAt: Date; used: boolean; closed: boolean; receivedAt: Date | null; refundedAt: Date | null }>(
        `SELECT o.id, o.product, p.paid_at AS "paidAt", o.disputed_at IS NOT NULL AS closed, w.received_at AS "receivedAt", w.refunded_at AS "refundedAt",
            EXISTS (SELECT 1 FROM own_material_credits c WHERE c.order_id = o.id AND c.request_id IS NOT NULL) AS used
           FROM billing_orders o JOIN billing_accounts a ON a.id = o.account_id JOIN billing_payments p ON p.order_id = o.id LEFT JOIN billing_withdrawals w ON w.order_id = o.id
          WHERE a.owner_account_id = $1 AND o.status = 'paid' AND (w.id IS NOT NULL AND (w.refunded_at IS NULL OR w.refunded_at > $2) OR w.id IS NULL AND p.paid_at > $2) ORDER BY p.paid_at DESC, o.id LIMIT 50`, [ownerAccountId, addDays(now, -30)]);
      return rows.map(({ id, product, paidAt, used, closed, receivedAt, refundedAt }) => {
        const deadline = withdrawalDeadline(paidAt);
        return { id, product, paidAt, used, withdrawUntil: !receivedAt && !closed && now < deadline ? deadline : null, withdrawal: receivedAt && { receivedAt, refundBy: refundDeadline(receivedAt), refundedAt } };
      }).filter((p) => p.withdrawUntil || p.withdrawal);
    },

    /** A szülőnek: a legutóbbi nyilatkozat az előfizetéstől, amíg nincs visszatérítve, és utána 30 napig. */
    async statusOf(ownerAccountId: string, now: Date): Promise<WithdrawalStatus | null> {
      const row = (await pool.query<Withdrawal>(`${ROW_SQL} WHERE a.owner_account_id = $1 AND w.subscription_id IS NOT NULL AND (w.refunded_at IS NULL OR w.refunded_at > $2) ORDER BY w.received_at DESC LIMIT 1`, [ownerAccountId, addDays(now, -30)])).rows[0];
      return row ? { receivedAt: row.receivedAt, refundBy: refundDeadline(row.receivedAt), refundedAt: row.refundedAt, stopped: row.stoppedAt !== null } : null;
    },

    /** Az adminnak: a nyitottak elöl, a legrégebbi legfelül. */
    async list(): Promise<AdminWithdrawal[]> {
      const { rows } = await pool.query<Withdrawal & { amountHuf: number }>(
        `SELECT r.*, (SELECT coalesce(sum(p.amount_huf), 0)::int FROM billing_payments p WHERE p.subscription_id = r."subscriptionId" OR p.order_id = r."orderId") AS "amountHuf" FROM (${ROW_SQL}) r
          ORDER BY (r."refundedAt" IS NULL) DESC, CASE WHEN r."refundedAt" IS NULL THEN r."receivedAt" END, r."receivedAt" DESC LIMIT 200`);
      return rows.map(({ id, name, product, receivedAt, stoppedAt, approvedAt, failedAt, refundedAt, amountHuf, externalId }) =>
        ({ id, name, product, receivedAt, refundBy: refundDeadline(receivedAt), stoppedAt, approvedAt, failedAt, refundedAt, amountHuf, externalId }));
    },

    /** Egyetlen feltételes írás: párhuzamos jóváhagyásból egy érvényesül. Meghiúsult visszatérítés újra jóváhagyható. */
    async approve(id: string, adminId: string, now: Date): Promise<ApproveResult> {
      const { rowCount } = await pool.query(
        `UPDATE billing_withdrawals SET approved_at = $3, approved_by = $2, failed_at = NULL, attempts = 0, next_run_at = $3
          WHERE id = $1 AND refunded_at IS NULL AND (approved_at IS NULL OR failed_at IS NOT NULL)`, [id, adminId, now]);
      if (rowCount) return "ok";
      return (await pool.query(`SELECT 1 FROM billing_withdrawals WHERE id = $1`, [id])).rows.length ? "ALREADY" : "NOT_FOUND";
    },

    async get(id: string): Promise<Withdrawal | null> { return (await pool.query<Withdrawal>(`${ROW_SQL} WHERE w.id = $1`, [id])).rows[0] ?? null; },
    async due(now: Date): Promise<string[]> {
      return (await pool.query<{ id: string }>(`SELECT id FROM billing_withdrawals WHERE next_run_at <= $1 ORDER BY next_run_at LIMIT 50`, [now])).rows.map((r) => r.id);
    },
    async mark(id: string, column: "ack_sent_at" | "stopped_at" | "refund_mail_at", now: Date): Promise<void> {
      await pool.query(`UPDATE billing_withdrawals SET ${column} = $2 WHERE id = $1`, [id, now]);
    },
    /** A visszatérítés lezárása és a sztornósorok (F6) egy utasításban. */
    async markRefunded(id: string, now: Date): Promise<void> {
      await pool.query(
        `WITH done AS (UPDATE billing_withdrawals SET refunded_at = $2 WHERE id = $1 RETURNING subscription_id, order_id)
         INSERT INTO billing_documents (payment_id, kind, amount_huf, buyer, product, period_start, period_end)
         SELECT i.payment_id, 'storno', i.amount_huf, i.buyer, i.product, i.period_start, i.period_end FROM done JOIN billing_payments p ON p.subscription_id = done.subscription_id OR p.order_id = done.order_id
           JOIN billing_documents i ON i.payment_id = p.id AND i.kind = 'invoice' ON CONFLICT (payment_id, kind) DO NOTHING`, [id, now]);
    },
    async markFailed(id: string, now: Date): Promise<void> {
      await pool.query(`UPDATE billing_withdrawals SET failed_at = $2, refunded_at = NULL, refund_mail_at = NULL WHERE id = $1`, [id, now]);
    },
    /** `previous`: a futás elején olvasott ütemezés; ha közben más (jóváhagyás, esemény) előrehozta, az övé marad. */
    async reschedule(id: string, previous: Date, next: Date | null, attempts: number): Promise<void> {
      await pool.query(`UPDATE billing_withdrawals SET next_run_at = $3, attempts = $4 WHERE id = $1 AND next_run_at = $2`, [id, previous, next, attempts]);
    },
    async paymentsOf(w: Pick<Withdrawal, "subscriptionId" | "orderId">): Promise<{ id: string; externalId: string; amountHuf: number }[]> {
      return (await pool.query<{ id: string; externalId: string; amountHuf: number }>(
        `SELECT id, external_id AS "externalId", amount_huf AS "amountHuf" FROM billing_payments WHERE subscription_id = $1 OR order_id = $2 ORDER BY paid_at`, [w.subscriptionId, w.orderId])).rows;
    },
    /** A visszatérítés állapotának átvezetése; igaz, ha most vált sikertelenné. */
    async saveRefund(input: { withdrawalId: string; paymentId: string; externalId: string; amountHuf: number; status: string; approvedBy: string | null }): Promise<boolean> {
      const before = (await pool.query<{ status: string }>(`SELECT status FROM billing_refunds WHERE provider = 'stripe' AND external_id = $1`, [input.externalId])).rows[0]?.status;
      await pool.query(
        `INSERT INTO billing_refunds (withdrawal_id, payment_id, provider, external_id, amount_huf, status, approved_by) VALUES ($1, $2, 'stripe', $3, $4, $5, $6)
         ON CONFLICT (provider, external_id) DO UPDATE SET status = EXCLUDED.status, updated_at = now() WHERE billing_refunds.status <> EXCLUDED.status`,
        [input.withdrawalId, input.paymentId, input.externalId, input.amountHuf, input.status, input.approvedBy]);
      return DEAD.includes(input.status) && !DEAD.includes(before ?? "");
    },
    /** Szolgáltatói jelzés egy visszatérítésről: a nyilatkozat újra sorra kerül. Ismeretlen visszatérítés → null. */
    async wakeByRefund(refundExternalId: string, now: Date): Promise<string | null> {
      return (await pool.query<{ id: string }>(
        `UPDATE billing_withdrawals SET next_run_at = $2 WHERE id = (SELECT withdrawal_id FROM billing_refunds WHERE provider = 'stripe' AND external_id = $1) RETURNING id`, [refundExternalId, now])).rows[0]?.id ?? null;
    },
  };
}
export type WithdrawalStore = ReturnType<typeof createWithdrawalStore>;

/** A visszatérítés nem folytatható magától: az admin dönt. */
class RefundStopped extends Error { constructor(readonly code: string) { super(code); this.name = "RefundStopped"; } }

export function createWithdrawalRunner(deps: {
  store: WithdrawalStore; locks: Pick<BillingStore, "withLock">; stripe: StripeClient; baseUrl: () => string;
  /** Az előfizetés azonnali leállítása a szolgáltatónál, az állapot és az utolsó fizetés átvezetése. */
  stop: (externalId: string, now: Date) => Promise<void>;
  mail: (ownerId: string, mail: { subject: string; html: string; text: string }, idempotencyKey: string) => Promise<void>;
  notify: (subject: string, detail: string) => void; log: (message: string) => void;
}) {
  const { store, stripe } = deps;
  const code = (error: unknown): string => (error instanceof StripeError || error instanceof RefundStopped ? error.message : error instanceof Error ? error.name : "hiba");

  /** A befizetések teljes visszatérítése; igaz, ha minden pénz visszament, hamis, ha a szolgáltató még dolgozik rajta. */
  async function refund(w: Withdrawal): Promise<boolean> {
    const payments = await store.paymentsOf(w);
    if (!payments.length) throw new RefundStopped("NO_PAYMENT");
    let done = true;
    for (const payment of payments) {
      // Az egyszeri vásárlás fizetése maga a Stripe fizetési azonosítója; az előfizetésé számla, amelyhez több fizetés is tartozhat.
      const parts = w.orderId ? [{ amount_paid: toProviderAmount("stripe", payment.amountHuf), payment: { payment_intent: payment.externalId } }] : await stripe.invoicePayments(payment.externalId);
      if (!parts.length) throw new RefundStopped("NO_PAYMENT");
      for (const part of parts) {
        const intent = part.payment.payment_intent;
        if (!intent || !part.amount_paid) throw new RefundStopped("NO_PAYMENT_INTENT");
        const save = (r: StripeRefund, approvedBy: string | null) => {
          let amountHuf: number;
          try { amountHuf = fromProviderAmount("stripe", r.amount); } catch { throw new RefundStopped("BAD_AMOUNT"); }
          return store.saveRefund({ withdrawalId: w.id, paymentId: payment.id, externalId: r.id, amountHuf, status: r.status ?? "pending", approvedBy });
        };
        const known = await stripe.refundsOf(intent);
        let newlyFailed = false;
        for (const r of known) newlyFailed = await save(r, null) || newlyFailed;
        if (newlyFailed) throw new RefundStopped("REFUND_FAILED");
        const valid = known.filter((r) => !DEAD.includes(r.status ?? ""));
        const left = part.amount_paid - valid.reduce((sum, r) => sum + r.amount, 0);
        if (left > 0) {
          const made = await stripe.createRefund({ payment_intent: intent, amount: left, reason: "requested_by_customer", metadata: { withdrawal_id: w.id } }, `refund-${w.id}-${intent}-${known.length}`);
          if (await save(made, w.approvedBy)) throw new RefundStopped("REFUND_FAILED");
          valid.push(made);
        }
        done &&= valid.every((r) => r.status === "succeeded");
      }
    }
    return done;
  }

  async function step(w: Withdrawal, now: Date): Promise<{ next: Date | null; failed: boolean }> {
    let failed = false, pending = false;
    const attempt = async (what: string, work: () => Promise<void>): Promise<void> => {
      try { await work(); } catch (error) { failed = true; deps.log(`[BILLING] elállás ${w.id}, ${what}: ${code(error)}`); }
    };
    if (!w.ackSentAt && w.ownerId) await attempt("elismervény", async () => {
      await deps.mail(w.ownerId!, buildWithdrawalMail("received", w, deps.baseUrl()), `withdrawal-${w.id}-received`);
      await store.mark(w.id, "ack_sent_at", now);
    });
    if (!w.stoppedAt) await attempt("leállítás", async () => {
      if (w.subscriptionId) await deps.stop(w.externalId, now);
      await store.mark(w.id, "stopped_at", w.stoppedAt = now);
    });
    // Visszatérített nyilatkozat is ide jut, ha a szolgáltató utólag jelez (a bank visszaküldte a pénzt).
    if (w.approvedAt && w.stoppedAt && !w.failedAt) await attempt("visszatérítés", async () => {
      try {
        if (!await refund(w)) { pending = true; return; }
        if (!w.refundedAt) await store.markRefunded(w.id, w.refundedAt = now);
      } catch (error) {
        const final = error instanceof RefundStopped || (error instanceof StripeError && error.status >= 400 && error.status < 500 && error.status !== 429);
        if (!final) throw error;
        Object.assign(w, { failedAt: now, refundedAt: null, refundMailAt: null });
        await store.markFailed(w.id, now);
        deps.notify("Nem sikerült a visszatérítés", `Elállás: ${w.id}, a Stripe-ban: ${w.externalId}, ok: ${code(error)}. Rendezd a Stripe felületén, vagy hagyd jóvá újra! Határidő: ${refundDeadline(w.receivedAt).toISOString().slice(0, 10)}`);
      }
    });
    if (w.refundedAt && !w.refundMailAt && w.ownerId) await attempt("értesítés", async () => {
      await deps.mail(w.ownerId!, buildWithdrawalMail("refunded", w, deps.baseUrl()), `withdrawal-${w.id}-refunded`);
      await store.mark(w.id, "refund_mail_at", now);
    });
    if (failed) return { next: new Date(now.getTime() + Math.min(2 ** (w.attempts + 1), 360) * MINUTE_MS), failed };
    if (pending) return { next: new Date(now.getTime() + 60 * MINUTE_MS), failed };
    if (w.refundedAt) return { next: null, failed };
    const remindAt = w.failedAt ? addDays(w.failedAt, REMIND_EVERY_DAYS) : addDays(w.receivedAt, REMIND_AFTER_DAYS);
    if (now < remindAt) return { next: remindAt, failed };
    deps.notify("Visszatérítés vár jóváhagyásra", `Elállás: ${w.id}. A pénzt eddig vissza kell adni: ${refundDeadline(w.receivedAt).toISOString().slice(0, 10)}`);
    return { next: addDays(now, REMIND_EVERY_DAYS), failed };
  }

  const run = (id: string, now: Date = new Date()): Promise<void> => deps.locks.withLock("withdrawal", id, async () => {
    const w = await store.get(id);
    if (!w?.nextRunAt || w.nextRunAt > now) return;
    const previous = w.nextRunAt, { next, failed } = await step(w, now), attempts = failed ? w.attempts + 1 : 0;
    if (attempts === 5) deps.notify("Elakadt egy elállás", `Elállás: ${w.id}. Az elismervény, a leállítás vagy a visszatérítés ötödszörre sem sikerült; tovább próbálom.`);
    await store.reschedule(w.id, previous, next, attempts);
  });

  return {
    run,
    async runDue(now: Date = new Date()): Promise<void> {
      for (const id of await store.due(now)) {
        try { await run(id, now); } catch (error) { deps.log(`[BILLING] elállás ${id}: ${code(error)}`); }
      }
    },
    /** `refund.updated` / `refund.failed`; hamis, ha a visszatérítés nem nálunk indult. */
    async onRefundEvent(refundId: string, now: Date): Promise<boolean> {
      const id = await store.wakeByRefund(refundId, now);
      if (id) await run(id, now);
      return id !== null;
    },
  };
}
