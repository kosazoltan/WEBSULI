import { chromium, expect, test } from "@playwright/test";
import { createPublicKey, verify } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import pg from "pg";
import webPush from "web-push";
import { deliverPush } from "../server/push-delivery";
import { proxyHeaders } from "./support/advent-e2e";

/*
 * P-054 J8b (docs/specs/2026-12-02-or-j8b-push-bongeszo-e2e.md) — browser web push, end to end:
 *  real subscription (app service worker, Notification permission, pushManager.subscribe with the server's VAPID key) →
 *  POST /api/push/subscribe stores it in the disposable e2e DB → the server's `deliverPush` (send-time guard) with the real
 *  `web-push` encryption + VAPID signature, delivered to a LOCAL push-service mock (measured: the headless test Chromium does
 *  not receive real pushes) → the browser's `push` event (CDP ServiceWorker.deliverPushMessage) shows the notification.
 * Push needs a non-incognito profile and the new headless mode (measured: the default context gets "permission denied").
 */

/** Same value as the e2e web server's PUSH_E2E_EXTRA_HOSTS (playwright.config.ts). */
const E2E_PUSH_HOSTS = "jmt17.google.com";
const b64u = (s: string) => Buffer.from(s, "base64url");

type MockHit = { path: string; headers: http.IncomingHttpHeaders; bodyBytes: number };
async function startPushServiceMock(): Promise<{ origin: string; hits: MockHit[]; close: () => Promise<void> }> {
  const hits: MockHit[] = [];
  const server = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => chunks.push(c));
    req.on("end", () => {
      hits.push({ path: req.url ?? "", headers: req.headers, bodyBytes: Buffer.concat(chunks).length });
      res.writeHead(201).end();
    });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const { port } = server.address() as AddressInfo;
  return { origin: `http://127.0.0.1:${port}`, hits, close: () => new Promise((r) => server.close(() => r())) };
}

function verifyVapidJwt(jwt: string, publicKeyB64u: string): { header: Record<string, unknown>; claims: Record<string, unknown>; valid: boolean } {
  const [h, c, sig] = jwt.split(".");
  const raw = b64u(publicKeyB64u);
  const key = createPublicKey({ format: "jwk", key: { kty: "EC", crv: "P-256", x: raw.subarray(1, 33).toString("base64url"), y: raw.subarray(33, 65).toString("base64url") } });
  const valid = verify("sha256", Buffer.from(`${h}.${c}`), { key, dsaEncoding: "ieee-p1363" }, b64u(sig));
  return { header: JSON.parse(b64u(h).toString()), claims: JSON.parse(b64u(c).toString()), valid };
}

