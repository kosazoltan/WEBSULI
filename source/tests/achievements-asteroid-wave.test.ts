import assert from "node:assert/strict";
import test from "node:test";

import { BOSS_WAVE, WAVE_COUNT } from "../client/src/lib/spaceAsteroid/physics";

/**
 * G-15a-1 (terv `docs/specs/2026-12-02-g15a-aszteroida-jelvenyszoveg.md`): a pálya 8 hullám + főellenfél, ezért a `wave_10`
 * jelvény szövege a valódi célt mondja (a főellenfél legyőzése), nem egy nem létező 10. hullámot. A feltétel változatlan.
 */
function installStorage(): void {
  const data = new Map<string, string>();
  const storage = {
    getItem: (k: string) => (data.has(k) ? data.get(k)! : null),
    setItem: (k: string, v: string) => void data.set(k, String(v)),
    removeItem: (k: string) => void data.delete(k),
  };
  (globalThis as unknown as { window: unknown }).window = { localStorage: storage, dispatchEvent: () => true };
  (globalThis as unknown as { CustomEvent: unknown }).CustomEvent = class { constructor(public type: string) {} };
}

const run = { game: "space-asteroid-quiz", xpGained: 10, correctAnswers: 2, wrongAnswers: 1, maxStreak: 2 } as const;

test("R1: a „Hullám 10” jelvény a főellenfél legyőzését ígéri, nem nem létező 10. hullámot", async () => {
  const { ACHIEVEMENT_BY_ID } = await import("../client/src/lib/achievements");
  const a = ACHIEVEMENT_BY_ID["wave_10"]!;
  assert.ok(BOSS_WAVE < 10, "a pályán nincs 10. hullám (8 + főellenfél)");
  assert.doesNotMatch(`${a.title} ${a.description}`, /10\.? ?hullám|hullám 10/i, `${a.title} — ${a.description}`);
  assert.match(a.description, /főellenf/i);
  assert.match(a.description, new RegExp(`${WAVE_COUNT}\\. hullám`), "a leírás megmondja, mikor jön a főellenfél");
});

test("R2/R3: a győzelem (főellenfél legyőzve) feloldja, a vereség a főellenfélnél nem; az 5. hullám jelvénye változatlan", async () => {
  installStorage();
  const { recordRun, ACHIEVEMENT_BY_ID } = await import("../client/src/lib/achievements");
  assert.equal(ACHIEVEMENT_BY_ID["wave_5"]!.description, "Érj el az 5. hullámig.");
  const lost = recordRun({ ...run, highestWave: BOSS_WAVE }).map((x) => x.id);
  assert.ok(lost.includes("wave_5"));
  assert.ok(!lost.includes("wave_10"), "vereség a főellenfélnél: nincs jelvény");
  // A lap a győzelemnél `WAVE_COUNT + 2`-t ad (space-asteroid-wiring-guard őrzi).
  const won = recordRun({ ...run, highestWave: WAVE_COUNT + 2 }).map((x) => x.id);
  assert.ok(won.includes("wave_10"), "a főellenfél legyőzése feloldja");
});
