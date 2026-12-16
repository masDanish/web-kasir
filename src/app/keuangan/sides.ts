import type { Side } from "@/lib/accounting/settlement";

/** Alamat, hak, dan kata-kata layar pelunasan untuk hutang dan piutang. Aman dipakai di server dan browser. */
export const SETTLE = {
  hutang: {
    path: "/pembelian/pembayaran",
    menu: "bayarhutang",
    title: "Pembayaran Hutang",
    description: "Bayar satu atau banyak faktur supplier sekaligus. Sisa hutang langsung berkurang.",
    party: "Supplier",
    kind: "supplier",
    invoicePath: "/pembelian/faktur",
    invoiceMenu: "pembelian.view",
    debt: "hutang",
    paid: "Dibayar",
    methods: [
      ["CASH", "Tunai"],
      ["TRANSFER", "Transfer bank"],
      ["GIRO", "BG/Cek"],
    ],
  },
  piutang: {
    path: "/penjualan/pembayaran",
    menu: "bayarpiutang",
    title: "Pembayaran Piutang",
    description: "Terima pelunasan satu atau banyak faktur pelanggan sekaligus. Sisa piutang langsung berkurang.",
    party: "Pelanggan",
    kind: "pelanggan",
    invoicePath: "/penjualan/faktur",
    invoiceMenu: "penjualan.view",
    debt: "piutang",
    paid: "Diterima",
    methods: [
      ["CASH", "Tunai"],
      ["TRANSFER", "Transfer bank"],
      ["QRIS", "QRIS"],
      ["DEBIT_CARD", "Kartu debit"],
      ["CREDIT_CARD", "Kartu kredit"],
      ["GIRO", "BG/Cek"],
    ],
  },
} as const satisfies Record<Side, object>;
