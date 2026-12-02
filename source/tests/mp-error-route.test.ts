import assert from "node:assert/strict";
import http from "node:http";
import test from "node:test";
import express from "express";
import { createMpErrorLog } from "../server/realtime/mp-error-log";
import { createMpErrorRouter } from "../server/routes/mp-error";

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
