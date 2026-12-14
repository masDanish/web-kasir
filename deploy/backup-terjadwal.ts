// Backup otomatis, dijalankan web-kasir-backup.timer. Isinya sama dengan tombol "Buat backup sekarang".
// Hanya berkas buatan skrip ini yang dibuang, dan selalu tersisa SIMPAN yang terbaru.
//   npx tsx deploy/backup-terjadwal.ts [jumlah yang disimpan, bawaan 14]
import "dotenv/config";
import { createBackup, deleteBackup, listBackups } from "../src/lib/backup/backup";

const OLEH = "terjadwal";
const SIMPAN = Number(process.argv[2] ?? 14);

async function main() {
  if (!Number.isInteger(SIMPAN) || SIMPAN < 1) throw new Error("Jumlah yang disimpan minimal 1.");
  console.log("Dibuat:", await createBackup(OLEH, "Otomatis tiap malam"));
  // daftarnya urut dari yang terbaru; berkas yang rusak tidak punya keterangan, jadi tidak pernah ikut terhapus
  const lama = (await listBackups()).filter((b) => b.head?.by === OLEH).slice(SIMPAN);
  for (const b of lama) {
    await deleteBackup(OLEH, b.name);
    console.log("Dihapus:", b.name);
  }
}
main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exitCode = 1;
});