test("böngészős push: valódi feliratkozás → szerver-tárolás → küldés (helyi szolgáltató-utánzat) → SW értesítés", async ({ baseURL }) => {
  test.setTimeout(120_000);
  const publicKey = process.env.E2E_VAPID_PUBLIC ?? "";
  const privateKey = process.env.E2E_VAPID_PRIVATE ?? "";
  const DATABASE_URL = process.env.DATABASE_URL ?? "";
  expect(publicKey && privateKey && DATABASE_URL, "a teszt-VAPID-pár (playwright.config.ts) és az e2e-DB adott").toBeTruthy();

  const profile = mkdtempSync(join(tmpdir(), "websuli-push-e2e-"));
  const ctx = await chromium.launchPersistentContext(profile, { channel: "chromium", headless: true, baseURL });
  const mock = await startPushServiceMock();
  const pool = new pg.Pool({ connectionString: DATABASE_URL, max: 1 });
  const savedEnv = { e2e: process.env.WEBSULI_E2E, hosts: process.env.PUSH_E2E_EXTRA_HOSTS };
  try {
    const origin = new URL(baseURL ?? "").origin;
    await ctx.grantPermissions(["notifications"], { origin });
    // The e2e server runs in production mode (Secure session cookie): API calls carry the https-proxy headers, as in the other
    // session-based browser tests — otherwise there is no session and the CSRF token is invalid.
    await ctx.route("**/api/**", (route) => route.fallback({ headers: proxyHeaders(route.request().headers()) }));
    const page = await ctx.newPage();
    const cdp = await ctx.newCDPSession(page);
    const registrations: Array<{ registrationId: string; scopeURL: string }> = [];
    cdp.on("ServiceWorker.workerRegistrationUpdated", (e) => registrations.push(...e.registrations));
    await cdp.send("ServiceWorker.enable");
    await page.goto("/");

    // 1) Real subscription with the server's VAPID key (the app's own service worker registers it on load).
    const served = await page.evaluate(async () => (await (await fetch("/api/push/vapid-public-key")).json()) as { publicKey: string });
    expect(served.publicKey).toBe(publicKey);
    const sub = await page.evaluate(async (key) => {
      const reg = await navigator.serviceWorker.ready;
      const s = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
      return { permission: Notification.permission, json: s.toJSON() as { endpoint: string; keys: { p256dh: string; auth: string } } };
    }, served.publicKey);
    expect(sub.permission).toBe("granted");
    const endpoint = new URL(sub.json.endpoint);
    expect(endpoint.protocol).toBe("https:");
    expect(b64u(sub.json.keys.p256dh).length).toBe(65);
    expect(b64u(sub.json.keys.auth).length).toBe(16);

    // 2) The subscription reaches the server and the disposable e2e DB (same request as the client: CSRF token header).
    const post = (path: string, body: unknown) => page.evaluate(async ({ path, body }) => {
      const { csrfToken } = (await (await fetch("/api/csrf-token", { credentials: "include" })).json()) as { csrfToken: string };
      const r = await fetch(path, { method: "POST", credentials: "include", headers: { "Content-Type": "application/json", "X-CSRF-Token": csrfToken }, body: JSON.stringify(body) });
      return { status: r.status, text: await r.text() };
    }, { path, body });
    const saved = await post("/api/push/subscribe", sub.json);
    expect(saved.status, saved.text).toBe(200);
    const rows = (await pool.query("SELECT endpoint, keys FROM push_subscriptions WHERE endpoint = $1", [sub.json.endpoint])).rows as Array<{ endpoint: string; keys: unknown }>;
    expect(rows).toHaveLength(1);
    expect(rows[0].keys).toEqual(sub.json.keys);

    // 3) Server-side send: the server's deliverPush (send-time guard) + real web-push encryption/VAPID, sent to the local mock
    //    on the real endpoint's path (the guard reads the e2e host list from the env, like the e2e server does).
    process.env.WEBSULI_E2E = "1";
    process.env.PUSH_E2E_EXTRA_HOSTS = E2E_PUSH_HOSTS;
    const payload = JSON.stringify({ title: "E2E push értesítés", body: "böngészős próba", tag: "e2e-push", data: { url: "/" } });
    const result = await deliverPush(rows, payload, {
      send: async (s, p) => {
        const d = webPush.generateRequestDetails(s, p, { vapidDetails: { subject: "mailto:e2e@websuli.example", publicKey, privateKey }, TTL: 60 });
        const r = await fetch(`${mock.origin}${new URL(d.endpoint).pathname}`, { method: d.method, headers: d.headers as Record<string, string>, body: d.body });
        if (r.status >= 400) throw Object.assign(new Error(`push service ${r.status}`), { statusCode: r.status });
      },
      remove: async () => { throw new Error("no removal expected"); },
      log: () => undefined,
    });
    expect(result).toMatchObject({ sent: 1, failed: 0, skipped: 0, removed: 0, total: 1 });
    expect(mock.hits).toHaveLength(1);
    const hit = mock.hits[0];
    expect(hit.path).toBe(endpoint.pathname);
    expect(hit.headers["content-encoding"]).toBe("aes128gcm");
    expect(hit.headers.ttl).toBe("60");
    // aes128gcm: 86-byte header (salt, record size, key id = 65-byte sender key) + ciphertext + 16-byte tag, never the plaintext.
    expect(hit.bodyBytes).toBeGreaterThanOrEqual(86 + Buffer.byteLength(payload) + 16);
    const auth = /^vapid t=([^,]+), k=(.+)$/.exec(String(hit.headers.authorization ?? ""));
    expect(auth, String(hit.headers.authorization)).toBeTruthy();
    expect(auth![2]).toBe(publicKey);
    const jwt = verifyVapidJwt(auth![1], publicKey);
    expect(jwt.valid).toBe(true);
    expect(jwt.header.alg).toBe("ES256");
    expect(jwt.claims.aud).toBe(endpoint.origin);
    expect(Number(jwt.claims.exp)).toBeGreaterThan(Date.now() / 1000);

    // 4) The browser's push event: the app service worker shows the notification.
    await expect.poll(() => registrations.find((r) => r.scopeURL === `${origin}/`)?.registrationId ?? null).not.toBeNull();
    const registrationId = registrations.find((r) => r.scopeURL === `${origin}/`)!.registrationId;
    await cdp.send("ServiceWorker.deliverPushMessage", { origin, registrationId, data: payload });
    await expect.poll(() => page.evaluate(async () => (await (await navigator.serviceWorker.ready).getNotifications()).map((n) => `${n.title}|${n.body}|${n.tag}`)),
      { timeout: 15_000 }).toContain("E2E push értesítés|böngészős próba|e2e-push");

    // 5) Unsubscribe removes the row.
    const gone = await post("/api/push/unsubscribe", { endpoint: sub.json.endpoint });
    expect(gone.status, gone.text).toBe(200);
    expect((await pool.query("SELECT 1 FROM push_subscriptions WHERE endpoint = $1", [sub.json.endpoint])).rowCount).toBe(0);
  } finally {
    if (savedEnv.e2e === undefined) delete process.env.WEBSULI_E2E; else process.env.WEBSULI_E2E = savedEnv.e2e;
    if (savedEnv.hosts === undefined) delete process.env.PUSH_E2E_EXTRA_HOSTS; else process.env.PUSH_E2E_EXTRA_HOSTS = savedEnv.hosts;
    await pool.end();
    await mock.close();
    await ctx.close();
    rmSync(profile, { recursive: true, force: true });
  }
});
