import fs from "node:fs";
import path from "node:path";
import type { Plugin } from "vite";

// docs/specs/2026-11-29-pdf-worker.md — the pdf.js worker and standard fonts come from the installed pdfjs-dist (same version
// the client bundles, so worker and API match). The frontend is served statically from dist/public (Vercel), so the files
// must be build assets; a missing file would fall back to index.html ("Unexpected token '<'").
export const PDFJS_BASE = "pdfjs";
// SEC-04b-3: pdfjs-dist >= 4 ships ESM only — the worker is a module (`.mjs`), from the legacy build like the viewer.
export const PDFJS_WORKER_FILE = "pdf.worker.min.mjs";
/** Imported by client/src/components/ReactPdfViewer.tsx (guarded by tests/pdfjs-assets.test.ts). */
export const PDFJS_WORKER_URL = `/${PDFJS_BASE}/${PDFJS_WORKER_FILE}`;
export const PDFJS_STANDARD_FONTS_URL = `/${PDFJS_BASE}/standard_fonts/`;
/** JPEG2000 / JBIG2 / ICC decoders (wasm + their no-wasm JS fallbacks). */
export const PDFJS_WASM_URL = `/${PDFJS_BASE}/wasm/`;

/** The scripting sandbox (quickjs) runs PDF-embedded JavaScript — never shipped (the viewer keeps scripting off). */
function isServedWasmFile(name: string): boolean {
  return !name.startsWith("LICENSE") && !name.startsWith("quickjs");
}

export interface PdfjsAsset {
  /** Output path relative to the build root, e.g. `pdfjs/pdf.worker.min.mjs`. */
  fileName: string;
  /** Absolute source file path inside pdfjs-dist. */
  source: string;
}

/** Worker + every standard font file of a pdfjs-dist install; throws if the install is incomplete. */
export function pdfjsAssetList(pdfjsDistDir: string): PdfjsAsset[] {
  const worker = path.join(pdfjsDistDir, "legacy", "build", PDFJS_WORKER_FILE);
  if (!fs.existsSync(worker)) throw new Error(`[pdfjs-assets] missing pdf.js worker: ${worker}`);
  const fontsDir = path.join(pdfjsDistDir, "standard_fonts");
  const fonts = fs.existsSync(fontsDir)
    ? fs.readdirSync(fontsDir).filter((name) => fs.statSync(path.join(fontsDir, name)).isFile()).sort()
    : [];
  if (fonts.length === 0) throw new Error(`[pdfjs-assets] missing pdf.js standard fonts: ${fontsDir}`);
  const wasmDir = path.join(pdfjsDistDir, "wasm");
  const wasm = fs.existsSync(wasmDir)
    ? fs.readdirSync(wasmDir).filter((name) => isServedWasmFile(name) && fs.statSync(path.join(wasmDir, name)).isFile()).sort()
    : [];
  return [
    { fileName: `${PDFJS_BASE}/${PDFJS_WORKER_FILE}`, source: worker },
    ...fonts.map((name) => ({ fileName: `${PDFJS_BASE}/standard_fonts/${name}`, source: path.join(fontsDir, name) })),
    ...wasm.map((name) => ({ fileName: `${PDFJS_BASE}/wasm/${name}`, source: path.join(wasmDir, name) })),
  ];
}

function contentTypeFor(file: string): string {
  const ext = path.extname(file).toLowerCase();
  if (ext === ".js" || ext === ".mjs") return "text/javascript; charset=utf-8";
  if (ext === ".wasm") return "application/wasm";
  if (ext === ".ttf") return "font/ttf";
  if (ext === "") return "text/plain; charset=utf-8";
  return "application/octet-stream";
}

/** Vite plugin: emits the pdf.js assets into the build output and serves them in dev (same URLs). */
export function pdfjsAssetsPlugin(pdfjsDistDir: string): Plugin {
  let cached: PdfjsAsset[] | undefined;
  const assets = () => (cached ??= pdfjsAssetList(pdfjsDistDir));
  return {
    name: "websuli-pdfjs-assets",
    configureServer(server) {
      const byUrl = new Map(assets().map((a) => [`/${a.fileName}`, a.source]));
      server.middlewares.use((req, res, next) => {
        const source = byUrl.get((req.url ?? "").split("?")[0]);
        if (!source) return next();
        res.setHeader("Content-Type", contentTypeFor(source));
        res.end(fs.readFileSync(source));
      });
    },
    generateBundle() {
      for (const asset of assets()) {
        this.emitFile({ type: "asset", fileName: asset.fileName, source: fs.readFileSync(asset.source) });
      }
    },
  };
}
