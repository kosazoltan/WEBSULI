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
