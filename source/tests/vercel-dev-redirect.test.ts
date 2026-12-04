import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

/**
 * SEC-09 (docs/specs/2026-12-02-sec-09-dev-atiranyitas.md): `/dev/:path*` was a REWRITE, so legacy uploaded HTML (CSP with
 * 'unsafe-inline' / 'unsafe-eval', no sandbox) ran on the websuli.vip origin. The app itself loads materials from the
 * separate material origin (`Preview.tsx`: `${materialOrigin}/dev/${id}`); old links are now REDIRECTED there.
 */
type Route = { source: string; destination: string; permanent?: boolean; statusCode?: number };
const cfg = JSON.parse(readFileSync(new URL("../vercel.json", import.meta.url), "utf8")) as { rewrites?: Route[]; redirects?: Route[] };
const RENDER = "https://websuli-api-eu.onrender.com";

test("SEC-09: a /dev/ útvonal NEM rewrite (nem fut a websuli.vip eredetén)", () => {
  const devRewrites = (cfg.rewrites ?? []).filter((r) => r.source.startsWith("/dev"));
  assert.deepEqual(devRewrites, []);
});

test("SEC-09: a /dev/:path* ideiglenesen átirányít a külön tananyag-eredetre", () => {
  const redirect = (cfg.redirects ?? []).find((r) => r.source === "/dev/:path*");
  assert.ok(redirect, "nincs /dev/:path* átirányítás");
  assert.equal(redirect.destination, `${RENDER}/dev/:path*`);
  assert.equal(redirect.permanent, false);
});

test("SEC-09: a SPA a tananyagot a külön eredetről tölti (az átirányítás nem töri)", () => {
  const preview = readFileSync(new URL("../client/src/pages/Preview.tsx", import.meta.url), "utf8");
  assert.match(preview, /\$\{materialOrigin\}\/dev\//);
});
