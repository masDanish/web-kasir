import { readGeneral, type TaxMode } from "../core/app-settings";
import { prisma } from "../core/prisma";
import { readPosSettings } from "../pos/pos-settings";

/**
 * Pajak awal pesanan dan faktur penjualan baru: dari Pengaturan Umum ("Pajak Pada Menu Penjualan" di iPOS),
 * atau sama dengan pajak kasir cabang bila pengaturannya "POS". Tetap bisa diubah per dokumen.
 */
export async function salesTaxDefault(branchId: number): Promise<{ taxMode: TaxMode; taxRate: string }> {
  const general = await readGeneral();
  const tax =
    general.salesTaxMode === "POS"
      ? await readPosSettings(prisma, branchId)
      : { taxMode: general.salesTaxMode, taxRate: general.salesTaxRate };
  return { taxMode: tax.taxMode, taxRate: tax.taxMode === "NONE" ? "" : String(tax.taxRate) };
}
