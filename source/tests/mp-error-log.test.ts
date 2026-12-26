import { EventEmitter } from "node:events";
import test from "node:test";
import assert from "node:assert/strict";
import {
  MP_ERROR_KINDS, classifyRtCode, createMpErrorLog, mpErrorFingerprint, mpErrorSummaryFromRows, mpErrorUpsertSql,
  parseMpClientError, sanitizeMpCode, pgMpErrorWriter,
} from "../server/realtime/mp-error-log";
import { createMetrics } from "../server/realtime/metrics";
import { createMpErrorReporter, disconnectReasonCode } from "../client/src/lib/rt/mpErrorReport";

/* P-018 (docs/specs/2026-12-02-p018-mp-hibanaplo.md): multiplayer errors are aggregated in memory and upserted into error_logs
   (error_type mp:<side>:<kind>), no personal data; admin summary = kind × code × count × last seen. */

test("E1: server codes are classified into the owner's categories", () => {
  assert.deepEqual([...MP_ERROR_KINDS].sort(), ["connect", "disconnect", "internal", "invalid-state", "other", "socket", "sync"]);
  assert.equal(classifyRtCode("INVALID_TICKET"), "connect");
  assert.equal(classifyRtCode("ORIGIN_NOT_ALLOWED"), "connect");
  assert.equal(classifyRtCode("BAD_PHASE"), "invalid-state");
  assert.equal(classifyRtCode("BAD_MESSAGE"), "invalid-state");
  assert.equal(classifyRtCode("SLOW_CLIENT"), "socket");
  assert.equal(classifyRtCode("RATE_LIMITED"), "socket");
  assert.equal(classifyRtCode("INTERNAL"), "internal");
  assert.equal(classifyRtCode("SOMETHING_NEW"), "other");
});

test("E4: codes are sanitised — no free text, no personal data", () => {
  assert.equal(sanitizeMpCode("transport close"), "transport_close");
  assert.equal(sanitizeMpCode("ROOM_FULL"), "ROOM_FULL");
  assert.equal(sanitizeMpCode("anna@example.com"), "OTHER");
  assert.equal(sanitizeMpCode("x".repeat(41)), "OTHER");
  assert.equal(sanitizeMpCode(42), "OTHER");
  assert.deepEqual(parseMpClientError({ kind: "connect", code: "xhr poll error" }), { kind: "connect", code: "xhr_poll_error" });
  assert.equal(parseMpClientError({ kind: "hack", code: "X" }), null);
  assert.equal(parseMpClientError(null), null);
  assert.deepEqual(parseMpClientError({ kind: "sync", code: "STALE_STATE", name: "Anna" }), { kind: "sync", code: "STALE_STATE" });
});

test("E5: aggregates in memory, one flush writes one row per key with its count", async () => {
  const writes: Array<Array<{ side: string; kind: string; code: string; count: number }>> = [];
  const log = createMpErrorLog({ maxKeys: 5 });
  log.record("server", "connect", "INVALID_TICKET");
  log.record("server", "connect", "INVALID_TICKET");
  log.record("client", "disconnect", "ping timeout");
  assert.equal(await log.flush(), 0, "no writer configured (E8) → nothing written, kept in memory");
  log.setWriter(async (rows) => { writes.push(rows); });
  assert.equal(await log.flush(), 2);
  assert.deepEqual(writes[0].map((r) => `${r.side}|${r.kind}|${r.code}|${r.count}`).sort(),
    ["client|disconnect|ping_timeout|1", "server|connect|INVALID_TICKET|2"]);
  assert.equal(await log.flush(), 0, "flushed buffer is empty");
  for (const c of ["BAD_PHASE", "ROOM_FULL", "BAD_MESSAGE", "STALE_STATE", "KICKED"]) log.record("server", "other", c);
  log.record("client", "socket", "SLOW_CLIENT");
  await log.flush();
  assert.deepEqual(writes[1].map((r) => r.code).sort(), ["BAD_PHASE", "ROOM_FULL", "BAD_MESSAGE", "OVERFLOW", "OVERFLOW"].sort());
  assert.equal(writes[1].find((r) => r.code === "OVERFLOW" && r.side === "server")?.count, 2);
  assert.equal(writes[1].find((r) => r.code === "OVERFLOW" && r.side === "client")?.count, 1);
});

test("E5: a failed write keeps the counts for the next flush", async () => {
  const log = createMpErrorLog({});
  let fail = true;
  const seen: number[] = [];
  log.setWriter(async (rows) => { if (fail) throw new Error("db down"); seen.push(rows[0].count); });
  log.record("server", "socket", "SLOW_CLIENT");
  assert.equal(await log.flush(), 0);
  fail = false;
  log.record("server", "socket", "SLOW_CLIENT");
  assert.equal(await log.flush(), 1);
  assert.deepEqual(seen, [2]);
});

test("E5: the upsert targets error_logs by fingerprint, no user columns, no e-mail", () => {
  const sql = mpErrorUpsertSql();
  assert.match(sql, /INSERT INTO error_logs/);
  assert.match(sql, /ON CONFLICT \(fingerprint\) DO UPDATE/);
  assert.match(sql, /occurrence_count = error_logs\.occurrence_count \+ EXCLUDED\.occurrence_count/);
  assert.match(sql, /email_sent/);
  assert.doesNotMatch(sql, /user_id|user_email|browser|request_body/);
  const fp = mpErrorFingerprint({ side: "server", kind: "connect", code: "INVALID_TICKET" });
  assert.match(fp, /^[0-9a-f]{32}$/);
  assert.notEqual(fp, mpErrorFingerprint({ side: "client", kind: "connect", code: "INVALID_TICKET" }));
});

