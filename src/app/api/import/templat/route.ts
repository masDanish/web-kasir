import { apiContext } from "@/lib/core/auth";
import { FIELDS, KINDS, type Kind } from "@/lib/import/fields";
import { writeXlsx } from "@/lib/xlsx/write";

/** Templat Excel berisi judul kolom dan contoh. Barisnya boleh dihapus atau ditimpa. */
export async function GET(req: Request) {
  if (!(await apiContext("import.view"))) return new Response("Tidak diizinkan", { status: 403 });
  const kind = new URL(req.url).searchParams.get("kind") ?? "";
  if (!Object.hasOwn(KINDS, kind)) return new Response("Tidak ditemukan", { status: 404 });
  const fields = FIELDS[kind as Kind];
  const rows = Math.max(...fields.map((f) => f.samples.length));
  const data = writeXlsx(
    `Templat ${KINDS[kind as Kind]}`,
    fields.map((f) => ({
      header: f.required ? `${f.label} *` : f.label,
      number: f.type !== "text",
      width: Math.max(12, f.label.length + 4, (f.samples[0]?.length ?? 0) + 2),
    })),
    Array.from({ length: rows }, (_, i) => fields.map((f) => f.samples[i] ?? null)),
  );
  return new Response(new Uint8Array(data), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="templat-${kind}.xlsx"`,
      "Cache-Control": "no-store",
    },
  });
}
