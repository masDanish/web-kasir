import type { PointType } from "@/generated/prisma/client";
import { rp } from "@/lib/core/format";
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

export const ruleText = (r: PointRule) =>
  [
    r.active
      ? `Setiap belanja Rp${rp(Number(r.earnPer))} mendapat 1 poin, dihitung tanpa pajak dan biaya lain.`
      : "Perolehan poin belum dinyalakan, jadi belanja tidak menghasilkan poin.",
    r.payValue === "0"
      ? "Poin belum bisa dipakai membayar di kasir."
      : `1 poin bernilai Rp${rp(Number(r.payValue))} di kasir.`,
  ].join(" ");
