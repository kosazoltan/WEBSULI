/**
 * P-054 J10B — nightly retention sweep (docs/specs/2026-12-02-megorzesi-javaslat.md). Ships DISABLED:
 *  - `RETENTION_SWEEP` unset / `off` (default) → the sweeper does not even start;
 *  - `dry-run` → per policy only `SELECT count(*), sum(pg_column_size(...))` inside a READ ONLY transaction, logged;
 *  - `apply` → writes ONLY policies with `approved: true`, in bounded batches. No policy is approved: the owner approves the
 *    proposal on the form first, then a separate PR flips the approved ones (the test pins that none is approved today).
 * Learner results, audits and the arbiter cache are never targeted (`NEVER_PURGE_TABLES`).
 * All SQL fragments below are compile-time constants (no user input), so they are passed as raw SQL.
 */
import { logger } from "./lib/logger";

export type RetentionMode = "off" | "dry-run" | "apply";

export type RetentionPolicy = {
  id: string;
  table: string;
  /** `delete` removes rows; `clear-field` keeps the row and runs `SET <set>`. */
  kind: "delete" | "clear-field";
  /** Age limit in days; `where` must contain the matching `interval '<days> days'` cutoff. */
  days: number;
  /** Row predicate (constant SQL) selecting what the policy would touch. */
  where: string;
  /** `clear-field` only: the SET expression. */
  set?: string;
  /** Bytes freed per matching row (estimate, raw `pg_column_size`). */
  sizeExpr: string;
  /** Owner approval (form). Until true, `apply` mode still only counts. */
  approved: boolean;
};

export const RETENTION_SWEEP_INTERVAL_MS = 24 * 60 * 60_000;
export const RETENTION_SWEEP_BATCH = 200;

/** Never purged (learner results, audits, paid-call cache, content); anonymisation only on account deletion. */
export const NEVER_PURGE_TABLES: readonly string[] = [
  "lesson_attempts", "task_results", "concept_results", "lesson_result_emails", "review_events",
  "lesson_skill_audits", "arbiter_verdicts", "games_catalog",
];

export const RETENTION_POLICIES: readonly RetentionPolicy[] = [
  {
    // The conversation is only needed to resume a stopped run; `singleRunResumable` is false once `htmlFileId` is set.
    // The row, token columns (cost measurement), `lesson`, `experienceCheckpoint`, `openingForm` and `telemetry` stay.
    id: "studio-jobs-finished-conversation", table: "studio_jobs", kind: "clear-field", days: 30, approved: false,
    where: "output ? 'htmlFileId' AND output->'singleRun' ? 'conversation' AND created_at < now() - interval '30 days'",
    set: "output = output #- '{singleRun,conversation}'",
    sizeExpr: "pg_column_size(output->'singleRun'->'conversation')",
  },
  {
    // Checkpoints only serve resuming a running / waiting workflow; the row stays as the production audit.
    id: "workflow-terminal-checkpoints", table: "lesson_workflow_runs", kind: "clear-field", days: 30, approved: false,
    where: "state IN ('done', 'error') AND checkpoints <> '{}'::jsonb AND updated_at < now() - interval '30 days'",
    set: "checkpoints = '{}'::jsonb",
    sizeExpr: "pg_column_size(checkpoints)",
  },
  {
    // Improvement restore: the newest 3 backups per file and everything from the last 30 days stay.
    id: "improvement-backups-old-versions", table: "material_improvement_backups", kind: "delete", days: 30, approved: false,
    where: "id IN (SELECT id FROM (SELECT id, created_at, row_number() OVER (PARTITION BY original_file_id ORDER BY created_at DESC) AS rn"
      + " FROM material_improvement_backups) ranked WHERE rn > 3 AND created_at < now() - interval '30 days')",
    sizeExpr: "pg_column_size(backup_data)",
  },
  {
    id: "material-views-anonymise", table: "material_views", kind: "clear-field", days: 365, approved: false,
    where: "(user_id IS NOT NULL OR user_agent IS NOT NULL) AND viewed_at < now() - interval '365 days'",
    set: "user_id = NULL, user_agent = NULL",
    sizeExpr: "coalesce(pg_column_size(user_id), 0) + coalesce(pg_column_size(user_agent), 0)",
  },
  {
    id: "web-research-jobs", table: "ai_generation_requests", kind: "delete", days: 30, approved: false,
    where: "status IN ('web_research_done', 'web_research_error') AND created_at < now() - interval '30 days'",
    sizeExpr: "pg_column_size(ai_generation_requests.*)",
  },
  {
    id: "one-step-runs-terminal", table: "one_step_runs", kind: "delete", days: 180, approved: false,
    where: "phase IN ('done', 'error', 'parked') AND updated_at < now() - interval '180 days'",
    sizeExpr: "pg_column_size(one_step_runs.*)",
  },
  {
    // Personal data (user_email, request_body): 90 days after the last occurrence.
    id: "error-logs", table: "error_logs", kind: "delete", days: 90, approved: false,
    where: "last_seen_at < now() - interval '90 days'",
    sizeExpr: "pg_column_size(error_logs.*)",
  },
  {
    id: "email-logs", table: "email_logs", kind: "delete", days: 365, approved: false,
    where: "created_at < now() - interval '365 days'",
    sizeExpr: "pg_column_size(email_logs.*)",
  },
  {
    id: "scheduled-jobs-closed", table: "scheduled_jobs", kind: "delete", days: 90, approved: false,
    where: "status IN ('done', 'completed', 'failed', 'cancelled') AND coalesce(completed_at, created_at) < now() - interval '90 days'",
    sizeExpr: "pg_column_size(scheduled_jobs.*)",
  },
  {
    // The row stays (daily dedup, statistics); the delivery address is personal data.
    id: "newsletter-recipients", table: "learner_newsletters", kind: "clear-field", days: 180, approved: false,
    where: "delivered_to <> '{}'::text[] AND created_at < now() - interval '180 days'",
    set: "delivered_to = '{}'::text[]",
    sizeExpr: "pg_column_size(delivered_to)",
  },
];

