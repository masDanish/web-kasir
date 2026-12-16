// Ekspor faktur pajak keluaran: XML untuk Coretax dan CSV untuk e-Faktur lama. Susunan elemen dan kolomnya dicocokkan dengan
// hasil ekspor iPOS 4.0.9.0 (2026-12-16). Bedanya: potongan nota dibagi ke tiap barang, supaya PPN di berkas sama dengan PPN di faktur.
import { Prisma } from "../../generated/prisma/client";
import { PosError } from "../pos/pos-pricing";
import { contains } from "../report/documents";
import { at } from "../report/context";
import { digits, nitkuOf, npwp16, TAX_DOCUMENTS } from "./tax-party";

const D = Prisma.Decimal;
type Dec = Prisma.Decimal;
type Db = Prisma.TransactionClient;
const sql = Prisma.sql;
const none = Prisma.empty;

export const MAX_TAX_ROWS = 5000;
/** Satu berkas paling banyak memuat sekian faktur; iPOS juga memecahnya (100 sampai 1.000). */
export const PER_FILE = 1000;
const UNIT = "UM.0033"; // "lainnya"; iPOS juga selalu memakai kode ini
const NO_CODE = "000000";

/** Yang tidak dipungut (07) dan dibebaskan (08) tidak disediakan: perlu keterangan tambahan yang tidak dicatat aplikasi ini. */
export const TAX_CODES: Record<string, string> = {
  "01": "Kepada selain pemungut PPN",
  "02": "Kepada instansi pemerintah pemungut PPN",
  "03": "Kepada pemungut PPN selain instansi pemerintah",
  "04": "DPP nilai lain (11/12 x 12%)",
  "05": "Besaran tertentu",
  "06": "Kepada orang pribadi pemegang paspor asing",
  "09": "Penyerahan aktiva (pasal 16D)",
  "10": "Penyerahan lainnya",
};
/** Tarif 11 = 12% atas DPP nilai lain 11/12, untuk barang tidak mewah. Tarif 12 = penuh. Tarif lain tidak dikenal Coretax. */
export const defaultCode = (rate: Dec) => (rate.eq(11) ? "04" : "01");

export type TaxFilter = {
  from: Date;
  until: Date;
  customer: string;
  number: string;
  warehouseId: number | null;
  type: "SALE" | "POS_SALE" | null;
};
export type Seller = { tin: string; nitku: string; name: string; address: string };
export type TaxLine = {
  code: string;
  name: string;
  kind: "A" | "B";
  taxCode: string;
  price: Dec;
  qty: Dec;
  discount: Dec;
  base: Dec; // dasar pengenaan sebelum nilai lain
  otherBase: Dec; // DPP nilai lain
  vat: Dec;
};
export type TaxInvoice = {
  id: number;
  type: "SALE" | "POS_SALE";
  number: string;
  day: string; // YYYY-MM-DD menurut cabang
  code: string;
  taxInvoiceNo: string | null;
  buyer: {
    tin: string;
    document: string;
    country: string;
    documentNumber: string;
    name: string;
    address: string;
    email: string;
    nitku: string;
  };
  base: Dec;
  vat: Dec;
  vatRate: Dec;
  lines: TaxLine[];
  problems: string[]; // kosong = siap diekspor
};

/** null = NPWP perusahaan belum diisi atau bukan 15/16 angka. */
export async function readSeller(db: Db): Promise<Seller | null> {
  const v = ((await db.setting.findUnique({ where: { key: "company" } }))?.value ?? {}) as Record<string, unknown>;
  const text = (k: string) => (typeof v[k] === "string" ? (v[k] as string) : "");
  const tin = npwp16(text("taxNumber"));
  if (!tin) return null;
  return { tin, nitku: nitkuOf(text("nitku"), tin), name: text("name"), address: text("address") };
}

