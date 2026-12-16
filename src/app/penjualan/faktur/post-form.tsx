"use client";

import { useState } from "react";
import { ActionForm } from "@/components/action-form";
import { senText, senView, toSen } from "../../kasir/money";
import { editable } from "../../pembelian/input";
import { MoneyFields } from "../../pembelian/money-fields";
import { postFaktur } from "./actions";

const METHODS = [
  { value: "TRANSFER", label: "Transfer bank" },
  { value: "QRIS", label: "QRIS" },
  { value: "DEBIT_CARD", label: "Kartu debit" },
  { value: "CREDIT_CARD", label: "Kartu kredit" },
];
const read = (t: string) => (t.trim() === "" ? 0 : toSen(t));

/** Posting faktur: potongan DP diusulkan sampai sebesar total, pembayaran sekarang boleh kosong, sisanya menjadi piutang. Limit kredit diperiksa lagi di server. */
export function PostForm({
  id,
  total,
  depositLeft,
  banks,
  credit,
  canOverride,
}: {
  id: number;
  total: string;
  depositLeft: string | null;
  banks: { id: number; name: string }[];
  credit: { limit: string; used: string; old: string; maxDays: number } | null; // null = pelanggan umum
  canOverride: boolean; // hak limitkredit.update
}) {
  const totalSen = toSen(total) ?? 0;
  const left = toSen(depositLeft ?? "0") ?? 0;
  const [deposit, setDeposit] = useState(editable(senText(Math.min(left, totalSen))));
  const [amount, setAmount] = useState("");
  const dp = read(deposit);
  const paid = read(amount);
  const debt = dp === null || paid === null ? null : totalSen - dp - paid;
  const limit = toSen(credit?.limit ?? "0") ?? 0;
  const used = toSen(credit?.used ?? "0") ?? 0;
  const old = toSen(credit?.old ?? "0") ?? 0; // piutang yang melewati limit hari
  const over = credit !== null && debt !== null && debt > 0 && ((limit > 0 && used + debt > limit) || old > 0);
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
          amount=""
          amountLabel="Bayar sekarang (kosong = belum dibayar)"
          optional
          onAmount={setAmount}
          methods={METHODS}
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
              Menjadi piutang: <b>Rp{senView(debt)}</b>
            </>
          )}
        </p>
        {credit === null ? (
          debt !== null &&
          debt > 0 && (
            <p className="ipos-danger-text">
              Pelanggan umum harus membayar lunas. Isi pembayaran, atau pilih pelanggan terdaftar lewat Ubah.
            </p>
          )
        ) : (
          <p>
            Limit kredit: <b>{limit > 0 ? senView(limit) : "tanpa limit"}</b> · Piutang sekarang: <b>{senView(used)}</b>
            {limit > 0 && (
              <>
                {" "}
                · Sisa limit: <b>{senView(Math.max(limit - used, 0))}</b>
              </>
            )}
            {old > 0 && (
              <>
                {" "}
                · Umurnya lebih dari {credit.maxDays} hari: <b className="ipos-danger-text">{senView(old)}</b>
              </>
            )}
          </p>
        )}
        {over &&
          (canOverride ? (
            <label className="flex items-center gap-2">
              <input type="checkbox" name="izin" value="1" required />
              <span>Faktur ini melewati limit kredit. Saya mengizinkannya, dan nama saya dicatat.</span>
            </label>
          ) : (
            <p className="ipos-danger-text">
              Melewati limit kredit. Tambah pembayaran, atau minta pemegang hak limit kredit mempostingnya.
            </p>
          ))}
        <p className="ipos-muted">
          Setelah diposting, stok berkurang dan faktur tidak bisa diubah, hanya bisa dibatalkan.
        </p>
      </div>
    </ActionForm>
  );
}
