import { ImageOff } from "lucide-react";

/**
 * Gambar item (dipakai daftar item dan layar transaksi).
 * version = waktu ubah gambar (ms), agar browser memuat ulang bila gambar diganti; null = item belum bergambar.
 */
export function ItemImage({
  itemId,
  version,
  name,
  size = 40,
}: {
  itemId: number;
  version: number | null;
  name: string;
  size?: number;
}) {
  const box = { width: size, height: size };
  if (version === null) {
    return (
      <span
        className="inline-flex items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--surface-soft)] text-[var(--border-control)]"
        style={box}
        aria-hidden
      >
        <ImageOff size={Math.round(size / 2)} />
      </span>
    );
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={`/item/${itemId}/foto/file?v=${version}`}
      alt={name}
      loading="lazy"
      className="rounded-lg border border-[var(--border)] bg-[var(--surface)] object-contain"
      style={box}
    />
  );
}
