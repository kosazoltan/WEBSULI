import assert from "node:assert/strict";
import test from "node:test";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { PdfViewHeader } from "../client/src/pages/pdf-view-header";

// docs/specs/2026-11-29-pdf-fejlec.md — a PDF-néző fejléce: a cím színe a kártyaháttérhez tartozik (nem a sötét témájú
// body-ból öröklődik), mobilon a cím teljes szélességű sort kap, a gombsor a következő sorba törik.
(globalThis as { React?: typeof React }).React = React;

const TITLE = "8. Osztály Szabó Magda Abigél A regény";

function render(description?: string) {
  return renderToStaticMarkup(
    React.createElement(PdfViewHeader, {
      title: TITLE,
      description,
      onBack: () => {},
      actions: React.createElement("span", { "data-testid": "actions-slot" }, "x"),
    }),
  );
}

function classesOf(html: string, marker: string): string[] {
  const at = html.indexOf(marker);
  assert.ok(at >= 0, `missing ${marker}`);
  const open = html.lastIndexOf("<", at);
  const tag = html.slice(open, html.indexOf(">", at) + 1);
  const m = /class="([^"]*)"/.exec(tag);
  return m ? m[1].split(/\s+/) : [];
}

test("E1: the header carries its own card foreground colour; the title does not rely on the inherited body colour", () => {
  const html = render("leírás");
  const root = classesOf(html, 'data-testid="pdf-header"');
  assert.ok(root.includes("bg-card"), "card background");
  assert.ok(root.includes("text-card-foreground"), "explicit card foreground colour");
  assert.ok(html.includes(TITLE));
  const desc = classesOf(html, 'data-testid="text-pdf-description"');
  assert.ok(desc.includes("text-muted-foreground"));
});

test("E2: on mobile the title block takes a full row and the actions wrap right; from sm up it is one row", () => {
  const html = render();
  const row = classesOf(html, 'data-testid="pdf-header-row"');
  assert.ok(row.includes("flex-wrap"));
  const left = classesOf(html, 'data-testid="pdf-header-title-block"');
  assert.ok(left.includes("basis-full"), "full row on mobile");
  assert.ok(left.includes("sm:flex-1") && left.includes("min-w-0"), "shrinks next to the actions from sm up");
  const actions = classesOf(html, 'data-testid="pdf-header-actions"');
  assert.ok(actions.includes("ml-auto"), "actions aligned right after wrapping");
  assert.ok(html.includes('data-testid="actions-slot"'), "actions slot rendered");
  assert.ok(!html.includes('data-testid="text-pdf-description"'), "no empty description line");
});
