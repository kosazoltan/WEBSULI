import test from "node:test";
import assert from "node:assert/strict";
import { explainParts } from "../client/src/lesson-runtime/explain-paragraphs";
import { TelemetryRecorder } from "../server/studio/single-run/telemetry";
import { telemetryView } from "../shared/run-telemetry";
import { visualParamProblems } from "../shared/lesson-visual-params";

/* TGM S3a-2b (vak J9, docs/specs/2026-12-01-tgm-s3a2b-tesztek-visszakapcsolas.md): a tesztek ereje. Minden eset egy mért, a meglévő
   tesztkészleten túlélő mutációt fog meg (F8, S13, S14, S18, S19, E4, E5, E7) — a mutációs mérés a végrehajtási jegyzetben. */

const x = (n: number) => "x".repeat(n);
const TABLE = { headers: ["szó", "jelentés"], rows: [["dog", "kutya"]] };
const CARD = (over: Record<string, unknown> = {}) => ({ title: "Páros", lines: ["2-vel osztható"], ...over });
const CARDS = (first: Record<string, unknown> = {}) => ({ cards: [CARD(first), CARD({ title: "Páratlan" })] });
const ok = (kind: string, params: unknown, label: string) => assert.deepEqual(visualParamProblems(kind, params), [], label);
const bad = (kind: string, params: unknown, label: string) => assert.ok(visualParamProblems(kind, params).length > 0, label);

test("F8: a telemetria-nézet mutatja a kivett kirajzolhatatlan forrás-ábra blokkok számát; régi futásnál nincs sor", () => {
  const rec = new TelemetryRecorder(null, () => 0);
  assert.ok(!telemetryView(rec.snapshot("m")).gates.some((g) => g.includes("kirajzolhatatlan")), "mező nélkül nincs sor");
  rec.gates.undrawableVisualsDropped = 2;
  assert.ok(telemetryView(rec.snapshot("m")).gates.includes("Hibás paraméterű (kirajzolhatatlan) táblázat / szabálydoboz / kártya blokk kivéve: 2"));
});

test("S13: a compareCards KÜLSŐ objektuma is szigorú — ismeretlen kulcs elutasítva (amit a séma elfogad, az megjelenik)", () => {
  ok("compareCards", CARDS(), "alapeset");
  bad("compareCards", { ...CARDS(), hidden: true }, "külső ismeretlen kulcs");
  bad("compareCards", { ...CARDS(), columns: 3 }, "külső ismeretlen kulcs (elrendezés)");
});

test("S14: a táblacím legfeljebb 160 karakter", () => {
  ok("table", { ...TABLE, caption: x(160) }, "160 karakter");
  bad("table", { ...TABLE, caption: x(161) }, "161 karakter");
});

test("S18: a kártyacím legfeljebb 80, a kártyapélda legfeljebb 160 karakter", () => {
  ok("compareCards", CARDS({ title: x(80) }), "cím 80");
  bad("compareCards", CARDS({ title: x(81) }), "cím 81");
  ok("compareCards", CARDS({ example: x(160) }), "példa 160");
  bad("compareCards", CARDS({ example: x(161) }), "példa 161");
});

test("S19: a szabálydoboz címe legfeljebb 80 karakter", () => {
  ok("ruleBox", { tone: "rule", heading: x(80), items: ["Egy pont."] }, "80 karakter");
  bad("ruleBox", { tone: "rule", heading: x(81), items: ["Egy pont."] }, "81 karakter");
});

test("E4 („bounded”): a „•” futás utáni „*” vagy „-” sor az egész bekezdést változatlanul hagyja", () => {
  for (const text of ["• alma\n• körte\n* szilva", "• alma\n• körte\n- szilva"]) assert.deepEqual(explainParts(text), [{ kind: "p", text }], text);
  assert.deepEqual(explainParts("• alma\n• körte\nZáró sor."), [{ kind: "ul", items: ["alma", "körte"] }, { kind: "p", text: "Záró sor." }], "jelöletlen sor lezárja a listát");
});

test("E5 („opened”): a „•” futás ELŐTTI „*” vagy „-” sor az egész bekezdést változatlanul hagyja", () => {
  for (const text of ["* szilva\n• alma\n• körte", "- szilva\n• alma\n• körte"]) assert.deepEqual(explainParts(text), [{ kind: "p", text }], text);
  assert.deepEqual(explainParts("Bevezető:\n• alma\n• körte"), [{ kind: "p", text: "Bevezető:" }, { kind: "ul", items: ["alma", "körte"] }], "jelöletlen sor után nyílhat lista");
});

test("E7: a „–” (gondolatjel) soha nem lista és nem listajel — a „•” lista utáni gondolatjeles sor bekezdés, a lista megmarad", () => {
  assert.deepEqual(explainParts("• alma\n• körte\n– mondta."), [{ kind: "ul", items: ["alma", "körte"] }, { kind: "p", text: "– mondta." }]);
  assert.deepEqual(explainParts("– Szia!\n• alma\n• körte"), [{ kind: "p", text: "– Szia!" }, { kind: "ul", items: ["alma", "körte"] }]);
});
