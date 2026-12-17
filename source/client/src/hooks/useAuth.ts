import { useQuery } from "@tanstack/react-query";
import { learnerAuthQuery } from "../lesson-runtime/learnerAuth";
import type { User } from "@shared/schema";

export interface AuthUser extends User {
  isAdmin: boolean;
}

export function useAuth() {
  const { data: user, isLoading } = useQuery<AuthUser | null>(learnerAuthQuery());

  return {
    user,
    isLoading,
    isAuthenticated: !!user,
    isAdmin: user?.isAdmin || false,
  };
}
