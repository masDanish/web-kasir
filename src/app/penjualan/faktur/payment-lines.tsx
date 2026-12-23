"use client";

import { useLimited } from "@/components/limits";
import { Plus, Trash2 } from "lucide-react";
import { senText, toSen } from "../../kasir/money";
import { editable } from "../../pembelian/input";

type Option = { id: number; name: string };
export type PayLine = { key: number; method: string; target: string; amount: string; reference: string };

const METHODS = [
  { value: "CASH", label: "Tunai" },
  { value: "TRANSFER", label: "Transfer bank" },
  { value: "QRIS", label: "QRIS" },
  { value: "DEBIT_CARD", label: "Kartu debit" },
  { value: "CREDIT_CARD", label: "Kartu kredit" },
  { value: "EMONEY", label: "E-Money" },
];
const MAX = 10;
export const readSen = (t: string) => (t.trim() === "" ? 0 : toSen(t));
/** Jumlah semua baris dalam sen; null = ada angka yang belum benar. */
export const sumLines = (lines: PayLine[]) =>
  lines.reduce<number | null>((s, l) => {
    const v = readSen(l.amount);
    return s === null || v === null ? null : s + v;
  }, 0);
/** Isian untuk server; baris kosong dilewati. */
export const linePayload = (lines: PayLine[]) =>
  JSON.stringify(
    lines
      .filter((l) => readSen(l.amount))
      .map((l) => ({
        method: l.method,
        amount: senText(readSen(l.amount)!),
        bankId: l.method === "CASH" || l.method === "EMONEY" ? null : Number(l.target) || null,
        eMoneyId: l.method === "EMONEY" ? Number(l.target) || null : null,
        cashAccountId: l.method === "CASH" ? Number(l.target) || null : null, // kosong = kas bawaan
        reference: l.reference,
      })),
  );
export const firstLine: PayLine = { key: 0, method: "CASH", target: "", amount: "", reference: "" };

/** Pembayaran campuran: beberapa baris cara bayar. rest = tagihan yang belum terisi, dalam sen. */
export function PaymentLines({
  lines,
  banks,
  wallets,
  rest,
  onChange,
  cashAccounts: allCash = [],
}: {
  lines: PayLine[];
  banks: Option[];
  wallets: Option[];
  cashAccounts?: Option[]; // tunai boleh masuk ke akun kas pilihan, seperti Kode Akun di iPOS
  rest: number;
  onChange: (lines: PayLine[]) => void;
}) {
  const accountLocked = useLimited("akun");
  const cashAccounts = accountLocked ? [] : allCash;
  const optionsOf = (method: string) => (method === "CASH" ? cashAccounts : method === "EMONEY" ? wallets : banks);
  const patch = (key: number, p: Partial<PayLine>) => onChange(lines.map((l) => (l.key === key ? { ...l, ...p } : l)));
  return (
    <fieldset className="flex flex-col gap-3">
      <legend className="mb-2">Bayar sekarang (kosong = belum dibayar)</legend>
      {lines.map((l, i) => {
        const options = optionsOf(l.method);
        return (
          <div key={l.key} className="ipos-pos-payline">
            <select
              className="ipos-input"
              aria-label={`Cara bayar ${i + 1}`}
              value={l.method}
              onChange={(e) =>
                patch(l.key, {
                  method: e.target.value,
                  target: e.target.value === "CASH" ? "" : String(optionsOf(e.target.value)[0]?.id ?? ""),
                })
              }
            >
              {METHODS.map((m) => {
                const empty = m.value !== "CASH" && optionsOf(m.value).length === 0;
                return (
                  <option key={m.value} value={m.value} disabled={empty}>
                    {m.label}
                    {empty && (m.value === "EMONEY" ? " (belum ada produk)" : " (belum ada bank)")}
                  </option>
                );
              })}
            </select>
            <select
              className="ipos-input"
              aria-label={`${l.method === "CASH" ? "Akun kas" : "Bank atau produk"} ${i + 1}`}
              value={l.target}
              disabled={l.method === "CASH" && options.length === 0}
              onChange={(e) => patch(l.key, { target: e.target.value })}
            >
              {l.method === "CASH" ? (
                <option value="">Kas bawaan</option>
              ) : (
                options.length === 0 && <option value="">-</option>
              )}
              {options.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.name}
                </option>
              ))}
            </select>
            <input
              className="ipos-input text-right"
              aria-label={`Jumlah ${i + 1}`}
              inputMode="decimal"
              autoComplete="off"
              placeholder="0"
              maxLength={18}
              value={l.amount}
              onChange={(e) => patch(l.key, { amount: e.target.value })}
            />
            <input
              className="ipos-input"
              aria-label={`Nomor referensi ${i + 1}`}
              placeholder="Referensi"
              autoComplete="off"
              maxLength={60}
              disabled={l.method === "CASH"}
              value={l.reference}
              onChange={(e) => patch(l.key, { reference: e.target.value })}
            />
            <button
              type="button"
              className="ipos-icon-btn ipos-icon-danger"
              aria-label={`Hapus pembayaran ${i + 1}`}
              title="Hapus pembayaran"
              disabled={lines.length === 1}
              onClick={() => onChange(lines.filter((x) => x.key !== l.key))}
            >
              <Trash2 size={14} />
            </button>
          </div>
        );
      })}
      <div className="flex flex-wrap gap-3">
        <button
          type="button"
          className="ipos-btn"
          disabled={lines.length >= MAX}
          onClick={() =>
            onChange([
              ...lines,
              {
                ...firstLine,
                key: Math.max(...lines.map((l) => l.key)) + 1,
                amount: rest > 0 && lines.some((l) => readSen(l.amount)) ? editable(senText(rest)) : "",
              },
            ])
          }
        >
          <Plus size={14} /> Tambah cara bayar
        </button>
        {lines.length === 1 && (
          <button
            type="button"
            className="ipos-btn"
            disabled={rest <= 0}
            onClick={() => patch(lines[0].key, { amount: editable(senText(rest + (readSen(lines[0].amount) ?? 0))) })}
          >
            Bayar lunas
          </button>
        )}
      </div>
    </fieldset>
  );
}
