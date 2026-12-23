// Pengaturan Umum (Setting kunci "umum"), berlaku untuk semua cabang.
import { cache } from "react";
import { prisma } from "./prisma";

export const APP_NAME = "Kasirin"; // bawaan; bisa diganti di Pengaturan Umum
export const PAGE_SIZES = [10, 20, 50, 100];
export const DEFAULT_PAGE_SIZE = 20;

export type General = {
  appName: string;
  pageSize: number;
  /** jatuh tempo (hari) untuk supplier dan pelanggan yang terminnya 0 */
  dueDaysPurchase: number;
  dueDaysSale: number;
  /** total nota dibulatkan ke atas ke kelipatan ini; 0 = tanpa pembulatan */
  roundTo: number;
  stockCheck: StockCheck;
  /** beri tahu saat harga jual di bawah harga pokok */
  warnBelowCost: boolean;
  /** hutang dan piutang muncul di dashboard sekian hari sebelum jatuh tempo */
  remindDays: number;
  /**
   * Pajak bawaan formulir pembelian baru (pesanan, faktur tanpa pesanan, retur tanpa faktur), seperti
   * "Pajak Pada Menu Pembelian" di iPOS. Tetap bisa diubah per dokumen. Bawaannya tanpa pajak.
   */
  purchaseTaxMode: TaxMode;
  purchaseTaxRate: string; // persen, maksimal 2 desimal; "11" untuk 11/12 x 12% (barang bukan mewah)
  /**
   * Pajak bawaan pesanan dan faktur penjualan baru ("Pajak Pada Menu Penjualan" di iPOS). "POS" = sama dengan
   * pajak kasir cabang itu, seperti sebelum pengaturan ini ada. Tetap bisa diubah per dokumen.
   */
  salesTaxMode: TaxMode | "POS";
  salesTaxRate: string;
  /** memilih pelanggan langsung mengisi sales pelanggan itu ("Pilih Customer langsung tampil Sales"); bawaan mati */
  salesFromCustomer: boolean;
  /**
   * "Penentuan Harga Jual dari Pengaturan" di iPOS: bila menyala, cara harga tiap menu mengikuti pengaturan ini,
   * bukan cara harga di master item. Bawaan mati. Cara hitungnya [perlu dicek di iPOS].
   */
  priceFromSettings: boolean;
  priceModes: Record<PriceMenu, PriceMode>;
  /** "Login Kantor" di iPOS: cabang yang langsung dibuka pengguna ber-login "Sesuai Pengaturan Umum"; 0 = belum diatur */
  loginBranchId: number;
  /** Paling banyak barang yang ditampilkan pencarian item di transaksi. */
  searchLimit: number;
  /** Gambar, merek, dan keterangan item di layar transaksi. */
  showImage: boolean;
  showBrand: boolean;
  showInfo: boolean;
  /** Pencarian item: satu baris per item, atau satu baris untuk tiap satuannya. */
  itemRows: ItemRows;
  /** Daftar Item bawaannya hanya menampilkan yang aktif dan dijual. */
  sellableList: boolean;
  /** Pilihan pelanggan diurutkan menurut nama atau kode. */
  customerBy: CustomerBy;
  /** Tanya dulu sebelum pelanggan diganti saat daftar barang sudah terisi. */
  confirmCustomer: boolean;
  opnameModel: OpnameModel;
  /** Cetakan retur penjualan: kertas dokumen, atau kertas struk kasir. */
  returnPaper: "DOC" | "RECEIPT";
  /** Nama, alamat, dan telepon di cetakan: Data Perusahaan, atau cabang dengan alamat gudang pertamanya. */
  companySource: "COMPANY" | "BRANCH";
};
export const SEARCH_LIMITS = [10, 20, 30, 50, 100];
export const ITEM_ROWS = [
  { value: "ITEM", label: "Satu baris per item" },
  { value: "UNIT", label: "Satu baris untuk tiap satuan" },
] as const;
export type ItemRows = (typeof ITEM_ROWS)[number]["value"];
export const CUSTOMER_BY = [
  { value: "NAME", label: "Nama" },
  { value: "CODE", label: "Kode" },
] as const;
export type CustomerBy = (typeof CUSTOMER_BY)[number]["value"];
export const OPNAME_MODELS = [
  { value: "ALL", label: "Lembar berisi semua barang yang punya stok" },
  { value: "SCAN", label: "Lembar kosong, barang dipindai satu per satu" },
  { value: "SCAN_SAVE", label: "Pindai dan langsung simpan per barang" },
] as const;
export type OpnameModel = (typeof OPNAME_MODELS)[number]["value"];
export const RETURN_PAPERS = [
  { value: "DOC", label: "Kertas dokumen (A4 atau ½ A4)" },
  { value: "RECEIPT", label: "Kertas struk kasir (58 atau 80 mm)" },
] as const;
export const COMPANY_SOURCES = [
  { value: "COMPANY", label: "Data Perusahaan" },
  { value: "BRANCH", label: "Cabang, dengan alamat gudang pertamanya" },
] as const;
/** Pembulatan seperti pilihan di iPOS; selain ini memakai angka sendiri (Custom). */
export const ROUND_MODES = [
  { value: 0, label: "Tanpa pembulatan" },
  { value: 10, label: "Puluhan" },
  { value: 100, label: "Ratusan" },
  { value: 1000, label: "Ribuan" },
];
const oneOf = <T extends string>(list: readonly { value: T }[], v: unknown): T =>
  (list.find((x) => x.value === v) ?? list[0]).value;
