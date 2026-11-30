/**
 * GYAK-KVOTA-KOLTSEG (docs/specs/2026-11-30-gyak-kvota-koltseg.md): a gyakorlóbank-költség mérése és a javítás becslése az élő
 * telemetria (studio_jobs.output.telemetry) és a Render-napló `[EGYFUTÁS] bankcsomag N. fejezet, K. kísérlet: <ok>` sorai alapján.
 * Fizetős hívás nincs: a rögzített adatot (fixtures/gyak-kvota-koltseg.json) vagy egy friss exportot játszik vissza.
 *
 * Használat: node --import tsx scripts/measure/gyak-kvota-koltseg.mts [fixture.json] [--since 2026-11-27]
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

export type BankFailure = { at: string; section: number; attempt: number; quota: string[]; other: boolean };
export type StationTokens = { turns: number; fixTurns: number; input: number; cached: number; output: number };
export type CostFixture = {
  source: string;
  prices: { input: number; cached: number; output: number };
  failures: BankFailure[];
  jobs: Array<{ id: string; day: string; stations: Record<string, StationTokens> }>;
  /** GYAK-KVOTA-FELSO-JELZES: a pontos alkalmazás-kritérium hatása az élő (11-27 utáni) leckék fejezetenkénti kvízbankjaira. */
  reclassification?: { source: string; lessons: number; quizBanks: number; newlyUnder: number; overToOk: number };
};
export type Verdict = "elmarad" | "celzott" | "valtozatlan";
/** `v715`: #715 (felső határ: 1 célzott kör, utána lelet); `jelzes`: tulajdonosi döntés 2026-11-30 (felső határ ≤ 85% jelzés, kör nélkül). */
export type QuotaPolicy = "v715" | "jelzes";

/** A kvóta-sor alkalmazás-aránya 85% fölött van-e (`<bank>: N tételből A igazolt alkalmazás; …`; egész aritmetika). */
export const hardOver = (line: string): boolean => {
  const m = /(\d+) tételből (\d+) igazolt/u.exec(line);
  return !!m && 100 * Number(m[2]) > 85 * Number(m[1]);
};

const median = (xs: number[]): number => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? (s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2) : 0;
};
const usd = (s: StationTokens, p: CostFixture["prices"]) => ((s.input - s.cached) * p.input + s.cached * p.cached + s.output * p.output) / 1e6;

/**
 * Az új szabály visszajátszása a bukássoron. Csomagonként (a fejezet 1. kísérlete új csomag): kvóta nélküli vagy kvóta + más hiba
 * → változatlan (a régi javító kör marad); az alsó határt érintő kvóta-hiba → célzott kör; a CSAK felső határ feletti hiba első
 * előfordulása → célzott kör, a további (QUOTA_OVER_REPAIR_ROUNDS = 1 után) → elmarad (nyitott lelet).
 * `jelzes` (GYAK-KVOTA-FELSO-JELZES): a csak felső határ feletti hiba, ha egyik bank sem 85% fölötti → elmarad (nem blokkoló jelzés);
 * 85% fölött a #715 szerinti egy célzott kör.
 */
export function replayQuotaPolicy(failures: readonly BankFailure[], policy: QuotaPolicy = "v715") {
  const counts: Record<Verdict, number> = { elmarad: 0, celzott: 0, valtozatlan: 0 };
  const overUsed = new Map<number, number>();
  const packetOf = new Map<number, number>();
  let packets = 0, quotaOnly = 0, overInvolved = 0;
  for (const f of [...failures].sort((a, b) => a.at.localeCompare(b.at))) {
    if (f.attempt === 1 || !packetOf.has(f.section)) packetOf.set(f.section, ++packets);
    const packet = packetOf.get(f.section)!;
    const over = f.quota.some((q) => /legfeljebb/.test(q)), under = f.quota.some((q) => /legalább/.test(q));
    if (over) overInvolved++;
    if (!f.quota.length || f.other) { counts.valtozatlan++; continue; }
    quotaOnly++;
    if (under) { counts.celzott++; continue; }
    if (policy === "jelzes" && !f.quota.some((q) => /legfeljebb/.test(q) && hardOver(q))) { counts.elmarad++; continue; }
    if ((overUsed.get(packet) ?? 0) < 1) { counts.celzott++; overUsed.set(packet, 1); } else counts.elmarad++;
  }
  return { counts, total: failures.length, quotaOnly, overInvolved };
}

/** Állomásonkénti és teljes medián (USD / lecke) a megadott napok között (YYYY-MM-DD, zárt). */
export function stationMedians(fx: CostFixture, from: string, to: string) {
  const jobs = fx.jobs.filter((j) => j.day >= from && j.day <= to);
  const names = [...new Set(jobs.flatMap((j) => Object.keys(j.stations)))];
  const stations = Object.fromEntries(names.map((n) => [n, median(jobs.map((j) => (j.stations[n] ? usd(j.stations[n], fx.prices) : 0)))]));
  return { jobs: jobs.length, total: median(jobs.map((j) => Object.values(j.stations).reduce((a, s) => a + usd(s, fx.prices), 0))), stations };
}

