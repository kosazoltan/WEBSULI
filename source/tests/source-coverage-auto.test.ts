import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  COVERAGE_AUTO_MIN_LESSONS, COVERAGE_AUTO_THRESHOLD_PCT, coverageSummary, decideCoverageSwitch,
} from "../scripts/measure/source-coverage-auto-lib";

/* P-028 S3b-4 auto switch (docs/specs/2026-12-02-p028-s3b4-auto-elesites.md): owner decision 2026-12-02 — enforce the
   source-coverage gate automatically when the free (0 USD, read-only) re-measure reaches ≥80%. */

test("E2: threshold 80%, at least 3 lessons", () => {
  assert.equal(COVERAGE_AUTO_THRESHOLD_PCT, 80);
  assert.equal(COVERAGE_AUTO_MIN_LESSONS, 3);
});

test("E2: enforce only at ≥80% on ≥3 lessons, and only if not already enforce", () => {
  assert.deepEqual(decideCoverageSwitch({ current: "report", n: 5, pass: 4 }), { action: "enforce", reason: "4/5 = 80% ≥ 80%" });
  assert.equal(decideCoverageSwitch({ current: "report", n: 5, pass: 3 }).action, "wait");
  assert.match(decideCoverageSwitch({ current: "report", n: 5, pass: 3 }).reason, /60% < 80%/);
  assert.equal(decideCoverageSwitch({ current: "report", n: 2, pass: 2 }).action, "wait");
  assert.match(decideCoverageSwitch({ current: "report", n: 2, pass: 2 }).reason, /2 < 3/);
  assert.equal(decideCoverageSwitch({ current: "enforce", n: 10, pass: 10 }).action, "already");
  assert.equal(decideCoverageSwitch({ current: null, n: 3, pass: 3 }).action, "enforce");
});

test("E1: summary of gate results", () => {
  assert.deepEqual(coverageSummary("2026-12-05T00:00:00.000Z", [{ ok: true }, { ok: false }, { ok: true }]),
    { since: "2026-12-05T00:00:00.000Z", n: 3, pass: 2, passPct: 66.7 });
  assert.deepEqual(coverageSummary("x", []), { since: "x", n: 0, pass: 0, passPct: null });
});

test("E1: the measure is read-only, filters by --since, no LLM / write", () => {
  const src = readFileSync(join(import.meta.dirname, "../scripts/measure/source-coverage-auto.mts"), "utf8");
  assert.match(src, /withReadOnlyDb/);
  assert.match(src, /published_at >= \$1/);
  assert.match(src, /sourceCoverageGate/);
  assert.doesNotMatch(src, /INSERT|UPDATE|DELETE|anthropic|openai|gemini/i);
  // A gate exception is counted as a fail, but reported on stderr so data/runtime errors are distinguishable (review 12-09).
  assert.match(src, /console\.error\([^)]*gate exception/);
});

test("E3/E4/E6: the controller checks the 4 dependency PRs, guards against a deploy, never prints the key", () => {
  const sh = readFileSync(join(import.meta.dirname, "../../scripts/ops/fedettseg-auto-elesites.sh"), "utf8");
  for (const pr of ["810", "815", "817", "818"]) assert.match(sh, new RegExp(`\\b${pr}\\b`));
  assert.match(sh, /STUDIO_SOURCE_COVERAGE_GATE/);
  assert.match(sh, /VÁR-FÜGGŐSÉG/);
  assert.match(sh, /FEDETTSEG-KAPU ENFORCE BEÁLLÍTVA/);
  assert.match(sh, /deploy/i);
  assert.doesNotMatch(sh, /echo[^\n]*\$K\b/);
  assert.doesNotMatch(sh, /set -x/);
});

test("E2: the decision uses the unrounded rate — 323/404 = 79.95% must not enforce (review 12-09)", () => {
  const d = decideCoverageSwitch({ current: "report", n: 404, pass: 323 });
  assert.equal(d.action, "wait");
  assert.doesNotMatch(d.reason, /= 80%/, "below the threshold the reason must not print 80%");
  assert.equal(decideCoverageSwitch({ current: "report", n: 404, pass: 324 }).action, "enforce"); // 80.198%
  assert.equal(decideCoverageSwitch({ current: "report", n: 10, pass: 8 }).action, "enforce"); // exactly 80%
});

