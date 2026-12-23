"use client";

import { useLimited } from "@/components/limits";
import { senText, senView, toSen } from "../../kasir/money";
import { editable } from "../input";

export type Bill = { id: number; number: string; due: string; balance: string };
export type Cuts = Record<number, string>;
const sen = (t: string | undefined) => (!t || t.trim() === "" ? 0 : toSen(t));

export type OffsetSide = "hutang" | "piutang";
/** Baca potongan tiap faktur. error diisi bila ada angka yang salah atau jumlahnya melebihi batas (sen). */
export function readCuts(bills: Bill[], cuts: Cuts, limit: number, side: OffsetSide = "hutang") {
  const rows = bills.map((b) => ({ b, amount: sen(cuts[b.id]), left: toSen(b.balance) ?? 0 }));
  const bad = rows.find((r) => r.amount === null);
  const over = rows.find((r) => r.amount !== null && r.amount > r.left);
  const total = rows.reduce((s, r) => s + (r.amount ?? 0), 0);
  const error = bad
    ? `Faktur ${bad.b.number}: angka belum benar. Contoh: 40000 atau 40.000`
    : over
      ? `Faktur ${over.b.number}: potongan melebihi sisa ${side} ${senView(over.left)}.`
      : total > limit
        ? `Jumlah ${side} yang dipotong melebihi nilai retur.`
        : null;
  return {
    total,
    error,
    payload: rows.flatMap((r) => (r.amount ? [{ documentId: r.b.id, amount: senText(r.amount) }] : [])),
  };
}

/** Pilih faktur supplier atau pelanggan yang tagihannya dipotong nilai retur. limit = nilai yang bisa dipakai memotong, dalam sen. */
export function OffsetPicker({
  side = "hutang",
  bills,
  cuts,
  limit,
  onChange,
}: {
  side?: OffsetSide;
  bills: Bill[];
  cuts: Cuts;
  limit: number;
  onChange: (cuts: Cuts) => void;
}) {
  if (bills.length === 0)
    return (
      <p className="ipos-muted">
        Tidak ada {side === "hutang" ? "hutang ke supplier" : "piutang pelanggan"} ini di cabang ini.
      </p>
    );
  const spread = () => {
    let left = limit;
    const next: Cuts = {};
    for (const b of bills) {
      const take = Math.min(left, toSen(b.balance) ?? 0);
      if (take > 0) next[b.id] = editable(senText(take));
      left -= take;
    }
    onChange(next);
  };
  return (
    <div className="flex flex-col gap-3">
      <div>
        <button type="button" className="ipos-btn" disabled={limit <= 0} onClick={spread}>
          Potong dari jatuh tempo terdekat
        </button>
      </div>
      <div className="ipos-table-wrap ipos-table-scroll">
        <table
          className="ipos-table ipos-buy-table"
          aria-label={side === "hutang" ? "Hutang yang dipotong" : "Piutang yang dipotong"}
        >
          <thead>
            <tr>
              <th>Faktur</th>
              <th>Jatuh tempo</th>
              <th className="text-right">Sisa {side} (Rp)</th>
              <th>Dipotong (Rp)</th>
            </tr>
          </thead>
          <tbody>
            {bills.map((b) => (
              <tr key={b.id}>
                <td>{b.number}</td>
                <td>{b.due}</td>
                <td className="num">{senView(toSen(b.balance) ?? 0)}</td>
                <td>
                  <input
                    className="ipos-input ipos-buy-price"
                    inputMode="decimal"
                    maxLength={18}
                    placeholder="0"
                    autoComplete="off"
                    aria-label={`Potong faktur ${b.number}`}
                    value={cuts[b.id] ?? ""}
                    onChange={(e) => onChange({ ...cuts, [b.id]: e.target.value })}
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export type RefundBy = { method: string; bankId: number; reference: string; cashAccountId?: number };

/** Cara uang kelebihan retur dikembalikan. */
export function RefundFields({
  label,
  banks,
  value,
  onChange,
  cashAccounts: allCash = [],
}: {
  label: string;
  banks: { id: number; name: string }[];
  value: RefundBy;
  onChange: (v: RefundBy) => void;
  cashAccounts?: { id: number; name: string }[]; // uang tunai boleh lewat akun kas pilihan
}) {
  const accountLocked = useLimited("akun");
  const cashAccounts = accountLocked ? [] : allCash;
  return (
    <div className="ipos-form-grid">
      <label className="ipos-field">
        <span>{label}</span>
        <select value={value.method} onChange={(e) => onChange({ ...value, method: e.target.value })}>
          <option value="CASH">Tunai</option>
          <option value="TRANSFER" disabled={banks.length === 0}>
            Transfer bank{banks.length === 0 ? " (belum ada bank)" : ""}
          </option>
        </select>
      </label>
      {value.method === "CASH" && cashAccounts.length > 0 && (
        <label className="ipos-field">
          <span>Akun kas</span>
          <select
            value={value.cashAccountId ?? 0}
            onChange={(e) => onChange({ ...value, cashAccountId: Number(e.target.value) })}
          >
            <option value={0}>Bawaan (Setting Perkiraan)</option>
            {cashAccounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>
        </label>
      )}
      {value.method === "TRANSFER" && (
        <>
          <label className="ipos-field">
            <span>Bank</span>
            <select value={value.bankId} onChange={(e) => onChange({ ...value, bankId: Number(e.target.value) })}>
              {banks.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          </label>
          <label className="ipos-field">
            <span>Referensi</span>
            <input
              value={value.reference}
              maxLength={60}
              autoComplete="off"
              onChange={(e) => onChange({ ...value, reference: e.target.value })}
            />
          </label>
        </>
      )}
    </div>
  );
}

/** Isian uang kembali untuk server; null bila tidak ada uang kembali. */
export const refundPayload = (sen: number, by: RefundBy) =>
  sen > 0
    ? {
        method: by.method,
        amount: senText(sen),
        bankId: by.method === "TRANSFER" ? by.bankId : null,
        reference: by.method === "TRANSFER" ? by.reference : null,
        cashAccountId: by.method === "CASH" && by.cashAccountId ? by.cashAccountId : null,
      }
    : null;
