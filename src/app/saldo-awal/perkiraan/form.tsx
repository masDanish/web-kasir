"use client";

import { useState } from "react";
import { AlertCircle, LoaderCircle } from "lucide-react";
import { senText, senView, toSen } from "../../kasir/money";
import { useSave } from "../../keuangan/use-save";
import { simpanSaldoPerkiraan } from "../opening-actions";

export type OpeningRow = {
  id: number;
  code: string;
  name: string;
  type: string;
  locked: string | null;
  debit: string;
  credit: string;
};
const read = (t: string) => (t.trim() === "" ? 0 : toSen(t));

/** Saldo awal semua akun sekaligus. Menyimpan berarti mengganti seluruh saldo awal cabang ini. */
export function OpeningForm({
  rows,
  seen,
  date: initial,
  today,
  canSave,
}: {
  rows: OpeningRow[];
  seen: number | null;
  date: string;
  today: string;
  canSave: boolean;
}) {
  const [date, setDate] = useState(initial);
  const [values, setValues] = useState<Record<number, { debit: string; credit: string }>>(() =>
    Object.fromEntries(rows.filter((r) => !r.locked).map((r) => [r.id, { debit: r.debit, credit: r.credit }])),
  );
  const { busy, error: failed, submit, fail, clear } = useSave(simpanSaldoPerkiraan, () => "/saldo-awal/perkiraan");
  const open = rows
    .filter((r) => !r.locked)
    .map((r) => ({ r, debit: read(values[r.id].debit), credit: read(values[r.id].credit) }));
  const bad = open.find((x) => x.debit === null || x.credit === null);
  const both = open.find((x) => x.debit && x.credit);
  const [debit, credit] = [open.reduce((s, x) => s + (x.debit ?? 0), 0), open.reduce((s, x) => s + (x.credit ?? 0), 0)];
  const problem = bad
    ? `Akun ${bad.r.code} ${bad.r.name}: angka belum benar. Contoh: 250000 atau 250.000`
    : both
      ? `Akun ${both.r.code} ${both.r.name}: isi debit atau kredit saja.`
      : null;
  const save = () => {
    if (problem) return fail(problem);
    void submit({
      date,
      seen,
      lines: open
        .filter((x) => x.debit || x.credit)
        .map((x) => ({ accountId: x.r.id, debit: senText(x.debit!), credit: senText(x.credit!) })),
    });
  };
  const error = problem ?? failed;
  const cell = (r: OpeningRow, k: "debit" | "credit", label: string) => (
    <td>
      <input
        className="ipos-input ipos-buy-price"
        style={{ minWidth: 120 }}
        inputMode="decimal"
        maxLength={18}
        placeholder="0"
        autoComplete="off"
        disabled={!canSave}
        aria-label={`${label} ${r.code}`}
        aria-invalid={r === bad?.r || r === both?.r}
        value={values[r.id][k]}
        onChange={(e) => {
          clear();
          setValues((v) => ({ ...v, [r.id]: { ...v[r.id], [k]: e.target.value } }));
        }}
      />
    </td>
  );
  return (
    <div className="flex flex-col gap-5">
      <section className="ipos-card">
        <div className="ipos-card-body flex flex-col gap-4">
          <div className="max-w-md">
            <label className="ipos-field">
              <span>Tanggal saldo awal *</span>
              <input
                type="date"
                value={date}
                max={today}
                disabled={!canSave}
                onChange={(e) => {
                  clear();
                  setDate(e.target.value);
                }}
              />
            </label>
          </div>
          <div className="ipos-table-wrap ipos-table-scroll">
            <table className="ipos-table ipos-buy-table" aria-label="Saldo awal perkiraan">
              <thead>
                <tr>
                  <th>Kode</th>
                  <th>Nama akun</th>
                  <th>Jenis</th>
                  <th>Debit (Rp)</th>
                  <th>Kredit (Rp)</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id}>
                    <td>{r.code}</td>
                    <td>{r.name}</td>
                    <td>{r.type}</td>
                    {r.locked ? (
                      <td colSpan={2} className="ipos-muted">
                        Tidak diisi: {r.locked}.
                      </td>
                    ) : (
                      <>
                        {cell(r, "debit", "Debit")}
                        {cell(r, "credit", "Kredit")}
                      </>
                    )}
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <td colSpan={3}>
                    <b>Total</b>
                  </td>
                  <td className="num">
                    <b>{senView(debit)}</b>
                  </td>
                  <td className="num">
                    <b>{senView(credit)}</b>
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
          <p aria-live="polite">
            {debit === credit ? (
              "Debit dan kredit sudah seimbang."
            ) : (
              <>
                Selisih <b>{senView(Math.abs(debit - credit))}</b> otomatis masuk ke akun penyeimbang di sisi{" "}
                {debit > credit ? "kredit" : "debit"}.
              </>
            )}
          </p>
        </div>
      </section>
      {error && (
        <div className="ipos-banner" role="alert">
          <AlertCircle size={17} />
          <span>{error}</span>
        </div>
      )}
      {canSave && (
        <div className="flex justify-end gap-3">
          <button
            type="button"
            className="ipos-btn"
            onClick={() => {
              clear();
              setValues((v) => Object.fromEntries(Object.keys(v).map((id) => [id, { debit: "", credit: "" }])));
            }}
          >
            Kosongkan isian
          </button>
          <button type="button" className="ipos-btn ipos-btn-primary" disabled={busy} onClick={save}>
            {busy && <LoaderCircle size={16} className="ipos-spin" />} {seen ? "Ganti saldo awal" : "Simpan saldo awal"}
          </button>
        </div>
      )}
    </div>
  );
}
