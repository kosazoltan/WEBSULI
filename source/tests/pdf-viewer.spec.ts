import { expect, test, type Page } from "@playwright/test";

// SEC-04b-3 (docs/specs/2026-12-02-sec-04b-3-pdf-megjelenito.md): the PDF page renders through the pdfjs-dist viewer — pages,
// paging, zoom, download / print, mobile width — with the worker from our own origin (/pdfjs/...).
test.use({ serviceWorkers: "block" });

/** A minimal, valid two-page PDF (Helvetica text; byte offsets computed so pdf.js needs no xref repair). */
function twoPagePdf(): Buffer {
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R 4 0 R] /Count 2 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 5 0 R >> >> /Contents 6 0 R >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 5 0 R >> >> /Contents 7 0 R >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  const stream = (text: string) => {
    const body = `BT /F1 36 Tf 72 720 Td (${text}) Tj ET`;
    return `<< /Length ${body.length} >>\nstream\n${body}\nendstream`;
  };
  objects.push(stream("WEBSULI PDF ONE"), stream("WEBSULI PDF TWO"));
  let pdf = "%PDF-1.4\n";
  const offsets: number[] = [];
  objects.forEach((body, i) => {
    offsets.push(pdf.length);
    pdf += `${i + 1} 0 obj\n${body}\nendobj\n`;
  });
  const xref = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets) pdf += `${String(offset).padStart(10, "0")} 00000 n \n`;
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(pdf, "latin1");
}

const MATERIAL = {
  id: "pdf-e2e", title: "E2E PDF feladatlap", description: "", classroom: 5, content: "", userId: null, curriculum: null,
  contentType: "pdf", createdAt: "2026-12-01T09:00:00.000Z",
};

async function openPdfPage(page: Page, pdf: Buffer | string = twoPagePdf()) {
  const external: string[] = [];
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(`pageerror: ${error.message}`));
  page.on("console", (msg) => { if (msg.type() === "error") errors.push(`console: ${msg.text()}`); });
  page.on("request", (req) => {
    const url = new URL(req.url());
    if (url.hostname !== "localhost" && url.hostname !== "127.0.0.1") external.push(req.url());
  });
  await page.route("**/api/**", (route) => route.fulfill({ json: {} }));
  await page.route("**/api/html-files/pdf-e2e", (route) => route.fulfill({ json: MATERIAL }));
  await page.route("**/api/pdf/pdf-e2e", (route) =>
    route.fulfill({ body: typeof pdf === "string" ? Buffer.from(pdf) : pdf, contentType: "application/pdf" }));
  const worker = page.waitForResponse((res) => new URL(res.url()).pathname.startsWith("/pdfjs/pdf.worker"));
  await page.goto("/materials/pdf/pdf-e2e");
  return { external, worker, errors };
}

test("P1: the pages render with text, the worker comes from /pdfjs/, nothing from a CDN", async ({ page }) => {
  const { external, worker, errors } = await openPdfPage(page);
  // Review #813: one definitive, un-swallowed wait — the document is open once the page count is known.
  await expect(page.getByTestId("pdf-page-count")).toHaveText("2", { timeout: 20_000 });
  expect(errors.filter((e) => e.includes("pdf"))).toEqual([]);
  const workerResponse = await worker;
  expect(workerResponse.status()).toBe(200);
  expect(workerResponse.headers()["content-type"] ?? "").toMatch(/javascript/);
  const container = page.getByTestId("react-pdf-viewer-container");
  await expect(container.locator('.page[data-page-number="1"] canvas')).toBeVisible({ timeout: 20_000 });
  await expect(container.locator('.page[data-page-number="1"] .textLayer')).toContainText("WEBSULI PDF ONE");
  expect(external).toEqual([]);
});

test("P2: paging and zoom", async ({ page }) => {
  await openPdfPage(page);
  const input = page.getByTestId("pdf-page-input");
  await expect(page.getByTestId("pdf-page-count")).toHaveText("2", { timeout: 20_000 });
  await expect(input).toHaveValue("1");
  await expect(page.getByTestId("pdf-prev")).toBeDisabled();
  await page.getByTestId("pdf-next").click();
  await expect(input).toHaveValue("2");
  await expect(page.getByTestId("pdf-next")).toBeDisabled();
  await expect(page.locator('.page[data-page-number="2"] .textLayer')).toContainText("WEBSULI PDF TWO", { timeout: 20_000 });
  await input.fill("1");
  await input.press("Enter");
  await expect(input).toHaveValue("1");

  const pageBox = page.locator('.page[data-page-number="1"]');
  await expect(pageBox).toBeVisible();
  const before = (await pageBox.boundingBox())!.width;
  const label = page.getByTestId("pdf-zoom-label");
  const labelBefore = await label.textContent();
  await page.getByTestId("pdf-zoom-in").click();
  await expect(label).not.toHaveText(labelBefore ?? "");
  await expect.poll(async () => (await pageBox.boundingBox())!.width).toBeGreaterThan(before * 1.05);
  await page.getByTestId("pdf-zoom-out").click();
  await page.getByTestId("pdf-zoom-out").click();
  await expect.poll(async () => (await pageBox.boundingBox())!.width).toBeLessThan(before);
});

test("P3: download link and print button", async ({ page }) => {
  await openPdfPage(page);
  const download = page.getByTestId("pdf-download");
  await expect(download).toHaveAttribute("href", "/api/pdf/pdf-e2e");
  await expect(download).toHaveAttribute("download", /\.pdf$/);
  await expect(page.getByTestId("pdf-print")).toBeEnabled({ timeout: 20_000 });
});

test("P4: a broken PDF shows a Hungarian error instead of a blank area", async ({ page }) => {
  await openPdfPage(page, "not a pdf at all");
  await expect(page.getByTestId("pdf-error")).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId("pdf-error")).toContainText("PDF");
});

test.describe("mobile", () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

  test("P5: on a phone the page fits the width and the toolbar stays on screen", async ({ page }) => {
    await openPdfPage(page);
    const first = page.locator('.page[data-page-number="1"]');
    await expect(first.locator("canvas")).toBeVisible({ timeout: 20_000 });
    const box = (await first.boundingBox())!;
    expect(box.width).toBeGreaterThan(390 * 0.7);
    expect(box.x + box.width).toBeLessThanOrEqual(390 + 1);
    for (const id of ["pdf-prev", "pdf-next", "pdf-zoom-in", "pdf-zoom-out", "pdf-download"]) {
      const b = (await page.getByTestId(id).boundingBox())!;
      expect(b.x + b.width, id).toBeLessThanOrEqual(390 + 1);
      expect(b.width, id).toBeGreaterThanOrEqual(32);
    }
    await page.getByTestId("pdf-next").tap();
    await expect(page.getByTestId("pdf-page-input")).toHaveValue("2");
  });
});
