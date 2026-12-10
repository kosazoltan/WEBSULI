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
 * gyártás megállna. Az S3b-4 (P-028) a `STUDIO_SOURCE_COVERAGE_GATE` kapcsolót adta hozzá; az alapérték mért ok miatt `report` marad.
 */
/**
 * SK4: a kiadás előtti kapu (`release`) `enforce` — bukásnál nincs közzététel (élő mérés 2026-11-28: a 2026-11-20 óta gyártott
 * 18 leckéből 1 bukna, „a forrás szerint” szövegrész miatt). A hangmeglét (`ttsPresence`) `report`, amíg a szerveren futó
 * hanggyártás (S8c) nincs engedélyezve — a váltás egysoros, teszttel.
 * SK2b: a változatossági kapu (`variety`) `report` (élő mérés 2026-11-28: 125 kiosztott fejezetből 1 tér el); `enforce` az S10 után.
 */
export const GATE_MODES: Record<GateName, GateMode> = { sourceCoverage: "report", release: "enforce", ttsPresence: "report", variety: "report" };

/**
 * P-028 S3b-4 (docs/specs/2026-12-02-p028-s3b4-fedettseg-kapcsolo.md): the source-coverage gate mode can be switched by env
 * (`off` / `report` / `enforce`) without a code change. Default stays `report` — measured 2026-12-02 (gate-baseline.mts, live DB):
 * 1 of 15 inventory lessons passes; enabling `enforce` is an owner decision.
 */
export const SOURCE_COVERAGE_GATE_ENV = "STUDIO_SOURCE_COVERAGE_GATE";
const GATE_MODE_ENV: Partial<Record<GateName, string>> = { sourceCoverage: SOURCE_COVERAGE_GATE_ENV };
const validMode = (value: string | undefined): GateMode | undefined => {
  const v = value?.trim().toLowerCase();
  return v && (GATE_MODE_VALUES as readonly string[]).includes(v) ? (v as GateMode) : undefined;
};

/**
 * A kapu érvényes üzemmódja. Sorrend: `overrides` (a futás saját felülírása: teszt, mérőharness) > a kapu környezeti kapcsolója
 * (csak a `sourceCoverage`-nek van) > `GATE_MODES`. Érvénytelen érték a következő forrásra lép.
 */
export function gateMode(name: GateName, overrides?: Partial<Record<GateName, GateMode>>, env: NodeJS.ProcessEnv = process.env): GateMode {
  const override = overrides?.[name];
  if (override && (GATE_MODE_VALUES as readonly string[]).includes(override)) return override;
  const envName = GATE_MODE_ENV[name];
  return (envName ? validMode(env[envName]) : undefined) ?? GATE_MODES[name];
}
