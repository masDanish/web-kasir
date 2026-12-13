import type { CashType } from "@/generated/prisma/enums";

/** Alamat, hak, dan kata-kata layar kas. Aman dipakai di server dan browser. */
export const CASH_PAGE = {
  IN: {
    path: "/kas/masuk",
    menu: "kasmasuk",
    title: "Kas Masuk",
    add: "Catat kas masuk",
    description: "Uang masuk di luar penjualan dan pelunasan piutang, misalnya setoran modal.",
    main: "Masuk ke kas/bank",
    other: "Dari akun",
    example: "Contoh: setoran modal pemilik",
  },
  OUT: {
    path: "/kas/keluar",
    menu: "kaskeluar",
    title: "Kas Keluar",
    add: "Catat kas keluar",
    description: "Uang keluar di luar pembelian dan pembayaran hutang, misalnya listrik dan gaji.",
    main: "Keluar dari kas/bank",
    other: "Untuk akun",
    example: "Contoh: bayar listrik Desember",
  },
  TRANSFER: {
    path: "/kas/transfer",
    menu: "kastransfer",
    title: "Transfer Kas",
    add: "Pindahkan kas",
    description: "Pindahkan uang antara kas dan bank di cabang ini.",
    main: "Dari kas/bank",
    other: "Ke kas/bank",
    example: "Contoh: setor hasil penjualan ke bank",
  },
} as const satisfies Record<CashType, object>;
