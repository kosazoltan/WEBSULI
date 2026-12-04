import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import test from "node:test";

// SEC-04b-3 (docs/specs/2026-12-02-sec-04b-3-pdf-megjelenito.md): the unmaintained @react-pdf-viewer 3.12 pinned pdfjs-dist to 3.x
// (CVE-2024-4367, arbitrary JS from a crafted PDF font, fixed in 4.2.67). The viewer is a thin wrapper over pdfjs-dist's own
// web/pdf_viewer and the server loads the ESM legacy build of the SAME pdfjs-dist.
const root = path.resolve(import.meta.dirname, "..");
const read = (...parts: string[]) => readFileSync(path.join(root, ...parts), "utf8");

/** True when a version or caret/tilde range floor is at least 4.2 (the CVE-2024-4367 fix landed in 4.2.67). */
function atLeast42(version: string): boolean {
  const [maj, min] = version.replace(/^[\^~>=\s]+/, "").split(".").map(Number);
  return maj > 4 || (maj === 4 && min >= 2);
}

test("V1: no @react-pdf-viewer dependency, pdfjs-dist >= 4.2 in package.json and the lock", () => {
  const pkg = JSON.parse(read("package.json")) as { dependencies: Record<string, string> };
  assert.equal(Object.keys(pkg.dependencies).some((name) => name.startsWith("@react-pdf-viewer/")), false);
  assert.ok(atLeast42(pkg.dependencies["pdfjs-dist"]), `pdfjs-dist range ${pkg.dependencies["pdfjs-dist"]}`);
  const lock = JSON.parse(read("package-lock.json")) as { packages: Record<string, { version?: string }> };
  const copies = Object.entries(lock.packages).filter(([key]) => key.endsWith("node_modules/pdfjs-dist"));
  assert.equal(copies.length, 1, `one pdfjs-dist copy, got ${copies.map(([key]) => key).join(", ")}`);
  assert.ok(atLeast42(copies[0][1].version ?? "0.0"), `locked pdfjs-dist ${copies[0][1].version}`);
  assert.equal(Object.keys(lock.packages).some((key) => key.includes("node_modules/@react-pdf-viewer/")), false);
});

test("V2: the client viewer uses pdfjs-dist's own viewer, local worker, no eval, no XFA", () => {
  const viewer = read("client", "src", "components", "ReactPdfViewer.tsx");
  assert.equal(viewer.includes("@react-pdf-viewer"), false);
  // pdf_viewer.mjs reads globalThis.pdfjsLib when evaluated: a value import must be dynamic (after the global is set).
  assert.match(viewer, /import\(["']pdfjs-dist\/legacy\/web\/pdf_viewer\.mjs["']\)/);
  assert.equal(/^import \{[^}]*\} from ["']pdfjs-dist\/(legacy\/)?web\/pdf_viewer\.mjs["']/m.test(viewer), false, "no static value import");
  // The modern build needs the newest JS built-ins (Map.prototype.getOrInsertComputed…): older phones would show nothing.
  assert.equal(/from ["']pdfjs-dist["']|["']pdfjs-dist\/(build|web)\//.test(viewer), false, "client uses the legacy build only");
  assert.match(viewer, /enableXfa:\s*false/);
  assert.equal(/https?:\/\//.test(viewer), false, "no CDN URL in the viewer");
  // Review #813: the pdf.js types are the contract — no `as never` escape hatch in the viewer.
  assert.equal(/\bas never\b/.test(viewer), false, "no `as never` cast in the viewer");
});

test("V3: the server imports the ESM legacy build (pdf.mjs), never the removed pdf.js", () => {
  for (const file of ["document-source.ts", "web-document.ts", "pdf-page-render.ts"]) {
    const source = read("server", "studio", file);
    assert.equal(source.includes("pdfjs-dist/legacy/build/pdf.js"), false, file);
    assert.match(source, /pdfjs-dist\/legacy\/build\/pdf\.mjs/, file);
  }
});

test("V4: a PDF that fails to open still releases its pdf.js loading task (worker / transport)", () => {
  // Local review (PR #813): the old code destroyed the document only after a successful open; a rejected task stayed alive.
  for (const file of ["document-source.ts", "web-document.ts", "pdf-page-render.ts"]) {
    const source = read("server", "studio", file);
    assert.match(source, /releasePdfTask\(task\)/, `${file}: the failure path calls releasePdfTask(task)`);
  }
});

test("V5: every pdf-vendor chunk entry in vite.config resolves (a pdfjs-dist layout change must fail here, not split silently)", () => {
  const viteConfig = read("vite.config.ts");
  const entries = /'pdf-vendor':\s*\[([^\]]*)\]/.exec(viteConfig)?.[1].match(/'[^']+'/g)?.map((s) => s.slice(1, -1)) ?? [];
  assert.ok(entries.length > 0, "pdf-vendor chunk configured");
  const require = createRequire(path.join(root, "package.json"));
  for (const entry of entries) assert.doesNotThrow(() => require.resolve(entry), entry);
  // The viewer module must stay OUT of the eagerly loaded chunk: it reads globalThis.pdfjsLib when evaluated.
  assert.equal(entries.some((e) => e.includes("pdf_viewer")), false, "pdf_viewer.mjs is not merged into pdf-vendor");
  assert.match(viteConfig, /pdf_viewer/, "vite.config explains why the viewer module is not in the chunk");
});
