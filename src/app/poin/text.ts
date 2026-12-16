import type { PointType } from "@/generated/prisma/client";
import { rp, tanggal } from "@/lib/core/format";
import type { PointRule } from "@/lib/points/points";

export const poin = (v: number) => v.toLocaleString("id-ID");
/** Gerakan poin selalu bertanda, supaya masuk dan keluar tidak tertukar. */
export const signed = (v: number) => `${v > 0 ? "+" : ""}${poin(v)}`;

export const POINT_LABEL: Record<PointType, string> = {
  EARN: "Dapat dari belanja",
  PAY: "Dipakai membayar",
  REWARD: "Tukar barang",
  ADJUST: "Koreksi",
};

const hari = (v: string) => tanggal(new Date(`${v}T00:00:00Z`), "UTC");
const masa = (apa: string, from?: string, to?: string) =>
  from || to ? [`${apa}${from ? ` mulai ${hari(from)}` : ""}${to ? ` sampai ${hari(to)}` : ""}.`] : [];

export const ruleText = (r: PointRule) =>
  [
    r.active
      ? `Setiap belanja Rp${rp(Number(r.earnPer))} mendapat 1 poin, dihitung tanpa pajak dan biaya lain.`
      : "Perolehan poin belum dinyalakan, jadi belanja tidak menghasilkan poin.",
    r.payValue === "0"
      ? "Poin belum bisa dipakai membayar di kasir."
      : `1 poin bernilai Rp${rp(Number(r.payValue))} di kasir.`,
    ...(r.validDays ? [`Poin hangus ${poin(r.validDays)} hari setelah transaksinya.`] : []),
    ...masa("Poin dikumpulkan", r.earnFrom, r.earnTo),
    ...masa("Poin ditukar barang", r.redeemFrom, r.redeemTo),
  ].join(" ");
