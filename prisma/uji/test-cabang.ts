// Uji tambah, ubah, dan nonaktifkan cabang.   npx tsx prisma/uji/test-cabang.ts
// Memakai database dari DATABASE_URL; semua data berawalan UJICB dihapus lagi di akhir.
import "dotenv/config";
import { BranchError, createBranch, setBranchActive, updateBranch } from "../../src/lib/core/branch";
import { nextNumber } from "../../src/lib/core/numbering";
import { prisma } from "../../src/lib/core/prisma";

let gagal = 0;
const cek = (nama: string, ada: unknown, harus: unknown) => {
  const [a, b] = [JSON.stringify(ada), JSON.stringify(harus)];
  if (a === b) return console.log(`OK    ${nama}`);
  gagal++;
  console.log(`GAGAL ${nama}: ${a} (seharusnya ${b})`);
};
const tolak = async (nama: string, fn: () => Promise<unknown>, pesan: string) => {
  try {
    await fn();
    cek(nama, "diterima", pesan);
  } catch (e) {
    cek(nama, e instanceof BranchError && e.message.includes(pesan) ? pesan : (e as Error).message, pesan);
  }
};

async function bersihkan() {
  const cab = await prisma.branch.findMany({ where: { code: { startsWith: "UJICB" } }, select: { id: true } });
  const ids = cab.map((c) => c.id);
  await prisma.journal.deleteMany({ where: { branchId: { in: ids } } });
  await prisma.numberSequence.deleteMany({ where: { branchId: { in: ids } } });
  await prisma.userBranch.deleteMany({ where: { branchId: { in: ids } } });
  await prisma.accountMapping.deleteMany({ where: { branchId: { in: ids } } });
  await prisma.numberFormat.deleteMany({ where: { branchId: { in: ids } } });
  await prisma.warehouse.deleteMany({ where: { code: { startsWith: "UJICB" } } });
  await prisma.branch.deleteMany({ where: { id: { in: ids } } });
}

