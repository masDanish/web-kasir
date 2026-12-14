// Menyiapkan database lain dan menukarnya menjadi database aktif. Database lama tidak dihapus, hanya berganti nama.
import { existsSync, readdirSync } from "node:fs";
import path from "node:path";
import type { Client } from "pg";
import { stamp } from "./backup";
import { DEFAULT_LABEL, dropDatabase, isSpare, readLabel, readNote, writeNote, type DbNote } from "./labels";
import { activeName, appliedMigrations, BackupError, databaseUrl, ident, run, withClient } from "./pg";

/** Buat database kosong dengan urutan huruf yang sama dengan database aktif. */
export async function createSpare(admin: Client): Promise<string> {
  const name = `${activeName()}_d${stamp()}`;
  const r = await admin.query<{ enc: string; collate: string; ctype: string; provider: string }>(
    `SELECT pg_encoding_to_char(encoding) AS enc, datcollate AS collate, datctype AS ctype, datlocprovider AS provider
     FROM pg_database WHERE datname = $1`,
    [activeName()],
  );
  const { enc, collate, ctype, provider } = r.rows[0];
  const text = (s: string) => `'${s.replace(/'/g, "''")}'`;
  // penyedia selain libc memakai bawaan server
  const locale = provider === "c" ? ` LC_COLLATE ${text(collate)} LC_CTYPE ${text(ctype)}` : "";
  await admin.query(`CREATE DATABASE ${ident(name)} TEMPLATE template0 ENCODING ${text(enc)}${locale}`);
  return name;
}

/** Jalankan pengisian database baru. Bila gagal, databasenya dibuang. */
export async function buildSpare(admin: Client, fill: (name: string) => Promise<DbNote>): Promise<string> {
  const name = await createSpare(admin);
  try {
    await writeNote(admin, name, await fill(name));
    return name;
  } catch (e) {
    await dropDatabase(admin, name).catch((x) => console.error("Sisa database tidak terhapus:", name, x));
    throw e;
  }
}

/** Label tidak boleh kembar, karena diketik ulang sebagai konfirmasi. */
export async function freeLabel(admin: Client, wanted: string): Promise<string> {
  const rows = await admin.query<{ name: string }>("SELECT datname AS name FROM pg_database");
  const used = new Set<string>();
  for (const { name } of rows.rows)
    if (name === activeName() || isSpare(name)) used.add((await readLabel(name)).toLowerCase());
  let label = wanted;
  for (let i = 2; used.has(label.toLowerCase()); i++) label = `${wanted} (${i})`;
  return label;
}

function knownMigrations(): string[] {
  const dir = path.resolve(/*turbopackIgnore: true*/ "prisma/migrations");
  if (!existsSync(dir)) throw new BackupError("Folder prisma/migrations tidak ada di server.");
  return readdirSync(dir, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name);
}

/** Data dari versi aplikasi yang lebih baru tidak bisa dipakai versi ini. */
export function checkMigrations(applied: string[]) {
  const known = new Set(knownMigrations());
  if (applied.length === 0) throw new BackupError("Data ini tidak punya catatan versi, tidak bisa dipakai.");
  if (applied.some((m) => !known.has(m)))
    throw new BackupError("Data ini berasal dari versi aplikasi yang lebih baru. Perbarui aplikasinya dulu.");
}

/** Samakan susunan tabel database lama dengan versi aplikasi ini. */
export async function upgradeDatabase(database: string) {
  const applied = await withClient(database, appliedMigrations);
  checkMigrations(applied);
  if (knownMigrations().length === applied.length) return;
  const cli = path.resolve(/*turbopackIgnore: true*/ "node_modules/prisma/build/index.js");
  if (!existsSync(cli))
    throw new BackupError("Data ini dari versi lama dan alat pembaruannya (paket prisma) tidak ada di server.");
  await run(
    process.execPath,
    [cli, "migrate", "deploy", "--config", "prisma7.config.ts"],
    { DATABASE_URL: databaseUrl(database) },
    "prisma migrate",
  );
  if ((await withClient(database, appliedMigrations)).length !== knownMigrations().length)
    throw new BackupError("Pembaruan susunan tabel tidak selesai. Data yang aktif tidak berubah.");
}

// akun biasa hanya boleh memutus sambungannya sendiri
const TERMINATE = `SELECT pg_terminate_backend(pid) FROM pg_stat_activity
  WHERE datname = $1 AND backend_type = 'client backend'
    AND (usename = current_user OR (SELECT rolsuper FROM pg_roles WHERE rolname = current_user))`;

/**
 * Jadikan `next` database aktif. Kedua nama ditukar dalam satu transaksi, jadi tidak pernah ada saat tanpa database
 * aktif: bila server mati di tengah jalan, PostgreSQL membatalkannya dan database lama tetap dipakai.
 * Semua orang harus masuk lagi, karena sesinya dihapus.
 */
export async function activate(admin: Client, next: string): Promise<{ previous: string }> {
  const active = activeName();
  if (!isSpare(next)) throw new Error(`Bukan database milik aplikasi: ${next}`);
  const previous = `${active}_d${stamp()}`;
  await withClient(next, (c) => c.query('DELETE FROM public."Session"'));
  // database pertama belum punya label; tanpa label ia akan dikira sisa proses yang terputus
  if (!(await readNote(active))) await writeNote(admin, active, { label: DEFAULT_LABEL, createdAt: "", by: "" });

  await admin.query("BEGIN");
  try {
    // RENAME mengunci databasenya dari sambungan baru, lalu menunggu sambungan lama habis. Sambungan lama diputus
    // dari sambungan kedua selama menunggu; transaksi yang belum selesai dibatalkan oleh PostgreSQL.
    let waiting = true;
    const rename = admin
      .query(`ALTER DATABASE ${ident(active)} RENAME TO ${ident(previous)}`)
      .finally(() => (waiting = false));
    rename.catch(() => {}); // galatnya ditangani oleh await di bawah
    await withClient("postgres", async (killer) => {
      while (waiting) {
        await killer.query(TERMINATE, [active]);
        await new Promise((r) => setTimeout(r, 50));
      }
    });
    await rename;
    await admin.query(`ALTER DATABASE ${ident(next)} RENAME TO ${ident(active)}`);
    await admin.query("COMMIT");
  } catch (e) {
    await admin.query("ROLLBACK").catch(() => {});
    if ((e as { code?: string }).code === "55006")
      throw new BackupError("Database sedang dipakai program lain dan tidak bisa diganti. Data aktif tidak berubah.");
    throw e;
  }
  // sesi di database lama ikut dihapus, supaya tidak hidup lagi bila nanti diaktifkan kembali
  await withClient(previous, (c) => c.query('DELETE FROM public."Session"')).catch((e) => console.error(e));
  return { previous };
}
