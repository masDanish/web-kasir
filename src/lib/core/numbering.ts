import { Prisma } from "../../generated/prisma/client";
import { advisoryLock } from "./lock";
import { NUMBER_PIECES } from "./number-pattern";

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

  const { period, values } = periodOf(format.reset, branch, date);

  // satu perintah SQL, sehingga aman saat diminta bersamaan
  const [row] = await db.$queryRaw<{ lastNo: number }[]>`
    INSERT INTO "NumberSequence" ("branchId", "code", "period", "lastNo")
    VALUES (${branch.id}, ${code}, ${period}, 1)
    ON CONFLICT ("branchId", "code", "period")
    DO UPDATE SET "lastNo" = "NumberSequence"."lastNo" + 1
    RETURNING "lastNo"`;

  return fillPattern(format.pattern, { ...values, "[CNT]": String(row.lastNo).padStart(format.digits, "0") });
}

type Branch = { id: number; code: string; timezone: string };
const fillPattern = (pattern: string, values: Record<string, string>) =>
  Object.entries(values).reduce((s, [k, v]) => s.replaceAll(k, v), pattern);

/** Masa hitungan nomor yang memuat tanggal ini, dan isi tiap potongan polanya. */
function periodOf(reset: string, branch: Branch, date: Date) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: branch.timezone,
    year: "numeric",
    month: "2-digit",
  }).formatToParts(date);
  const year = parts.find((p) => p.type === "year")!.value;
  const month = parts.find((p) => p.type === "month")!.value;
  return {
    period: reset === "MONTHLY" ? `${year}-${month}` : reset === "YEARLY" ? year : "ALL",
    values: { "[DEPT]": branch.code, "[BLNTHN]": month + year.slice(2), "[BLN]": month, "[THN]": year },
  };
}

export type NumberFormat = { pattern: string; digits: number; reset: string };
/** Kesalahan yang ditampilkan ke pengguna. */
export class NumberError extends Error {}

/** Pesan kesalahan, atau null bila format sah. */
export function checkFormat({ pattern, digits, reset }: NumberFormat): string | null {
  if (!Number.isInteger(digits) || digits < 3 || digits > 10) return "Digit 3 sampai 10.";
  if (!["MONTHLY", "YEARLY", "NEVER"].includes(reset)) return "Pilihan ulang tidak valid.";
  if (pattern.length > 60) return "Format nomor maksimal 60 karakter.";
  if (pattern.split("[CNT]").length !== 2) return "Harus ada tepat satu nomor urut [CNT].";
  if (!pattern.includes("[DEPT]")) return "Wajib memuat kode cabang [DEPT], supaya nomor antar cabang tidak kembar.";
  const text = NUMBER_PIECES.reduce((s, p) => s.replaceAll(p.token, ""), pattern);
  if (!/^[A-Za-z0-9 ._/-]*$/.test(text))
    return "Teks pada format hanya huruf, angka, spasi, titik, garis bawah, garis miring, atau minus. Kode yang dikenal: [CNT], [DEPT], [BLNTHN], [BLN], [THN].";
  // tanpa penanda periode, nomor akan kembar setelah diulang
  const both = pattern.includes("[BLNTHN]");
  const hasYear = both || pattern.includes("[THN]");
  const hasMonth = both || pattern.includes("[BLN]");
  if (reset === "MONTHLY" && !(hasYear && hasMonth)) return "Ulang bulanan perlu bulan dan tahun.";
  if (reset === "YEARLY" && !hasYear) return "Ulang tahunan perlu tahun.";
  return null;
}

/** Nomor urut terbesar yang sudah dipakai dokumen pada masa hitungan ini menurut format itu; 0 = belum ada. */
async function highestUsed(tx: Prisma.TransactionClient, f: NumberFormat, branch: Branch, date: Date): Promise<number> {
  const { values } = periodOf(f.reset, branch, date);
  // bagian tanggal yang tidak ikut menentukan masa hitungan boleh berisi bulan atau tahun mana pun
  const any: Record<string, string> = { "[BLNTHN]": "\\d{4}", "[BLN]": "\\d{2}", "[THN]": "\\d{4}" };
  if (f.reset === "MONTHLY") Object.assign(any, values);
  if (f.reset === "YEARLY") {
    any["[BLNTHN]"] = `\\d{2}${values["[BLNTHN]"].slice(2)}`;
    any["[THN]"] = values["[THN]"];
  }
  const literal = (s: string) => s.replace(/[\\^$.*+?()[\]{}|-]/g, "\\$&");
  const regex = f.pattern
    .split(/(\[(?:CNT|DEPT|BLNTHN|BLN|THN)\])/)
    .map((p) => (p === "[CNT]" ? "(\\d{1,10})" : p === "[DEPT]" ? literal(branch.code) : (any[p] ?? literal(p))))
    .join("");
  const from = (table: string) => Prisma.sql`
    SELECT substring("number" from ${`^${regex}$`}) AS n FROM ${Prisma.raw(`"${table}"`)} WHERE "branchId" = ${branch.id}`;
  const tables = ["Document", "StockDocument", "Payment", "Journal", "CashTransaction"].map(from);
  const [r] = await tx.$queryRaw<{ n: bigint | null }[]>`
    SELECT MAX(n::bigint) AS n FROM (${Prisma.join(tables, " UNION ALL ")}) x WHERE n IS NOT NULL`;
  return Number(r.n ?? 0);
}

