// CSV untuk Excel berbahasa Indonesia: pemisah titik koma, desimal koma, UTF-8 dengan BOM.
import type { Cell, Column, Kind } from "./types";

const quote = (v: string) => (/[";\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);

export function csvCell(v: Cell, kind: Kind = "text"): string {
  if (v === null || v === "") return "";
  if (kind === "money" || kind === "qty") {
    // angka datang dari database sebagai teks, jadi tidak pernah lewat float; nol di ekor dibuang
    const plain = v.includes(".") ? v.replace(/\.?0+$/, "") : v;
    return plain.replace(".", ",");
  }
  if (kind === "date") return v;
  // barcode dan nomor telepon: tanpa ini Excel membuang nol di depan atau menampilkan 8,99E+12
  if (/^(0\d+|\d{12,})$/.test(v)) return quote(`="${v}"`);
  // teks dari pengguna yang diawali tanda ini akan dijalankan Excel sebagai rumus
  return quote(/^[=+\-@\t\r]/.test(v) ? `'${v}` : v);
}

export function toCsv(columns: Column[], rows: Cell[][], totals?: Cell[]): string {
  const line = (cells: Cell[]) => cells.map((c, i) => csvCell(c, columns[i].kind)).join(";");
  const out = [columns.map((c) => quote(c.header)).join(";"), ...rows.map(line)];
  if (totals) out.push(["TOTAL", ...totals.slice(1).map((c, i) => csvCell(c, columns[i + 1].kind))].join(";"));
  return `﻿${out.join("\r\n")}\r\n`;
}
