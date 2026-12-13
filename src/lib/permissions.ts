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
  // penjualan back office: arti aksi sama dengan pembelian
  "pesananjual", "penjualan", "returjual",
  // hargajual: update = ubah harga dan diskon manual di pesanan dan faktur penjualan (aksi lain tidak dipakai)
  "hargajual",
  // limitkredit: update = izinkan faktur melewati limit kredit pelanggan (aksi lain tidak dipakai)
  "limitkredit",
  // persediaan: view = lihat, create = buat, hitung, dan posting, update = ubah draf, delete = hapus draf dan batalkan
  // opname: mengisi lembar termasuk create, jadi update tidak dipakai
  "itemmasuk", "itemkeluar", "opname", "transfer",
  // terimatransfer: update = terima atau tolak kiriman dari cabang lain (aksi lain tidak dipakai)
  "terimatransfer",
  // laporan persediaan: hanya view yang dipakai
  "stokminimum", "mutasi",
];
export const ACTIONS = ["view", "create", "update", "delete"];
export const ALL = MENUS.flatMap((m) => ACTIONS.map((a) => `${m}.${a}`));
export function within(mine: string[], target: string[]) {
  return mine.includes("*") || target.every((p) => mine.includes(p));
}