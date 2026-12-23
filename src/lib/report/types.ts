// Bentuk satu laporan (Modul 11). Layar, cetakan, dan CSV memakai definisi yang sama, jadi angkanya tidak bisa berbeda.
import type { Prisma } from "../../generated/prisma/client";

export type Db = Prisma.TransactionClient;
export type Page = { skip: number; take: number };

/** Cabang yang dilaporkan beserta batas harinya sendiri (UTC), karena zona waktu tiap cabang bisa berbeda. */
export type ReportBranch = { id: number; code: string; name: string; timezone: string; from: Date; until: Date };

export type Option = { value: string; label: string };
type Options = Option[] | ((db: Db, branches: Pick<ReportBranch, "id">[]) => Promise<Option[]>);
/** range = "dari s/d" seperti di iPOS, isinya di values `<name>1` dan `<name>2`; multi = boleh beberapa, dipisah koma; check = "1" bila dicentang. */
export type Filter =
  | { type: "text"; name: string; label: string; placeholder?: string }
  | { type: "range"; name: string; label: string; input?: "date"; suggest?: (db: Db) => Promise<Option[]> }
  | { type: "multi"; name: string; label: string; all: string; options: Options }
  | { type: "check"; name: string; label: string }
  | {
      type: "select";
      name: string;
      label: string;
      all?: string; // label pilihan kosong; tanpa ini pilihan pertama yang dipakai
      options: Options;
    };

/** Isi sel selalu teks mentah: angka "1250000.50", tanggal "2026-12-14" atau "2026-12-14 23:30" menurut zona waktu cabang. */
export type Cell = string | null;
export type Kind = "text" | "money" | "qty" | "date";
export type Column = { header: string; kind?: Kind; multi?: boolean }; // multi = hanya tampil bila lebih dari satu cabang
export type Row = {
  id: string;
  cells: Cell[];
  href?: string; // rincian dokumen, dipasang di kolom pertama
  tone?: "head" | "total" | "minus"; // judul kelompok, jumlah kelompok, baris pembatalan
  level?: number; // menjorok, untuk laporan bertingkat
  wide?: boolean; // hanya sel pertama yang berisi, dan ia memakai seluruh lebar tabel
  made?: boolean; // judul atau jumlah kelompok yang disisipkan, tidak dihitung sebagai baris
  image?: { itemId: number; version: number | null }; // gambar barang di laporan bergambar
};
/** totals searah dengan kolom (null = kosong); grand = kotak "Total Keseluruhan" di bawah tabel. */
export type Summary = { n: number; totals?: Cell[]; grand?: { label: string; value: string; kind: Kind }[] };

export type ReportCtx = {
  branches: ReportBranch[];
  active: { id: number; timezone: string }; // cabang yang sedang dipilih pengguna
  from: string; // YYYY-MM-DD
  to: string;
  values: Record<string, string>; // isi saringan yang sudah diperiksa; "" = tidak disaring
  can: (permission: string) => boolean;
  ledgerAccounts?: number[]; // Buku Besar hanya untuk akun ini; kosong = semua
};

/** Grafik satu deret di atas tabel; isinya dari kolom tabel yang sama. "bar" mendatar untuk nama, "column" tegak untuk waktu. */
export type ChartSpec = { form: "bar" | "column"; label: string; value: string }; // label dan value = judul kolom
export type Chart = {
  form: ChartSpec["form"];
  title: string;
  kind?: Kind;
  points: { label: string; value: string }[];
};

export type ReportDef = {
  slug: string;
  title: string;
  description: string;
  kind?: string; // nama di daftar Jenis Laporan
  /** period = dari dan sampai, month = satu bulan penuh, date = posisi per satu tanggal, none = keadaan sekarang. */
  time: "period" | "month" | "date" | "none";
  clock?: boolean; // periode boleh dibatasi jam
  layout?: "catalog"; // satu kartu per baris, bukan tabel
  branch: boolean; // false = data bersama semua cabang (master)
  filters: Filter[];
  columns: Column[];
  note?: string;
  chart?: (values: Record<string, string>) => ChartSpec;
  unit?: string; // sebutan satu baris, bawaan "baris"
  summary: (db: Db, ctx: ReportCtx) => Promise<Summary>;
  rows: (db: Db, ctx: ReportCtx, page: Page) => Promise<Row[]>;
};

/** Satu menu laporan iPOS. Isinya beberapa Jenis Laporan yang saringannya sama; href = halaman lain di luar kerangka laporan. */
export type ReportMenu = { title: string; section?: string } & (
  { kinds: ReportDef[] } | { href: string; description: string; permission: string }
);

export type ReportGroup = {
  slug: string;
  title: string;
  description: string;
  permission: string;
  menus: ReportMenu[]; // urutan dan namanya sama dengan menu Laporan iPOS
  reports: ReportDef[]; // semua laporan kelompok ini, termasuk isi `menus`
};
