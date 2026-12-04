import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import test from "node:test";
import express from "express";

import { createBodyParsers, isLargeBodyRoute, LARGE_BODY_PREFIXES, needsLargeBody } from "../server/lib/body-limits";

/**
 * #162 — the 413 trap (measured from the prod screenshot: ERR_413 on /api/studio/maps/extract): the large-body route list
 * must include /api/studio/ (5 phone photos as base64 data URLs are several MB).
 *
 * SEC-02 (docs/specs/2026-12-02-sec-02-nagy-body-auth.md): the session-cookie precheck was forgeable — with
 * `Cookie: connect.sid=forged` an anonymous client made the server parse up to 150 MB BEFORE the 401 (measured locally:
 * 41,943,051 bytes parsed, +232 MB RSS for a 40 MB body). The large parser now runs only for an authenticated admin, after
 * the session / Passport layer.
 */

type Req = Parameters<typeof needsLargeBody>[0];
function reqM(method: string, path: string, cookie?: string): Req {
  return { method, path, headers: cookie ? { cookie } : {} } as unknown as Req;
}
const ADMIN = () => true;
const NOT_ADMIN = () => false;

test("a /api/studio/ útvonal adminnak NAGY limitet kap (extract képekkel)", () => {
  assert.equal(needsLargeBody(reqM("POST", "/api/studio/maps/extract"), ADMIN), true);
});

test("a korábbi nagy-body útvonalak adminnak változatlanul nagyok", () => {
  for (const p of ["/api/html-files", "/api/admin/backup"]) assert.equal(needsLargeBody(reqM("POST", p), ADMIN), true, p);
  // Spec 2026-10-18-legacy-maradvanyok: a /api/ai/ alatt nincs végpont — nem kap nagy limitet.
  assert.equal(needsLargeBody(reqM("POST", "/api/ai/improve"), ADMIN), false);
});

test("publikus olcsó útvonal adminnak SEM kap nagy limitet", () => {
  assert.equal(needsLargeBody(reqM("POST", "/api/materials/x/likes"), ADMIN), false);
});

test("a prefix-lista tartalmazza a /api/studio/-t (ratchet)", () => {
  assert.ok(LARGE_BODY_PREFIXES.includes("/api/studio/"));
});

test("GET/DELETE a nagy-body prefixen adminnak is standard limitet kap", () => {
  assert.equal(needsLargeBody(reqM("GET", "/api/studio/maps"), ADMIN), false);
  assert.equal(needsLargeBody(reqM("DELETE", "/api/admin/backups/1"), ADMIN), false);
  assert.equal(isLargeBodyRoute(reqM("PATCH", "/api/admin/x")), true);
});

test("SEC-02: hamis session-sütivel, nem admin kérésre NINCS nagy limit", () => {
  assert.equal(needsLargeBody(reqM("POST", "/api/admin/backups/import", "connect.sid=forged"), NOT_ADMIN), false);
  assert.equal(needsLargeBody(reqM("PUT", "/api/html-files/1", "connect.sid=s%3Aabc.def"), NOT_ADMIN), false);
});

/** Valódi HTTP: a két szakasz úgy bekötve, mint élesben (korai = index.ts, késői = app-routes.ts a setupAuth után). */
async function withApp(isAdmin: boolean, run: (base: string, seen: { bytes: number }) => Promise<void>): Promise<void> {
  const app = express();
  const parsers = createBodyParsers((req) => Boolean((req as unknown as { fakeAdmin?: boolean }).fakeAdmin));
  app.use(parsers.early);
  app.use((req, _res, next) => { (req as unknown as { fakeAdmin?: boolean }).fakeAdmin = isAdmin; next(); }); // the "session" layer
  app.use(parsers.afterAuth);
  const seen = { bytes: 0 };
  app.post("/api/admin/backups/import", (req, res) => {
    seen.bytes = JSON.stringify(req.body ?? {}).length;
    res.status(isAdmin ? 200 : 401).json({ ok: isAdmin });
  });
  app.post("/api/materials/:id/likes", (req, res) => { seen.bytes = JSON.stringify(req.body ?? {}).length; res.json({ ok: true }); });
  app.use((err: Error & { status?: number }, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    res.status(err.status ?? 500).json({ message: "error" });
  });
  const server = app.listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  try {
    await run(`http://127.0.0.1:${(server.address() as AddressInfo).port}`, seen);
  } finally {
    server.close();
  }
}

const TWO_MB = JSON.stringify({ blob: "x".repeat(2 * 1024 * 1024) });
const post = (url: string, body: string, cookie?: string) =>
  fetch(url, { method: "POST", headers: { "content-type": "application/json", ...(cookie ? { cookie } : {}) }, body });

test("SEC-02 HTTP: hamis sütivel, nem admin → 413, a test nem dolgozódik fel", async () => {
  await withApp(false, async (base, seen) => {
    const res = await post(`${base}/api/admin/backups/import`, TWO_MB, "connect.sid=forged");
    assert.equal(res.status, 413);
    assert.equal(seen.bytes, 0);
  });
});

test("SEC-02 HTTP: hitelesített admin → a 2 MB-os test feldolgozódik", async () => {
  await withApp(true, async (base, seen) => {
    const res = await post(`${base}/api/admin/backups/import`, TWO_MB, "connect.sid=real");
    assert.equal(res.status, 200);
    assert.ok(seen.bytes > 2 * 1024 * 1024);
  });
});

test("SEC-02 HTTP: kis test nem admin kérésben továbbra is feldolgozódik (a 401 az őré)", async () => {
  await withApp(false, async (base, seen) => {
    const res = await post(`${base}/api/admin/backups/import`, JSON.stringify({ a: 1 }));
    assert.equal(res.status, 401);
    assert.equal(seen.bytes, 7);
  });
});

test("SEC-02 HTTP: publikus útvonal a korai szakaszban kapja a standard parsert", async () => {
  await withApp(false, async (base, seen) => {
    assert.equal((await post(`${base}/api/materials/x/likes`, JSON.stringify({ a: 1 }))).status, 200);
    assert.equal(seen.bytes, 7);
    assert.equal((await post(`${base}/api/materials/x/likes`, TWO_MB)).status, 413);
  });
});
