import assert from "node:assert/strict";
import test from "node:test";

import { pdfPreviewRedirect } from "../client/src/lib/preview-redirect";

// docs/specs/2026-12-06-mobil-pdf-preview.md — a direct /preview/<pdf-id> link must switch to the working PDF viewer.
test("PDF known from the material metadata → /materials/pdf/<id>", () => {
  assert.equal(pdfPreviewRedirect("8eca0ab6", "pdf", undefined), "/materials/pdf/8eca0ab6");
});

test("PDF known only from the home list (metadata still loading) → redirect right away", () => {
  assert.equal(pdfPreviewRedirect("abc", undefined, "pdf"), "/materials/pdf/abc");
});

test("the loaded metadata wins over a stale list entry", () => {
  assert.equal(pdfPreviewRedirect("abc", "html", "pdf"), null);
  assert.equal(pdfPreviewRedirect("abc", "pdf", "html"), "/materials/pdf/abc");
});

test("HTML, lesson and unknown types stay on /preview", () => {
  assert.equal(pdfPreviewRedirect("abc", "html", undefined), null);
  assert.equal(pdfPreviewRedirect("abc", "lesson", "lesson"), null);
  assert.equal(pdfPreviewRedirect("abc", undefined, undefined), null);
});

test("missing id → no redirect; the id is URL-encoded", () => {
  assert.equal(pdfPreviewRedirect(undefined, "pdf", "pdf"), null);
  assert.equal(pdfPreviewRedirect("", "pdf", "pdf"), null);
  assert.equal(pdfPreviewRedirect("a b/c", "pdf", undefined), "/materials/pdf/a%20b%2Fc");
});
