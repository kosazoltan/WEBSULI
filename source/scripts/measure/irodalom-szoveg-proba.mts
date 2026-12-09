/**
 * IRODALOM-SZOVEG-AUTO-LETOLTES (docs/specs/2026-12-06-irodalom-szoveg-auto.md) — manual, READ-ONLY network probe (not a test):
 * which works does a stored lesson name, and can their authentic text really be fetched from the public-domain source?
 *
 *   node --import tsx scripts/measure/irodalom-szoveg-proba.mts <lesson.json> [--source <source.txt>] [<lesson2.json> …]
 *
 * The lesson JSON is a read-only export (`studio_jobs.output->'lesson'`). Only hu.wikisource is contacted (identifying UA); nothing
 * is written anywhere.
 */
import { readFileSync } from "node:fs";
import { fetchAuthenticTexts, liveWikiApi, namedWorkRefs, publicDomainStatus, wikisourceProvider, type WorkRef } from "../../server/studio/gates/authentic-fetch";

const args = process.argv.slice(2);
const lessons: string[] = [];
const sources: string[] = [];
for (let i = 0; i < args.length; i++) {
  if (args[i] === "--source") sources.push(readFileSync(args[++i], "utf8"));
  else lessons.push(args[i]);
}
if (!lessons.length) {
  console.error("usage: irodalom-szoveg-proba.mts <lesson.json> [--source <source.txt>] …");
  process.exit(2);
}
const refs = new Map<string, WorkRef>();
for (const path of lessons) {
  for (const r of namedWorkRefs(JSON.parse(readFileSync(path, "utf8")), sources)) refs.set(`${r.author}|${r.title}`, r);
}
const works = [...refs.values()];
console.log(`named works: ${works.length}`);
for (const w of works) console.log(`  - ${w.author}: ${w.title} [${publicDomainStatus(w.author).status}]`);
const t0 = Date.now();
const outcome = await fetchAuthenticTexts(works, { providers: [wikisourceProvider(liveWikiApi())] });
console.log(`\nfetched: ${outcome.texts.length}, skipped: ${outcome.skipped.length} (${Date.now() - t0} ms)`);
for (const t of outcome.texts) console.log(`  OK   ${t.author}: ${t.title} — ${t.text.length} chars, first line: "${t.text.split("\n")[0]}" — ${t.source}`);
for (const s of outcome.skipped) console.log(`  SKIP ${s.work.author}: ${s.work.title} — ${s.reason}${s.publicFrom ? ` (public domain from ${s.publicFrom})` : ""}${s.detail ? ` — ${s.detail}` : ""}`);
