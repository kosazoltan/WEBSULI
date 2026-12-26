// P-054 J3 (docs/specs/2026-12-02-or-j3-resend-webhook.md): signed Resend (Svix) webhook — synthetic contract test.
import test from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { readFileSync } from "node:fs";
import { classifyResendEvent, errorLabel, handleResendWebhook, maskEmail, verifySvixSignature, type ResendWebhookStore } from "../server/email/resend-webhook";

const KEY = Buffer.from("websuli-test-signing-key-32bytes!");
const SECRET = `whsec_${KEY.toString("base64")}`;
const NOW = 1_800_000_000;

function sign(body: string, id = "msg_1", ts = String(NOW), key = KEY) {
  return { "svix-id": id, "svix-timestamp": ts, "svix-signature": `v1,${createHmac("sha256", key).update(`${id}.${ts}.${body}`).digest("base64")}` };
}

function memoryStore() {
  const calls: Array<{ email: string; kind: string; resendId: string | null }> = [];
  const seen = new Set<string>();
  const store: ResendWebhookStore = {
    async suppress(email, kind, resendId) {
      const key = `${email}|${kind}|${resendId}`;
      if (seen.has(key)) return false;
      seen.add(key); calls.push({ email, kind, resendId }); return true;
    },
  };
  return { store, calls };
}

const bounced = (type?: string, to: string[] = ["Tanulo@Pelda.HU"]) => JSON.stringify({
  type: "email.bounced", created_at: "2026-12-02T10:00:00Z",
  data: { email_id: "em_1", to, subject: "Napi lecke", bounce: type ? { type, subType: "General", message: "x" } : undefined },
});

test("verifySvixSignature: a helyesen aláírt üzenet elfogadva, a rossz kulccsal aláírt 401", () => {
  const body = bounced("Permanent");
  const h = sign(body);
  assert.deepEqual(verifySvixSignature({ secret: SECRET, id: h["svix-id"], timestamp: h["svix-timestamp"], signature: h["svix-signature"], body, nowSec: NOW }), { ok: true });
  const bad = sign(body, "msg_1", String(NOW), Buffer.from("another-key-another-key-another!!"));
  const r = verifySvixSignature({ secret: SECRET, id: bad["svix-id"], timestamp: bad["svix-timestamp"], signature: bad["svix-signature"], body, nowSec: NOW });
  assert.equal(r.ok, false); assert.equal(r.ok === false && r.status, 401);
});

test("verifySvixSignature: több aláírásból egy jó elég; hiányzó fejléc 401; ±5 percen kívüli időbélyeg 400", () => {
  const body = "{}";
  const h = sign(body);
  assert.equal(verifySvixSignature({ secret: SECRET, id: "msg_1", timestamp: String(NOW), signature: `v1,AAAA ${h["svix-signature"]}`, body, nowSec: NOW }).ok, true);
  const missing = verifySvixSignature({ secret: SECRET, id: undefined, timestamp: String(NOW), signature: h["svix-signature"], body, nowSec: NOW });
  assert.equal(missing.ok === false && missing.status, 401);
  const old = sign(body, "msg_1", String(NOW - 301));
  const stale = verifySvixSignature({ secret: SECRET, id: "msg_1", timestamp: old["svix-timestamp"], signature: old["svix-signature"], body, nowSec: NOW });
  assert.equal(stale.ok === false && stale.status, 400);
  // A megváltoztatott törzs ugyanazzal az aláírással nem fogadható el.
  const tampered = verifySvixSignature({ secret: SECRET, id: "msg_1", timestamp: String(NOW), signature: h["svix-signature"], body: "{ }", nowSec: NOW });
  assert.equal(tampered.ok, false);
});

test("classifyResendEvent: kemény visszapattanás és panasz tiltás, átmeneti csak napló, más esemény ignored", () => {
  assert.deepEqual(classifyResendEvent(JSON.parse(bounced("Permanent"))), { action: "suppress", kind: "bounced", recipients: ["tanulo@pelda.hu"], resendId: "em_1" });
  assert.deepEqual(classifyResendEvent(JSON.parse(bounced())), { action: "suppress", kind: "bounced", recipients: ["tanulo@pelda.hu"], resendId: "em_1" });
  assert.equal(classifyResendEvent(JSON.parse(bounced("Transient"))).action, "log");
  const complained = { type: "email.complained", data: { email_id: "em_2", to: "szulo@example.com" } };
  assert.deepEqual(classifyResendEvent(complained), { action: "suppress", kind: "complained", recipients: ["szulo@example.com"], resendId: "em_2" });
  assert.equal(classifyResendEvent({ type: "email.delivered", data: { to: ["a@pelda.hu"] } }).action, "ignore");
  // Érvénytelen címet nem tiltunk.
  assert.deepEqual(classifyResendEvent(JSON.parse(bounced("Permanent", ["nem-cim", " x@pelda.hu "]))), { action: "suppress", kind: "bounced", recipients: ["x@pelda.hu"], resendId: "em_1" });
});

test("maskEmail: a napló nem tartalmazza a teljes címet", () => {
  assert.equal(maskEmail("tanulo@pelda.hu"), "t***@pelda.hu");
  assert.equal(maskEmail("x"), "***");
});

