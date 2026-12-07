import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  HtmlTextFixError,
  htmlStructureSignature,
  parseHtmlTextFixList,
  planHtmlTextFixes,
  sha256Hex,
} from "../server/improve/html-text-fix";
import { runHtmlTextFix, type HtmlTextFixStore } from "../scripts/content-fix/html-text-fix-run";

// docs/specs/2026-12-07-html-szovegcsere-eszkoz.md — deterministic text-literal fixes for legacy HTML materials.

const page = (body: string, script = "") =>
  `<!DOCTYPE html>\n<html lang="hu">\n<head><meta charset="UTF-8"><style>.a{color:red}</style></head>\n<body>\n${body}\n<script>\n${script}\n</script>\n</body>\n</html>\n`;

const BASE = page(
  `<p class="intro" title="Kepek">Valaszd ki a helyes valaszt!</p>\n<button id="okBtn">Kiertekeles</button>\n<button id="noBtn">Megse</button>`,
  `function showModal(t, x, cb) { return [t, x, cb]; }\nshowModal("Kiertekeles", "Biztosan kiertekeled a kvizt?", function () { checkQuiz(); });\nvar grade = 'Jo (4)';\nvar tpl = \`Uj kerdesek\`;`,
);

const one = (find: string, replace: string) => [{ find, replace }];

test("plan: a text-node fix that occurs exactly once is applied in place", () => {
  const out = planHtmlTextFixes(BASE, one("Valaszd ki a helyes valaszt!", "Válaszd ki a helyes választ!"));
  assert.equal(out.html, BASE.replace("Valaszd ki a helyes valaszt!", "Válaszd ki a helyes választ!"));
  assert.equal(out.changes.length, 1);
  assert.equal(out.changes[0].slot, "text");
});

test("plan: a find that does not occur stops the whole plan", () => {
  assert.throws(() => planHtmlTextFixes(BASE, one("Nincs ilyen szoveg", "Nincs ilyen szöveg")), (e: unknown) =>
    e instanceof HtmlTextFixError && /0×|0x|0 times|nem fordul elő/.test(e.message));
});

test("plan: a find that occurs twice stops the whole plan (no write of the other fixes either)", () => {
  const fixes = [
    { find: "Valaszd ki", replace: "Válaszd ki" },
    { find: "Kiertekeles", replace: "Kiértékelés" }, // button text + showModal title = 2 occurrences
  ];
  assert.throws(() => planHtmlTextFixes(BASE, fixes), (e: unknown) => e instanceof HtmlTextFixError && /2/.test(e.message));
});

test("plan: overlapping finds are rejected", () => {
  const fixes = [
    { find: "Valaszd ki a helyes", replace: "Válaszd ki a helyes" },
    { find: "helyes valaszt!", replace: "helyes választ!" },
  ];
  assert.throws(() => planHtmlTextFixes(BASE, fixes), HtmlTextFixError);
});

test("plan: an empty find or a no-op replace is rejected", () => {
  assert.throws(() => planHtmlTextFixes(BASE, one("", "x")), HtmlTextFixError);
  assert.throws(() => planHtmlTextFixes(BASE, one("Megse", "Megse")), HtmlTextFixError);
});

test("plan: context markup around the changed text is allowed when only the text changes", () => {
  const out = planHtmlTextFixes(BASE, one('id="noBtn">Megse<', 'id="noBtn">Mégse<'));
  assert.ok(out.html.includes('<button id="noBtn">Mégse</button>'));
  assert.equal(out.changes[0].slot, "text");
});

test("structure guard: changing a tag name is rejected", () => {
  assert.throws(() => planHtmlTextFixes(BASE, one('<button id="noBtn">Megse</button>', '<a id="noBtn">Megse</a>')), HtmlTextFixError);
});

test("slot guard: tag-internal edits that keep the DOM signature are still rejected", () => {
  assert.throws(() => planHtmlTextFixes(BASE, one('<button id="noBtn">Megse</button>', '<BUTTON  id=noBtn>Megse</button>')), HtmlTextFixError);
});

