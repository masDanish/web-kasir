"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { AlertCircle, LoaderCircle, Plus, Trash2 } from "lucide-react";
import { AccountOptions, type AccountOption } from "../../keuangan/cash-form";
import { useSave } from "../../keuangan/use-save";
import { senText, senView, toSen } from "../../kasir/money";
import { simpanJurnal } from "../actions";

const read = (t: string) => (t.trim() === "" ? 0 : toSen(t));
const empty = (key: number) => ({ key, accountId: 0, debit: "", credit: "" });

/** Jurnal manual. Baris yang seluruhnya kosong diabaikan; keseimbangan diperiksa lagi di server. */
export function JournalForm({
  accounts,
  today,
  maxRows,
}: {
  accounts: AccountOption[];
  today: string;
  maxRows: number;
}) {
  const [doc, setDoc] = useState({ date: today, note: "", isAdjustment: false });
  const [rows, setRows] = useState([empty(0), empty(1)]);
  const nextKey = useRef(2);
  const { busy, error: failed, submit, fail, clear } = useSave(simpanJurnal, (id) => `/jurnal/${id}`);
  const patch = (key: number, p: Partial<(typeof rows)[number]>) => {
    clear();
    setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...p } : r)));
  };
  const badRow = rows.findIndex((r) => read(r.debit) === null || read(r.credit) === null);
  const sum = (k: "debit" | "credit") => rows.reduce((s, r) => s + (read(r[k]) ?? 0), 0);
  const [debit, credit] = [sum("debit"), sum("credit")];
  const problem = badRow >= 0 ? `Baris ${badRow + 1}: angka belum benar. Contoh: 250000 atau 250.000` : null;
  const save = () => {
    if (problem) return fail(problem);
    const used = rows.filter((r) => r.accountId || read(r.debit) || read(r.credit));
    if (used.length < 2) return fail("Jurnal minimal berisi dua baris.");
    if (debit !== credit) return fail(`Jurnal belum seimbang: debit ${senView(debit)}, kredit ${senView(credit)}.`);
    void submit({
      ...doc,
      lines: used.map((r) => ({
        accountId: r.accountId,
        debit: senText(read(r.debit)!),
        credit: senText(read(r.credit)!),
      })),
    });
  };
  const error = problem ?? failed;
  const cell = (r: (typeof rows)[number], i: number, k: "debit" | "credit", label: string) => (
    <td>
      <input
        className="ipos-input ipos-buy-price"
        style={{ minWidth: 120 }}
        inputMode="decimal"
        maxLength={18}
        placeholder="0"
        autoComplete="off"
        aria-label={`${label} baris ${i + 1}`}
        aria-invalid={i === badRow}
        value={r[k]}
        onChange={(e) => patch(r.key, { [k]: e.target.value })}
      />
    </td>
  );
  return (
    <div className="flex flex-col gap-5">
      <section className="ipos-card">
        <div className="ipos-card-body flex flex-col gap-4">
          <div className="ipos-form-grid">
            <label className="ipos-field">
              <span>Tanggal *</span>
              <input
                type="date"
                value={doc.date}
                max={today}
                onChange={(e) => {
                  clear();
                  setDoc({ ...doc, date: e.target.value });
                }}
              />
            </label>
            <label className="ipos-field">
              <span>Keterangan</span>
              <input
                name="note"
                value={doc.note}
                maxLength={200}
                onChange={(e) => setDoc({ ...doc, note: e.target.value })}
              />
            </label>
          </div>
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={doc.isAdjustment}
              onChange={(e) => setDoc({ ...doc, isAdjustment: e.target.checked })}
            />
            <span>Jurnal penyesuaian (tampil di kolom Penyesuaian pada Neraca Lajur)</span>
          </label>
          <div className="ipos-table-wrap ipos-table-scroll">
            <table className="ipos-table ipos-buy-table" aria-label="Baris jurnal">
              <thead>
                <tr>
                  <th>Akun</th>
                  <th>Debit (Rp)</th>
                  <th>Kredit (Rp)</th>
                  <th>Aksi</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r, i) => (
                  <tr key={r.key}>
                    <td>
                      <select
                        className="ipos-input"
                        style={{ minWidth: 220 }}
                        aria-label={`Akun baris ${i + 1}`}
                        value={r.accountId}
                        onChange={(e) => patch(r.key, { accountId: Number(e.target.value) })}
                      >
                        <option value={0}>Pilih akun</option>
                        <AccountOptions accounts={accounts} />
                      </select>
                    </td>
                    {cell(r, i, "debit", "Debit")}
                    {cell(r, i, "credit", "Kredit")}
                    <td>
                      <button
                        type="button"
                        className="ipos-btn"
                        aria-label={`Hapus baris ${i + 1}`}
                        disabled={rows.length <= 2}
                        onClick={() => {
                          clear();
                          setRows((rs) => rs.filter((x) => x.key !== r.key));
                        }}
                      >
                        <Trash2 size={14} />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <td>
                    <b>Total</b>{" "}
                    {debit !== credit && (
                      <span className="ipos-danger-text">selisih {senView(Math.abs(debit - credit))}</span>
                    )}
                  </td>
                  <td className="num">
                    <b>{senView(debit)}</b>
                  </td>
                  <td className="num">
                    <b>{senView(credit)}</b>
                  </td>
                  <td />
                </tr>
              </tfoot>
            </table>
          </div>
          {rows.length < maxRows && (
            <div>
              <button
                type="button"
                className="ipos-btn"
                onClick={() => setRows((rs) => [...rs, empty(nextKey.current++)])}
              >
                <Plus size={14} /> Tambah baris
              </button>
            </div>
          )}
          <p className="ipos-muted">
            Mengubah akun hutang, piutang, uang muka, atau persediaan di sini tidak mengubah faktur dan stok. Pakai
            jurnal manual pada akun itu hanya untuk koreksi.
          </p>
        </div>
      </section>
      {error && (
        <div className="ipos-banner" role="alert">
          <AlertCircle size={17} />
          <span>{error}</span>
        </div>
      )}
      <div className="flex justify-end gap-3">
        <Link href="/jurnal" className="ipos-btn">
          Batal
        </Link>
        <button type="button" className="ipos-btn ipos-btn-primary" disabled={busy} onClick={save}>
          {busy && <LoaderCircle size={16} className="ipos-spin" />} Simpan jurnal
        </button>
      </div>
    </div>
  );
}