test("E6: admin summary rows → kind × code × count × first/last seen", () => {
  const out = mpErrorSummaryFromRows([
    { error_type: "mp:server:connect", message: "MP server connect INVALID_TICKET", occurrence_count: 7,
      first_seen_at: new Date("2026-12-02T10:00:00Z"), last_seen_at: new Date("2026-12-02T11:00:00Z") },
  ]);
  assert.deepEqual(out, [{ side: "server", kind: "connect", code: "INVALID_TICKET", count: 7,
    firstSeen: "2026-12-02T10:00:00.000Z", lastSeen: "2026-12-02T11:00:00.000Z" }]);
});

test("E1/E2: metrics.reject and metrics.fault feed the error log sink", () => {
  const got: string[] = [];
  const m = createMetrics({ onFault: (kind, code) => got.push(`${kind}|${code}`) });
  m.reject("INVALID_TICKET");
  m.fault("disconnect", "MATCH_ABORTED_OPPONENT_LEFT");
  assert.deepEqual(got, ["connect|INVALID_TICKET", "disconnect|MATCH_ABORTED_OPPONENT_LEFT"]);
  assert.equal(m.rejectedSnapshot().INVALID_TICKET, 1);
});

test("E3: client reporter — dedupe 30 s per key, max 20 per page", () => {
  const sent: string[] = [];
  let t = 0;
  const r = createMpErrorReporter({ send: (b) => sent.push(`${b.kind}|${b.code}`), now: () => t });
  r("connect", "xhr poll error");
  r("connect", "xhr poll error");
  assert.deepEqual(sent, ["connect|xhr_poll_error"]);
  t = 31_000;
  r("connect", "xhr poll error");
  assert.equal(sent.length, 2);
  for (let i = 0; i < 40; i++) { t += 31_000; r("sync", "STALE_STATE"); }
  assert.equal(sent.length, 20);
});

test("E3: client disconnect reasons — own close is not an error", () => {
  assert.equal(disconnectReasonCode("io client disconnect"), null);
  assert.equal(disconnectReasonCode("transport close"), "transport_close");
  assert.equal(disconnectReasonCode("ping timeout"), "ping_timeout");
});

test("E3: connectRt forwards server error events without free text", async () => {
  const { connectRt } = await import("../client/src/lib/rt/rtClient");
  const socket = new EventEmitter();
  const reports: unknown[] = [];
  const ioFactory = () => {
    queueMicrotask(() => socket.emit("connect"));
    return socket;
  };
  await connectRt({
    ticket: "test", ioFactory: ioFactory as unknown as typeof import("socket.io-client").io,
    reportError: (kind, code) => reports.push([kind, code]),
  });
  socket.emit("error", { code: "BAD_MESSAGE" });
  socket.emit("error", { code: "123456" });
  assert.deepEqual(reports, [["socket", "BAD_MESSAGE"], ["socket", "OTHER"]]);
});

test("E4: the browser filters private values before sending", () => {
  const sent: string[] = [];
  const report = createMpErrorReporter({ send: ({ code }) => sent.push(code), dedupeMs: 0 });
  for (const value of ["Anna", "123456", "192.0.2.1", "2001:db8::1"]) report("connect", value);
  assert.deepEqual(sent, ["OTHER", "OTHER", "OTHER", "OTHER"]);
});

test("E5: two keys use one atomic statement, retried once with the same counts on failure", async () => {
  const batches: string[] = [];
  const log = createMpErrorLog({ writer: pgMpErrorWriter({
    async query(sql, values) {
      assert.match(sql, /jsonb_to_recordset/);
      batches.push(String(values?.[0]));
      if (batches.length === 1) throw new Error("DB offline");
      return { rows: [] };
    },
  }) });
  log.record("server", "internal", "INTERNAL");
  log.record("client", "socket", "ACK_TIMEOUT");
  await assert.rejects(log.flushOrThrow(), /write failed/);
  assert.equal(await log.flushOrThrow(), 2);
  assert.equal(batches.length, 2);
  assert.equal(batches[0], batches[1]);
  assert.deepEqual(JSON.parse(batches[1]).map((row: { n: number }) => row.n), [1, 1]);
});

test("E5: a final flush waits for the ongoing write and includes later events", async () => {
  const order: string[] = [];
  let release!: () => void;
  const gate = new Promise<void>((resolve) => { release = resolve; });
  const log = createMpErrorLog({ writer: async ([row]) => {
    order.push(row.code);
    await gate;
    order.push("done");
  } });
  log.record("server", "internal", "INTERNAL");
  const first = log.flush();
  await Promise.resolve();
  log.record("client", "sync", "STALE_STATE");
  const final = log.flushOrThrow();
  await Promise.resolve();
  assert.deepEqual(order, ["INTERNAL"]);
  release();
  assert.deepEqual(await Promise.all([first, final]), [1, 1]);
  assert.deepEqual(order, ["INTERNAL", "done", "STALE_STATE", "done"]);
});
