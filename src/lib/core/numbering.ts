import type { Prisma } from "../../generated/prisma/client";

// [kode, nama, singkatan bawaan]
export const TYPES = [
  ["KSR", "Kasir", "KSR"],
  ["JL", "Penjualan", "JL"],
  ["OJ", "Pesanan jual", "PJ"],
  ["RJ", "Retur jual", "RJ"],
  ["BL", "Pembelian", "BL"],
  ["OB", "Pesanan beli", "PB"],
  ["RB", "Retur beli", "RB"],
  ["BH", "Bayar hutang", "BH"],
  ["BP", "Bayar piutang", "BP"],
  ["IM", "Item masuk", "PN"],
  ["IK", "Item keluar", "IK"],
  ["TR", "Transfer gudang", "TRF"],
  ["OP", "Stok opname", "OP"],
  ["TP", "Tukar poin", "TP"],
  ["KASI", "Kas masuk", "KSIN"],
  ["KASO", "Kas keluar", "KASO"],
  ["KASTR", "Transfer kas", "KASTR"],
  ["JUR", "Jurnal", "JUR"],
  ["SA", "Saldo awal item", "SA"],
  ["SAH", "Saldo awal hutang", "SAH"],
  ["SAP", "Saldo awal piutang", "SAP"],
] as const;

export function defaultFormat(code: string) {
  const short = TYPES.find((t) => t[0] === code)?.[2] ?? code;
  return { pattern: `[CNT]/${short}/[DEPT]/[BLNTHN]`, digits: 4, reset: "MONTHLY" };
}

export async function nextNumber(
  db: Prisma.TransactionClient,
  branch: { id: number; code: string; timezone: string },
  code: string,
  date = new Date(),
) {
  const format =
    (await db.numberFormat.findUnique({
      where: { branchId_code: { branchId: branch.id, code } },
    })) ?? defaultFormat(code);

  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: branch.timezone,
    year: "numeric",
    month: "2-digit",
  }).formatToParts(date);
  const year = parts.find((p) => p.type === "year")!.value;
  const month = parts.find((p) => p.type === "month")!.value;
  const period = format.reset === "MONTHLY" ? `${year}-${month}` : format.reset === "YEARLY" ? year : "ALL";

  // satu perintah SQL, sehingga aman saat diminta bersamaan
  const [row] = await db.$queryRaw<{ lastNo: number }[]>`
    INSERT INTO "NumberSequence" ("branchId", "code", "period", "lastNo")
    VALUES (${branch.id}, ${code}, ${period}, 1)
    ON CONFLICT ("branchId", "code", "period")
    DO UPDATE SET "lastNo" = "NumberSequence"."lastNo" + 1
    RETURNING "lastNo"`;

  return format.pattern
    .replaceAll("[CNT]", String(row.lastNo).padStart(format.digits, "0"))
    .replaceAll("[DEPT]", branch.code)
    .replaceAll("[BLNTHN]", month + year.slice(2))
    .replaceAll("[BLN]", month)
    .replaceAll("[THN]", year);
}
