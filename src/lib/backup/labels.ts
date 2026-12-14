// Label database disimpan sebagai komentar database, jadi ikut berpindah saat namanya ditukar.
import type { Client } from "pg";
import { activeName, ident, withClient } from "./pg";

export const DEFAULT_LABEL = "Data utama";
export type DbNote = { label: string; createdAt: string; by: string };

export function parseNote(comment: string | null): DbNote | null {
  try {
    const v: unknown = JSON.parse(comment ?? "");
    const n = v as Partial<DbNote> | null;
    return n && typeof n.label === "string" && typeof n.createdAt === "string" && typeof n.by === "string"
      ? { label: n.label, createdAt: n.createdAt, by: n.by }
      : null;
  } catch {
    return null;
  }
}

export async function writeNote(admin: Client, database: string, note: DbNote) {
  // COMMENT tidak menerima parameter, jadi teksnya di-escape oleh server database sendiri
  const r = await admin.query<{ sql: string }>(
    "SELECT format('COMMENT ON DATABASE %I IS %L', $1::text, $2::text) AS sql",
    [database, JSON.stringify(note)],
  );
  await admin.query(r.rows[0].sql);
}

export async function readNote(database: string): Promise<DbNote | null> {
  const r = await withClient("postgres", (c) =>
    c.query<{ note: string | null }>(
      "SELECT shobj_description(oid, 'pg_database') AS note FROM pg_database WHERE datname = $1",
      [database],
    ),
  );
  return parseNote(r.rows[0]?.note ?? null);
}

export const readLabel = async (database: string): Promise<string> =>
  (await readNote(database))?.label ?? (database === activeName() ? DEFAULT_LABEL : database);

/** Buang database. Namanya selalu salah satu milik aplikasi ini, bukan yang aktif. */
export async function dropDatabase(admin: Client, database: string) {
  if (!isSpare(database)) throw new Error(`Menolak menghapus database ${database}`);
  await admin.query(`DROP DATABASE IF EXISTS ${ident(database)} WITH (FORCE)`);
}

/** Database lain milik aplikasi ini: nama database aktif + _d + cap waktu. Database selain itu tidak pernah disentuh. */
export function isSpare(database: string): boolean {
  const prefix = `${activeName()}_d`;
  return database.startsWith(prefix) && /^\d{17}$/.test(database.slice(prefix.length));
}
