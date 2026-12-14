// Berkas backup: tiga baris teks (tanda, keterangan JSON, tanda tangan), lalu hasil pg_dump.
// Restore menjalankan isi berkas di server database, jadi hanya berkas yang ditandatangani server ini yang diterima.
import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { open } from "node:fs/promises";
import { Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { BackupError } from "./pg";

const MAGIC = "WEBKASIR-BACKUP 1";
const MAX_HEAD = 256 * 1024;
const MIN_SECRET = 32;

export type BackupHead = {
  createdAt: string;
  /** siapa yang membuat */
  by: string;
  /** alasan atau catatan, misalnya "Sebelum restore" */
  note: string;
  /** label database yang dibackup */
  label: string;
  migrations: string[];
  counts: Record<string, number>;
  size: number;
  sha256: string;
};

export const hasSecret = () => (process.env.BACKUP_SECRET ?? "").length >= MIN_SECRET;

function sign(text: string): Buffer {
  if (!hasSecret()) throw new BackupError(`BACKUP_SECRET di .env belum diisi (minimal ${MIN_SECRET} karakter).`);
  return createHmac("sha256", process.env.BACKUP_SECRET!).update(text).digest();
}

const meter = () => {
  const hash = createHash("sha256");
  let size = 0;
  const stream = new Transform({
    transform(chunk: Buffer, _enc, done) {
      hash.update(chunk);
      size += chunk.length;
      done(null, chunk);
    },
  });
  return { stream, result: () => ({ size, sha256: hash.digest("hex") }) };
};

async function measure(file: string) {
  const m = meter();
  m.stream.resume();
  await pipeline(createReadStream(file), m.stream);
  return m.result();
}

/** Gabungkan hasil pg_dump dengan keterangan dan tanda tangannya. */
export async function packBackup(dump: string, target: string, head: Omit<BackupHead, "size" | "sha256">) {
  const body = `${MAGIC}\n${JSON.stringify({ ...head, ...(await measure(dump)) })}\n`;
  const out = createWriteStream(target, { flags: "wx" });
  out.write(`${body}${sign(body).toString("hex")}\n`);
  await pipeline(createReadStream(dump), out);
}

/** Baca keterangan berkas dan periksa tanda tangannya. Isi dump belum diperiksa, lihat unpackBackup. */
export async function readHead(file: string): Promise<{ head: BackupHead; offset: number }> {
  const f = await open(file, "r");
  let data: Buffer;
  try {
    const { buffer, bytesRead } = await f.read(Buffer.alloc(MAX_HEAD), 0, MAX_HEAD, 0);
    data = buffer.subarray(0, bytesRead);
  } finally {
    await f.close();
  }
  const first = data.indexOf(10);
  const second = data.indexOf(10, first + 1);
  const third = data.indexOf(10, second + 1);
  if (first < 0 || second < 0 || third < 0 || data.toString("utf8", 0, first) !== MAGIC)
    throw new BackupError("Ini bukan berkas backup aplikasi ini.");
  const body = data.toString("utf8", 0, second + 1);
  const given = Buffer.from(data.toString("latin1", second + 1, third), "hex");
  const right = sign(body);
  if (given.length !== right.length || !timingSafeEqual(given, right))
    throw new BackupError("Tanda tangan berkas tidak cocok. Berkasnya diubah, atau dibuat dengan BACKUP_SECRET lain.");
  return { head: JSON.parse(data.toString("utf8", first + 1, second)), offset: third + 1 };
}

/** Salin hasil pg_dump ke berkas sendiri dan pastikan isinya utuh. Yang di-restore adalah salinan yang diperiksa ini. */
export async function unpackBackup(file: string, dump: string): Promise<BackupHead> {
  const { head, offset } = await readHead(file);
  const m = meter();
  await pipeline(createReadStream(file, { start: offset }), m.stream, createWriteStream(dump, { flags: "wx" }));
  const { size, sha256 } = m.result();
  if (size !== head.size || sha256 !== head.sha256)
    throw new BackupError("Isi berkas backup rusak atau terpotong. Pakai berkas lain.");
  return head;
}