test("structure guard: inserting markup into a text node is rejected", () => {
  assert.throws(() => planHtmlTextFixes(BASE, one(">Megse<", ">Meg<b>se</b><")), HtmlTextFixError);
});

test("structure guard: renaming an attribute key is rejected, changing an attribute value is allowed", () => {
  assert.throws(() => planHtmlTextFixes(BASE, one('title="Kepek"', 'data-title="Kepek"')), HtmlTextFixError);
  const out = planHtmlTextFixes(BASE, one('title="Kepek"', 'title="Képek"'));
  assert.equal(out.changes[0].slot, "attribute");
});

test("structure guard: event-handler attribute values are code, not text", () => {
  const html = page(`<button id="b" onclick="checkQuiz()" title="Kerdes">Ok</button>`);
  assert.throws(() => planHtmlTextFixes(html, one('onclick="checkQuiz()"', 'onclick="stealCookies()"')), HtmlTextFixError);
  assert.equal(planHtmlTextFixes(html, one('title="Kerdes"', 'title="Kérdés"')).changes[0].slot, "attribute");
});

test("structure guard: raw-text containers (noscript, iframe …) are code, not text", () => {
  const html = page(`<noscript><p>Kapcsold be a JavaScriptet</p></noscript>`);
  assert.throws(() => planHtmlTextFixes(html, one("Kapcsold be a JavaScriptet", "Kapcsold be a JavaScriptet<img src=x>")), HtmlTextFixError);
  assert.throws(() => planHtmlTextFixes(html, one("Kapcsold be a JavaScriptet", "Kapcsold be a JavaScriptet!")), HtmlTextFixError);
  assert.notEqual(htmlStructureSignature(html.replace("JavaScriptet", "JavaScriptet!")), htmlStructureSignature(html));
});

test("structure guard: style content cannot change", () => {
  assert.throws(() => planHtmlTextFixes(BASE, one(".a{color:red}", ".a{color:blue}")), HtmlTextFixError);
});

test("script: a JS string literal can change, the code around it cannot", () => {
  const out = planHtmlTextFixes(BASE, one('"Biztosan kiertekeled a kvizt?"', '"Biztosan kiértékeled a kvízt?"'));
  assert.equal(out.changes[0].slot, "script-string");
  assert.ok(out.html.includes('showModal("Kiertekeles", "Biztosan kiértékeled a kvízt?", function () { checkQuiz(); });'));
  const single = planHtmlTextFixes(BASE, one("'Jo (4)'", "'Jó (4)'"));
  assert.equal(single.changes[0].slot, "script-string");
  const tpl = planHtmlTextFixes(BASE, one("`Uj kerdesek`", "`Új kérdések`"));
  assert.equal(tpl.changes[0].slot, "script-string");
  assert.throws(() => planHtmlTextFixes(BASE, one("checkQuiz();", "checkQuiz(); alert(1);")), HtmlTextFixError);
  assert.throws(() => planHtmlTextFixes(BASE, one("showModal(\"Kiertekeles\"", "showModal(\"Kiertekeles\" + x")), HtmlTextFixError);
});

test("script: a replacement that breaks out of the literal is rejected", () => {
  assert.throws(() => planHtmlTextFixes(BASE, one('"Biztosan kiertekeled a kvizt?"', '"Biztosan" + steal() + "?"')), HtmlTextFixError);
  assert.throws(() => planHtmlTextFixes(BASE, one("'Jo (4)'", "'Jo (4)</script><script>x()</script>'")), HtmlTextFixError);
});

test("signature: identical for a text-only change, different for a structural change", () => {
  const textOnly = BASE.replace(">Megse<", ">Mégse<").replace('"Biztosan kiertekeled a kvizt?"', '"Biztosan kiértékeled a kvízt?"');
  assert.equal(htmlStructureSignature(textOnly), htmlStructureSignature(BASE));
  assert.notEqual(htmlStructureSignature(BASE.replace('id="noBtn"', 'id="noBtn" hidden')), htmlStructureSignature(BASE));
  assert.notEqual(htmlStructureSignature(BASE.replace("checkQuiz();", "checkQuiz();checkQuiz();")), htmlStructureSignature(BASE));
});

