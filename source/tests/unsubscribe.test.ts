/** Leiratkozás (docs/specs/2026-12-27-leiratkozas.md) L1, L2, L4: a link, a levél sora és fejlécei, a végpont; valódi levél nem megy. */
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { describe, it } from "node:test";
import express from "express";
import type { AddressInfo } from "node:net";

process.env.FRONTEND_URL = "https://websuli.vip";
const { readUnsubscribeToken, registerUnsubscribe, unsubscribeToken, withUnsubscribe } = await import("../server/email/unsubscribe");
const SECRET = "teszt-titok", MAIL = "Szulo@Pelda.hu";

describe("Leiratkozás", () => {
  it("L2: a link visszaadja a kisbetűs címet, a cím nem látszik benne, ugyanarra a címre ugyanaz; bármely módosítás érvénytelen", () => {
    const token = unsubscribeToken(MAIL, SECRET);
    assert.equal(readUnsubscribeToken(token, SECRET), "szulo@pelda.hu");
    assert.equal(token, unsubscribeToken(" szulo@pelda.hu ", SECRET));
    assert.notEqual(token, unsubscribeToken("masik@pelda.hu", SECRET));
    assert.ok(!Buffer.from(token, "base64url").toString("latin1").includes("szulo"));
    const raw = Buffer.from(token, "base64url");
    for (let i = 0; i < raw.length; i++) { const bad = Buffer.from(raw); bad[i]! ^= 1; assert.equal(readUnsubscribeToken(bad.toString("base64url"), SECRET), null, `bájt ${i}`); }
    for (const bad of [undefined, 1, "", "abc", "a.b", `${token}A`.repeat(20)]) assert.equal(readUnsubscribeToken(bad, SECRET), null);
    assert.equal(readUnsubscribeToken(token, "masik-titok"), null);
  });

  it("L1: a sor a levéltörzs végére kerül, a két fejléc a levelező gombját kapcsolja be; titok nélkül postacím marad", () => {
    const token = unsubscribeToken(MAIL, SECRET);
    const { html, headers } = withUnsubscribe(MAIL, "<html><body><p>Szia</p></body></html>", { secret: SECRET, baseUrl: "https://websuli.vip" });
    assert.match(html, /<p>Szia<\/p><p[^>]*>Nem kérsz több értesítést[^]*<\/p><\/body><\/html>$/);
    assert.ok(html.includes(`href="https://websuli.vip/leiratkozas#t=${token}"`));
    assert.deepEqual(headers, { "List-Unsubscribe": `<https://websuli.vip/api/email/unsubscribe?t=${token}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" });
    const without = withUnsubscribe(MAIL, "<p>Szia</p>", { secret: null });
    assert.match(without.html, /^<p>Szia<\/p><p[^>]*>[^<]*Írj nekünk: \S+@\S+<\/p>$/);
    assert.equal(without.headers, undefined);
    const learner = withUnsubscribe(MAIL, "<p>Szia</p>", { secret: SECRET, learner: true });
    assert.match(learner.html, /^<p>Szia<\/p><p[^>]*>A leveleket a szülő kérésére állítjuk le: \S+@\S+<\/p>$/);
    assert.equal(learner.headers, undefined);
  });

  it("L1: minden levélküldő besorolt — értesítő (linkkel), admin vagy szolgáltatási levél; új küldő besorolás nélkül hiba", () => {
    const root = new URL("../server/", import.meta.url);
    const files = (readdirSync(root, { recursive: true }) as string[]).map((f) => f.replaceAll("\\", "/")).filter((f) => f.endsWith(".ts"));
    const calls = files.flatMap((file) => readFileSync(new URL(file, root), "utf8").split(/\r?\n/)
      .filter((line) => /sendAdminNotification\(/.test(line) && !/export async function/.test(line)).map((line) => [file, line] as const));
    const found = Object.fromEntries([...new Set(calls.map(([f]) => f))].map((f) => [f, calls.filter(([g]) => g === f).map(([, l]) => (/notice\b/.test(l) ? "értesítő" : "admin")).join(",")]));
    assert.deepEqual(found, {
      "advent/announce-sender.ts": "értesítő", "advent/result-email.ts": "értesítő", "billing/runtime.ts": "admin", "dailyViewSummary.ts": "admin", "daily-reminder.ts": "értesítő",
      "learner-reports.ts": "értesítő", "lesson-result-email.ts": "értesítő", "newsletter.ts": "értesítő", "own-materials/runtime.ts": "admin", "parent-weekly-digest.ts": "admin", "routes.ts": "értesítő",
    });
    // Közvetlen szolgáltató-hívás csak itt van: új tananyag, sendAdminNotification, bizalmas levél; illetve a heti összefoglaló.
    const direct = Object.fromEntries(files.map((f) => [f, (readFileSync(new URL(f, root), "utf8").match(/\.emails\.send\(/g) ?? []).length] as const).filter(([, n]) => n > 0));
    assert.deepEqual(direct, { "resend.ts": 3, "routes.ts": 1 });
    assert.match(readFileSync(new URL("routes.ts", root), "utf8"), /emails\.send\(\{[^}]*\$\{days\} nap, \$\{studentsArr\.length\} tanuló\)`,\s*\.\.\.\(await noticeMail\(email, buildHtml\(\)\)\)/);
    assert.match(readFileSync(new URL("resend.ts", root), "utf8"), /\.\.\.\(await noticeMail\(recipientEmail, htmlContent\)\)/);
  });

  it("L2, L4: a POST a linkből vagy a fejléc címéből kikapcsol, hibás linkre nem ír; a GET csak a gombos oldalra irányít", async () => {
    const off: string[] = [];
    let broken = false;
    const app = express();
    app.use(express.json(), express.urlencoded({ extended: false }));
    registerUnsubscribe(app, { secret: () => SECRET, switchOff: async (email) => { if (broken) throw new Error("szulo@pelda.hu nem írható"); off.push(email); } });
    const server = app.listen(0);
    const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/email/unsubscribe`;
    const token = unsubscribeToken(MAIL, SECRET);
    try {
      const page = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token }) });
      assert.deepEqual([page.status, await page.json(), page.headers.get("cache-control")], [200, { success: true }, "no-store"]);
      const client = await fetch(`${url}?t=${token}`, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: "List-Unsubscribe=One-Click" });
      assert.equal(client.status, 200);
      assert.deepEqual(off, ["szulo@pelda.hu", "szulo@pelda.hu"]);
      const get = await fetch(`${url}?t=${token}`, { redirect: "manual" });
      assert.deepEqual([get.status, get.headers.get("location")], [302, `https://websuli.vip/leiratkozas#t=${token}`]);
      assert.equal((await fetch(`${url}?t=${encodeURIComponent("x\"><script>")}`, { redirect: "manual" })).headers.get("location"), "https://websuli.vip/leiratkozas#t=");
      for (const bad of ["", "?t=rossz", `?t=${token.slice(0, -2)}`]) assert.equal((await fetch(url + bad, { method: "POST" })).status, 400);
      assert.equal(off.length, 2);
      broken = true;
      const failed = await fetch(`${url}?t=${token}`, { method: "POST" });
      assert.equal(failed.status, 500);
      assert.ok(!(await failed.text()).includes("@"));
    } finally { server.close(); }
  });
});
