// Pengguna untuk memperagakan hak akses: kasir, gudang, dan akuntansi. Jalankan setelah prisma/data-contoh.ts.
// Passwordnya dari DEMO_PASSWORD, sama untuk ketiganya. Aman diulang: hak perannya disamakan lagi, password diganti.
//   npx tsx prisma/data-demo.ts
import "dotenv/config";
import bcrypt from "bcryptjs";
import { ALL } from "../src/lib/core/permissions";
import { prisma } from "../src/lib/core/prisma";

/** "menu" = semua aksi, "menu.aksi" = satu aksi. */
const PERAN: { username: string; role: string; semuaCabang: boolean; hak: string[] }[] = [
  {
    username: "demo-kasir",
    role: "Demo Kasir",
    semuaCabang: false,
    // tanpa kasir.delete: membatalkan nota hanya untuk atasan
    hak: ["kasir.view", "kasir.create", "item.view", "pelanggan.view", "pelanggan.create", "poin.view"],
  },
  {
    username: "demo-gudang",
    role: "Demo Gudang",
    semuaCabang: true, // supaya bisa mengirim dari satu cabang dan menerimanya di cabang lain
    hak: [
      "item",
      "supplier",
      "satuan",
      "jenis",
      "merek",
      "gudang.view",
      "label",
      "pesananbeli",
      "pembelian",
      "returbeli",
      "itemmasuk",
      "itemkeluar",
      "opname",
      "transfer",
      "terimatransfer.update",
      "stokminimum.view",
      "mutasi.view",
      "serial.view",
      "lappembelian.view",
      "lappersediaan.view",
    ],
  },
  {
    username: "demo-akuntansi",
    role: "Demo Akuntansi",
    semuaCabang: true,
    hak: [
      "akun",
      "perkiraan",
      "jurnal",
      "bayarhutang",
      "bayarpiutang",
      "kasmasuk",
      "kaskeluar",
      "kastransfer",
      "saldoakun",
      "saldohutang",
      "saldopiutang",
      "pembelian.view",
      "penjualan.view",
      "supplier.view",
      "pelanggan.view",
      "lapmaster.view",
      "lappembelian.view",
      "lappenjualan.view",
      "laphutangpiutang.view",
      "lappersediaan.view",
      "lapakuntansi.view",
    ],
  },
];

async function main() {
  const password = process.env.DEMO_PASSWORD ?? "";
  if (password.length < 8 || Buffer.byteLength(password) > 72)
    throw new Error("Isi DEMO_PASSWORD di .env, 8 sampai 72 karakter.");
  const passwordHash = await bcrypt.hash(password, 12);
  const cabang = await prisma.branch.findMany({ where: { active: true }, orderBy: { id: "asc" } });

  for (const p of PERAN) {
    const permissions = p.hak.flatMap((h) => (h.includes(".") ? [h] : ALL.filter((x) => x.startsWith(`${h}.`))));
    const asing = permissions.filter((x) => !ALL.includes(x));
    if (asing.length || permissions.length < p.hak.length) throw new Error(`Hak tidak dikenal: ${asing.join(", ")}`);
    const role = await prisma.role.upsert({
      where: { name: p.role },
      update: { permissions },
      create: { name: p.role, permissions },
    });
    const branches = (p.semuaCabang ? cabang : cabang.slice(0, 1)).map((b) => ({ branchId: b.id }));
    const ada = await prisma.user.findUnique({ where: { username: p.username } });
    if (ada)
      await prisma.user.update({
        where: { id: ada.id },
        data: { passwordHash, roleId: role.id, branches: { deleteMany: {}, create: branches } },
      });
    else
      await prisma.user.create({
        data: { username: p.username, passwordHash, roleId: role.id, branches: { create: branches } },
      });
    console.log(`${p.username}: ${p.role}, ${branches.length} cabang`);
  }
}

main()
  .catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
