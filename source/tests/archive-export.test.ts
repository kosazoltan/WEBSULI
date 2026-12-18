import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buffer } from "node:stream/consumers";
import test from "node:test";
import JSZip from "jszip";

// Both streaming export modes in routes.ts, with an independent reader and CRC check.
test("ZIP export preserves UTF-8 material, directory traversal and individual files", async () => {
  const { ZipArchive } = await import("archiver");
  const dir = await mkdtemp(join(tmpdir(), "websuli-zip-"));
  try {
    const body = "<h1>Árvíztűrő tükörfúrógép</h1>";
    const file = join(dir, "példa.html");
    await writeFile(file, body);
    for (const level of [6, 9]) {
      const archive = new ZipArchive({ zlib: { level } });
      const bytes = buffer(archive);
      archive.append(body, { name: "index.html" });
      if (level === 6) {
        archive.file(file, { name: "copy.html" });
        archive.directory(dir, "client");
      }
      const [, result] = await Promise.all([archive.finalize(), bytes]);
      const zip = await JSZip.loadAsync(result, { checkCRC32: true });
      const names = level === 6 ? ["client/példa.html", "copy.html", "index.html"] : ["index.html"];
      assert.deepEqual(Object.keys(zip.files).sort(), names);
      for (const name of names) assert.equal(await zip.file(name)?.async("string"), body);
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
