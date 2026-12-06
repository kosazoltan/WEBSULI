import { useQuery } from "@tanstack/react-query";

/**
 * The learner sign-in probe shared by the saved practice quiz (`PracticeAccess`) and the local result card (MOBIL-EREDMENY-UTJA):
 * one query function for the `/api/auth/user` key, 401 = guest (`null`).
 */
export function learnerAuthQuery(enabled = true) {
  return {
    queryKey: ["/api/auth/user"] as const, enabled, retry: false as const,
    queryFn: async (): Promise<{ id: string } | null> => {
      const response = await fetch("/api/auth/user", { credentials: "include" });
      if (response.status === 401) return null;
      if (!response.ok) throw new Error("Az azonosítás nem sikerült.");
      return response.json();
    },
  };
}

/** True only once the probe has settled and found no signed-in learner. */
export function useIsGuest(): boolean {
  const auth = useQuery(learnerAuthQuery());
  return auth.isSuccess && !auth.data;
}
