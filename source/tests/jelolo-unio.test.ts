import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

/*
 * LANC-NINCSUJ-JELOLO (docs/specs/2026-12-02-lanc-nincsuj-jelolo.md): already-open PRs still carry the old closing-loop
 * format (a "nincs-uj" marker line appended to memory/*.yaml / index.qmd, an `id: max+1` card appended to
 * kanban/experience.yaml). Two such branches always conflict at the file end. scripts/hermes/jelolo-unio.mjs resolves
 * exactly these conflicts deterministically and refuses anything else (file untouched, non-zero exit).
 */

const ROOT = join(fileURLToPath(new URL(".", import.meta.url)), "..", "..");
const UNIO = join(ROOT, "scripts/hermes/jelolo-unio.mjs");
const ENV = { ...process.env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" };

function git(repo: string, ...args: string[]) {
  return spawnSync("git", ["-C", repo, ...args], { encoding: "utf8", env: ENV });
}

function write(repo: string, rel: string, body: string) {
  mkdirSync(dirname(join(repo, rel)), { recursive: true });
  writeFileSync(join(repo, rel), body);
}

/** base commit → branch "pr" appends `ours`, main appends `theirs`; then `git merge main` on pr (= merge-main2.sh). */
function conflicted(files: Record<string, { base: string; ours: string; theirs: string }>, autocrlf = "false"): string {
  const repo = mkdtempSync(join(tmpdir(), "jelolo-unio-"));
  git(repo, "init", "-q", "-b", "main");
  git(repo, "config", "core.autocrlf", autocrlf);
  for (const [rel, f] of Object.entries(files)) write(repo, rel, f.base);
  git(repo, "add", "-A"); git(repo, "commit", "-qm", "base");
  git(repo, "checkout", "-q", "-b", "pr");
  for (const [rel, f] of Object.entries(files)) write(repo, rel, f.base + f.ours);
  git(repo, "commit", "-qam", "pr loop");
  git(repo, "checkout", "-q", "main");
  for (const [rel, f] of Object.entries(files)) write(repo, rel, f.base + f.theirs);
  git(repo, "commit", "-qam", "main loop");
  git(repo, "checkout", "-q", "pr");
  const m = git(repo, "merge", "--no-edit", "main");
  assert.notEqual(m.status, 0, "fixture must conflict (old append format)");
  return repo;
}

function unio(repo: string, ...files: string[]) {
  return spawnSync(process.execPath, [UNIO, ...files], { cwd: repo, encoding: "utf8" });
}

const card = (id: number, text: string) =>
  `  - id: ${id}\n    status: observed\n    date: "2026-12-01"\n    observed: ${JSON.stringify(text)}\n    fix: ""\n    rule: ""\n`;

test("nincs-uj marker-only conflicts in yaml / qmd are resolved as a time-ordered union", () => {
  const base = "project: websuli\n# zaro-hurok: 2026-11-30T10:00:00.000Z nincs-uj\n";
  const repo = conflicted({
    "memory/.cogni/project.cogni.yaml": { base, ours: "# zaro-hurok: 2026-12-01T09:00:00.000Z nincs-uj\n", theirs: "# zaro-hurok: 2026-12-01T08:00:00.000Z nincs-uj\n" },
    "memory/index.qmd": { base: "# idx\n", ours: "<!-- zaro-hurok: 2026-12-01T09:00:00.000Z nincs-uj -->\n", theirs: "<!-- zaro-hurok: 2026-12-01T08:00:00.000Z nincs-uj -->\n" },
  });
  const r = unio(repo, "memory/.cogni/project.cogni.yaml", "memory/index.qmd");
  assert.equal(r.status, 0, r.stderr + r.stdout);
  const y = readFileSync(join(repo, "memory/.cogni/project.cogni.yaml"), "utf8");
  assert.equal(y, base + "# zaro-hurok: 2026-12-01T08:00:00.000Z nincs-uj\n# zaro-hurok: 2026-12-01T09:00:00.000Z nincs-uj\n");
  const q = readFileSync(join(repo, "memory/index.qmd"), "utf8");
  assert.doesNotMatch(q, /^(<<<<<<<|=======|>>>>>>>)/m);
  assert.equal((q.match(/nincs-uj/g) ?? []).length, 2);
});

test("experience.yaml card conflict: main's cards keep their ids, the branch's cards are renumbered after them", () => {
  const base = "# board\ncards:\n" + card(1, "alap");
  const repo = conflicted({ "kanban/experience.yaml": { base, ours: card(2, "ag kartya"), theirs: card(2, "main kartya") + card(3, "main masodik") } });
  const r = unio(repo, "kanban/experience.yaml");
  assert.equal(r.status, 0, r.stderr + r.stdout);
  const y = readFileSync(join(repo, "kanban/experience.yaml"), "utf8");
  assert.doesNotMatch(y, /^(<<<<<<<|=======|>>>>>>>)/m);
  const ids = [...y.matchAll(/^\s*- id:\s*(\d+)/gm)].map((m) => Number(m[1]));
  assert.deepEqual(ids, [1, 2, 3, 4]);
  assert.match(y, /- id: 2\n {4}status: observed\n {4}date: "2026-12-01"\n {4}observed: "main kartya"/);
  assert.match(y, /- id: 4\n {4}status: observed\n {4}date: "2026-12-01"\n {4}observed: "ag kartya"/);
});

test("any other conflict is refused: non-zero exit, file untouched", () => {
  const repo = conflicted({ "memory/manifest.yaml": { base: "a: 1\n", ours: "b: 2\n", theirs: "b: 3\n" } });
  const before = readFileSync(join(repo, "memory/manifest.yaml"), "utf8");
  const r = unio(repo, "memory/manifest.yaml");
  assert.notEqual(r.status, 0);
  assert.match(r.stdout + r.stderr, /NEM-JELOLO/);
  assert.equal(readFileSync(join(repo, "memory/manifest.yaml"), "utf8"), before);
});

test("CRLF files keep their line endings", () => {
  const base = "project: websuli\r\n";
  const repo = conflicted({
    "memory/manifest.yaml": { base, ours: "# zaro-hurok: 2026-12-01T09:00:00.000Z nincs-uj\r\n", theirs: "# zaro-hurok: 2026-12-01T08:00:00.000Z nincs-uj\r\n" },
  });
  const r = unio(repo, "memory/manifest.yaml");
  assert.equal(r.status, 0, r.stderr + r.stdout);
  const y = readFileSync(join(repo, "memory/manifest.yaml"), "utf8");
  assert.equal(y, base + "# zaro-hurok: 2026-12-01T08:00:00.000Z nincs-uj\r\n# zaro-hurok: 2026-12-01T09:00:00.000Z nincs-uj\r\n");
});

test("review #761: a blank line inside a multi-line card value is kept", () => {
  const base = "# board\ncards:\n" + card(1, "alap");
  const multi = "  - id: 2\n    status: observed\n    observed: |\n      detail: first\n\n      detail: second\n    fix: \"\"\n";
  const repo = conflicted({ "kanban/experience.yaml": { base, ours: multi, theirs: card(2, "main kartya") } });
  const r = unio(repo, "kanban/experience.yaml");
  assert.equal(r.status, 0, r.stderr + r.stdout);
  const y = readFileSync(join(repo, "kanban/experience.yaml"), "utf8");
  assert.match(y, /- id: 3\n {4}status: observed\n {4}observed: \|\n {6}detail: first\n\n {6}detail: second\n/);
});

test("review #761: with core.autocrlf=true the CRLF working file stays CRLF (the LF index blob does not decide)", () => {
  const base = "project: websuli\r\n";
  const repo = conflicted({
    "memory/manifest.yaml": { base, ours: "# zaro-hurok: 2026-12-01T09:00:00.000Z nincs-uj\r\n", theirs: "# zaro-hurok: 2026-12-01T08:00:00.000Z nincs-uj\r\n" },
  }, "true");
  const r = unio(repo, "memory/manifest.yaml");
  assert.equal(r.status, 0, r.stderr + r.stdout);
  const y = readFileSync(join(repo, "memory/manifest.yaml"), "utf8");
  assert.equal(y, base + "# zaro-hurok: 2026-12-01T08:00:00.000Z nincs-uj\r\n# zaro-hurok: 2026-12-01T09:00:00.000Z nincs-uj\r\n");
});
