// P-054 J4 (docs/specs/2026-12-02-or-j4-postdeploy-smoke.md): read-only post-deploy smoke CLI. No key, no write.
// Usage (source/): npm run smoke:postdeploy -- [--api URL] [--front URL] [--sha SHA] [--wait-min N] [--json out.json]
// Exit: 0 = all checks green, 1 = at least one failed.
import fs from "node:fs";
import { redactUrl, runPostdeploySmoke, type SmokeFetch } from "./postdeploy";

const arg = (name: string) => { const i = process.argv.indexOf(`--${name}`); return i === -1 ? undefined : process.argv[i + 1]; };
const api = (arg("api") ?? "https://websuli-api-eu.onrender.com").replace(/\/+$/, "");
const front = (arg("front") ?? "https://websuli.vip").replace(/\/+$/, "");
const sha = arg("sha");
const waitMin = Number(arg("wait-min") ?? 0);
const deadline = Date.now() + Math.max(0, waitMin) * 60_000;
const out = arg("json");

const fetchImpl: SmokeFetch = async (url, init) => {
  // Review #785: a request never runs (much) past the wait deadline — at most 60 s, at least 5 s per request.
  const budget = Math.max(5_000, Math.min(60_000, deadline - Date.now()));
  const r = await fetch(url, { headers: { "user-agent": "websuli-postdeploy-smoke", ...(init?.headers ?? {}) }, signal: AbortSignal.timeout(budget) });
  return { status: r.status, text: () => r.text() };
};
const result = await runPostdeploySmoke({ fetch: fetchImpl, api, front, sha, waitMs: Math.max(0, waitMin) * 60_000 });
for (const c of result.checks) console.log(`${c.ok ? "OK  " : "BUKÁS"} ${c.name.padEnd(6)} ${c.note}`);
console.log(result.ok ? "FÜSTPRÓBA: ZÖLD" : "FÜSTPRÓBA: BUKOTT");
if (out) fs.writeFileSync(out, JSON.stringify({ api: redactUrl(api), front: redactUrl(front), sha: sha ?? null, at: new Date().toISOString(), ...result }, null, 1));
process.exit(result.ok ? 0 : 1);
