import assert from "node:assert/strict";
import test from "node:test";
import {
  CLIP_FAMILIES, CLIP_TYPOGRAPHY, CLIP_VARIANT_AXES, CODE_CLIP_VARIANTS, clipVariantOrder, clipVariantsOf, codeClipFamily, codeClipVariantFor, variantAxisValue,
} from "../shared/clip-variants";
import { EXPERIENCE_THEMES } from "../shared/lesson-experience";

// KISFILM-KODBOL K1: legalább 15 előre definiált grafikai változat, determinisztikus, szomszéd-ismétlés nélküli, korosztályhoz illő választás.
const HEX = /^#[0-9a-f]{6}$/;
const lessonIds = Array.from({ length: 200 }, (_, i) => `lecke-${i}-${(i * 7919).toString(16)}`);

test("legalább 15 különböző változat, családonként legalább 5, egyedi azonosítóval", () => {
  assert.ok(CODE_CLIP_VARIANTS.length >= 15 && CODE_CLIP_VARIANTS.length <= 24, String(CODE_CLIP_VARIANTS.length));
  assert.equal(new Set(CODE_CLIP_VARIANTS.map((v) => v.id)).size, CODE_CLIP_VARIANTS.length);
  for (const family of CLIP_FAMILIES) assert.ok(clipVariantsOf(family).length >= 5, family);
  for (const v of CODE_CLIP_VARIANTS) {
    assert.match(v.id, /^[a-z0-9-]{3,40}$/);
    for (const color of [...v.palette.sky, v.palette.ground, v.palette.ink, v.palette.panel, v.palette.accent, v.palette.accent2, v.palette.good, v.palette.bad, v.palette.glow]) assert.match(color, HEX, `${v.id} ${color}`);
    assert.ok(CLIP_TYPOGRAPHY[v.typography], `${v.id} tipográfia`);
    for (const theme of v.themes) assert.ok((EXPERIENCE_THEMES as readonly string[]).includes(theme), `${v.id} téma ${theme}`);
  }
});

test("egy családon belül minden tengely (világ, paletta, kiemelő, ábra-skin, áttűnés, tipográfia) egyedi", () => {
  for (const family of CLIP_FAMILIES) for (const axis of CLIP_VARIANT_AXES) {
    const values = clipVariantsOf(family).map((v) => variantAxisValue(v, axis));
    assert.equal(new Set(values).size, values.length, `${family} / ${axis}`);
  }
});

test("szomszédos fejezetek minden tengelyen különböznek (200 lecke × 12 fejezet × 3 család, témával és anélkül)", () => {
  for (const family of CLIP_FAMILIES) for (const id of lessonIds) for (const theme of [undefined, EXPERIENCE_THEMES[id.length % EXPERIENCE_THEMES.length]]) {
    for (let s = 0; s < 11; s++) {
      const a = codeClipVariantFor(id, s, family, theme), b = codeClipVariantFor(id, s + 1, family, theme);
      for (const axis of CLIP_VARIANT_AXES) assert.notEqual(variantAxisValue(a, axis), variantAxisValue(b, axis), `${family} ${id} ${s} ${axis}`);
    }
  }
});

test("determinisztikus, és a leckék között valóban változik", () => {
  assert.equal(codeClipVariantFor("abc", 3, "play").id, codeClipVariantFor("abc", 3, "play").id);
  const firsts = new Set(lessonIds.map((id) => codeClipVariantFor(id, 0, "studio").id));
  assert.ok(firsts.size >= 5, `a leckék első fejezete ${firsts.size} különböző változatot kap`);
  const six = new Set(Array.from({ length: 6 }, (_, s) => codeClipVariantFor("lecke-x", s, "cinema").id));
  assert.equal(six.size, 6, "6 egymás utáni fejezet mind a 6 változatot kapja");
});

test("korosztály-illeszkedés: 1–4 play, 5–8 studio, 9–12 cinema; a választás a családból jön", () => {
  assert.deepEqual([1, 2, 3, 4].map(codeClipFamily), ["play", "play", "play", "play"]);
  assert.deepEqual([5, 6, 7, 8, 0].map(codeClipFamily), ["studio", "studio", "studio", "studio", "studio"]);
  assert.deepEqual([9, 10, 11, 12].map(codeClipFamily), ["cinema", "cinema", "cinema", "cinema"]);
  for (const family of CLIP_FAMILIES) for (const id of lessonIds.slice(0, 20)) assert.equal(codeClipVariantFor(id, 2, family).family, family);
});

test("a lecke témájához illő változat kerül az 1. fejezetre", () => {
  for (const id of lessonIds.slice(0, 30)) {
    assert.ok(codeClipVariantFor(id, 0, "play", "candy").themes.includes("candy"));
    assert.ok(codeClipVariantFor(id, 0, "cinema", "space").themes.includes("space"));
    assert.equal(clipVariantOrder(id, "studio", "nincs-ilyen-tema").length, clipVariantsOf("studio").length);
  }
});
