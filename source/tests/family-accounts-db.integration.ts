/**
 * Előfizetés S2a (docs/specs/2026-12-26-elofizetes-s2a-csaladi-fiok.md): családi fiók eldobható PostgreSQL-en, a szerverrel azonos
 * útvonal-felcsatolással, valódi HTTP-n (süti, CSRF-token, munkamenet-tár). Az A1–A8 jelölés a terv elfogadási kritériumaira utal.
 */
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { Client, dbPool, startApp } from "./support/authz-db-harness";

const { codeHash, deleteLimitHash, emailHash, generateLinkToken, limitHash, linkHash, playerAuthKey, purposeEmailHash } = await import("../server/player/codes");
const { createPlayerStore } = await import("../server/player/store");
const { familyAccountsEnabled } = await import("../server/player/family-routes");
const { syncLearners } = await import("../server/learners");
const { buildLearnerReports } = await import("../server/learner-reports");

type Child = { id: string; name: string; grade: number };
type Body = { family?: { children: Child[] } | null; child?: Child; code?: string };
const CONSENT = { terms: true, privacy: true, guardian: true };
const q = async <T = Record<string, unknown>>(sql: string, params: unknown[] = []) => (await dbPool.query(sql, params)).rows as T[];
let app: Awaited<ReturnType<typeof startApp>>;

async function insertCode(email: string, hash: string, limit: string, code: string) {
  await createPlayerStore(dbPool).insertCode({ emailNormalized: email, emailHash: hash, limitHash: limit, codeHash: code, linkHash: linkHash(playerAuthKey(), generateLinkToken()) });
}
/** Szülő valódi e-mailes kódbeváltással. */
async function login(email: string): Promise<Client> {
  const key = playerAuthKey(), hash = emailHash(key, email);
  await insertCode(email, hash, limitHash(key, email), codeHash(key, hash, "24682468"));
  const client = new Client(app.base);
  const r = await client.request("POST", "/api/player/auth/verify", { kind: "code", email, code: "24682468" });
  assert.equal(r.status, 200, r.text);
  await client.fetchCsrf();
  return client;
}
const call = async (c: Client, method: string, path: string, body?: unknown) => {
  const r = await c.request(method, `/api/player/family${path}`, body);
  return { status: r.status, body: r.json as Body };
};
async function parent(email: string, ...names: string[]): Promise<{ client: Client; ids: string[] }> {
  const client = await login(email);
  assert.equal((await call(client, "POST", "", CONSENT)).status, 200);
  const ids: string[] = [];
  for (const name of names) {
    const r = await call(client, "POST", "/children", { name, grade: 3 });
    assert.equal(r.status, 201);
    ids.push(r.body.child!.id);
  }
  return { client, ids };
}

before(async () => {
  process.env.PLAYER_ACCOUNTS = "on";
  process.env.FAMILY_ACCOUNTS = "on";
  app = await startApp();
});
after(async () => { await app.close(); await dbPool.end(); });

