import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { revealTab } from "../client/src/lesson-runtime/tab-strip";

// MOBIL-P3-APROSAGOK R1 (docs/specs/2026-12-09-mobil-p3-aprosagok.md): the arbiter note in the task intros is visible on every
// lesson with the arbiter enabled; the live walkthrough (2026-12-08) read "a nem teljes pontos válaszokat" — ungrammatical.
const source = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const UI_FILES = ["../client/src/lesson-runtime/LessonExperienceView.tsx", "../client/src/lesson-runtime/HtmlLessonTasks.tsx"];

for (const file of UI_FILES) {
  test(`R1: ${file.split("/").pop()} — the arbiter note says "nem teljesen pontos válaszokat"`, () => {
    const src = source(file);
    assert.match(src, /[Aa] nem teljesen pontos válaszokat egy mesterséges intelligencia is átnézi/);
    assert.doesNotMatch(src, /nem teljes pontos válaszokat egy mesterséges/);
  });
}

// R4: the selected tab is scrolled into the visible part of a sideways-scrolling tab strip.
const strip = (scrollLeft: number) => ({ scrollLeft, scrollWidth: 560, clientWidth: 340 });
test("R4: a tab right of the visible strip part is centred into view", () => {
  const tab = { offsetLeft: 400, offsetWidth: 80, parentElement: strip(0) };
  revealTab(tab);
  assert.equal(tab.parentElement.scrollLeft, 270);
});
test("R4: a tab left of the visible strip part is brought back into view", () => {
  const tab = { offsetLeft: 90, offsetWidth: 80, parentElement: strip(220) };
  revealTab(tab);
  assert.equal(tab.parentElement.scrollLeft, 0);
});
test("R4: a visible tab, or a strip without overflow, is not scrolled", () => {
  const visible = { offsetLeft: 100, offsetWidth: 80, parentElement: strip(50) };
  revealTab(visible);
  assert.equal(visible.parentElement.scrollLeft, 50);
  const fits = { offsetLeft: 400, offsetWidth: 80, parentElement: { scrollLeft: 0, scrollWidth: 340, clientWidth: 340 } };
  revealTab(fits);
  assert.equal(fits.parentElement.scrollLeft, 0);
  revealTab(null);
});
test("R4: every tab change (click, keyboard, lesson-body entry) reveals the selected tab in the strip", () => {
  const view = source("../client/src/lesson-runtime/LessonExperienceView.tsx");
  assert.match(view, /const changeTab = \(next: Tab\) => \{[^\n]*revealTab\(tabEl\)/);
});