type Buyer = Prisma.CustomerGetPayload<object> | null;
export function buyerOf(c: Buyer): { buyer: TaxInvoice["buyer"]; problems: string[] } {
  const empty = { tin: "", document: "", country: "", documentNumber: "", name: "", address: "", email: "", nitku: "" };
  if (!c) return { buyer: { ...empty, name: "Umum" }, problems: ["pelanggan umum, tanpa data pajak"] };
  const problems: string[] = [];
  const name = c.taxName || c.name;
  const address = c.taxAddress || c.address || "";
  if (!address) problems.push("alamat kosong");
  const npwp = npwp16(c.taxNumber);
  const own = { NATIONAL_ID: c.nik, PASSPORT: c.passportNo, OTHER_ID: c.otherDocNo, TIN: null }[c.taxDocument];
  if (c.taxDocument === "TIN" && !npwp) problems.push(c.taxNumber ? "NPWP bukan 15 atau 16 angka" : "NPWP kosong");
  if (c.taxDocument !== "TIN" && !own) problems.push(`${TAX_DOCUMENTS[c.taxDocument].label} kosong`);
  const byNpwp = c.taxDocument === "TIN";
  return {
    buyer: {
      tin: byNpwp ? (npwp ?? "") : "0".repeat(16),
      document: TAX_DOCUMENTS[c.taxDocument].code,
      country: c.taxCountry,
      documentNumber: byNpwp ? "" : (own ?? ""),
      name,
      address,
      email: c.email ?? "",
      nitku: byNpwp ? (npwp ? nitkuOf(c.nitku, npwp) : "") : NO_CODE,
    },
    problems,
  };
}

const ELEVEN_TWELFTHS = (v: Dec) => v.mul(11).div(12).toDecimalPlaces(2, D.ROUND_HALF_UP);

/** Bagi sebuah nilai menurut bobot sampai sen terakhir: jumlah bagiannya selalu sama dengan nilainya. */
export function shareOut(total: Dec, weights: Dec[]): Dec[] {
  const all = weights.reduce((s, w) => s.add(w), new D(0));
  let [seen, given] = [new D(0), new D(0)];
  return weights.map((w) => {
    seen = seen.add(w);
    const until = all.isZero() ? new D(0) : total.mul(seen).div(all).toDecimalPlaces(2, D.ROUND_HALF_UP);
    const part = until.sub(given);
    given = until;
    return part;
  });
}

type RawLine = {
  code: string;
  name: string;
  taxKind: string | null;
  taxCode: string | null;
  qty: Dec;
  price: Dec;
  netTotal: Dec;
};
/** Harga di faktur "sudah termasuk pajak" dikeluarkan pajaknya; potongan = harga x jumlah dikurangi dasar pengenaannya. */
export function taxLines(
  doc: { tax: Dec; taxRate: Dec; taxMode: string },
  lines: RawLine[],
): { lines: TaxLine[]; base: Dec } {
  const vats = shareOut(
    doc.tax,
    lines.map((l) => l.netTotal),
  );
  const list = lines.map((l, i): TaxLine => {
    const gross = doc.taxMode === "INCLUDE" ? l.price.mul(100).div(doc.taxRate.add(100)) : l.price;
    const price = gross.toDecimalPlaces(2, D.ROUND_HALF_UP);
    const cut = price.mul(l.qty).toDecimalPlaces(2, D.ROUND_HALF_UP).sub(l.netTotal);
    return {
      code: l.code,
      name: l.name,
      kind: l.taxKind === "B" ? "B" : "A",
      taxCode: digits(l.taxCode).padEnd(6, "0").slice(0, 6),
      price,
      qty: l.qty,
      discount: D.max(cut, 0),
      base: l.netTotal,
      otherBase: doc.taxRate.eq(11) ? ELEVEN_TWELFTHS(l.netTotal) : l.netTotal,
      vat: vats[i],
    };
  });
  return { lines: list, base: lines.reduce((s, l) => s.add(l.netTotal), new D(0)) };
}

