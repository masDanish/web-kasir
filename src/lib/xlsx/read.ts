// Membaca lembar pertama yang terlihat dari berkas .xlsx sebagai teks dan angka. Rumus dibaca dari hasil terakhirnya.
import { XlsxError, Zip } from "./zip";

export { XlsxError };

/** number: ditulis Excel sebagai angka. text: sudah pasti diketik sebagai teks. Nilainya selalu string, tidak pernah float. */
export type XCell = { kind: "text" | "number" | "error"; value: string };
export type XRow = { no: number; cells: XCell[] }; // no = nomor baris seperti di Excel; sel kosong = text ""
export type XSheet = { name: string; rows: XRow[] };

const MAX_COLS = 100;
const EMPTY: XCell = { kind: "text", value: "" };
const ENTITY: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };

const decode = (s: string) =>
  s
    .replace(/&(?:#x([0-9a-f]+)|#(\d+)|(\w+));/gi, (all, hex, dec, name) => {
      const code = hex ? parseInt(hex, 16) : dec ? Number(dec) : 0;
      if (hex || dec) return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : "";
      return ENTITY[name] ?? all;
    })
    // Excel menulis karakter kontrol sebagai _x000D_
    .replace(/_x([0-9A-F]{4})_/g, (_, h) => String.fromCharCode(parseInt(h, 16)))
    .replace(/\r\n?/g, "\n");

const attr = (tag: string, name: string) => {
  const m = new RegExp(`(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`).exec(tag);
  return m ? decode(m[1] ?? m[2]) : null;
};

/** Gabungan semua <t>, tanpa cara baca fonetik. */
const textOf = (xml: string) =>
  [
    ...xml
      .replace(/<(?:\w+:)?rPh\b[\s\S]*?<\/(?:\w+:)?rPh>/g, "")
      .matchAll(/<(?:\w+:)?t(?:\s[^>]*)?>([\s\S]*?)<\/(?:\w+:)?t>/g),
  ]
    .map((m) => decode(m[1]))
    .join("");

/** "AB12" menjadi 27 (kolom dihitung dari 0). */
function columnOf(ref: string): number {
  let n = 0;
  for (const c of /^[A-Z]+/.exec(ref)?.[0] ?? "") n = n * 26 + c.charCodeAt(0) - 64;
  return n - 1;
}

/**
 * Angka Excel tersimpan sebagai pecahan biner, jadi 1,1 bisa tertulis 1.1000000000000001. Ketelitian Excel 15 angka,
 * maka dibulatkan ke 15 angka penting lalu ditulis tanpa bentuk 1E+3. Ini satu-satunya tempat angka lewat float.
 */
export function plainNumber(raw: string): string | null {
  const n = Number(raw);
  if (raw.trim() === "" || !Number.isFinite(n)) return null;
  const [mantissa, exponent] = n.toExponential(14).split("e");
  const negative = mantissa.startsWith("-");
  const digits = mantissa.replace(/[-.]/g, "");
  const point = Number(exponent) + 1;
  let text: string;
  if (point <= 0) text = `0.${"0".repeat(-point)}${digits}`;
  else if (point >= digits.length) text = digits + "0".repeat(point - digits.length);
  else text = `${digits.slice(0, point)}.${digits.slice(point)}`;
  if (text.includes(".")) text = text.replace(/\.?0+$/, "");
  return negative && text !== "0" ? `-${text}` : text;
}

function sharedStrings(zip: Zip): string[] {
  const xml = zip.text("xl/sharedStrings.xml");
  if (!xml) return [];
  return [...xml.matchAll(/<(?:\w+:)?si(?:\s[^>]*)?(?:\/>|>([\s\S]*?)<\/(?:\w+:)?si>)/g)].map((m) =>
    textOf(m[1] ?? ""),
  );
}

