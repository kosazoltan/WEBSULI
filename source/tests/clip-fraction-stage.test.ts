import test from "node:test";
import assert from "node:assert/strict";
import { expansionCaption, expansionPair, expansionRecording, isExpansionFilm } from "../client/src/lesson-runtime/clips/code/fraction-stage";
import { fractionFrame } from "../client/src/lesson-runtime/clips/code/fraction-drawing";
import { FIXTURE_DRAFT_STUDIO, fixtureCodeClip } from "../shared/fixtures/code-clip";
import type { CodeClipStep } from "../shared/clip-scene";

test("Csak az azonos narrációjú és hangú teljes fejezet kapja a jóváhagyott rendezést", () => {
  const film = fixtureCodeClip(FIXTURE_DRAFT_STUDIO, { band: "studio", family: "studio", variant: "studio-millimeter" });
  assert.equal(isExpansionFilm(film), false);
  const steps: CodeClipStep[] = expansionRecording.map((voice, i) => ({...film.steps[i], ...voice}));
  assert.ok(isExpansionFilm({...film, steps}));
  assert.ok(!isExpansionFilm({...film, steps: steps.slice(1)}));
  steps[1] = { ...steps[1], say: steps[0].say };
  assert.ok(!isExpansionFilm({...film, steps}));
});

test("Az osztás változik, a színes terület vége és a közös pont nem", () => {
  for (let t = 0; t < 7105; t += 10) {
    const s = fractionFrame(3, t);
    assert.equal(s.end, 2 / 3);
    if (s.proof) assert.equal(s.split, 1);
    if (t < 5829) assert.equal(s.proof, false);
  }
  assert.equal(fractionFrame(3, 3500, true).split, 0);
  assert.equal(fractionFrame(3, 4200, true).split, 1);
  assert.equal(fractionFrame(4, 4952).nine, 1);
  assert.equal(fractionFrame(5, 11542).twenty, false);
  assert.equal(fractionFrame(5, 11543).twenty, true);
  assert.doesNotMatch(expansionCaption(5,11542), /20/);
  assert.match(expansionCaption(5,11543), /20/);
});

test("Csak az egyértelmű, pontosan levezetett bővítés kap közös számábrát", () => {
  const base: CodeClipStep = { role:"proof", say:"Négy hatod.", visual:{kind:"equation",lines:["2 × 2 = 4","3 · 2 = 6"],result:"2/3 = 4/6"} };
  assert.deepEqual(expansionPair(base),{a:2,b:3,n:4,d:6});
  assert.equal(expansionPair({...base,role:"mistake"}),null);
  for (const result of ["2/3=2/6","2/0=4/0","4/6=2/3","2/3=6/9","2/3=4/6 kg","1/2=1/2"]) {
    assert.equal(expansionPair({...base,visual:{kind:"equation",lines:["2 × 2 = 4","3 · 2 = 6"],result}}),null);
  }
});
