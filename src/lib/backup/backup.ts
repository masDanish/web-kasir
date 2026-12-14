// Membuat, mendaftar, menerima, dan menghapus berkas backup.
import { randomBytes } from "node:crypto";
import { createWriteStream } from "node:fs";
import { appendFile, readdir, readFile, rename, rm, stat } from "node:fs/promises";
import path from "node:path";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { ReadableStream } from "node:stream/web";
import { hasSecret, packBackup, readHead, unpackBackup, type BackupHead } from "./file";
import { activeName, appliedMigrations, backupDir, BackupError, countRows, exclusive, runTool, withClient } from "./pg";
import { readLabel } from "./labels";

const EXT = ".wkb";
const HISTORY = "riwayat.jsonl";
export const MAX_UPLOAD = 2 * 1024 * 1024 * 1024;

/** Cap waktu UTC untuk nama berkas dan database: 20261214081530123 */
export const stamp = () => new Date().toISOString().replace(/\D/g, "");

export type HistoryRow = { at: string; by: string; action: string; detail: string; ok: boolean };

/** Riwayat disimpan sebagai berkas, karena isi database ikut berganti saat restore. */
export async function record(row: Omit<HistoryRow, "at">) {
  const line = JSON.stringify({ at: new Date().toISOString(), ...row });
  await appendFile(path.join(await backupDir(), HISTORY), `${line}\n`);
}

export async function readHistory(max: number): Promise<HistoryRow[]> {
  const text = await readFile(path.join(await backupDir(), HISTORY), "utf8").catch(() => "");
  return text
    .split("\n")
    .flatMap((line) => {
      try {
        return line ? [JSON.parse(line) as HistoryRow] : [];
      } catch {
        return []; // baris terpotong karena server mati saat menulis
      }
    })
    .slice(-max)
    .reverse();
}

/** Jalankan pekerjaan dan catat hasilnya, berhasil maupun gagal. */
export async function recorded<T>(by: string, action: string, detail: string, fn: () => Promise<T>): Promise<T> {
  try {
    const result = await fn();
    await record({ by, action, detail, ok: true });
    return result;
  } catch (e) {
    const why = e instanceof BackupError ? e.message : "galat server";
    await record({ by, action, detail: `${detail}: ${why}`, ok: false }).catch(() => {});
    throw e;
  }
}

/** Alamat berkas backup dari namanya. Nama dari browser tidak boleh menunjuk ke luar folder backup. */
export async function backupPath(name: string): Promise<string> {
  if (!/^[a-z0-9-]{1,80}\.wkb$/.test(name)) throw new BackupError("Nama berkas backup tidak valid.");
  const file = path.join(await backupDir(), name);
  if (!(await stat(file).catch(() => null))?.isFile()) throw new BackupError("Berkas backup tidak ditemukan.");
  return file;
}

/** Berkas kerja di folder backup, dihapus setelah selesai walaupun gagal. */
export async function withTemp<T>(fn: (file: string) => Promise<T>): Promise<T> {
  const file = path.join(await backupDir(), `${stamp()}-${randomBytes(4).toString("hex")}.part`);
  try {
    return await fn(file);
  } finally {
    await rm(file, { force: true });
  }
}

/** Buat backup satu database. Pemanggil sudah memegang kunci `exclusive`. */
export async function dumpDatabase(database: string, by: string, note: string): Promise<string> {
  if (!hasSecret()) throw new BackupError("BACKUP_SECRET di .env belum diisi (minimal 32 karakter).");
  const label = await readLabel(database);
  return withTemp((dump) =>
    withClient(database, async (c) => {
      // hitungan baris dan isi dump diambil dari keadaan yang sama walaupun kasir tetap berjualan
      await c.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
      const snapshot = await c.query<{ id: string }>("SELECT pg_export_snapshot() AS id");
      const counts = await countRows(c);
      const migrations = await appliedMigrations(c);
      await runTool("pg_dump", database, [
        "--format=custom",
        "--no-owner",
        "--no-acl",
        '--exclude-table-data=public."Session"',
        `--snapshot=${snapshot.rows[0].id}`,
        `--file=${dump}`,
      ]);
      await c.query("COMMIT");
      const name = `backup-${stamp()}${EXT}`;
      const target = path.join(await backupDir(), name);
      const head = { createdAt: new Date().toISOString(), by, note, label, migrations, counts };
      try {
        await packBackup(dump, target, head);
      } catch (e) {
        await rm(target, { force: true }); // misalnya penyimpanan penuh di tengah jalan
        throw e;
      }
      return name;
    }),
  );
}

export const createBackup = (by: string, note: string) =>
  recorded(by, "Backup", note || "Manual", () => exclusive(() => dumpDatabase(activeName(), by, note || "Manual")));

export type BackupRow = { name: string; size: number; head: BackupHead | null; problem: string | null };

export async function listBackups(): Promise<BackupRow[]> {
  const dir = await backupDir();
  const names = (await readdir(dir)).filter((n) => /^[a-z0-9-]{1,80}\.wkb$/.test(n));
  const rows = await Promise.all(
    names.map(async (name): Promise<BackupRow> => {
      const file = path.join(dir, name);
      const size = (await stat(file)).size;
      try {
        return { name, size, head: (await readHead(file)).head, problem: null };
      } catch (e) {
        return { name, size, head: null, problem: e instanceof BackupError ? e.message : "Berkas tidak bisa dibaca." };
      }
    }),
  );
  return rows.sort((a, b) => (b.head?.createdAt ?? "").localeCompare(a.head?.createdAt ?? ""));
}

/** Simpan berkas kiriman setelah tanda tangan dan isinya terbukti utuh. */
export const receiveBackup = (by: string, body: ReadableStream) =>
  recorded(by, "Unggah backup", "Berkas dari komputer", () =>
    withTemp(async (file) => {
      let size = 0;
      const limit = new Transform({
        transform(chunk: Buffer, _enc, done) {
          size += chunk.length;
          done(size > MAX_UPLOAD ? new BackupError("Berkas backup terlalu besar.") : null, chunk);
        },
      });
      await pipeline(Readable.fromWeb(body), limit, createWriteStream(file, { flags: "wx" }));
      await withTemp((dump) => unpackBackup(file, dump));
      const name = `unggah-${stamp()}${EXT}`;
      await rename(file, path.join(await backupDir(), name));
      return name;
    }),
  );

export const deleteBackup = (by: string, name: string) =>
  recorded(by, "Hapus backup", name, async () => {
    const file = await backupPath(name);
    await exclusive(() => rm(file)); // tidak dihapus saat sedang dipakai restore
  });
