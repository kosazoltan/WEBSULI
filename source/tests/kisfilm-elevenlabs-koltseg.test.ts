import { test } from "node:test";
import assert from "node:assert/strict";
import { clipBandFor } from "../shared/clip-style";
import { lessonSchema } from "../shared/lesson-schema";
import { fusionFixture } from "../shared/fixtures/lesson-fusion";
import { FIXTURE_DRAFT_STUDIO, FIXTURE_SOURCE_STUDIO } from "../shared/fixtures/code-clip";
import { clipSource } from "../shared/lesson-clip";
import { mediaId } from "../server/lesson-clip-media";
import { codeClipCostUsd, makeChapterCodeClip } from "../server/lesson-clips-code";
import type { ClipDeps } from "../server/lesson-clips";

// Spec: docs/specs/2026-12-05-kisfilm-elevenlabs-koltseg.md — the voice's character fee is part of the clip cost cap. The direct
// ElevenLabs route (credits, plan quota) was retired on 2026-12-29 (docs/specs/2026-12-29-f20-modellcsere.md).

test("codeClipCostUsd adds the metered voice fee; a code chapter sums the usd of every voice buffer (retries included)", async () => {
  assert.equal(codeClipCostUsd({ chats: 1, speeches: 2, hears: 2, timings: 2, ttsUsd: 0.05 }), 0.536, "0.48 + 0.004 + 0.001 + 0.001 + 0.05");
  assert.equal(codeClipCostUsd({ chats: 1, speeches: 0, hears: 0, timings: 0 }), 0.48, "unmetered Astra estimate");
  const l = fusionFixture();
  l.classroom = 6;
  l.subject = "Matematika";
  const explain = l.sections.flatMap((s) => s.blocks).find((b) => b.kind === "explain")!;
  l.sections[0] = { ...l.sections[0], heading: "Törtek bővítése", blocks: [{ ...explain, text: FIXTURE_SOURCE_STUDIO } as typeof explain] };
  lessonSchema.parse(l);
  let n = 0;
  const deps: ClipDeps = {
    chat: async () => JSON.stringify(FIXTURE_DRAFT_STUDIO),
    image: async () => { throw new Error("no image"); },
    check: async () => { throw new Error("no check"); },
    still: async () => { throw new Error("no still"); },
    speech: async (text) => { n++; return Object.assign(Buffer.from(`hang:${text}`), { tts: "openrouter-elevenlabs", usd: 0.01, credits: 50 }); },
    hear: async (audio) => audio.toString().replace(/^hang:/, ""),
    audioMs: () => 6200,
  };
  const r = await makeChapterCodeClip({ title: l.title, subject: l.subject, classroom: 6, heading: l.sections[0].heading, source: clipSource(l, 0)!, animateIndexes: [], lessonId: "x", sectionIndex: 0 }, clipBandFor(6), deps, async (_k, _m, b) => mediaId(b));
  assert.ok(n > 0);
  assert.ok(Math.abs((r.stats.ttsUsd ?? 0) - n * 0.01) < 1e-9, `ttsUsd ${r.stats.ttsUsd} for ${n} voices`);
  assert.equal(r.stats.ttsCredits, n * 50);
  assert.ok(codeClipCostUsd(r.stats) >= n * 0.01);
});
