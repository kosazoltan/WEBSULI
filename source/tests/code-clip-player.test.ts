import assert from "node:assert/strict";
import test from "node:test";
import { CLIP_TRANSITIONS, CODE_CLIP_VARIANTS } from "../shared/clip-variants";
import { CODE_CLIP_ROLES, servedClipSchema, isCodeClip } from "../shared/clip-scene";
import { FIXTURE_DRAFT_PLAY, fixtureCodeClip } from "../shared/fixtures/code-clip";
import { clipLook } from "../client/src/lesson-runtime/clips/code/look";
import { ROLE_LABEL, TRANSITION_FX } from "../client/src/lesson-runtime/clips/code/fx";
import { clipRuns } from "../client/src/lesson-runtime/clips/clip-runs";

// KISFILM-KODBOL K2: a lejátszó tiszta részei (megjelenés, áttűnés-receptek, vegyes lista) böngésző nélkül.
test("minden változatból teljes megjelenés lesz (betű, kártyastílus minden tónusra)", () => {
  for (const v of CODE_CLIP_VARIANTS) {
    const look = clipLook(v);
    assert.ok(look.display.family && look.body.family, v.id);
    for (const tone of ["main", "chip", "good", "bad", "accent"] as const) assert.ok(look.card(tone).color, `${v.id} ${tone}`);
    if (v.family === "studio") assert.equal(look.dark, true, `${v.id}: az 5–8. sötét táblás stílus (v3)`);
  }
});

test("minden áttűnésnek és szerepnek van receptje / címkéje", () => {
  for (const t of CLIP_TRANSITIONS) assert.ok(TRANSITION_FX[t], t);
  for (const r of CODE_CLIP_ROLES) assert.ok(ROLE_LABEL[r], r);
});

test("a kiszolgált kisfilm v2 vagy v3; a vegyes lista szakaszokra bomlik", () => {
  const code = fixtureCodeClip(FIXTURE_DRAFT_PLAY, { band: "explorer", family: "play", variant: "play-sziget" });
  assert.equal(servedClipSchema.safeParse(code).success, true);
  assert.equal(isCodeClip(code), true);
  const v2 = { v: 2 as const, band: "laboratory" as const, title: "Videós", shots: [], scenes: [] };
  const runs = clipRuns([{ sectionIndex: 0, heading: "a", clip: code }, { sectionIndex: 1, heading: "b", clip: code }, { sectionIndex: 2, heading: "c", clip: v2 }, { sectionIndex: 3, heading: "d", clip: code }]);
  assert.deepEqual(runs.map((r) => [r.kind, r.items.map((i) => i.sectionIndex)]), [["code", [0, 1]], ["v2", [2]], ["code", [3]]]);
});
