// Ukuran dan isi label barcode. Semua ukuran dalam milimeter, hanya geometri (bukan uang), jadi memakai number biasa.
// Dipakai server dan browser: pratinjau, cetakan, dan uji memakai hitungan yang sama.
import { code128, QUIET } from "./code128";

export class LabelError extends Error {}

export type Align = "left" | "center" | "right";
export type Box = { x: number; y: number; w: number; h: number; size: number; align: Align; bold: boolean }; // size: pt
export const PARTS = ["name", "barcode", "digits", "price", "code", "cost"] as const;
export type Part = (typeof PARTS)[number];
export const PART_LABEL: Record<Part, string> = {
  name: "Nama item",
  barcode: "Barcode",
  digits: "Tulisan barcode",
  price: "Harga",
  code: "Kode item",
  cost: "Sandi harga pokok",
};
export type Elements = Record<Part, Box | null>; // null = tidak dicetak

export type LabelSize = {
  name: string;
  paper: "ROLL" | "SHEET";
  width: number; // satu label
  height: number;
  columns: number;
  rows: number; // ROLL selalu 1: satu baris label = satu halaman
  pageWidth: number; // ROLL dihitung dari isinya
  pageHeight: number;
  marginTop: number;
  marginLeft: number;
  gapX: number;
  gapY: number;
  elements: Elements;
};

export type LabelItem = {
  itemUnitId: number;
  itemId: number;
  code: string;
  name: string;
  unit: string;
  barcode: string | null; // isi barcode: barcode satuan, atau kode item untuk satuan dasar
  price: string | null; // "Rp5.000" atau "Rp50.000/dus"; null = belum ada harga
  cost: string | null; // harga pokok dalam sandi; null = sandi atau harga pokoknya belum diisi
  problem: string | null; // alasan tidak bisa dicetak
};

export const textOf = (part: Exclude<Part, "barcode">, item: LabelItem): string =>
  ({ name: item.name, digits: item.barcode, price: item.price, code: item.code, cost: item.cost })[part] ?? "";

const MM_PER_PT = 25.4 / 72;
export const LINE = 1.15; // tinggi baris
const r1 = (v: number) => Math.round(v * 10) / 10;

/** Susunan bawaan: nama di atas, barcode selebar label, tulisannya, lalu harga. Dipakai contoh dan tombol "Susun otomatis". */
export function autoElements(width: number, height: number, paper: LabelSize["paper"]): Elements {
  // label di tepi lembar A4 berada di daerah yang tidak bisa dicetak printer (sekitar 4 mm)
  const mx = paper === "SHEET" && width >= 40 ? 4.5 : Math.min(1.5, width * 0.04);
  const my = paper === "SHEET" && height >= 25 ? 2.5 : Math.min(1.5, height * 0.05);
  const inner = height - 2 * my;
  let y = my;
  const box = (share: number, lines: number, p: Partial<Box> = {}): Box => {
    const h = Math.floor(inner * share * 10) / 10;
    const size = Math.max(Math.min(Math.floor((h / lines / LINE / MM_PER_PT) * 2) / 2, 14), 4);
    const b: Box = { x: r1(mx), y: r1(y), w: r1(width - 2 * mx), h, size, align: "center", bold: false, ...p };
    y += inner * share;
    return b;
  };
  return {
    name: box(0.24, height >= 25 ? 2 : 1),
    // barcode sudah punya daerah kosong sendiri, jadi boleh memakai seluruh lebar label rol
    barcode: box(0.42, 1, paper === "ROLL" ? { x: 0, w: width } : {}),
    digits: box(0.14, 1),
    price: box(0.2, 1, { bold: true }),
    code: null,
    cost: null,
  };
}

const roll = (name: string, width: number, height: number, columns: number, gapX: number, marginLeft: number) =>
  finish({
    name,
    paper: "ROLL",
    width,
    height,
    columns,
    rows: 1,
    pageWidth: 0,
    pageHeight: 0,
    marginTop: 0,
    marginLeft,
    gapX,
    gapY: 0,
    elements: autoElements(width, height, "ROLL"),
  });

