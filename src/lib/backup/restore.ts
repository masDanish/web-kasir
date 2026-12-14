// Restore: isi backup dibangun di database baru, dicocokkan jumlah datanya, baru ditukar menjadi database aktif.
// Selama persiapan aplikasi tetap dipakai; kegagalan di tahap mana pun tidak menyentuh data yang aktif.
import { backupPath, dumpDatabase, recorded, withTemp } from "./backup";
import { unpackBackup, type BackupHead } from "./file";
import { DEFAULT_LABEL } from "./labels";
import { activeName, BackupError, countRows, exclusive, runTool, withClient } from "./pg";
import { activate, buildSpare, checkMigrations, freeLabel, upgradeDatabase } from "./swap";

/** Isi satu database kosong dari backup dan pastikan jumlah datanya sama. */
export async function restoreInto(database: string, file: string): Promise<BackupHead> {
  return withTemp(async (dump) => {
    const head = await unpackBackup(file, dump);
    checkMigrations(head.migrations);
    await runTool("pg_restore", database, ["--no-owner", "--no-acl", "--exit-on-error", "--single-transaction", dump]);
    const counts = await withClient(database, countRows);
    const names = new Set([...Object.keys(head.counts), ...Object.keys(counts)]);
    const wrong = [...names].filter((t) => head.counts[t] !== counts[t]);
    if (wrong.length > 0)
      throw new BackupError(
        `Jumlah data hasil restore tidak sama dengan backup (tabel ${wrong.slice(0, 5).join(", ")}).`,
      );
    await upgradeDatabase(database);
    return head;
  });
}

export type Restored = { rows: number; tables: number; safety: string; previous: string };

export const restoreBackup = (by: string, name: string): Promise<Restored> =>
  recorded(by, "Restore", name, async () => {
    const file = await backupPath(name);
    return exclusive(async (admin) => {
      let head!: BackupHead;
      const next = await buildSpare(admin, async (database) => {
        head = await restoreInto(database, file);
        const label = await freeLabel(admin, `${head.label || DEFAULT_LABEL} (restore)`);
        return { label, createdAt: new Date().toISOString(), by };
      });
      // dibuat paling akhir supaya memuat transaksi sampai sesaat sebelum ditukar
      const safety = await dumpDatabase(activeName(), by, "Otomatis sebelum restore");
      const { previous } = await activate(admin, next);
      const counts = Object.values(head.counts);
      return { rows: counts.reduce((a, b) => a + b, 0), tables: counts.length, safety, previous };
    });
  });
