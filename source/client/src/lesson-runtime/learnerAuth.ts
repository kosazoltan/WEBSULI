import { useQuery } from "@tanstack/react-query";
import type { AuthUser } from "../hooks/useAuth";

/**
 * The learner sign-in probe shared by every observer of the `/api/auth/user` key (`useAuth`, the saved practice quiz `PracticeAccess`
 * and the local result card, MOBIL-EREDMENY-UTJA): one query function, 401 = guest (`null`), bounded by a timeout.
 */
export function learnerAuthQuery(enabled = true) {
  return {
    queryKey: ["/api/auth/user"] as const, enabled, retry: false as const,
    queryFn: async (): Promise<AuthUser | null> => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 10000);
      try {
        const response = await fetch("/api/auth/user", { credentials: "include", signal: controller.signal });
        if (response.status === 401) return null;
        if (!response.ok) throw new Error("Az azonosítás nem sikerült.");
        return await response.json();
      } finally {
        clearTimeout(timer);
      }
    },
  };
}

/** Guest = the probe settled with no signed-in learner; `failed` = it errored or timed out (the card offers a retry). */
export function useLearnerAuthState(): { guest: boolean; failed: boolean; retry: () => void } {
  const auth = useQuery(learnerAuthQuery());
  return { guest: auth.isSuccess && !auth.data, failed: auth.isError, retry: () => { void auth.refetch(); } };
}

/** True only once the probe has settled and found no signed-in learner. */
export function useIsGuest(): boolean {
  return useLearnerAuthState().guest;
}
