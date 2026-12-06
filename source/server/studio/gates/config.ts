/**
 * A gyártási kapuk üzemmódja (docs/specs/2026-11-18-tananyag-gyartas-minoseg.md, SK szelet), EGY helyen:
 *  - `off`     — a kapu nem fut;
 *  - `report`  — mér és ment (telemetria, napló), de a gyártást NEM állítja meg;
 *  - `enforce` — bukásnál a kapu saját, véges következménye fut (legfeljebb egy célzott pótló forduló, utána megállás).
 */
export const GATE_MODE_VALUES = ["off", "report", "enforce"] as const;
export type GateMode = (typeof GATE_MODE_VALUES)[number];
export type GateName = "sourceCoverage" | "release" | "ttsPresence" | "variety";

/**
 * A `sourceCoverage` (SK1) `report` módban érkezik: a megjelenítők (S2) és az ábrakészítő bekötése (S3) nélkül minden forrásábrás
 * gyártás megállna. `enforce`-ra az S3b utolsó lépése kapcsolja, teszttel.
 */
/**
 * SK4: a kiadás előtti kapu (`release`) `enforce` — bukásnál nincs közzététel (élő mérés 2026-11-28: a 2026-11-20 óta gyártott
 * 18 leckéből 1 bukna, „a forrás szerint” szövegrész miatt). A hangmeglét (`ttsPresence`) `report`, amíg a szerveren futó
 * hanggyártás (S8c) nincs engedélyezve — a váltás egysoros, teszttel.
 * SK2b: a változatossági kapu (`variety`) `report` volt (élő mérés 2026-11-28: 125 kiosztott fejezetből 1 tér el).
 * P-030-SK2-ENFORCE (tulajdonosi döntés 2026-12-02; kapu-alapvonal #807: 22/23 kiadott lecke átmegy; 2026-12-06 feltétele „téves jelzés
 * < 5%”, 0 USD mérés: 1/34 kiosztott mintás futás jelez, az is téves = 2,94%): `enforce` — a szerzői állomás
 * javítóköre a kiosztott minta eltérését javíttatja, a közzététel előtti mérés bukásánál nincs közzététel.
 */
export const GATE_MODES: Record<GateName, GateMode> = { sourceCoverage: "report", release: "enforce", ttsPresence: "report", variety: "enforce" };

/** A kapu érvényes üzemmódja; `overrides`: a futás saját felülírása (teszt, mérőharness) — érvénytelen érték esetén az alapérték marad. */
export function gateMode(name: GateName, overrides?: Partial<Record<GateName, GateMode>>): GateMode {
  const override = overrides?.[name];
  return override && (GATE_MODE_VALUES as readonly string[]).includes(override) ? override : GATE_MODES[name];
}