/** Nomor terakhir masa hitungan yang sedang berjalan, tanpa mengubah apa pun. */
export async function lastNumbers(
  db: Prisma.TransactionClient,
  branch: Branch,
  formats: { code: string; reset: string }[],
  now = new Date(),
): Promise<Map<string, number>> {
  const rows = await db.numberSequence.findMany({ where: { branchId: branch.id } });
  return new Map(
    formats.map(({ code, reset }) => [
      code,
      rows.find((r) => r.code === code && r.period === periodOf(reset, branch, now).period)?.lastNo ?? 0,
    ]),
  );
}
/** Contoh nomor berikutnya, untuk ditampilkan. */
export const sampleNumber = (f: NumberFormat, branch: Branch, no: number, now = new Date()) =>
  fillPattern(f.pattern, {
    ...periodOf(f.reset, branch, now).values,
    "[CNT]": String(no).padStart(f.digits, "0"),
  });

/**
 * Simpan format dan No Terakhir satu jenis transaksi. lastNo null = nomor terakhir dibiarkan.
 * No Terakhir tidak boleh di bawah nomor yang sudah dipakai, supaya tidak ada nomor kembar.
 */
export async function saveNumberFormat(
  tx: Prisma.TransactionClient,
  branch: Branch,
  code: string,
  f: NumberFormat,
  lastNo: number | null,
  now = new Date(),
): Promise<void> {
  if (!TYPES.some((t) => t[0] === code)) throw new NumberError("Jenis transaksi tidak dikenal.");
  const bad = checkFormat(f);
  if (bad) throw new NumberError(bad);
  if (lastNo !== null && (!Number.isInteger(lastNo) || lastNo < 0 || lastNo > 999_999_999))
    throw new NumberError("No Terakhir 0 sampai 999.999.999.");
  await advisoryLock(tx, `nomor:${branch.id}`);
  const saved = await tx.numberFormat.findMany({ where: { branchId: branch.id } });
  const twin = TYPES.find(
    ([c]) => c !== code && (saved.find((s) => s.code === c) ?? defaultFormat(c)).pattern === f.pattern,
  );
  if (twin) throw new NumberError(`Format sama dengan ${twin[1]}. Bedakan teksnya.`);

  // baris hitungannya dikunci dulu: transaksi yang sedang memakai nomor ditunggu selesai
  const { period } = periodOf(f.reset, branch, now);
  const [row] = await tx.$queryRaw<{ lastNo: number }[]>`
    INSERT INTO "NumberSequence" ("branchId", "code", "period", "lastNo") VALUES (${branch.id}, ${code}, ${period}, 0)
    ON CONFLICT ("branchId", "code", "period") DO UPDATE SET "lastNo" = "NumberSequence"."lastNo" RETURNING "lastNo"`;
  const used = await highestUsed(tx, f, branch, now);
  if (lastNo !== null && lastNo < used)
    throw new NumberError(
      `Nomor ${sampleNumber(f, branch, used, now)} sudah dipakai. No Terakhir paling kecil ${used}, supaya tidak ada nomor kembar.`,
    );
  await tx.numberSequence.update({
    where: { branchId_code_period: { branchId: branch.id, code, period } },
    data: { lastNo: lastNo ?? Math.max(row.lastNo, used) },
  });
  await tx.numberFormat.upsert({
    where: { branchId_code: { branchId: branch.id, code } },
    update: { pattern: f.pattern, digits: f.digits, reset: f.reset },
    create: { branchId: branch.id, code, pattern: f.pattern, digits: f.digits, reset: f.reset },
  });
}
