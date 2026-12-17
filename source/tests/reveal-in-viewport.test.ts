/**
 * MOBIL-KIERTEKELES-LATOTER (spec: docs/specs/2026-12-09-mobil-kiertekeles-latoter.md).
 *
 * Live measurement 2026-12-08 (360×640 / 390×844, real taps): after "Kvíz kiértékelése" the confirm buttons appeared at
 * top=724/784 px in a 640 px viewport, and after "Lezárom a kihagyásokkal" the result block was 6157 px below the viewport —
 * the child tapped and saw no change. The confirm group and the result title must be scrolled into view and focused.
 * Components run in a real React root on jsdom; jsdom has no layout, so every element reports a zero rect (= not visible)
 * unless a test overrides `getBoundingClientRect`.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { after, afterEach, before, test } from "node:test";
import * as React from "react";
import type { ComponentType, ReactElement } from "react";
import { fusionFixture } from "../shared/fixtures/lesson-fusion";

// `jsx: "preserve"` (Vite transforms JSX): the tsx loader emits classic `React.createElement` in the .tsx components.
(globalThis as { React?: typeof React }).React = React;

type DomWindow = Window & typeof globalThis & { close(): void };
const { JSDOM } = createRequire(import.meta.url)("jsdom") as {
  JSDOM: new (html: string, opts?: { url?: string; pretendToBeVisual?: boolean }) => { window: DomWindow };
};

type Scroll = { element: Element; options: ScrollIntoViewOptions | boolean | undefined };
let dom: { window: DomWindow };
let scrolls: Scroll[] = [];
let reducedMotion = false;
const globalKeys = ["window", "document", "navigator", "HTMLElement", "Element", "Node", "localStorage", "IS_REACT_ACT_ENVIRONMENT", "fetch", "requestAnimationFrame", "cancelAnimationFrame"] as const;
const savedGlobals = new Map<string, PropertyDescriptor | undefined>();

before(() => {
  dom = new JSDOM("<!doctype html><html><body><div id=root></div></body></html>", { url: "http://localhost/", pretendToBeVisual: true });
  const win = dom.window;
  for (const k of globalKeys) savedGlobals.set(k, Object.getOwnPropertyDescriptor(globalThis, k));
  const set = (k: string, v: unknown) => Object.defineProperty(globalThis, k, { value: v, configurable: true, writable: true });
  set("window", win);
  set("document", win.document);
  set("navigator", win.navigator);
  set("HTMLElement", win.HTMLElement);
  set("Element", win.Element);
  set("Node", win.Node);
  set("localStorage", win.localStorage);
  set("IS_REACT_ACT_ENVIRONMENT", true);
  set("requestAnimationFrame", win.requestAnimationFrame.bind(win));
  set("cancelAnimationFrame", win.cancelAnimationFrame.bind(win));
  // No network: a blank task round never asks the arbiter; if it did, the test would see the rejection.
  set("fetch", async () => { throw new Error("network forbidden in test"); });
  // jsdom implements neither scrollIntoView nor matchMedia: record the calls, answer the reduced-motion query from a flag.
  Object.defineProperty(win.Element.prototype, "scrollIntoView", {
    configurable: true, writable: true,
    value(this: Element, options?: ScrollIntoViewOptions | boolean) { scrolls.push({ element: this, options }); },
  });
  Object.defineProperty(win, "matchMedia", {
    configurable: true, writable: true,
    value: (query: string) => ({ media: query, matches: reducedMotion && query.includes("prefers-reduced-motion: reduce"), addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, onchange: null, dispatchEvent: () => false }),
  });
});

after(() => {
  for (const [k, d] of savedGlobals) {
    if (d) Object.defineProperty(globalThis, k, d);
    else delete (globalThis as Record<string, unknown>)[k];
  }
  dom.window.close();
});

let unmount: (() => Promise<void>) | null = null;
afterEach(async () => {
  if (unmount) await unmount();
  unmount = null;
  scrolls = [];
  reducedMotion = false;
  dom.window.localStorage.clear();
});

async function mount(element: ReactElement) {
  const { act } = await import("react");
  const { createRoot } = await import("react-dom/client");
  const container = dom.window.document.createElement("div");
  dom.window.document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => { root.render(element); });
  unmount = async () => { await act(async () => root.unmount()); container.remove(); };
  return container;
}

async function tap(container: HTMLElement, label: string) {
  const { act } = await import("react");
  const button = [...container.querySelectorAll("button")].find(b => b.textContent?.trim() === label);
  assert.ok(button, `button "${label}" is rendered`);
  await act(async () => { button.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true })); });
}

function behaviorOf(scroll: Scroll | undefined) {
  return typeof scroll?.options === "object" ? scroll.options : undefined;
}

/** R1: the confirm group is scrolled with "nearest" and the safe answer ("Folytatom") gets the focus. */
function assertConfirmRevealed(container: HTMLElement) {
  const group = container.querySelector('[role="group"]');
  assert.ok(group, "confirm group rendered");
  const scroll = scrolls.find(s => s.element === group);
  assert.ok(scroll, `confirm group scrolled into view (scrolled: ${scrolls.map(s => s.element.tagName).join(",") || "nothing"})`);
  assert.equal(behaviorOf(scroll)?.block, "nearest");
  assert.equal(dom.window.document.activeElement?.textContent, "Folytatom a kitöltést", "focus on the first confirm button");
}

