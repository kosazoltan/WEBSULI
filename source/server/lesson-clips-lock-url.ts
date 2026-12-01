/**
 * K5c (mérve 2026-12-01): a Neon pooler (`…-pooler.<régió>…`, tranzakció-módú pgbouncer) mögött a munkamenet-szintű advisory-zár
 * és a feloldása különböző szerver-folyamatra kerülhet — a zár egy megosztott háttér-folyamaton ragad. A kisfilm-zár ezért a
 * közvetlen (pooler nélküli) címen fut; nem pooleres címet változatlanul hagy.
 */
export function clipLockUrl(url: string): string {
  try {
    const u = new URL(url);
    // K5c review T3: csak Neon pooler URL-t írunk át (…-pooler.<régió>.aws.neon.tech)
    if (!u.hostname.endsWith(".neon.tech") || !u.hostname.includes("-pooler.")) return url;
    u.hostname = u.hostname.replace("-pooler.", ".");
    // K5c review T4: host/hostaddr query paraméter felülírná az authority hostot → töröljük
    u.searchParams.delete("host");
    u.searchParams.delete("hostaddr");
    return u.toString();
  } catch {
    return url;
  }
}
