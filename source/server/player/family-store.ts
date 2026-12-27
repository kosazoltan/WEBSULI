/**
 * Családi fiók (docs/specs/2026-12-26-elofizetes-s2a-csaladi-fiok.md) — adatbázis-műveletek. A tulajdonos mindig a hívó fiókja: más család
 * gyerekére minden művelet ugyanazt adja, mint a nem létezőre. A gyerekszám- és névszabályt a `families` sor zára védi párhuzamos kérésnél.
 */
import { createHmac, randomInt } from "node:crypto";
import type { Pool, PoolClient } from "pg";
import { FAMILY_CONSENT_KINDS, FAMILY_MAX_CHILDREN, PAIR_CODE_ALPHABET, PAIR_CODE_LENGTH, PAIR_CODE_TTL_MINUTES, childNameKey, type FamilyConsentKind } from "@shared/family";
import { deleteOwnMaterialsOf } from "../own-materials/store";
import { playerAuthKey } from "./codes";

export type FamilyChild = { id: string; name: string; grade: number };
export type ChildInput = { name?: string; grade?: number };
export type ChildResult = { ok: true; child: FamilyChild } | { ok: false; code: "NO_FAMILY" | "NOT_FOUND" | "LIMIT" | "NAME_TAKEN" };

export type PairedChild = FamilyChild & { tokenVersion: number };

type Queryable = Pick<PoolClient, "query">;

/** A nyers kód soha nem tárolódik; a kulcs a SESSION_SECRET-ből levezetett (codes.ts). */
const pairCodeHash = (code: string): string => createHmac("sha256", playerAuthKey()).update(`family-pair:${code}`).digest("hex");
const newPairCode = (): string => Array.from({ length: PAIR_CODE_LENGTH }, () => PAIR_CODE_ALPHABET[randomInt(PAIR_CODE_ALPHABET.length)]).join("");

async function childrenOf(client: Queryable, familyId: string): Promise<FamilyChild[]> {
  return (await client.query<FamilyChild>(
    `SELECT l.id, l.name, l.grade FROM family_children c JOIN learners l ON l.id = c.learner_id WHERE c.family_id = $1 ORDER BY c.created_at, l.id`, [familyId],
  )).rows;
}

/** A fiók családjának azonosítója, sorzárral — a család minden módosítása ezen sorosodik. */
async function lockFamily(client: Queryable, ownerId: string): Promise<string | null> {
  return (await client.query<{ id: string }>(`SELECT id FROM families WHERE owner_account_id = $1 FOR UPDATE`, [ownerId])).rows[0]?.id ?? null;
}

/** A saját család gyereke-e; a hívó a család zára alatt van. */
async function ownsChild(client: Queryable, ownerId: string, childId: string): Promise<boolean> {
  const familyId = await lockFamily(client, ownerId);
  return familyId !== null && (await client.query(`SELECT 1 FROM family_children WHERE learner_id = $1 AND family_id = $2`, [childId, familyId])).rows.length === 1;
}

/** S2d: a gyerekek félretett eredményei (név és válaszok) a profillal együtt törlődnek — a táblákban nincs idegen kulcs a tanulóra. */
async function deletePendingResults(client: Queryable, childIds: readonly string[]): Promise<void> {
  if (!childIds.length) return;
  await client.query(`DELETE FROM lesson_result_pending WHERE owner_key = ANY($1::text[]) OR learner->>'learnerId' = ANY($2::text[])`, [childIds.map((id) => `learner:${id}`), childIds]);
  await client.query(`DELETE FROM lesson_result_partial_handoff WHERE payload->>'learnerId' = ANY($1::text[])`, [childIds]);
}

/**
 * A fiók családjának teljes törlése a HÍVÓ tranzakciójában (fióktörlés). A gyerekek előbb: a kapcsoló és a tevékenység a learners sorral
 * megy (CASCADE), utána a család és a hozzájárulásai. A RESTRICT kulcsok miatt a kihagyása hibát ad, nem gazdátlan gyerekprofilt.
 */
export async function deleteFamilyOf(client: Queryable, ownerId: string): Promise<void> {
  const familyId = await lockFamily(client, ownerId);
  if (!familyId) return;
  await deletePendingResults(client, (await childrenOf(client, familyId)).map((c) => c.id));
  await client.query(`DELETE FROM learners WHERE id IN (SELECT learner_id FROM family_children WHERE family_id = $1)`, [familyId]);
  await deleteOwnMaterialsOf(client, familyId); // F8: a kérések, a lapok és a keret a családdal törlődnek (CASCADE)
  await client.query(`DELETE FROM families WHERE id = $1`, [familyId]);
}

