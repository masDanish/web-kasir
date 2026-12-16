// Kode otomatis untuk supplier, pelanggan, dan sales yang kodenya dikosongkan. Berlaku untuk semua cabang.
import type { Prisma } from "../../generated/prisma/client";
import { advisoryLock } from "./lock";

type Db = Prisma.TransactionClient;
export const AUTO_CODES = {
  supplier: { label: "Supplier", pattern: "SP[CNT]" },
  customer: { label: "Pelanggan", pattern: "PL[CNT]" },
  salesperson: { label: "Sales", pattern: "SL[CNT]" },
} as const;
export type AutoKind = keyof typeof AUTO_CODES;
export const AUTO_KINDS = Object.keys(AUTO_CODES) as AutoKind[];
export type AutoFormat = { pattern: string; digits: number; lastNo: number };
export const MAX_LAST_NO = 999_999_999;
const KEY = "kode-master";

/** Pesan kesalahan, atau null bila format sah. Kode hasilnya harus lolos checkCode (maksimal 20 karakter). */
export function checkAutoFormat({ pattern, digits, lastNo }: AutoFormat): string | null {
  if (pattern.split("[CNT]").length !== 2) return "Pola harus memuat [CNT] tepat satu kali.";
  if (!/^[A-Za-z0-9._/-]{0,11}$/.test(pattern.replace("[CNT]", "")))
    return "Selain [CNT], pola hanya huruf, angka, titik, garis bawah, garis miring, atau minus, maksimal 11 karakter.";
  if (!Number.isInteger(digits) || digits < 1 || digits > 9) return "Jumlah digit 1 sampai 9.";
  if (!Number.isInteger(lastNo) || lastNo < 0 || lastNo > MAX_LAST_NO) return "Nomor terakhir tidak valid.";
  return null;
}

export const codeOf = (f: AutoFormat, no: number) => f.pattern.replace("[CNT]", String(no).padStart(f.digits, "0"));

export async function readAutoFormats(db: Pick<Db, "setting">): Promise<Record<AutoKind, AutoFormat>> {
  const saved = ((await db.setting.findUnique({ where: { key: KEY } }))?.value ?? {}) as Partial<
    Record<AutoKind, AutoFormat>
  >;
  return Object.fromEntries(
    AUTO_KINDS.map((k) => {
      const f = saved[k];
      return [k, f && checkAutoFormat(f) === null ? f : { pattern: AUTO_CODES[k].pattern, digits: 4, lastNo: 0 }];
    }),
  ) as Record<AutoKind, AutoFormat>;
}

const write = (tx: Db, value: Record<AutoKind, AutoFormat>) =>
  tx.setting.upsert({ where: { key: KEY }, update: { value }, create: { key: KEY, value } });

/** Simpan format satu jenis. Pola tiap jenis tidak boleh sama, supaya kodenya bisa dibedakan. */
export async function saveAutoFormat(tx: Db, kind: AutoKind, format: AutoFormat): Promise<string | null> {
  await advisoryLock(tx, KEY);
  const bad = checkAutoFormat(format);
  if (bad) return bad;
  const all = await readAutoFormats(tx);
  const twin = AUTO_KINDS.find((k) => k !== kind && all[k].pattern.toLowerCase() === format.pattern.toLowerCase());
  if (twin) return `Pola sama dengan ${AUTO_CODES[twin].label}.`;
  await write(tx, { ...all, [kind]: format });
  return null;
}

/** Kode berikutnya yang belum dipakai. Dipanggil di dalam transaksi yang menyimpan datanya. */
export async function nextAutoCode(tx: Db, kind: AutoKind): Promise<string> {
  await advisoryLock(tx, KEY);
  const all = await readAutoFormats(tx);
  const f = all[kind];
  // kode yang sudah diketik sendiri dilewati, seratus calon sekali tanya
  for (let from = f.lastNo + 1; ; from += 100) {
    const codes = Array.from({ length: 100 }, (_, i) => codeOf(f, from + i));
    const where = { code: { in: codes, mode: "insensitive" as const } };
    const select = { code: true } as const;
    const used = new Set(
      (kind === "supplier"
        ? await tx.supplier.findMany({ where, select })
        : kind === "customer"
          ? await tx.customer.findMany({ where, select })
          : await tx.salesperson.findMany({ where, select })
      ).map((r) => r.code.toLowerCase()),
    );
    const i = codes.findIndex((c) => !used.has(c.toLowerCase()));
    if (i < 0) continue;
    await write(tx, { ...all, [kind]: { ...f, lastNo: from + i } });
    return codes[i];
  }
}
