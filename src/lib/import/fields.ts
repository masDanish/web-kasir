// Kolom yang dikenal import Excel. Murni tanpa database, dipakai juga oleh layar untuk memasangkan kolom.
import { PARTY_LIMITS, type Party } from "../core/party";

export const KINDS = { item: "Item", supplier: "Supplier", pelanggan: "Pelanggan" } as const;
export type Kind = keyof typeof KINDS;
export const MODES = { lewati: "Lewati yang kodenya sudah ada", perbarui: "Perbarui yang kodenya sudah ada" } as const;
export type Mode = keyof typeof MODES;
export const SOURCES = { EXCEL: "Excel", IPOS3: "iPos 3.x" } as const;
export type Source = keyof typeof SOURCES;

export const MAX_ROWS = 10_000;
export const MAX_FILE_BYTES = 10 * 1024 * 1024;

export type Field = {
  key: string;
  label: string;
  /** judul lain yang dianggap sama, huruf kecil */
  aliases?: string[];
  required?: boolean;
  /** text = teks biasa; money = 2 desimal (dibulatkan); qty = 4 desimal; days = hari bulat */
  type: "text" | "money" | "qty" | "days";
  max?: number;
  note?: string;
  samples: string[];
};
type Extra = Partial<Pick<Field, "aliases" | "required" | "note">>;

const text = (key: string, label: string, max: number, samples: string[], x: Extra = {}): Field => ({
  key,
  label,
  max,
  samples,
  type: "text",
  ...x,
});
const number = (key: string, label: string, type: Field["type"], samples: string[], x: Extra = {}): Field => ({
  key,
  label,
  type,
  samples,
  ...x,
});

const ITEM: Field[] = [
  text("code", "Kode", 30, ["BRG001", "BRG001", "BRG002"], {
    required: true,
    aliases: ["kode item", "kode barang", "kodeitem"],
    note: "Satu kode boleh beberapa baris, satu baris untuk tiap satuan.",
  }),
  text("name", "Nama", 100, ["Teh Melati 350 ml", "Teh Melati 350 ml", "Gula Pasir"], {
    required: true,
    aliases: ["nama item", "nama barang", "namaitem"],
  }),
  text("unit", "Satuan", 60, ["pcs", "dus", "kg"], { required: true, aliases: ["satuan dasar"] }),
  number("conversion", "Isi satuan", "qty", ["1", "24", "1"], {
    aliases: ["isi", "konversi", "jumlah konversi"],
    note: "Isi dalam satuan dasar. Kosong atau 1 berarti satuan dasar.",
  }),
  text("barcode", "Barcode", 40, ["8990000000017", "", ""], { aliases: ["kode barcode"] }),
  number("costPrice", "Harga pokok", "money", ["3200", "", "15500"], { aliases: ["harga beli", "hpp", "hargapokok"] }),
  number("price", "Harga jual", "money", ["5000", "115000", "18000"], {
    aliases: ["harga jual 1", "harga level 1", "harga", "hargajual"],
  }),
  number("price2", "Harga jual level 2", "money", [], { aliases: ["harga jual 2", "harga level 2"] }),
  number("price3", "Harga jual level 3", "money", [], { aliases: ["harga jual 3", "harga level 3"] }),
  number("price4", "Harga jual level 4", "money", [], { aliases: ["harga jual 4", "harga level 4"] }),
  text("type", "Tipe", 20, ["Barang", "", "Barang"], {
    aliases: ["tipe item"],
    note: "Barang, Jasa, atau Non Inventory. Kosong berarti Barang. Rakitan dibuat di layar Item.",
  }),
  text("category", "Jenis", 60, ["Minuman", "", "Sembako"], { aliases: ["kategori", "jenis item", "jenis barang"] }),
  text("brand", "Merek", 60, [], { aliases: ["merk"] }),
  text("supplier", "Supplier", 100, [], { note: "Kode atau nama supplier yang sudah ada." }),
  number("minStock", "Stok minimum", "qty", ["12", "", "5"], { aliases: ["stok min", "stock minimum"] }),
  text("rack", "Rak", 30, [], { aliases: ["lokasi rak"] }),
  text("discount", "Diskon", 40, [], { aliases: ["potongan"], note: "Persen, boleh bertingkat: 10+5" }),
  text("description", "Keterangan", 500, [], { aliases: ["catatan"] }),
];

