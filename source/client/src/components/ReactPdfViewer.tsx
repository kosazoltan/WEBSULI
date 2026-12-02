import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { ChevronLeft, ChevronRight, Download, Loader2, Printer, ZoomIn, ZoomOut } from "lucide-react";
import * as pdfjsLib from "pdfjs-dist/legacy/build/pdf.mjs";
import type { PDFDocumentLoadingTask } from "pdfjs-dist/legacy/build/pdf.mjs";
import type { EventBus as PdfEventBus, PDFViewer as PdfViewerInstance } from "pdfjs-dist/legacy/web/pdf_viewer.mjs";
import "pdfjs-dist/legacy/web/pdf_viewer.css";

import { Button } from "@/components/ui/button";
// Same-origin pdf.js assets emitted by the Vite plugin (server/lib/pdfjs-assets.ts; the URLs are guarded by tests/pdfjs-assets.test.ts).
const PDFJS_WORKER_URL = "/pdfjs/pdf.worker.min.mjs";
const PDFJS_STANDARD_FONTS_URL = "/pdfjs/standard_fonts/";
const PDFJS_WASM_URL = "/pdfjs/wasm/";

// SEC-04b-3 (docs/specs/2026-12-02-sec-04b-3-pdf-megjelenito.md): a thin wrapper over pdf.js' own viewer component
// (pdfjs-dist/legacy/web/pdf_viewer) — the former unmaintained viewer package pinned pdf.js 3.x (CVE-2024-4367). Search, thumbnails and
// the bookmark/attachment sidebars are not part of this viewer (follow-up SEC-04b-3c).
// The LEGACY build on purpose: the modern build needs the newest JS built-ins (Map.prototype.getOrInsertComputed,
// Math.sumPrecise…) and leaves older school tablets / phones with a blank viewer.
pdfjsLib.GlobalWorkerOptions.workerSrc = PDFJS_WORKER_URL;

/** pdf_viewer.mjs reads `globalThis.pdfjsLib` when it is evaluated, so it is imported only after the global is set. */
async function loadViewerModule() {
  (globalThis as { pdfjsLib?: typeof pdfjsLib }).pdfjsLib = pdfjsLib;
  return import("pdfjs-dist/legacy/web/pdf_viewer.mjs");
}

interface ReactPdfViewerProps {
  pdfUrl: string;
  title?: string;
  onClose?: () => void;
}

type Status = "loading" | "ready" | "error";

/** File name for the download attribute: the material title without characters file systems reject. */
export function pdfDownloadName(title: string | undefined): string {
  const base = Array.from(title ?? "", (ch) => (ch.charCodeAt(0) < 32 || '\\/:*?"<>|'.includes(ch) ? " " : ch))
    .join("").replace(/\s+/g, " ").trim().slice(0, 120);
  return `${base || "dokumentum"}.pdf`;
}

