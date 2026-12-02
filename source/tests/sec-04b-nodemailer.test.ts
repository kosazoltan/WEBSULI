import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import nodemailer from "nodemailer";

/**
 * SEC-04b-2 (docs/specs/2026-12-02-sec-04b-nodemailer-10.md): nodemailer < 10.0.2 had a recipient allowlist bypass and a
 * process-global DNS cache reusing the TLS servername. The fix is only in the 10.x major; server/lib/error-mailer.ts uses
 * the same default import + createTransport/sendMail API, checked here without network.
 */
const lock = JSON.parse(readFileSync(new URL("../package-lock.json", import.meta.url), "utf8")) as {
  packages: Record<string, { version?: string }>;
};
const parse = (v: string) => v.split("-")[0].split(".").map(Number);
function atLeast(version: string, floor: string): boolean {
  const [a, b] = [parse(version), parse(floor)];
  for (let i = 0; i < 3; i += 1) if ((a[i] ?? 0) !== (b[i] ?? 0)) return (a[i] ?? 0) > (b[i] ?? 0);
  return true;
}

test("SEC-04b-2: nodemailer in the lockfile is >= 10.6.2 (every copy)", () => {
  const copies = Object.entries(lock.packages).filter(([p]) => p === "node_modules/nodemailer" || p.endsWith("/node_modules/nodemailer"));
  assert.ok(copies.length > 0, "nodemailer is missing from the lockfile");
  for (const [p, info] of copies) assert.ok(info.version && atLeast(info.version, "10.6.2"), `${p}@${info.version} < 10.6.2`);
});

test("SEC-04b-2: the error-mailer API shape still composes a message (streamTransport, no network)", async () => {
  const transporter = nodemailer.createTransport({ streamTransport: true, buffer: true, newline: "unix" });
  const info = await transporter.sendMail({
    from: "sender@example.invalid",
    to: "recipient@example.invalid",
    subject: "[HIGH] WEBSULI - TypeError: boom",
    html: "<p>body</p>",
  });
  const raw = String((info as { message: Buffer | string }).message);
  assert.match(raw, /^Subject: \[HIGH\] WEBSULI/m);
  assert.match(raw, /^To: recipient@example\.invalid$/m);
  assert.deepEqual(info.envelope.to, ["recipient@example.invalid"]);
});

test("SEC-04b-2: the gmail well-known service still resolves to smtp.gmail.com", () => {
  const transporter = nodemailer.createTransport({ service: "gmail", auth: { user: "u@example.invalid", pass: "x" } });
  // Mailer -> SMTPTransport: the well-known service is merged into the transport's own options.
  const smtp = (transporter as unknown as { transporter: { options: { host?: string } } }).transporter;
  assert.equal(smtp.options.host, "smtp.gmail.com");
  transporter.close();
});
