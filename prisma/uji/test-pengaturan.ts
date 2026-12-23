// Uji menu Pengaturan ikut iPOS: hapus pengguna, halaman pertama sesudah masuk.   npx tsx prisma/uji/test-pengaturan.ts
// Memakai database dari DATABASE_URL; semua data berawalan UJISET dihapus lagi di akhir.
import "dotenv/config";
import { prisma } from "../../src/lib/core/prisma";
import { landingPage } from "../../src/lib/core/landing";
import { mayGive } from "../../src/lib/core/limits";
import { removeUser } from "../../src/lib/core/user";

let gagal = 0;
const cek = (nama: string, ada: unknown, harus: unknown) => {
  const [a, b] = [JSON.stringify(ada), JSON.stringify(harus)];
  if (a === b) return console.log(`OK    ${nama}`);
  gagal++;
  console.log(`GAGAL ${nama}: ${a} (seharusnya ${b})`);
};

async function bersihkan() {
  const users = (await prisma.user.findMany({ where: { username: { startsWith: "UJISET" } } })).map((u) => u.id);
  await prisma.importBatch.deleteMany({ where: { userId: { in: users } } });
  await prisma.userBranch.deleteMany({ where: { userId: { in: users } } });
  await prisma.user.deleteMany({ where: { id: { in: users } } });
  await prisma.role.deleteMany({ where: { name: { startsWith: "UJISET" } } });
}

async function pengguna() {
  console.log("-- pengguna");
  const branch = await prisma.branch.findFirstOrThrow({ where: { active: true }, orderBy: { id: "asc" } });
  const role = (name: string, permissions: string[], limits: string[] = []) =>
    prisma.role.create({ data: { name: `UJISET ${name}`, permissions, limits } });
  const user = (name: string, roleId: number) =>
    prisma.user.create({
      data: { username: `UJISET-${name}`, passwordHash: "x", roleId, branches: { create: { branchId: branch.id } } },
      include: { role: true },
    });
  const kecil = await role("kecil", ["item.view"]);
  const besar = await role("besar", ["item.view", "user.delete", "kasir.create"], ["potongan"]);
  const pelaku = await user("pelaku", besar.id);
  const biasa = await user("biasa", kecil.id);
  const hapus = (actor: typeof pelaku, id: number) => prisma.$transaction((tx) => removeUser(tx, actor, id));

  cek("akun sendiri tidak bisa dihapus", await hapus(pelaku, pelaku.id), "Akun sendiri tidak bisa dihapus.");
  cek("nomor yang tidak sah", await hapus(pelaku, NaN), "Pengguna tidak ditemukan.");
  cek(
    "role yang batasannya lebih longgar ditolak",
    await hapus(pelaku, biasa.id),
    "Anda tidak boleh menghapus user ini.",
  );
  await prisma.role.update({ where: { id: kecil.id }, data: { limits: ["potongan"] } });
  await prisma.importBatch.create({
    data: {
      clientKey: `UJISET-${biasa.id}`,
      kind: "item",
      fileName: "x",
      created: 0,
      updated: 0,
      skipped: 0,
      userId: biasa.id,
    },
  });
  cek(
    "yang punya riwayat ditolak",
    await hapus(pelaku, biasa.id),
    "Pengguna ini sudah punya riwayat transaksi, jadi hanya bisa dinonaktifkan.",
  );
  await prisma.importBatch.deleteMany({ where: { userId: biasa.id } });
  await prisma.session.create({ data: { id: `UJISET-${biasa.id}`, userId: biasa.id, expiresAt: new Date() } });
  cek("yang belum dipakai terhapus", await hapus(pelaku, biasa.id), null);
  cek("sesinya ikut hilang", await prisma.session.count({ where: { userId: biasa.id } }), 0);

  cek("Admin boleh memberi role apa pun", mayGive({ permissions: ["*"], limits: [] }, kecil), true);
  const masuk = (p: object, r: object = {}) =>
    landingPage({ ...pelaku, ...p, role: { ...pelaku.role, ...r } }, branch.id);
  cek("halaman pertama bawaan", await masuk({}), "/");
  cek("login dengan shift", await masuk({ shiftLogin: true }), "/kasir/shift");
  cek("langsung ke kasir", await masuk({}, { limits: ["mulaikasir"] }), "/kasir");
  cek("tanpa hak kasir tetap ke dashboard", await masuk({ shiftLogin: true }, { permissions: [] }), "/");
}

async function main() {
  await bersihkan();
  await pengguna();
}

main()
  .catch((e) => {
    gagal++;
    console.error(e);
  })
  .finally(async () => {
    await bersihkan();
    await prisma.$disconnect();
    console.log(gagal ? `${gagal} GAGAL` : "SEMUA LULUS");
    process.exitCode = gagal ? 1 : 0;
  });
