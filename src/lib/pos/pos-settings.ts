// Pengaturan kasir per cabang: struk, pajak, dan tipe layar pelanggan. Disimpan di tabel Setting, kunci "pos:<branchId>".
import type { Prisma } from "../../generated/prisma/client";
import { COLS } from "./display-layout";
import { listDisplayTypes } from "./display-types";
import { PosError } from "./pos-pricing";
import type { TaxMode } from "../catalog/pricing";

export const TAX_MODES: TaxMode[] = ["NONE", "EXCLUDE", "INCLUDE"];
export const PAPERS = [58, 80] as const;
export type PosSettings = {
  paper: (typeof PAPERS)[number]; // lebar kertas (mm)
  copies: number; // lembar per cetak
  autoPrint: boolean; // cetak begitu pembayaran selesai
  showSales: boolean;
  header: string; // baris tambahan di bawah alamat
  footer: string;
  taxMode: TaxMode;
  taxRate: string; // persen
  showCustomer: boolean;
  feed: number; // baris kosong di akhir struk, supaya teks terakhir tidak terpotong alat pemotong
  displayType: string; // id tipe layar pelanggan, "" = bawaan
  displayOn: boolean; // tombol dan jendela layar pelanggan
  displayText1: string; // dua baris teks saat tidak ada transaksi; keduanya kosong = teks milik tipenya
  displayText2: string;
  logo: boolean; // cetak logo struk (AppImage kunci receiptLogoKey)
  logoWidth: number; // mm; tingginya mengikuti perbandingan gambarnya
  roundingLabel: string; // tulisan baris pembulatan di struk
};
export const LOGO_WIDTH = { min: 10, max: 70 };
export const receiptLogoKey = (branchId: number) => `struk:${branchId}`;

/** Alamat logo struk cabang ini, atau null bila dimatikan atau belum diunggah. */
export async function receiptLogo(
  db: Prisma.TransactionClient,
  branchId: number,
  settings: Pick<PosSettings, "logo">,
): Promise<string | null> {
  if (!settings.logo) return null;
  const row = await db.appImage.findUnique({
    where: { key: receiptLogoKey(branchId) },
    select: { updatedAt: true },
  });
  return row && `/api/perusahaan/logo?struk=1&v=${row.updatedAt.getTime()}`;
}

export const DEFAULT_POS_SETTINGS: PosSettings = {
  paper: 58,
  copies: 1,
  autoPrint: true,
  showSales: false,
  header: "",
  footer: "Terima kasih",
  taxMode: "NONE",
  taxRate: "0",
  showCustomer: true,
  feed: 0,
  displayType: "",
  displayOn: true,
  displayText1: "",
  displayText2: "",
  logo: false,
  logoWidth: 25,
  roundingLabel: "Pembulatan",
};
const MAX_TEXT = 200;
const MAX_LINES = 5;
export const MAX_FEED = 15;

const keyOf = (branchId: number) => `pos:${branchId}`;

/** Periksa isian formulir. */
export function parsePosSettings(raw: Record<string, unknown>): PosSettings {
  const text = (v: unknown, label: string) => {
    const t = (typeof v === "string" ? v : "").replace(/\r\n?/g, "\n").trim();
    if (t.length > MAX_TEXT || t.split("\n").length > MAX_LINES)
      throw new PosError(`${label} maksimal ${MAX_LINES} baris dan ${MAX_TEXT} huruf.`);
    return t;
  };
  const paper = PAPERS.find((p) => String(p) === String(raw.paper));
  if (!paper) throw new PosError("Pilih lebar kertas 58 atau 80 mm.");
  const copies = Number(raw.copies);
  if (!Number.isInteger(copies) || copies < 1 || copies > 3) throw new PosError("Jumlah lembar harus 1 sampai 3.");
  const feed = Number(raw.feed ?? 0);
  if (!Number.isInteger(feed) || feed < 0 || feed > MAX_FEED)
    throw new PosError(`Baris kosong di akhir struk harus 0 sampai ${MAX_FEED}.`);
  const taxMode = TAX_MODES.find((m) => m === raw.taxMode);
  if (!taxMode) throw new PosError("Pilih cara menghitung pajak.");
  const rate = String(raw.taxRate ?? "")
    .trim()
    .replace(",", ".");
  if (taxMode !== "NONE" && (!/^\d{1,3}(\.\d{1,2})?$/.test(rate) || Number(rate) <= 0 || Number(rate) > 100)) {
    throw new PosError("Tarif pajak harus lebih dari 0 sampai 100, contoh 11.");
  }
  const line = (v: unknown, label: string, max: number) => {
    const t = (typeof v === "string" ? v : "").trim();
    if (t.length > max || /[\r\n]/.test(t)) throw new PosError(`${label} maksimal ${max} huruf dalam satu baris.`);
    return t;
  };
  const logoWidth = Number(raw.logoWidth ?? DEFAULT_POS_SETTINGS.logoWidth);
  if (!Number.isInteger(logoWidth) || logoWidth < LOGO_WIDTH.min || logoWidth > LOGO_WIDTH.max)
    throw new PosError(`Lebar logo harus ${LOGO_WIDTH.min} sampai ${LOGO_WIDTH.max} mm.`);
  const on = (v: unknown) => v === true || v === "on";
  return {
    paper,
    copies,
    displayOn: on(raw.displayOn),
    displayText1: line(raw.displayText1, "Teks layar pelanggan", COLS.max),
    displayText2: line(raw.displayText2, "Teks layar pelanggan", COLS.max),
    logo: on(raw.logo),
    logoWidth,
    roundingLabel: line(raw.roundingLabel, "Label pembulatan", 20) || DEFAULT_POS_SETTINGS.roundingLabel,
    taxMode,
    taxRate: taxMode === "NONE" ? "0" : rate,
    autoPrint: raw.autoPrint === true || raw.autoPrint === "on",
    showSales: raw.showSales === true || raw.showSales === "on",
    showCustomer: raw.showCustomer === true || raw.showCustomer === "on",
    feed,
    header: text(raw.header, "Teks atas"),
    footer: text(raw.footer, "Teks bawah"),
    displayType: typeof raw.displayType === "string" ? raw.displayType.slice(0, 40) : "",
  };
}

export async function readPosSettings(db: Prisma.TransactionClient, branchId: number): Promise<PosSettings> {
  const row = await db.setting.findUnique({ where: { key: keyOf(branchId) } });
  if (!row) return DEFAULT_POS_SETTINGS;
  // isi yang rusak harus terlihat, bukan diam-diam menjadi "tanpa pajak"
  return parsePosSettings({ ...DEFAULT_POS_SETTINGS, ...(row.value as Record<string, unknown>) });
}

export async function savePosSettings(
  db: Prisma.TransactionClient,
  branchId: number,
  value: PosSettings,
): Promise<void> {
  if (value.taxMode !== "NONE" && !(await db.accountMapping.findFirst({ where: { branchId, key: "KSR_PAJAK" } }))) {
    throw new PosError("Akun pajak kasir belum diatur. Isi Setting Perkiraan, bagian Kasir, baris Pajak.");
  }
  if (value.displayType && !(await listDisplayTypes(db)).some((t) => t.id === value.displayType))
    throw new PosError("Tipe layar pelanggan tidak ditemukan.");
  await db.setting.upsert({
    where: { key: keyOf(branchId) },
    update: { value },
    create: { key: keyOf(branchId), value },
  });
}