async function main() {
  await bersihkan();
  const asal = await prisma.branch.findFirstOrThrow({ where: { active: true }, orderBy: { id: "asc" } });
  const pembuat = await prisma.user.findFirstOrThrow({ where: { active: true }, orderBy: { id: "asc" } });
  const admin = await prisma.user.findMany({
    where: { active: true, role: { permissions: { has: "*" } } },
    select: { id: true },
  });
  const by = { userId: pembuat.id, from: asal.id };
  const baru = (over: Partial<Parameters<typeof createBranch>[1]> = {}) => ({
    code: "ujicb1",
    name: "Cabang Uji Satu",
    timezone: "Asia/Makassar",
    warehouseCode: "ujicbg1",
    warehouseName: "Gudang Uji Satu",
    ...over,
  });

  console.log("-- tambah");
  const hasil = await prisma.$transaction((tx) => createBranch(tx, baru(), by));
  const b = hasil.branch;
  cek("kode dijadikan huruf besar", b.code, "UJICB1");
  cek("zona waktu tersimpan", b.timezone, "Asia/Makassar");
  const gudang = await prisma.warehouse.findMany({ where: { branchId: b.id }, select: { code: true, name: true } });
  cek("gudang pertama dibuat", gudang, [{ code: "UJICBG1", name: "Gudang Uji Satu" }]);
  const peta = async (branchId: number) =>
    (await prisma.accountMapping.findMany({ where: { branchId }, orderBy: { key: "asc" } })).map(
      (m) => `${m.key}=${m.accountId}`,
    );
  cek("Setting Perkiraan sama dengan cabang asal", await peta(b.id), await peta(asal.id));
  cek("jumlah Setting Perkiraan dilaporkan", hasil.mappings, (await peta(asal.id)).length);
  const format = async (branchId: number) =>
    (await prisma.numberFormat.findMany({ where: { branchId }, orderBy: { code: "asc" } })).map(
      (f) => `${f.code}:${f.pattern}:${f.digits}:${f.reset}`,
    );
  cek("format nomor sama dengan cabang asal", await format(b.id), await format(asal.id));
  const akses = (await prisma.userBranch.findMany({ where: { branchId: b.id } })).map((u) => u.userId).sort();
  cek(
    "pembuat dan semua Admin diberi akses",
    akses,
    [...new Set([pembuat.id, ...admin.map((a) => a.id)])].sort((x, y) => x - y),
  );
  const nomor = await prisma.$transaction((tx) => nextNumber(tx, b, "KSR"));
  cek("nomor dokumen memakai kode cabang baru", nomor.includes("UJICB1"), true);

  console.log("-- ditolak");
  await tolak(
    "kode cabang kembar (beda huruf besar kecil)",
    () => prisma.$transaction((tx) => createBranch(tx, baru({ code: "UjiCb1", warehouseCode: "UJICBG9" }), by)),
    "Kode cabang",
  );
  await tolak(
    "kode gudang kembar",
    () => prisma.$transaction((tx) => createBranch(tx, baru({ code: "UJICB2", warehouseCode: "ujicbg1" }), by)),
    "Kode gudang",
  );
  cek("cabang yang ditolak tidak tersimpan", await prisma.branch.count({ where: { code: "UJICB2" } }), 0);
  await tolak(
    "zona waktu tidak dikenal",
    () =>
      prisma.$transaction((tx) =>
        createBranch(tx, baru({ code: "UJICB3", warehouseCode: "UJICBG3", timezone: "Europe/London" }), by),
      ),
    "Zona waktu",
  );
  await tolak(
    "nama kosong",
    () =>
      prisma.$transaction((tx) => createBranch(tx, baru({ code: "UJICB4", warehouseCode: "UJICBG4", name: "  " }), by)),
    "Nama cabang wajib",
  );
  await tolak(
    "kode berisi spasi",
    () => prisma.$transaction((tx) => createBranch(tx, baru({ code: "UJI CB5", warehouseCode: "UJICBG5" }), by)),
    "Kode 1 sampai 20",
  );

  console.log("-- ubah");
  const ubah = await prisma.$transaction((tx) =>
    updateBranch(tx, b.id, { name: " Cabang Uji ", timezone: "Asia/Jayapura" }),
  );
  cek(
    "nama dan zona waktu diubah selama belum ada transaksi",
    [ubah.name, ubah.timezone],
    ["Cabang Uji", "Asia/Jayapura"],
  );
  await prisma.journal.create({
    data: { number: "UJICB-J1", date: new Date(), refType: "UJI", branchId: b.id },
  });
  await tolak(
    "zona waktu terkunci sesudah ada transaksi",
    () => prisma.$transaction((tx) => updateBranch(tx, b.id, { name: "Cabang Uji", timezone: "Asia/Jakarta" })),
    "Zona waktu tidak bisa diganti",
  );
  const namaSaja = await prisma.$transaction((tx) =>
    updateBranch(tx, b.id, { name: "Cabang Uji Baru", timezone: "Asia/Jayapura" }),
  );
  cek("nama tetap bisa diubah sesudah ada transaksi", namaSaja.name, "Cabang Uji Baru");

  console.log("-- aktif");
  await tolak(
    "cabang yang sedang dipakai tidak bisa dinonaktifkan",
    () => prisma.$transaction((tx) => setBranchActive(tx, b.id, false, b.id)),
    "sedang Anda pakai",
  );
  const mati = await prisma.$transaction((tx) => setBranchActive(tx, b.id, false, asal.id));
  cek("cabang lain bisa dinonaktifkan", mati.active, false);
  const hidup = await prisma.$transaction((tx) => setBranchActive(tx, b.id, true, asal.id));
  cek("dan diaktifkan lagi", hidup.active, true);
  // cabang aktif terakhir: semua cabang lain dimatikan sementara di dalam transaksi yang dibatalkan
  await tolak(
    "cabang aktif terakhir tidak bisa dinonaktifkan",
    () =>
      prisma.$transaction(async (tx) => {
        await tx.branch.updateMany({ where: { id: { not: b.id } }, data: { active: false } });
        await setBranchActive(tx, b.id, false, asal.id);
      }),
    "cabang aktif terakhir",
  );
  cek(
    "cabang lain tetap aktif sesudahnya",
    (await prisma.branch.findUniqueOrThrow({ where: { id: asal.id } })).active,
    true,
  );
}

main()
  .catch((e) => {
    gagal++;
    console.error(e);
  })
  .finally(async () => {
    await bersihkan();
    console.log(gagal ? `GAGAL ${gagal} pemeriksaan` : "Semua pemeriksaan cabang lulus.");
    process.exitCode = gagal ? 1 : 0;
    await prisma.$disconnect();
  });
