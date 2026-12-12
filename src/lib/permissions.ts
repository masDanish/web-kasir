export const MENUS = [
  "user", "role", "perusahaan", "nomor",
  "supplier", "pelanggan", "grup", "wilayah", "sales",
  "satuan", "jenis", "merek", "bank", "emoney", "gudang",
  "akun", "perkiraan",
  "item", "promo",
  "saldoawal", "jurnal",
  // kasir: view = buka layar, create = jual dan shift, update = ubah diskon manual, delete = batalkan nota
  "kasir",
  // kasirset: pengaturan printer struk, customer display, dan pajak kasir
  "kasirset",
  // pembelian: view = lihat, create = buat dan posting, update = ubah draf, delete = hapus draf dan batalkan
  "pesananbeli", "pembelian", "returbeli",
];
export const ACTIONS = ["view", "create", "update", "delete"];
export const ALL = MENUS.flatMap((m) => ACTIONS.map((a) => `${m}.${a}`));
export function within(mine: string[], target: string[]) {
  return mine.includes("*") || target.every((p) => mine.includes(p));
}