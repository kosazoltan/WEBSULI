import test from "node:test";
import assert from "node:assert/strict";
import { forbiddenTextHits } from "../server/studio/gates/release-gate";

/* P-033 SK5c (docs/specs/2026-12-02-p033-sk5c-kiegeszitos-hely.md): a kiegészítős feladat kitöltendő helye (`___`) a kidolgozott
   példa feladatában és a válaszlehetőségekben nem hamis riasztás; máshol (magyarázat, megoldás, visszajelzés) továbbra is jelzés. */

const underscores = (value: unknown) => forbiddenTextHits(value).filter((h) => h.pattern === "underscores").map((h) => h.path);

test("K1: example.problem, check.options, quiz options — a ___ megengedett", () => {
  const lesson = {
    sections: [{ blocks: [
      { kind: "example", problem: "Egészítsd ki: My sister ___ at 7 o'clock. She ___ breakfast.", solution: "gets up, has" },
      { kind: "check", question: "Melyik mondatba illik a There's?", options: ["___ a computer.", "___ five books."], correctIndex: 0, feedbackPerOption: ["Igen.", "Nem."] },
    ] }],
    experience: { quiz: [{ question: "Melyik illik?", options: ["___ a desk.", "___ two windows."], correctIndex: 0 }] },
  };
  assert.deepEqual(underscores(lesson), []);
});

test("K2: mutációk — a ___ a magyarázatban, a megoldásban, a visszajelzésben és hasonló nevű kulcsban jelez", () => {
  const cases: Array<[unknown, string]> = [
    [{ sections: [{ blocks: [{ kind: "explain", text: "Ez egy ___ hiba." }] }] }, "lesson.sections[0].blocks[0].text"],
    [{ sections: [{ blocks: [{ kind: "example", problem: "Számold ki!", solution: "Az eredmény ___." }] }] }, "lesson.sections[0].blocks[0].solution"],
    [{ sections: [{ blocks: [{ kind: "check", question: "Kérdés?", options: ["a", "b"], feedbackPerOption: ["Jó: ___", "Nem."] }] }] }, "lesson.sections[0].blocks[0].feedbackPerOption[0]"],
    [{ sections: [{ blocks: [{ kind: "example", problemNote: "___" }] }] }, "lesson.sections[0].blocks[0].problemNote"],
    [{ sections: [{ blocks: [{ kind: "example", options: "___" }] }] }, "lesson.sections[0].blocks[0].options"],
  ];
  for (const [lesson, path] of cases) assert.deepEqual(underscores(lesson), [path], path);
});

test("K3: a felmentés csak a ___-re szól — a helykitöltő a problem mezőben is jelez", () => {
  const hits = forbiddenTextHits({ sections: [{ blocks: [{ kind: "example", problem: "TODO: feladat ___" }] }] });
  assert.deepEqual(hits.map((h) => h.pattern), ["placeholder"]);
});
