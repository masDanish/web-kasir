import type { ReadableStream } from "node:stream/web";
import { MAX_UPLOAD, receiveBackup } from "@/lib/backup/backup";
import { BackupError } from "@/lib/backup/pg";
import { apiContext, isAdmin } from "@/lib/core/auth";

const fail = (message: string, status: number) => Response.json({ message }, { status });

/** Unggah berkas backup. Dikirim mentah, bukan formulir, supaya berkas besar tidak ditampung di memori. */
export async function POST(req: Request) {
  const c = await apiContext("backup.view");
  if (!c || !isAdmin(c.user.role.permissions)) return fail("Hanya Admin yang boleh mengunggah backup.", 403);
  // formulir dari situs lain tidak bisa mengirim jenis isi ini tanpa izin server
  if (req.headers.get("content-type") !== "application/octet-stream" || !req.body)
    return fail("Permintaan tidak valid.", 400);
  if (Number(req.headers.get("content-length") ?? 0) > MAX_UPLOAD) return fail("Berkas backup terlalu besar.", 413);
  try {
    return Response.json({ name: await receiveBackup(c.user.username, req.body as ReadableStream) });
  } catch (e) {
    if (e instanceof BackupError) return fail(e.message, 422);
    throw e;
  }
}
