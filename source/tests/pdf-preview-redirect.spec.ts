import { expect, test, type Page } from "@playwright/test";

// MOBIL-PDF-PREVIEW (docs/specs/2026-12-06-mobil-pdf-preview.md): a shared / old /preview/<pdf-id> link used to load the PDF
// into the sandboxed iframe — on phones the PDF plugin is blocked there and the page stayed blank. It must switch to the
// working PDF viewer (/materials/pdf/<id>, SEC-04b-3).
test.use({ serviceWorkers: "block", viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

/** A minimal, valid one-page PDF (Helvetica text; byte offsets computed so pdf.js needs no xref repair). */
function onePagePdf(): Buffer {
  const body = "BT /F1 36 Tf 72 720 Td (WEBSULI PREVIEW PDF) Tj ET";
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    `<< /Length ${body.length} >>\nstream\n${body}\nendstream`,
  ];
  let pdf = "%PDF-1.4\n";
  const offsets: number[] = [];
  objects.forEach((obj, i) => {
    offsets.push(pdf.length);
    pdf += `${i + 1} 0 obj\n${obj}\nendobj\n`;
  });
  const xref = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets) pdf += `${String(offset).padStart(10, "0")} 00000 n \n`;
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(pdf, "latin1");
}

const MATERIAL = {
  id: "pdf-preview-e2e", title: "E2E PDF közvetlen link", description: "", classroom: 8, content: "", userId: null,
  curriculum: null, contentType: "pdf", createdAt: "2026-12-06T09:00:00.000Z",
};

async function mockApi(page: Page) {
  await page.route("**/api/**", (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/api/auth/user") return route.fulfill({ status: 401, json: { message: "Anonymous" } });
    if (path === "/api/config") return route.fulfill({ json: { baseUrl: "http://localhost", materialOrigin: "" } });
    if (path === "/api/html-files") return route.fulfill({ json: [MATERIAL] });
    if (path === `/api/html-files/${MATERIAL.id}`) return route.fulfill({ json: MATERIAL });
    if (path === `/api/pdf/${MATERIAL.id}`) return route.fulfill({ body: onePagePdf(), contentType: "application/pdf" });
    return route.fulfill({ json: [] });
  });
}

test("a direct /preview/<pdf-id> link opens the working PDF viewer, not a blank sandboxed iframe", async ({ page }) => {
  await mockApi(page);
  await page.goto(`/preview/${MATERIAL.id}`);
  await expect(page).toHaveURL(new RegExp(`/materials/pdf/${MATERIAL.id}$`), { timeout: 15_000 });
  await expect(page.getByTestId("pdf-page-count")).toHaveText("1", { timeout: 20_000 });
  const container = page.getByTestId("react-pdf-viewer-container");
  await expect(container.locator('.page[data-page-number="1"] .textLayer')).toContainText("WEBSULI PREVIEW PDF", { timeout: 20_000 });
  await expect(page.getByTestId("iframe-preview")).toHaveCount(0);
});
