import { test } from "node:test";
import { fusionFixture } from "../shared/fixtures/lesson-fusion";
import { releaseTtsCheck } from "../server/studio/gates/release-gate";
import { GATE_MODES } from "../server/studio/gates/config";
import { ttsAudioHash } from "../shared/tts-audio-key";
import assert from "node:assert/strict";
import { releaseGate, forbiddenTextHits, rulesFingerprint } from "../server/studio/gates/release-gate";
import { OPEN_ANSWER_RULES_VERSION } from "../shared/lesson-experience-score";
import type { Lesson } from "../shared/lesson-schema";

/** Segédfunkció egy minimális, érvényes lecke létrehozásához. */
function createValidLesson(): Lesson {
  return fusionFixture();
}

test("releaseGate — sikeres átmenés érvényes leckével", async (t) => {
  const lesson = createValidLesson();
  const result = releaseGate({ visuals: [],
    lesson,
    rulesVersion: OPEN_ANSWER_RULES_VERSION,
    rulesFingerprint: rulesFingerprint(),
  });

  assert.strictEqual(result.ok, true, `Várhatóan sikeres: ${result.problems.join(", ")}`);
  assert.strictEqual(result.metrics.schemaOk, 1);
});

test("releaseGate — sémahiba esetén bukás", async (t) => {
  const invalidLesson = createValidLesson();
  // @ts-expect-error - szándékos hibás adat a teszthez
  invalidLesson.title = 123;

  const result = releaseGate({ visuals: [], lesson: invalidLesson as any });
  assert.strictEqual(result.ok, false);
  assert.ok(result.problems.some(p => p.includes("séma")));
});

test("forbiddenTextHits — tiltott minták ellenőrzése", async (t) => {
  await t.test("unclosed markdown (**)", () => {
    const lesson = createValidLesson();
    // @ts-expect-error
    lesson.sections[0].blocks[0].text = "Ez egy **félkövér szöveg";
    const hits = forbiddenTextHits(lesson);
    assert.ok(hits.some(h => h.pattern === "markdown-unclosed"));
  });

  await t.test("helykitöltő (TODO)", () => {
    const lesson = createValidLesson();
    // @ts-expect-error
    lesson.sections[0].blocks[0].text = "TODO: írj ide valamit";
    const hits = forbiddenTextHits(lesson);
    assert.ok(hits.some(h => h.pattern === "placeholder"));
  });

  await t.test("forrásfájl utalás (PDF)", () => {
    const lesson = createValidLesson();
    // @ts-expect-error
    lesson.sections[0].blocks[0].text = "Nézd meg a PDF-et!";
    const hits = forbiddenTextHits(lesson);
    assert.ok(hits.some(h => h.pattern === "source-file"));
  });

  await t.test("forrás utalás visszajelzésben (a forrás szerint)", () => {
    const lesson = createValidLesson();
    // @ts-expect-error
    lesson.sections[0].blocks[0].text = "A forrás szerint ez így van.";
    const hits = forbiddenTextHits(lesson);
    assert.ok(hits.some(h => h.pattern === "source-file"));
  });

  await t.test("nyers URL", () => {
    const lesson = createValidLesson();
    // @ts-expect-error
    lesson.sections[0].blocks[0].text = "Láxd itt: https://google.com";
    const hits = forbiddenTextHits(lesson);
    assert.ok(hits.some(h => h.pattern === "raw-url"));
  });

  await t.test("üres táblacella (| |)", () => {
    const lesson = createValidLesson();
    // @ts-expect-error
    lesson.sections[0].blocks[0].text = "Ez egy táblázat: | |";
    const hits = forbiddenTextHits(lesson);
    assert.ok(hits.some(h => h.pattern === "empty-cell"));
  });

  {
    await t.test("megengedett kérdés mezőben", () => {
      const lesson = createValidLesson();
      lesson.sections[0].blocks[0] = {
        kind: "check",
        question: "Melyik a helyes? ___",
        options: ["A", "B"],
        correctIndex: 0,
        feedbackPerOption: ["Ok", "Nem"],
        coversConceptIds: ["c1"]
      };
      const hits = forbiddenTextHits(lesson);
      assert.strictEqual(hits.length, 0, "A kérdésben a ___ megengedett");
    });

    await t.test("megengedett try blokkban", () => {
      const lesson = createValidLesson();
      lesson.sections[0].blocks[0] = {
        kind: "try",
        tryKind: "fillBlank",
        spec: {},
        coversConceptIds: ["c1"]
      };
      lesson.sections[0].blocks[0].spec.text = "Kitöltendő: ___";
      const hits = forbiddenTextHits(lesson);
      assert.strictEqual(hits.length, 0, "A try blokk specében a ___ megengedett");
    });

    await t.test("tiltott sima szövegben", () => {
      const lesson = createValidLesson();
      // @ts-expect-error
      lesson.sections[0].blocks[0].text = "Ez egy ___ hiba.";
      const hits = forbiddenTextHits(lesson);
      assert.ok(hits.some(h => h.pattern === "underscores"));
    });
  }


  await t.test("machine_keys (credit, svg) figyelmen kívül hagyása", () => {
    const lesson = createValidLesson();
    // @ts-expect-error
    lesson.sections[0].blocks[0].credit = "Szuper autor";
    // @ts-expect-error
    lesson.sections[0].blocks[0].svg = "___";
    const hits = forbiddenTextHits(lesson);
    assert.strictEqual(hits.length, 0, "A gépi mezőkben az aláhúzások nem okoznak hibát");
  });
});

