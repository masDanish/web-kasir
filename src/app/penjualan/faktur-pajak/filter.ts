import { localDate, startOfLocalDay } from "@/lib/core/dates";
import { first } from "@/lib/core/paging";
import type { TaxFilter } from "@/lib/sales/tax-invoice";
import { addDays } from "@/lib/stock/stock-card";

export type TaxParams = Record<string, string | string[] | undefined>;

/** Saringan yang sama untuk halaman dan berkasnya. Tanpa tanggal berarti bulan ini. */
export function readTaxFilter(raw: TaxParams, timezone: string, now: Date) {
  const text = (k: string) => first(raw[k]).trim().slice(0, 100);
  const today = localDate(now, timezone);
  const form = {
    dari: text("dari") || `${today.slice(0, 8)}01`,
    sampai: text("sampai") || today,
    nomor: text("nomor"),
    pelanggan: text("pelanggan"),
    gudang: /^\d{1,9}$/.test(text("gudang")) ? text("gudang") : "",
    macam: ["SALE", "POS_SALE"].includes(text("macam")) ? text("macam") : "",
  };
  const from = startOfLocalDay(form.dari, timezone);
  const next = addDays(form.sampai, 1);
  const until = next ? startOfLocalDay(next, timezone) : null;
  const filter: TaxFilter | null =
    from && until && from < until
      ? {
          from,
          until,
          customer: form.pelanggan,
          number: form.nomor,
          warehouseId: form.gudang ? Number(form.gudang) : null,
          type: (form.macam || null) as TaxFilter["type"],
        }
      : null;
  return { form, filter, query: Object.fromEntries(Object.entries(form).filter(([, v]) => v)) };
}
