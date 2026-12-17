import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { TRY_REGISTRY } from "../client/src/lesson-runtime/blocks/try-blocks";
import { PdfViewHeader } from "../client/src/pages/pdf-view-header";

// docs/specs/2026-12-06-mobil-erintesi-cel.md — below 640 px every primary control is at least 44×44 px (`touch-target`);
// the desktop layout is untouched.
(globalThis as { React?: typeof React }).React = React;

const css = readFileSync(new URL("../client/src/index.css", import.meta.url), "utf8");

function classesOf(html: string, marker: string): string[] {
  const at = html.indexOf(marker);
  assert.ok(at >= 0, `missing ${marker}`);
  const open = html.lastIndexOf("<", at);
  const tag = html.slice(open, html.indexOf(">", at) + 1);
  const m = /class="([^"]*)"/.exec(tag);
  return m ? m[1].split(/\s+/) : [];
}

test("T1: .touch-target is 44×44 px and lives only in the phone media query (< 640 px)", () => {
  const re = /@media \(max-width: 639px\) \{\s*\.touch-target \{([^}]*)\}/;
  const m = re.exec(css);
  assert.ok(m, "a @media (max-width: 639px) block must open with the .touch-target rule");
  assert.match(m[1], /min-height:\s*44px/);
  assert.match(m[1], /min-width:\s*44px/);
  // Nowhere outside the phone media query (desktop stays dense).
  const all = css.match(/\.touch-target\s*\{/g) ?? [];
  assert.equal(all.length, 1, "exactly one .touch-target rule");
});

test("T2: the PDF viewer header back button is a touch target", () => {
  const html = renderToStaticMarkup(
    React.createElement(PdfViewHeader, { title: "Abigél", onBack: () => {}, actions: null }),
  );
  assert.ok(classesOf(html, 'data-testid="button-back"').includes("touch-target"));
});

test("T3: both like-button states are touch targets (source guard: the component reads import.meta.env, not renderable in node)", () => {
  const src = readFileSync(new URL("../client/src/components/LikeButton.tsx", import.meta.url), "utf8");
  const classNames = src.match(/className=\{`[^`]*\$\{className\}`\}/g) ?? [];
  assert.equal(classNames.length, 2, "loading + ready button");
  for (const c of classNames) assert.ok(c.includes("touch-target"), c);
});

test("T4: the fill-in-the-blank inputs are touch targets", () => {
  const FillBlank = TRY_REGISTRY.fillBlank;
  const html = renderToStaticMarkup(
    React.createElement(FillBlank, { spec: { text: "12 − ___ = 6, ___", answers: ["6", "x"] } }),
  );
  assert.ok(classesOf(html, 'data-testid="fill-0"').includes("touch-target"));
  assert.ok(classesOf(html, 'data-testid="fill-1"').includes("touch-target"));
});
