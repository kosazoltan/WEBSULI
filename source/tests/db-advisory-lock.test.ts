import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { acquireSessionLock, directDbUrl, withSessionLock, type LockClient } from "../server/db-advisory-lock";

// K5d (measured 2026-12-01): a session-level advisory lock behind the Neon pooler (transaction-mode PgBouncer) can be taken
// and released on different server processes, so it sticks. Every session-level lock goes through one helper that uses
// its own direct (non-pooler) connection and always closes it.

class FakeClient implements LockClient {
  calls: string[] = [];
  ended = 0;
  onError: ((e: unknown) => void) | undefined;
  constructor(private readonly granted = true) {}
  async connect() { this.calls.push("connect"); }
  async query(text: string, params?: unknown[]) {
    this.calls.push(`${text} ${JSON.stringify(params ?? [])}`);
    return { rows: [{ ok: this.granted }] };
  }
  async end() { this.ended++; }
  on(_event: "error", fn: (e: unknown) => void) { this.onError = fn; return this; }
}

test("K5d: pooler URL becomes the direct one, everything else unchanged", () => {
  assert.equal(directDbUrl("postgresql://ep-a-1-pooler.eu-central-1.aws.neon.tech/db?sslmode=require&host=x"), "postgresql://ep-a-1.eu-central-1.aws.neon.tech/db?sslmode=require");
  assert.equal(directDbUrl("postgresql://localhost-pooler:5432/db"), "postgresql://localhost-pooler:5432/db");
  assert.equal(directDbUrl(""), "");
});

test("K5d: numeric key → bigint, text key → hashtext; try mode returns null and closes the connection", async () => {
  const c = new FakeClient(false);
  assert.equal(await acquireSessionLock(42, { makeClient: () => c }), null);
  assert.ok(c.calls.some((q) => q.startsWith("SELECT pg_try_advisory_lock($1::bigint) AS ok [42]")), c.calls.join("|"));
  assert.equal(c.ended, 1);
  const w = new FakeClient();
  const held = await acquireSessionLock("admin-users", { wait: true, makeClient: () => w });
  assert.ok(held);
  assert.ok(w.calls.some((q) => q.startsWith("SELECT pg_advisory_lock(hashtext($1))")), w.calls.join("|"));
  await held.release();
  await held.release(); // idempotent
  assert.equal(w.calls.filter((q) => q.startsWith("SELECT pg_advisory_unlock(hashtext($1))")).length, 1);
  assert.equal(w.ended, 1);
});

test("K5d: work that throws still unlocks and closes; a broken lock connection aborts the work", async () => {
  const c = new FakeClient();
  await assert.rejects(withSessionLock(7, async () => { throw new Error("boom"); }, { makeClient: () => c }), /boom/);
  assert.ok(c.calls.some((q) => q.startsWith("SELECT pg_advisory_unlock($1::bigint)")));
  assert.equal(c.ended, 1);
  const d = new FakeClient();
  const seen = await withSessionLock(7, async (signal) => { d.onError?.(new Error("conn lost")); return signal.aborted; }, { makeClient: () => d });
  assert.equal(seen, true);
});

test("K5d scope: raw session-level advisory locks under server/ only in the helper", () => {
  const root = join(fileURLToPath(new URL(".", import.meta.url)), "..", "server");
  const bad: string[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const p = join(dir, name);
      if (statSync(p).isDirectory()) walk(p);
      else if (/\.(ts|mts)$/.test(name) && relative(root, p).replace(/\\/g, "/") !== "db-advisory-lock.ts") {
        if (/pg_(try_)?advisory_(un)?lock\(/.test(readFileSync(p, "utf8"))) bad.push(relative(root, p));
      }
    }
  };
  walk(root);
  assert.deepEqual(bad, []);
});
