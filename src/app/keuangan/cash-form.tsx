"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { AlertCircle, LoaderCircle, Plus, Trash2 } from "lucide-react";
import type { CashType } from "@/generated/prisma/enums";
import { senText, senView, toSen } from "../kasir/money";
import { simpanKas } from "./cash-actions";
import { CASH_PAGE } from "./cash-kinds";
import { useSave } from "./use-save";

export type AccountOption = { id: number; code: string; name: string };
export const AccountOptions = ({ accounts, exclude }: { accounts: AccountOption[]; exclude?: number }) => (
  <>
    {accounts
      .filter((a) => a.id !== exclude)
      .map((a) => (
        <option key={a.id} value={a.id}>
          {a.code} {a.name}
        </option>
      ))}
  </>
);
const read = (t: string) => (t.trim() === "" ? 0 : toSen(t));

/** Kas masuk dan keluar: satu kas, banyak akun lawan. Transfer: kas asal dan satu kas tujuan. */
export function CashForm({
  type,
  cash,
  accounts,
  today,
  maxRows,
}: {
  type: CashType;
  cash: (AccountOption & { balance: string })[];
  accounts: AccountOption[]; // pilihan akun lawan; untuk transfer tidak dipakai
  today: string;
  maxRows: number;
}) {
  const k = CASH_PAGE[type];
  const transfer = type === "TRANSFER";
  const [doc, setDoc] = useState({ date: today, accountId: cash[0]?.id ?? 0, note: "" });
  const [rows, setRows] = useState([{ key: 0, accountId: 0, amount: "" }]);
  const nextKey = useRef(1);
  const { busy, error: failed, submit, fail, clear } = useSave(simpanKas, (id) => `${k.path}/${id}`);
  const patch = (key: number, p: Partial<(typeof rows)[number]>) => {
    clear();
    setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...p } : r)));
  };
  const main = cash.find((c) => c.id === doc.accountId);
  const total = rows.reduce((s, r) => s + (read(r.amount) ?? 0), 0);
  const badRow = rows.findIndex((r) => read(r.amount) === null);
  const problem =
    badRow >= 0
      ? `${transfer ? "Jumlah" : `Baris ${badRow + 1}: jumlah`} belum benar. Contoh: 250000 atau 250.000`
      : null;
  const save = () => {
    if (problem) return fail(problem);
    void submit({
      type,
      ...doc,
      lines: rows.map((r) => ({ accountId: r.accountId, amount: senText(read(r.amount)!) })),
    });
  };
  const error = problem ?? failed;
  const after = main && type !== "IN" ? Math.round(Number(main.balance) * 100) - total : null;

  if (cash.length === 0)
    return (
      <section className="ipos-card ipos-card-body">
        <p>Belum ada akun kas atau bank. Buka Daftar Akun, lalu centang Kas/Bank pada akunnya.</p>
      </section>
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
              <span>{k.main} *</span>
              <select
                aria-label={k.main}
                value={doc.accountId}
                onChange={(e) => {
                  clear();
                  setDoc({ ...doc, accountId: Number(e.target.value) });
                }}
              >
                <AccountOptions accounts={cash} />
              </select>
              {main && (
                <small className="ipos-muted">
                  Saldo sekarang Rp{Number(main.balance).toLocaleString("id-ID", { maximumFractionDigits: 2 })}
                </small>
              )}
            </label>
            <label className="ipos-field">
              <span>Keterangan{transfer ? "" : " *"}</span>
              <input
                name="note"
                value={doc.note}
                maxLength={200}
                placeholder={k.example}
                onChange={(e) => {
                  clear();
                  setDoc({ ...doc, note: e.target.value });
                }}
              />
            </label>
          </div>
          <div className="ipos-table-wrap ipos-table-scroll">
            <table className="ipos-table ipos-buy-table" aria-label={k.other}>
              <thead>
                <tr>
                  <th>{k.other}</th>
                  <th>Jumlah (Rp)</th>
                  {!transfer && <th>Aksi</th>}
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
                        <AccountOptions
                          accounts={transfer ? cash : accounts}
                          exclude={transfer ? doc.accountId : undefined}
                        />
                      </select>
                    </td>
                    <td>
                      <input
                        className="ipos-input ipos-buy-price"
                        style={{ minWidth: 130 }}
                        inputMode="decimal"
                        maxLength={18}
                        placeholder="0"
                        autoComplete="off"
                        aria-label={`Jumlah baris ${i + 1}`}
                        aria-invalid={i === badRow}
                        value={r.amount}
                        onChange={(e) => patch(r.key, { amount: e.target.value })}
                      />
                    </td>
                    {!transfer && (
                      <td>
                        <button
                          type="button"
                          className="ipos-btn"
                          aria-label={`Hapus baris ${i + 1}`}
                          disabled={rows.length === 1}
                          onClick={() => {
                            clear();
                            setRows((rs) => rs.filter((x) => x.key !== r.key));
                          }}
                        >
                          <Trash2 size={14} />
                        </button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <td>
                    <b>Total</b>
                  </td>
                  <td className="num">
                    <b>{senView(total)}</b>
                  </td>
                  {!transfer && <td />}
                </tr>
              </tfoot>
            </table>
          </div>
          {!transfer && rows.length < maxRows && (
            <div>
              <button
                type="button"
                className="ipos-btn"
                onClick={() => setRows((rs) => [...rs, { key: nextKey.current++, accountId: 0, amount: "" }])}
              >
                <Plus size={14} /> Tambah baris
              </button>
            </div>
          )}
          {after !== null && after < 0 && (
            <p className="ipos-danger-text">
              Saldo {main!.name} akan menjadi minus {senView(-after)}. Periksa lagi sebelum menyimpan.
            </p>
          )}
        </div>
      </section>
      {error && (
        <div className="ipos-banner" role="alert">
          <AlertCircle size={17} />
          <span>{error}</span>
        </div>
      )}
      <div className="flex justify-end gap-3">
        <Link href={k.path} className="ipos-btn">
          Batal
        </Link>
        <button type="button" className="ipos-btn ipos-btn-primary" disabled={busy} onClick={save}>
          {busy && <LoaderCircle size={16} className="ipos-spin" />} Simpan
        </button>
      </div>
    </div>
  );
}
