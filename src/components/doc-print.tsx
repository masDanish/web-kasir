import Link from "next/link";
import type { ReactNode } from "react";
import type { Prisma } from "@/generated/prisma/client";
import { PrintButton } from "@/components/print-button";
import { reportCss } from "@/components/report";
import { rp, waktu } from "@/lib/core/format";
import { terbilang } from "@/lib/core/terbilang";

// Kerangka cetak satu dokumen (faktur, pesanan, retur, bukti kas, dokumen persediaan).
// Halaman cetak: `<DocPrint ...>` berisi tabel barang (`PrintLines` atau tabel sendiri), lalu `Terbilang` dan `PrintSign`.

export type Paper = "a4" | "setengah";
export const PAPER_LABEL: Record<Paper, string> = { a4: "A4", setengah: "½ A4" };

/** Ukuran kertas dari `?kertas=`; selain "setengah" berarti A4. */
export const paperOf = (v: string | string[] | undefined): Paper => (v === "setengah" ? "setengah" : "a4");

/** Cap besar di tengah halaman. DRAFT = "DRAF", VOID = "BATAL", POSTED tanpa cap. */
export const stampOf = (status: string): string | null =>
  status === "VOID" ? "BATAL" : status === "DRAFT" ? "DRAF" : null;

const docCss = `
.doc-print { position: relative; }
.doc-head { display: flex; justify-content: space-between; gap: 24px; align-items: flex-start; margin-bottom: 10px; }
.doc-head h2 { margin: 0; font-size: 20px; font-weight: 800; text-align: right; }
.doc-facts { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 6px 16px; margin: 0 0 10px; padding: 8px 10px; border: 1px solid #999; font-size: 12px; }
.doc-facts dt { color: #555; font-size: 11px; }
.doc-facts dd { margin: 0; font-weight: 600; overflow-wrap: anywhere; }
.doc-words { margin-top: 8px; font-size: 12px; font-style: italic; }
.doc-note { margin-top: 6px; font-size: 12px; white-space: pre-wrap; }
.doc-sign { display: grid; gap: 32px; margin-top: 24px; text-align: center; font-size: 12px; break-inside: avoid; }
.doc-sign span { display: block; min-height: 1.2em; margin-top: 56px; border-top: 1px solid currentColor; padding-top: 2px; }
.doc-stamp { position: absolute; top: 160px; left: 50%; transform: translateX(-50%) rotate(-18deg); padding: 2px 28px; border: 6px solid rgba(200, 30, 30, .45); color: rgba(200, 30, 30, .45); font-size: 60px; font-weight: 900; letter-spacing: 8px; pointer-events: none; z-index: 1; }
.doc-printed { margin-top: 14px; font-size: 10px; color: #666; }
.doc-print[data-paper="setengah"] .report-table, .doc-print[data-paper="setengah"] .doc-facts { font-size: 11px; }
.doc-print[data-paper="setengah"] .report-table th, .doc-print[data-paper="setengah"] .report-table td { padding: 2px 4px; }
.doc-print[data-paper="setengah"] .doc-sign span { margin-top: 36px; }
@media print {
  .doc-stamp { position: fixed; top: 40%; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  .doc-facts dt, .doc-printed { color: #333; }
}
`;

const pageCss: Record<Paper, string> = {
  a4: "",
  // setengah A4 melintang: 210 x 148 mm
  setengah: "@media print { @page { size: 210mm 148mm; margin: 7mm 9mm; } }",
};

/** Baris kecil di bawah cetakan. Membaca jam sekarang: panggil di dalam `<Suspense>`. */
export const printedText = (username: string, timezone: string) => `${waktu(new Date(), timezone)} oleh ${username}`;

export type Company = { name: string; address: string; phone: string; taxNumber?: string };

export function DocPrint({
  company,
  title,
  stamp,
  paper,
  paperHref,
  backHref,
  facts,
  printedBy,
  toolbar,
  children,
}: {
  company: Company;
  title: string;
  stamp: string | null;
  paper: Paper;
  /** Alamat halaman ini dengan ukuran kertas lain; kosong berarti tanpa pilihan kertas. */
  paperHref?: (p: Paper) => string;
  backHref: string;
  /** Keterangan dokumen: nomor, tanggal, pihak, dan lainnya. Nilai kosong tidak ditampilkan. */
  facts: [string, ReactNode][];
  /** "15 Des 2026, 10.30 oleh admin" */
  printedBy: string;
  /** Tombol tambahan di atas halaman, tidak ikut tercetak. */
  toolbar?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="report doc-print" data-paper={paper}>
      <style>{reportCss + docCss + pageCss[paper]}</style>
      <div className="no-print mb-4 flex flex-wrap items-center gap-3">
        <PrintButton />
        {paperHref &&
          (Object.keys(PAPER_LABEL) as Paper[]).map((p) =>
            p === paper ? (
              <span key={p} className="ipos-btn" aria-current="true" style={{ opacity: 0.6 }}>
                Kertas {PAPER_LABEL[p]}
              </span>
            ) : (
              <Link key={p} href={paperHref(p)} replace className="ipos-btn">
                Kertas {PAPER_LABEL[p]}
              </Link>
            ),
          )}
        {toolbar}
        <Link href={backHref} className="ipos-link">
          Kembali ke rincian
        </Link>
      </div>
      {stamp && (
        <div className="doc-stamp" aria-label={`Cap ${stamp}`}>
          {stamp}
        </div>
      )}
      <header className="doc-head">
        <div>
          <div className="text-lg font-bold">{company.name || "(Nama perusahaan belum diisi)"}</div>
          {company.address && <div className="text-sm whitespace-pre-line">{company.address}</div>}
          {company.phone && <div className="text-sm">Telp. {company.phone}</div>}
          {company.taxNumber && <div className="text-sm">NPWP {company.taxNumber}</div>}
        </div>
        <h2>{title}</h2>
      </header>
      <PrintFacts facts={facts} />
      {children}
      <div className="doc-printed">Dicetak {printedBy}</div>
    </div>
  );
}

