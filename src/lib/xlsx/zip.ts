// Membaca dan menulis ZIP seperlunya untuk berkas .xlsx, tanpa library. Hanya metode Store dan Deflate.
import { crc32, deflateRawSync, inflateRawSync } from "node:zlib";

export class XlsxError extends Error {}

const MAX_ENTRY = 100 * 1024 * 1024; // isi satu bagian setelah dibuka, menahan berkas kecil yang mengembang sangat besar

export class Zip {
  private entries = new Map<string, { method: number; size: number; offset: number; flags: number }>();

  constructor(private buf: Buffer) {
    const bad = () => new XlsxError("Berkas rusak atau bukan .xlsx.");
    // penanda akhir ada di 22 byte terakhir, ditambah komentar paling panjang 65.535 byte
    let end = -1;
    for (let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - 0xffff); i--)
      if (buf.readUInt32LE(i) === 0x06054b50) {
        end = i;
        break;
      }
    if (end < 0) throw bad();
    const count = buf.readUInt16LE(end + 10);
    let at = buf.readUInt32LE(end + 16);
    for (let i = 0; i < count; i++) {
      if (at + 46 > buf.length || buf.readUInt32LE(at) !== 0x02014b50) throw bad();
      const name = buf.readUInt16LE(at + 28);
      this.entries.set(buf.toString("utf8", at + 46, at + 46 + name), {
        flags: buf.readUInt16LE(at + 8),
        method: buf.readUInt16LE(at + 10),
        size: buf.readUInt32LE(at + 20),
        offset: buf.readUInt32LE(at + 42),
      });
      at += 46 + name + buf.readUInt16LE(at + 30) + buf.readUInt16LE(at + 32);
    }
  }

  /** Isi satu bagian sebagai teks, atau null bila tidak ada. */
  text(name: string): string | null {
    const e = this.entries.get(name);
    if (!e) return null;
    if (e.flags & 1) throw new XlsxError("Berkas dikunci sandi. Simpan ulang tanpa sandi.");
    const { buf } = this;
    if (e.offset + 30 > buf.length || buf.readUInt32LE(e.offset) !== 0x04034b50)
      throw new XlsxError("Berkas rusak atau tidak lengkap.");
    const start = e.offset + 30 + buf.readUInt16LE(e.offset + 26) + buf.readUInt16LE(e.offset + 28);
    const raw = buf.subarray(start, start + e.size);
    if (raw.length !== e.size) throw new XlsxError("Berkas rusak atau tidak lengkap.");
    if (e.method === 0) return raw.toString("utf8");
    if (e.method !== 8) throw new XlsxError("Cara pemampatan berkas tidak dikenal. Simpan ulang dari Excel.");
    try {
      return inflateRawSync(raw, { maxOutputLength: MAX_ENTRY }).toString("utf8");
    } catch {
      throw new XlsxError("Berkas rusak atau isinya terlalu besar.");
    }
  }
}

export function makeZip(files: [name: string, text: string][]): Buffer {
  const body: Buffer[] = [];
  const index: Buffer[] = [];
  let offset = 0;
  for (const [name, text] of files) {
    const n = Buffer.from(name);
    const data = Buffer.from(text);
    const packed = deflateRawSync(data);
    const common = Buffer.alloc(26);
    common.writeUInt16LE(20, 0); // versi
    common.writeUInt16LE(0x0800, 2); // nama UTF-8
    common.writeUInt16LE(8, 4); // deflate
    common.writeUInt16LE(0x21, 8); // 1 Januari 1980: hasilnya selalu sama untuk isi yang sama
    common.writeUInt32LE(crc32(data), 10);
    common.writeUInt32LE(packed.length, 14);
    common.writeUInt32LE(data.length, 18);
    common.writeUInt16LE(n.length, 22);
    const local = Buffer.concat([Buffer.from([0x50, 0x4b, 3, 4]), common, n, packed]);
    const tail = Buffer.alloc(14);
    tail.writeUInt32LE(offset, 10);
    index.push(Buffer.concat([Buffer.from([0x50, 0x4b, 1, 2, 20, 0]), common, tail, n]));
    body.push(local);
    offset += local.length;
  }
  const dir = Buffer.concat(index);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(dir.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...body, dir, end]);
}
