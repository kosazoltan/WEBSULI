import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { forbiddenTextHits, scrubSourceReferences } from "../server/studio/gates/release-gate";

/* docs/specs/2026-12-10-kiadas-forrasutalas.md (KIADAS-FORRASUTALAS): a forrásra utaló fordulat kitisztul, a gyártás nem áll meg. */

const lesson = {
  title: "A baromfiudvar lakói",
  misconceptions: [
    { text: "Minden madár tud repülni — a forrás szerint csak többségük; a házi tyúk nagyon gyengén repül." },
    { text: "monda eredetmonda – a forrás szerint a települések nevének eredetét magyarázza." },
  ],
  sections: [{
    blocks: [
      { kind: "text", id: "b1", text: "A forrás szerint a kacsa jól úszik. Igaz. A forrás szerint, a lúd is." },
      { kind: "text", text: "Ez a feltöltött anyagban is szerepel, lásd (https://example.org/baromfi.pdf) és https://example.org/x." },
      { kind: "text", sourceUrl: "https://example.org/forras", text: "A tyúk tojást rak." },
      { kind: "text", text: "A PDF második oldalán." },
    ],
  }],
};

test("R1: a mért fordulatok kitisztulnak, a mondat többi része marad", () => {
  const { lesson: out, count } = scrubSourceReferences(lesson);
  const o = out as typeof lesson;
  assert.equal(o.misconceptions[0].text, "Minden madár tud repülni csak többségük; a házi tyúk nagyon gyengén repül.");
  assert.equal(o.misconceptions[1].text, "monda eredetmonda a települések nevének eredetét magyarázza.");
  assert.equal(o.sections[0].blocks[0].text, "A kacsa jól úszik. Igaz. A lúd is.");
  assert.equal(o.sections[0].blocks[1].text, "Ez a tananyagban is szerepel, lásd és.");
  assert.equal(count, 4);
  assert.equal(o.sections[0].blocks[2].sourceUrl, "https://example.org/forras");
  assert.equal(o.sections[0].blocks[0].id, "b1");
  assert.equal(lesson.misconceptions[0].text.includes("a forrás szerint"), true, "a bemenet nem módosul");
});

test("R3: a tisztított lecke a kapun source-file / raw-url hiba nélkül megy át — a „PDF” marad hiba", () => {
  const { lesson: out } = scrubSourceReferences(lesson);
  const hits = forbiddenTextHits(out);
  assert.deepEqual(hits.map((h) => `${h.pattern} :: ${h.path}`), ["source-file :: lesson.sections[0].blocks[3].text"]);
});

test("R1: változatlan leckénél 0 módosítás és ugyanaz a tartalom", () => {
  const clean = { title: "Tyúk", sections: [{ blocks: [{ kind: "text", text: "A tyúk tojást rak." }] }] };
  const r = scrubSourceReferences(clean);
  assert.equal(r.count, 0);
  assert.deepEqual(r.lesson, clean);
});

test("R2: az egyfutásos gyártás a kiadási kapu előtt tisztít, és jelzi", () => {
  const engine = readFileSync(new URL("../server/studio/single-run/engine.ts", import.meta.url), "utf8");
  const scrub = engine.indexOf("scrubSourceReferences(publishable)");
  assert.ok(scrub > 0);
  assert.ok(scrub < engine.indexOf("const releaseMode = gateMode(\"release\""));
  assert.ok(scrub < engine.indexOf("await store.upsertLesson(null, mapId, withVarietyMarker(publishable"));
  assert.match(engine, /Forrásra utaló fordulat kitisztítva/);
});

test("Review #875: szóhatár, félkövér URL, idézet, üres mező, toldalék, gondolatjel", () => {
  const one = (text: string) => (scrubSourceReferences({ t: [{ text }] }).lesson as { t: { text: string }[] }).t[0].text;
  assert.equal(one("A forrás szerinti adatok fontosak."), "A forrás szerinti adatok fontosak.");
  assert.equal(one("Nézd meg: **https://example.org/x**."), "Nézd meg:.".replace(":.", ":."));
  assert.equal(one("A vers: „a forrás szerint fut a patak” — ez szép."), "A vers: „a forrás szerint fut a patak” — ez szép.");
  assert.equal(one("a forrás szerint"), "a forrás szerint");
  assert.equal(one("Olvasd el a feltöltött fájlt!"), "Olvasd el a tananyagot!");
  assert.equal(one("Dolgozz a feltöltött forrással."), "Dolgozz a tananyaggal.");
  assert.equal(one("A feltöltött anyagban van."), "A tananyagban van.");
  assert.equal(one("Ez, a forrás szerint — fontos."), "Ez fontos.");
});
