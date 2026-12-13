/** Satu barang di lembar opname. Jumlah dikirim sebagai teks supaya tidak berubah karena pembulatan. */
export type CountLine = {
  id: number;
  itemId: number;
  code: string;
  name: string;
  imageVersion: number | null;
  units: { id: number; name: string; conversion: string }[];
  baseUnit: string;
  itemUnitId: number;
  qty: string;
  systemQty: string | null; // satuan dasar, stok sistem saat dihitung
  diff: string | null; // satuan dasar; null = belum dihitung
  countedAt: string | null;
  useSerial: boolean;
  serials: string[];
  missing: string[]; // nomor seri di sistem yang tidak ditemukan
  extra: string[]; // nomor seri yang ditemukan tetapi tidak tercatat di gudang ini
};

/** Sidik hitungan. Dikirim bersama tombol posting supaya yang diposting sama dengan yang dilihat pengguna. */
export const countStamp = (lines: { id: number; countedAt: string | Date | null }[]) =>
  lines.flatMap((l) => (l.countedAt === null ? [] : [`${l.id}:${new Date(l.countedAt).getTime()}`])).join("|");
