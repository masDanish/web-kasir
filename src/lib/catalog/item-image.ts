// Gambar item: disimpan di database (tabel ItemImage). Format dikenali dari ISI file, bukan dari ekstensi atau tipe kiriman browser.
export const MAX_IMAGE_BYTES = 300 * 1024; // 300 KB
export type ImageMime = "image/jpeg" | "image/png" | "image/webp";

const startsWith = (b: Uint8Array, sig: number[], offset = 0) => sig.every((v, i) => b[offset + i] === v);

/** Kenali JPEG, PNG, atau WebP dari byte awal. SVG dan format lain mengembalikan null. */
export function detectImage(b: Uint8Array): ImageMime | null {
  if (b.length < 12) return null;
  if (startsWith(b, [0xff, 0xd8, 0xff])) return "image/jpeg";
  if (startsWith(b, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return "image/png";
  // WebP: "RIFF" ???? "WEBP"
  if (startsWith(b, [0x52, 0x49, 0x46, 0x46]) && startsWith(b, [0x57, 0x45, 0x42, 0x50], 8)) return "image/webp";
  return null;
}