/* E3/E7: run the real controller with stubbed curl / gh / git / live-DB runner (no network, no key, no DB). */
const SH = join(import.meta.dirname, "../../scripts/ops/fedettseg-auto-elesites.sh");
const GOOD = "c0ffee01"; // a commit containing every dependency merge
const BAD = "badc0de1"; // an older commit (e.g. a rollback target) lacking them
type Dep = { id: string; status: string; commit?: string | null; finishedAt?: string | null; createdAt?: string | null };
const deploys = (ds: Dep[]) => JSON.stringify(ds.map((d) => ({
  cursor: d.id,
  deploy: { id: d.id, status: d.status, commit: d.commit === null ? undefined : { id: d.commit ?? GOOD },
    finishedAt: d.finishedAt ?? null, createdAt: d.createdAt ?? null },
})));

function runController(opts: { deploysBody: string; latest?: string[]; dry?: boolean }) {
  const dir = mkdtempSync(join(tmpdir(), "fedettseg-auto-")).replace(/\\/g, "/");
  const bin = `${dir}/bin`;
  mkdirSync(bin);
  mkdirSync(`${dir}/hermes`);
  mkdirSync(`${dir}/repo/source/scripts/measure`, { recursive: true });
  writeFileSync(`${dir}/repo/source/scripts/measure/source-coverage-auto.mts`, "");
  writeFileSync(`${dir}/hermes/.env`, "RENDER_API_KEY=test-key-not-real\n");
  writeFileSync(`${dir}/env.json`, "[]");
  writeFileSync(`${dir}/deploys.json`, opts.deploysBody);
  (opts.latest ?? []).forEach((body, i) => writeFileSync(`${dir}/latest.${i + 1}.json`, body));
  writeFileSync(`${dir}/good`, `${GOOD}\n`);
  const stub = (name: string, body: string) => writeFileSync(`${bin}/${name}`, `#!/usr/bin/env bash\n${body}\n`, { mode: 0o755 });
  stub("curl", [
    "out=; m=GET; u=",
    "while [ $# -gt 0 ]; do case \"$1\" in -o) out=$2; shift;; -w|-H|-d) shift;; -X) m=$2; shift;; -*) ;; *) u=$1;; esac; shift; done",
    "echo \"$m $u\" >> \"$FAKE/curl.log\"",
    "case \"$m $u\" in",
    "  PUT*) echo '{}' > \"$out\"; printf 200;;",
    "  *'/env-vars?limit=100') cat \"$FAKE/env.json\";;",
    "  *'/env-vars/'*) echo '{\"key\":\"STUDIO_SOURCE_COVERAGE_GATE\",\"value\":\"enforce\"}';;",
    "  *'/deploys?limit=100') cat \"$FAKE/deploys.json\";;",
    "  *'/deploys?limit=1') n=$(( $(cat \"$FAKE/n\" 2>/dev/null || echo 0) + 1 )); echo $n > \"$FAKE/n\"; cat \"$FAKE/latest.$n.json\" 2>/dev/null;;",
    "esac",
  ].join("\n"));
  stub("gh", "echo \"MERGED m$3\"");
  stub("git", "case \"$3\" in fetch) exit 0;; merge-base) grep -qx \"$6\" \"$FAKE/good\";; *) exit 1;; esac");
  writeFileSync(`${dir}/livedb.sh`, [
    "printf '%s\\n' \"$*\" > \"$FAKE/measure.args\"",
    "echo '{\"since\":\"x\",\"n\":5,\"pass\":5,\"passPct\":100,\"decision\":{\"action\":\"enforce\",\"reason\":\"5/5 = 100% >= 80%\"}}'",
  ].join("\n"));
  const env = { ...process.env, FAKE: dir, LOCALAPPDATA: dir, FEDETTSEG_REPO: `${dir}/repo`, FEDETTSEG_LIVEDB: `${dir}/livedb.sh`,
    FEDETTSEG_DEPS: "810 815", FEDETTSEG_DRY: opts.dry === false ? "0" : "1", FEDETTSEG_GUARD_WAIT_S: "0" };
  const r = spawnSync("bash", ["-c",
    "b=$1; command -v cygpath >/dev/null 2>&1 && b=$(cygpath -u \"$b\"); PATH=\"$b:$PATH\" exec bash \"$2\"", "_", bin, SH.replace(/\\/g, "/")],
  { encoding: "utf8", env, timeout: 30_000 });
  const read = (f: string) => { try { return readFileSync(`${dir}/${f}`, "utf8"); } catch { return ""; } };
  const res = { out: `${r.stdout ?? ""}${r.stderr ?? ""}`, status: r.status, measureArgs: read("measure.args"), curlLog: read("curl.log") };
  rmSync(dir, { recursive: true, force: true });
  return res;
}

