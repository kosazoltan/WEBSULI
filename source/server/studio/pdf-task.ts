/**
 * SEC-04b-3: pdfjs-dist >= 5 — the loading task owns the document, its worker and transport (PDFDocumentProxy.destroy is
 * gone). Release it on success AND on a failed open; never throws, so cleanup cannot mask the real error.
 */
export async function releasePdfTask(task: { destroy(): Promise<void> }): Promise<void> {
  try {
    await task.destroy();
  } catch {
    // Already torn down — nothing left to free.
  }
}
