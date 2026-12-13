import type { FormType } from "@/lib/stock/stock-doc";

/** Alamat, hak akses, dan teks tiap dokumen persediaan berformulir. Dipakai server dan browser, jadi hanya data. */
type Kind = { path: string; menu: string; title: string; noun: string; description: string; empty: string };

export const KINDS: Record<FormType, Kind> = {
  ITEM_IN: {
    path: "/persediaan/masuk",
    menu: "itemmasuk",
    title: "Item Masuk",
    noun: "item masuk",
    description: "Barang masuk di luar pembelian, misalnya bonus, temuan, atau koreksi.",
    empty: "Belum ada item masuk.",
  },
  ITEM_OUT: {
    path: "/persediaan/keluar",
    menu: "itemkeluar",
    title: "Item Keluar",
    noun: "item keluar",
    description: "Barang keluar di luar penjualan, misalnya rusak, kedaluwarsa, atau dipakai sendiri.",
    empty: "Belum ada item keluar.",
  },
  TRANSFER: {
    path: "/persediaan/transfer",
    menu: "transfer",
    title: "Transfer Gudang",
    noun: "transfer",
    description: "Pindah barang antar gudang. Kiriman ke cabang lain menunggu diterima cabang tujuan.",
    empty: "Belum ada transfer.",
  },
};

/** Terpisah dari KINDS: opname punya formulir dan aksi sendiri, dan actions.ts hanya menerima jenis yang ada di KINDS. */
export const OPNAME: Kind = {
  path: "/persediaan/opname",
  menu: "opname",
  title: "Stok Opname",
  noun: "opname",
  description: "Hitung stok fisik per gudang. Posting hanya mencatat selisihnya, jadi penjualan boleh tetap berjalan.",
  empty: "Belum ada opname.",
};