export type PriceMode = "SINGLE" | "BY_UNIT" | "BY_LEVEL" | "BY_QUANTITY";
export const PRICE_MODES: { value: PriceMode; label: string }[] = [
  { value: "SINGLE", label: "Satu harga" },
  { value: "BY_UNIT", label: "Harga per satuan" },
  { value: "BY_LEVEL", label: "Harga per level" },
  { value: "BY_QUANTITY", label: "Harga per jumlah" },
];
export type PriceMenu = "ORDER" | "SALE" | "POS";
export const PRICE_MENUS: { value: PriceMenu; label: string }[] = [
  { value: "ORDER", label: "Harga jual pada pesanan" },
  { value: "SALE", label: "Harga jual pada penjualan" },
  { value: "POS", label: "Harga jual pada kasir" },
];
export const TAX_MODES = [
  { value: "NONE", label: "Tanpa pajak" },
  { value: "EXCLUDE", label: "Ditambahkan ke total" },
  { value: "INCLUDE", label: "Sudah termasuk dalam harga" },
] as const;
export type TaxMode = (typeof TAX_MODES)[number]["value"];
/** Tarif pajak 0 sampai 100 dengan paling banyak 2 desimal, ditulis dengan titik. */
export const isTaxRate = (t: string) => /^\d{1,3}(\.\d{1,2})?$/.test(t) && Number(t) <= 100;
export const STOCK_CHECKS = [
  { value: "WARN", label: "Beri peringatan bila stok kurang" },
  { value: "MIN", label: "Beri peringatan bila stok menyentuh batas minimum" },
  { value: "BLOCK", label: "Tolak penjualan bila stok kurang" },
  { value: "NONE", label: "Tidak diperiksa" },
] as const;
export type StockCheck = (typeof STOCK_CHECKS)[number]["value"];
export const MAX_ROUND = 100_000;
const whole = (v: unknown, max: number) =>
  Number.isInteger(v) && (v as number) >= 0 && (v as number) <= max ? (v as number) : 0;
const days = (v: unknown) => whole(v, 3650);

/** Bentuk yang sah dari isi Setting. Nilai yang rusak kembali ke bawaan, supaya halaman tidak ikut rusak. */
export function toGeneral(value: unknown): General {
  const v = (typeof value === "object" && value !== null ? value : {}) as Record<string, unknown>;
  return {
    appName: typeof v.appName === "string" && v.appName.trim() ? v.appName.trim().slice(0, 30) : APP_NAME,
    pageSize: PAGE_SIZES.includes(v.pageSize as number) ? (v.pageSize as number) : DEFAULT_PAGE_SIZE,
    dueDaysPurchase: days(v.dueDaysPurchase),
    dueDaysSale: days(v.dueDaysSale),
    roundTo: whole(v.roundTo, MAX_ROUND),
    stockCheck: STOCK_CHECKS.find((c) => c.value === v.stockCheck)?.value ?? "WARN",
    warnBelowCost: v.warnBelowCost === true,
    remindDays: whole(v.remindDays, 365),
    purchaseTaxMode: TAX_MODES.find((m) => m.value === v.purchaseTaxMode)?.value ?? "NONE",
    purchaseTaxRate: typeof v.purchaseTaxRate === "string" && isTaxRate(v.purchaseTaxRate) ? v.purchaseTaxRate : "11",
    salesTaxMode:
      v.salesTaxMode === "POS" ? "POS" : (TAX_MODES.find((m) => m.value === v.salesTaxMode)?.value ?? "POS"),
    salesTaxRate: typeof v.salesTaxRate === "string" && isTaxRate(v.salesTaxRate) ? v.salesTaxRate : "11",
    salesFromCustomer: v.salesFromCustomer === true,
    priceFromSettings: v.priceFromSettings === true,
    priceModes: Object.fromEntries(
      PRICE_MENUS.map(({ value: menu }) => {
        const modes = (typeof v.priceModes === "object" && v.priceModes !== null ? v.priceModes : {}) as Record<
          string,
          unknown
        >;
        return [menu, PRICE_MODES.find((m) => m.value === modes[menu])?.value ?? "BY_UNIT"];
      }),
    ) as Record<PriceMenu, PriceMode>,
    loginBranchId: whole(v.loginBranchId, 2147483647),
    searchLimit: SEARCH_LIMITS.includes(v.searchLimit as number) ? (v.searchLimit as number) : 20,
    showImage: v.showImage !== false,
    showBrand: v.showBrand === true,
    showInfo: v.showInfo === true,
    itemRows: oneOf(ITEM_ROWS, v.itemRows),
    sellableList: v.sellableList === true,
    customerBy: oneOf(CUSTOMER_BY, v.customerBy),
    confirmCustomer: v.confirmCustomer === true,
    opnameModel: oneOf(OPNAME_MODELS, v.opnameModel),
    returnPaper: oneOf(RETURN_PAPERS, v.returnPaper),
    companySource: oneOf(COMPANY_SOURCES, v.companySource),
  };
}

/** Termin yang berlaku: milik supplier atau pelanggan, atau bawaan di Pengaturan Umum bila 0. */
export async function termOf(
  db: Pick<typeof prisma, "setting">,
  side: "dueDaysPurchase" | "dueDaysSale",
  creditDays: number,
): Promise<number> {
  if (creditDays > 0) return creditDays;
  return (await generalOf(db))[side];
}

/** Pengaturan Umum di dalam transaksi. Halaman memakai readGeneral. */
export async function generalOf(db: Pick<typeof prisma, "setting">): Promise<General> {
  return toGeneral((await db.setting.findUnique({ where: { key: "umum" } }))?.value);
}

/** Dibaca sekali saja untuk setiap halaman yang dibuka. */
export const readGeneral = cache(async () => {
  const row = await prisma.setting.findUnique({ where: { key: "umum" } });
  return toGeneral(row?.value);
});
