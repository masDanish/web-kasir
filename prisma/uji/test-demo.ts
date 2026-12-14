// Uji skrip operasional (Modul 13): pengguna demo dan backup terjadwal, di database dan folder sementara.
//   npx tsx prisma/uji/test-demo.ts
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { buang, pasang } from "./db-sementara";

const DB = "web_kasir_uji_demo";
const dir = mkdtempSync(path.join(tmpdir(), "uji-demo-"));
let gagal = 0;
const cek = (nama: string, hasil: unknown, harapan: unknown) => {
  const ok = String(hasil) === String(harapan);
  if (!ok) gagal++;
  console.log(`${ok ? "OK   " : "GAGAL"} ${nama}: ${hasil}${ok ? "" : ` (seharusnya ${harapan})`}`);
};

async function main() {
  const url = await pasang(DB, ["prisma/seed.ts", "prisma/data-contoh.ts"]);
  Object.assign(process.env, {
    DATABASE_URL: url, // sebelum Prisma diimpor
    BACKUP_DIR: dir,
    BACKUP_SECRET: randomBytes(32).toString("hex"),
  });
  const { prisma } = await import("../../src/lib/core/prisma");
  const { verifyPassword } = await import("../../src/lib/core/password");
  const { can } = await import("../../src/lib/core/auth");
  const { createBackup, listBackups } = await import("../../src/lib/backup/backup");
  const jalan = (skrip: string[], env: Record<string, string> = {}) => {
    try {
      execFileSync(process.execPath, ["node_modules/tsx/dist/cli.mjs", ...skrip], {
        env: { ...process.env, ...env },
        stdio: "ignore",
      });
      return "berhasil";
    } catch {
      return "ditolak";
    }
  };
  try {
    cek("password demo terlalu pendek", jalan(["prisma/data-demo.ts"], { DEMO_PASSWORD: "pendek" }), "ditolak");
    cek("tidak ada pengguna yang dibuat", await prisma.user.count(), 1);
    cek("pengguna demo", jalan(["prisma/data-demo.ts"], { DEMO_PASSWORD: "demo-pertama-1" }), "berhasil");
    cek("diulang dengan password baru", jalan(["prisma/data-demo.ts"], { DEMO_PASSWORD: "demo-kedua-2" }), "berhasil");
    const demo = await prisma.user.findMany({
      where: { username: { startsWith: "demo-" } },
      include: { role: true, branches: true },
      orderBy: { username: "asc" },
    });
    cek(
      "cabang tiap pengguna",
      demo.map((u) => `${u.username} ${u.branches.length}`).join(),
      "demo-akuntansi 2,demo-gudang 2,demo-kasir 1",
    );
    cek(
      "password yang berlaku",
      `${await verifyPassword(demo[2], "demo-kedua-2")} ${await verifyPassword(demo[2], "demo-pertama-1")}`,
      "true false",
    );
    const boleh = (i: number, hak: string[]) => hak.map((h) => can(demo[i].role.permissions, h)).join();
    cek(
      "kasir: jual ya, batal nota dan laporan tidak",
      boleh(2, ["kasir.create", "kasir.delete", "lapakuntansi.view"]),
      "true,false,false",
    );
    cek(
      "gudang: transfer ya, jurnal tidak",
      boleh(1, ["transfer.create", "terimatransfer.update", "jurnal.view"]),
      "true,true,false",
    );
    cek("akuntansi: jurnal ya, kasir tidak", boleh(0, ["jurnal.create", "kasir.create"]), "true,false");
    cek(
      "tidak ada yang bisa mengelola pengguna, role, atau database",
      demo.some((u) => u.role.permissions.some((p) => /^(\*|user|role|backup|database)/.test(p))),
      false,
    );

    const manual = await createBackup("admin", "Dari layar");
    for (let i = 0; i < 3; i++)
      cek(`backup terjadwal ${i + 1}`, jalan(["deploy/backup-terjadwal.ts", "2"]), "berhasil");
    const daftar = await listBackups();
    cek("hanya 2 backup terjadwal yang disimpan", daftar.filter((b) => b.head?.by === "terjadwal").length, 2);
    cek(
      "backup dari layar tidak ikut dihapus",
      daftar.some((b) => b.name === manual),
      true,
    );
    cek("jumlah simpan yang salah", jalan(["deploy/backup-terjadwal.ts", "0"]), "ditolak");
  } finally {
    await prisma.$disconnect();
    await buang(DB);
    rmSync(dir, { recursive: true, force: true });
  }
}
main()
  .catch((e) => {
    console.error(e);
    gagal++;
  })
  .finally(() => {
    console.log(gagal ? `GAGAL: ${gagal} pemeriksaan` : "Semua lulus.");
    process.exitCode = gagal ? 1 : 0;
  });
