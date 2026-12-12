"use client";

import { useState } from "react";

/** Isian uang keluar atau masuk: cara bayar, bank bila transfer, jumlah, dan referensi. */
export function MoneyFields({ banks, amount, amountLabel, optional = false, onAmount }: {
  banks: { id: number; name: string }[];
  amount: string;
  amountLabel: string;
  optional?: boolean;
  onAmount?: (text: string) => void;
}) {
  const [method, setMethod] = useState("CASH");
  return (
    <div className="ipos-form-grid">
      <label className="ipos-field"><span>{amountLabel}</span><input name="amount" inputMode="decimal" required={!optional} maxLength={18} autoComplete="off" defaultValue={amount} onChange={(e) => onAmount?.(e.target.value)} /></label>
      <label className="ipos-field"><span>Cara bayar</span>
        <select name="method" value={method} onChange={(e) => setMethod(e.target.value)}>
          <option value="CASH">Tunai</option>
          <option value="TRANSFER" disabled={banks.length === 0}>Transfer bank{banks.length === 0 ? " (belum ada bank)" : ""}</option>
        </select>
      </label>
      {method === "TRANSFER" && <>
        <label className="ipos-field"><span>Bank</span><select name="bankId">{banks.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select></label>
        <label className="ipos-field"><span>Referensi</span><input name="reference" maxLength={60} autoComplete="off" /></label>
      </>}
    </div>
  );
}
