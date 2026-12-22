"use client";

import { useState } from "react";
import { AlertCircle, LoaderCircle } from "lucide-react";
import { senText, senView, toSen } from "../../kasir/money";
import { useSave } from "../../keuangan/use-save";
import { simpanSaldoPerkiraan } from "../opening-actions";

/** Satu perkiraan di panel. `side`: A = Aktiva (jumlah = debit), P = Kewajiban & Modal (jumlah = kredit). */
export type OpeningRow = {
  id: number;
  code: string;
  name: string;
  side: "A" | "P";
  /** alasan tidak diisi di sini; `auto` = saldonya dari saldo awal lain, dalam sen, sisi panelnya */
  locked: string | null;
  auto: number;
  value: string;
};
/** Baris saldo awal lama di perkiraan laba rugi: tidak tampil di panel iPOS, tetapi ikut disimpan apa adanya. */
export type KeptLine = { accountId: number; label: string; debit: string; credit: string };

/** Jumlah bertanda dalam sen; minus berarti sisi sebaliknya (misalnya akumulasi penyusutan di Aktiva). */
const readSigned = (t: string): number | null => {
  const s = t.trim();
  if (s === "") return 0;
  const neg = s.startsWith("-");
  const v = toSen(neg ? s.slice(1) : s);
  return v === null ? null : neg ? -v : v;
};

/** Saldo Awal Perkiraan seperti iPOS: panel Aktiva dan Kewajiban & Modal. Menyimpan mengganti seluruh saldo awal. */
export function OpeningForm({
  rows,
  kept,
  seen,
  date: initial,
  today,
  canSave,
  readOnly = false,
}: {
  rows: OpeningRow[];
  kept: KeptLine[];
  seen: number | null;
  date: string;
  today: string;
  canSave: boolean;
  /** Cek Saldo Awal Sebelumnya: hanya dilihat */
  readOnly?: boolean;
}) {
  const editable = canSave && !readOnly;
  const [date, setDate] = useState(initial);
  const [values, setValues] = useState<Record<number, string>>(() =>
    Object.fromEntries(rows.filter((r) => !r.locked).map((r) => [r.id, r.value])),
  );
  const { busy, error: failed, submit, fail, clear } = useSave(simpanSaldoPerkiraan, () => "/saldo-awal/perkiraan");
  const open = rows.filter((r) => !r.locked).map((r) => ({ r, sen: readSigned(values[r.id] ?? "") }));
  const bad = open.find((x) => x.sen === null);
  const panel = (side: "A" | "P") =>
    rows
      .filter((r) => r.side === side)
      .reduce((s, r) => s + (r.locked ? r.auto : (open.find((x) => x.r === r)?.sen ?? 0)), 0);
  // penyeimbang menutup selisih baris yang diisi di sini (termasuk baris lama yang disimpan apa adanya)
  const keptDiff = kept.reduce((s, k) => s + (toSen(k.debit) ?? 0) - (toSen(k.credit) ?? 0), 0);
  const typedDiff = open.reduce((s, x) => s + (x.r.side === "A" ? 1 : -1) * (x.sen ?? 0), 0) + keptDiff; // debit - kredit
  const [aktiva, pasiva] = [panel("A"), panel("P") + typedDiff];
  const problem = bad ? `${bad.r.code} ${bad.r.name}: angka belum benar. Contoh: 250000, 250.000, atau -5.000` : null;
  const save = () => {
    if (problem) return fail(problem);
    void submit({
      date,
      seen,
      lines: [
        ...open
          .filter((x) => x.sen)
          .map((x) => {
            const debitSide = (x.r.side === "A") === x.sen! > 0;
            const amount = senText(Math.abs(x.sen!));
            return { accountId: x.r.id, debit: debitSide ? amount : "0", credit: debitSide ? "0" : amount };
          }),
        ...kept.map((k) => ({ accountId: k.accountId, debit: k.debit, credit: k.credit })),
      ],
    });
  };
  const error = problem ?? failed;

  const table = (side: "A" | "P", title: string) => (
    <section className="ipos-card">
      <div className="ipos-card-title">{title}</div>
      <div className="ipos-card-body">
        <div className="ipos-table-wrap ipos-table-scroll">
          <table className="ipos-table ipos-buy-table" aria-label={`Saldo awal ${title}`}>
            <thead>
              <tr>
                <th>Perkiraan</th>
                <th>Jumlah (Rp)</th>
              </tr>
            </thead>
            <tbody>
              {rows
                .filter((r) => r.side === side)
                .map((r) => (
                  <tr key={r.id}>
                    <td>
                      {r.code} {r.name}
                    </td>
                    {r.locked ? (
                      <td className="num" title={r.locked}>
                        {r.auto ? senView(r.auto) : ""} <small className="ipos-muted">({r.locked})</small>
                      </td>
                    ) : (
                      <td>
                        <input
                          className="ipos-input ipos-buy-price"
                          style={{ minWidth: 140 }}
                          inputMode="decimal"
                          maxLength={19}
                          placeholder="0"
                          autoComplete="off"
                          disabled={!editable}
                          aria-label={`Jumlah ${r.code}`}
                          aria-invalid={r === bad?.r}
                          value={values[r.id]}
                          onChange={(e) => {
                            clear();
                            setValues((v) => ({ ...v, [r.id]: e.target.value }));
                          }}
                        />
                      </td>
                    )}
                  </tr>
                ))}
              {side === "P" && typedDiff !== 0 && (
                <tr>
                  <td>Penyeimbang / Historical Balancing</td>
                  <td className="num">{senView(typedDiff)}</td>
                </tr>
              )}
            </tbody>
            <tfoot>
              <tr>
                <td>
                  <b>Total (IDR)</b>
                </td>
                <td className="num">
                  <b>{senView(side === "A" ? aktiva : pasiva)}</b>
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      </div>
    </section>
  );

  return (
    <div className="flex flex-col gap-5">
      <section className="ipos-card ipos-card-body flex flex-wrap items-end gap-4">
        <label className="ipos-field">
          <span>Saldo Awal per Tanggal *</span>
          <input
            type="date"
            value={date}
            max={today}
            disabled={!editable}
            onChange={(e) => {
              clear();
              setDate(e.target.value);
            }}
          />
        </label>
        <p className="ipos-muted">
          Persediaan dan Hutang Piutang langsung terhubung dari masing-masing saldo awal. Isi minus untuk saldo di sisi
          sebaliknya.
        </p>
      </section>
      <div className="grid gap-5 lg:grid-cols-2">
        {table("A", "Aktiva")}
        {table("P", "Kewajiban & Modal")}
      </div>
      {kept.length > 0 && (
        <p className="ipos-muted">
          Saldo awal lama juga mengisi perkiraan laba rugi ({kept.map((k) => k.label).join(", ")}); baris itu ikut
          disimpan apa adanya.
        </p>
      )}
      {error && (
        <div className="ipos-banner" role="alert">
          <AlertCircle size={17} />
          <span>{error}</span>
        </div>
      )}
      {editable && (
        <div className="flex justify-end gap-3">
          <button
            type="button"
            className="ipos-btn"
            onClick={() => {
              clear();
              setDate(initial);
              setValues(Object.fromEntries(rows.filter((r) => !r.locked).map((r) => [r.id, r.value])));
            }}
          >
            Batal
          </button>
          <button type="button" className="ipos-btn ipos-btn-primary" disabled={busy} onClick={save}>
            {busy && <LoaderCircle size={16} className="ipos-spin" />} Simpan
          </button>
        </div>
      )}
    </div>
  );
}
