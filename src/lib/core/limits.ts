// Batasan tambahan sebuah role (Role.limits), seperti tab Transaksi, Tampilan Menu, dan "Pengaturan dan Lainnya" di
// Kelompok Akses User iPOS. Isinya pembatas, bukan izin: role tanpa batasan bekerja seperti sebelum batasan ini ada.
// Di formulir role labelnya kalimat izin; yang tidak dicentang disimpan sebagai batasan.
import { within } from "./permissions";

export type RoleRights = { permissions: string[]; limits: string[] };
type Choice = { key: string; label: string };

/** Menu yang tanggal dokumennya bisa dikunci ke hari ini ("Kunci No & Tgl" di iPOS; nomor memang selalu otomatis). */
export const DATE_MENUS = [
  "pesananbeli",
  "pembelian",
  "bayarhutang",
  "pesananjual",
  "penjualan",
  "bayarpiutang",
  "itemmasuk",
  "itemkeluar",
  "transfer",
  "kasmasuk",
  "kaskeluar",
  "kastransfer",
  "jurnal",
];
export const dateLimit = (menu: string) => `tgl:${menu}`;

export const LIMIT_GROUPS: { title: string; note?: string; items: Choice[] }[] = [
  {
    title: "Isian transaksi",
    items: [
      { key: "akun", label: "Memilih akun kas, pajak, biaya, dan akun lawan di transaksi" },
      { key: "harga", label: "Mengubah harga jual di transaksi (perlu juga hak Ubah harga dan diskon saat menjual)" },
      { key: "potongan", label: "Mengisi potongan di pembelian dan penjualan" },
      { key: "komisi", label: "Mengisi komisi sales di faktur dan kasir" },
      { key: "jualbeli", label: "Mengubah harga jual dari faktur pembelian" },
    ],
  },
  {
    title: "Melihat harga pokok, harga jual, dan stok",
    note: "Hanya mengatur layar yang disebut. Laporan diatur dengan hak laporan di tab Laporan.",
    items: [
      { key: "pokokitem", label: "Harga pokok di master item, daftar harga, ekspor, dan cetak daftar" },
      { key: "pokokbeli", label: "Harga beli terakhir di faktur dan retur pembelian" },
      { key: "pokokpesanan", label: "Harga beli terakhir di pesanan pembelian" },
      { key: "pokokmasuk", label: "Harga pokok di item masuk dan item keluar" },
      { key: "hargatransfer", label: "Harga pokok di transfer gudang" },
      { key: "jualcari", label: "Harga jual di pencarian item penjualan" },
      { key: "stokcari", label: "Stok di pencarian item" },
    ],
  },
  {
    title: "Kasir",
    note: "Menghapus barang dan mengganti jumlah terjadi di browser sebelum nota disimpan, jadi dua batasan itu hanya di layar.",
    items: [
      { key: "kasirhapus", label: "Menghapus barang dari keranjang dan membuang transaksi yang ditahan" },
      { key: "kasirjumlah", label: "Mengganti jumlah barang" },
      { key: "kasirpending", label: "Menahan transaksi (pending)" },
      { key: "kasirlaporan", label: "Membuka laporan shift" },
      { key: "kasirtutup", label: "Keluar dari layar kasir ke menu lain" },
    ],
  },
];

/** Kelompok menu samping yang bisa disembunyikan; hanya tampilannya, halamannya tetap diatur hak akses. */
export const MENU_GROUPS = [
  "Master Data",
  "Pembelian",
  "Penjualan",
  "Persediaan",
  "Akuntansi",
  "Laporan",
  "Proses Data",
  "Pengaturan",
];
export const menuLimit = (title: string) => `menu:${title}`;

/** Bukan pembatas, hanya pilihan tampilan, jadi tidak ikut diperiksa saat memberi role. */
export const START_CASHIER = "mulaikasir";

export const ALL_LIMITS = [
  ...DATE_MENUS.map(dateLimit),
  ...LIMIT_GROUPS.flatMap((g) => g.items.map((i) => i.key)),
  ...MENU_GROUPS.map(menuLimit),
  START_CASHIER,
];

/** Role ini dibatasi pada butir itu? Role Admin tidak pernah dibatasi. */
export const limitedBy = (role: RoleRights, key: string) =>
  !role.permissions.includes("*") && role.limits.includes(key);

/** Boleh memberi, mengubah, atau menghapus role ini: haknya tidak melebihi pelaku, dan batasan pelaku ikut berlaku di sana. */
export function mayGive(actor: RoleRights, target: RoleRights): boolean {
  if (actor.permissions.includes("*")) return true;
  return (
    within(actor.permissions, target.permissions) &&
    actor.limits.every((l) => l === START_CASHIER || target.limits.includes(l))
  );
}