/** Kotak label dan nilai. Nilai kosong (null, "", false) tidak ditampilkan. */
export function PrintFacts({ facts, className }: { facts: [string, ReactNode][]; className?: string }) {
  return (
    <dl className={`doc-facts ${className ?? ""}`}>
      {facts
        .filter(([, v]) => v !== null && v !== undefined && v !== "" && v !== false)
        .map(([k, v]) => (
          <div key={k}>
            <dt>{k}</dt>
            <dd>{v}</dd>
          </div>
        ))}
    </dl>
  );
}

/** Pihak dokumen dalam satu sel: nama tebal lalu alamat dan telepon. */
export function Party({ name, lines }: { name: string | null | undefined; lines?: (string | null | undefined)[] }) {
  const rest = (lines ?? []).filter(Boolean);
  return (
    <>
      {name || "-"}
      {rest.length > 0 && <div style={{ fontWeight: 400 }}>{rest.join(", ")}</div>}
    </>
  );
}

export type PrintLine = {
  key: string | number;
  item: string;
  qty: Prisma.Decimal | number;
  unit: string;
  price?: Prisma.Decimal;
  discount?: string | null;
  total?: Prisma.Decimal;
  /** Teks kecil di bawah nama item, misalnya nomor seri. */
  extra?: ReactNode;
};

export const qtyText = (v: Prisma.Decimal | number) => Number(v).toLocaleString("id-ID", { maximumFractionDigits: 4 });

/**
 * Tabel barang. `money` = kolom harga, diskon, dan jumlah ikut tampil (dokumen persediaan tanpa uang).
 * `foot` diletakkan di tfoot: `<DocTotals span={6} />`, atau span 5 bila `discount` mati.
 */
export function PrintLines({
  lines,
  money = true,
  discount = true,
  priceTitle = "Harga (Rp)",
  foot,
  extraHead,
}: {
  lines: PrintLine[];
  money?: boolean;
  /** Kolom diskon; retur tidak memakainya. */
  discount?: boolean;
  priceTitle?: string;
  foot?: ReactNode;
  /** Kolom tambahan paling kanan untuk dokumen tanpa uang, misalnya "Keterangan". */
  extraHead?: { title: string; cell: (i: number) => ReactNode };
}) {
  return (
    <table className="report-table" aria-label="Barang">
      <thead>
        <tr>
          <th style={{ width: 32 }}>No</th>
          <th>Item</th>
          <th className="num">Jumlah</th>
          <th>Satuan</th>
          {money && (
            <>
              <th className="num">{priceTitle}</th>
              {discount && <th>Diskon</th>}
              <th className="num">Jumlah (Rp)</th>
            </>
          )}
          {extraHead && <th>{extraHead.title}</th>}
        </tr>
      </thead>
      <tbody>
        {lines.map((l, i) => (
          <tr key={l.key}>
            <td>{i + 1}</td>
            <td>
              {l.item}
              {l.extra && <div style={{ fontSize: 10 }}>{l.extra}</div>}
            </td>
            <td className="num">{qtyText(l.qty)}</td>
            <td>{l.unit}</td>
            {money && (
              <>
                <td className="num">{l.price ? rp(l.price) : "-"}</td>
                {discount && <td>{l.discount || "-"}</td>}
                <td className="num">{l.total ? rp(l.total) : "-"}</td>
              </>
            )}
            {extraHead && <td>{extraHead.cell(i)}</td>}
          </tr>
        ))}
      </tbody>
      {foot}
    </table>
  );
}

/** Jumlah uang dengan kata di bawah tabel. */
export function Terbilang({ value, label = "Terbilang" }: { value: Prisma.Decimal; label?: string }) {
  return (
    <p className="doc-words">
      {label}: {terbilang(value)}
    </p>
  );
}

export function PrintNote({ note }: { note: string | null | undefined }) {
  return note ? <p className="doc-note">Catatan: {note}</p> : null;
}

/** Kolom tanda tangan: judul di atas, nama di bawah garis (boleh kosong). */
export function PrintSign({ cols }: { cols: { title: string; name?: string | null }[] }) {
  return (
    <div className="doc-sign" style={{ gridTemplateColumns: `repeat(${cols.length}, 1fr)` }}>
      {cols.map((c) => (
        <div key={c.title}>
          {c.title},<span>{c.name || " "}</span>
        </div>
      ))}
    </div>
  );
}
