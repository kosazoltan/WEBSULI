/**
 * K5c (mérve 2026-12-01): a Neon pooler (`…-pooler.<régió>…`, tranzakció-módú pgbouncer) mögött a munkamenet-szintű advisory-zár
 * és a feloldása különböző szerver-folyamatra kerülhet — a zár egy megosztott háttér-folyamaton ragad. A kisfilm-zár ezért a
 * közvetlen (pooler nélküli) címen fut; nem pooleres címet változatlanul hagy.
 */
export function clipLockUrl(url: string): string {
  try {
    const u = new URL(url);
    if (!u.hostname.includes("-pooler.")) return url;
    u.hostname = u.hostname.replace("-pooler.", ".");
    return u.toString();
  } catch {
    return url;
  }
}
