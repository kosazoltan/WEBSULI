// P-054 J5 (docs/specs/2026-12-02-or-j5-borito-tartos-szamlalo.md): durable cover-retry counter — synthetic contract test.
import { test } from "node:test";
import assert from "node:assert/strict";
import { DESIGN_ASSET_CATALOG } from "../shared/design-asset-catalog";
import { lessonCoverId } from "../shared/lesson-cover-key";
import { MAX_COVER_FAILURES, runCoverRound, type CoverDeps, type CoverStore, type LessonLite } from "../server/lesson-covers";

const TITLE = "Mátyás király udvara és a reneszánsz Buda";
const lesson: LessonLite = { id: "a", htmlFileId: "f-a", subject: "Történelem", classroom: 6, title: TITLE, picture: "hero-studio" };
const coverId = lessonCoverId({ subject: "Történelem", title: TITLE }, "studio");

function store(durable: boolean) {
  const ids = new Set(DESIGN_ASSET_CATALOG.map(a => a.id));
  const failures = new Map<string, number>();
  const inserted: string[] = [];
  const s: CoverStore = {
    lessons: async () => [lesson],
    lessonJson: async () => ({ title: TITLE, subject: "Történelem", classroom: 6, sections: [{ heading: "Buda", blocks: [{ kind: "explain", text: "Mátyás udvara…" }] }] }),
    storedIds: async () => new Set(ids),
    insertCover: async row => { ids.add(row.id); inserted.push(row.id); },
    link: async () => true,
    insertedToday: async () => 0,
    exclusive: async work => work(),
    ...(durable ? {
      failureCounts: async () => new Map(failures),
      recordFailure: async (id: string) => { const n = (failures.get(id) ?? 0) + 1; failures.set(id, n); return n; },
      clearFailure: async (id: string) => { failures.delete(id); },
    } : {}),
  };
  return { s, failures, inserted };
}
const TEXTY = JSON.stringify({ text: true, unsafe: false, matches: true, note: "felirat" });
const PASS = JSON.stringify({ text: false, unsafe: false, matches: true, note: "ok" });
function deps(qa: () => string) {
  const calls = { image: 0 };
  const d: CoverDeps = {
    chat: async system => system.includes("You check") ? qa() : JSON.stringify({ scene: "A Renaissance royal palace courtyard on a hill above the Danube, a marble fountain, arcades, people far away.", alt: "Reneszánsz palota udvara" }),
    image: async () => { calls.image++; return { bytes: Buffer.from([0xff, 0xd8, 0xff]), mime: "image/jpeg" }; },
  };
  return { d, calls };
}
const fresh = () => ({ day: "", images: 0, failed: new Set<string>() });
const day = (n: number) => new Date(Date.UTC(2026, 11, n, 10));

test("a 3. tartós bukás után a kulcs új napon és újraindítás után sem kap fizetős képhívást", async () => {
  assert.equal(MAX_COVER_FAILURES, 3);
  const m = store(true);
  const f = deps(() => TEXTY);
  for (let i = 1; i <= 3; i++) await runCoverRound(m.s, f.d, 5, fresh(), day(i), () => {});
  assert.equal(m.failures.get(coverId), 3);
  assert.equal(f.calls.image, 6, "3 nap × 2 kép");
  await runCoverRound(m.s, f.d, 5, fresh(), day(4), () => {});
  assert.equal(f.calls.image, 6, "a 4. napon (új WorkerState = újraindítás) nincs képhívás");
  assert.equal(m.failures.get(coverId), 3);
});

test("2 bukás után még próbál; a siker törli a számlálót", async () => {
  const m = store(true);
  let ok = false;
  const f = deps(() => (ok ? PASS : TEXTY));
  await runCoverRound(m.s, f.d, 5, fresh(), day(1), () => {});
  await runCoverRound(m.s, f.d, 5, fresh(), day(2), () => {});
  assert.equal(m.failures.get(coverId), 2);
  ok = true;
  await runCoverRound(m.s, f.d, 5, fresh(), day(3), () => {});
  assert.deepEqual(m.inserted, [coverId]);
  assert.equal(m.failures.has(coverId), false);
});

