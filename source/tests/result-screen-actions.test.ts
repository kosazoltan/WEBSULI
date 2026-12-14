import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import * as React from "react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

// tsconfig `jsx: "preserve"`: the tsx loader compiles .tsx components to classic `React.createElement`, so React must be global.
(globalThis as { React?: typeof React }).React = React;

import ResultScreen from "../client/src/game-engine/mobile/ResultScreen";

/**
 * RESULT-RAGADOS-SOR-KIS-KEPERNYO — game-specific result buttons live in the sticky action row (`extraActions`), not in the
 * scrolling card body, where the sticky row covered them on small phones (measured: Space Asteroid "Menü", Tornado "Tovább").
 * The pixel proof (elementFromPoint at 360×640 / 390×600 / 375×667) is in `tests/game-win-paths.spec.ts`.
 */

const root = join(import.meta.dirname, "..");
const stripComments = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");
const read = (p: string) => stripComments(readFileSync(join(root, p), "utf8"));

const base = {
  open: true,
  testId: "x-result",
  title: "Kész",
  won: true,
  score: 10,
  best: 10,
  correct: 3,
  total: 4,
  onRetry: () => {},
  onBack: () => {},
};

function render(props: Record<string, unknown>) {
  return renderToStaticMarkup(createElement(ResultScreen as unknown as React.ComponentType<Record<string, unknown>>, props));
}

function actionRow(html: string) {
  const start = html.indexOf('class="game-result-actions"');
  assert.ok(start >= 0, "a gombsor renderelődik");
  return html.slice(start);
}

test("extraActions: a játékspecifikus gomb a ragadós gombsorban; DOM-ban az „Újra” után (első Tab = Újra), vizuálisan fölötte", () => {
  const html = render({
    ...base,
    extraActions: createElement("button", { type: "button", "data-testid": "x-next" }, "Tovább"),
  });
  const row = actionRow(html);
  const next = row.indexOf('data-testid="x-next"');
  const retry = row.indexOf('data-testid="game-result-retry"');
  assert.ok(next >= 0, "az extraActions gomb a .game-result-actions soron belül van");
  assert.ok(retry >= 0 && retry < next, "az „Újra” a DOM-ban az extraActions előtt áll (első Tab az Újra gombra)");
  const css = readFileSync(join(root, "client/src/index.css"), "utf8");
  assert.match(css, /\.game-result-actions > \[data-game-retry\]\s*\{\s*order:\s*1/, "CSS order: az extraActions vizuálisan az Újra fölött marad");
  assert.equal(html.indexOf('data-testid="x-next"'), html.length - row.length + next, "a gomb csak egyszer, a sorban");
});

test("extraActions nélkül a gombsor a régi két gomb", () => {
  const row = actionRow(render(base));
  assert.equal(row.match(/<button/g)?.length, 2);
});

/** The `<ResultScreen … />` call of a page (from the opening tag to the first line that is only `/>`), split into the
 *  `extraActions` part and the `extra` part (both props are required to be present, `extraActions` first). */
function resultCall(path: string, testId: string) {
  const page = read(path).replace(/\r\n/g, "\n");
  const at = page.indexOf(`testId="${testId}"`);
  const open = page.lastIndexOf("<ResultScreen", at);
  const close = page.indexOf("\n", page.slice(open).search(/\n\s*\/>\s*\n/) + open + 1);
  const call = page.slice(open, close);
  const actionsAt = call.indexOf("extraActions={");
  const extraAt = call.indexOf("extra={");
  assert.ok(actionsAt > 0 && extraAt > actionsAt, `${path}: extraActions az extra előtt`);
  return { actions: call.slice(actionsAt, extraAt), extra: call.slice(extraAt) };
}

test("aszteroida: a „Menü (osztály, pálya)” az extraActions-ben, az extra-ban nincs gomb", () => {
  const { actions, extra } = resultCall("client/src/pages/SpaceAsteroidQuiz.tsx", "sa-over");
  assert.match(actions, /<button[\s\S]{0,200}onClick=\{backToMenu\}[\s\S]{0,80}Menü \(osztály, pálya\)/);
  assert.doesNotMatch(extra, /<button/);
});

test("tornado: a „Tovább” (tornado-next-level) az extraActions-ben, az extra-ban nincs gomb", () => {
  const { actions, extra } = resultCall("client/src/pages/TornadoHunter200.tsx", "th-result");
  assert.match(actions, /<button[\s\S]{0,40}data-testid="tornado-next-level"/);
  assert.doesNotMatch(extra, /<button/);
});
