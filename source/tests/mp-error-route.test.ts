import assert from "node:assert/strict";
import http from "node:http";
import test from "node:test";
import express from "express";
import { createMpErrorLog } from "../server/realtime/mp-error-log";
import { createMpErrorRouter, mpSummaryHandler } from "../server/routes/mp-error";

/* P-018 E4 (docs/specs/2026-12-02-p018-mp-hibanaplo.md): POST /api/mp-error — origin-guarded, only kind + sanitised code kept. */

async function withServer(run: (base: string, rows: () => Promise<Array<{ kind: string; code: string; count: number }>>) => Promise<void>) {
  const log = createMpErrorLog({});
  const app = express();
  app.use(express.json());
  app.use("/api/mp-error", createMpErrorRouter({ log, perMinute: 5 }));
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  assert(address && typeof address === "object");
  const rows = async () => {
    let out: Array<{ kind: string; code: string; count: number }> = [];
    log.setWriter(async (r) => { out = r; });
    await log.flush();
    return out;
  };
  try {
    await run(`http://127.0.0.1:${address.port}`, rows);
  } finally {
    await new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
  }
}

const post = (base: string, body: unknown, origin: string | null = base) =>
  fetch(`${base}/api/mp-error`, {
    method: "POST", headers: { "Content-Type": "application/json", ...(origin ? { Origin: origin } : {}) }, body: JSON.stringify(body),
  });

test("same-origin report → 204, recorded as client / kind / sanitised code; extra fields dropped", async () => {
  await withServer(async (base, rows) => {
    assert.equal((await post(base, { kind: "disconnect", code: "transport close", name: "Anna" })).status, 204);
    assert.deepEqual((await rows()).map((r) => `${r.kind}|${r.code}|${r.count}`), ["disconnect|transport_close|1"]);
  });
});

test("unknown kind → 400; foreign or missing origin → 403; nothing recorded", async () => {
  await withServer(async (base, rows) => {
    assert.equal((await post(base, { kind: "hack", code: "X" })).status, 400);
    assert.equal((await post(base, { kind: "connect", code: "X" }, "https://evil.example")).status, 403);
    assert.equal((await post(base, { kind: "connect", code: "X" }, null)).status, 403);
    assert.deepEqual(await rows(), []);
  });
});

test("IP limit: the 6th report in a minute → 429", async () => {
  await withServer(async (base) => {
    for (let i = 0; i < 5; i++) assert.equal((await post(base, { kind: "sync", code: `S${i}` })).status, 204);
    assert.equal((await post(base, { kind: "sync", code: "S9" })).status, 429);
  });
});

test("client-supplied names, room IDs and addresses collapse into a single unknown code", async () => {
  await withServer(async (base, rows) => {
    for (const code of ["Anna", "123456", "192.0.2.1", "2001:db8::1"]) {
      assert.equal((await post(base, { kind: "connect", code })).status, 204);
    }
    assert.deepEqual(await rows(), [{ side: "client", kind: "connect", code: "OTHER", count: 4 }]);
  });
});

test("admin summary cannot report success on a failed flush and recovers after retry", async () => {
  const log = createMpErrorLog({ writer: async () => { throw new Error("failure"); } });
  log.record("server", "internal", "INTERNAL");
  const app = express();
  let reads = 0;
  let failures = 0;
  app.get("/", mpSummaryHandler(log, async () => { reads++; return []; }, () => { failures++; }));
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    const address = server.address();
    assert(address && typeof address === "object");
    const url = `http://127.0.0.1:${address.port}/`;
    const failed = await fetch(url);
    assert.equal(failed.status, 500);
    assert.equal(failed.headers.get("cache-control"), "no-store");
    assert.equal(failures, 1);
    assert.equal(reads, 0);
    let count = 0;
    log.setWriter(async (rows) => { count = rows[0].count; });
    const ok = await fetch(url);
    assert.equal(ok.status, 200);
    assert.deepEqual(await ok.json(), { rows: [] });
    assert.equal(count, 1);
    assert.equal(reads, 1);
  } finally {
    await new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
  }
});
