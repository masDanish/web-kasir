"use client";

import Link from "next/link";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { AlertCircle, LoaderCircle, Wand2 } from "lucide-react";
import type { SaveResult } from "../../pembelian/editor";
import {
  autoElements,
  LabelError,
  parseLabelSize,
  PART_LABEL,
  PARTS,
  type Box,
  type Elements,
  type LabelItem,
  type LabelSize,
  type Part,
} from "@/lib/label/label";
import { LabelView } from "../label-view";

const SAMPLE: LabelItem = {
  itemUnitId: 0,
  itemId: 0,
  code: "BRG-001",
  name: "Contoh nama barang yang cukup panjang",
  unit: "pcs",
  barcode: "8991234567890",
  price: "Rp125.000",
  cost: "ABCDE",
  problem: null,
};
const SIZES = [
  ["width", "Lebar label (mm)"],
  ["height", "Tinggi label (mm)"],
  ["columns", "Jumlah kolom"],
  ["rows", "Jumlah baris"],
  ["pageWidth", "Lebar kertas (mm)"],
  ["pageHeight", "Tinggi kertas (mm)"],
  ["marginLeft", "Jarak kiri kertas (mm)"],
  ["marginTop", "Jarak atas kertas (mm)"],
  ["gapX", "Jarak antar kolom (mm)"],
  ["gapY", "Jarak antar baris (mm)"],
] as const;
type SizeKey = (typeof SIZES)[number][0];
/** Rol hanya butuh ukuran label, kolom, dan jaraknya; sisanya dihitung. */
const ROLL_KEYS: SizeKey[] = ["width", "height", "columns", "marginLeft", "gapX"];
const NUMBERS = ["x", "y", "w", "h", "size"] as const;
type BoxText = Record<(typeof NUMBERS)[number], string> & Pick<Box, "align" | "bold">;

const show = (v: number) => String(v).replace(".", ",");
const toText = (b: Box): BoxText => ({
  x: show(b.x),
  y: show(b.y),
  w: show(b.w),
  h: show(b.h),
  size: show(b.size),
  align: b.align,
  bold: b.bold,
});
const allText = (e: Elements) =>
  Object.fromEntries(PARTS.map((p) => [p, e[p] && toText(e[p])])) as Record<Part, BoxText | null>;

