import { randomBytes } from "node:crypto";
import bcrypt from "bcryptjs";

/** The cost of the stored admin password hashes (`create-admin.ts`: `genSalt(10)`). */
export const PASSWORD_HASH_ROUNDS = 10;

/**
 * A hash of a random, never-used password with the same cost. Review #780 (spec: "induláskor egyszer"): computed once at
 * module load — i.e. at server start, before any request — so the first missing-hash login does not pay an extra
 * `hashSync` (timing difference + event-loop block) that the stored-hash path never pays.
 */
export const DUMMY_PASSWORD_HASH: string = bcrypt.hashSync(randomBytes(24).toString("hex"), PASSWORD_HASH_ROUNDS);

type Compare = (password: string, hash: string) => Promise<boolean>;

/**
 * SEC-07 (docs/specs/2026-12-02-sec-07-belepes-idozites.md): constant-work password check. Without a stored hash (unknown
 * e-mail, Google-only account) the same-cost bcrypt compare still runs against a dummy hash and the result is `false` — the
 * response time no longer reveals which addresses have a password account.
 */
export async function verifyPassword(password: string, storedHash: string | null | undefined, compare: Compare = bcrypt.compare): Promise<boolean> {
  if (!storedHash) {
    await compare(password, DUMMY_PASSWORD_HASH);
    return false;
  }
  return compare(password, storedHash);
}