/** Rol: satu halaman cetak = satu baris label. Jarak antar baris diurus sensor printer. */
function finish(t: LabelSize): LabelSize {
  if (t.paper === "SHEET") return t;
  const pageWidth = r2(2 * t.marginLeft + t.columns * t.width + (t.columns - 1) * t.gapX);
  return { ...t, rows: 1, pageWidth, pageHeight: t.height, marginTop: 0, gapY: 0 };
}
const r2 = (v: number) => Math.round(v * 100) / 100;

/** Contoh siap pakai, selalu ada di daftar pilihan. */
export const PRESETS: LabelSize[] = [
  roll("Rol 33 x 15 mm, 3 kolom", 33, 15, 3, 2, 1),
  roll("Rol 50 x 30 mm", 50, 30, 1, 0, 0),
  {
    name: "Lembar A4, 3 x 8 label (70 x 37 mm)",
    paper: "SHEET",
    width: 70,
    height: 37,
    columns: 3,
    rows: 8,
    pageWidth: 210,
    pageHeight: 297,
    marginTop: 0.5,
    marginLeft: 0,
    gapX: 0,
    gapY: 0,
    elements: autoElements(70, 37, "SHEET"),
  },
];

/** Periksa isian dari browser. */
export function parseLabelSize(raw: unknown): LabelSize {
  const r = (typeof raw === "object" && raw !== null ? raw : {}) as Record<string, unknown>;
  const num = (v: unknown, label: string, min: number, max: number) => {
    const t = String(v ?? "")
      .trim()
      .replace(",", ".");
    const n = Number(t);
    if (!/^\d{1,4}(\.\d{1,2})?$/.test(t) || n < min || n > max)
      throw new LabelError(`${label} harus ${min} sampai ${max}, paling banyak 2 angka di belakang koma.`);
    return n;
  };
  const int = (v: unknown, label: string, max: number) => {
    const n = num(v, label, 1, max);
    if (!Number.isInteger(n)) throw new LabelError(`${label} harus bilangan bulat.`);
    return n;
  };
  const name = typeof r.name === "string" ? r.name.trim().replace(/\s+/g, " ") : "";
  if (name.length < 3 || name.length > 60) throw new LabelError("Nama ukuran wajib diisi, 3 sampai 60 huruf.");
  if (r.paper !== "ROLL" && r.paper !== "SHEET") throw new LabelError("Pilih jenis kertas.");
  const sheet = r.paper === "SHEET";
  const width = num(r.width, "Lebar label", 10, 300);
  const height = num(r.height, "Tinggi label", 5, 300);
  const src = (typeof r.elements === "object" && r.elements !== null ? r.elements : {}) as Record<string, unknown>;
  const elements = Object.fromEntries(
    PARTS.map((part) => {
      const e = src[part];
      if (typeof e !== "object" || e === null) return [part, null];
      const b = e as Record<string, unknown>;
      const label = PART_LABEL[part];
      const box: Box = {
        x: num(b.x, `${label}: jarak kiri`, 0, 300),
        y: num(b.y, `${label}: jarak atas`, 0, 300),
        w: num(b.w, `${label}: lebar`, 1, 300),
        h: num(b.h, `${label}: tinggi`, 1, 300),
        size: num(b.size, `${label}: ukuran huruf`, 3, 72),
        align: b.align === "left" || b.align === "right" ? b.align : "center",
        bold: b.bold === true,
      };
      if (box.x + box.w > width + 0.01 || box.y + box.h > height + 0.01)
        throw new LabelError(`${label} keluar dari tepi label.`);
      return [part, box];
    }),
  ) as Elements;
  if (PARTS.every((p) => elements[p] === null)) throw new LabelError("Pilih minimal satu isi label.");
  const t = finish({
    name,
    paper: r.paper,
    width,
    height,
    columns: int(r.columns, "Jumlah kolom", 10),
    rows: sheet ? int(r.rows, "Jumlah baris", 60) : 1,
    pageWidth: sheet ? num(r.pageWidth, "Lebar kertas", 20, 500) : 0,
    pageHeight: sheet ? num(r.pageHeight, "Tinggi kertas", 20, 500) : 0,
    marginTop: sheet ? num(r.marginTop, "Jarak atas kertas", 0, 100) : 0,
    marginLeft: num(r.marginLeft, "Jarak kiri kertas", 0, 100),
    gapX: num(r.gapX, "Jarak antar kolom", 0, 100),
    gapY: sheet ? num(r.gapY, "Jarak antar baris", 0, 100) : 0,
    elements,
  });
  const usedX = t.marginLeft + t.columns * t.width + (t.columns - 1) * t.gapX;
  const usedY = t.marginTop + t.rows * t.height + (t.rows - 1) * t.gapY;
  if (usedX > t.pageWidth + 0.01)
    throw new LabelError(`Label melebihi lebar kertas: butuh ${r2(usedX)} mm, kertasnya ${t.pageWidth} mm.`);
  if (usedY > t.pageHeight + 0.01)
    throw new LabelError(`Label melebihi tinggi kertas: butuh ${r2(usedY)} mm, kertasnya ${t.pageHeight} mm.`);
  return t;
}

