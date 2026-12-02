// P-054 J4 (docs/specs/2026-12-02-or-j4-postdeploy-smoke.md): read-only post-deploy smoke — synthetic contract test (fake fetch).
import test from "node:test";
import assert from "node:assert/strict";
import { redactUrl, runPostdeploySmoke, type SmokeFetch } from "../scripts/smoke/postdeploy";
import { LESSON_SCORING_VERSION } from "../shared/answer-value";

const API = "https://api.example.test", FRONT = "https://front.example.test";
const SHA = "a".repeat(40);
type Route = { status: number; body: string };
const json = (v: unknown, status = 200): Route => ({ status, body: JSON.stringify(v) });

function fakeFetch(routes: Record<string, Route | (() => Route)>, seen: Array<{ url: string; headers?: Record<string, string> }> = []): SmokeFetch {
  return async (url, init) => {
    seen.push({ url, headers: init?.headers });
    const r = routes[url];
    if (!r) throw new Error(`ECONNREFUSED ${url}`);
    const v = typeof r === "function" ? r() : r;
    return { status: v.status, text: async () => v.body };
  };
}
const greenRoutes = (revision = SHA): Record<string, Route | (() => Route)> => ({
  [`${API}/api/health`]: json({ status: "ok", revision }),
  [`${API}/api/html-files`]: json([{ id: "h-1", contentType: "html" }, { id: "l-1", contentType: "lesson" }]),
  [`${API}/api/lessons/by-file/l-1`]: json({ lessonId: "x", version: 3, lesson: { sections: [{ title: "1" }] } }),
  [`${FRONT}/`]: { status: 200, body: '<!doctype html><html><body><div id="root"></div></body></html>' },
});
const base = { api: API, front: FRONT, sleep: async () => {}, now: () => 0 };

test("minden végpont zöld → ok, négy ellenőrzés, a lecke a pontozó-fejléccel kérve", async () => {
  const seen: Array<{ url: string; headers?: Record<string, string> }> = [];
  const r = await runPostdeploySmoke({ ...base, fetch: fakeFetch(greenRoutes(), seen), sha: SHA });
  assert.equal(r.ok, true);
  assert.deepEqual(r.checks.map(c => [c.name, c.ok]), [["health", true], ["lista", true], ["lecke", true], ["front", true]]);
  const lessonCall = seen.find(s => s.url.endsWith("/api/lessons/by-file/l-1"));
  assert.equal(lessonCall?.headers?.["x-websuli-scoring"], String(LESSON_SCORING_VERSION), "a valódi kliens verziója, nem mesterséges érték");
});

test("régi revízió várakozás nélkül → health bukik; a többi ellenőrzés így is lefut", async () => {
  const r = await runPostdeploySmoke({ ...base, fetch: fakeFetch(greenRoutes("b".repeat(40))), sha: SHA });
  assert.equal(r.ok, false);
  assert.equal(r.checks.find(c => c.name === "health")?.ok, false);
  assert.match(r.checks.find(c => c.name === "health")?.note ?? "", /bbbbbbb/);
  assert.equal(r.checks.length, 4);
});

test("a revízió a várakozás alatt megérkezik → zöld", async () => {
  let t = 0, calls = 0;
  const routes = greenRoutes();
  routes[`${API}/api/health`] = () => json({ status: "ok", revision: ++calls >= 3 ? SHA : "c".repeat(40) });
  const r = await runPostdeploySmoke({ ...base, fetch: fakeFetch(routes), sha: SHA, waitMs: 60_000, pollMs: 10_000, now: () => t, sleep: async (ms) => { t += ms; } });
  assert.equal(r.ok, true);
  assert.equal(calls, 3);
});

test("üres lista, 409-es lecke, hiányzó root → a megfelelő ellenőrzés bukik", async () => {
  const empty = greenRoutes(); empty[`${API}/api/html-files`] = json([]);
  const r1 = await runPostdeploySmoke({ ...base, fetch: fakeFetch(empty) });
  assert.deepEqual(r1.checks.filter(c => !c.ok).map(c => c.name), ["lista", "lecke"]);
  const conflict = greenRoutes(); conflict[`${API}/api/lessons/by-file/l-1`] = json({ message: "frissíts" }, 409);
  const r2 = await runPostdeploySmoke({ ...base, fetch: fakeFetch(conflict) });
  assert.deepEqual(r2.checks.filter(c => !c.ok).map(c => c.name), ["lecke"]);
  const noRoot = greenRoutes(); noRoot[`${FRONT}/`] = { status: 200, body: "<html>maintenance</html>" };
  const r3 = await runPostdeploySmoke({ ...base, fetch: fakeFetch(noRoot) });
  assert.deepEqual(r3.checks.filter(c => !c.ok).map(c => c.name), ["front"]);
});

test("hálózati hiba → bukás, nem kivétel; sha nélkül a revízió nem kötelező", async () => {
  const down = greenRoutes(); delete down[`${API}/api/health`];
  const r = await runPostdeploySmoke({ ...base, fetch: fakeFetch(down) });
  assert.equal(r.ok, false);
  assert.match(r.checks[0].note, /ECONNREFUSED/);
  const any = await runPostdeploySmoke({ ...base, fetch: fakeFetch(greenRoutes("d".repeat(40))) });
  assert.equal(any.ok, true);
});

test("review #785: a várakozás nem lépi túl a határidőt — rövidebb maradéknál csak a maradékot alszik, utána nincs új kérés", async () => {
  let t = 0, healthCalls = 0;
  const slept: number[] = [];
  const routes = greenRoutes();
  routes[`${API}/api/health`] = () => { healthCalls++; return json({ status: "ok", revision: "c".repeat(40) }); };
  const r = await runPostdeploySmoke({ ...base, fetch: fakeFetch(routes), sha: SHA, waitMs: 1_000, pollMs: 30_000, now: () => t, sleep: async (ms) => { slept.push(ms); t += ms; } });
  assert.equal(r.ok, false);
  assert.deepEqual(slept, [1_000]);
  assert.equal(healthCalls, 1, "a határidő után nincs új health-kérés");
});

test("review #785: a riport és a hibaüzenet nem tartalmaz hitelesítő adatot, queryt, fragmentet", async () => {
  const secretUrl = ["https://", ["user", "jelszo"].join(":"), "@api.example.test/x?token=titok#frag"].join("");
  assert.equal(redactUrl(secretUrl), "https://api.example.test/x");
  const failing: SmokeFetch = async () => { throw new Error(`connect failed ${secretUrl}`); };
  const res = await runPostdeploySmoke({ ...base, fetch: failing });
  assert.ok(res.checks.every(c => !c.note.includes("titok") && !c.note.includes("jelszo")));
});
