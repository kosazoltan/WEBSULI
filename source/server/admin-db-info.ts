// P-053-A (docs/specs/2026-12-02-p053-database-info-szamlalas.md): the admin database info only needs two row counts.
// The handler used to load the whole users table (every column) and the full lesson list just to read `.length`.

export const DATABASE_INFO_TABLES = Object.freeze([
  "html_files", "users", "extra_email_addresses", "material_views", "email_subscriptions", "tags", "system_prompts", "email_logs",
] as const);

export interface DatabaseInfoDeps {
  countMaterials: () => Promise<number>;
  countUsers: () => Promise<number>;
  /** Already redacted (protocol + host + database name, no credentials). */
  databaseUrl: string | undefined;
}

export interface DatabaseInfo {
  materials: number;
  users: number;
  tables: string[];
  databaseType: "PostgreSQL";
  databaseUrl: string | undefined;
}

export async function buildDatabaseInfo(deps: DatabaseInfoDeps): Promise<DatabaseInfo> {
  const [materials, users] = await Promise.all([deps.countMaterials(), deps.countUsers()]);
  return {
    materials: Number(materials),
    users: Number(users),
    tables: [...DATABASE_INFO_TABLES],
    databaseType: "PostgreSQL",
    databaseUrl: deps.databaseUrl,
  };
}