/** R2: the result title is centred in the viewport and focused (tabIndex=-1). */
function assertResultRevealed(container: HTMLElement, resultText: RegExp) {
  const title = dom.window.document.activeElement as HTMLElement | null;
  assert.ok(title && container.contains(title), `focus moved into the result (active: ${title?.tagName})`);
  assert.match(title.textContent ?? "", resultText);
  assert.equal(title.tabIndex, -1, "the result title is programmatically focusable only");
  const scroll = scrolls.find(s => s.element === title);
  assert.ok(scroll, "result title scrolled into view");
  assert.equal(behaviorOf(scroll)?.block, "center");
}

test("revealInViewport: smooth by default, auto under prefers-reduced-motion, focus without a second scroll", async () => {
  const { revealInViewport } = await import("../client/src/lesson-runtime/revealInViewport");
  const doc = dom.window.document;
  const box = doc.createElement("div"); const button = doc.createElement("button");
  box.appendChild(button); doc.body.appendChild(box);
  const focusOptions: unknown[] = [];
  const focus = button.focus.bind(button);
  button.focus = (options?: FocusOptions) => { focusOptions.push(options); focus(options); };
  revealInViewport(box, "nearest", button);
  assert.deepEqual(behaviorOf(scrolls[0]), { block: "nearest", inline: "nearest", behavior: "smooth" });
  assert.equal(doc.activeElement, button);
  assert.deepEqual(focusOptions, [{ preventScroll: true }], "focus must not cancel the smooth scroll");
  reducedMotion = true;
  revealInViewport(box, "center");
  assert.deepEqual(behaviorOf(scrolls[1]), { block: "center", inline: "nearest", behavior: "auto" });
  assert.equal(doc.activeElement, button, "box itself is not focusable: the focus target defaults to the scroll target");
  box.remove();
});

test("revealInViewport: an already fully visible target is not scrolled (desktop unchanged), only focused", async () => {
  const { revealInViewport } = await import("../client/src/lesson-runtime/revealInViewport");
  const doc = dom.window.document;
  const title = doc.createElement("h3"); title.tabIndex = -1; doc.body.appendChild(title);
  title.getBoundingClientRect = () => ({ top: 100, bottom: 140, left: 10, right: 300, width: 290, height: 40, x: 10, y: 100, toJSON() {} }) as DOMRect;
  revealInViewport(title, "center");
  assert.equal(scrolls.length, 0);
  assert.equal(doc.activeElement, title);
  title.getBoundingClientRect = () => ({ top: 900, bottom: 940, left: 10, right: 300, width: 290, height: 40, x: 10, y: 900, toJSON() {} }) as DOMRect;
  revealInViewport(title, "center");
  assert.equal(scrolls.length, 1, `below the ${dom.window.innerHeight} px viewport: scrolled`);
  revealInViewport(null, "center");
  title.remove();
});

test("FinishPracticeButton: the confirm question is revealed and its first button focused", async () => {
  const { FinishPracticeButton } = await import("../client/src/lesson-runtime/FinishPracticeButton");
  const { createElement } = await import("react");
  const container = await mount(createElement(FinishPracticeButton, { unanswered: 2, total: 3, onFinish: () => {}, children: "Kvíz kiértékelése" }));
  assert.equal(scrolls.length, 0, "nothing scrolls before the tap");
  await tap(container, "Kvíz kiértékelése");
  assertConfirmRevealed(container);
});