const PARTY_ALIASES: Partial<Record<string, string[]>> = {
  phone: ["telp", "no telp", "no telepon", "no. telepon", "hp", "no hp"],
  postalCode: ["kodepos"],
  province: ["propinsi"],
  contactPerson: ["contact person", "nama kontak"],
  bankAccountNo: ["rekening", "nomor rekening"],
  bankAccountName: ["nama rekening"],
  note: ["catatan"],
} satisfies Partial<Record<keyof Party, string[]>>;
const PARTY_SAMPLES: Partial<Record<string, string[]>> = { phone: ["0800000001"], city: ["Bandung"] };

const party = (names: string[], codes: string[], who: string): Field[] => [
  text("code", "Kode", 20, codes, { required: true, aliases: [`kode ${who}`] }),
  ...Object.entries(PARTY_LIMITS).map(([key, [label, max]]) =>
    key === "name"
      ? text(key, label, max, names, { required: true, aliases: [`nama ${who}`] })
      : text(key, label, max, PARTY_SAMPLES[key] ?? [], { aliases: PARTY_ALIASES[key] }),
  ),
  text("taxNumber", "NPWP", 30, []),
  number("creditDays", "Termin kredit", "days", ["30"], {
    aliases: ["jatuh tempo", "termin", "tempo"],
    note: "Dalam hari, 0 sampai 3650.",
  }),
];

const CUSTOMER: Field[] = [
  ...party(["Warung Contoh", "Ibu Contoh"], ["PLG001", "PLG002"], "pelanggan"),
  number("creditLimit", "Batas kredit", "money", ["1000000"], {
    aliases: ["limit kredit", "limit piutang", "plafon"],
    note: "Kosong atau 0 berarti tidak boleh kredit.",
  }),
  text("group", "Grup", 60, [], { aliases: ["grup pelanggan"], note: "Nama grup yang sudah ada." }),
  text("region", "Wilayah", 60, [], { note: "Nama wilayah yang sudah ada." }),
  text("salesperson", "Sales", 100, [], { note: "Kode atau nama sales yang sudah ada." }),
  text("nik", "NIK", 16, []),
];

export const FIELDS: Record<Kind, Field[]> = {
  item: ITEM,
  supplier: party(["CV Contoh Distribusi", "Grosir Contoh"], ["SUP001", "SUP002"], "supplier"),
  pelanggan: CUSTOMER,
};

/** Kolom berkas (dihitung dari 0) untuk tiap isian. Isian yang tidak dipasangkan tidak ada di sini. */
export type Mapping = Record<string, number>;

const norm = (s: string) =>
  s
    .toLowerCase()
    .replace(/[*:]/g, "")
    .replace(/\(.*?\)/g, "")
    .replace(/[\s_]+/g, " ")
    .trim();

/** Pasangan kolom dari judulnya. Judul yang tidak dikenal dibiarkan, pengguna memasangkannya sendiri. */
export function autoMap(kind: Kind, headers: string[]): Mapping {
  const names = headers.map(norm);
  const used = new Set<number>();
  const mapping: Mapping = {};
  // nama persis lebih dulu, baru nama lain, supaya nama lain tidak merebut kolom milik isian lain
  for (const pass of [0, 1])
    for (const f of FIELDS[kind]) {
      if (f.key in mapping) continue;
      const wanted = pass === 0 ? [norm(f.label)] : (f.aliases ?? []);
      const at = names.findIndex((n, i) => !used.has(i) && wanted.includes(n));
      if (at < 0) continue;
      mapping[f.key] = at;
      used.add(at);
    }
  return mapping;
}

/** Periksa pasangan kolom kiriman browser. Mengembalikan pesan kesalahan, atau null bila sah. */
export function checkMapping(kind: Kind, mapping: Mapping, columns: number): string | null {
  const fields = FIELDS[kind];
  for (const [key, at] of Object.entries(mapping)) {
    if (!fields.some((f) => f.key === key)) return "Isian tidak dikenal.";
    if (!Number.isInteger(at) || at < 0 || at >= columns) return "Kolom tidak valid. Pilih ulang berkasnya.";
  }
  const missing = fields.filter((f) => f.required && !(f.key in mapping)).map((f) => f.label);
  return missing.length ? `Kolom wajib belum dipasangkan: ${missing.join(", ")}.` : null;
}
