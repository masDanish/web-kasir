// Uji shift kasir, Modul 5 Tugas 3. Data uji berawalan "UJI5" dan dihapus otomatis.
//   npx tsx prisma/uji/test-shift.ts
import "dotenv/config";
import { Prisma, type PayMethod } from "../../src/generated/prisma/client";
import { PosError } from "../../src/lib/pos/pos-pricing";
import { prisma } from "../../src/lib/core/prisma";
import {
  addDrawerEntry,
  closeShift,
  findOpenShift,
  lockOpenShift,
  openShift,
  readMoney,
  shiftSummary,
} from "../../src/lib/pos/shift";

const D = Prisma.Decimal;
let gagal = 0;
function cek(nama: string, hasil: unknown, harapan: unknown) {
  const ok = String(hasil) === String(harapan);
  if (!ok) gagal++;
  console.log(`${ok ? "OK   " : "GAGAL"} ${nama}: ${hasil}${ok ? "" : ` (seharusnya ${harapan})`}`);
}
async function tolak(nama: string, fn: () => unknown, potongan: string) {
  try {
    await fn();
    gagal++;
    console.log(`GAGAL ${nama}: seharusnya ditolak`);
  } catch (e) {
    const ok = e instanceof PosError && e.message.includes(potongan);
    if (!ok) gagal++;
    console.log(
      `${ok ? "OK   " : "GAGAL"} ${nama}: ${e instanceof PosError ? e.message : `BUKAN PosError: ${String(e)}`}`,
    );
  }
}

async function bersihkan() {
  const user = { username: { startsWith: "uji5" } };
  await prisma.payment.deleteMany({ where: { user } });
  await prisma.document.deleteMany({ where: { user } });
  await prisma.cashDrawerEntry.deleteMany({ where: { shift: { user } } });
  await prisma.cashierShift.deleteMany({ where: { user } });
  await prisma.user.deleteMany({ where: user });
  await prisma.role.deleteMany({ where: { name: { startsWith: "UJI5" } } });
}