test("useRevealWhenShown: reveals the result only after the learner's own finish, never a restored one", async () => {
  const { useRevealWhenShown } = await import("../client/src/lesson-runtime/revealInViewport");
  let finish = () => {};
  const Harness = ({ restored }: { restored: boolean }) => {
    const [done, setDone] = React.useState(restored);
    const reveal = useRevealWhenShown<HTMLHeadingElement>(done);
    finish = () => { reveal.request(); setDone(true); };
    return done ? React.createElement("h3", { ref: reveal.ref, tabIndex: -1 }, "8% · Elégtelen (1)") : null;
  };
  await mount(React.createElement(Harness as ComponentType<{ restored: boolean }>, { restored: true }));
  assert.equal(scrolls.length, 0, "restored result on load: no scroll");
  assert.equal(dom.window.document.activeElement, dom.window.document.body, "restored result on load: no focus theft");
  await unmount!(); unmount = null;
  const container = await mount(React.createElement(Harness as ComponentType<{ restored: boolean }>, { restored: false }));
  await React.act(async () => finish());
  assertResultRevealed(container, /Elégtelen/);
});

test("HtmlLessonQuiz: confirm and result are revealed on the learner's finish", async () => {
  const { HtmlLessonQuiz } = await import("../client/src/lesson-runtime/HtmlLessonQuiz");
  const { createElement } = await import("react");
  const container = await mount(createElement(HtmlLessonQuiz, { experience: fusionFixture().experience!, material: "reveal-quiz" }));
  await tap(container, "Kiértékelés");
  assertConfirmRevealed(container);
  scrolls = [];
  await tap(container, "Lezárom a kihagyásokkal");
  assertResultRevealed(container, /pont · 0%/);
});

test("HtmlLessonTasks: confirm and result are revealed on the learner's finish", async () => {
  const { HtmlLessonTasks } = await import("../client/src/lesson-runtime/HtmlLessonTasks");
  const { createElement } = await import("react");
  const container = await mount(createElement(HtmlLessonTasks, { experience: fusionFixture().experience!, material: "reveal-tasks" }));
  await tap(container, "Kiértékelés");
  assertConfirmRevealed(container);
  scrolls = [];
  await tap(container, "Lezárom a kihagyásokkal");
  assertResultRevealed(container, /pont · 0%/);
});

test("HtmlLessonQuiz: a finished round restored from storage does not scroll or steal focus", async () => {
  const { HtmlLessonQuiz } = await import("../client/src/lesson-runtime/HtmlLessonQuiz");
  const { createElement } = await import("react");
  const experience = fusionFixture().experience!;
  const first = await mount(createElement(HtmlLessonQuiz, { experience, material: "reveal-restored" }));
  await tap(first, "Kiértékelés");
  await tap(first, "Lezárom a kihagyásokkal");
  await unmount!(); unmount = null;
  scrolls = [];
  (dom.window.document.activeElement as HTMLElement | null)?.blur();
  const container = await mount(createElement(HtmlLessonQuiz, { experience, material: "reveal-restored" }));
  assert.match(container.textContent ?? "", /Gyakorló osztályzat/, "the restored round shows its result");
  assert.equal(scrolls.length, 0);
  assert.equal(dom.window.document.activeElement, dom.window.document.body);
});

// R6: the two views that need a server / the full lesson runtime use the same helper; their behaviour is covered by the mobile
// E2E (tests/lesson-finish-viewport.spec.ts, LessonExperienceView) — here only the wiring of the shared helper is pinned.
for (const [file, finishes] of [["LessonExperienceView.tsx", 2], ["SavedLessonQuiz.tsx", 1]] as const) {
  test(`${file}: every result is revealed through useRevealWhenShown after onFinish`, () => {
    const src = readFileSync(new URL(`../client/src/lesson-runtime/${file}`, import.meta.url), "utf8");
    assert.match(src, /from "\.\/revealInViewport"/);
    assert.equal(src.match(/useRevealWhenShown</g)?.length ?? 0, finishes, "one reveal per result");
    assert.equal(src.match(/onFinish=\{\(\) => \{ \w+\.request\(\);/g)?.length ?? 0, finishes, "each finish requests the reveal");
    assert.match(src, /<h3 ref=\{[\w.]+\} tabIndex=\{-1\}>/, "the result title is the focus target");
  });
}