/**
 * Becslés: a bank egy hívásának átlagos bemeneti / kimeneti ára (az időszak összes bankhívásából); az elmaradó kör a teljes árat, a
 * célzott kör a kimenet (1 − targetedOutputShare) részét spórolja, de a bemenetbe bekerül az előző csomag JSON-ja (≈ egy csomag
 * kimenete bemeneti áron). Leckénként: megtakarítás = javító körök × a visszajátszott átlagos körmegtakarítás.
 */
export function estimateAfterFix(fx: CostFixture, opts: { since: string; targetedOutputShare: number; policy?: QuotaPolicy; reclassification?: boolean }) {
  const jobs = fx.jobs.filter((j) => j.day >= opts.since);
  const banks = jobs.map((j) => j.stations["gyakorlóbank"]).filter(Boolean);
  const sum = (k: keyof StationTokens) => banks.reduce((a, b) => a + b[k], 0);
  const turns = sum("turns");
  // LR #715: üres időszak (nincs bankhívás / bukás) → nincs becslés (nullával osztás helyett).
  if (!turns) throw new Error(`Nincs gyakorlóbank-hívás ${opts.since} óta — a becslés nem számolható.`);
  const perIn = ((sum("input") - sum("cached")) * fx.prices.input + sum("cached") * fx.prices.cached) / 1e6 / turns;
  const perOut = (sum("output") * fx.prices.output) / 1e6 / turns;
  const extraIn = (sum("output") / turns) * fx.prices.input / 1e6;
  const r = replayQuotaPolicy(fx.failures.filter((f) => f.at >= opts.since), opts.policy);
  const perFix = !r.total ? 0 : (r.counts.elmarad * (perIn + perOut) + r.counts.celzott * (perOut * (1 - opts.targetedOutputShare) - extraIn)) / r.total;
  // GYAK-KVOTA-FELSO-JELZES (pesszimista): a pontos kritérium miatt a 60% alá kerülő kvízbank egy-egy célzott alsó-határ kört kap
  // (a modell nem igazodik az új szerződéssorhoz); egy célzott kör ára: bemenet + előző csomag + a kimenet célzott része.
  const rc = opts.reclassification ? fx.reclassification : undefined;
  const penalty = rc && rc.lessons ? (rc.newlyUnder / rc.lessons) * (perIn + extraIn + perOut * opts.targetedOutputShare) : 0;
  const totals = jobs.map((j) => Object.values(j.stations).reduce((a, s) => a + usd(s, fx.prices), 0));
  const after = jobs.map((j, i) => totals[i] - (j.stations["gyakorlóbank"]?.fixTurns ?? 0) * perFix + penalty);
  return { jobs: jobs.length, perTurnIn: perIn, perTurnOut: perOut, savingPerFixTurn: perFix, reclassPenalty: penalty, before: median(totals), after: median(after), replay: r };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const args = process.argv.slice(2);
  // Review #715: a `--since <dátum>` értéke nem fájlnév.
  const file = args.find((a, i) => !a.startsWith("--") && args[i - 1] !== "--since") ?? fileURLToPath(new URL("./fixtures/gyak-kvota-koltseg.json", import.meta.url));
  const since = args.includes("--since") ? args[args.indexOf("--since") + 1] : "2026-11-27";
  const fx = JSON.parse(readFileSync(file, "utf8")) as CostFixture;
  const round = (x: number) => Math.round(x * 100) / 100;
  const pre = stationMedians(fx, "0000", "2026-11-26"), post = stationMedians(fx, since, "9999");
  console.log(`Lecke-medián: ${round(pre.total)} USD (${pre.jobs} lecke, ${since} előtt) → ${round(post.total)} USD (${post.jobs} lecke)`);
  for (const n of Object.keys(post.stations)) console.log(`  ${n}: ${round(pre.stations[n] ?? 0)} → ${round(post.stations[n])}`);
  for (const share of [0.3, 0.5]) {
    const e = estimateAfterFix(fx, { since, targetedOutputShare: share });
    console.log(`Becslés #715 (célzott kimenet ${share * 100}%): ${round(e.before)} → ${round(e.after)} USD; körök: ${JSON.stringify(e.replay.counts)}`);
  }
  for (const share of [0.3, 0.5]) {
    const e = estimateAfterFix(fx, { since, targetedOutputShare: share, policy: "jelzes" });
    const p = estimateAfterFix(fx, { since, targetedOutputShare: share, policy: "jelzes", reclassification: true });
    console.log(`Becslés felső-jelzés (célzott kimenet ${share * 100}%): ${round(e.before)} → ${round(e.after)} USD; körök: ${JSON.stringify(e.replay.counts)}; + pontos kritérium (pesszimista, +${round(p.reclassPenalty)} USD/lecke): ${round(p.after)} USD`);
  }
}
