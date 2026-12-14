import { revalidatePath } from "next/cache";
import { apiContext, can } from "@/lib/core/auth";
import { prisma } from "@/lib/core/prisma";
import {
  autoMap,
  checkMapping,
  FIELDS,
  KINDS,
  MAX_FILE_BYTES,
  MAX_ROWS,
  MODES,
  SOURCES,
  type Kind,
  type Mapping,
  type Mode,
  type Source,
} from "@/lib/import/fields";
import { ImportError, planImport, type RowError } from "@/lib/import/plan";
import { saveImport, type Saved } from "@/lib/import/save";
import { readXlsx, XlsxError } from "@/lib/xlsx/read";

const MAX_ERRORS = 5000; // yang dikirim ke layar; jumlah sebenarnya tetap disebutkan
const SAMPLE = 10;

export type ImportPreview = {
  sheet: string;
  rows: number;
  headers: string[];
  mapping: Mapping;
  sample: { row: number; cells: string[] }[];
  /** berkas belum bisa diperiksa, misalnya kolom wajib belum dipasangkan */
  issue: string | null;
  result:
    | (Saved & {
        notes: string[];
        errors: RowError[];
        errorCount: number;
        units: string[];
        categories: string[];
        brands: string[];
      })
    | null;
};

const fail = (message: string, status = 422) => Response.json({ message }, { status });

function readMapping(raw: string): Mapping {
  const v: unknown = JSON.parse(raw);
  if (typeof v !== "object" || v === null || Array.isArray(v)) throw new ImportError("Pasangan kolom tidak valid.");
  const entries = Object.entries(v);
  if (entries.some(([, at]) => typeof at !== "number")) throw new ImportError("Pasangan kolom tidak valid.");
  return Object.fromEntries(entries) as Mapping;
}

/**
 * Pratinjau dan penyimpanan import. Berkasnya dikirim ulang saat menyimpan dan diperiksa dari awal,
 * jadi server tidak menyimpan berkas sementara dan tidak mempercayai hasil pratinjau dari browser.
 */
export async function POST(req: Request) {
  const c = await apiContext("import.create");
  if (!c) return fail("Sesi berakhir atau tidak diizinkan. Muat ulang halaman.", 403);
  // ditolak sebelum isinya dibaca ke memori
  if (!(Number(req.headers.get("content-length")) <= MAX_FILE_BYTES + 64 * 1024))
    return fail(`Berkas maksimal ${MAX_FILE_BYTES / 1024 / 1024} MB.`, 413);

  const form = await req.formData().catch(() => null);
  const text = (k: string) => {
    const v = form?.get(k);
    return typeof v === "string" ? v : "";
  };
  const file = form?.get("file");
  const [kind, mode, source] = [text("kind"), text("mode"), text("source")];
  if (!(file instanceof File)) return fail("Pilih berkas .xlsx.");
  if (!Object.hasOwn(KINDS, kind) || !Object.hasOwn(MODES, mode) || !Object.hasOwn(SOURCES, source))
    return fail("Pilihan tidak valid.");
  const permissions = c.user.role.permissions;
  if (!can(permissions, `${kind}.create`) || (mode === "perbarui" && !can(permissions, `${kind}.update`)))
    return fail(`Anda tidak punya hak menambah atau mengubah ${KINDS[kind as Kind].toLowerCase()}.`, 403);

  try {
    const sheet = readXlsx(new Uint8Array(await file.arrayBuffer()), MAX_ROWS + 1);
    const head = sheet.rows[0];
    if (!head) return fail("Lembar pertama kosong.");
    const headers = head.cells.map((x) => x.value.trim());
    const k = kind as Kind;
    const mapping = text("mapping") ? readMapping(text("mapping")) : autoMap(k, headers);

    if (text("commit") === "1") {
      const clientKey = text("clientKey");
      if (!/^[0-9a-f-]{36}$/i.test(clientKey)) return fail("Permintaan tidak valid. Muat ulang halaman.");
      const saved = await prisma.$transaction(
        (tx) =>
          saveImport(tx, {
            clientKey,
            kind: k,
            mode: mode as Mode,
            source: source as Source,
            fileName: file.name,
            sheet,
            mapping,
            userId: c.user.id,
          }),
        { timeout: 300_000, maxWait: 10_000 },
      );
      revalidatePath("/", "layout");
      return Response.json(saved);
    }

    const width = Math.max(...sheet.rows.map((r) => r.cells.length));
    while (headers.length < width) headers.push("");
    const issue =
      checkMapping(k, mapping, width) ?? (sheet.rows.length < 2 ? "Tidak ada baris data di bawah judul kolom." : null);
    const plan = issue ? null : await planImport(prisma, k, sheet, mapping, mode as Mode);
    const preview: ImportPreview = {
      sheet: sheet.name,
      rows: sheet.rows.length - 1,
      headers,
      mapping,
      sample: sheet.rows
        .slice(1, SAMPLE + 1)
        .map((r) => ({ row: r.no, cells: FIELDS[k].map((f) => r.cells[mapping[f.key]]?.value ?? "") })),
      issue,
      result: plan && {
        created: plan.created,
        updated: plan.updated,
        skipped: plan.skipped,
        notes: plan.notes,
        errors: plan.errors.slice(0, MAX_ERRORS),
        errorCount: plan.errors.length,
        units: plan.units,
        categories: plan.categories,
        brands: plan.brands,
      },
    };
    return Response.json(preview);
  } catch (e) {
    if (e instanceof XlsxError || e instanceof ImportError) return fail(e.message);
    // data lain tersimpan bersamaan dengan kode atau barcode yang sama
    if ((e as { code?: string }).code === "P2002")
      return fail(
        "Ada data yang baru saja ditambahkan pengguna lain. Tidak ada yang disimpan, periksa ulang berkasnya.",
      );
    throw e;
  }
}
