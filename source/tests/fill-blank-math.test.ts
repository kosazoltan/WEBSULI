import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { checkFillBlank, classifyFillBlank, fillBlankAmbiguousNote, fillBlankSpecProblems } from "../shared/fill-blank-math";
import { generatedTryProblems, newTryProblems } from "../shared/try-scoring";

// MOBIL-KIEG-KETERTELMU (docs/specs/2026-12-07-mobil-kieg-ketertelmu.md): the live 3rd-grade block (lesson c6e58c75…, chapter 5).
const LIVE = {
  text: "Ha 742 − 586-ot számolunk, először az egyeseknél: ___ − 6 = 6, mert kölcsönöztünk. A tízeseknél: ___ − 8 = ? (itt is kell kölcsönzés!)",
  answers: ["12", "3"],
};

test("live block: the first blank is computable (12), the second is open (= ?)", () => {
  assert.deepEqual(classifyFillBlank(LIVE.text), [{ kind: "solved", value: 12 }, { kind: "open" }]);
});

test("live block: 12, 13 is not 'wrong' — the open blank is ambiguous, the key still passes", () => {
  assert.deepEqual(checkFillBlank(LIVE.text, LIVE.answers, ["12", "13"]), { state: "ambiguous", blanks: ["ok", "ambiguous"] });
  assert.deepEqual(checkFillBlank(LIVE.text, LIVE.answers, ["12", "3"]), { state: "correct", blanks: ["ok", "ok"] });
  assert.equal(checkFillBlank(LIVE.text, LIVE.answers, ["11", "3"]).state, "wrong");
  assert.equal(checkFillBlank(LIVE.text, LIVE.answers, ["11", "13"]).state, "wrong", "a wrong computable blank stays wrong");
  assert.equal(checkFillBlank(LIVE.text, LIVE.answers, ["12", "asdf"]).state, "wrong", "a non-number in the open blank is wrong");
  assert.equal(checkFillBlank(LIVE.text, LIVE.answers, ["12", ""]).state, "wrong", "an empty blank is wrong");
});

test("ambiguous note names the lesson's expected value", () => {
  assert.equal(fillBlankAmbiguousNote(LIVE.answers, ["ok", "ambiguous"]), "Jól számoltál! Ez a hely többféleképpen is érthető — a lecke itt ezt várta: 3.");
  assert.equal(fillBlankAmbiguousNote(["4", "5"], ["ambiguous", "ambiguous"]), "Jól számoltál! Ezek a helyek többféleképpen is érthetők — a lecke itt ezeket várta: 4, 5.");
});

test("a computable blank accepts the mathematically correct value even when the key is wrong", () => {
  const text = "5 + ___ = 12";
  assert.deepEqual(classifyFillBlank(text), [{ kind: "solved", value: 7 }]);
  assert.equal(checkFillBlank(text, ["8"], ["7"]).state, "correct");
  assert.equal(checkFillBlank(text, ["8"], ["8"]).state, "correct", "the stored key keeps passing");
  assert.equal(checkFillBlank(text, ["8"], ["9"]).state, "wrong");
});

test("equation forms: result blank, division, reversed sides, decimal comma", () => {
  assert.deepEqual(classifyFillBlank("12 − 4 = ___"), [{ kind: "solved", value: 8 }]);
  assert.deepEqual(classifyFillBlank("___ : 3 = 4"), [{ kind: "solved", value: 12 }]);
  assert.deepEqual(classifyFillBlank("20 = ___ × 4"), [{ kind: "solved", value: 5 }]);
  assert.deepEqual(classifyFillBlank("7,5 + ___ = 10"), [{ kind: "solved", value: 2.5 }]);
  assert.equal(checkFillBlank("7,5 + ___ = 10", ["2,5"], ["2.5"]).state, "correct");
  assert.deepEqual(classifyFillBlank("6 · 7 = ___ és 3 - 1 = ___"), [{ kind: "solved", value: 42 }, { kind: "solved", value: 2 }]);
});