/** Adatletöltés: a család, a nyilatkozatok, a gyerekek és a tevékenységük — belső azonosító nélkül. */
export async function exportFamily(client: Queryable, ownerId: string): Promise<Record<string, unknown> | null> {
  const { rows } = await client.query<{ family: Record<string, unknown> }>(`
    SELECT jsonb_build_object(
      'createdAt', f.created_at, 'resultEmails', f.result_emails,
      'ownMaterials', (SELECT coalesce(jsonb_agg(jsonb_build_object('grade', r.grade, 'subject', r.subject, 'topic', r.topic, 'note', r.note, 'status', r.status, 'submittedAt', r.submitted_at, 'closedAt', r.closed_at) ORDER BY r.submitted_at), '[]') FROM own_material_requests r WHERE r.family_id = f.id AND r.status <> 'draft'),
      'consents', (SELECT coalesce(jsonb_agg(jsonb_build_object('kind', s.kind, 'version', s.version, 'acceptedAt', s.accepted_at) ORDER BY s.accepted_at, s.kind), '[]') FROM family_consents s WHERE s.family_id = f.id),
      'children', (SELECT coalesce(jsonb_agg(jsonb_build_object('name', l.name, 'grade', l.grade, 'createdAt', l.created_at, 'activity',
          (SELECT coalesce(jsonb_agg(jsonb_build_object('kind', a.kind, 'percent', a.percent, 'summary', a.summary, 'at', a.created_at) ORDER BY a.created_at), '[]') FROM learner_activity a WHERE a.learner_id = l.id)
        ) ORDER BY c.created_at, l.id), '[]') FROM family_children c JOIN learners l ON l.id = c.learner_id WHERE c.family_id = f.id)
    ) AS family FROM families f WHERE f.owner_account_id = $1`, [ownerId]);
  return rows[0]?.family ?? null;
}