test("releaseGate — szabályverzió és lenyomat ellenőrzése", async (t) => {
  const lesson = createValidLesson();

  await t.test("verzió eltérés", () => {
    const result = releaseGate({ visuals: [],
      lesson,
      rulesVersion: "999-wrong-version",
      rulesFingerprint: rulesFingerprint(),
    });
    assert.ok(result.problems.some(p => p.includes("a bank más szabállyal készült")));
  });

  await t.test("lenyomat eltérés", () => {
    const result = releaseGate({ visuals: [],
      lesson,
      rulesVersion: OPEN_ANSWER_RULES_VERSION,
      rulesFingerprint: "wrong-hash",
    });
    assert.ok(result.problems.some(p => p.includes("lenyomata eltér")));
  });

  await t.test("hiányzó verzió, de megadott lenyomat", () => {
    const result = releaseGate({ visuals: [],
      lesson,
      rulesFingerprint: rulesFingerprint(),
    } as any);
    assert.ok(result.problems.some(p => p.includes("verzió: hiányzik")));
  });
});

test("SK4 TTS: en-GB lecke egy hiányzó hanggal → hiba a megnevezett szóval; magyar leckénél nem fut; alap üzemmód report, a kapu enforce", async () => {
  const lesson = { experience: { language: "en-GB", glossary: [{ word: "apple", example: "I eat an apple." }, { word: "pear", example: "A pear is green." }] } };
  const have = new Set(await Promise.all(["apple", "I eat an apple.", "pear"].map((t) => ttsAudioHash(t, "en-GB"))));
  const r = await releaseTtsCheck(lesson, async (ids) => new Set(ids.filter((id) => have.has(id))));
  assert.equal(r?.ok, false);
  assert.equal(r?.metrics.missing, 1);
  assert.match(r!.problems[0], /A pear is green/u);
  assert.equal(await releaseTtsCheck({ experience: { language: "hu", glossary: [{ word: "alma", example: "Almát eszem." }] } }, async () => new Set()), null);
  assert.deepEqual([GATE_MODES.release, GATE_MODES.ttsPresence], ["enforce", "report"]);
});

test("review #667: a forráskép sourceUrl mezője gépi mező (nem nyers URL a tananyagban)", () => {
  const lesson = createValidLesson() as unknown as { sections: Array<{ blocks: Array<Record<string, unknown>> }> };
  lesson.sections[0].blocks[0].sourceUrl = "https://example.org/kep.png";
  assert.equal(forbiddenTextHits(lesson).filter((h) => h.pattern === "raw-url").length, 0);
});