test("E3: after a rollback an older deactivated deploy does not satisfy the dependency check (review 12-09)", () => {
  const r = runController({ deploysBody: deploys([
    { id: "dep-a", status: "deactivated", commit: GOOD, finishedAt: "2026-12-03T10:00:00Z" },
    { id: "dep-b", status: "live", commit: BAD, finishedAt: "2026-12-04T10:00:00Z" },
  ]) });
  assert.match(r.out, /VÁR-DEPLOY/, r.out);
  assert.equal(r.measureArgs, "", "no measurement while the live code lacks the dependencies");
});

test("E3: --since is the start of the unbroken run of dependency-complete deploys ending at the live one", () => {
  const r = runController({ deploysBody: deploys([
    { id: "dep-w", status: "live", commit: GOOD, finishedAt: "2026-12-04T10:00:00Z" },
    { id: "dep-z", status: "deactivated", commit: GOOD, finishedAt: "2026-12-03T10:00:00Z" },
    { id: "dep-y", status: "deactivated", commit: BAD, finishedAt: "2026-12-02T10:00:00Z" },
    { id: "dep-x", status: "deactivated", commit: GOOD, finishedAt: "2026-12-01T10:00:00Z" },
    { id: "dep-f", status: "build_failed", commit: GOOD, finishedAt: "2026-11-30T10:00:00Z" },
  ]) });
  assert.match(r.out, /SZÁRAZ-ENFORCE-LENNE/, r.out);
  assert.match(r.measureArgs, /--since 2026-12-03T10:00:00Z /, r.measureArgs);
});

for (const [name, body] of [
  ["an API error object", "{\"id\":\"unauthorized\",\"message\":\"unauthorized\"}"],
  ["an empty body", ""],
  ["a non-JSON body", "<html>502 Bad Gateway</html>"],
  ["no live deploy", deploys([{ id: "dep-a", status: "deactivated", commit: GOOD, finishedAt: "2026-12-03T10:00:00Z" }])],
  ["a live deploy without a timestamp", deploys([{ id: "dep-a", status: "live", commit: GOOD }])],
  ["a live deploy with an invalid timestamp", deploys([{ id: "dep-a", status: "live", commit: GOOD, finishedAt: "None" }])],
  ["a live deploy without a commit", deploys([{ id: "dep-a", status: "live", commit: null, finishedAt: "2026-12-03T10:00:00Z" }])],
] as const) {
  test(`E7: ${name} in the deploy list → HIBA-DEPLOY, never VÁR-DEPLOY or an invalid --since`, () => {
    const r = runController({ deploysBody: body });
    assert.match(r.out, /HIBA-DEPLOY/, r.out);
    assert.doesNotMatch(r.out, /VÁR-DEPLOY/);
    assert.equal(r.measureArgs, "", "the measure must not run");
  });
}

const LIVE_OK = deploys([{ id: "dep-w", status: "live", commit: GOOD, finishedAt: "2026-12-04T10:00:00Z" }]);

test("E4/E7: unreadable deploy-guard lookup BEFORE the PUT → HIBA-DEPLOY and no PUT", () => {
  const r = runController({ deploysBody: LIVE_OK, dry: false, latest: ["[]"] });
  assert.match(r.out, /HIBA-DEPLOY/, r.out);
  assert.doesNotMatch(r.curlLog, /^PUT /m, "the env must not be changed without a working deploy guard");
});

test("E4/E7: unreadable deploy-guard lookup AFTER the PUT → HIBA-DEPLOY, not a fake 'new deploy' warning", () => {
  const r = runController({ deploysBody: LIVE_OK, dry: false, latest: [LIVE_OK, "{\"message\":\"rate limited\"}"] });
  assert.match(r.out, /HIBA-DEPLOY/, r.out);
  assert.doesNotMatch(r.out, /ENFORCE-BEALLITVA|új deploy jelent meg/);
});

test("E4: happy path — PUT, read-back, unchanged latest deploy → ENFORCE-BEALLITVA", () => {
  const r = runController({ deploysBody: LIVE_OK, dry: false, latest: [LIVE_OK, LIVE_OK] });
  assert.match(r.out, /FEDETTSEG-KAPU ENFORCE BEÁLLÍTVA/, r.out);
  assert.match(r.out, /a PUT nem indított deployt \(dep-w\)/);
  assert.match(r.curlLog, /^PUT .*\/env-vars\/STUDIO_SOURCE_COVERAGE_GATE$/m);
});
