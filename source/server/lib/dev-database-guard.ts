/**
 * Előfizetés S1 (docs/specs/2026-12-26-elofizetes-s1-biztonsagi-alap.md): a fejlesztői szerver ne indulhasson távoli (éles) adatbázissal.
 * Indításkor háttérfeladatok törölnek és írnak, ezért egy tévedésből bent maradt éles `DATABASE_URL` valódi adatot módosítana.
 * Az üzenet a kapcsolati címet nem tartalmazza.
 */
const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]", "host.docker.internal", "postgres", "db"]);

function isLocalDatabase(url: string): boolean {
  let parsed: URL;
  try { parsed = new URL(url); } catch { return false; }
  // A pg a ?host= paramétert a cím elé helyezi, ezért az ilyen cím nem számít igazoltan helyinek.
  return LOCAL_HOSTS.has(parsed.hostname.toLowerCase()) && !parsed.searchParams.has("host") && !parsed.searchParams.has("hostaddr");
}

export function assertSafeDevDatabase(env: Readonly<Record<string, string | undefined>>): void {
  if (env.NODE_ENV !== "development") return;
  // Külön megadott fejlesztői adatbázis: lehet távoli is (pl. Neon-ág), de nem lehet ugyanaz, mint az éles.
  if (env.DEV_DATABASE_URL) {
    if (env.DEV_DATABASE_URL.trim() !== env.DATABASE_URL?.trim() || isLocalDatabase(env.DEV_DATABASE_URL)) return;
  } else if (!env.DATABASE_URL || isLocalDatabase(env.DATABASE_URL)) {
    return;
  }
  if (env.ALLOW_REMOTE_DEV_DATABASE === "1") return;
  throw new Error(
    "[DB] A fejlesztői szerver távoli, valószínűleg éles adatbázissal indulna, ezért leállt. Állíts be külön DEV_DATABASE_URL-t a source/.env fájlban " +
    "(pl. egy Neon-ág címét). Tudatos kivétel egyetlen indításra: ALLOW_REMOTE_DEV_DATABASE=1.",
  );
}