export function retentionSweepMode(env: Record<string, string | undefined> = process.env): RetentionMode {
  const v = (env.RETENTION_SWEEP ?? "").trim().toLowerCase();
  return v === "dry-run" || v === "apply" ? v : "off";
}

type Query = (text: string) => Promise<Array<Record<string, unknown>>>;
export type RetentionDb = {
  /** Runs `fn` inside a READ ONLY transaction. */
  readOnly: <T>(fn: (query: Query) => Promise<T>) => Promise<T>;
  /** Runs one write statement; returns the affected row count. */
  write: (text: string) => Promise<number>;
};

export type RetentionPolicyResult = { id: string; table: string; rows: number; bytes: number; applied: number };

export const countSql = (p: RetentionPolicy) =>
  `SELECT count(*)::int AS rows, coalesce(sum(${p.sizeExpr}), 0)::bigint AS bytes FROM ${p.table} WHERE ${p.where}`;

export function applySql(p: RetentionPolicy, batch: number): string {
  const pick = `SELECT id FROM ${p.table} WHERE ${p.where} LIMIT ${Math.max(1, Math.floor(batch))}`;
  if (p.kind === "delete") return `DELETE FROM ${p.table} WHERE id IN (${pick})`;
  if (!p.set) throw new Error(`retention policy ${p.id}: clear-field without set`);
  return `UPDATE ${p.table} SET ${p.set} WHERE id IN (${pick})`;
}

export async function runRetentionSweep(input: {
  mode: RetentionMode; db: RetentionDb; policies?: readonly RetentionPolicy[]; batch?: number;
}): Promise<{ mode: RetentionMode; policies: RetentionPolicyResult[] }> {
  const { mode, db } = input;
  if (mode === "off") return { mode, policies: [] };
  const policies = input.policies ?? RETENTION_POLICIES;
  const counted = await db.readOnly(async (query) => {
    const out: RetentionPolicyResult[] = [];
    for (const p of policies) {
      const [row] = await query(countSql(p));
      out.push({ id: p.id, table: p.table, rows: Number(row?.rows ?? 0), bytes: Number(row?.bytes ?? 0), applied: 0 });
    }
    return out;
  });
  if (mode === "apply") {
    for (const [i, p] of policies.entries()) {
      if (!p.approved || NEVER_PURGE_TABLES.includes(p.table) || counted[i].rows === 0) continue;
      counted[i].applied = await db.write(applySql(p, input.batch ?? RETENTION_SWEEP_BATCH));
    }
  }
  return { mode, policies: counted };
}

type PoolLike = {
  connect: () => Promise<{ query: (text: string) => Promise<{ rows: unknown[] }>; release: () => void }>;
  query: (text: string) => Promise<{ rowCount: number | null }>;
};

/** Adapter over a `pg` pool: counts run in `BEGIN READ ONLY`, always rolled back (nothing to keep). */
export function poolRetentionDb(pool: PoolLike): RetentionDb {
  return {
    readOnly: async (fn) => {
      const client = await pool.connect();
      try {
        await client.query("BEGIN READ ONLY");
        return await fn(async (text) => (await client.query(text)).rows as Array<Record<string, unknown>>);
      } finally {
        await client.query("ROLLBACK").catch(() => undefined);
        client.release();
      }
    },
    write: async (text) => (await pool.query(text)).rowCount ?? 0,
  };
}

type Timers = { setInterval: (fn: () => void, ms: number) => { unref?: () => void } };

/** Starts the nightly sweep; returns null (nothing scheduled) in `off` mode. */
export function startRetentionSweeper(input: { mode?: RetentionMode; db: RetentionDb; timers?: Timers }): (() => Promise<void>) | null {
  const mode = input.mode ?? retentionSweepMode();
  if (mode === "off") return null;
  const run = async () => {
    try {
      const out = await runRetentionSweep({ mode, db: input.db });
      for (const p of out.policies) {
        if (p.rows || p.applied) logger.info(`[RETENTION] ${mode} ${p.id}: ${p.rows} rows, ~${Math.round(p.bytes / 1024)} kB, applied ${p.applied}`);
      }
    } catch (error) {
      logger.error("[RETENTION] sweep failed:", error instanceof Error ? error.message : "unknown error");
    }
  };
  const handle = (input.timers ?? globalThis).setInterval(() => void run(), RETENTION_SWEEP_INTERVAL_MS);
  handle.unref?.();
  return run;
}
