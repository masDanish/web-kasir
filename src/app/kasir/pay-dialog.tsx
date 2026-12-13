"use client";

import { useEffect, useId, useRef, useState } from "react";
import { CheckCircle2, Plus, Printer, Trash2 } from "lucide-react";
import { cashHints, senText, senView, toSen } from "./money";
import { PosDialog } from "./picker";
import { printReceipt } from "./print-receipt";

export type Option = { id: number; name: string };
export type PaymentOut = {
  method: string;
  amount?: string;
  points?: number; // tukar poin: nilainya dihitung server
  bankId?: number;
  eMoneyId?: number;
  reference?: string;
};
export type Paid = {
  documentId: number;
  number: string;
  total: string;
  change: string;
  alreadyPosted: boolean;
  shortages: { code: string; qty: string }[];
  earned: number; // poin yang didapat pelanggan
};

const METHODS = [
  { value: "QRIS", label: "QRIS" },
  { value: "DEBIT_CARD", label: "Kartu debit" },
  { value: "CREDIT_CARD", label: "Kartu kredit" },
  { value: "TRANSFER", label: "Transfer" },
  { value: "EMONEY", label: "E-Money" },
];
type Line = { key: number; method: string; target: string; amount: string; reference: string };

/** Pembayaran gabungan: satu isian tunai dan beberapa baris nontunai. Kembalian hanya dari tunai. */
export function PayDialog({
  total,
  customer,
  banks,
  wallets,
  busy,
  error,
  onPay,
  onClose,
}: {
  total: string;
  customer: Option | null; // pelanggan terdaftar bisa menukar poin
  banks: Option[];
  wallets: Option[];
  busy: boolean;
  error: string | null;
  onPay: (payments: PaymentOut[]) => void;
  onClose: () => void;
}) {
  const [cash, setCash] = useState("");
  const [lines, setLines] = useState<Line[]>([]);
  const [local, setLocal] = useState<string | null>(null);
  const [wallet, setWallet] = useState<{ balance: number; payValue: string } | null>(null);
  const [points, setPoints] = useState("");
  const pointRef = useRef<HTMLInputElement>(null);
  const cashRef = useRef<HTMLInputElement>(null);
  const nextKey = useRef(1);
  const pointId = useId();

  const totalSen = toSen(total) ?? 0;
  const optionsOf = (method: string) => (method === "EMONEY" ? wallets : banks);
  const pointSen = wallet ? (toSen(wallet.payValue) ?? 0) : 0; // nilai 1 poin
  const usedPoints = points.trim() === "" ? 0 : /^\d{1,10}$/.test(points.trim()) ? Number(points) : null;
  const nonCash = lines.reduce((s, l) => s + (toSen(l.amount) ?? 0), 0) + (usedPoints ?? 0) * pointSen;
  const cashSen = cash.trim() === "" ? 0 : toSen(cash);
  const rest = totalSen - nonCash; // yang harus dibayar tunai
  const change = (cashSen ?? 0) - rest;

  const customerId = customer?.id;
  useEffect(() => {
    if (customerId === undefined) return;
    const ctrl = new AbortController();
    fetch(`/api/kasir/poin?pelanggan=${customerId}`, { signal: ctrl.signal })
      .then(async (res) => {
        if (res.ok) setWallet((await res.json()) as { balance: number; payValue: string });
        else setLocal("Saldo poin gagal dimuat. Pembayaran lain tetap bisa dipakai.");
      })
      .catch((e: Error) => {
        if (e.name !== "AbortError") setLocal("Saldo poin gagal dimuat. Pembayaran lain tetap bisa dipakai.");
      });
    return () => ctrl.abort();
  }, [customerId]);
  const canPoint = wallet !== null && pointSen > 0 && wallet.balance > 0;
  /** Poin terbanyak yang bisa dipakai: tidak melebihi saldo maupun tagihan yang tersisa. */
  const maxPoints = canPoint
    ? Math.max(Math.min(wallet.balance, Math.floor((rest + (usedPoints ?? 0) * pointSen) / pointSen)), 0)
    : 0;

  // baris baru langsung difokuskan ke nilainya
  const lastKey = lines.at(-1)?.key;
  useEffect(() => {
    if (lastKey === undefined) return;
    const el = document.getElementById(`bayar-nilai-${lastKey}`) as HTMLInputElement | null;
    el?.focus();
    el?.select();
  }, [lastKey]);

  const patch = (key: number, p: Partial<Line>) => {
    setLocal(null);
    setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...p } : l)));
  };
  const addLine = () => {
    const method = banks.length > 0 ? "QRIS" : "EMONEY";
    if (optionsOf(method).length === 0) return setLocal("Belum ada bank atau e-money aktif. Tambahkan di Master data.");
    if (rest <= 0) return setLocal("Nota sudah lunas dengan pembayaran nontunai.");
    setLocal(null);
    const key = nextKey.current++;
    setLines((ls) => [
      ...ls,
      {
        key,
        method,
        target: String(optionsOf(method)[0].id),
        amount: senText(rest).replace(/\.00$/, ""),
        reference: "",
      },
    ]);
  };
  const removeLine = (key: number) => {
    setLines((ls) => ls.filter((l) => l.key !== key));
    cashRef.current?.focus();
  };
  const exact = () => {
    setCash(rest > 0 ? senText(rest).replace(/\.00$/, "") : "");
    cashRef.current?.focus();
  };

  const check = (): string | null => {
    for (const l of lines) {
      const label = METHODS.find((m) => m.value === l.method)!.label;
      if (!toSen(l.amount)) return `Nilai ${label} belum benar.`;
      if (!l.target) return `${label}: pilih ${l.method === "EMONEY" ? "produk e-money" : "bank"}.`;
    }
    if (usedPoints === null) return "Jumlah poin harus bilangan bulat.";
    if (usedPoints > (wallet?.balance ?? 0)) return `Saldo poin hanya ${wallet?.balance.toLocaleString("id-ID") ?? 0}.`;
    if (cashSen === null) return "Uang diterima belum benar. Contoh: 100000 atau 100.000";
    if (rest < 0) return "Pembayaran nontunai melebihi total. Kembalian hanya dari tunai.";
    if (rest === 0 && cashSen > 0) return "Nota sudah lunas tanpa tunai. Kosongkan uang diterima.";
    if (change < 0) return `Pembayaran masih kurang ${senView(-change)}.`;
    return null;
  };
  const submit = () => {
    if (busy) return;
    const bad = check();
    setLocal(bad);
    if (bad) return;
    onPay([
      ...(usedPoints ? [{ method: "POINT", points: usedPoints }] : []),
      ...lines.map((l) => ({
        method: l.method,
        amount: senText(toSen(l.amount)!),
        reference: l.reference.trim() || undefined,
        ...(l.method === "EMONEY" ? { eMoneyId: Number(l.target) } : { bankId: Number(l.target) }),
      })),
      ...(cashSen ? [{ method: "CASH", amount: senText(cashSen) }] : []),
    ]);
  };

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === "F2") cashRef.current?.focus();
    else if (e.key === "F3") addLine();
    else if (e.key === "F4" && canPoint) pointRef.current?.focus();
    else if (e.key === "F9") exact();
    else if (e.key === "F10") submit();
    else if (e.key === "Delete" && e.ctrlKey) {
      const key = Number((e.target as HTMLElement).closest<HTMLElement>("[data-baris]")?.dataset.baris);
      if (key) removeLine(key);
    } else return;
    e.preventDefault();
    e.stopPropagation();
  };
  const message = local ?? error;

  return (
    <PosDialog
      label="Pembayaran"
      onClose={() => {
        if (!busy) onClose();
      }}
    >
      <form
        className="ipos-pos-form"
        onKeyDown={onKey}
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <div className="ipos-pos-total ipos-pos-paytotal">
          <span>Total</span>
          <strong>{senView(totalSen)}</strong>
        </div>

        {canPoint && (
          <div className="ipos-field">
            <label htmlFor={pointId}>
              Tukar poin <kbd className="ipos-kbd">F4</kbd>
            </label>
            <div className="flex items-center gap-2">
              <input
                id={pointId}
                ref={pointRef}
                className="ipos-input"
                inputMode="numeric"
                autoComplete="off"
                placeholder="0"
                value={points}
                maxLength={10}
                onChange={(e) => {
                  setLocal(null);
                  setPoints(e.target.value);
                }}
              />
              <button
                type="button"
                className="ipos-btn whitespace-nowrap"
                onClick={() => {
                  setLocal(null);
                  setPoints(maxPoints > 0 ? String(maxPoints) : "");
                  cashRef.current?.focus();
                }}
              >
                Pakai {maxPoints.toLocaleString("id-ID")}
              </button>
            </div>
            <small className="ipos-muted">
              Saldo {customer?.name}: {wallet.balance.toLocaleString("id-ID")} poin, 1 poin = {senView(pointSen)}
              {usedPoints ? `. Potongan ${senView(usedPoints * pointSen)}` : ""}
            </small>
          </div>
        )}
        {wallet !== null && wallet.balance < 0 && (
          <p className="ipos-muted">
            Saldo poin {customer?.name} minus {Math.abs(wallet.balance).toLocaleString("id-ID")}, belum bisa ditukar.
          </p>
        )}
        {lines.map((l) => (
          <div key={l.key} className="ipos-pos-payline" data-baris={l.key}>
            <select
              className="ipos-input"
              aria-label="Cara bayar"
              value={l.method}
              onChange={(e) =>
                patch(l.key, { method: e.target.value, target: String(optionsOf(e.target.value)[0]?.id ?? "") })
              }
            >
              {METHODS.map((m) => (
                <option key={m.value} value={m.value}>
                  {m.label}
                </option>
              ))}
            </select>
            <select
              className="ipos-input"
              aria-label="Bank atau produk"
              value={l.target}
              onChange={(e) => patch(l.key, { target: e.target.value })}
            >
              {optionsOf(l.method).length === 0 && <option value="">Belum ada</option>}
              {optionsOf(l.method).map((o) => (
                <option key={o.id} value={o.id}>
                  {o.name}
                </option>
              ))}
            </select>
            <input
              id={`bayar-nilai-${l.key}`}
              className="ipos-input text-right"
              aria-label="Nilai"
              inputMode="decimal"
              autoComplete="off"
              value={l.amount}
              maxLength={20}
              onChange={(e) => patch(l.key, { amount: e.target.value })}
            />
            <input
              className="ipos-input"
              aria-label="Nomor referensi"
              placeholder="Referensi"
              autoComplete="off"
              value={l.reference}
              maxLength={60}
              onChange={(e) => patch(l.key, { reference: e.target.value })}
            />
            <button
              type="button"
              className="ipos-icon-btn ipos-icon-danger"
              aria-label="Hapus baris pembayaran"
              onClick={() => removeLine(l.key)}
            >
              <Trash2 size={15} />
            </button>
          </div>
        ))}
        <button type="button" className="ipos-btn self-start" onClick={addLine}>
          <Plus size={15} /> Tambah nontunai <kbd className="ipos-kbd">F3</kbd>
        </button>

        <label className="ipos-field">
          <span>
            Uang tunai diterima{nonCash > 0 && ` (sisa ${senView(Math.max(rest, 0))})`}{" "}
            <kbd className="ipos-kbd">F2</kbd>
          </span>
          <input
            ref={cashRef}
            autoFocus
            className="ipos-input ipos-pos-cash"
            inputMode="decimal"
            autoComplete="off"
            value={cash}
            maxLength={20}
            placeholder="0"
            onChange={(e) => {
              setLocal(null);
              setCash(e.target.value);
            }}
          />
        </label>
        <div className="flex flex-wrap gap-2">
          {cashHints(rest).map((v, i) => (
            <button
              key={v}
              type="button"
              className="ipos-btn"
              onClick={() => {
                setLocal(null);
                setCash(senText(v).replace(/\.00$/, ""));
                cashRef.current?.focus();
              }}
            >
              {i === 0 ? (
                <>
                  Uang pas <kbd className="ipos-kbd">F9</kbd>
                </>
              ) : (
                senView(v)
              )}
            </button>
          ))}
        </div>

        <div className="ipos-pos-change" data-kurang={change < 0}>
          <span>{change < 0 ? "Kurang" : "Kembalian"}</span>
          <strong>{senView(Math.abs(change))}</strong>
        </div>
        {message && (
          <p className="ipos-danger-text" role="alert">
            {message}
          </p>
        )}
        <div className="flex justify-end gap-3">
          <button type="button" className="ipos-btn" disabled={busy} onClick={onClose}>
            Batal <kbd className="ipos-kbd">Esc</kbd>
          </button>
          <button type="submit" className="ipos-btn ipos-btn-primary" disabled={busy}>
            {busy ? "Menyimpan..." : "Bayar (Enter)"}
          </button>
        </div>
      </form>
    </PosDialog>
  );
}

