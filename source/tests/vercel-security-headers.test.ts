import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

/**
 * SEC-05 (docs/specs/2026-12-02-sec-05-vercel-fejlecek.md): the SPA (incl. /admin) is served by VERCEL, not by the Render
 * server's Helmet — measured live: only HSTS on https://websuli.vip/. The security headers live in `source/vercel.json`.
 */
type Rule = { source: string; headers: Array<{ key: string; value: string }> };
const cfg = JSON.parse(readFileSync(new URL("../vercel.json", import.meta.url), "utf8")) as { headers?: Rule[] };
const SPA_RULE = "/((?!api/|auth/|dev/).*)";

function headersOf(source: string): Record<string, string> {
  const rule = cfg.headers?.find((h) => h.source === source);
  return Object.fromEntries((rule?.headers ?? []).map((h) => [h.key.toLowerCase(), h.value]));
}
const matches = (path: string) => new RegExp(`^${SPA_RULE}$`).test(path);

test("SEC-05: a SPA-útvonalak keretezés-, MIME- és Referer-védelmet kapnak", () => {
  const h = headersOf(SPA_RULE);
  assert.equal(h["x-frame-options"], "SAMEORIGIN");
  assert.equal(h["x-content-type-options"], "nosniff");
  assert.equal(h["referrer-policy"], "strict-origin-when-cross-origin");
  assert.equal(h["content-security-policy"], "frame-ancestors 'self'; object-src 'none'; base-uri 'self'");
});

test("SEC-05: a globális CSP szkriptet / stílust / kapcsolatot nem korlátoz (a SPA nem törhet)", () => {
  const csp = headersOf(SPA_RULE)["content-security-policy"] ?? "";
  for (const directive of ["default-src", "script-src", "style-src", "connect-src", "img-src"]) {
    assert.ok(!csp.includes(directive), `${directive} a globális CSP-ben`);
  }
});

test("SEC-05: a szabály a SPA-ra illik, az átírt Render-útvonalakra nem", () => {
  for (const p of ["/", "/admin", "/admin/users", "/games", "/lesson/abc", "/index.html"]) assert.ok(matches(p), p);
  for (const p of ["/api/health", "/auth/google", "/dev/123"]) assert.ok(!matches(p), p);
});
