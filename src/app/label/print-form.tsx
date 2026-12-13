"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AlertCircle, Printer, Trash2 } from "lucide-react";
import { barcodeIssue, labelPages, type LabelItem, type LabelSize } from "@/lib/label/label";
import type { LabelHit } from "@/lib/label/label-items";
import { ItemSearch } from "../pembelian/item-search";
import { LabelView } from "./label-view";

export type SizeOption = { key: string; size: LabelSize };
type Row = { key: number; hit: LabelHit; unitId: number; qty: string };
type Slot = { x: number; y: number; item: LabelItem };

const MAX_LABELS = 2000; // sekali cetak, supaya browser tetap ringan
const mm = (v: number) => v.toLocaleString("id-ID", { maximumFractionDigits: 2 });

function LabelPage({ size, slots }: { size: LabelSize; slots: Slot[] }) {
  return (
    <div className="ipos-label-page" style={{ width: `${size.pageWidth}mm`, height: `${size.pageHeight}mm` }}>
      {slots.map((s, i) => (
        <div key={i} style={{ left: `${s.x}mm`, top: `${s.y}mm` }}>
          <LabelView size={size} item={s.item} />
        </div>
      ))}
    </div>
  );
}

/** Pilih barang dan jumlah label, lihat halaman pertamanya, lalu cetak dengan ukuran sebenarnya. */
export function PrintForm({ sizes, initial }: { sizes: SizeOption[]; initial: LabelHit[] }) {
  const searchRef = useRef<HTMLInputElement>(null);
  const nextKey = useRef(initial.length);
  const [sizeKey, setSizeKey] = useState(sizes[0].key);
  const [rows, setRows] = useState<Row[]>(() =>
    initial.map((hit, key) => ({ key, hit, unitId: hit.defaultUnitId, qty: "1" })),
  );
  const [start, setStart] = useState("1");
  const [error, setError] = useState<string | null>(null);
  const [job, setJob] = useState<Slot[][] | null>(null);

  const size = (sizes.find((s) => s.key === sizeKey) ?? sizes[0]).size;
  const perPage = size.columns * size.rows;
  const unitOf = (r: Row) => r.hit.units.find((u) => u.itemUnitId === r.unitId)!;
  /** null = ketikan belum benar */
  const count = (r: Row) => (/^\d{1,4}$/.test(r.qty.trim()) ? Number(r.qty) : null);
  const startAt = /^\d{1,3}$/.test(start.trim()) ? Number(start) : null;
  const startOk = size.paper === "ROLL" || (startAt !== null && startAt >= 1 && startAt <= perPage);
  const skip = size.paper === "SHEET" && startOk ? startAt! - 1 : 0;
  const total = rows.reduce((s, r) => s + (count(r) ?? 0), 0);
  const labels = (max: number) =>
    rows
      .filter((r) => !barcodeIssue(size, unitOf(r))?.fatal)
      .flatMap((r) => Array<LabelItem>(Math.min(count(r) ?? 0, max)).fill(unitOf(r)));
  // pratinjau cukup halaman pertama
  const firstPage = labelPages(size, labels(perPage).slice(0, perPage), skip)[0] ?? [];
  const pages = Math.ceil((total + skip) / perPage);

  // halaman cetak baru dipasang saat mencetak, ukuran kertasnya lewat @page
  useEffect(() => {
    if (!job) return;
    const style = document.createElement("style");
    style.textContent = `@page { size: ${size.pageWidth}mm ${size.pageHeight}mm; margin: 0; }`;
    document.head.append(style);
    const done = () => setJob(null);
    window.addEventListener("afterprint", done);
    window.print();
    return () => {
      window.removeEventListener("afterprint", done);
      style.remove();
    };
  }, [job, size]);

  const add = (hit: LabelHit) => {
    setError(null);
    const same = rows.find((r) => r.hit.itemId === hit.itemId && r.unitId === hit.defaultUnitId);
    if (same)
      return setRows((all) =>
        all.map((r) => (r.key === same.key ? { ...r, qty: String(Math.min((count(r) ?? 0) + 1, 9999)) } : r)),
      );
    const key = nextKey.current++;
    setRows((all) => [...all, { key, hit, unitId: hit.defaultUnitId, qty: "1" }]);
  };
  const patch = (key: number, p: Partial<Row>) => {
    setError(null);
    setRows((all) => all.map((r) => (r.key === key ? { ...r, ...p } : r)));
  };
  const print = () => {
    const wrong = rows.find((r) => count(r) === null);
    if (wrong) return setError(`${wrong.hit.name}: jumlah label harus bilangan bulat 0 sampai 9999.`);
    if (total === 0) return setError("Tambahkan barang dan isi jumlah labelnya.");
    if (total > MAX_LABELS)
      return setError(`Paling banyak ${mm(MAX_LABELS)} label sekali cetak, sekarang ${mm(total)}.`);
    if (!startOk) return setError(`Mulai dari label ke harus 1 sampai ${perPage}.`);
    for (const r of rows) {
      const issue = count(r) ? barcodeIssue(size, unitOf(r)) : null;
      if (issue?.fatal) return setError(`${unitOf(r).name}: ${issue.text}.`);
    }
    setError(null);
    setJob(labelPages(size, labels(MAX_LABELS), skip));
  };

  return (
    <div className="flex flex-col gap-5">
      <section className="ipos-card">
        <div className="ipos-card-title">Barang yang dicetak</div>
        <div className="ipos-card-body flex flex-col gap-4">
          <ItemSearch<LabelHit> endpoint="/api/label/item" inputRef={searchRef} onPick={add} />
          <div className="ipos-table-wrap ipos-table-scroll">
            <table className="ipos-table ipos-buy-table" aria-label="Barang yang dicetak">
              <thead>
                <tr>
                  <th>Barang</th>
                  <th>Satuan</th>
                  <th>Isi barcode</th>
                  <th className="text-right">Harga</th>
                  <th>Jumlah label</th>
                  <th className="text-right">Aksi</th>
                </tr>
              </thead>
              <tbody>
                {rows.length === 0 && (
                  <tr>
                    <td colSpan={6} className="ipos-muted text-center">
                      Belum ada barang. Pindai barcode atau ketik kode dan nama barang di atas.
                    </td>
                  </tr>
                )}
                {rows.map((r) => {
                  const unit = unitOf(r);
                  const issue = barcodeIssue(size, unit);
                  return (
                    <tr key={r.key}>
                      <td>
                        {r.hit.name}
                        <small className="ipos-muted block">{r.hit.code}</small>
                        {issue && (
                          <small className={`block ${issue.fatal ? "ipos-danger-text" : "ipos-muted"}`}>
                            {issue.fatal ? "Tidak bisa dicetak: " : "Perhatian: "}
                            {issue.text}.
                          </small>
                        )}
                      </td>
                      <td>
                        {r.hit.units.length === 1 ? (
                          unit.unit
                        ) : (
                          <select
                            className="ipos-input"
                            aria-label={`Satuan ${r.hit.name}`}
                            value={r.unitId}
                            onChange={(e) => patch(r.key, { unitId: Number(e.target.value) })}
                          >
                            {r.hit.units.map((u) => (
                              <option key={u.itemUnitId} value={u.itemUnitId}>
                                {u.unit}
                              </option>
                            ))}
                          </select>
                        )}
                      </td>
                      <td>{unit.barcode ?? "-"}</td>
                      <td className="num">{unit.price ?? "belum diatur"}</td>
                      <td>
                        <input
                          className="ipos-input ipos-buy-qty"
                          inputMode="numeric"
                          maxLength={4}
                          autoComplete="off"
                          aria-label={`Jumlah label ${r.hit.name}`}
                          aria-invalid={count(r) === null}
                          value={r.qty}
                          onChange={(e) => patch(r.key, { qty: e.target.value })}
                        />
                      </td>
                      <td className="text-right">
                        <button
                          type="button"
                          className="ipos-icon-btn ipos-table-action-button"
                          aria-label={`Hapus ${r.hit.name}`}
                          title="Hapus"
                          onClick={() => setRows((all) => all.filter((x) => x.key !== r.key))}
                        >
                          <Trash2 size={14} />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </section>
      <section className="ipos-card">
        <div className="ipos-card-title flex flex-wrap items-center justify-between gap-3">
          Ukuran dan pratinjau
          <Link href="/label/ukuran" className="ipos-btn">
            Atur ukuran label
          </Link>
        </div>
        <div className="ipos-card-body flex flex-col gap-4">
          <div className="ipos-form-grid">
            <label className="ipos-field">
              <span>Ukuran label *</span>
              <select
                value={sizeKey}
                onChange={(e) => {
                  setError(null);
                  setSizeKey(e.target.value);
                }}
              >
                {sizes.map((s) => (
                  <option key={s.key} value={s.key}>
                    {s.size.name}
                  </option>
                ))}
              </select>
            </label>
            {size.paper === "SHEET" && (
              <label className="ipos-field">
                <span>Mulai dari label ke (1 sampai {perPage})</span>
                <input
                  inputMode="numeric"
                  maxLength={3}
                  autoComplete="off"
                  aria-invalid={!startOk}
                  value={start}
                  onChange={(e) => {
                    setError(null);
                    setStart(e.target.value);
                  }}
                />
              </label>
            )}
          </div>
          <p className="ipos-muted">
            {size.paper === "SHEET" &&
              "Untuk lembar yang sebagian labelnya sudah terpakai, isi nomor label kosong pertama, dihitung dari kiri atas ke kanan. "}
            Di jendela cetak pilih ukuran kertas {mm(size.pageWidth)} x {mm(size.pageHeight)} mm, skala 100%, dan tanpa
            margin.
          </p>
          <div className="ipos-label-stage">
            {firstPage.length > 0 ? (
              <div style={{ zoom: size.paper === "ROLL" ? Math.min(Math.max(110 / size.pageWidth, 1), 2.2) : 0.75 }}>
                <LabelPage size={size} slots={firstPage} />
              </div>
            ) : (
              <p className="ipos-muted">Pratinjau tampil setelah ada barang dengan jumlah label.</p>
            )}
          </div>
        </div>
      </section>
      {error && (
        <div className="ipos-banner" role="alert">
          <AlertCircle size={17} />
          <span>{error}</span>
        </div>
      )}
      <div className="flex flex-wrap items-center justify-end gap-3">
        {total > 0 && (
          <span className="ipos-muted">
            {mm(total)} label, {mm(pages)} {size.paper === "SHEET" ? "lembar" : "baris"}
          </span>
        )}
        <button type="button" className="ipos-btn ipos-btn-primary" onClick={print}>
          <Printer size={15} /> Cetak label
        </button>
      </div>
      {job &&
        createPortal(
          <div className="ipos-label-print">
            {job.map((slots, i) => (
              <LabelPage key={i} size={size} slots={slots} />
            ))}
          </div>,
          document.body,
        )}
    </div>
  );
}
