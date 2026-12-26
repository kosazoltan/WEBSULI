// docs/specs/2026-12-07-html-szovegcsere-eszkoz.md — runner of the legacy HTML text-literal fixes (store injected, testable
// without a database). Order: plan every file (any failure stops the run before any write) → diff → [--dry: stop] → local
// backup of the full original → storage.applyHtmlTextFix (re-plans under lock, backup row, write) → read back → log line.
import fs from "node:fs";
import path from "node:path";
import { HtmlTextFixError, planHtmlTextFixes, sha256Hex, type HtmlTextFix, type HtmlTextFixInput, type HtmlTextFixPlan } from "../../server/improve/html-text-fix";

export interface HtmlTextFixStore {
  getHtmlFile(id: string): Promise<{ id: string; title: string; content: string } | undefined>;
  applyHtmlTextFix(fileId: string, userId: string, input: { fixes: HtmlTextFixInput[]; expectedContentSha256: string; notes?: string }): Promise<{ backupId?: string; content: string }>;
}

export type HtmlTextFixRunOptions = {
  fixes: HtmlTextFix[];
  dry: boolean;
  userId?: string;
  backupDir?: string;
  notes?: string;
  store: HtmlTextFixStore;
  write: (line: string) => void;
  now?: () => Date;
};

type FilePlan = { fileId: string; title: string; before: string; fixes: HtmlTextFixInput[]; plan: HtmlTextFixPlan };

const CONTEXT = 48;
const show = (s: string) => s.replace(/\r/g, "\\r").replace(/\n/g, "\\n");

/** Human-readable diff of one file plan: every change with its offset, slot and surrounding context. */
export function formatHtmlTextFixDiff(p: FilePlan): string[] {
  const lines = [`=== ${p.fileId} "${p.title}" — ${p.plan.changes.length} csere, sha256 ${sha256Hex(p.before).slice(0, 12)} → ${sha256Hex(p.plan.html).slice(0, 12)}`];
  p.plan.changes
    .slice()
    .sort((a, b) => a.offset - b.offset)
    .forEach((c, k) => {
      const pre = show(p.before.slice(Math.max(0, c.offset - CONTEXT), c.offset));
      const post = show(p.before.slice(c.offset + c.find.length, c.offset + c.find.length + CONTEXT));
      lines.push(`--- [${k + 1}/${p.plan.changes.length}] ${c.label ?? ""} @${c.offset} (${c.slot})`);
      lines.push(`- …${pre}⟦${show(c.find)}⟧${post}…`);
      lines.push(`+ …${pre}⟦${show(c.replace)}⟧${post}…`);
    });
  return lines;
}

export async function runHtmlTextFix(o: HtmlTextFixRunOptions): Promise<{ status: "dry-ok" | "applied"; files: Array<Record<string, unknown>> }> {
  if (!o.dry && (!o.userId || !o.backupDir)) throw new HtmlTextFixError("Az alkalmazáshoz admin felhasználó-azonosító és --backup-dir kell.");
  const byFile = new Map<string, HtmlTextFixInput[]>();
  for (const f of o.fixes) byFile.set(f.fileId, [...(byFile.get(f.fileId) ?? []), { find: f.find, replace: f.replace, ...(f.label !== undefined ? { label: f.label } : {}) }]);

  // 1. Plan everything first: one bad fix in any file stops the whole run before any write.
  const plans: FilePlan[] = [];
  for (const [fileId, fixes] of byFile) {
    const file = await o.store.getHtmlFile(fileId);
    if (!file) throw new HtmlTextFixError(`${fileId}: az anyag nem található.`);
    plans.push({ fileId, title: file.title, before: file.content, fixes, plan: planHtmlTextFixes(file.content, fixes) });
  }
  for (const p of plans) for (const line of formatHtmlTextFixDiff(p)) o.write(line);

  const summary = (p: FilePlan) => ({ fileId: p.fileId, fixes: p.plan.changes.length, sha256Before: sha256Hex(p.before), sha256After: sha256Hex(p.plan.html) });
  if (o.dry) {
    const files = plans.map(p => ({ status: "dry-ok", ...summary(p) }));
    for (const f of files) o.write(JSON.stringify(f));
    return { status: "dry-ok", files };
  }

  const backupDir = o.backupDir as string;
  const now = o.now ?? (() => new Date());
  fs.mkdirSync(backupDir, { recursive: true });
  const logPath = path.join(backupDir, "apply-html-text-fix.log");
  const files: Array<Record<string, unknown>> = [];
  for (const p of plans) {
    // 2. Local backup of the full original before the write.
    const stamp = now().toISOString().replace(/[:.]/g, "-");
    const base = path.join(backupDir, `${p.fileId}-${sha256Hex(p.before).slice(0, 12)}-${stamp}`);
    fs.writeFileSync(`${base}.html`, p.before, "utf8");
    fs.writeFileSync(`${base}.json`, JSON.stringify({ savedAt: now().toISOString(), fileId: p.fileId, title: p.title, sha256: sha256Hex(p.before), fixes: p.fixes }, null, 1), "utf8");
    // 3. The server's own storage function (re-plans under row lock, backup row, write).
    const applied = await o.store.applyHtmlTextFix(p.fileId, o.userId as string, { fixes: p.fixes, expectedContentSha256: sha256Hex(p.before), notes: o.notes });
    // 4. Read back: the stored content must equal the plan byte for byte.
    const after = await o.store.getHtmlFile(p.fileId);
    if (!after || after.content !== p.plan.html || applied.content !== p.plan.html) throw new HtmlTextFixError(`${p.fileId}: a visszaolvasás eltér a tervezett tartalomtól.`);
    // 5. Log line.
    const entry = { at: now().toISOString(), status: "applied", ...summary(p), backupId: applied.backupId ?? null, localBackup: `${base}.html`, userId: o.userId };
    fs.appendFileSync(logPath, `${JSON.stringify(entry)}\n`, "utf8");
    o.write(JSON.stringify(entry));
    files.push(entry);
  }
  return { status: "applied", files };
}
