import { apiContext } from "@/lib/core/auth";
import { prisma } from "@/lib/core/prisma";
import {
  loadTaxInvoices,
  MAX_TAX_ROWS,
  PER_FILE,
  readSeller,
  toCoretaxXml,
  toEfakturCsv,
} from "@/lib/sales/tax-invoice";
import { readTaxFilter } from "../../../penjualan/faktur-pajak/filter";

const text = (message: string, status: number) =>
  new Response(message, { status, headers: { "Content-Type": "text/plain; charset=utf-8" } });

/** Berkas faktur pajak keluaran cabang aktif; saringannya sama dengan halamannya. */
export async function GET(req: Request) {
  const c = await apiContext("fakturpajak.view");
  if (!c) return text("Anda tidak punya hak untuk faktur pajak.", 403);
  const raw = Object.fromEntries(new URL(req.url).searchParams);
  const { filter, form } = readTaxFilter(raw, c.branch.timezone, new Date());
  if (!filter) return text("Tanggal tidak valid.", 400);
  const seller = await readSeller(prisma);
  if (!seller) return text("NPWP perusahaan belum diisi dengan 15 atau 16 angka.", 400);
  const { total, list } = await loadTaxInvoices(prisma, c.branch, filter);
  if (total > MAX_TAX_ROWS) return text(`Terlalu banyak faktur (${total}). Persempit periodenya.`, 400);
  const part = /^\d{1,3}$/.test(raw.bagian ?? "") ? Math.max(1, Number(raw.bagian)) : 1;
  const ready = list.filter((f) => f.problems.length === 0).slice((part - 1) * PER_FILE, part * PER_FILE);
  if (ready.length === 0) return text("Tidak ada faktur yang siap diekspor.", 400);
  const csv = raw.format === "csv";
  const name = ["faktur-pajak", c.branch.code, form.dari, form.sampai, part].join("_").replace(/[^\w-]/g, "");
  return new Response(csv ? toEfakturCsv(seller, ready) : toCoretaxXml(seller, ready), {
    headers: {
      "Content-Type": csv ? "text/csv; charset=utf-8" : "application/xml; charset=utf-8",
      "Content-Disposition": `attachment; filename="${name}.${csv ? "csv" : "xml"}"`,
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
