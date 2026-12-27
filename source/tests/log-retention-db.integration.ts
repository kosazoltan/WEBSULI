/** Régi naplósorok törlése (docs/specs/2026-12-27-naplo-torles.md) N1–N4: eldobható PostgreSQL. */
import assert from "node:assert/strict";
import { after, beforeEach, it } from "node:test";
import { dbPool } from "./support/authz-db-harness";

const { logRetentionOn, sweepLogs } = await import("../server/log-retention");
const { logger } = await import("../server/lib/logger");
const NOW = new Date("2026-12-27T03:10:00.000Z"), at = (days: number, ms = 0) => new Date(NOW.getTime() - days * 86_400_000 + ms).toISOString().replace("Z", "");
const q = async <T = Record<string, unknown>>(text: string, params: unknown[] = []) => (await dbPool.query(text, params)).rows as T[];
const left = async () => Object.fromEntries(await Promise.all(["email_logs", "error_logs", "material_views"].map(async (t) => [t, (await q<{ n: number }>(`SELECT count(*)::int AS n FROM ${t}`))[0]!.n])));

beforeEach(async () => {
  await dbPool.query(`DELETE FROM email_logs; DELETE FROM error_logs; DELETE FROM material_views`);
  await q(`INSERT INTO html_files (id, title, content) VALUES ('lr-file', 'Minta', '') ON CONFLICT DO NOTHING`);
  // Mindenhol: 7 régi, egy pontosan 90 napos, egy friss.
  for (const [i, created] of [...Array.from({ length: 7 }, (_, d) => at(91 + d)), at(90), at(1)].entries()) {
    await q(`INSERT INTO email_logs (recipient_email, status, created_at) VALUES ('szulo@example.test', 'sent', $1)`, [created]);
    await q(`INSERT INTO material_views (material_id, viewed_at) VALUES ('lr-file', $1)`, [created]);
    await q(`INSERT INTO error_logs (fingerprint, error_type, message, first_seen_at, last_seen_at) VALUES ($1, 'X', 'x', $2, $3)`, [`lr-${i}`, at(300), created]);
  }
});
after(() => dbPool.end());

it("N1: kikapcsolva és elgépelt értéknél csak számol", async () => {
  for (const value of [undefined, "", "off", "ON", "true", "1"]) assert.equal(logRetentionOn({ LOG_RETENTION: value }), false, String(value));
  assert.equal(logRetentionOn({ LOG_RETENTION: "on" }), true);
  assert.deepEqual(await sweepLogs(dbPool, false, NOW), { deleted: false, rows: { email_logs: 7, error_logs: 7, material_views: 7 } });
  assert.deepEqual(await left(), { email_logs: 9, error_logs: 9, material_views: 9 });
});

it("N2, N3: csak a 90 napnál régebbi törlődik, adagokban is; a hibanaplónál az utolsó előfordulás számít; ismételve nincs több", async () => {
  assert.deepEqual((await sweepLogs(dbPool, true, NOW, 3)).rows, { email_logs: 7, error_logs: 7, material_views: 7 });
  assert.deepEqual(await left(), { email_logs: 2, error_logs: 2, material_views: 2 });
  assert.deepEqual((await sweepLogs(dbPool, true, NOW, 3)).rows, { email_logs: 0, error_logs: 0, material_views: 0 });
  assert.deepEqual((await sweepLogs(dbPool, true, new Date(NOW.getTime() + 1))).rows, { email_logs: 1, error_logs: 1, material_views: 1 }, "a 90 napos sor egy ezredmásodperccel később régi");
});

it("N4: egy tábla hibája mellett a többi lefut; a naplóban nincs cím", async (t) => {
  const lines: string[] = [];
  t.mock.method(logger, "error", (line: string) => void lines.push(line));
  t.mock.method(logger, "info", (line: string) => void lines.push(line));
  const broken = { query: (text: string, params: unknown[]) => (text.includes("error_logs") ? Promise.reject(new Error("szulo@example.test")) : dbPool.query(text, params)) } as unknown as typeof dbPool;
  assert.deepEqual((await sweepLogs(broken, true, NOW)).rows, { email_logs: 7, error_logs: null, material_views: 7 });
  assert.match(lines.join("\n"), /error_logs hiba/);
  assert.doesNotMatch(lines.join("\n"), /@/);
});
