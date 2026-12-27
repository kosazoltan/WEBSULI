/**
 * Előfizetés F8 (docs/specs/2026-12-27-elofizetes-f8-sajat-tananyag.md) — a saját tananyag kérései, lapjai és a havi keret. A szülő minden
 * írása a családja sorzára alatt fut. Az egyenleg nem számláló: egy egység egy sor, és legfeljebb egy kérés tartozhat hozzá.
 */
import type { Pool, PoolClient } from "pg";
import { addDays, isSubscriptionProduct, PRODUCTS, type PurchaseProduct } from "@shared/billing";
import { addMonths, OWN_MATERIAL_FILE_DAYS, OWN_MATERIAL_MAX_FILES, OWN_MATERIAL_RETURN_DAYS, PURCHASE_MONTHS, vipMonths, type OwnMaterialsState, type OwnMaterialStatus, type OwnMaterialView } from "@shared/own-materials";

export type DraftInput = { grade: number; subject: string; topic: string; note: string };
export type AdminRequest = {
  id: string; grade: number; subject: string; topic: string; note: string; status: OwnMaterialStatus; submittedAt: Date; closedAt: Date | null; rejectReason: string | null;
  /** A lapok azonosítója és fajtája; a bájtok külön kérésre. */
  files: { id: string; mime: string }[]; materialId: string | null;
  /** Kész, megnézhető lecke; `failed`: a legutóbbi gyártás megállt. */
  ready: boolean; failed: boolean; phase: string | null; error: string | null;
  /** A keretet adó előfizetéstől a szülő közben elállt. */
  withdrawn: boolean;
};
export type SourceFile = { id: string; mime: string; bytes: Buffer };
type Queryable = Pick<PoolClient, "query">;

const REQUEST_SQL = `r.id, r.grade, r.subject, r.topic, r.note, r.status, r.submitted_at AS "submittedAt", r.closed_at AS "closedAt", r.reject_reason AS "rejectReason"`;
/** Elállással megszűnt (vagy épp megszűnő) előfizetés egysége nem használható. */
const WITHDRAWN = `EXISTS (SELECT 1 FROM billing_subscriptions s WHERE s.id = c.subscription_id AND (s.state = 'revoked' OR EXISTS (SELECT 1 FROM billing_withdrawals w WHERE w.subscription_id = s.id)))`;
/** A gyártás megállt: hibával, vagy két perc után sincs nyoma (a szerver közben leállt). */
export const RUN_FAILED = `coalesce(run.phase = 'error', r.run_started_at < now() - interval '2 minutes')`;
/** F12: elállt vagy a bankjánál vitatott vásárlás egysége sem használható. */
const PURCHASE_CLOSED = `EXISTS (SELECT 1 FROM billing_orders o WHERE o.id = c.order_id AND (o.disputed_at IS NOT NULL OR EXISTS (SELECT 1 FROM billing_withdrawals w WHERE w.order_id = o.id)))`;
const USABLE = `c.request_id IS NULL AND NOT ${WITHDRAWN} AND NOT ${PURCHASE_CLOSED}`;

/** A család saját anyagai és a belőlük készült minden adat; a családot a hívó törli utána. A tudástérkép a feltöltött lapok szövegét őrzi, ezért megy vele. */
export async function deleteOwnMaterialsOf(client: Queryable, familyId: string): Promise<void> {
  const ids = (await client.query<{ id: string }>(`SELECT id FROM html_files WHERE family_id = $1 FOR UPDATE`, [familyId])).rows.map((r) => r.id);
  if (!ids.length) return;
  const maps = (await client.query<{ id: string }>(
    `SELECT map_id AS id FROM lessons WHERE html_file_id = ANY($1::text[]) UNION SELECT map_id FROM studio_jobs WHERE output->>'targetHtmlFileId' = ANY($1::text[]) AND map_id IS NOT NULL`, [ids])).rows.map((r) => r.id);
  // A kérdések forrásmutatója különben kiürülne, és a kérdés forrás nélküliként a közös bankba kerülne.
  await client.query(`DELETE FROM game_quiz_items WHERE source_material_id = ANY($1::text[])`, [ids]);
  for (const [table, column] of [["email_logs", "html_file_id"], ["material_stats", "material_id"], ["material_tags", "material_id"], ["material_likes", "material_id"],
    ["material_ratings", "material_id"], ["material_comments", "material_id"], ["material_views", "material_id"]] as const) {
    await client.query(`DELETE FROM ${table} WHERE ${column} = ANY($1::text[])`, [ids]);
  }
  await client.query(`DELETE FROM html_files WHERE id = ANY($1::text[])`, [ids]);
  await client.query(`DELETE FROM knowledge_maps m WHERE m.id = ANY($1::text[]) AND NOT EXISTS (SELECT 1 FROM lessons l WHERE l.map_id = m.id)`, [maps]);
}