export function createFamilyStore(pool: Pick<Pool, "query" | "connect">) {
  async function transaction<T>(work: (client: PoolClient) => Promise<T>): Promise<T> {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const result = await work(client);
      await client.query("COMMIT");
      return result;
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw error;
    } finally { client.release(); }
  }

  /** A gyerek a család zára alatt; `childId` nélkül új gyerek. */
  const saveChild = (ownerId: string, childId: string | null, input: ChildInput): Promise<ChildResult> => transaction(async (client) => {
    const familyId = await lockFamily(client, ownerId);
    if (!familyId) return { ok: false, code: childId ? "NOT_FOUND" : "NO_FAMILY" };
    const children = await childrenOf(client, familyId);
    const current = children.find((c) => c.id === childId);
    if (childId && !current) return { ok: false, code: "NOT_FOUND" };
    if (!childId && children.length >= FAMILY_MAX_CHILDREN) return { ok: false, code: "LIMIT" };
    const name = input.name ?? current!.name, grade = input.grade ?? current!.grade;
    if (children.some((c) => c.id !== childId && childNameKey(c.name) === childNameKey(name))) return { ok: false, code: "NAME_TAKEN" };
    if (childId) {
      await client.query(`UPDATE learners SET name = $2, grade = $3, updated_at = now() WHERE id = $1`, [childId, name, grade]);
      return { ok: true, child: { id: childId, name, grade } };
    }
    const id = (await client.query<{ id: string }>(`INSERT INTO learners (name, grade, family_managed) VALUES ($1, $2, true) RETURNING id`, [name, grade])).rows[0]!.id;
    await client.query(`INSERT INTO family_children (learner_id, family_id) VALUES ($1, $2)`, [id, familyId]);
    return { ok: true, child: { id, name, grade } };
  });

  return {
    async getFamily(ownerId: string): Promise<{ children: FamilyChild[]; resultEmails: boolean } | null> {
      const row = (await pool.query<{ id: string; result_emails: boolean }>(`SELECT id, result_emails FROM families WHERE owner_account_id = $1`, [ownerId])).rows[0];
      return row ? { children: await childrenOf(pool, row.id), resultEmails: row.result_emails } : null;
    },

    /** S2d: kér-e a szülő levelet a gyerekei eredményeiről. Nincs család → false. */
    async setResultEmails(ownerId: string, on: boolean): Promise<boolean> {
      return (await pool.query(`UPDATE families SET result_emails = $2 WHERE owner_account_id = $1`, [ownerId, on])).rowCount === 1;
    },

    /** Család nyitása a nyilatkozatokkal; ismételve ugyanaz a család marad, az új szövegváltozat elfogadása hozzáadódik. */
    openFamily: (ownerId: string, versions: Readonly<Record<FamilyConsentKind, string>>): Promise<{ children: FamilyChild[] }> => transaction(async (client) => {
      await client.query(`INSERT INTO families (owner_account_id) VALUES ($1) ON CONFLICT (owner_account_id) DO NOTHING`, [ownerId]);
      const familyId = (await lockFamily(client, ownerId))!;
      for (const kind of FAMILY_CONSENT_KINDS) {
        await client.query(`INSERT INTO family_consents (family_id, kind, version) VALUES ($1, $2, $3) ON CONFLICT (family_id, kind, version) DO NOTHING`, [familyId, kind, versions[kind]]);
      }
      return { children: await childrenOf(client, familyId) };
    }),

    addChild: (ownerId: string, child: Required<ChildInput>) => saveChild(ownerId, null, child),
    updateChild: (ownerId: string, childId: string, child: ChildInput) => saveChild(ownerId, childId, child),

    /** Új egyszeri belépőkód (a gyerek előző kódja érvénytelen); a nyers kódot csak a hívó kapja meg. Nem saját gyerek → null. */
    createPairCode: (ownerId: string, childId: string): Promise<{ code: string; expiresAt: Date } | null> => transaction(async (client) => {
      if (!await ownsChild(client, ownerId, childId)) return null;
      const code = newPairCode();
      const { rows } = await client.query<{ expires_at: Date }>(
        `INSERT INTO family_pair_codes (learner_id, code_hash, expires_at) VALUES ($1, $2, now() + make_interval(mins => $3))
         ON CONFLICT (learner_id) DO UPDATE SET code_hash = EXCLUDED.code_hash, expires_at = EXCLUDED.expires_at RETURNING expires_at`,
        [childId, pairCodeHash(code), PAIR_CODE_TTL_MINUTES],
      );
      return { code, expiresAt: rows[0]!.expires_at };
    }),

    /** Beváltás egyetlen utasításban: a törlés miatt párhuzamos kérésnél is csak egyszer sikerül. Tiltott szülő kódja nem váltható be. */
    async redeemPairCode(code: string): Promise<PairedChild | null> {
      const { rows } = await pool.query<PairedChild>(
        `WITH used AS (DELETE FROM family_pair_codes WHERE code_hash = $1 RETURNING learner_id, expires_at)
         SELECT l.id, l.name, l.grade, l.token_version AS "tokenVersion" FROM used
           JOIN learners l ON l.id = used.learner_id JOIN family_children c ON c.learner_id = l.id
           JOIN families f ON f.id = c.family_id JOIN player_accounts p ON p.id = f.owner_account_id
          WHERE used.expires_at > now() AND p.banned_at IS NULL`,
        [pairCodeHash(code)],
      );
      return rows[0] ?? null;
    },

    /** A gyerek minden eszközének kiléptetése (token-verzió) és a függő kód törlése. */
    signOutChild: (ownerId: string, childId: string): Promise<boolean> => transaction(async (client) => {
      if (!await ownsChild(client, ownerId, childId)) return false;
      await client.query(`UPDATE learners SET token_version = token_version + 1, updated_at = now() WHERE id = $1`, [childId]);
      await client.query(`UPDATE player_accounts SET linked_learner_id = NULL WHERE linked_learner_id = $1`, [childId]);
      await client.query(`DELETE FROM family_pair_codes WHERE learner_id = $1`, [childId]);
      return true;
    }),

    /** A gyerekprofil és minden hozzá kötött adat végleges törlése. */
    removeChild: (ownerId: string, childId: string): Promise<boolean> => transaction(async (client) => {
      const familyId = await lockFamily(client, ownerId);
      if (!familyId) return false;
      const owned = (await childrenOf(client, familyId)).some((c) => c.id === childId);
      if (owned) await deletePendingResults(client, [childId]);
      const { rowCount } = await client.query(`DELETE FROM learners WHERE id = (SELECT learner_id FROM family_children WHERE learner_id = $1 AND family_id = $2)`, [childId, familyId]);
      return rowCount === 1;
    }),
  };
}
export type FamilyStore = ReturnType<typeof createFamilyStore>;
