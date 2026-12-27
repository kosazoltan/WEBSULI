/**
 * Leiratkozás (docs/specs/2026-12-27-leiratkozas.md) L1, L3: eldobható PostgreSQL, a szerverrel azonos útvonalak, valódi HTTP. A Resend
 * HTTP-hívását helyettes fogadja, valódi levél nem megy.
 */
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { Client, dbPool, startApp } from "./support/authz-db-harness";

Object.assign(process.env, { RESEND_API_KEY: "re_teszt", RESEND_FROM_EMAIL: "WEBSULI <noreply@websuli.vip>", FRONTEND_URL: "https://websuli.vip", PLAYER_ACCOUNTS: "on", FAMILY_ACCOUNTS: "on" });
const { storage } = await import("../server/storage");
const { unsubscribeToken } = await import("../server/email/unsubscribe");
const { learnerLinkSecret } = await import("../server/lib/learner-token");
const { sendAdminNotification, sendNewMaterialNotification } = await import("../server/resend");
const { isEmailListMember } = await import("../server/gameScoreService");
const { resultRecipientsFor } = await import("../server/result-recipients");

const MAIL = "leiratkozo@example.com", OTHER = "marado@example.com";
const q = async <T = Record<string, unknown>>(text: string, params: unknown[] = []) => (await dbPool.query(text, params)).rows as T[];
const token = (email: string) => unsubscribeToken(email, learnerLinkSecret()!);
const actives = async () => ({
  extras: (await storage.getActiveExtraEmails()).map((e) => e.email).filter((e) => /example\.com$/i.test(e)).sort(),
  subs: (await storage.getActiveEmailSubscriptions()).map((s) => s.email).filter((e) => /example\.com$/i.test(e)).sort(),
  parent: (await resultRecipientsFor("leir-gyerek")).recipients.map((r) => r.to),
});
let app: Awaited<ReturnType<typeof startApp>>;
let guest: Client;

before(async () => {
  app = await startApp();
  guest = new Client(app.base);
  await q(`INSERT INTO html_files (id, title, content, classroom) VALUES ('leir-file', 'Törtek', '<p>x</p>', 5)`);
  await q(`INSERT INTO users (id, email) VALUES ('leir-user', $1), ('leir-user2', $2)`, [MAIL, OTHER]);
  await q(`INSERT INTO email_subscriptions (user_id, email, classrooms, is_subscribed) VALUES ('leir-user', $1, ARRAY[5], true), ('leir-user2', $2, ARRAY[5], true)`, [MAIL, OTHER]);
  await q(`INSERT INTO extra_email_addresses (email, classrooms, student_name) VALUES ('Leiratkozo@Example.com', ARRAY[5], NULL), ($1, ARRAY[5], NULL), ('Tanulo@Example.org', ARRAY[5], 'Próba Panna')`, [OTHER]);
  await q(`INSERT INTO player_accounts (id, email, email_verified_at) VALUES ('leir-szulo', $1, now())`, [MAIL]);
  await q(`INSERT INTO families (id, owner_account_id, result_emails) VALUES ('leir-csalad', 'leir-szulo', true)`);
  await q(`INSERT INTO learners (id, name, grade, family_managed) VALUES ('leir-gyerek', 'Villám Róka', 5, true)`);
  await q(`INSERT INTO family_children (family_id, learner_id) VALUES ('leir-csalad', 'leir-gyerek')`);
});
after(async () => { await app.close(); await dbPool.end(); });

describe("leiratkozás", () => {
  it("L1: az értesítő a szolgáltatónak linkkel és fejlécekkel megy, az adminlevél nélkülük", async () => {
    const calls: Array<{ to: string[]; html: string; headers?: Record<string, string> }> = [];
    const real = globalThis.fetch;
    globalThis.fetch = (async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
      if (!String(input instanceof Request ? input.url : input).startsWith("https://api.resend.com/")) return real(input, init);
      calls.push(JSON.parse(String(init?.body)));
      return new Response(JSON.stringify({ id: "em_1" }), { status: 200, headers: { "Content-Type": "application/json" } });
    }) as typeof fetch;
    try {
      await sendNewMaterialNotification(MAIL, "Panna", "Törtek", null, "leir-file");
      await sendAdminNotification("Napi", "<p>Napi</p>", MAIL, { quiet: true, notice: true });
      await sendAdminNotification("Admin", "<p>Admin</p>", OTHER, { quiet: true });
      await sendNewMaterialNotification("tanulo@example.org", "Panna", "Törtek", null, "leir-file");
    } finally { globalThis.fetch = real; }
    assert.equal(calls.length, 4);
    for (const mail of calls.slice(0, 2)) {
      assert.ok(mail.html.includes(`https://websuli.vip/leiratkozas#t=${token(MAIL)}`));
      assert.deepEqual(mail.headers, { "List-Unsubscribe": `<https://websuli.vip/api/email/unsubscribe?t=${token(MAIL)}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" });
      assert.doesNotMatch(mail.html, /platformon belül/);
    }
    assert.deepEqual([calls[2]!.html, calls[2]!.headers], ["<p>Admin</p>", undefined]);
    // A név szerint felvett tanuló nem kap linket: a leállítást a szülő kéri.
    assert.doesNotMatch(calls[3]!.html, /leiratkozas/);
    assert.match(calls[3]!.html, /A leveleket a szülő kérésére állítjuk le/);
    assert.equal(calls[3]!.headers, undefined);
  });

  it("L3: a levelező CSRF-token nélküli kérése mindhárom listán csak ezt a címet kapcsolja ki; ismétlésre is sikeres", async () => {
    assert.deepEqual(await actives(), { extras: ["Leiratkozo@Example.com", OTHER].sort(), subs: [MAIL, OTHER], parent: [MAIL] });
    const post = (t: string) => fetch(`${app.base}/api/email/unsubscribe?t=${t}`, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: "List-Unsubscribe=One-Click" });
    assert.equal((await post(`${token(MAIL).slice(0, -1)}`)).status, 400);
    assert.equal((await actives()).parent.length, 1, "hibás link nem ír");
    for (let i = 0; i < 2; i++) assert.equal((await post(token(MAIL))).status, 200);
    assert.deepEqual(await actives(), { extras: [OTHER], subs: [OTHER], parent: [] });
    assert.equal((await post(token("ismeretlen@example.com"))).status, 200, "az ismeretlen cím ugyanazt a választ kapja");
  });

  it("L3: a leiratkozott címet az új feliratkozás-kérés nem kapcsolja vissza, a megerősített igen; a ranglista-jogosultság megmarad", async () => {
    const { mailSwitchedOff } = await import("../server/email/unsubscribe");
    assert.deepEqual([await mailSwitchedOff(MAIL), await mailSwitchedOff(OTHER), await mailSwitchedOff("uj@example.com")], [true, false, false]);
    assert.equal(await isEmailListMember(MAIL), true);
    await guest.fetchCsrf();
    assert.equal((await guest.request("POST", "/api/subscribe-email", { email: "Leiratkozo@Example.com", classrooms: [5] })).status, 200);
    assert.deepEqual((await actives()).extras, [OTHER]);
    await storage.confirmExtraEmail("Leiratkozo@Example.com", [6]);
    assert.deepEqual((await actives()).extras, ["Leiratkozo@Example.com", OTHER].sort());
  });
});
