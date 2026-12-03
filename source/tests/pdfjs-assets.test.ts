import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import {
  PDFJS_STANDARD_FONTS_URL,
  PDFJS_WASM_URL,
  PDFJS_WORKER_URL,
  pdfjsAssetList,
  pdfjsAssetsPlugin,
} from "../server/lib/pdfjs-assets";

// docs/specs/2026-11-29-pdf-worker.md — the pdf.js worker and standard fonts must be part of the static build
// (Vercel serves dist/public; a missing file falls back to index.html → "Unexpected token '<'").
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const pdfjsDist = path.join(root, "node_modules", "pdfjs-dist");

test("P1: the asset list holds the JS worker and every standard font under pdfjs/", () => {
  const list = pdfjsAssetList(pdfjsDist);
  const worker = list.find((a) => `/${a.fileName}` === PDFJS_WORKER_URL);
  assert.ok(worker, "worker in the list");
  const head = readFileSync(worker.source, "utf8").trimStart();
  assert.notEqual(head[0], "<", "the worker is JavaScript, not HTML");
  const fonts = readdirSync(path.join(pdfjsDist, "standard_fonts"));
  assert.ok(fonts.length > 0);
  for (const font of fonts) {
    assert.ok(list.some((a) => a.fileName === `pdfjs/standard_fonts/${font}`), font);
  }
  assert.equal(new Set(list.map((a) => a.fileName)).size, list.length, "no duplicate file names");
});

test("P2: the plugin emits every asset at build time", () => {
  const plugin = pdfjsAssetsPlugin(pdfjsDist);
  const emitted: Array<{ type: string; fileName: string; source: Uint8Array | string }> = [];
  const ctx = { emitFile: (file: { type: string; fileName: string; source: Uint8Array | string }) => { emitted.push(file); return file.fileName; } };
  (plugin.generateBundle as unknown as (this: typeof ctx) => void).call(ctx);
  const expected = pdfjsAssetList(pdfjsDist).map((a) => a.fileName).sort();
  assert.deepEqual(emitted.map((e) => e.fileName).sort(), expected);
  assert.ok(emitted.every((e) => e.type === "asset" && e.source.length > 0));
});

test("P2: the dev middleware serves the worker as JavaScript and passes other URLs on", () => {
  const plugin = pdfjsAssetsPlugin(pdfjsDist);
  let middleware: ((req: { url?: string }, res: unknown, next: () => void) => void) | undefined;
  const server = { middlewares: { use: (fn: typeof middleware) => { middleware = fn; } } };
  (plugin.configureServer as unknown as (s: typeof server) => void)(server);
  assert.ok(middleware, "middleware registered");
  const handle = middleware;

  const headers: Record<string, string> = {};
  let body: Buffer | undefined;
  const res = { setHeader: (k: string, v: string) => { headers[k.toLowerCase()] = v; }, end: (b: Buffer) => { body = b; } };
  let nextCalled = false;
  handle({ url: `${PDFJS_WORKER_URL}?v=1` }, res, () => { nextCalled = true; });
  assert.equal(nextCalled, false);
  assert.match(headers["content-type"] ?? "", /javascript/);
  assert.ok(body && body.length > 0 && body.toString("utf8", 0, 200).trimStart()[0] !== "<");

  handle({ url: "/materials/pdf/x" }, res, () => { nextCalled = true; });
  assert.equal(nextCalled, true);
});

test("P3: vite.config wires the plugin, the viewer URLs match, the dead express handler is gone", () => {
  const viteConfig = readFileSync(path.join(root, "vite.config.ts"), "utf8");
  assert.match(viteConfig, /pdfjsAssetsPlugin\(/);
  const viewer = readFileSync(path.join(root, "client", "src", "components", "ReactPdfViewer.tsx"), "utf8");
  assert.ok(viewer.includes(PDFJS_WORKER_URL), "viewer worker URL");
  assert.ok(viewer.includes(PDFJS_STANDARD_FONTS_URL), "viewer standard font URL");
  assert.ok(viewer.includes(`"${PDFJS_WASM_URL}"`), "viewer wasm URL");
  const serverIndex = readFileSync(path.join(root, "server", "index.ts"), "utf8");
  assert.equal(serverIndex.includes("public/pdfjs"), false, "no handler for the non-existent public/pdfjs dir");
});
