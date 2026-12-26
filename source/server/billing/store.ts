/**
 * Előfizetés F2 (docs/specs/2026-12-26-elofizetes-f2-adatmodell.md, 5. szerződés) — a számlázás adatbázis-műveletei. Az előfizetés sorát
 * csak a `saveSubscription` írja, a számlázási fiók zára alatt; a tiltott állapotváltás írás nélkül elutasított.
 */
import type { Pool, PoolClient } from "pg";
import {
  GRACE_DAYS, LIVE_STATES, addDays, canTransition,
  type BillingProvider, type SubscriptionProduct, type SubscriptionState, type SubscriptionView,
} from "@shared/billing";

export type BillingAddress = { name: string; country: string; postalCode: string; city: string; address: string };
export type SubscriptionInput = {
  accountId: string; provider: BillingProvider; externalId: string; product: SubscriptionProduct; state: SubscriptionState;
  periodStart: Date; periodEnd: Date; cancelAtPeriodEnd: boolean;
};
export type SaveResult = { ok: true } | { ok: false; code: "NO_ACCOUNT" | "ACCOUNT_MISMATCH" | "FORBIDDEN_TRANSITION" | "ALREADY_LIVE" };
const VIEW_SQL = `s.product, s.state, s.period_end AS "periodEnd", s.grace_until AS "graceUntil", s.cancel_at_period_end AS "cancelAtPeriodEnd"`;
type Row = { id: string; account_id: string; state: SubscriptionState; grace_until: Date | null };

export function createBillingStore(pool: Pick<Pool, "query" | "connect">) {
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
        `SELECT id, account_id, state, grace_until FROM billing_subscriptions WHERE provider = $1 AND external_id = $2`, [input.provider, input.externalId],
      )).rows[0];
      const current = await find();
      if (current && current.account_id !== input.accountId) return { ok: false, code: "ACCOUNT_MISMATCH" };
      // A türelmi idő az első sikertelen próbától számít: ismételt jelzés nem tolja ki.
      const graceUntil = input.state === "past_due" ? current?.grace_until ?? addDays(now, GRACE_DAYS) : null;
      const values = [input.product, input.state, input.periodStart, input.periodEnd, graceUntil, input.cancelAtPeriodEnd];
      if (current) {
        const same = current.state === input.state;
        if (!same && !canTransition(current.state, input.state)) return { ok: false, code: "FORBIDDEN_TRANSITION" };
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
