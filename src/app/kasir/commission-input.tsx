"use client";

import { useLimited } from "@/components/limits";
import { senText, toSen } from "./money";

/** Sales di keranjang atau faktur; manual = sistem komisinya tidak aktif, jadi nilainya diketik. */
export type SalesPick = { id: number; name: string; manual?: boolean; commission?: string };

/** Komisi untuk server, searah dengan daftar sales. null = ada ketikan yang tidak terbaca. */
export function commissionsOf(sales: SalesPick[]): string[] | null {
  const list = sales.map((s) => {
    if (!s.manual || !s.commission?.trim()) return "0";
    const sen = toSen(s.commission);
    return sen === null ? null : senText(sen);
  });
  return list.every((v) => v !== null) ? list : null;
}
export const COMMISSION_ERROR = "Komisi sales belum benar. Contoh: 5000 atau 5.000";

export function CommissionInput({ sales, onChange }: { sales: SalesPick; onChange: (text: string) => void }) {
  const locked = useLimited("komisi");
  if (!sales.manual || locked) return null;
  return (
    <input
      inputMode="decimal"
      maxLength={18}
      autoComplete="off"
      className="ipos-commission-input"
      placeholder="Komisi Rp"
      aria-label={`Komisi ${sales.name} (Rp)`}
      value={sales.commission ?? ""}
      onChange={(e) => onChange(e.target.value)}
    />
  );
}
