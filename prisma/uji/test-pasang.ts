// Uji pemasangan dari nol (Modul 13): migrasi, data awal, lalu data contoh di database sementara, dan semuanya aman diulang.
//   npx tsx prisma/uji/test-pasang.ts
import { execFileSync } from "node:child_process";
import { STARTER_ACCOUNTS } from "../../src/lib/accounting/starter-accounts";
import { buang, pasang } from "./db-sementara";

const DB = "web_kasir_uji_pasang";
let gagal = 0;
const cek = (nama: string, hasil: unknown, harapan: unknown) => {
  const ok = String(hasil) === String(harapan);
  if (!ok) gagal++;
  console.log(`${ok ? "OK   " : "GAGAL"} ${nama}: ${hasil}${ok ? "" : ` (seharusnya ${harapan})`}`);
};

async function main() {
  const url = await pasang(DB);
  process.env.DATABASE_URL = url; // sebelum Prisma diimpor
  const { prisma } = await import("../../src/lib/core/prisma");
  const ulang = (skrip: string) =>
    execFileSync(process.execPath, ["node_modules/tsx/dist/cli.mjs", skrip], {
      env: { ...process.env, SEED_ADMIN_PASSWORD: "password-lain-456" },
      stdio: ["ignore", "ignore", "inherit"],
    });
  const jumlah = async () =>
    [
      await prisma.branch.count(),
      await prisma.warehouse.count(),
      await prisma.user.count(),
      await prisma.account.count(),
      await prisma.accountMapping.count(),
      await prisma.item.count(),
      await prisma.stockMovement.count(),
    ].join(" ");
  try {
    const kunci = STARTER_ACCOUNTS.flatMap((a) => a.keys).length;
    cek("isi awal", await jumlah(), `1 1 1 ${STARTER_ACCOUNTS.length} ${kunci} 0 0`);
    const hash = (await prisma.user.findFirstOrThrow()).passwordHash;
    await prisma.account.update({ where: { code: "1102" }, data: { name: "Bank Pilihan" } });
    ulang("prisma/seed.ts");
    cek("seed diulang tidak menambah apa pun", await jumlah(), `1 1 1 ${STARTER_ACCOUNTS.length} ${kunci} 0 0`);
    cek("password admin tidak ditimpa", (await prisma.user.findFirstOrThrow()).passwordHash === hash, true);
    cek(
      "nama akun tidak ditimpa",
      (await prisma.account.findUniqueOrThrow({ where: { code: "1102" } })).name,
      "Bank Pilihan",
    );
    ulang("prisma/data-contoh.ts");
    const isi = await jumlah();
    cek("data contoh di atas akun awal", isi, `2 3 1 ${STARTER_ACCOUNTS.length} ${kunci * 2} 13 10`);
    ulang("prisma/data-contoh.ts");
    cek("data contoh diulang tidak menambah apa pun", await jumlah(), isi);
  } finally {
    await prisma.$disconnect();
    await buang(DB);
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