async function main() {
  await bersihkan();
  const branch = await prisma.branch.findFirstOrThrow({ where: { active: true }, orderBy: { id: "asc" } });
  const role = await prisma.role.create({ data: { name: "UJI5-kasir", permissions: [] } });
  // hash palsu: akun ini tidak bisa dipakai login
  const u = await prisma.user.create({ data: { username: "uji5a", passwordHash: "-", roleId: role.id } });
  const v = await prisma.user.create({ data: { username: "uji5b", passwordHash: "-", roleId: role.id } });
  const A = { branchId: branch.id, userId: u.id };
  const B = { branchId: branch.id, userId: v.id };
  const uang = (s: string) => new D(s);
  const laci = (kind: "IN" | "OUT", amount: string) =>
    prisma.$transaction((tx) => addDrawerEntry(tx, { ...A, kind, amount: uang(amount), takenBy: null, note: "UJI5" }));
  const tutup = (who: typeof A, amount: string) =>
    prisma.$transaction((tx) => closeShift(tx, { ...who, closingCash: uang(amount), note: null }));

  // tanpa shift
  await tolak(
    "jual tanpa shift",
    () => prisma.$transaction((tx) => lockOpenShift(tx, A.branchId, A.userId, "SHARE")),
    "Belum ada shift",
  );
  await tolak("kas laci tanpa shift", () => laci("IN", "1000"), "Belum ada shift");
  await tolak("tutup tanpa shift", () => tutup(A, "0"), "Belum ada shift");

  // buka serentak
  const buka = await Promise.allSettled(
    [1, 2, 3, 4, 5].map(() => prisma.$transaction((tx) => openShift(tx, { ...A, openingCash: uang("100000") }))),
  );
  cek("5 permintaan buka serentak: berhasil", buka.filter((r) => r.status === "fulfilled").length, 1);
  cek("shift terbuka di database", await prisma.cashierShift.count({ where: { ...A, closedAt: null } }), 1);
  await prisma.$transaction((tx) => openShift(tx, { ...B, openingCash: uang("0") }));
  cek("kasir lain tetap bisa buka", (await findOpenShift(prisma, B.branchId, B.userId)) !== null, true);

  // pembayaran: tunai 50.000 (diterima 100.000), QRIS 20.000, pembatalan tunai 5.000
  const shift = (await findOpenShift(prisma, A.branchId, A.userId))!;
  const bayar = (
    n: number,
    method: PayMethod,
    amount: string,
    o: { direction?: "IN" | "OUT"; tendered?: string } = {},
  ) =>
    prisma.payment.create({
      data: { number: `UJI5-${n}`, method, amount, ...o, shiftId: shift.id, branchId: branch.id, userId: u.id },
    });
  await bayar(1, "CASH", "50000", { tendered: "100000" });
  await bayar(2, "QRIS", "20000");
  await bayar(3, "CASH", "5000", { direction: "OUT" });
  await laci("IN", "30000");
  await laci("OUT", "10000.50");

  const s = await shiftSummary(prisma, shift.id);
  cek("tunai bersih (tanpa kembalian, dikurangi batal)", s.cashSales.toFixed(2), "45000.00");
  cek("kas masuk / keluar", `${s.drawerIn.toFixed(2)} / ${s.drawerOut.toFixed(2)}`, "30000.00 / 10000.50");
  cek("QRIS tidak masuk laci", s.nonCash.map((n) => `${n.method} ${n.amount.toFixed(2)}`).join(), "QRIS 20000.00");
  cek("kas seharusnya", s.expectedCash.toFixed(2), "164999.50");
  await tolak("kas keluar melebihi isi laci", () => laci("OUT", "164999.51"), "melebihi");

  // dua kas keluar serentak tidak boleh membuat laci minus
  const dua = await Promise.allSettled([laci("OUT", "100000"), laci("OUT", "100000")]);
  cek("dua kas keluar serentak: berhasil", dua.filter((r) => r.status === "fulfilled").length, 1);

  // transaksi ditahan
  const draf = await prisma.document.create({
    data: { number: "UJI5-DRAF", type: "POS_SALE", ...A, shiftId: shift.id },
  });
  await tolak("tutup saat ada transaksi ditahan", () => tutup(A, "64999.50"), "1 transaksi ditahan");
  await prisma.document.delete({ where: { id: draf.id } });

  // tutup
  const r = await tutup(A, "64000");
  cek("selisih = fisik - seharusnya", r.difference.toFixed(2), "-999.50");
  cek(
    "tersimpan",
    `${r.shift.expectedCash!.toFixed(2)} ${r.shift.closingCash!.toFixed(2)} ${r.shift.closedAt !== null}`,
    "64999.50 64000.00 true",
  );
  await tolak("tutup dua kali", () => tutup(A, "64000"), "Belum ada shift");
  await tolak("kas laci setelah tutup", () => laci("IN", "1"), "Belum ada shift");
  cek("shift kasir lain tidak ikut tertutup", (await findOpenShift(prisma, B.branchId, B.userId)) !== null, true);
  cek(
    "bisa buka shift baru",
    (await prisma.$transaction((tx) => openShift(tx, { ...A, openingCash: uang("0") }))).closedAt,
    null,
  );

  // isian uang
  cek("uang 150000.5", readMoney("150000.5", "Uang").toFixed(2), "150000.50");
  for (const x of ["", "100.000", "1e5", "-5", "abc", "0"])
    await tolak(`uang "${x}"`, () => readMoney(x, "Uang"), "Uang");
  cek("nol boleh bila diizinkan", readMoney("0", "Uang", { allowZero: true }).toFixed(2), "0.00");

  await bersihkan();
  console.log("Data uji dihapus.");
  console.log(gagal === 0 ? "SEMUA LULUS" : `${gagal} GAGAL`);
  process.exitCode = gagal === 0 ? 0 : 1;
}

main()
  .catch(async (e) => {
    console.error(e);
    await bersihkan().catch(() => undefined);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
