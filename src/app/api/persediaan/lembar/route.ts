import { revalidatePath } from "next/cache";
import { apiContext } from "@/lib/core/auth";
import { prisma } from "@/lib/core/prisma";
import { MAX_FILE_BYTES } from "@/lib/import/fields";
import { StockError } from "@/lib/stock/stock";
import {
  MAX_SHEET_ROWS,
  readStockSheet,
  saveStockSheet,
  SHEET_FIELDS,
  SHEET_KINDS,
  type SheetKind,
} from "@/lib/stock/stock-sheet";
import { readXlsx, XlsxError } from "@/lib/xlsx/read";
import { writeXlsx } from "@/lib/xlsx/write";

const MAX_ERRORS = 200; // yang dikirim ke layar; jumlah sebenarnya tetap disebutkan
const fail = (message: string, status = 422) => Response.json({ message }, { status });

/** Jenis lembar menentukan hak yang diperiksa, jadi hanya jenis yang dikenal yang diterima. */
async function context(req: Request) {
  const p = new URL(req.url).searchParams;
  const kind = p.get("jenis") ?? "";
  if (!Object.hasOwn(SHEET_KINDS, kind)) return null;
  const c = await apiContext(SHEET_KINDS[kind as SheetKind]);
  const id = Number(p.get("id"));
  return (
    c && {
      kind: kind as SheetKind,
      branch: { id: c.branch.id, code: c.branch.code, timezone: c.branch.timezone },
      userId: c.user.id,
      id: Number.isInteger(id) && id > 0 && id <= 2147483647 ? id : 0, // 0 tidak pernah ditemukan
    }
  );
}

/** Berkas untuk diisi: isi lembar opname dengan kolom jumlah kosong, atau contoh isian saldo awal. */
export async function GET(req: Request) {
  const c = await context(req);
  if (!c) return new Response("Tidak diizinkan", { status: 403 });
  const fields = SHEET_FIELDS[c.kind];
  let rows: (string | null)[][] = [0, 1].map((i) => fields.map((f) => f.samples[i] || null));
  let name = "templat-saldo-awal";
  if (c.kind === "opname") {
    const doc = await prisma.stockDocument.findFirst({
      where: { id: c.id, type: "OPNAME", branchId: c.branch.id },
      select: {
        number: true,
        lines: {
          select: {
            item: { select: { code: true, name: true, useSerial: true } },
            itemUnit: { select: { unit: { select: { name: true } } } },
          },
          orderBy: { id: "asc" },
        },
      },
    });
    if (!doc) return new Response("Tidak ditemukan", { status: 404 });
    // barang berseri dihitung per nomor lewat layar
    rows = doc.lines
      .filter((l) => !l.item.useSerial)
      .map((l) => [l.item.code, l.item.name, l.itemUnit.unit.name, null]);
    name = `opname-${doc.number.replace(/[^\w-]+/g, "-")}`;
  }
  const data = writeXlsx(
    c.kind === "opname" ? "Opname" : "Saldo awal",
    fields.map((f) => ({
      header: f.required ? `${f.label} *` : f.label,
      number: f.type !== "text",
      width: f.key === "name" ? 36 : 16,
    })),
    rows,
  );
  return new Response(new Uint8Array(data), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${name}.xlsx"`,
      "Cache-Control": "no-store",
    },
  });
}

/** Isi lembar dari Excel. Satu baris salah berarti tidak ada yang disimpan. */
export async function POST(req: Request) {
  const c = await context(req);
  if (!c) return fail("Sesi berakhir atau tidak diizinkan. Muat ulang halaman.", 403);
  // ditolak sebelum isinya dibaca ke memori
  if (!(Number(req.headers.get("content-length")) <= MAX_FILE_BYTES + 64 * 1024))
    return fail(`Berkas maksimal ${MAX_FILE_BYTES / 1024 / 1024} MB.`, 413);
  const file = (await req.formData().catch(() => null))?.get("file");
  if (!(file instanceof File)) return fail("Pilih berkas .xlsx.");
  try {
    const sheet = readXlsx(new Uint8Array(await file.arrayBuffer()), MAX_SHEET_ROWS + 1);
    const { rows, errors } = await readStockSheet(prisma, c.kind, sheet);
    if (errors.length > 0)
      return Response.json(
        {
          message: `${errors.length} kesalahan ditemukan, belum ada yang disimpan.`,
          errors: errors.slice(0, MAX_ERRORS),
        },
        { status: 422 },
      );
    const saved = await prisma.$transaction((tx) => saveStockSheet(tx, c, c.kind, c.id, rows), {
      timeout: 120_000,
      maxWait: 10_000,
    });
    revalidatePath(c.kind === "opname" ? "/persediaan/opname" : "/saldo-awal", "layout");
    return Response.json({ message: `${saved} barang diisi dari Excel.` });
  } catch (e) {
    if (e instanceof XlsxError || e instanceof StockError) return fail(e.message);
    throw e;
  }
}