test("handleResendWebhook: titok nélkül 503, és semmi nem íródik", async () => {
  const { store, calls } = memoryStore();
  const body = bounced("Permanent");
  const r = await handleResendWebhook({ headers: sign(body), body }, { secret: undefined, store, now: () => NOW * 1000 });
  assert.equal(r.status, 503); assert.equal(calls.length, 0);
});

test("handleResendWebhook: rossz aláírás 401, hibás JSON 400 — írás nélkül", async () => {
  const { store, calls } = memoryStore();
  const body = bounced("Permanent");
  const r = await handleResendWebhook({ headers: { ...sign(body), "svix-signature": "v1,AAAA" }, body }, { secret: SECRET, store, now: () => NOW * 1000 });
  assert.equal(r.status, 401);
  const notJson = "nem json";
  const r2 = await handleResendWebhook({ headers: sign(notJson), body: notJson }, { secret: SECRET, store, now: () => NOW * 1000 });
  assert.equal(r2.status, 400); assert.equal(calls.length, 0);
});

test("handleResendWebhook: kemény visszapattanás tiltja a címet, maszkolt értesítéssel; ismétlés idempotens", async () => {
  const { store, calls } = memoryStore();
  const logs: string[] = [];
  const body = bounced("Permanent");
  const deps = { secret: SECRET, store, now: () => NOW * 1000, log: (m: string) => logs.push(m) };
  const r = await handleResendWebhook({ headers: sign(body), body }, deps);
  assert.equal(r.status, 200); assert.deepEqual(r.body, { ok: true, action: "suppressed", recipients: 1 });
  assert.deepEqual(calls, [{ email: "tanulo@pelda.hu", kind: "bounced", resendId: "em_1" }]);
  assert.ok(logs.some(l => l.includes("[RESEND-WEBHOOK]") && l.includes("t***@pelda.hu")));
  assert.ok(logs.every(l => !l.includes("tanulo@pelda.hu")));
  const again = await handleResendWebhook({ headers: sign(body, "msg_2"), body }, deps);
  assert.equal(again.status, 200); assert.equal(calls.length, 1);
});

test("handleResendWebhook: átmeneti visszapattanás és ismeretlen esemény nem tilt", async () => {
  const { store, calls } = memoryStore();
  const t = bounced("Transient");
  assert.deepEqual((await handleResendWebhook({ headers: sign(t), body: t }, { secret: SECRET, store, now: () => NOW * 1000, log: () => {} })).body, { ok: true, action: "logged", recipients: 1 });
  const d = JSON.stringify({ type: "email.delivered", data: { email_id: "em_3", to: ["a@pelda.hu"] } });
  assert.deepEqual((await handleResendWebhook({ headers: sign(d), body: d }, { secret: SECRET, store, now: () => NOW * 1000, log: () => {} })).body, { ok: true, action: "ignored", recipients: 0 });
  assert.equal(calls.length, 0);
});

test("review #783: a hibanapló csak az osztályt és a kódot írja, az üzenetet (SQL-paraméterek, cím) nem", () => {
  const dbError = Object.assign(new Error("Failed query: ... params: tanulo@pelda.hu,bounced"), { name: "DrizzleQueryError", cause: { code: "23505" } });
  assert.equal(errorLabel(dbError), "DrizzleQueryError (23505)");
  assert.ok(!errorLabel(dbError).includes("@"));
  assert.equal(errorLabel("x"), "ismeretlen hiba");
});

test("review #783: a tiltás tranzakciója az ellenőrzés ELŐTT eseménykulcsos advisory zárat vesz (párhuzamos kézbesítés)", () => {
  const src = readFileSync(new URL("../server/email/resend-webhook.ts", import.meta.url), "utf8");
  const lock = src.indexOf("pg_advisory_xact_lock"), check = src.indexOf("SELECT 1 FROM email_logs");
  assert.ok(lock > 0 && check > lock);
});

test("P054-J3-DOMAINSZURO: csak a saját feladótartomány eseménye tilt; ismeretlen feladójú vagy tartomány nélküli beállításnál a régi viselkedés", async () => {
  const event = (from?: string) => JSON.stringify({ type: "email.bounced", data: { email_id: "em_9", to: ["szulo@example.com"], ...(from ? { from } : {}), bounce: { type: "Permanent" } } });
  const run = async (from: string | undefined, sender: string | undefined) => {
    const { store, calls } = memoryStore();
    const body = event(from);
    const r = await handleResendWebhook({ headers: sign(body), body }, { secret: SECRET, store, sender, now: () => NOW * 1000, log: () => undefined });
    return [r.status, r.body.action, calls.length];
  };
  const own = "WEBSULI <noreply@websuli.vip>";
  assert.deepEqual(await run("WEBSULI <noreply@websuli.vip>", own), [200, "suppressed", 1]);
  assert.deepEqual(await run("noreply@WebSuli.VIP", own), [200, "suppressed", 1], "másik saját feladó, kis-nagybetű");
  assert.deepEqual(await run("Másik projekt <info@masik.example>", own), [200, "foreign-sender", 0]);
  assert.deepEqual(await run("info@websuli.vip.example", own), [200, "foreign-sender", 0]);
  assert.deepEqual(await run(undefined, own), [200, "suppressed", 1]);
  assert.deepEqual(await run("info@masik.example", undefined), [200, "suppressed", 1]);
});
