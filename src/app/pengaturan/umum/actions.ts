"use server";

import { revalidatePath } from "next/cache";
import type { Result } from "@/components/action-form";
import {
  COMPANY_SOURCES,
  CUSTOMER_BY,
  isTaxRate,
  ITEM_ROWS,
  OPNAME_MODELS,
  RETURN_PAPERS,
  ROUND_MODES,
  SEARCH_LIMITS,
  toGeneral,
  MAX_ROUND,
  PAGE_SIZES,
  PRICE_MENUS,
  PRICE_MODES,
  STOCK_CHECKS,
  TAX_MODES,
  type General,
  type PriceMenu,
  type PriceMode,
} from "@/lib/core/app-settings";
import { requirePermission } from "@/lib/core/auth";
import { prisma } from "@/lib/core/prisma";

type ViewKey =
  | "itemRows"
  | "customerBy"
  | "opnameModel"
  | "returnPaper"
  | "companySource"
  | "searchLimit"
  | "showImage"
  | "showBrand"
  | "showInfo"
  | "sellableList"
  | "confirmCustomer";

export async function saveGeneral(_prev: Result, form: FormData): Promise<Result> {
  await requirePermission("umum.update");
  const appName = String(form.get("appName") ?? "").trim();
  const pageSize = Number(form.get("pageSize"));
  if (!appName) return { ok: false, message: "Nama aplikasi wajib diisi." };
  if (appName.length > 30) return { ok: false, message: "Nama aplikasi maksimal 30 karakter." };
  if (!PAGE_SIZES.includes(pageSize)) return { ok: false, message: "Jumlah baris per halaman tidak valid." };

  const days = ["dueDaysPurchase", "dueDaysSale"].map((k) => String(form.get(k) || "0").trim());
  if (days.some((d) => !/^\d{1,4}$/.test(d) || Number(d) > 3650))
    return { ok: false, message: "Jatuh tempo bawaan 0 sampai 3650 hari." };

  const number = (key: string, max: number) => {
    const t = String(form.get(key) || "0").trim();
    return /^\d{1,6}$/.test(t) && Number(t) <= max ? Number(t) : null;
  };
  // pilihan Puluhan, Ratusan, Ribuan; "CUSTOM" memakai angka yang diketik
  const roundMode = form.get("roundMode") ?? "CUSTOM";
  const preset = ROUND_MODES.find((m) => String(m.value) === roundMode)?.value;
  if (preset === undefined && roundMode !== "CUSTOM") return { ok: false, message: "Pilih pembulatan." };
  const roundTo = preset ?? number("roundTo", MAX_ROUND);
  if (roundTo === null)
    return { ok: false, message: `Pembulatan 0 sampai ${MAX_ROUND.toLocaleString("id-ID")}, tanpa titik.` };
  const remindDays = number("remindDays", 365);
  if (remindDays === null) return { ok: false, message: "Pengingat jatuh tempo 0 sampai 365 hari." };
  const stockCheck = STOCK_CHECKS.find((c) => c.value === form.get("stockCheck"))?.value;
  if (!stockCheck) return { ok: false, message: "Pilih cara memeriksa stok." };
  const purchaseTaxMode = TAX_MODES.find((m) => m.value === form.get("purchaseTaxMode"))?.value;
  if (!purchaseTaxMode) return { ok: false, message: "Pilih pajak bawaan pembelian." };
  const purchaseTaxRate = String(form.get("purchaseTaxRate") || "11")
    .trim()
    .replace(",", ".");
  if (!isTaxRate(purchaseTaxRate)) return { ok: false, message: "Tarif pajak pembelian 0 sampai 100. Contoh: 11" };
  // isian penjualan (2026-12-22) yang tidak dikirim, misalnya dari formulir lama yang masih terbuka, memakai bawaannya
  const rawSalesTax = form.get("salesTaxMode") ?? "POS";
  const salesTaxMode = rawSalesTax === "POS" ? "POS" : TAX_MODES.find((m) => m.value === rawSalesTax)?.value;
  if (!salesTaxMode) return { ok: false, message: "Pilih pajak bawaan penjualan." };
  const salesTaxRate = String(form.get("salesTaxRate") || "11")
    .trim()
    .replace(",", ".");
  if (!isTaxRate(salesTaxRate)) return { ok: false, message: "Tarif pajak penjualan 0 sampai 100. Contoh: 11" };
  const priceModes = {} as Record<PriceMenu, PriceMode>;
  for (const { value: menu, label } of PRICE_MENUS) {
    const mode = PRICE_MODES.find((m) => m.value === (form.get(`priceMode_${menu}`) ?? "BY_UNIT"))?.value;
    if (!mode) return { ok: false, message: `Pilih cara ${label.toLowerCase()}.` };
    priceModes[menu] = mode;
  }
  const loginBranchId = Number(form.get("loginBranchId") || 0);
  if (
    loginBranchId !== 0 &&
    !(
      Number.isInteger(loginBranchId) &&
      loginBranchId > 0 &&
      loginBranchId <= 2147483647 &&
      (await prisma.branch.findFirst({ where: { id: loginBranchId, active: true }, select: { id: true } }))
    )
  )
    return { ok: false, message: "Cabang login tidak ditemukan atau nonaktif." };
  if (roundTo > 0) {
    // tanpa akunnya, semua penjualan yang dibulatkan akan ditolak
    const missing = await prisma.branch.findMany({
      where: {
        active: true,
        OR: ["KSR_BULAT", "JUAL_BULAT"].map((key) => ({ accountMappings: { none: { key } } })),
      },
      select: { name: true },
    });
    if (missing.length > 0)
      return {
        ok: false,
        message: `Isi dulu akun Pembulatan total (bagian Penjualan dan Kasir) di Setting Perkiraan cabang ${missing.map((b) => b.name).join(", ")}.`,
      };
  }

  // isian 2026-12-23: formulir lama yang masih terbuka tidak mengirimnya, jadi nilai tersimpannya dibiarkan
  const old = toGeneral((await prisma.setting.findUnique({ where: { key: "umum" } }))?.value);
  const pick = <T extends string>(key: string, list: readonly { value: T }[]) =>
    list.find((x) => x.value === form.get(key))?.value;
  let view: Pick<General, ViewKey> = old;
  const base: Omit<General, ViewKey> = {
    appName,
    pageSize,
    dueDaysPurchase: Number(days[0]),
    dueDaysSale: Number(days[1]),
    roundTo,
    stockCheck,
    warnBelowCost: form.get("warnBelowCost") === "on",
    remindDays,
    purchaseTaxMode,
    purchaseTaxRate,
    salesTaxMode,
    salesTaxRate,
    salesFromCustomer: form.get("salesFromCustomer") === "on",
    priceFromSettings: form.get("priceFromSettings") === "on",
    priceModes,
    loginBranchId,
  };
  if (form.get("tampilan") === "1") {
    const itemRows = pick("itemRows", ITEM_ROWS);
    const customerBy = pick("customerBy", CUSTOMER_BY);
    const opnameModel = pick("opnameModel", OPNAME_MODELS);
    const returnPaper = pick("returnPaper", RETURN_PAPERS);
    const companySource = pick("companySource", COMPANY_SOURCES);
    const searchLimit = Number(form.get("searchLimit"));
    if (!itemRows || !customerBy || !opnameModel || !returnPaper || !companySource)
      return { ok: false, message: "Ada pilihan yang tidak dikenal. Muat ulang halaman." };
    if (!SEARCH_LIMITS.includes(searchLimit)) return { ok: false, message: "Baris hasil pencarian tidak valid." };
    view = {
      itemRows,
      customerBy,
      opnameModel,
      returnPaper,
      companySource,
      searchLimit,
      showImage: form.get("showImage") === "on",
      showBrand: form.get("showBrand") === "on",
      showInfo: form.get("showInfo") === "on",
      sellableList: form.get("sellableList") === "on",
      confirmCustomer: form.get("confirmCustomer") === "on",
    };
  }
  const value: General = { ...view, ...base };
  await prisma.setting.upsert({ where: { key: "umum" }, update: { value }, create: { key: "umum", value } });
  revalidatePath("/", "layout");
  return { ok: true, message: "Tersimpan." };
}
