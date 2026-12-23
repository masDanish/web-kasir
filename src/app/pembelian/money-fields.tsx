"use client";

import { useState } from "react";
import { useLimited } from "@/components/limits";
import type { AccountOption } from "@/lib/purchase/account-options";

const TRANSFER = [{ value: "TRANSFER", label: "Transfer bank" }];

/** Isian uang keluar atau masuk: cara bayar, bank bila transfer, jumlah, dan referensi. */
export function MoneyFields({
  banks,
  amount,
  amountLabel,
  optional = false,
  onAmount,
  methods = TRANSFER,
  cashAccounts,
}: {
  banks: { id: number; name: string }[];
  amount: string;
  amountLabel: string;
  optional?: boolean;
  onAmount?: (text: string) => void;
  methods?: { value: string; label: string }[]; // cara bayar lewat bank, selain tunai
  cashAccounts?: AccountOption[]; // diisi = tunai boleh dari akun kas lain, seperti "Kode Akun" di iPOS
}) {
  const [method, setMethod] = useState("CASH");
  const accountLocked = useLimited("akun");
  return (
    <div className="ipos-form-grid">
      <label className="ipos-field">
        <span>{amountLabel}</span>
        <input
          name="amount"
          inputMode="decimal"
          required={!optional}
          maxLength={18}
          autoComplete="off"
          defaultValue={amount}
          onChange={(e) => onAmount?.(e.target.value)}
        />
      </label>
      <label className="ipos-field">
        <span>Cara bayar</span>
        <select name="method" value={method} onChange={(e) => setMethod(e.target.value)}>
          <option value="CASH">Tunai</option>
          {methods.map((m) => (
            <option key={m.value} value={m.value} disabled={banks.length === 0}>
              {m.label}
              {banks.length === 0 ? " (belum ada bank)" : ""}
            </option>
          ))}
        </select>
      </label>
      {method === "CASH" && !accountLocked && cashAccounts && cashAccounts.length > 0 && (
        <label className="ipos-field">
          <span>Akun kas</span>
          <select name="cashAccountId" defaultValue="">
            <option value="">Bawaan (Setting Perkiraan)</option>
            {cashAccounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>
        </label>
      )}
      {method !== "CASH" && (
        <>
          <label className="ipos-field">
            <span>Bank</span>
            <select name="bankId">
              {banks.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          </label>
          <label className="ipos-field">
            <span>Referensi</span>
            <input name="reference" maxLength={60} autoComplete="off" />
          </label>
        </>
      )}
    </div>
  );
}
