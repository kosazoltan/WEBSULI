// P-054 J10 step 1 (docs/specs/2026-12-02-or-j10-megorzesi-leltar.md): retention inventory classifier — synthetic contract test.
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { classifyRetention, RETENTION_RULES, type TableStat } from "../scripts/measure/retention-lib";

const MB = 1024 * 1024;
const stat = (table: string, over: Partial<TableStat> = {}): TableStat => ({ table, rows: 10, bytes: MB, new7d: 0, new30d: 0, oldestDays: 100, ...over });

test("osztályozás: szabályos / tartalom / nő szabály nélkül / nagy szabály nélkül / álló", () => {
  const rules = { improved_html_files: { rule: "7 nap", source: "server/cleanupImprovedFiles.ts" } };
  const r = classifyRetention([
    stat("improved_html_files", { new30d: 50, bytes: 400 * MB }),
    stat("studio_jobs", { new30d: 40, bytes: 136 * MB }),
    stat("design_assets", { new30d: 0, bytes: 64 * MB }),
    stat("tags", { new30d: 0, bytes: MB }),
    stat("error_logs", { new30d: 3, bytes: MB, new7d: null, oldestDays: null }),
    stat("lessons", { new30d: 60, bytes: 20 * MB }),
    stat("audit_dump", { new30d: 0, bytes: 64 * MB }),
  ], rules);
  const by = Object.fromEntries(r.map(x => [x.table, x.verdict]));
  assert.deepEqual(by, { improved_html_files: "szabály", studio_jobs: "nő-szabály-nélkül", design_assets: "tartalom", tags: "álló", error_logs: "nő-szabály-nélkül", lessons: "tartalom", audit_dump: "nagy-szabály-nélkül" });
});

test("rendezés: előbb a leletek (nő → nagy), azokon belül méret szerint csökkenő; a szabályos és álló a végén", () => {
  const r = classifyRetention([
    stat("a", { new30d: 0, bytes: MB }),
    stat("b", { new30d: 5, bytes: 2 * MB }),
    stat("c", { new30d: 5, bytes: 90 * MB }),
    stat("d", { new30d: 0, bytes: 80 * MB }),
  ], {});
  assert.deepEqual(r.map(x => x.table), ["c", "b", "d", "a"]);
});

test("a szabálytábla minden forrásfájlja létezik (a szabály a kódban igazolt, nem kitalált)", () => {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
  for (const [table, r] of Object.entries(RETENTION_RULES)) {
    if (r.source.startsWith("npm:")) continue;
    assert.ok(existsSync(resolve(root, r.source)), `${table}: ${r.source}`);
  }
  assert.ok(Object.keys(RETENTION_RULES).length >= 5);
});