test("tartós műveletek nélküli (régi alakú) tároló: a régi viselkedés — új napon újra próbál", async () => {
  const m = store(false);
  const f = deps(() => TEXTY);
  for (let i = 1; i <= 4; i++) await runCoverRound(m.s, f.d, 5, fresh(), day(i), () => {});
  assert.equal(f.calls.image, 8);
});

test("#795 review: kézi visszaállítás (a tartós sor törlése) a futó worker memóriabeli tiltását is feloldja — a következő söprés próbál", async () => {
  const m = store(true);
  const f = deps(() => TEXTY);
  const state = fresh();
  for (let i = 0; i < 3; i++) { state.failed.clear(); await runCoverRound(m.s, f.d, 5, state, day(1), () => {}); }
  assert.equal(m.failures.get(coverId), 3);
  assert.ok(state.failed.has(coverId));
  const before = f.calls.image;
  await runCoverRound(m.s, f.d, 5, state, day(1), () => {});
  assert.equal(f.calls.image, before, "3 bukás után ugyanazon a napon sincs képhívás");
  m.failures.delete(coverId); // documented manual reset
  await runCoverRound(m.s, f.d, 5, state, day(1), () => {});
  assert.equal(f.calls.image, before + 2, "a kézi visszaállítás után a következő söprés újra próbál (nem vár UTC-napváltásra / újraindításra)");
});

test("#795 review: a bukás a kísérlet lezárásakor tartósan rögzül — a söprés végi storedIds()/link() hibája nem nyeli el", async () => {
  for (const broken of ["storedIds", "link"] as const) {
    const m = store(true);
    const f = deps(() => TEXTY);
    let storedCalls = 0;
    const origStored = m.s.storedIds;
    // A second lesson whose cover already exists, so the end-of-sweep linking really runs (and throws).
    const other: LessonLite = { id: "c", htmlFileId: "f-c", subject: "Történelem", classroom: 6, title: "A honfoglalás kora", picture: "hero-studio" };
    const otherId = lessonCoverId({ subject: other.subject, title: other.title }, "studio");
    let linkCalls = 0;
    const s: CoverStore = {
      ...m.s,
      storedIds: async () => { storedCalls++; if (broken === "storedIds" && storedCalls > 1) throw new Error("db down"); return new Set([...(await origStored()), otherId]); },
      link: async () => { linkCalls++; if (broken === "link") throw new Error("db down"); return true; },
      lessons: async () => [lesson, other],
    };
    await runCoverRound(s, f.d, 5, fresh(), day(1), () => {}).catch(() => undefined);
    assert.equal(m.failures.get(coverId), 1, `${broken}: a bukás rögzült`);
    if (broken === "link") assert.ok(linkCalls > 0, "a link() tényleg lefutott");
  }
});

test("#795 review: ugyanazon a napon (azonos WorkerState) egy bukás után a kulcs kimarad, amíg a tartós sora megvan", async () => {
  const m = store(true);
  const f = deps(() => TEXTY);
  const state = fresh();
  await runCoverRound(m.s, f.d, 5, state, day(1), () => {});
  await runCoverRound(m.s, f.d, 5, state, day(1), () => {});
  assert.equal(f.calls.image, 2);
  assert.equal(m.failures.get(coverId), 1);
});

test("#795 review 2: ha a tartós rögzítés elbukik, a hiányzó sor NEM számít kézi visszaállításnak — a napi tiltás marad", async () => {
  const m = store(true);
  const f = deps(() => TEXTY);
  const s: CoverStore = { ...m.s, recordFailure: async () => { throw new Error("db write failed"); } };
  const state = fresh();
  await runCoverRound(s, f.d, 5, state, day(1), () => {});
  const after1 = f.calls.image;
  await runCoverRound(s, f.d, 5, state, day(1), () => {});
  await runCoverRound(s, f.d, 5, state, day(1), () => {});
  assert.equal(f.calls.image, after1, "rögzítetlen bukás után ugyanazon a napon nincs újabb fizetős képhívás");
  assert.ok(state.failed.has(coverId));
});