/** Letak tiap label per halaman. skip = label pertama lembar yang sudah terpakai. */
export function labelPages<T>(t: LabelSize, items: T[], skip = 0): { x: number; y: number; item: T }[][] {
  const perPage = t.columns * t.rows;
  const pages: { x: number; y: number; item: T }[][] = [];
  items.forEach((item, i) => {
    const at = i + Math.min(Math.max(skip, 0), perPage - 1);
    const slot = at % perPage;
    const col = slot % t.columns;
    const row = Math.floor(slot / t.columns);
    (pages[Math.floor(at / perPage)] ??= []).push({
      x: r2(t.marginLeft + col * (t.width + t.gapX)),
      y: r2(t.marginTop + row * (t.height + t.gapY)),
      item,
    });
  });
  return pages;
}

/** Garis terhalus yang masih aman dibaca pemindai genggam dan kamera. */
export const SAFE_MODULE = 0.19;
const DOT = { ROLL: 25.4 / 203, SHEET: 25.4 / 600 }; // titik printer label 203 dpi, inkjet dan laser 600 dpi

const MIN_QUIET = 4; // modul

/**
 * Susun barcode di dalam kotak selebar `width` mm. Lebar modul dibulatkan ke kelipatan titik printer, supaya semua garis
 * dicetak sama tebalnya. Bila garisnya terlalu halus, daerah kosong di tepi dikurangi dulu (`tight`). null = tidak muat.
 */
export function fitBarcode(
  text: string,
  width: number,
  paper: LabelSize["paper"],
): { x: number; bars: { x: number; w: number }[]; thin: boolean; tight: boolean } | null {
  const c = code128(text);
  if (!c) return null;
  const dot = DOT[paper];
  const unitFor = (quiet: number) => Math.floor(width / (c.modules + 2 * quiet) / dot + 1e-6) * dot;
  let unit = unitFor(QUIET); // lebar 1 modul (mm)
  const tight = unit < SAFE_MODULE && unitFor(MIN_QUIET) >= SAFE_MODULE;
  if (tight) unit = unitFor(MIN_QUIET);
  if (unit <= 0) return null;
  return {
    x: (width - c.modules * unit) / 2,
    bars: c.bars.map((b) => ({ x: b.x * unit, w: b.w * unit })),
    thin: unit < SAFE_MODULE,
    tight,
  };
}

/** Masalah barcode sebuah item pada ukuran ini, atau null bila aman dicetak. */
export function barcodeIssue(t: LabelSize, item: LabelItem): { fatal: boolean; text: string } | null {
  if (item.problem) return { fatal: true, text: item.problem };
  const box = t.elements.barcode;
  if (!box) return null;
  const fit = item.barcode === null ? null : fitBarcode(item.barcode, box.w, t.paper);
  if (!fit) return { fatal: true, text: "barcode tidak muat di label ini, pakai label yang lebih lebar" };
  if (fit.thin) return { fatal: false, text: "garis barcodenya sangat halus, coba pindai satu label dulu" };
  return fit.tight ? { fatal: false, text: "barcodenya hampir selebar label, coba pindai satu label dulu" } : null;
}
