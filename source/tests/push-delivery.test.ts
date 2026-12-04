// P-054 J8 (docs/specs/2026-12-02-or-j8-push-e2e.md): web push delivery guard + real encryption end-to-end (no network).
import test from "node:test";
import assert from "node:assert/strict";
import { createECDH, randomBytes } from "node:crypto";
import { createRequire } from "node:module";
import webPush from "web-push";
import { deliverPush, type PushSendDeps, type StoredPushSubscription } from "../server/push-delivery";

// http_ece ships no type declarations; only `decrypt` is used (RFC 8291 aes128gcm, the browser side of web push).
const ece = createRequire(import.meta.url)("http_ece") as { decrypt(body: Buffer, opts: { version: string; privateKey: unknown; authSecret: string }): Buffer };

function browserSubscription(endpoint = "https://fcm.googleapis.com/fcm/send/teszt-1") {
  const ecdh = createECDH("prime256v1");
  ecdh.generateKeys();
  const auth = randomBytes(16);
  return { ecdh, auth, sub: { endpoint, keys: { p256dh: ecdh.getPublicKey().toString("base64url"), auth: auth.toString("base64url") } } };
}

test("e2e: a valódi web-push titkosítás a feliratkozó kulcsával visszafejthető, a fejlécben VAPID", async () => {
  const browser = browserSubscription();
  const vapid = webPush.generateVAPIDKeys();
  const delivered: Array<{ endpoint: string; headers: Record<string, string>; body: Buffer }> = [];
  const deps: PushSendDeps = {
    // The fake push service receives exactly what web-push would POST.
    send: async (sub, payload) => {
      const d = webPush.generateRequestDetails(sub, payload, { vapidDetails: { subject: "mailto:push@example.com", publicKey: vapid.publicKey, privateKey: vapid.privateKey } });
      delivered.push({ endpoint: d.endpoint, headers: d.headers as Record<string, string>, body: d.body as Buffer });
    },
    remove: async () => assert.fail("nem törölhet"),
  };
  const payload = JSON.stringify({ title: "Új lecke", body: "A talaj", data: { url: "/lecke/1" } });
  const r = await deliverPush([browser.sub], payload, deps);
  assert.deepEqual(r, { sent: 1, failed: 0, skipped: 0, removed: 0, total: 1 });
  assert.equal(delivered[0].endpoint, browser.sub.endpoint);
  assert.match(delivered[0].headers.Authorization, /^vapid t=[\w-]+\.[\w-]+\.[\w-]+, k=[\w-]+$/);
  const plain = ece.decrypt(delivered[0].body, { version: "aes128gcm", privateKey: browser.ecdh, authSecret: browser.auth.toString("base64url") });
  assert.equal(plain.toString("utf8"), payload);
});

const okKeys = () => browserSubscription().sub.keys;

test("küldéskori őr: nem engedélylistás, http vagy hibás kulcsú sor → nincs küldés, a sor törlődik", async () => {
  const sent: string[] = [], removed: string[] = [];
  const deps: PushSendDeps = { send: async (s) => { sent.push(s.endpoint); }, remove: async (e) => { removed.push(e); }, log: () => {} };
  const subs: StoredPushSubscription[] = [
    { endpoint: "https://fcm.googleapis.com/fcm/send/jo", keys: okKeys() },
    { endpoint: "https://169.254.169.254/latest/meta-data", keys: okKeys() },
    { endpoint: "http://fcm.googleapis.com/fcm/send/http", keys: okKeys() },
    { endpoint: "https://updates.push.services.mozilla.com/wpush/v2/x", keys: { p256dh: "", auth: "x" } },
  ];
  const r = await deliverPush(subs, "{}", deps);
  assert.deepEqual(sent, ["https://fcm.googleapis.com/fcm/send/jo"]);
  assert.deepEqual(r, { sent: 1, failed: 0, skipped: 3, removed: 3, total: 4 });
  assert.deepEqual(removed.sort(), [subs[1].endpoint, subs[2].endpoint, subs[3].endpoint].sort());
});

test("410 és 404 → a feliratkozás törlődik; 500 → failed, megmarad", async () => {
  const removed: string[] = [];
  const err = (statusCode: number) => Object.assign(new Error(`HTTP ${statusCode}`), { statusCode });
  const codes: Record<string, number> = { a: 410, b: 404, c: 500 };
  const deps: PushSendDeps = {
    send: async (s) => { const code = codes[s.endpoint.slice(-1)]; if (code) throw err(code); },
    remove: async (e) => { removed.push(e); }, log: () => {},
  };
  const subs = ["a", "b", "c", "d"].map(k => ({ endpoint: `https://fcm.googleapis.com/fcm/send/${k}`, keys: okKeys() }));
  const r = await deliverPush(subs, "{}", deps);
  assert.deepEqual(r, { sent: 1, failed: 3, skipped: 0, removed: 2, total: 4 });
  assert.deepEqual(removed.sort(), [subs[0].endpoint, subs[1].endpoint]);
});

test("a párhuzamos küldések száma nem lépi túl a korlátot", async () => {
  let active = 0, peak = 0;
  const deps: PushSendDeps = {
    send: async () => { active++; peak = Math.max(peak, active); await new Promise(r => setTimeout(r, 5)); active--; },
    remove: async () => {}, log: () => {},
  };
  const subs = Array.from({ length: 20 }, (_, i) => ({ endpoint: `https://fcm.googleapis.com/fcm/send/${i}`, keys: okKeys() }));
  const r = await deliverPush(subs, "{}", deps, { concurrency: 3 });
  assert.equal(r.sent, 20);
  assert.ok(peak <= 3, `csúcs: ${peak}`);
});

test("#791 review: a sikertelen törlés nem számít törlésnek, a napló nem állít törlést, és nincs benne végpont-token", async () => {
  const logs: string[] = [];
  const err = (statusCode: number) => Object.assign(new Error(`HTTP ${statusCode}`), { statusCode });
  const deps: PushSendDeps = {
    send: async () => { throw err(410); },
    remove: async () => { throw new Error("db down"); },
    log: (m) => { logs.push(m); },
  };
  const secret = "titkos-vegpont-token-123";
  const subs: StoredPushSubscription[] = [
    { endpoint: `https://fcm.googleapis.com/fcm/send/${secret}`, keys: okKeys() },
    { endpoint: `https://updates.push.services.mozilla.com/wpush/v2/${secret}`, keys: { p256dh: "AA", auth: "AA" } },
  ];
  const r = await deliverPush(subs, "{}", deps);
  assert.deepEqual(r, { sent: 0, failed: 1, skipped: 1, removed: 0, total: 2 });
  assert.ok(logs.every(m => !m.includes(secret)), logs.join(" | "));
  assert.ok(logs.some(m => /törlés sikertelen/.test(m)), logs.join(" | "));
  assert.ok(!logs.some(m => /— nincs küldés, törölve/.test(m)), logs.join(" | "));
});

test("#791 review: érvénytelen tárolt sor sikeres törlése a removed-ben is látszik", async () => {
  const removed: string[] = [];
  const deps: PushSendDeps = { send: async () => {}, remove: async (e) => { removed.push(e); }, log: () => {} };
  const r = await deliverPush([{ endpoint: "https://169.254.169.254/x", keys: okKeys() }], "{}", deps);
  assert.deepEqual(r, { sent: 0, failed: 0, skipped: 1, removed: 1, total: 1 });
  assert.equal(removed.length, 1);
});
