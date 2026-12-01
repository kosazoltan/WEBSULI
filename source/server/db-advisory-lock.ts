/**
 * K5d (measured 2026-12-01): a session-level advisory lock (`pg_try_advisory_lock` / `pg_advisory_unlock`) behind the Neon
 * pooler (`…-pooler.…`, transaction-mode PgBouncer) can be taken and released on DIFFERENT server processes, so the lock
 * sticks on a shared backend (the K5 clip backfill stopped on it). This module is the ONLY place allowed to take one
 * (scope guard: tests/db-advisory-lock.test.ts): every lock gets its own direct (non-pooler) connection that is closed after
 * the work — even when the work throws — so a crash releases the lock together with the connection.
 * Transaction-scoped `pg_advisory_xact_lock` is not affected (PgBouncer keeps one backend for a transaction).
 */
import pg from "pg";

/** Neon pooler URL → direct URL (`-pooler.` dropped, host/hostaddr query overrides removed); any other URL unchanged. */
export function directDbUrl(url: string): string {
  try {
    const u = new URL(url);
    if (!u.hostname.endsWith(".neon.tech") || !u.hostname.includes("-pooler.")) return url;
    u.hostname = u.hostname.replace("-pooler.", ".");
    // a host/hostaddr query parameter would override the authority host
    u.searchParams.delete("host");
    u.searchParams.delete("hostaddr");
    return u.toString();
  } catch {
    return url;
  }
}

export interface LockClient {
  connect(): Promise<unknown>;
  query(text: string, params?: unknown[]): Promise<{ rows: Array<Record<string, unknown>> }>;
  end(): Promise<unknown>;
  on(event: "error", listener: (error: unknown) => void): unknown;
}

export interface HeldSessionLock {
  /** Aborted when the lock connection breaks (the lock is gone; another worker may take it). */
  readonly signal: AbortSignal;
  /** Unlock + close the connection; idempotent, never throws. */
  release(): Promise<void>;
}

export interface SessionLockOptions {
  /** true: wait for the lock (`pg_advisory_lock`); false (default): try once, null when taken. */
  wait?: boolean;
  /** Test seam; default: a new pg.Client on the direct DATABASE_URL. */
  makeClient?: () => LockClient;
}

type LockKey = number | string;

const keyExpr = (key: LockKey) => (typeof key === "number" ? "$1::bigint" : "hashtext($1)");

async function defaultClient(): Promise<LockClient> {
  const { dbSslOptions, dbUrl } = await import("./db");
  return new pg.Client({ ...dbSslOptions(), connectionString: directDbUrl(dbUrl()), connectionTimeoutMillis: 10_000 });
}

export async function acquireSessionLock(key: LockKey, opts: SessionLockOptions = {}): Promise<HeldSessionLock | null> {
  const client = opts.makeClient ? opts.makeClient() : await defaultClient();
  const ac = new AbortController();
  client.on("error", () => ac.abort());
  let closed = false;
  const close = async () => {
    if (closed) return;
    closed = true;
    await client.end().catch(() => undefined);
  };
  try {
    await client.connect();
    if (opts.wait) {
      await client.query(`SELECT pg_advisory_lock(${keyExpr(key)})`, [key]);
    } else {
      const { rows } = await client.query(`SELECT pg_try_advisory_lock(${keyExpr(key)}) AS ok`, [key]);
      if (!rows[0]?.ok) { await close(); return null; }
    }
  } catch (error) {
    await close();
    throw error;
  }
  return {
    signal: ac.signal,
    async release() {
      if (closed) return;
      await client.query(`SELECT pg_advisory_unlock(${keyExpr(key)})`, [key]).catch(() => undefined);
      await close();
    },
  };
}

/** Runs `work` under the lock; null when the lock is taken (try mode). Always unlocks and closes the connection. */
export async function withSessionLock<T>(key: LockKey, work: (signal: AbortSignal) => Promise<T>, opts: SessionLockOptions = {}): Promise<T | null> {
  const held = await acquireSessionLock(key, opts);
  if (!held) return null;
  try {
    return await work(held.signal);
  } finally {
    await held.release();
  }
}
