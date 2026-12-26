/** Családi fiók közös szabályai (docs/specs/2026-12-26-elofizetes-s2a-csaladi-fiok.md) — kliens és szerver. */
export const FAMILY_MAX_CHILDREN = 4;

export const FAMILY_CONSENT_KINDS = ["terms", "privacy", "guardian"] as const;
export type FamilyConsentKind = (typeof FAMILY_CONSENT_KINDS)[number];

/**
 * Az elfogadott szövegek változata, a hozzájárulással együtt tároljuk. A jogilag jóváhagyott szöveg kiadásakor ide kerül a dátuma
 * (pl. "2027-02-01"); amíg bármelyik „tervezet”, a családi fiók élesben nem kapcsolható be.
 */
export const FAMILY_CONSENT_VERSIONS: Readonly<Record<FamilyConsentKind, string>> = { terms: "tervezet", privacy: "tervezet", guardian: "tervezet" };

export const isFamilyGrade = (grade: unknown): grade is number => typeof grade === "number" && Number.isInteger(grade) && grade >= 1 && grade <= 12;

/** A becenév összevetése családon belül: kis-/nagybetűtől és szélső szóköztől független. */
export const childNameKey = (name: string): string => name.trim().toLocaleLowerCase("hu");

/**
 * Ami a kész jogi szövegek mellett is hátravan az éles bekapcsolásig. Amíg a lista nem üres, a FAMILY_ACCOUNTS élesben hatástalan.
 * S2d: a párosított gyerek eredménylevele ma névvel együtt az adminokhoz megy — családi gyereknél a szülőhöz kell mennie.
 */
export const FAMILY_LAUNCH_BLOCKERS: readonly string[] = ["S2d: eredménylevél a szülőnek"];

/** A gyerek egyszeri belépőkódja: összetéveszthető jelek (0/O, 1/I/L) nélkül. */
export const PAIR_CODE_ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";
export const PAIR_CODE_LENGTH = 8;
export const PAIR_CODE_TTL_MINUTES = 10;

/** A beírt kód egységes alakja (kisbetű, szóköz és kötőjel is jó); hibás alak → null. */
export function normalizePairCode(input: unknown): string | null {
  if (typeof input !== "string" || input.length > 32) return null;
  const code = input.toUpperCase().replace(/[\s-]/g, "");
  return code.length === PAIR_CODE_LENGTH && [...code].every((c) => PAIR_CODE_ALPHABET.includes(c)) ? code : null;
}

/** Olvasható alak: „ABCD-2345”. */
export const formatPairCode = (code: string): string => `${code.slice(0, 4)}-${code.slice(4)}`;
