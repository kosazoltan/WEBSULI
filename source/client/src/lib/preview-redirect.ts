/**
 * MOBIL-PDF-PREVIEW (docs/specs/2026-12-06-mobil-pdf-preview.md): a shared / old `/preview/<id>` link to a PDF material used
 * to render the PDF inside the sandboxed material iframe, where mobile browsers block the PDF plugin (blank page). PDFs
 * belong to the PDF.js viewer route (`/materials/pdf/:id`, SEC-04b-3) — the home card already links there.
 *
 * Returns the viewer path when the material is a PDF, otherwise null. The loaded material metadata wins over the home
 * list entry (which can be stale); the list only decides while the metadata is still loading.
 */
export function pdfPreviewRedirect(
  id: string | undefined | null,
  materialType: string | undefined | null,
  listedType: string | undefined | null,
): string | null {
  if (!id) return null;
  const type = materialType ?? listedType;
  return type === "pdf" ? `/materials/pdf/${encodeURIComponent(id)}` : null;
}