/** Faktur dan nota berlaku yang kena pajak. Retur tidak ikut; nota returnya dibuat di Coretax. */
export async function loadTaxInvoices(
  db: Db,
  branch: { id: number; timezone: string },
  f: TaxFilter,
  page?: { skip: number; take: number },
): Promise<{ total: number; sums: { base: Dec; vat: Dec }; list: TaxInvoice[] }> {
  const where = sql`
    d."branchId" = ${branch.id} AND d."status" = 'POSTED' AND d."tax" > 0 AND d."date" >= ${at(f.from)} AND d."date" < ${at(f.until)}
    AND d."type" = ANY(${f.type ? [f.type] : ["SALE", "POS_SALE"]}::"DocType"[]) ${f.warehouseId ? sql`AND d."warehouseId" = ${f.warehouseId}` : none}
    ${contains(f.number, sql`d."number"`, sql`d."taxInvoiceNo"`)} ${contains(f.customer, sql`c."code"`, sql`c."name"`)}`;
  const from = sql`FROM "Document" d LEFT JOIN "Customer" c ON c."id" = d."customerId" WHERE ${where}`;
  const [n] = await db.$queryRaw<{ n: number; base: Dec; vat: Dec }[]>`
    SELECT COUNT(*)::int AS "n", COALESCE(SUM(d."total" - d."tax" - d."otherCost" - d."rounding"), 0) AS "base", COALESCE(SUM(d."tax"), 0) AS "vat" ${from}`;
  const ids = await db.$queryRaw<{ id: number }[]>`
    SELECT d."id" ${from} ORDER BY d."date", d."id" LIMIT ${page?.take ?? MAX_TAX_ROWS} OFFSET ${page?.skip ?? 0}`;
  const docs = await db.document.findMany({
    where: { id: { in: ids.map((x) => x.id) } },
    include: {
      customer: true,
      lines: {
        include: { item: { select: { code: true, name: true, taxKind: true, taxCode: true } } },
        orderBy: { lineNo: "asc" },
      },
    },
    orderBy: [{ date: "asc" }, { id: "asc" }],
  });
  const dayOf = new Intl.DateTimeFormat("en-CA", { timeZone: branch.timezone });
  const list = docs.map((d): TaxInvoice => {
    const { buyer, problems } = buyerOf(d.customer);
    if (!d.taxRate.eq(11) && !d.taxRate.eq(12))
      problems.push(`tarif ${d.taxRate.toString().replace(".", ",")}% tidak dikenal Coretax (hanya 11% dan 12%)`);
    const { lines, base } = taxLines(
      d,
      d.lines.map((l) => ({ ...l, ...l.item })),
    );
    return {
      id: d.id,
      type: d.type as TaxInvoice["type"],
      number: d.number,
      day: dayOf.format(d.date),
      code: d.taxCode ?? defaultCode(d.taxRate),
      taxInvoiceNo: d.taxInvoiceNo,
      buyer,
      base,
      vat: d.tax,
      vatRate: d.taxRate.eq(11) ? new D(12) : d.taxRate,
      lines,
      problems,
    };
  });
  return { total: n.n, sums: { base: new D(n.base), vat: new D(n.vat) }, list };
}

// ---------- BERKAS ----------

/** Karakter kendali tidak sah di XML 1.0, jadi dibuang; sisanya di-escape. */
const xmlText = (v: string) =>
  v
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f￾￿]/g, "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
const tag = (name: string, v: string | Dec) => {
  const text = typeof v === "string" ? xmlText(v) : v.toString();
  return text === "" ? `<${name} />` : `<${name}>${text}</${name}>`;
};
const block = (name: string, pad: string, inner: string[]) =>
  `${pad}<${name}>\r\n${inner.map((x) => (x.startsWith(" ") ? x : `${pad}  ${x}`)).join("\r\n")}\r\n${pad}</${name}>`;

export function toCoretaxXml(seller: Seller, list: TaxInvoice[]): string {
  const zero = new D(0);
  const invoices = list.map((f) =>
    block("TaxInvoice", "    ", [
      tag("TaxInvoiceDate", f.day),
      tag("TaxInvoiceOpt", "Normal"),
      tag("TrxCode", f.code),
      tag("AddInfo", ""),
      tag("CustomDoc", ""),
      tag("CustomDocMonthYear", ""),
      tag("RefDesc", f.number),
      tag("FacilityStamp", ""),
      tag("SellerIDTKU", seller.nitku),
      tag("BuyerTin", f.buyer.tin),
      tag("BuyerDocument", f.buyer.document),
      tag("BuyerCountry", f.buyer.country),
      tag("BuyerDocumentNumber", f.buyer.documentNumber),
      tag("BuyerName", f.buyer.name),
      tag("BuyerAdress", f.buyer.address), // ejaan ini memang dari skema Coretax
      tag("BuyerEmail", f.buyer.email),
      tag("BuyerIDTKU", f.buyer.nitku),
      block(
        "ListOfGoodService",
        "      ",
        f.lines.map((l) =>
          block("GoodService", "        ", [
            tag("Opt", l.kind),
            tag("Code", l.taxCode),
            tag("Name", l.name),
            tag("Unit", UNIT),
            tag("Price", l.price),
            tag("Qty", l.qty),
            tag("TotalDiscount", l.discount),
            tag("TaxBase", l.base),
            tag("OtherTaxBase", l.otherBase),
            tag("VATRate", f.vatRate),
            tag("VAT", l.vat),
            tag("STLGRate", zero),
            tag("STLG", zero),
          ]),
        ),
      ),
    ]),
  );
  const ns = 'xmlns:xsd="http://www.w3.org/2001/XMLSchema" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"';
  return `<?xml version="1.0" encoding="utf-8"?>\r\n<TaxInvoiceBulk ${ns}>\r\n  ${tag("TIN", seller.tin)}\r\n${block("ListOfTaxInvoice", "  ", invoices)}\r\n</TaxInvoiceBulk>`;
}

