import type { CustomerDiscountType } from "../../generated/prisma/enums";

/** Dari mana potongan grup seorang pelanggan diambil, sama dengan Tipe Potongan di iPOS. Promo tetap didahulukan. */
export const DISCOUNT_TYPES: Record<CustomerDiscountType, string> = {
  GROUP_LINE: "Potongan grup di tiap barang",
  GROUP_INVOICE: "Potongan grup di total nota",
  ITEM_LIST: "Potongan grup yang diatur di item",
};

export const MAX_TIERS = 4; // sama dengan iPOS: pot1 sampai pot4

// diskon bertingkat, contoh "10+5+2": tiap bagian persen 0 sampai 100, maksimal 2 desimal, maksimal 4 tingkat
export function checkDiscount(value: string): string | null {
  if (!value) return null;
  if (value.length > 40) return "Diskon maksimal 40 karakter.";
  const parts = value.split("+");
  if (parts.length > MAX_TIERS) return `Diskon maksimal ${MAX_TIERS} tingkat.`;
  for (const part of parts) {
    if (!/^\d{1,3}(\.\d{1,2})?$/.test(part)) {
      return `Bagian diskon "${part}" tidak valid. Contoh yang benar: 10+5+2`;
    }
    if (Number(part) > 100) return "Diskon tiap tingkat maksimal 100.";
  }
  return null;
}