export function createOwnMaterialStore(pool: Pick<Pool, "query" | "connect">) {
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
  const lockFamily = async (client: Queryable, ownerId: string): Promise<string | null> =>
    (await client.query<{ id: string }>(`SELECT id FROM families WHERE owner_account_id = $1 FOR UPDATE`, [ownerId])).rows[0]?.id ?? null;
  /** Az elutasított kérés egysége visszajár, és még legalább 30 napig használható. */
  const returnCredit = (client: Queryable, requestId: string, now: Date) =>
    client.query(`UPDATE own_material_credits SET request_id = NULL, expires_at = greatest(expires_at, $2) WHERE request_id = $1`, [requestId, addDays(now, OWN_MATERIAL_RETURN_DAYS)]);

  return {
    /**
     * A kifizetett VIP hónapok egységei; `ownerId` nélkül minden családé (óránként). A megújulás napján az előfizetés már aktív, de a terhelés
     * még folyhat: egység csak az időszakhoz tartozó befizetés után jár.
     */
    async grantVip(now: Date, ownerId: string | null = null): Promise<number> {
      const { rows } = await pool.query<{ id: string; product: string; familyId: string; start: Date; end: Date }>(
        `SELECT s.id, s.product, f.id AS "familyId", s.period_start AS start, s.period_end AS "end" FROM billing_subscriptions s
           JOIN billing_accounts a ON a.id = s.account_id JOIN families f ON f.owner_account_id = a.owner_account_id
          WHERE s.state = 'active' AND s.period_end > $1 AND ($2::text IS NULL OR a.owner_account_id = $2)
            AND NOT EXISTS (SELECT 1 FROM billing_withdrawals w WHERE w.subscription_id = s.id)
            AND EXISTS (SELECT 1 FROM billing_payments p WHERE p.subscription_id = s.id AND p.paid_at >= s.period_start - interval '1 day')`, [now, ownerId]);
      let granted = 0;
      for (const s of rows) {
        if (!isSubscriptionProduct(s.product) || PRODUCTS[s.product].tier !== "vip") continue;
        for (const month of vipMonths(s, now)) {
          granted += (await pool.query(
            `INSERT INTO own_material_credits (family_id, source, reference, subscription_id, expires_at) VALUES ($1, 'vip', $2, $3, $4) ON CONFLICT (source, reference) DO NOTHING`,
            [s.familyId, `${s.id}:${month.start.toISOString().slice(0, 10)}`, s.id, month.expiresAt])).rowCount ?? 0;
        }
      }
      return granted;
    },

    /** F12: a megvett egységek a szülő családjának, 12 hónapra; ismételve nem ad többet. Nincs már családi fiók → hamis. */
    async grantPurchase(order: { id: string; accountId: string; product: PurchaseProduct }, paidAt: Date): Promise<boolean> {
      const family = (await pool.query<{ id: string }>(`SELECT f.id FROM families f JOIN billing_accounts a ON a.owner_account_id = f.owner_account_id WHERE a.id = $1`, [order.accountId])).rows[0];
      if (!family) return false;
      await pool.query(
        `INSERT INTO own_material_credits (family_id, source, reference, order_id, expires_at) SELECT $1, 'purchase', $2::text || ':' || n, $2::text, $3 FROM generate_series(1, $4::int) n ON CONFLICT (source, reference) DO NOTHING`,
        [family.id, order.id, addMonths(paidAt, PURCHASE_MONTHS), PRODUCTS[order.product].materials]);
      return true;
    },

    async stateOf(ownerId: string, now: Date): Promise<OwnMaterialsState | null> {
      const family = (await pool.query<{ id: string }>(`SELECT id FROM families WHERE owner_account_id = $1`, [ownerId])).rows[0];
      if (!family) return null;
      const [credits, requests] = await Promise.all([
        pool.query<{ expiresAt: string }>(`SELECT c.expires_at AS "expiresAt" FROM own_material_credits c WHERE c.family_id = $1 AND ${USABLE} AND c.expires_at > $2 ORDER BY c.expires_at`, [family.id, now]),
        pool.query<OwnMaterialView>(`SELECT ${REQUEST_SQL}, CASE WHEN r.status = 'done' THEN r.html_file_id END AS "materialId" FROM own_material_requests r WHERE r.family_id = $1 AND r.status <> 'draft' ORDER BY r.submitted_at DESC, r.id`, [family.id]),
      ]);
      return { credits: credits.rows, requests: requests.rows };
    },

    /** Új piszkozat; a család előző piszkozata a lapjaival együtt törlődik. Felhasználható egység nélkül nem indul feltöltés. */
    createDraft: (ownerId: string, input: DraftInput, now: Date): Promise<{ ok: true; id: string } | { ok: false; code: "NO_FAMILY" | "NO_CREDIT" }> => transaction(async (client) => {
      const familyId = await lockFamily(client, ownerId);
      if (!familyId) return { ok: false, code: "NO_FAMILY" };
      if (!(await client.query(`SELECT 1 FROM own_material_credits c WHERE c.family_id = $1 AND ${USABLE} AND c.expires_at > $2`, [familyId, now])).rows.length) return { ok: false, code: "NO_CREDIT" };
      await client.query(`DELETE FROM own_material_requests WHERE family_id = $1 AND status = 'draft'`, [familyId]);
      const { rows } = await client.query<{ id: string }>(
        `INSERT INTO own_material_requests (family_id, grade, subject, topic, note, created_at) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`, [familyId, input.grade, input.subject, input.topic, input.note, now]);
      return { ok: true, id: rows[0]!.id };
    }),

    addFile: (ownerId: string, requestId: string, file: { mime: string; bytes: Buffer }): Promise<"ok" | "NOT_FOUND" | "TOO_MANY"> => transaction(async (client) => {
      const familyId = await lockFamily(client, ownerId);
      const { rows } = await client.query<{ files: number }>(
        `SELECT (SELECT count(*)::int FROM own_material_files f WHERE f.request_id = r.id) AS files FROM own_material_requests r WHERE r.id = $1 AND r.family_id = $2 AND r.status = 'draft'`, [requestId, familyId]);
      if (!rows[0]) return "NOT_FOUND";
      if (rows[0].files >= OWN_MATERIAL_MAX_FILES) return "TOO_MANY";
      await client.query(`INSERT INTO own_material_files (request_id, position, mime, bytes) VALUES ($1, $2, $3, $4)`, [requestId, rows[0].files + 1, file.mime, file.bytes]);
      return "ok";
    }),

    /** Beküldés: pontosan egy egység fogy, a leghamarabb lejáró. Az ismételt beküldés sikeres, és nem fogyaszt még egyet. */
    submit: (ownerId: string, requestId: string, now: Date): Promise<{ ok: true; fresh: boolean } | { ok: false; code: "NOT_FOUND" | "NO_FILES" | "NO_CREDIT" }> => transaction(async (client) => {
      const familyId = await lockFamily(client, ownerId);
      const request = (await client.query<{ status: string; files: number }>(
        `SELECT r.status, (SELECT count(*)::int FROM own_material_files f WHERE f.request_id = r.id) AS files FROM own_material_requests r WHERE r.id = $1 AND r.family_id = $2`, [requestId, familyId])).rows[0];
      if (!request) return { ok: false, code: "NOT_FOUND" };
      if (request.status !== "draft") return { ok: true, fresh: false };
      if (!request.files) return { ok: false, code: "NO_FILES" };
      const { rowCount } = await client.query(
        `UPDATE own_material_credits SET request_id = $1 WHERE id = (SELECT c.id FROM own_material_credits c WHERE c.family_id = $2 AND ${USABLE} AND c.expires_at > $3 ORDER BY c.expires_at, c.id LIMIT 1)`, [requestId, familyId, now]);
      if (!rowCount) return { ok: false, code: "NO_CREDIT" };
      await client.query(`UPDATE own_material_requests SET status = 'waiting', submitted_at = $2 WHERE id = $1`, [requestId, now]);
      return { ok: true, fresh: true };
    }),

    /** Visszavonás, amíg a gyártás nem indult el: a kérés a lapjaival együtt törlődik, az egység az eredeti lejáratával visszajár. */
    withdraw: (ownerId: string, requestId: string): Promise<boolean> => transaction(async (client) => {
      const familyId = await lockFamily(client, ownerId);
      return (await client.query(`DELETE FROM own_material_requests WHERE id = $1 AND family_id = $2 AND status = 'waiting'`, [requestId, familyId])).rowCount === 1;
    }),

    /** A gyerek (nem tiltott) családjának átadott leckéi, a legfrissebb elöl. */
    async lessonsOfLearner(learnerId: string): Promise<{ id: string; title: string; subject: string; grade: number }[]> {
      return (await pool.query<{ id: string; title: string; subject: string; grade: number }>(
        `SELECT h.id, h.title, r.subject, r.grade FROM family_children c JOIN families f ON f.id = c.family_id JOIN player_accounts p ON p.id = f.owner_account_id AND p.banned_at IS NULL
           JOIN own_material_requests r ON r.family_id = f.id AND r.status = 'done' JOIN html_files h ON h.id = r.html_file_id WHERE c.learner_id = $1 ORDER BY r.closed_at DESC, r.id`, [learnerId])).rows;
    },

    // ── Admin ────────────────────────────────────────────────────────────────
    async list(): Promise<AdminRequest[]> {
      return (await pool.query<AdminRequest>(
        `SELECT ${REQUEST_SQL}, r.html_file_id AS "materialId", run.phase, run.error, (r.status = 'working' AND ${RUN_FAILED}) AS failed,
            EXISTS (SELECT 1 FROM lessons l WHERE l.html_file_id = r.html_file_id AND l.published_at IS NOT NULL) AS ready,
            EXISTS (SELECT 1 FROM own_material_credits c WHERE c.request_id = r.id AND ${WITHDRAWN}) AS withdrawn,
            (SELECT coalesce(json_agg(json_build_object('id', f.id, 'mime', f.mime) ORDER BY f.position), '[]') FROM own_material_files f WHERE f.request_id = r.id) AS files
           FROM own_material_requests r LEFT JOIN one_step_runs run ON run.id = r.run_id
          WHERE r.status <> 'draft' ORDER BY (r.status IN ('waiting', 'working')) DESC, CASE WHEN r.closed_at IS NULL THEN r.submitted_at END, r.closed_at DESC, r.id LIMIT 200`)).rows;
    },
    async file(requestId: string, fileId: string): Promise<SourceFile | null> {
      return (await pool.query<SourceFile>(`SELECT f.id, f.mime, f.bytes FROM own_material_files f JOIN own_material_requests r ON r.id = f.request_id AND r.status <> 'draft' WHERE f.id = $2 AND r.id = $1`, [requestId, fileId])).rows[0] ?? null;
    },
    async filesOf(requestId: string): Promise<SourceFile[]> {
      return (await pool.query<SourceFile>(`SELECT id, mime, bytes FROM own_material_files WHERE request_id = $1 ORDER BY position`, [requestId])).rows;
    },
    /** Átadás: csak kész (közzétett) leckénél. A szülő azonosítója a levélhez jön vissza. */
    async deliver(requestId: string, adminId: string, now: Date): Promise<{ ownerId: string; topic: string } | null> {
      return (await pool.query<{ ownerId: string; topic: string }>(
        `UPDATE own_material_requests r SET status = 'done', closed_at = $3, handled_by = $2 FROM families f
          WHERE r.id = $1 AND f.id = r.family_id AND r.status = 'working' AND EXISTS (SELECT 1 FROM lessons l WHERE l.html_file_id = r.html_file_id AND l.published_at IS NOT NULL)
          RETURNING f.owner_account_id AS "ownerId", r.topic`, [requestId, adminId, now])).rows[0] ?? null;
    },
    reject: (requestId: string, adminId: string, reason: string, now: Date): Promise<{ ownerId: string; topic: string } | null> => transaction(async (client) => {
      const row = (await client.query<{ ownerId: string; topic: string }>(
        `UPDATE own_material_requests r SET status = 'rejected', closed_at = $4, handled_by = $2, reject_reason = $3 FROM families f
          WHERE r.id = $1 AND f.id = r.family_id AND r.status IN ('waiting', 'working') RETURNING f.owner_account_id AS "ownerId", r.topic`, [requestId, adminId, reason, now])).rows[0];
      if (row) await returnCredit(client, requestId, now);
      return row ?? null;
    }),

    /** Takarítás: a lapok a lezárás után 30 nappal, a félbehagyott kérés egy nap után. */
    async purge(now: Date): Promise<void> {
      await pool.query(`DELETE FROM own_material_files f USING own_material_requests r WHERE r.id = f.request_id AND r.closed_at < $1`, [addDays(now, -OWN_MATERIAL_FILE_DAYS)]);
      await pool.query(`DELETE FROM own_material_requests WHERE status = 'draft' AND created_at < $1`, [addDays(now, -1)]);
    },
  };
}
export type OwnMaterialStore = ReturnType<typeof createOwnMaterialStore>;