test("not an equation, or not uniquely computable → text (key-only check, unchanged)", () => {
  assert.deepEqual(classifyFillBlank("5 + ___ − 2 = 7"), [{ kind: "text" }], "multi-operator expressions are skipped");
  assert.deepEqual(classifyFillBlank("___ − ___ = 6"), [{ kind: "text" }, { kind: "text" }]);
  assert.deepEqual(classifyFillBlank("Magyarország fővárosa ___."), [{ kind: "text" }]);
  assert.deepEqual(classifyFillBlank("Ha 742 − 586-ot számolunk, ___ marad."), [{ kind: "text" }]);
  assert.deepEqual(classifyFillBlank("___ : 0 = 4"), [{ kind: "text" }], "division by zero is not solvable");
  assert.equal(checkFillBlank("Magyarország fővárosa ___.", ["Budapest"], ["budapest"]).state, "correct");
  assert.equal(checkFillBlank("Magyarország fővárosa ___.", ["Budapest"], ["Pécs"]).state, "wrong");
});

test("generation gate: an open blank and a key contradicting its equation get a repair message", () => {
  const live = fillBlankSpecProblems(LIVE.text, LIVE.answers);
  assert.equal(live.length, 1);
  assert.match(live[0], /2\. hely.*nem számolható ki egyértelműen/);
  const wrongKey = fillBlankSpecProblems("5 + ___ = 12", ["8"]);
  assert.equal(wrongKey.length, 1);
  assert.match(wrongKey[0], /1\. hely.*\(8\).*7/);
  assert.deepEqual(fillBlankSpecProblems("5 + ___ = 12", ["7"]), []);
  assert.deepEqual(fillBlankSpecProblems("Magyarország fővárosa ___.", ["Budapest"]), []);
  assert.equal(generatedTryProblems("fillBlank", LIVE).length, 1, "wired into the generation boundary");
  assert.deepEqual(generatedTryProblems("fillBlank", { text: "5 + ___ = 12", answers: ["7"] }), []);
});

test("a leading negative number keeps its sign", () => {
  assert.deepEqual(classifyFillBlank("−5 + 3 = ___"), [{ kind: "solved", value: -2 }]);
  assert.deepEqual(classifyFillBlank("-5 + ___ = 2"), [{ kind: "solved", value: 7 }]);
  assert.equal(checkFillBlank("-5 + ___ = 2", ["7"], ["-3"]).state, "wrong");
  assert.equal(checkFillBlank("-5 + ___ = 2", ["7"], ["7"]).state, "correct");
  assert.deepEqual(classifyFillBlank("8 - 5 = ___"), [{ kind: "solved", value: 3 }]);
});