/** Hasil pembayaran. Scan berikutnya langsung masuk ke kotak pencarian tanpa perlu menutup dialog. */
export function PaidDialog({ paid, autoPrint, onClose }: { paid: Paid; autoPrint: boolean; onClose: () => void }) {
  const change = toSen(paid.change) ?? 0;
  const [failed, setFailed] = useState(false);
  const nextRef = useRef<HTMLButtonElement>(null);
  const printed = useRef(false);
  const print = async () => {
    setFailed(!(await printReceipt(paid.documentId)));
    nextRef.current?.focus();
  };
  useEffect(() => {
    if (!autoPrint || printed.current) return;
    printed.current = true;
    printReceipt(paid.documentId).then((ok) => setFailed(!ok));
  }, [autoPrint, paid.documentId]);
  const onKey = (e: React.KeyboardEvent) => {
    if (e.ctrlKey && e.key.toLowerCase() === "p") {
      e.preventDefault();
      if (!e.repeat) print();
    } else if (e.key.length === 1 && e.key !== " " && !e.ctrlKey && !e.altKey && !e.metaKey) onClose();
  };
  return (
    <PosDialog label="Transaksi selesai" onClose={onClose}>
      <div className="ipos-pos-form ipos-pos-paid" onKeyDown={onKey}>
        <h2>
          <CheckCircle2 size={20} /> Transaksi selesai
        </h2>
        <p>
          Nota <b>{paid.number}</b> · total {senView(toSen(paid.total) ?? 0)}
        </p>
        {paid.alreadyPosted && (
          <p className="ipos-muted">Nota ini sudah tersimpan pada percobaan sebelumnya. Tidak ada transaksi ganda.</p>
        )}
        <div className="ipos-pos-change">
          <span>Kembalian</span>
          <strong>{senView(change)}</strong>
        </div>
        {paid.earned > 0 && (
          <p>
            Pelanggan mendapat <b>{paid.earned.toLocaleString("id-ID")} poin</b>.
          </p>
        )}
        {paid.shortages.length > 0 && (
          <p className="ipos-pos-warn">
            Stok tidak cukup, dicatat minus: {paid.shortages.map((s) => `${s.code} kurang ${s.qty}`).join(", ")}
          </p>
        )}
        {failed && (
          <p className="ipos-danger-text" role="alert">
            Struk gagal dimuat. Nota tetap tersimpan; tekan Cetak struk untuk mencoba lagi.
          </p>
        )}
        <div className="flex justify-end gap-3">
          <button type="button" className="ipos-btn" onClick={print}>
            <Printer size={15} /> Cetak struk <kbd className="ipos-kbd">Ctrl+P</kbd>
          </button>
          <button ref={nextRef} type="button" autoFocus className="ipos-btn ipos-btn-primary" onClick={onClose}>
            Transaksi baru (Enter)
          </button>
        </div>
      </div>
    </PosDialog>
  );
}