/** Rancang ukuran kertas dan isi label. Pratinjau memakai hitungan yang sama dengan cetakan. */
export function SizeForm({
  id,
  initial,
  save,
}: {
  id: number | null;
  initial: LabelSize;
  save: (raw: unknown) => Promise<SaveResult>;
}) {
  const router = useRouter();
  const [name, setName] = useState(initial.name);
  const [paper, setPaper] = useState(initial.paper);
  const [size, setSize] = useState(
    () => Object.fromEntries(SIZES.map(([k]) => [k, show(initial[k])])) as Record<SizeKey, string>,
  );
  const [parts, setParts] = useState(() => allText(initial.elements));
  const [state, setState] = useState<{ busy: boolean; error: string | null }>({ busy: false, error: null });

  const raw = { name, paper, ...size, elements: parts };
  let preview: LabelSize | null = null;
  let problem: string | null = null;
  try {
    preview = parseLabelSize({ ...raw, name: name.trim().length < 3 ? "Pratinjau" : name });
  } catch (e) {
    if (!(e instanceof LabelError)) throw e;
    problem = e.message;
  }
  const num = (v: string) => Number(v.replace(",", "."));
  const arrange = () => {
    const [w, h] = [num(size.width), num(size.height)];
    if (!(w >= 10 && h >= 5)) return setState({ busy: false, error: "Isi dulu lebar dan tinggi label." });
    setState({ busy: false, error: null });
    setParts(allText(autoElements(w, h, paper)));
  };
  const patch = (part: Part, p: Partial<BoxText>) => setParts((all) => ({ ...all, [part]: { ...all[part]!, ...p } }));
  const toggle = (part: Part, on: boolean) => {
    const [w, h] = [num(size.width) || 30, num(size.height) || 15];
    const box: Box = {
      x: 1,
      y: 1,
      w: Math.max(w - 2, 1),
      h: Math.max(Math.min(4, h - 1), 1),
      size: 6,
      align: "center",
      bold: false,
    };
    setParts((all) => ({ ...all, [part]: on ? toText(autoElements(w, h, paper)[part] ?? box) : null }));
  };
  const submit = async () => {
    if (state.busy) return;
    if (problem) return setState({ busy: false, error: problem });
    setState({ busy: true, error: null });
    try {
      const r = await save({ ...raw, id });
      if (!r.ok) return setState({ busy: false, error: r.message });
      sessionStorage.setItem("ipos_success_toast", r.message);
      window.dispatchEvent(new CustomEvent("ipos:success", { detail: r.message }));
      router.push("/label/ukuran");
    } catch {
      setState({ busy: false, error: "Gagal menghubungi server. Isian masih ada, coba lagi." });
    }
  };
  const perPage = preview ? preview.columns * preview.rows : 0;

  return (
    <div className="flex flex-col gap-5">
      <section className="ipos-card">
        <div className="ipos-card-title">Ukuran kertas dan label</div>
        <div className="ipos-card-body flex flex-col gap-4">
          <div className="ipos-form-grid">
            <label className="ipos-field">
              <span>Nama ukuran *</span>
              <input value={name} maxLength={60} autoComplete="off" onChange={(e) => setName(e.target.value)} />
            </label>
            <label className="ipos-field">
              <span>Jenis kertas *</span>
              <select value={paper} onChange={(e) => setPaper(e.target.value as LabelSize["paper"])}>
                <option value="ROLL">Rol, untuk printer label (barcode)</option>
                <option value="SHEET">Lembar, untuk printer inkjet atau laser</option>
              </select>
            </label>
            {SIZES.filter(([k]) => paper === "SHEET" || ROLL_KEYS.includes(k)).map(([k, label]) => (
              <label key={k} className="ipos-field">
                <span>{label} *</span>
                <input
                  inputMode="decimal"
                  maxLength={7}
                  autoComplete="off"
                  value={size[k]}
                  onChange={(e) => setSize((s) => ({ ...s, [k]: e.target.value }))}
                />
              </label>
            ))}
          </div>
          <p className="ipos-muted">
            {paper === "ROLL"
              ? `Satu halaman cetak berisi satu baris label${preview ? `, ukurannya ${show(preview.pageWidth)} x ${show(preview.pageHeight)} mm. Pilih ukuran kertas yang sama di pengaturan printer` : ""}. Jarak antar baris diatur sensor printer.`
              : `Satu lembar berisi ${perPage || "-"} label. Ukur jarak tepi dari kertas label aslinya.`}
          </p>
        </div>
      </section>
      <section className="ipos-card">
        <div className="ipos-card-title flex flex-wrap items-center justify-between gap-3">
          Isi label
          <button type="button" className="ipos-btn" onClick={arrange}>
            <Wand2 size={14} /> Susun otomatis
          </button>
        </div>
        <div className="ipos-card-body flex flex-col gap-4">
          <div className="ipos-label-stage">
            {preview ? (
              <div className="ipos-label-zoom" style={{ zoom: Math.min(Math.max(90 / preview.width, 1), 2.5) }}>
                <LabelView size={preview} item={SAMPLE} />
              </div>
            ) : (
              <p className="ipos-danger-text">{problem}</p>
            )}
          </div>
          <div className="ipos-table-wrap ipos-table-scroll">
            <table className="ipos-table ipos-buy-table" aria-label="Isi label">
              <thead>
                <tr>
                  <th>Isi</th>
                  <th>Dari kiri (mm)</th>
                  <th>Dari atas (mm)</th>
                  <th>Lebar (mm)</th>
                  <th>Tinggi (mm)</th>
                  <th>Huruf (pt)</th>
                  <th>Rata</th>
                  <th>Tebal</th>
                </tr>
              </thead>
              <tbody>
                {PARTS.map((part) => {
                  const b = parts[part];
                  const label = PART_LABEL[part];
                  return (
                    <tr key={part}>
                      <td>
                        <label className="flex items-center gap-2">
                          <input
                            type="checkbox"
                            checked={b !== null}
                            onChange={(e) => toggle(part, e.target.checked)}
                          />
                          {label}
                        </label>
                      </td>
                      {NUMBERS.map((k) => (
                        <td key={k}>
                          {b && !(part === "barcode" && k === "size") && (
                            <input
                              className="ipos-input ipos-label-num"
                              inputMode="decimal"
                              maxLength={6}
                              autoComplete="off"
                              aria-label={`${label}: ${{ x: "dari kiri", y: "dari atas", w: "lebar", h: "tinggi", size: "huruf" }[k]}`}
                              value={b[k]}
                              onChange={(e) => patch(part, { [k]: e.target.value })}
                            />
                          )}
                        </td>
                      ))}
                      <td>
                        {b && part !== "barcode" && (
                          <select
                            className="ipos-input"
                            aria-label={`${label}: rata`}
                            value={b.align}
                            onChange={(e) => patch(part, { align: e.target.value as Box["align"] })}
                          >
                            <option value="left">Kiri</option>
                            <option value="center">Tengah</option>
                            <option value="right">Kanan</option>
                          </select>
                        )}
                      </td>
                      <td>
                        {b && part !== "barcode" && (
                          <input
                            type="checkbox"
                            aria-label={`${label}: tebal`}
                            checked={b.bold}
                            onChange={(e) => patch(part, { bold: e.target.checked })}
                          />
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </section>
      {state.error && (
        <div className="ipos-banner" role="alert">
          <AlertCircle size={17} />
          <span>{state.error}</span>
        </div>
      )}
      <div className="flex justify-end gap-3">
        <Link href="/label/ukuran" className="ipos-btn">
          Batal
        </Link>
        <button type="button" className="ipos-btn ipos-btn-primary" disabled={state.busy} onClick={submit}>
          {state.busy && <LoaderCircle size={16} className="ipos-spin" />} Simpan ukuran
        </button>
      </div>
    </div>
  );
}
