import { apiContext } from "@/lib/core/auth";
import { prisma } from "@/lib/core/prisma";
import { ITEM_TYPES } from "@/lib/catalog/item";
import { exportFields, exportMaster } from "@/lib/import/export";
import { KINDS, MAX_ROWS, type Kind } from "@/lib/import/fields";
import { writeXlsx } from "@/lib/xlsx/write";

/** Ekspor daftar item, supplier, atau pelanggan ke Excel. Haknya sama dengan hak melihat daftarnya. */
export async function GET(req: Request, { params }: { params: Promise<{ jenis: string }> }) {
  const { jenis } = await params;
  if (!Object.hasOwn(KINDS, jenis)) return new Response("Tidak ditemukan", { status: 404 });
  const kind = jenis as Kind;
  if (!(await apiContext(`${kind}.view`))) return new Response("Tidak diizinkan", { status: 403 });
  const p = new URL(req.url).searchParams;
  const rows = await exportMaster(prisma, kind, {
    q: (p.get("q") ?? "").trim().slice(0, 100),
    type: ITEM_TYPES.find((t) => t === p.get("tipe")),
    take: MAX_ROWS + 1,
  });
  if (rows.length > MAX_ROWS)
    return new Response(`Lebih dari ${MAX_ROWS.toLocaleString("id-ID")} baris. Persempit pencariannya.`, {
      status: 413,
      headers: { "Content-Type": "text/plain; charset=utf-8" },
    });
  const data = writeXlsx(
    KINDS[kind],
    exportFields(kind).map((f) => ({
      header: f.label,
      number: f.type !== "text",
      width: f.key === "name" || f.key === "address" ? 36 : Math.max(12, f.label.length + 4),
    })),
    rows,
  );
  return new Response(new Uint8Array(data), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="daftar-${kind}.xlsx"`,
      "Cache-Control": "no-store",
    },
  });
}
