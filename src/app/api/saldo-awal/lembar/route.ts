import { revalidatePath } from "next/cache";
import { FinanceError } from "@/lib/accounting/finance";
import { JournalError } from "@/lib/accounting/journal";
import {
  DEBT_SHEET_COLUMNS,
  DEBT_SHEET_SAMPLES,
  MAX_DEBT_ROWS,
  postOpeningDebts,
  readDebtSheet,
} from "@/lib/accounting/opening-debt-batch";
import type { Side } from "@/lib/accounting/settlement";
import { apiContext } from "@/lib/core/auth";
import { prisma } from "@/lib/core/prisma";
import { MAX_FILE_BYTES } from "@/lib/import/fields";
import { PurchaseError } from "@/lib/purchase/purchase";
import { readXlsx, XlsxError } from "@/lib/xlsx/read";
import { writeXlsx } from "@/lib/xlsx/write";
import { randomUUID } from "node:crypto";

const MAX_ERRORS = 200;
const fail = (message: string, status = 422) => Response.json({ message }, { status });

/** Import Excel di Saldo Awal Hutang / Piutang; ?jenis=hutang|piutang menentukan hak yang diperiksa. */
async function context(req: Request) {
  const side = new URL(req.url).searchParams.get("jenis");
  if (side !== "hutang" && side !== "piutang") return null;
  const c = await apiContext(`saldo${side}.create`);
  return (
    c && {
      side: side as Side,
      ctx: { branch: { id: c.branch.id, code: c.branch.code, timezone: c.branch.timezone }, userId: c.user.id },
    }
  );
}

/** Templat isian. */
export async function GET(req: Request) {
  const c = await context(req);
  if (!c) return new Response("Tidak diizinkan", { status: 403 });
  const columns = DEBT_SHEET_COLUMNS(c.side);
  const data = writeXlsx(
    c.side === "hutang" ? "Saldo awal hutang" : "Saldo awal piutang",
    columns.map((x) => ({ header: x.required ? `${x.label} *` : x.label, number: x.key === "total", width: 18 })),
    DEBT_SHEET_SAMPLES.map((r) => r.map((v) => v || null)),
  );
  return new Response(new Uint8Array(data), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="templat-saldo-awal-${c.side}.xlsx"`,
      "Cache-Control": "no-store",
    },
  });
}

/** Satu baris salah berarti tidak ada yang disimpan. */
export async function POST(req: Request) {
  const c = await context(req);
  if (!c) return fail("Sesi berakhir atau tidak diizinkan. Muat ulang halaman.", 403);
  if (!(Number(req.headers.get("content-length")) <= MAX_FILE_BYTES + 64 * 1024))
    return fail(`Berkas maksimal ${MAX_FILE_BYTES / 1024 / 1024} MB.`, 413);
  const file = (await req.formData().catch(() => null))?.get("file");
  if (!(file instanceof File)) return fail("Pilih berkas .xlsx.");
  try {
    const sheet = readXlsx(new Uint8Array(await file.arrayBuffer()), MAX_DEBT_ROWS + 1);
    const { groups, errors, count } = await readDebtSheet(prisma, c.side, sheet);
    if (errors.length > 0)
      return Response.json(
        {
          message: `${errors.length} kesalahan ditemukan, belum ada yang disimpan.`,
          errors: errors.slice(0, MAX_ERRORS),
        },
        { status: 422 },
      );
    await prisma.$transaction(
      async (tx) => {
        for (const [partyId, rows] of groups)
          await postOpeningDebts(tx, c.ctx, c.side, { clientKey: randomUUID(), partyId, rows });
      },
      { timeout: 120_000, maxWait: 10_000 },
    );
    revalidatePath("/", "layout");
    return Response.json({ message: `${count} faktur lama diisi dari Excel.` });
  } catch (e) {
    if (e instanceof XlsxError || e instanceof FinanceError || e instanceof PurchaseError || e instanceof JournalError)
      return fail(e.message);
    throw e;
  }
}
