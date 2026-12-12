import { test } from "node:test";
import assert from "node:assert/strict";
import { auditReport, checkAudit, clipUnits, planRevoice, type AuditClip } from "../scripts/kisfilm-nyelvi-lib";

// KISFILM-NYELVI-NATIV-HANG (owner 12-03): the audit of the finished language clips and the re-voice plan — pure parts, no DB.

const units = [{ say: "Az alma angolul apple." }, { say: "Ez csak magyar mondat." }, { say: "Mondd: I am happy." }];

test("audit answer: a marked text must be the original text with tags only — a changed text is rejected, not guessed", () => {
  const r = checkAudit({
    units: [{ i: 0, marked: "Az alma angolul [en]apple[/en]." }, { i: 2, marked: "Mondd: [en]I'm happy[/en]." }, { i: 9, marked: "x" }],
    issues: [{ i: 2, type: "nyelvhelyesseg", detail: "példa", fix: "Mondd: [en]I am happy![/en]" }, { i: 1, type: "valami", detail: "egyéb" }, { i: 0, type: "tartalom", detail: "rossz jelölés", fix: "[en]apple" }],
  }, units, "en");
  assert.deepEqual(r.marked, ["Az alma angolul [en]apple[/en].", null, null]);
  assert.ok(r.problems.some((p) => p.startsWith("2:")), r.problems.join(" | "));
  assert.ok(r.problems.some((p) => p.includes("hibás egység")));
  assert.equal(r.issues.length, 3);
  assert.equal(r.issues[1].type, "egyeb");
  assert.equal(r.issues[2].fix, undefined, "a broken fix mark is dropped");
  assert.equal(r.issues[0].fix, "Mondd: [en]I am happy![/en]");
});

test("audit answer: a null / non-object / units-less answer throws (stored as a retryable error, not a clean audit)", () => {
  for (const bad of [null, undefined, "x", [], {}, { units: "a" }, { units: [], issues: {} }]) assert.throws(() => checkAudit(bad, units, "en"), /érvénytelen auditválasz/);
  assert.doesNotThrow(() => checkAudit({ units: [] }, units, "en"));
});

test("clip units: code steps with visual texts, video scenes with overlay texts", () => {
  const code = clipUnits({ kind: "code", steps: [{ say: "A", visual: { kind: "compare", left: "I play", right: "she plays" } }] });
  assert.deepEqual(code, { kind: "code", units: [{ say: "A", screen: ["I play", "she plays"] }] });
  const video = clipUnits({ v: 2, scenes: [{ say: "B", overlay: { kind: "title", text: "Hello" } }, { say: "C" }] });
  assert.deepEqual(video, { kind: "video", units: [{ say: "B", screen: ["Hello"] }, { say: "C", screen: [] }] });
});

const clip = (extra: Partial<AuditClip> = {}): AuditClip => ({
  key: "l1:0", lessonId: "l1", sectionIndex: 0, lessonTitle: "Present Simple", subject: "Angol nyelv", classroom: 6, heading: "H", kind: "code",
  texts: units.map((u) => u.say), marked: ["Az alma angolul [en]apple[/en].", null, null], foreignUnits: 1, issues: [], markProblems: [], usd: 0.001, model: "m", ...extra,
});

test("re-voice plan: marked texts, a valid fix applied (or not with --no-fixes), cost by characters; nothing to do → null", () => {
  const p = planRevoice(clip({ issues: [{ i: 2, type: "nyelvhelyesseg", detail: "x", fix: "Mondd: [en]I am happy![/en]", fixMarked: true }] }), { fixes: true });
  // nyelvkapu: an unchecked fix is not applied, and the unit stays unmarked ("I am happy") → the Hungarian voice would read it → no plan
  assert.equal(planRevoice(clip({ issues: [{ i: 2, type: "nyelvhelyesseg", detail: "x", fix: "Mondd: I am happy!" }] }), { fixes: true }), null, "an unchecked (possibly unmarked) fix is not applied");
  assert.ok(p);
  assert.deepEqual(p!.texts, ["Az alma angolul [en]apple[/en].", "Ez csak magyar mondat.", "Mondd: [en]I am happy![/en]"]);
  assert.equal(p!.fixes, 1);
  assert.equal(p!.foreignUnits, 2);
  const chars = "Az alma angolul apple.".length + "Ez csak magyar mondat.".length + "Mondd: I am happy!".length;
  // the direct ElevenLabs fallback (0.0003 USD per char) is the upper bound the cost cap must cover
  assert.ok(Math.abs(p!.estimateUsd - (chars * 0.0003 + 3 * 0.001)) < 1e-4);
  const noFix = planRevoice(clip({ issues: [{ i: 2, type: "nyelvhelyesseg", detail: "x", fix: "Mondd: [en]I am happy![/en]" }] }), { fixes: false });
  assert.equal(noFix, null, "nyelvkapu: without the fix the unit keeps an unmarked \"I am happy\" → not re-voiced");
  const noFixMarked = planRevoice(clip({ marked: ["Az alma angolul [en]apple[/en].", null, "Mondd: [en]I am happy[/en]."], issues: [{ i: 2, type: "nyelvhelyesseg", detail: "x", fix: "Mondd: [en]I am happy![/en]" }] }), { fixes: false });
  assert.equal(noFixMarked!.texts[2], "Mondd: [en]I am happy[/en].");
  assert.equal(planRevoice(clip({ marked: [null, null, null], foreignUnits: 0 }), { fixes: true }), null);
  assert.equal(planRevoice(clip({ subject: "Matematika" }), { fixes: true }), null, "only language lessons");
  assert.equal(planRevoice(clip({ error: "HTTP 500" }), { fixes: true }), null);
  assert.equal(planRevoice(clip({ markProblems: ["2: a jelölt szöveg eltér az eredetitől"] }), { fixes: true }), null, "an unmarked foreign unit would stay Hungarian → skipped");
});

test("audit report: summary counts the clips the Hungarian voice read foreign text in", () => {
  const md = auditReport({ updatedAt: "t", totalUsd: 0.5, clips: { a: clip(), b: clip({ key: "l1:1", sectionIndex: 1, marked: [null, null, null], foreignUnits: 0, issues: [{ i: 0, type: "tartalom", detail: "rossz | magyarázat" }] }) } });
  assert.match(md, /MAGYAR hang olvasta \(HIBÁS, újrahangosítandó\): \*\*1\*\* kisfilm/);
  assert.match(md, /tartalmi hiba: 1 kisfilm/);
  assert.doesNotMatch(md, /rossz \| magyarázat/, "table cell pipes escaped");
});
