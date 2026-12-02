import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import path from "path";
import { homeMascotOn, withHomeMascotFlag } from "./server/lib/home-flags";
import { pdfjsAssetsPlugin } from "./server/lib/pdfjs-assets";


export default defineConfig({
  plugins: [
    react(),
    // docs/specs/2026-11-29-pdf-worker.md: the pdf.js worker + standard fonts as build assets (/pdfjs/...), served in dev too.
    pdfjsAssetsPlugin(path.resolve(import.meta.dirname, "node_modules", "pdfjs-dist")),
    // Review #671: a websuli.vip frontendjét a Vercel a statikus dist/public-ból szolgálja ki (az Express-kezelő nem fut), ezért a
    // `HOME_MASCOT=on` kapcsolót a build is beégeti az index.html-be (Vercel környezeti változó + újratelepítés).
    { name: "websuli-home-mascot-flag", transformIndexHtml: (html: string) => (homeMascotOn(process.env) ? withHomeMascotFlag(html) : html) },
  ],
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "client", "src"),
      "@shared": path.resolve(import.meta.dirname, "shared"),
      "@assets": path.resolve(import.meta.dirname, "attached_assets"),
    },
  },
  root: path.resolve(import.meta.dirname, "client"),
  build: {
    outDir: path.resolve(import.meta.dirname, "dist/public"),
    emptyOutDir: true,
    rollupOptions: {
      input: { main: path.resolve(import.meta.dirname, "client/index.html"), "lesson-interactions": path.resolve(import.meta.dirname, "client/src/lesson-interactions.tsx") },
      output: {
        entryFileNames: chunk => chunk.name === "lesson-interactions" ? "lesson-interactions.js" : "assets/[name]-[hash].js",
        manualChunks: {
          // Separate vendor chunks for better caching
          'react-vendor': ['react', 'react-dom', 'wouter'],
          'ui-vendor': ['@radix-ui/react-dialog', '@radix-ui/react-dropdown-menu', '@radix-ui/react-select'],
          // SEC-04b-3: only the pdf.js core (legacy build). The dynamically imported legacy/web/pdf_viewer.mjs must stay in its
          // own chunk: it reads globalThis.pdfjsLib when evaluated, so merging it here would run it before the viewer sets the
          // global. tests/sec-04b-3-pdf-viewer.test.ts (V5) fails if this path stops resolving after a pdfjs-dist upgrade.
          'pdf-vendor': ['pdfjs-dist/legacy/build/pdf.mjs'],
          'mammoth': ['mammoth'],
          // E4: 'ai-vendor' removed — openai/@anthropic-ai/sdk are server-only, not imported by client
        },
      },
    },
    chunkSizeWarningLimit: 1000, // Increase limit to 1MB (current bundle is ~2MB, will optimize with lazy loading)
  },
  server: {
    fs: {
      strict: true,
      deny: ["**/.*"],
    },
  },
});
