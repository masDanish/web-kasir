import type { FormType } from "@/lib/stock-doc";

/** Alamat, hak akses, dan teks tiap dokumen persediaan berformulir. Dipakai server dan browser, jadi hanya data. */
export const KINDS: Record<FormType, { path: string; menu: string; title: string; noun: string; description: string; empty: string }> = {
  ITEM_IN: { path: "/persediaan/masuk", menu: "itemmasuk", title: "Item Masuk", noun: "item masuk", description: "Barang masuk di luar pembelian, misalnya bonus, temuan, atau koreksi.", empty: "Belum ada item masuk." },
  ITEM_OUT: { path: "/persediaan/keluar", menu: "itemkeluar", title: "Item Keluar", noun: "item keluar", description: "Barang keluar di luar penjualan, misalnya rusak, kedaluwarsa, atau dipakai sendiri.", empty: "Belum ada item keluar." },
  TRANSFER: { path: "/persediaan/transfer", menu: "transfer", title: "Transfer Gudang", noun: "transfer", description: "Pindah barang antar gudang. Kiriman ke cabang lain menunggu diterima cabang tujuan.", empty: "Belum ada transfer." },
};
