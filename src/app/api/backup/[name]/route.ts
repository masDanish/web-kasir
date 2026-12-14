import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { Readable } from "node:stream";
import type { ReadableStream } from "node:stream/web";
import { backupPath, record } from "@/lib/backup/backup";
import { BackupError } from "@/lib/backup/pg";
import { apiContext, isAdmin } from "@/lib/core/auth";

/** Unduh berkas backup. Isinya seluruh data termasuk hash password, jadi hanya untuk role Admin. */
export async function GET(_req: Request, { params }: { params: Promise<{ name: string }> }) {
  const c = await apiContext("backup.view");
  if (!c || !isAdmin(c.user.role.permissions)) return new Response("Tidak diizinkan", { status: 403 });
  const { name } = await params;
  try {
    const file = await backupPath(name);
    const { size } = await stat(file);
    await record({ by: c.user.username, action: "Unduh backup", detail: name, ok: true });
    return new Response(Readable.toWeb(createReadStream(file)) as ReadableStream as BodyInit, {
      headers: {
        "Content-Type": "application/octet-stream",
        "Content-Length": String(size),
        "Content-Disposition": `attachment; filename="${name}"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (e) {
    if (e instanceof BackupError) return new Response(e.message, { status: 404 });
    throw e;
  }
}
