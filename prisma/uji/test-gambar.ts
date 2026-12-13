// Jalankan: npx tsx prisma/uji/test-gambar.ts   (tidak butuh database)
import { detectImage, MAX_IMAGE_BYTES } from "../../src/lib/catalog/item-image";

let gagal = 0;
function cek(nama: string, hasil: string, harapan: string) {
  const ok = hasil === harapan;
  if (!ok) gagal++;
  console.log(`${ok ? "OK   " : "GAGAL"} ${nama}: ${hasil}${ok ? "" : ` (seharusnya ${harapan})`}`);
}
const pad = (head: number[], total = 32) =>
  Uint8Array.from([...head, ...new Array(Math.max(0, total - head.length)).fill(0)]);
const text = (s: string) => new TextEncoder().encode(s);

cek("JPEG", String(detectImage(pad([0xff, 0xd8, 0xff, 0xe0]))), "image/jpeg");
cek("PNG", String(detectImage(pad([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))), "image/png");
cek("WebP", String(detectImage(pad([0x52, 0x49, 0x46, 0x46, 1, 2, 3, 4, 0x57, 0x45, 0x42, 0x50]))), "image/webp");
cek(
  "RIFF bukan WebP (WAV)",
  String(detectImage(pad([0x52, 0x49, 0x46, 0x46, 1, 2, 3, 4, 0x57, 0x41, 0x56, 0x45]))),
  "null",
);
cek(
  "SVG ditolak",
  String(detectImage(text('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'))),
  "null",
);
cek("HTML ditolak", String(detectImage(text("<html><body>x</body></html>"))), "null");
cek("GIF ditolak", String(detectImage(text("GIF89a......"))), "null");
cek("terlalu pendek", String(detectImage(Uint8Array.from([0xff, 0xd8, 0xff]))), "null");
cek("kosong", String(detectImage(new Uint8Array(0))), "null");
cek("batas ukuran", String(MAX_IMAGE_BYTES), "307200");

console.log(gagal === 0 ? "\nSEMUA LULUS" : `\n${gagal} UJI GAGAL`);
process.exit(gagal === 0 ? 0 : 1);
