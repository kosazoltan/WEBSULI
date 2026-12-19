import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { ladderTiersFromBank } from "../client/src/data/wordLadder/banks";
import { WORD_LADDER_EN } from "../client/src/data/wordLadder/en";
import { VOCAB_EN } from "../client/src/data/vocabBank/vocab-en";
import { ladderReviewStepMap, reviewKeyFitsBand, withVocabularySteps } from "../client/src/lib/wordLadder/review";
import { ladderGradeWindow, ladderStepBuckets, windowLadderSteps } from "../client/src/lib/wordLadderGrading";

/*
 * Review #768 (docs/specs/2026-11-22-szoletra-szintezes.md): the grade band applies to restored reviews too — an item
 * missed earlier on the same grade under the old (unbanded) rules must not come back above the band (e.g. `en4-001`, B2,
 * on grade 3 where the band ends at step 5). Out-of-band reviews are skipped for the run, not deleted.
 */
const GAME = "word-ladder-hu-en";
const buckets = ladderStepBuckets(ladderTiersFromBank(WORD_LADDER_EN), "en");
const stepByKey = ladderReviewStepMap(buckets, (item) => (item.id === undefined ? null : `bank:${GAME}:${String(item.id)}`));

test("review #768: a restored bank item above the grade band is skipped; in-band, material and unknown keys pass", () => {
  const win3 = ladderGradeWindow(3);
  assert.ok((stepByKey.get(`bank:${GAME}:en4-001`) ?? -1) > win3.maxStep, "en4-001 lies above the grade-3 band");
  assert.equal(reviewKeyFitsBand(`bank:${GAME}:en4-001`, stepByKey, win3), false);
  const inBand = windowLadderSteps(buckets, 3).flat()[0]!;
  assert.equal(reviewKeyFitsBand(`bank:${GAME}:${String(inBand.id)}`, stepByKey, win3), true);
  assert.equal(reviewKeyFitsBand("mat:lecke-1", stepByKey, win3), true, "material items are not graded by the ladder");
  assert.equal(reviewKeyFitsBand(`bank:${GAME}:nincs-ilyen`, stepByKey, win3), true, "unknown keys keep the old behaviour");
});

test("review #913: the complete vocabulary, not a sampled run, gates old reviews", () => {
  const high = "vocab:en:en4-work-001";
  const win3 = ladderGradeWindow(3);
  assert.equal(reviewKeyFitsBand(high, stepByKey, win3), false, "no ungraded vocabulary while loading");
  const map = withVocabularySteps(stepByKey, "en", VOCAB_EN);
  assert.equal(map.get(high), 13);
  assert.equal(reviewKeyFitsBand(high, map, win3), false);
  assert.equal(reviewKeyFitsBand(high, map, ladderGradeWindow(12)), true);
  assert.equal(reviewKeyFitsBand("vocab:en:en0-animals-046", map, win3), true);
  assert.equal(reviewKeyFitsBand("vocab:en:removed", map, win3), false);
  assert.equal(reviewKeyFitsBand("mat:lesson-1", map, win3), true);
  assert.equal(map.size, stepByKey.size + VOCAB_EN.length);
});

test("review #768: the page's restore() applies the band filter", () => {
  const page = readFileSync(fileURLToPath(new URL("../client/src/pages/WordLadderHuEn.tsx", import.meta.url)), "utf8");
  const restore = page.slice(page.indexOf("restore: (it) => {"), page.indexOf("restore: (it) => {") + 1200);
  assert.match(restore, /reviewKeyFitsBand\(/);
  assert.match(page, /withVocabularySteps\(manualSteps, lang, vocabMeanings\?\.values\(\)/);
});
