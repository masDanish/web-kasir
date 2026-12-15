import type { Prisma } from "@/generated/prisma/client";
import { checkCode } from "@/lib/core/party";

type Tx = Prisma.TransactionClient;

/** Zona waktu cabang. Batas hari, nomor bulanan, dan laporan mengikuti zona ini. */
export const TIMEZONES = [
  ["Asia/Jakarta", "WIB (Asia/Jakarta)"],
  ["Asia/Makassar", "WITA (Asia/Makassar)"],
  ["Asia/Jayapura", "WIT (Asia/Jayapura)"],
] as const;
const ZONES: readonly string[] = TIMEZONES.map(([z]) => z);
export const zoneLabel = (z: string) => TIMEZONES.find(([k]) => k === z)?.[1] ?? z;

export class BranchError extends Error {}

export type NewBranch = {
  code: string;
  name: string;
  timezone: string;
  warehouseCode: string;
  warehouseName: string;
};

function checkName(name: string, what: string) {
  if (!name) throw new BranchError(`Nama ${what} wajib diisi.`);
  if (name.length > 100) throw new BranchError(`Nama ${what} maksimal 100 karakter.`);
}
function checkZone(timezone: string) {
  if (!ZONES.includes(timezone)) throw new BranchError("Zona waktu tidak dikenal.");
}

/**
 * Cabang baru beserta gudang pertamanya. Setting Perkiraan dan format Nomor Transaksi disalin dari cabang `from`,
 * supaya akun Transfer Antar Cabang sama di kedua cabang dan transaksi langsung bisa disimpan.
 * Pembuatnya dan semua pengguna ber-role Admin diberi akses ke cabang ini; pengguna lain diatur di menu Pengguna.
 */
export async function createBranch(tx: Tx, input: NewBranch, by: { userId: number; from: number }) {
  const code = input.code.trim().toUpperCase();
  const name = input.name.trim();
  const warehouseCode = input.warehouseCode.trim().toUpperCase();
  const warehouseName = input.warehouseName.trim();
  const bad = checkCode(code) ?? checkCode(warehouseCode);
  if (bad) throw new BranchError(bad);
  checkName(name, "cabang");
  checkName(warehouseName, "gudang");
  checkZone(input.timezone);
  if (await tx.branch.findFirst({ where: { code: { equals: code, mode: "insensitive" } } }))
    throw new BranchError(`Kode cabang "${code}" sudah dipakai.`);
  if (await tx.warehouse.findFirst({ where: { code: { equals: warehouseCode, mode: "insensitive" } } }))
    throw new BranchError(`Kode gudang "${warehouseCode}" sudah dipakai (kode gudang unik di semua cabang).`);

  const branch = await tx.branch.create({ data: { code, name, timezone: input.timezone } });
  await tx.warehouse.create({ data: { code: warehouseCode, name: warehouseName, branchId: branch.id } });
  const mappings = await tx.accountMapping.findMany({ where: { branchId: by.from } });
  await tx.accountMapping.createMany({
    data: mappings.map((m) => ({ branchId: branch.id, key: m.key, accountId: m.accountId })),
  });
  const formats = await tx.numberFormat.findMany({ where: { branchId: by.from } });
  await tx.numberFormat.createMany({
    data: formats.map((f) => ({
      branchId: branch.id,
      code: f.code,
      pattern: f.pattern,
      digits: f.digits,
      reset: f.reset,
    })),
  });
  const admins = await tx.user.findMany({
    where: { active: true, role: { permissions: { has: "*" } } },
    select: { id: true },
  });
  await tx.userBranch.createMany({
    data: [...new Set([by.userId, ...admins.map((a) => a.id)])].map((userId) => ({ userId, branchId: branch.id })),
    skipDuplicates: true,
  });
  return { branch, mappings: mappings.length, formats: formats.length };
}

/** Apakah cabang sudah punya transaksi. Zona waktunya tidak boleh diganti lagi karena batas hari dokumen lama bergeser. */
export async function branchUsed(tx: Tx, branchId: number) {
  const counts = await Promise.all([
    tx.document.count({ where: { branchId } }),
    tx.stockDocument.count({ where: { branchId } }),
    tx.journal.count({ where: { branchId } }),
    tx.payment.count({ where: { branchId } }),
    tx.cashTransaction.count({ where: { branchId } }),
    tx.cashierShift.count({ where: { branchId } }),
  ]);
  return counts.some((n) => n > 0);
}

/** Kode cabang tidak diubah: dipakai di nomor dokumen yang sudah terbit. */
export async function updateBranch(tx: Tx, id: number, input: { name: string; timezone: string }) {
  const name = input.name.trim();
  checkName(name, "cabang");
  checkZone(input.timezone);
  const row = await tx.branch.findUnique({ where: { id } });
  if (!row) throw new BranchError("Cabang tidak ditemukan.");
  if (row.timezone !== input.timezone && (await branchUsed(tx, id)))
    throw new BranchError("Zona waktu tidak bisa diganti karena cabang ini sudah punya transaksi.");
  return tx.branch.update({ where: { id }, data: { name, timezone: input.timezone } });
}

/** Cabang tidak dihapus, hanya dinonaktifkan. Cabang yang sedang dipakai dan cabang aktif terakhir tidak bisa. */
export async function setBranchActive(tx: Tx, id: number, active: boolean, current: number) {
  const row = await tx.branch.findUnique({ where: { id } });
  if (!row) throw new BranchError("Cabang tidak ditemukan.");
  if (!active) {
    if (id === current)
      throw new BranchError("Cabang yang sedang Anda pakai tidak bisa dinonaktifkan. Pindah cabang dulu.");
    if ((await tx.branch.count({ where: { active: true, id: { not: id } } })) === 0)
      throw new BranchError("Tidak bisa dinonaktifkan: ini cabang aktif terakhir.");
  }
  return tx.branch.update({ where: { id }, data: { active } });
}