test("fix list: the JSON list must be {fileId, find, replace} items", () => {
  assert.deepEqual(parseHtmlTextFixList([{ fileId: "f1", find: "a", replace: "b", label: "x" }]), [{ fileId: "f1", find: "a", replace: "b", label: "x" }]);
  assert.throws(() => parseHtmlTextFixList([{ fileId: "f1", find: "a" }]));
  assert.throws(() => parseHtmlTextFixList({ fixes: [] }));
  assert.throws(() => parseHtmlTextFixList([]));
});

// ---- real legacy material (baf280be snapshot, base64 images shortened) + the 31 owner-approved fixes ----
const fixture = readFileSync(path.join(import.meta.dirname, "fixtures", "legacy-html-baf280be.html"), "utf8").replace(/\r\n/g, "\n");
const fixList = parseHtmlTextFixList(JSON.parse(readFileSync(path.join(import.meta.dirname, "..", "scripts", "content-fix", "fixes", "baf280be-2026-12-07.json"), "utf8")));

test("baf280be: all 31 fixes apply once each, structure unchanged, no unaccented UI text left, English untouched", () => {
  assert.equal(fixList.length, 31);
  const out = planHtmlTextFixes(fixture, fixList);
  assert.equal(out.changes.length, 31);
  assert.equal(htmlStructureSignature(out.html), htmlStructureSignature(fixture));
  for (const left of ["Kiertekeles", "kiertekel", "Uj feladatok", "Uj kerdesek", "Megse", "Pelda:", "Probald", "Irj egy", "Kozepes", "Elegseges", "Elegtelen", "Jo (4)", "szeretnel"]) {
    assert.ok(!out.html.includes(left), `left over: ${left}`);
  }
  // Every changed core contains only Hungarian text: the English words of the material are byte-identical.
  const words = (s: string) => s.match(/[A-Za-z]{4,}/g) ?? [];
  const englishBefore = words(fixture).filter(w => /^(the|this|that|with|what|have|picture|sentence|write|grammar)$/i.test(w)).length;
  const englishAfter = words(out.html).filter(w => /^(the|this|that|with|what|have|picture|sentence|write|grammar)$/i.test(w)).length;
  assert.equal(englishAfter, englishBefore);
  assert.ok(englishBefore > 50);
});

// ---- runner (dry → backup → apply → read back), with an injected store ----
function fakeStore(files: Record<string, string>) {
  const calls: string[] = [];
  const store: HtmlTextFixStore = {
    async getHtmlFile(id) {
      calls.push(`get:${id}`);
      return files[id] === undefined ? undefined : { id, title: `T-${id}`, content: files[id] };
    },
    async applyHtmlTextFix(fileId, _userId, input) {
      calls.push(`apply:${fileId}`);
      if (sha256Hex(files[fileId]) !== input.expectedContentSha256) throw new Error("stale");
      files[fileId] = planHtmlTextFixes(files[fileId], input.fixes).html;
      return { backupId: `b-${fileId}`, content: files[fileId] };
    },
  };
  return { store, calls, files };
}

test("runner --dry: prints the diff, never calls the write path, writes no backup", async () => {
  const { store, calls, files } = fakeStore({ f1: BASE });
  const dir = mkdtempSync(path.join(tmpdir(), "htf-dry-"));
  const lines: string[] = [];
  const res = await runHtmlTextFix({ fixes: [{ fileId: "f1", find: ">Megse<", replace: ">Mégse<" }], dry: true, backupDir: dir, store, write: l => lines.push(l) });
  assert.equal(res.status, "dry-ok");
  assert.deepEqual(calls, ["get:f1"]);
  assert.equal(files.f1, BASE);
  assert.deepEqual(readdirSync(dir), []);
  const out = lines.join("\n");
  assert.ok(out.includes("- ") && out.includes("Megse") && out.includes("+ ") && out.includes("Mégse"));
});