describe("családi fiók", () => {
  it("A1: kikapcsolva 404; élesben „tervezet” jogi szöveggel a kapcsoló hatástalan", async () => {
    const client = await login("a1@example.com");
    process.env.FAMILY_ACCOUNTS = "off";
    try {
      for (const [method, path] of [["GET", ""], ["POST", ""], ["POST", "/children"], ["PATCH", "/children/x"], ["DELETE", "/children/x"]] as const) {
        assert.equal((await call(client, method, path, method === "GET" ? undefined : {})).status, 404, `${method} ${path}`);
      }
    } finally { process.env.FAMILY_ACCOUNTS = "on"; }
    const live = { NODE_ENV: "production", FAMILY_ACCOUNTS: "on" };
    assert.equal(familyAccountsEnabled(live), false);
    assert.equal(familyAccountsEnabled(live, { terms: "2027-02-01", privacy: "2027-02-01", guardian: "tervezet" }), false);
    assert.equal(familyAccountsEnabled(live, { terms: "2027-02-01", privacy: "2027-02-01", guardian: "2027-02-01" }), true);
    assert.equal(familyAccountsEnabled({ NODE_ENV: "production" }, {}), false, "alapból KI");
  });

  it("A2: mindhárom nyilatkozat kell; az ismételt nyitás nem hoz létre másik családot", async () => {
    const client = await login("a2@example.com");
    for (const body of [{}, { ...CONSENT, guardian: false }, { terms: true, privacy: true }, { ...CONSENT, extra: 1 }]) {
      assert.equal((await call(client, "POST", "", body)).body.code, "CONSENT_REQUIRED");
    }
    assert.equal((await call(client, "POST", "/children", { name: "Panni", grade: 3 })).body.code, "NO_FAMILY");
    assert.equal((await call(client, "GET", "")).body.family, null);
    const opened = await Promise.all([1, 2, 3].map(() => call(client, "POST", "", CONSENT)));
    assert.deepEqual(opened.map((r) => r.status), [200, 200, 200]);
    const rows = await q(`SELECT f.id, s.kind, s.version FROM families f JOIN player_accounts p ON p.id = f.owner_account_id JOIN family_consents s ON s.family_id = f.id WHERE p.email = 'a2@example.com' ORDER BY s.kind`);
    assert.deepEqual(rows.map((r) => r.kind), ["guardian", "privacy", "terms"]);
    assert.equal(new Set(rows.map((r) => r.id)).size, 1);
  });

  it("A3: azonos becenév két családban két profil, és egyik sem kerül az admin tanulók közé", async () => {
    // Az admin címlistán ugyanilyen nevű tanuló van — a szinkron korábban név szerint a családi gyerekhez kötötte volna.
    const [one, two] = [await parent("a3-1@example.com", "Bendegúz"), await parent("a3-2@example.com", "Bendegúz")];
    assert.notEqual(one.ids[0], two.ids[0]);
    await q(`INSERT INTO extra_email_addresses (email, student_name, classrooms) VALUES ('admin-lista@example.com', 'Bendegúz', '{5}')`);
    await syncLearners();
    const [linked] = await q<{ learner_id: string; grade: number }>(`SELECT e.learner_id, l.grade FROM extra_email_addresses e JOIN learners l ON l.id = e.learner_id WHERE e.email = 'admin-lista@example.com'`);
    assert.ok(linked && ![one.ids[0], two.ids[0]].includes(linked.learner_id), "az admin tanuló külön profil");
    assert.equal((await call(one.client, "GET", "")).body.family!.children[0]!.grade, 3, "a szinkron nem írta át a családi gyerek évfolyamát");
    const listed = (await buildLearnerReports()).filter((l) => l.name === "Bendegúz").map((l) => l.id);
    assert.deepEqual(listed, [linked.learner_id]);
    await assert.rejects(q(`INSERT INTO learners (name, grade) VALUES ('BENDEGÚZ', 5)`), /learners_admin_name_lower_unique/, "az admin tanulók neve továbbra is egyedi");
  });

  it("A4: más család gyereke nem módosítható és nem törölhető", async () => {
    const [mine, other] = [await parent("a4-1@example.com", "Csongor"), await parent("a4-2@example.com", "Tünde")];
    const id = mine.ids[0]!;
    for (const target of [id, "nincs-ilyen"]) {
      assert.equal((await call(other.client, "PATCH", `/children/${target}`, { name: "Atvett" })).status, 404);
      assert.equal((await call(other.client, "DELETE", `/children/${target}`, { confirm: true })).status, 404);
    }
    assert.deepEqual((await call(mine.client, "GET", "")).body.family!.children, [{ id, name: "Csongor", grade: 3 }]);
    // Admin tanuló sem érhető el ezen az úton.
    const [admin] = await q<{ id: string }>(`INSERT INTO learners (name, grade) VALUES ('Admin tanuló', 4) RETURNING id`);
    assert.equal((await call(mine.client, "DELETE", `/children/${admin!.id}`, { confirm: true })).status, 404);
    assert.equal((await q(`SELECT 1 FROM learners WHERE id = $1`, [admin!.id])).length, 1);
  });

  it("A5: legfeljebb 4 gyerek és egyedi becenév, párhuzamos kérésnél is; hibás adat elutasítva", async () => {
    const { client, ids } = await parent("a5@example.com", "Ágnes");
    const same = await Promise.all([1, 2, 3].map(() => call(client, "POST", "/children", { name: "Botond", grade: 2 })));
    assert.deepEqual(same.map((r) => r.status).sort(), [201, 409, 409]);
    assert.equal((await call(client, "POST", "/children", { name: " áGNES ", grade: 2 })).body.code, "NAME_TAKEN");
    const many = await Promise.all(["Cili", "Dani", "Emma", "Feri"].map((name) => call(client, "POST", "/children", { name, grade: 1 })));
    assert.equal(many.filter((r) => r.status === 201).length, 2);
    assert.ok(many.filter((r) => r.status !== 201).every((r) => r.body.code === "LIMIT"));
    assert.equal((await call(client, "GET", "")).body.family!.children.length, 4);
    for (const [body, code] of [[{ grade: 0 }, "BAD_GRADE"], [{ grade: 13 }, "BAD_GRADE"], [{ grade: 2.5 }, "BAD_GRADE"], [{ name: "a@example.com" }, "BAD_NAME"], [{}, "BAD_REQUEST"], [{ id: "x" }, "BAD_REQUEST"]] as const) {
      assert.equal((await call(client, "PATCH", `/children/${ids[0]}`, body)).body.code, code, JSON.stringify(body));
    }
    assert.deepEqual((await call(client, "PATCH", `/children/${ids[0]}`, { grade: 12 })).body.child, { id: ids[0], name: "Ágnes", grade: 12 });
    assert.equal((await call(client, "PATCH", `/children/${ids[0]}`, { name: "botond" })).body.code, "NAME_TAKEN");
    assert.equal((await call(client, "DELETE", `/children/${ids[0]}`, {})).body.code, "CONFIRM_REQUIRED");
    assert.equal((await call(client, "DELETE", `/children/${ids[0]}`, { confirm: true })).status, 200);
    assert.equal((await call(client, "POST", "/children", { name: "Ágnes", grade: 5 })).status, 201, "törlés után a hely és a név szabad");
  });

  it("A6, A7: az adatletöltés teljes; a fióktörlés a családot és a tevékenységet viszi, mást nem", async () => {
    const email = "a6@example.com";
    const [mine, other] = [await parent(email, "Hanna"), await parent("a6-masik@example.com", "Ivett")];
    for (const id of [mine.ids[0], other.ids[0]]) await q(`INSERT INTO learner_activity (learner_id, kind, percent, summary) VALUES ($1, 'result', 80, 'Törtek')`, [id]);

    const exported = (await mine.client.request("POST", "/api/player/export", {})).json as { family: { consents: unknown[]; children: Array<{ name: string; activity: Array<{ percent: number; summary: string }> }> } };
    assert.equal(exported.family.consents.length, 3);
    assert.deepEqual(exported.family.children.map((c) => [c.name, c.activity.map((a) => [a.percent, a.summary])]), [["Hanna", [[80, "Törtek"]]]]);
    assert.ok(!JSON.stringify(exported).includes("Ivett") && !JSON.stringify(exported).includes(mine.ids[0]!));

    // A közvetlen fióktörlést az adatbázis is megtagadja: gazdátlan gyerekprofil nem maradhat.
    await assert.rejects(q(`DELETE FROM player_accounts WHERE email = $1`, [email]), /families_owner_account_id_player_accounts_id_fk/);
    const key = playerAuthKey(), hash = purposeEmailHash(key, email, "delete");
    await insertCode(email, hash, deleteLimitHash(key, email), codeHash(key, hash, "del:13571357"));
    const deleted = await mine.client.request("POST", "/api/player/account/delete", { confirm: "TÖRLÖM", code: "13571357" });
    assert.equal(deleted.status, 200, deleted.text);
    const left = await q<{ id: string }>(`SELECT id FROM learners WHERE id = ANY($1)`, [[mine.ids[0], other.ids[0]]]);
    assert.deepEqual(left.map((l) => l.id), [other.ids[0]]);
    assert.deepEqual((await q<{ learner_id: string }>(`SELECT learner_id FROM learner_activity WHERE learner_id = ANY($1)`, [[mine.ids[0], other.ids[0]]])).map((a) => a.learner_id), [other.ids[0]]);
    assert.equal((await q(`SELECT 1 FROM player_accounts WHERE email = $1`, [email])).length, 0);
  });

  it("A8: belépés nélkül 401, tiltott fióknak 403", async () => {
    const guest = new Client(app.base);
    await guest.fetchCsrf();
    assert.equal((await call(guest, "GET", "")).status, 401);
    assert.equal((await call(guest, "POST", "/children", { name: "Janka", grade: 1 })).status, 401);
    const { client } = await parent("a8@example.com", "Janka");
    await q(`UPDATE player_accounts SET banned_at = now() WHERE email = 'a8@example.com'`);
    assert.equal((await call(client, "GET", "")).status, 403);
    assert.equal((await call(client, "POST", "/children", { name: "Kristóf", grade: 1 })).status, 403);
  });
});
