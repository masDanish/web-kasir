"use client";

import { useState } from "react";
import type { AccountOption } from "@/lib/purchase/account-options";
import { ActionForm } from "@/components/action-form";
import { senText, senView, toSen } from "../../kasir/money";
import { editable } from "../input";
import { MoneyFields } from "../money-fields";
import { postFaktur } from "./actions";

const read = (t: string) => (t.trim() === "" ? 0 : toSen(t));

/** Posting faktur: potongan DP diusulkan sampai sebesar total, pembayaran sekarang boleh kosong, sisanya menjadi hutang. */
export function PostForm({
  id,
  total,
  depositLeft,
  banks,
  cashAccounts,
}: {
  id: number;
  total: string;
  depositLeft: string | null;
  banks: { id: number; name: string }[];
  cashAccounts: AccountOption[];
}) {
  const totalSen = toSen(total) ?? 0;
  const left = toSen(depositLeft ?? "0") ?? 0;
  const [deposit, setDeposit] = useState(editable(senText(Math.min(left, totalSen))));
  const [amount, setAmount] = useState("");
  const dp = read(deposit);
  const paid = read(amount);
  const debt = dp === null || paid === null ? null : totalSen - dp - paid;
  return (
    <ActionForm action={postFaktur} label="Posting faktur">
      <div className="flex flex-col gap-4">
        <input type="hidden" name="id" value={id} />
        <input type="hidden" name="seenTotal" value={total} />
        {depositLeft !== null && (
          <label className="ipos-field max-w-md">
            <span>Potong DP (sisa DP pesanan {senView(left)})</span>
            <input
              name="deposit"
              inputMode="decimal"
              maxLength={18}
              autoComplete="off"
              value={deposit}
              onChange={(e) => setDeposit(e.target.value)}
            />
          </label>
        )}
        <MoneyFields
          banks={banks}
          cashAccounts={cashAccounts}
          amount=""
          amountLabel="Bayar sekarang (kosong = belum dibayar)"
          optional
          onAmount={setAmount}
        />
        <p aria-live="polite">
          {debt === null ? (
            "Jumlah uang belum benar. Contoh: 100000 atau 100.000"
          ) : debt < 0 ? (
            <b className="ipos-danger-text">Melebihi tagihan sebesar {senView(-debt)}.</b>
          ) : debt === 0 ? (
            <b>Faktur lunas.</b>
          ) : (
            <>
              Menjadi hutang: <b>Rp{senView(debt)}</b>
            </>
          )}
        </p>
        <p className="ipos-muted">
          Setelah diposting, stok bertambah dan faktur tidak bisa diubah, hanya bisa dibatalkan.
        </p>
      </div>
    </ActionForm>
  );
}