test("runner: one bad fix in any file stops the run before any write", async () => {
  const { store, calls, files } = fakeStore({ f1: BASE, f2: BASE });
  const dir = mkdtempSync(path.join(tmpdir(), "htf-bad-"));
  await assert.rejects(runHtmlTextFix({
    fixes: [{ fileId: "f1", find: ">Megse<", replace: ">Mégse<" }, { fileId: "f2", find: "Kiertekeles", replace: "Kiértékelés" }],
    dry: false, userId: "admin", backupDir: dir, store, write: () => {},
  }), HtmlTextFixError);
  assert.ok(!calls.some(c => c.startsWith("apply:")));
  assert.equal(files.f1, BASE);
  assert.deepEqual(readdirSync(dir), []);
});

test("runner apply: backup first, then the storage write, then a read-back equal to the plan, then a log line", async () => {
  const { store, calls, files } = fakeStore({ f1: BASE });
  const dir = mkdtempSync(path.join(tmpdir(), "htf-apply-"));
  const lines: string[] = [];
  const res = await runHtmlTextFix({ fixes: [{ fileId: "f1", find: ">Megse<", replace: ">Mégse<" }], dry: false, userId: "admin", backupDir: dir, store, write: l => lines.push(l) });
  assert.equal(res.status, "applied");
  assert.deepEqual(calls, ["get:f1", "apply:f1", "get:f1"]);
  assert.ok(files.f1.includes(">Mégse<"));
  const backups = readdirSync(dir).filter(f => f.endsWith(".html"));
  assert.equal(backups.length, 1);
  assert.equal(readFileSync(path.join(dir, backups[0]), "utf8"), BASE);
  const log = readFileSync(path.join(dir, "apply-html-text-fix.log"), "utf8").trim().split("\n").map(l => JSON.parse(l));
  assert.equal(log.at(-1).status, "applied");
  assert.equal(log.at(-1).fileId, "f1");
  assert.equal(log.at(-1).backupId, "b-f1");
  assert.equal(log.at(-1).sha256After, sha256Hex(files.f1));
});

test("runner apply: a read-back that differs from the plan fails loudly", async () => {
  const { store } = fakeStore({ f1: BASE });
  const lying: HtmlTextFixStore = { ...store, async getHtmlFile(id) { const f = await store.getHtmlFile(id); return f && { ...f, content: f.content.includes("Mégse") ? f.content + "x" : f.content }; } };
  const dir = mkdtempSync(path.join(tmpdir(), "htf-rb-"));
  await assert.rejects(runHtmlTextFix({ fixes: [{ fileId: "f1", find: ">Megse<", replace: ">Mégse<" }], dry: false, userId: "admin", backupDir: dir, store: lying, write: () => {} }), /visszaolvas|read-back/i);
});

test("runner apply: requires an admin user id and a backup dir", async () => {
  const { store } = fakeStore({ f1: BASE });
  await assert.rejects(runHtmlTextFix({ fixes: [{ fileId: "f1", find: ">Megse<", replace: ">Mégse<" }], dry: false, store, write: () => {} }));
});

// ---- the storage write path is a text-literal-only path, the general HTML apply gate is untouched ----
test("storage: applyHtmlTextFix re-plans the fixes under lock and never takes a free-form HTML", () => {
  const src = readFileSync(path.join(import.meta.dirname, "..", "server", "storage.ts"), "utf8").replace(/\r\n/g, "\n");
  const start = src.indexOf("async applyHtmlTextFix(");
  assert.ok(start > 0, "storage.applyHtmlTextFix missing");
  const body = src.slice(start, src.indexOf("\n  }\n", start) > 0 ? src.indexOf("\n  }\n", start) : start + 4000);
  assert.match(body, /planHtmlTextFixes\(/);
  assert.match(body, /for\('update'\)|for\("update"\)/);
  assert.match(body, /expectedContentSha256/);
  assert.match(body, /materialImprovementBackups/);
  assert.doesNotMatch(body.slice(0, body.indexOf(")")), /content\s*:/);
  const general = src.slice(src.indexOf("async applyImprovedFileToOriginal("), src.indexOf("async applyImprovedFileToOriginal(") + 4000);
  assert.match(general, /verifyLessonMethodHtml\(improved\.content\)/);
});
