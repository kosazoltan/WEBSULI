/** Családi fiók a kliensen (docs/specs/2026-12-26-elofizetes-s2b-szuloi-oldal.md). Kikapcsolt funkciónál a szerver 404-et ad. */
import { useQuery } from "@tanstack/react-query";
import { FAMILY_CONSENT_KINDS, FAMILY_MAX_CHILDREN } from "@shared/family";
import { FAMILY_KEY, playerWrite, type WriteResult } from "@/hooks/usePlayer";

export type FamilyChild = { id: string; name: string; grade: number };
export type FamilyView = { family: { children: FamilyChild[]; resultEmails: boolean } | null; maxChildren: number; consentVersions: Record<string, string> };
export type FamilyState = { state: "off" } | { state: "signed-out" } | { state: "banned" } | ({ state: "ready" } & FamilyView);

/** A kulcs a fiók azonosítóját is tartalmazza: fiókváltáskor soha nem jelenhet meg az előző család adata. */
export const familyKey = (playerId: string | null) => [FAMILY_KEY, playerId ?? "vendeg"] as const;

export function useFamily(playerId: string | null, enabled: boolean) {
  return useQuery<FamilyState>({
    queryKey: familyKey(playerId),
    queryFn: async () => {
      const res = await fetch(FAMILY_KEY, { credentials: "include", headers: { accept: "application/json" } });
      if (res.status === 404) return { state: "off" };
      if (res.status === 401) return { state: "signed-out" };
      if (res.status === 403) return { state: "banned" };
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return { state: "ready", ...((await res.json()) as FamilyView) };
    },
    enabled,
    retry: false,
  });
}

const MESSAGES: Record<string, string> = {
  NAME_TAKEN: "Ilyen becenevű gyerek már van a családban. Válassz másikat!",
  LIMIT: `Egy családban legfeljebb ${FAMILY_MAX_CHILDREN} gyerekprofil lehet.`,
  BAD_GRADE: "Válassz évfolyamot 1. és 12. osztály között!",
  NOT_FOUND: "Ez a gyerekprofil már nem létezik. Frissítsd az oldalt!",
  NO_FAMILY: "Előbb nyisd meg a családi fiókot!",
  CODE_INVALID: "Ez a kód nem jó, vagy már lejárt. Kérj újat a szülődtől!",
};

/** null: sikerült; különben a megjeleníthető magyar hibaüzenet. */
function problem({ status, data }: WriteResult): string | null {
  if (status === 200 || status === 201) return null;
  if (Array.isArray(data?.messages) && data.messages.length) return data.messages.join(" ");
  const known = MESSAGES[String(data?.code)];
  if (known) return known;
  if (status === 0) return "Nem sikerült elérni a szervert. Nézd meg, van-e internet, és próbáld újra!";
  if (status === 401) return "Lejárt a belépésed. Lépj be újra!";
  if (status === 429) return "Túl sok kérés. Próbáld újra egy kicsit később!";
  return "Valami elromlott. Próbáld újra egy kicsit később!";
}

export const openFamily = async () => problem(await playerWrite(FAMILY_KEY, Object.fromEntries(FAMILY_CONSENT_KINDS.map((kind) => [kind, true]))));

/** `id` nélkül új gyerekprofil. */
export const saveChild = async (id: string | null, child: { name: string; grade: number }) =>
  problem(await (id ? playerWrite(`${FAMILY_KEY}/children/${encodeURIComponent(id)}`, child, {}, "PATCH") : playerWrite(`${FAMILY_KEY}/children`, child)));

/** S2d: eredménylevél a szülőnek. */
export const setResultEmails = async (on: boolean) => problem(await playerWrite(FAMILY_KEY, { resultEmails: on }, {}, "PATCH"));

export const removeChild = async (id: string) => problem(await playerWrite(`${FAMILY_KEY}/children/${encodeURIComponent(id)}`, { confirm: true }, {}, "DELETE"));

const childUrl = (id: string, action: "code" | "sign-out") => `${FAMILY_KEY}/children/${encodeURIComponent(id)}/${action}`;

/** S2c: a gyerek egyszeri belépőkódja. */
export async function createChildCode(id: string): Promise<{ code: string } | { problem: string }> {
  const result = await playerWrite(childUrl(id, "code"), {});
  return typeof result.data?.code === "string" && result.status === 201 ? { code: result.data.code } : { problem: problem(result) ?? "Valami elromlott." };
}

export const signOutChild = async (id: string) => problem(await playerWrite(childUrl(id, "sign-out"), {}));

/** S2c: a gyerek eszköze beváltja a kódot; a kapott token a tanulói profil tokenje. */
export async function pairChildDevice(code: string): Promise<{ token: string; name: string } | { problem: string }> {
  const result = await playerWrite("/api/learner/pair", { code });
  const { token, name } = result.data ?? {};
  return result.status === 200 && typeof token === "string" && typeof name === "string" ? { token, name } : { problem: problem(result) ?? "Valami elromlott." };
}