export default function ReactPdfViewer({ pdfUrl, title }: ReactPdfViewerProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const viewerRef = useRef<PdfViewerInstance | null>(null);
  const [status, setStatus] = useState<Status>("loading");
  const [pageCount, setPageCount] = useState(0);
  const [pageNumber, setPageNumber] = useState(1);
  const [pageInput, setPageInput] = useState("1");
  const [scale, setScale] = useState(1);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    let cancelled = false;
    let loadingTask: PDFDocumentLoadingTask | null = null;
    let eventBus: PdfEventBus | null = null;
    let resizeObserver: ResizeObserver | null = null;
    setStatus("loading");
    setPageCount(0);
    setPageNumber(1);
    setPageInput("1");

    (async () => {
      try {
        const { EventBus, LinkTarget, PDFLinkService, PDFViewer } = await loadViewerModule();
        if (cancelled) return;
        eventBus = new EventBus();
        const linkService = new PDFLinkService({ eventBus, externalLinkTarget: LinkTarget.BLANK, externalLinkRel: "noopener noreferrer nofollow" });
        const viewer = new PDFViewer({ container, eventBus, linkService });
        linkService.setViewer(viewer);
        viewerRef.current = viewer;
        eventBus.on("pagesinit", () => { viewer.currentScaleValue = "page-width"; });
        eventBus.on("pagechanging", ({ pageNumber: n }: { pageNumber: number }) => { setPageNumber(n); setPageInput(String(n)); });
        eventBus.on("scalechanging", ({ scale: s }: { scale: number }) => setScale(s));
        // Phone rotation / window resize: keep "fit to width" while the reader has not zoomed by hand.
        resizeObserver = new ResizeObserver(() => {
          if (viewer.pdfDocument && viewer.currentScaleValue === "page-width") viewer.currentScaleValue = "page-width";
        });
        resizeObserver.observe(container);

        loadingTask = pdfjsLib.getDocument({
          url: pdfUrl,
          standardFontDataUrl: PDFJS_STANDARD_FONTS_URL,
          wasmUrl: PDFJS_WASM_URL,
          useSystemFonts: false,
          // Defence in depth: no XFA forms, no PDF-embedded scripting (the viewer gets no scripting manager).
          enableXfa: false,
        });
        const doc = await loadingTask.promise;
        if (cancelled) return;
        viewer.setDocument(doc);
        linkService.setDocument(doc, null);
        setPageCount(doc.numPages);
        setStatus("ready");
      } catch (error) {
        if (cancelled) return;
        // eslint-disable-next-line no-console -- the only trace of a failed open in the browser (no telemetry here)
        console.error("[pdf-viewer] the PDF could not be opened", error);
        setStatus("error");
      }
    })();

    return () => {
      cancelled = true;
      resizeObserver?.disconnect();
      const viewer = viewerRef.current;
      viewerRef.current = null;
      viewer?.setDocument(null as never);
      void loadingTask?.destroy();
      eventBus = null;
    };
  }, [pdfUrl]);

  const goToPage = useCallback((n: number) => {
    const viewer = viewerRef.current;
    if (!viewer || !pageCount) return;
    const target = Math.min(pageCount, Math.max(1, Math.round(n)));
    viewer.currentPageNumber = target;
    setPageNumber(target);
    setPageInput(String(target));
  }, [pageCount]);

  const onPageSubmit = (event: FormEvent) => {
    event.preventDefault();
    const n = Number(pageInput);
    if (Number.isFinite(n)) goToPage(n);
    else setPageInput(String(pageNumber));
  };

  const onPrint = () => {
    // The browser prints the original PDF from a same-origin hidden frame; where that is not possible (most phones) the
    // PDF opens in a new tab with the browser's own print / share menu.
    const coarse = typeof window.matchMedia === "function" && window.matchMedia("(pointer: coarse)").matches;
    if (coarse) {
      window.open(pdfUrl, "_blank", "noopener");
      return;
    }
    const frame = document.createElement("iframe");
    frame.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden";
    frame.src = pdfUrl;
    frame.onload = () => {
      try {
        frame.contentWindow?.focus();
        frame.contentWindow?.print();
      } catch {
        window.open(pdfUrl, "_blank", "noopener");
      }
      window.setTimeout(() => frame.remove(), 60_000);
    };
    document.body.appendChild(frame);
  };

  const ready = status === "ready";
  const downloadName = pdfDownloadName(title);

  return (
    <div className="flex h-full w-full flex-col bg-background" style={{ minHeight: "400px" }} data-testid="react-pdf-viewer-container">
      <div className="flex flex-wrap items-center justify-center gap-1 border-b border-border px-1 py-1 sm:gap-2" role="toolbar" aria-label="PDF-eszköztár">
        <Button variant="ghost" size="icon" onClick={() => goToPage(pageNumber - 1)} disabled={!ready || pageNumber <= 1}
          aria-label="Előző oldal" data-testid="pdf-prev">
          <ChevronLeft className="h-4 w-4" />
        </Button>
        <form onSubmit={onPageSubmit} className="flex items-center gap-1 text-sm">
          <input
            type="text"
            inputMode="numeric"
            value={pageInput}
            onChange={(e) => setPageInput(e.target.value.replace(/[^0-9]/g, ""))}
            onBlur={onPageSubmit}
            disabled={!ready}
            aria-label="Oldalszám"
            className="h-9 w-11 rounded-md border border-input bg-background text-center"
            data-testid="pdf-page-input"
          />
          <span aria-hidden="true">/</span>
          <span data-testid="pdf-page-count">{pageCount || "–"}</span>
        </form>
        <Button variant="ghost" size="icon" onClick={() => goToPage(pageNumber + 1)} disabled={!ready || pageNumber >= pageCount}
          aria-label="Következő oldal" data-testid="pdf-next">
          <ChevronRight className="h-4 w-4" />
        </Button>
        <Button variant="ghost" size="icon" onClick={() => viewerRef.current?.decreaseScale()} disabled={!ready}
          aria-label="Kicsinyítés" data-testid="pdf-zoom-out">
          <ZoomOut className="h-4 w-4" />
        </Button>
        <span className="hidden w-12 text-center text-sm tabular-nums sm:inline" data-testid="pdf-zoom-label">{Math.round(scale * 100)}%</span>
        <Button variant="ghost" size="icon" onClick={() => viewerRef.current?.increaseScale()} disabled={!ready}
          aria-label="Nagyítás" data-testid="pdf-zoom-in">
          <ZoomIn className="h-4 w-4" />
        </Button>
        <Button variant="ghost" size="icon" asChild aria-label="Letöltés">
          <a href={pdfUrl} download={downloadName} data-testid="pdf-download" aria-label="Letöltés">
            <Download className="h-4 w-4" />
          </a>
        </Button>
        <Button variant="ghost" size="icon" onClick={onPrint} disabled={!ready} aria-label="Nyomtatás" data-testid="pdf-print">
          <Printer className="h-4 w-4" />
        </Button>
      </div>
      <div className="relative min-h-0 flex-1">
        {/* pdf.js requires an absolutely positioned scroll container with the .pdfViewer element as its first child. */}
        <div ref={containerRef} className="absolute inset-0 overflow-auto bg-muted" data-testid="pdf-scroll">
          <div className="pdfViewer" />
        </div>
        {status === "loading" && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center" data-testid="pdf-loading">
            <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" aria-label="A PDF betöltése" />
          </div>
        )}
        {status === "error" && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-background p-6 text-center" role="alert" data-testid="pdf-error">
            <p className="font-medium">A PDF nem tölthető be.</p>
            <p className="text-sm text-muted-foreground">Lehet, hogy a fájl sérült. Megpróbálhatod letölteni és saját PDF-olvasóval megnyitni.</p>
            <a href={pdfUrl} download={downloadName} className="text-sm underline">PDF letöltése</a>
          </div>
        )}
      </div>
    </div>
  );
}