/** Lembar pertama yang tidak disembunyikan, beserta letak berkasnya. */
function firstSheet(zip: Zip): { name: string; path: string } {
  const book = zip.text("xl/workbook.xml");
  const rels = zip.text("xl/_rels/workbook.xml.rels");
  if (!book || !rels)
    throw new XlsxError("Berkas bukan .xlsx. Simpan ulang dari Excel sebagai Excel Workbook (.xlsx).");
  for (const [, tag] of book.matchAll(/<(?:\w+:)?sheet\s([^>]*?)\/?>/g)) {
    if ((attr(tag, "state") ?? "visible") !== "visible") continue;
    const id = /(?:^|\s)\w+:id\s*=\s*["']([^"']*)/.exec(tag)?.[1];
    const rel = [...rels.matchAll(/<(?:\w+:)?Relationship\s([^>]*?)\/?>/g)].find((r) => attr(r[1], "Id") === id);
    const target = rel && attr(rel[1], "Target");
    if (target)
      return { name: attr(tag, "name") ?? "", path: target.startsWith("/") ? target.slice(1) : `xl/${target}` };
  }
  throw new XlsxError("Berkas tidak punya lembar yang terlihat.");
}

export function readXlsx(data: Uint8Array, maxRows: number): XSheet {
  const buf = Buffer.from(data.buffer, data.byteOffset, data.byteLength);
  if (buf.length >= 8 && buf.readUInt32BE(0) === 0xd0cf11e0)
    throw new XlsxError(
      "Format .xls lama atau berkas bersandi tidak didukung. Simpan ulang sebagai .xlsx tanpa sandi.",
    );
  const zip = new Zip(buf);
  const { name, path } = firstSheet(zip);
  const xml = zip.text(path);
  if (xml === null) throw new XlsxError("Isi lembar tidak ditemukan. Simpan ulang dari Excel.");
  const strings = sharedStrings(zip);

  const rows: XRow[] = [];
  let last = 0;
  for (const [, tag, inner] of xml.matchAll(/<(?:\w+:)?row(\s[^>]*?)?(?:\/>|>([\s\S]*?)<\/(?:\w+:)?row>)/g)) {
    const no = Number(attr(tag ?? "", "r")) || last + 1;
    last = no;
    const cells: XCell[] = [];
    let next = 0;
    for (const [, head, body] of (inner ?? "").matchAll(/<(?:\w+:)?c(\s[^>]*?)?(?:\/>|>([\s\S]*?)<\/(?:\w+:)?c>)/g)) {
      const ref = attr(head ?? "", "r");
      const col = ref ? columnOf(ref) : next;
      next = col + 1;
      if (col < 0 || col >= MAX_COLS) continue;
      const cell = cellOf(attr(head ?? "", "t") ?? "n", body ?? "", strings);
      while (cells.length < col) cells.push(EMPTY);
      cells[col] = cell;
    }
    if (cells.every((c) => c.value.trim() === "")) continue; // baris kosong dilewati, nomornya tetap dihitung
    if (rows.length >= maxRows) throw new XlsxError(`Terlalu banyak baris. Maksimal ${maxRows} baris sekali import.`);
    rows.push({ no, cells });
  }
  return { name, rows };
}

function cellOf(type: string, body: string, strings: string[]): XCell {
  if (type === "inlineStr") return { kind: "text", value: textOf(body) };
  const v = /<(?:\w+:)?v(?:\s[^>]*)?>([\s\S]*?)<\/(?:\w+:)?v>/.exec(body)?.[1];
  if (v === undefined) return EMPTY;
  if (type === "s") return { kind: "text", value: strings[Number(v)] ?? "" };
  if (type === "str" || type === "d") return { kind: "text", value: decode(v) };
  if (type === "b") return { kind: "text", value: v.trim() === "1" ? "ya" : "tidak" };
  if (type === "e") return { kind: "error", value: decode(v) };
  const n = plainNumber(v);
  return n === null ? { kind: "error", value: decode(v) } : { kind: "number", value: n };
}
