import { apiContext } from "@/lib/core/auth";
import { prisma } from "@/lib/core/prisma";
import { EXPORT_FIELDS, exportRows, loadSheet, readSheetFilter } from "@/lib/catalog/price-sheet";
import { MAX_ROWS } from "@/lib/import/fields";
import { writeXlsx } from "@/lib/xlsx/write";

/** Ekspor harga jual ke Excel dengan judul kolom Import Excel, supaya bisa diubah lalu diimpor lagi. */
export async function GET(req: Request) {
  if (!(await apiContext("item.view"))) return new Response("Tidak diizinkan", { status: 403 });
  const filter = readSheetFilter(Object.fromEntries(new URL(req.url).searchParams));
  const rows = exportRows(await loadSheet(prisma, filter, 0, MAX_ROWS + 1));
  if (rows.length > MAX_ROWS)
    return new Response(`Lebih dari ${MAX_ROWS.toLocaleString("id-ID")} baris. Persempit saringannya.`, {
      status: 413,
      headers: { "Content-Type": "text/plain; charset=utf-8" },
    });
  const data = writeXlsx(
    "Harga jual",
    EXPORT_FIELDS.map((f) => ({
      header: f.label,
      number: f.type !== "text",
      width: f.key === "name" ? 36 : Math.max(12, f.label.length + 4),
    })),
    rows,
  );
  return new Response(new Uint8Array(data), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": 'attachment; filename="harga-jual.xlsx"',
      "Cache-Control": "no-store",
    },
  });
}
