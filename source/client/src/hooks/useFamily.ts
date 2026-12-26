/** Családi fiók a kliensen (docs/specs/2026-12-26-elofizetes-s2b-szuloi-oldal.md). Kikapcsolt funkciónál a szerver 404-et ad. */
import { useQuery } from "@tanstack/react-query";
import { FAMILY_CONSENT_KINDS, FAMILY_MAX_CHILDREN } from "@shared/family";
import { FAMILY_KEY, playerWrite, type WriteResult } from "@/hooks/usePlayer";

export type FamilyChild = { id: string; name: string; grade: number };
export type FamilyView = { family: { children: FamilyChild[] } | null; maxChildren: number; consentVersions: Record<string, string> };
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

export const removeChild = async (id: string) => problem(await playerWrite(`${FAMILY_KEY}/children/${encodeURIComponent(id)}`, { confirm: true }, {}, "DELETE"));