const HEADS = [
  "FK,KD_JENIS_TRANSAKSI,FG_PENGGANTI,NOMOR_FAKTUR,MASA_PAJAK,TAHUN_PAJAK,TANGGAL_FAKTUR,NPWP,NAMA,ALAMAT_LENGKAP,JUMLAH_DPP,JUMLAH_PPN,JUMLAH_PPNBM,ID_KETERANGAN_TAMBAHAN,FG_UANG_MUKA,UANG_MUKA_DPP,UANG_MUKA_PPN,UANG_MUKA_PPNBM,REFERENSI,KODE_DOKUMEN_PENDUKUNG",
  "LT,NPWP,NAMA,JALAN,BLOK,NOMOR,RT,RW,KECAMATAN,KELURAHAN,KABUPATEN,PROPINSI,KODE_POS,NOMOR_TELEPON,,,,,,",
  "OF,KODE_OBJEK,NAMA_OF,HARGA_SATUAN,JUMLAH_BARANG,HARGA_TOTAL,DISKON,DPP,PPN,TARIF_PPNBM,PPNBM,,,,,,,,,",
];
const COLUMNS = 20;
const csvRow = (cells: (string | number | Dec)[]) =>
  [...cells, ...Array(COLUMNS - cells.length).fill("")]
    .map((c) => {
      const v = String(c).replace(/[\r\n]+/g, " ");
      return /[",]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
    })
    .join(",");

/** Format CSV e-Faktur sebelum Coretax. Jumlah di baris FK dibulatkan ke rupiah penuh. */
export function toEfakturCsv(seller: Seller, list: TaxInvoice[]): string {
  const whole = (v: Dec) => v.toDecimalPlaces(0, D.ROUND_HALF_UP);
  const rows = list.flatMap((f) => {
    const [y, m, d] = f.day.split("-");
    const buyerTax = f.buyer.document === "TIN" ? f.buyer.tin : f.buyer.documentNumber;
    return [
      csvRow([
        "FK",
        f.code,
        "0",
        digits(f.taxInvoiceNo),
        Number(m),
        y,
        `${d}/${m}/${y}`,
        buyerTax,
        f.buyer.name,
        f.buyer.address,
        whole(f.base),
        whole(f.vat),
        "0",
        "",
        "0",
        "0",
        "0",
        "0",
        f.number,
        "0",
      ]),
      csvRow(["FAPR", seller.name, seller.address]),
      ...f.lines.map((l) =>
        csvRow(["OF", l.code, l.name, l.price, l.qty, l.base.add(l.discount), l.discount, l.base, l.vat, "0", "0"]),
      ),
    ];
  });
  return [...HEADS, ...rows].join("\r\n") + "\r\n";
}

export class TaxError extends PosError {}
export const TAX_NUMBER = /^[0-9.-]{0,30}$/;
/** Nomor seri dan kode transaksi boleh diisi sesudah diposting, karena baru didapat dari Coretax. Nilai fakturnya tidak berubah. */
export async function saveTaxNumber(
  db: Db,
  branchId: number,
  p: { id: number; taxInvoiceNo: string; taxCode: string },
): Promise<string> {
  const no = p.taxInvoiceNo.trim();
  if (!TAX_NUMBER.test(no)) throw new TaxError("Nomor faktur pajak hanya berisi angka, titik, dan minus, maksimal 30.");
  if (p.taxCode && !Object.hasOwn(TAX_CODES, p.taxCode)) throw new TaxError("Kode transaksi pajak tidak dikenal.");
  const doc = await db.document.findFirst({
    where: { id: p.id, branchId, type: { in: ["SALE", "POS_SALE"] }, status: "POSTED", tax: { gt: 0 } },
    select: { number: true },
  });
  if (!doc) throw new TaxError("Faktur kena pajak tidak ditemukan.");
  if (no) {
    // nomor seri yang sama di dua faktur pasti salah ketik; tanda baca diabaikan
    const [twin] = await db.$queryRaw<{ number: string }[]>`
      SELECT "number" FROM "Document" WHERE "id" <> ${p.id} AND "status" = 'POSTED' AND "taxInvoiceNo" IS NOT NULL
        AND regexp_replace("taxInvoiceNo", '\\D', '', 'g') = ${digits(no)} LIMIT 1`;
    if (twin) throw new TaxError(`Nomor faktur pajak ini sudah dipakai di ${twin.number}.`);
  }
  await db.document.update({ where: { id: p.id }, data: { taxInvoiceNo: no || null, taxCode: p.taxCode || null } });
  return doc.number;
}
