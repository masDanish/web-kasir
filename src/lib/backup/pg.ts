// Sambungan dan alat PostgreSQL untuk backup, restore, dan pengaturan database. Hanya dipakai di server.
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readdirSync } from "node:fs";
import { mkdir } from "node:fs/promises";
import path from "node:path";
import { Client } from "pg";

/** Pesannya boleh ditampilkan ke pengguna. */
export class BackupError extends Error {}

const url = () => {
  if (!process.env.DATABASE_URL) throw new BackupError("DATABASE_URL belum diisi di berkas .env.");
  return new URL(process.env.DATABASE_URL);
};

/** Nama database yang dipakai aplikasi. Namanya tetap; yang berganti adalah isinya (lihat swap.ts). */
export function activeName(): string {
  const name = decodeURIComponent(url().pathname.slice(1));
  // sisanya untuk akhiran database lain; batas nama PostgreSQL 63 huruf
  if (!/^[A-Za-z0-9_-]{1,40}$/.test(name))
    throw new BackupError("Nama database di DATABASE_URL harus 1 sampai 40 huruf, angka, garis bawah, atau minus.");
  return name;
}

/** Nama database dan tabel tidak bisa dikirim sebagai parameter SQL. */
export const ident = (name: string) => `"${name.replace(/"/g, '""')}"`;

export async function withClient<T>(database: string, fn: (c: Client) => Promise<T>): Promise<T> {
  const u = url();
  u.pathname = `/${encodeURIComponent(database)}`;
  const c = new Client({ connectionString: u.toString() });
  c.on("error", () => {}); // sambungan yang diputus server muncul sebagai galat di query-nya
  await c.connect();
  try {
    return await fn(c);
  } finally {
    await c.end().catch(() => {});
  }
}

/**
 * Hanya satu pekerjaan backup, restore, atau pengaturan database pada satu waktu. Kuncinya di database `postgres`
 * karena database aplikasi bisa berganti di tengah pekerjaan, dan lepas sendiri bila server mati.
 */
export function exclusive<T>(fn: (admin: Client) => Promise<T>): Promise<T> {
  return withClient("postgres", async (admin) => {
    const key = createHash("sha256").update(`web-kasir:${activeName()}`).digest().readInt32BE();
    const r = await admin.query<{ ok: boolean }>("SELECT pg_try_advisory_lock($1) AS ok", [key]);
    if (!r.rows[0].ok) throw new BackupError("Ada backup atau restore lain yang sedang berjalan. Coba lagi nanti.");
    return fn(admin);
  });
}

function toolPath(tool: string): string {
  const exe = process.platform === "win32" ? `${tool}.exe` : tool;
  if (process.env.PG_BIN) return path.join(/*turbopackIgnore: true*/ process.env.PG_BIN, exe);
  // pemasang PostgreSQL di Windows tidak memasukkan alatnya ke PATH
  const root = "C:\\Program Files\\PostgreSQL";
  if (process.platform === "win32" && existsSync(root)) {
    const versions = readdirSync(root).sort((a, b) => Number(b) - Number(a));
    for (const v of versions) {
      const full = path.join(/*turbopackIgnore: true*/ root, v, "bin", exe);
      if (existsSync(full)) return full;
    }
  }
  return exe;
}

/** Jalankan program tanpa shell. Galatnya diringkas dari baris galat pertama keluarannya. */
export function run(command: string, args: string[], env: Record<string, string>, what: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      env: { ...process.env, ...env },
      stdio: ["ignore", "ignore", "pipe"],
      windowsHide: true,
    });
    let text = "";
    child.stderr.on("data", (d: Buffer) => {
      if (text.length < 20_000) text += d.toString("utf8");
    });
    child.on("error", (e: NodeJS.ErrnoException) =>
      reject(
        e.code === "ENOENT"
          ? new BackupError(
              `Program ${what} tidak ditemukan di server. Isi PG_BIN di .env dengan folder bin PostgreSQL.`,
            )
          : e,
      ),
    );
    child.on("close", (code) => {
      if (code === 0) return resolve();
      console.error(`${what} gagal (${code}):`, text);
      const line = text.split(/\r?\n/).find((l) => /error|fatal|galat/i.test(l)) ?? text.split(/\r?\n/)[0];
      reject(new BackupError(`${what} gagal: ${line.slice(0, 300) || `kode ${code}`}`));
    });
  });
}

/** pg_dump atau pg_restore terhadap satu database. Password lewat lingkungan, tidak terlihat di daftar proses. */
export function runTool(tool: "pg_dump" | "pg_restore", database: string, args: string[]): Promise<void> {
  const u = url();
  const ssl = u.searchParams.get("sslmode");
  return run(
    toolPath(tool),
    [...args, "--no-password", `--dbname=${database}`],
    {
      PGHOST: u.hostname,
      PGPORT: u.port || "5432",
      PGUSER: decodeURIComponent(u.username),
      PGPASSWORD: decodeURIComponent(u.password),
      PGCLIENTENCODING: "UTF8",
      LC_MESSAGES: "C",
      ...(ssl && { PGSSLMODE: ssl }),
    },
    tool,
  );
}

export const databaseUrl = (database: string) => {
  const u = url();
  u.pathname = `/${encodeURIComponent(database)}`;
  return u.toString();
};

export async function backupDir(): Promise<string> {
  const dir = path.resolve(/*turbopackIgnore: true*/ process.env.BACKUP_DIR || "backup");
  await mkdir(dir, { recursive: true });
  return dir;
}

/** Jumlah baris tiap tabel. Sesi masuk tidak ikut dibackup, jadi tidak dihitung. */
export async function countRows(c: Client): Promise<Record<string, number>> {
  const tables = await c.query<{ name: string }>(
    "SELECT tablename AS name FROM pg_tables WHERE schemaname = 'public' AND tablename <> 'Session' ORDER BY 1",
  );
  const counts: Record<string, number> = {};
  for (const { name } of tables.rows) {
    const r = await c.query<{ n: string }>(`SELECT count(*) AS n FROM public.${ident(name)}`);
    counts[name] = Number(r.rows[0].n);
  }
  return counts;
}

/** Nama migrasi yang sudah terpasang, berurutan. */
export async function appliedMigrations(c: Client): Promise<string[]> {
  const r = await c.query<{ name: string }>(
    "SELECT migration_name AS name FROM public._prisma_migrations WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL ORDER BY 1",
  );
  return r.rows.map((x) => x.name);
}
