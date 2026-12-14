// Pengaturan database: satu database berisi satu data usaha lengkap. Yang aktif dipakai semua pengguna.
import { STARTER_ACCOUNTS } from "../accounting/starter-accounts";
import { recorded, dumpDatabase, withTemp } from "./backup";
import { DEFAULT_LABEL, dropDatabase, isSpare, parseNote, readLabel } from "./labels";
import { activeName, BackupError, countRows, exclusive, runTool, withClient } from "./pg";
import { activate, buildSpare, freeLabel, upgradeDatabase } from "./swap";

export type DbRow = {
  name: string;
  label: string;
  active: boolean;
  createdAt: string | null;
  by: string | null;
  /** false = sisa proses yang terputus, hanya bisa dihapus */
  complete: boolean;
};

export async function listDatabases(): Promise<DbRow[]> {
  const active = activeName();
  const r = await withClient("postgres", (c) =>
    c.query<{ name: string; note: string | null }>(
      `SELECT datname AS name, shobj_description(oid, 'pg_database') AS note
       FROM pg_database WHERE datname = $1 OR starts_with(datname, $2) ORDER BY datname DESC`,
      [active, `${active}_d`],
    ),
  );
  return r.rows
    .filter((d) => d.name === active || isSpare(d.name))
    .map((d) => {
      const note = parseNote(d.note);
      const isActive = d.name === active;
      return {
        name: d.name,
        label: note?.label ?? (isActive ? DEFAULT_LABEL : d.name),
        active: isActive,
        createdAt: note?.createdAt || null,
        by: note?.by || null,
        // labelnya ditulis paling akhir, jadi yang tanpa label belum selesai diisi
        complete: isActive || note !== null,
      };
    })
    .sort((a, b) => Number(b.active) - Number(a.active));
}

export type NewDatabase = {
  label: string;
  branchCode: string;
  branchName: string;
  warehouseCode: string;
  warehouseName: string;
};
export type Owner = { username: string; passwordHash: string };

/** Database kosong berisi susunan tabel, role Admin, pengguna yang membuatnya, satu cabang, satu gudang, dan akun awal. */
export const createDatabase = (by: Owner, input: NewDatabase): Promise<string> =>
  recorded(by.username, "Buat database", input.label, () =>
    exclusive(async (admin) => {
      if ((await freeLabel(admin, input.label)) !== input.label) throw new BackupError("Nama itu sudah dipakai.");
      return buildSpare(admin, async (database) => {
        const active = activeName();
        const tables = Object.keys(await withClient(active, countRows)).filter((t) => t !== "_prisma_migrations");
        await withTemp(async (dump) => {
          await runTool("pg_dump", active, [
            "--format=custom",
            "--no-owner",
            "--no-acl",
            ...[...tables, "Session"].map((t) => `--exclude-table-data=public."${t}"`),
            `--file=${dump}`,
          ]);
          await runTool("pg_restore", database, [
            "--no-owner",
            "--no-acl",
            "--exit-on-error",
            "--single-transaction",
            dump,
          ]);
        });
        await withClient(database, async (c) => {
          await c.query("BEGIN");
          const id = async (sql: string, values: unknown[]) =>
            (await c.query<{ id: number }>(`${sql} RETURNING id`, values)).rows[0].id;
          const branch = await id('INSERT INTO "Branch" (code, name) VALUES ($1, $2)', [
            input.branchCode,
            input.branchName,
          ]);
          await id('INSERT INTO "Warehouse" (code, name, "branchId") VALUES ($1, $2, $3)', [
            input.warehouseCode,
            input.warehouseName,
            branch,
          ]);
          const role = await id('INSERT INTO "Role" (name, permissions) VALUES ($1, $2)', ["Admin", ["*"]]);
          const user = await id('INSERT INTO "User" (username, "passwordHash", "roleId") VALUES ($1, $2, $3)', [
            by.username,
            by.passwordHash,
            role,
          ]);
          await c.query('INSERT INTO "UserBranch" ("userId", "branchId") VALUES ($1, $2)', [user, branch]);
          for (const a of STARTER_ACCOUNTS) {
            const account = await id('INSERT INTO "Account" (code, name, type, "isCashBank") VALUES ($1, $2, $3, $4)', [
              a.code,
              a.name,
              a.type,
              a.cash ?? false,
            ]);
            for (const key of a.keys)
              await c.query('INSERT INTO "AccountMapping" ("branchId", key, "accountId") VALUES ($1, $2, $3)', [
                branch,
                key,
                account,
              ]);
          }
          await c.query("COMMIT");
        });
        return { label: input.label, createdAt: new Date().toISOString(), by: by.username };
      });
    }),
  );

/** Pastikan nama yang diketik ulang cocok dengan database yang dipilih, dan databasenya bukan yang aktif. */
async function confirmed(name: string, typed: string): Promise<DbRow> {
  const row = (await listDatabases()).find((d) => d.name === name);
  if (!row) throw new BackupError("Database tidak ditemukan. Muat ulang halaman.");
  if (row.active) throw new BackupError("Database ini sedang dipakai.");
  if (typed.trim() !== row.label) throw new BackupError("Nama yang diketik tidak sama.");
  return row;
}

export const switchDatabase = async (by: string, name: string, typed: string) =>
  recorded(by, "Ganti database aktif", await readLabel(name), () =>
    exclusive(async (admin) => {
      const row = await confirmed(name, typed);
      if (!row.complete) throw new BackupError("Database ini belum selesai dibuat dan tidak bisa dipakai.");
      await upgradeDatabase(name);
      await activate(admin, name);
    }),
  );

export const removeDatabase = async (by: string, name: string, typed: string) =>
  recorded(by, "Hapus database", await readLabel(name), () =>
    exclusive(async (admin) => {
      const row = await confirmed(name, typed);
      // sisa proses yang terputus belum berisi data, jadi tidak ada yang perlu dibackup
      if (row.complete) await dumpDatabase(name, by, `Otomatis sebelum menghapus database ${row.label}`);
      await dropDatabase(admin, name);
    }),
  );