test("source guard: the learner-side FillBlank uses the shared checker", () => {
  const src = readFileSync(new URL("../client/src/lesson-runtime/blocks/try-blocks.tsx", import.meta.url), "utf8");
  assert.match(src, /from "@shared\/fill-blank-math"/);
  assert.match(src, /checkFillBlank\(/);
});

test("review #900: no rounding of the computed value; parenthesised continuation stays key-only", () => {
  assert.equal(checkFillBlank("0.0000000004 + 0 = ___", ["0.0000000004"], ["0"]).state, "wrong");
  assert.deepEqual(fillBlankSpecProblems("1 : 3 = ___", ["0.3333333333333333"]), []);
  assert.deepEqual(fillBlankSpecProblems("0.1 + 0.2 = ___", ["0.3"]), []);
  assert.equal(classifyFillBlank("___ + 3 = 2 × (4 + 1)")[0].kind, "text");
  assert.equal(classifyFillBlank("(1 + 2) + ___ = 5")[0].kind, "text");
  assert.equal(checkFillBlank("___ + 3 = 2 × (4 + 1)", ["7"], ["-1"]).state, "wrong");
});

test("review #900: impossible division, signs, sentence '?', many '?', precision, infinity, duplicate repair", () => {
  assert.equal(classifyFillBlank("0 : ___ = 5")[0].kind, "text");
  assert.deepEqual(classifyFillBlank("-5 + 3 = ___")[0], { kind: "solved", value: -2 });
  assert.deepEqual(classifyFillBlank("3 + +4 = ___")[0], { kind: "solved", value: 7 });
  assert.deepEqual(classifyFillBlank("Mennyi 3 + 4 = ___?")[0], { kind: "solved", value: 7 });
  assert.equal(classifyFillBlank("___ + ? = ?")[0].kind, "open");
  assert.equal(checkFillBlank("3 + 4 = ___", ["8"], ["+7"]).state, "correct");
  assert.equal(checkFillBlank("3 + 4 = ___", ["8"], ["7.0000000001"]).state, "wrong");
  assert.equal(checkFillBlank("___ + ? = 5", ["2"], ["9".repeat(400)]).state, "wrong");
  const bad = { kind: "try", tryKind: "fillBlank", spec: { text: "___ + ? = ?", answers: ["1"] } };
  const host = (n: number) => ({ sections: [{ blocks: Array.from({ length: n }, () => bad) }] });
  assert.equal(newTryProblems(host(1), host(1)).length, 0);
  assert.equal(newTryProblems(host(1), host(2)).length, 1);
});

test("review #903: never solve a partial equation across a sign, power or implicit product", () => {
  for (const [text, key, partial] of [
    ["___ + 2 = 3²", "7", "1"],
    ["___ + 2 = 3 ^ 2", "7", "1"],
    ["2^3 + ___ = 11", "3", "8"],
    ["___ + 3 = 2(4 + 1)", "7", "-1"],
    ["(4 + 1)2 = ___ + 3", "7", "-1"],
    ["−___ + 2 = 3", "-1", "1"],
    ["- ___ = 2 + 3", "-5", "5"],
    ["___ + 1 = 3!", "5", "2"],
    ["___ + 1 = 3x", "5", "2"],
    ["___ + 1 = 3 %", "-0,97", "2"],
    ["___ + 1 = 3 × x", "5", "2"],
    ["___ + 1 = .5", "-0,5", "4"],
    ["√9 + ___ = 5", "2", "-4"],
    ["___ = 1 + 2³.", "9", "3"],
    ["___ = 1 + 2e3", "2001", "3"],
  ]) {
    assert.deepEqual(classifyFillBlank(text), [{ kind: "text" }], text);
    assert.deepEqual(fillBlankSpecProblems(text, [key]), [], text);
    assert.equal(checkFillBlank(text, [key], [key]).state, "correct", text);
    assert.equal(checkFillBlank(text, [key], [partial]).state, "wrong", text);
  }
  assert.equal(classifyFillBlank("___ + ? = 3²")[0].kind, "text");
  assert.deepEqual(classifyFillBlank("Számold ki: −3 + ___ = 1. Majd: 2 × ___ = ? (itt becsülj!)"), [
    { kind: "solved", value: 4 }, { kind: "open" },
  ]);
});

test("review #903: tolerance cannot swallow whole units or round tiny results to zero", () => {
  for (const [text, correct, wrong] of [
    ["___ + 0 = 1000000000000000", "1000000000000000", "1000000000000001"],
    ["___ + 0 = 0.0000000000000001", "0.0000000000000001", "0"],
    ["1000000000000000 + 1 = ___", "1000000000000001", "1000000000000000"],
  ]) {
    assert.equal(checkFillBlank(text, [correct], [wrong]).state, "wrong", text);
    assert.equal(fillBlankSpecProblems(text, [wrong]).length, 1, text);
    assert.deepEqual(fillBlankSpecProblems(text, [correct]), [], text);
  }
  assert.equal(classifyFillBlank("___ + 0 = 9007199254740993")[0].kind, "text");
  assert.equal(classifyFillBlank("9007199254740991 + 2 = ___")[0].kind, "text");
  assert.deepEqual(classifyFillBlank("___ : 5 = 0"), [{ kind: "solved", value: 0 }]);
});
