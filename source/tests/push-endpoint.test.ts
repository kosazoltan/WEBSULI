import assert from "node:assert/strict";
import test from "node:test";
import { createECDH, randomBytes } from "node:crypto";

import {
  MAX_PUSH_ENDPOINT_LENGTH,
  validatePushEndpoint,
  validatePushKeys,
} from "../server/lib/push-endpoint";

/**
 * SSRF guard for POST /api/push/subscribe.
 *
 * The endpoint is public and the URL it stores is later requested by the server
 * (web-push POSTs to it on every notification), so anything outside the real browser
 * push services must be rejected at write time.
 */

test("accepts the real browser push services over HTTPS", () => {
  const valid = [
    "https://updates.push.services.mozilla.com/wpush/v2/abc123",
    "https://fcm.googleapis.com/fcm/send/abc123",
    "https://android.googleapis.com/gcm/send/abc123",
    "https://wns2-par02p.notify.windows.com/w/?token=abc",
    "https://web.push.apple.com/QAbc123",
  ];
  for (const endpoint of valid) {
    assert.equal(validatePushEndpoint(endpoint), new URL(endpoint).toString(), endpoint);
  }
});

test("rejects internal and attacker-controlled hosts", () => {
  const invalid = [
    "https://127.0.0.1/internal",
    "https://localhost:5432/",
    "https://169.254.169.254/latest/meta-data/", // cloud metadata service
    "https://10.0.0.5/admin",
    "https://evil.example/collect",
    // suffix confusion: must not match on a substring
    "https://fcm.googleapis.com.evil.example/fcm/send/x",
    "https://notfcm.googleapis.comevil.example/x",
  ];
  for (const endpoint of invalid) {
    assert.equal(validatePushEndpoint(endpoint), null, endpoint);
  }
});

test("rejects non-HTTPS schemes", () => {
  assert.equal(validatePushEndpoint("http://fcm.googleapis.com/fcm/send/x"), null);
  assert.equal(validatePushEndpoint("file:///etc/passwd"), null);
  assert.equal(validatePushEndpoint("gopher://fcm.googleapis.com/x"), null);
});

test("rejects non-strings, empty values and oversized URLs", () => {
  assert.equal(validatePushEndpoint(undefined), null);
  assert.equal(validatePushEndpoint(null), null);
  assert.equal(validatePushEndpoint(42), null);
  assert.equal(validatePushEndpoint({ toString: () => "https://fcm.googleapis.com/x" }), null);
  assert.equal(validatePushEndpoint("   "), null);
  assert.equal(validatePushEndpoint("not a url"), null);
  const tooLong = `https://fcm.googleapis.com/fcm/send/${"a".repeat(MAX_PUSH_ENDPOINT_LENGTH)}`;
  assert.equal(validatePushEndpoint(tooLong), null);
});

test("push keys must be a well-formed p256dh/auth pair", () => {
  // P-054 J8 review #791: a real P-256 public key (65-byte uncompressed point) + a 16-byte auth secret.
  const ecdh = createECDH("prime256v1");
  ecdh.generateKeys();
  const p256dh = ecdh.getPublicKey().toString("base64url");
  const auth = randomBytes(16).toString("base64url");
  assert.deepEqual(validatePushKeys({ p256dh, auth }), { p256dh, auth });

  assert.equal(validatePushKeys(null), null);
  assert.equal(validatePushKeys("nope"), null);
  assert.equal(validatePushKeys({ p256dh: "ok" }), null);
  assert.equal(validatePushKeys({ p256dh: "", auth: "k8JV" }), null);
  assert.equal(validatePushKeys({ p256dh: "has spaces", auth: "k8JV" }), null);
  assert.equal(validatePushKeys({ p256dh: "a".repeat(201), auth: "k8JV" }), null);
  assert.equal(validatePushKeys({ p256dh: "BEl6", auth: "a".repeat(101) }), null);
});

test("#791 review: non-empty but invalid keys are rejected (auth must be 16 bytes, p256dh a valid P-256 point)", () => {
  const ecdh = createECDH("prime256v1");
  ecdh.generateKeys();
  const p256dh = ecdh.getPublicKey().toString("base64url");
  const auth = randomBytes(16).toString("base64url");
  assert.equal(validatePushKeys({ p256dh: "AA", auth: "AA" }), null);
  assert.equal(validatePushKeys({ p256dh, auth: "AA" }), null);
  assert.equal(validatePushKeys({ p256dh, auth: randomBytes(15).toString("base64url") }), null);
  assert.equal(validatePushKeys({ p256dh: "AA", auth }), null);
  const offCurve = Buffer.alloc(65, 1); offCurve[0] = 4;
  assert.equal(validatePushKeys({ p256dh: offCurve.toString("base64url"), auth }), null);
  assert.equal(validatePushKeys({ p256dh: ecdh.getPublicKey(undefined, "compressed").toString("base64url"), auth }), null);
  // Standard base64 padding is still accepted for the same bytes.
  assert.deepEqual(validatePushKeys({ p256dh, auth: `${auth}==` }), { p256dh, auth: `${auth}==` });
});

// P-054 J8b (docs/specs/2026-12-02-or-j8b-push-bongeszo-e2e.md): the headless test Chromium subscribes at jmt17.google.com. The
// browser e2e may allow extra push hosts via PUSH_E2E_EXTRA_HOSTS, but ONLY in e2e mode; production ignores the variable.
test("PUSH_E2E_EXTRA_HOSTS is honoured only in e2e mode, and HTTPS stays mandatory", () => {
  const saved = { e2e: process.env.WEBSULI_E2E, extra: process.env.PUSH_E2E_EXTRA_HOSTS };
  const ep = "https://jmt17.google.com/fcm/send/abc:def";
  try {
    process.env.PUSH_E2E_EXTRA_HOSTS = "jmt17.google.com";
    delete process.env.WEBSULI_E2E;
    assert.equal(validatePushEndpoint(ep), null, "production must ignore the e2e host list");
    process.env.WEBSULI_E2E = "1";
    assert.equal(validatePushEndpoint(ep), ep);
    assert.equal(validatePushEndpoint("http://jmt17.google.com/fcm/send/x"), null, "http stays rejected");
    assert.equal(validatePushEndpoint("https://evil.jmt17.google.com.attacker.example/x"), null);
    process.env.PUSH_E2E_EXTRA_HOSTS = "";
    assert.equal(validatePushEndpoint(ep), null);
  } finally {
    if (saved.e2e === undefined) delete process.env.WEBSULI_E2E; else process.env.WEBSULI_E2E = saved.e2e;
    if (saved.extra === undefined) delete process.env.PUSH_E2E_EXTRA_HOSTS; else process.env.PUSH_E2E_EXTRA_HOSTS = saved.extra;
  }
});
