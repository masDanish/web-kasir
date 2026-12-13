"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { AlertCircle, LoaderCircle } from "lucide-react";
import { SerialField, serialNeed } from "@/components/serial-field";
import { ItemImage } from "@/components/item-image";
import type { SaveResult } from "../editor";
import { readQty, rupiah } from "../input";

type Option = { id: number; name: string };
/** image hanya diisi layar yang menampilkan gambar item. serials hanya diisi barang bernomor seri. */
export type ReturnRow = {
  id: number;
  code: string;
  name: string;
  unit: string;
  qty: string;
  left: string;
  image?: { itemId: number; version: number | null };
  conversion: string;
  serials?: { no: string; warehouseId: number }[];
};
type Quote = {
  lines: { id: number; goods: string }[];
  subtotal: string;
  tax: string;
  total: string;
  offset: string;
  refund: string;
  // hanya retur jual
  pointValue?: string;
  pointsBack?: number;
  pointsRevoked?: number;
};
const angka = (v: string) => Number(v).toLocaleString("id-ID", { maximumFractionDigits: 4 });
const TEXT = {
  beli: {
    path: "/pembelian/retur",
    api: "/api/pembelian/retur",
    sold: "Dibeli",
    debt: "hutang",
    refund: (v: string) => `Supplier mengembalikan Rp${v} lewat`,
    hint: "Nilai retur memotong hutang faktur ini dulu. Bila lebih besar dari sisa hutang, kelebihannya dikembalikan supplier.",
  },
  jual: {
    path: "/penjualan/retur",
    api: "/api/penjualan/retur",
    sold: "Dijual",
    debt: "piutang",
    refund: (v: string) => `Kembalikan Rp${v} ke pelanggan lewat`,
    hint: "Nilai retur memotong sisa piutang dulu. Bila lebih besar dari sisa piutang, kelebihannya dikembalikan ke pelanggan.",
  },
};
const skipped = (t: string) => /^0*([.,]0*)?$/.test(t.trim());

/** Retur beli atau jual dari satu faktur. Nilainya dihitung server; memotong hutang atau piutang dulu, kelebihannya dikembalikan. */
export function ReturnForm({
  side,
  save,
  invoiceId,
  rows,
  warehouses,
  warehouseId,
  banks,
  refundNote,
}: {
  side: "beli" | "jual";
  save: (payload: unknown) => Promise<SaveResult>;
  invoiceId: number;
  rows: ReturnRow[];
  warehouses: Option[]; // satu pilihan = gudangnya tidak bisa diganti
  warehouseId: number;
  banks: Option[];
  refundNote?: string;
}) {
  const t = TEXT[side];
  const router = useRouter();
  const [qty, setQty] = useState<Record<number, string>>({});
  const [serials, setSerials] = useState<Record<number, string[]>>({});
  const [warehouse, setWarehouse] = useState(warehouseId);
  const [note, setNote] = useState("");
  const [method, setMethod] = useState("CASH");
  const [bankId, setBankId] = useState(banks[0]?.id ?? 0);
  const [reference, setReference] = useState("");
  const [tries, setTries] = useState(0); // naik setelah ditolak, supaya nilai dihitung dari keadaan terbaru
  const [quote, setQuote] = useState<{ key: string; data: Quote | null; error: string | null }>({
    key: "",
    data: null,
    error: null,
  });
  const [state, setState] = useState<{ busy: boolean; error: string | null }>({ busy: false, error: null });
  const clientKey = useRef<string | null>(null);

  const textOf = (id: number) => qty[id] ?? "";
  const choices = (r: ReturnRow) => (r.serials ?? []).filter((s) => s.warehouseId === warehouse).map((s) => s.no);
  // gudang yang diganti membuat pilihan dari gudang lain tidak berlaku
  const serialsOf = (r: ReturnRow) => (serials[r.id] ?? []).filter((n) => choices(r).includes(n));
  const used = rows.filter((r) => !skipped(textOf(r.id)));
  const bad = used.find((r) => readQty(textOf(r.id)) === null);
  const problem = bad ? `${bad.code}: jumlah belum benar. Contoh: 1000 atau 1,5` : null;
  const body =
    problem || used.length === 0
      ? ""
      : JSON.stringify({ invoiceId, lines: used.map((r) => ({ sourceLineId: r.id, qty: readQty(textOf(r.id)) })) });
  const key = body && `${tries}:${body}`;

  useEffect(() => {
    if (!key) return;
    const ctrl = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(t.api, {
          method: "POST",
          body: key.slice(key.indexOf(":") + 1),
          headers: { "Content-Type": "application/json" },
          signal: ctrl.signal,
        });
        const data = (await res.json()) as Quote & { message?: string };
        setQuote(res.ok ? { key, data, error: null } : { key, data: null, error: data.message ?? "Gagal menghitung." });
      } catch (e) {
        if ((e as Error).name !== "AbortError") setQuote({ key, data: null, error: "Gagal menghubungi server." });
      }
    }, 250);
    return () => {
      clearTimeout(timer);
      ctrl.abort();
    };
  }, [key, t.api]);
  const fresh = key !== "" && quote.key === key;
  const q = fresh ? quote.data : null;
  const refund = q && Number(q.refund) > 0 ? q.refund : null;

  const change = (patch: Record<number, string>) => {
    setState((s) => (s.error ? { ...s, error: null } : s));
    setQty((old) => ({ ...old, ...patch }));
  };
  const submit = async () => {
    if (state.busy) return;
    const message =
      used.length === 0
        ? "Isi jumlah barang yang diretur."
        : (problem ?? (fresh ? quote.error : null) ?? (q ? null : "Tunggu sampai nilai retur selesai dihitung."));
    if (message) return setState({ busy: false, error: message });
    setState({ busy: true, error: null });
    clientKey.current ??= crypto.randomUUID(); // tetap sama bila tombol ditekan lagi setelah koneksi putus
    try {
      const r = await save({
        invoiceId,
        lines: used.map((x) => ({
          sourceLineId: x.id,
          qty: readQty(textOf(x.id)),
          serials: x.serials ? serialsOf(x) : [],
        })),
        clientKey: clientKey.current,
        warehouseId: warehouse,
        note,
        refund: refund
          ? {
              method,
              amount: refund,
              bankId: method === "TRANSFER" ? bankId : null,
              reference: method === "TRANSFER" ? reference : null,
            }
          : null,
      });
      if (!r.ok) {
        setTries((n) => n + 1);
        return setState({ busy: false, error: r.message });
      }
      sessionStorage.setItem("ipos_success_toast", r.message);
      window.dispatchEvent(new CustomEvent("ipos:success", { detail: r.message }));
      router.push(`${t.path}/${r.id}`);
    } catch {
      setState({
        busy: false,
        error: "Koneksi terputus, hasilnya belum pasti. Tekan Posting retur lagi: retur tidak akan dobel.",
      });
    }
  };
  const error = state.error ?? problem ?? (fresh ? quote.error : null);

  return (
    <div className="flex flex-col gap-5">
      <section className="ipos-card">
        <div className="ipos-card-body flex flex-col gap-4">
          <div className="ipos-form-grid">
            <label className="ipos-field">
              <span>{side === "beli" ? "Barang diambil dari gudang *" : "Barang kembali ke gudang asal"}</span>
              <select
                value={warehouse}
                disabled={side === "jual"}
                onChange={(e) => setWarehouse(Number(e.target.value))}
              >
                {warehouses.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="ipos-field">
              <span>Catatan</span>
              <input value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} />
            </label>
          </div>
          <div className="ipos-table-wrap ipos-table-scroll">
            <table className="ipos-table ipos-buy-table" aria-label="Barang yang diretur">
              <thead>
                <tr>
                  <th>Item</th>
                  <th className="text-right">{t.sold}</th>
                  <th className="text-right">Bisa diretur</th>
                  <th>Jumlah retur</th>
                  <th>Satuan</th>
                  <th className="text-right">Nilai (Rp)</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r, i) => (
                  <tr key={r.id}>
                    <td>
                      <div className="ipos-sales-item">
                        {r.image && (
                          <ItemImage itemId={r.image.itemId} version={r.image.version} name={r.name} size={44} />
                        )}
                        <div>
                          {r.name}
                          <small className="ipos-muted block">{r.code}</small>
                          {r.serials && !skipped(textOf(r.id)) && (
                            <SerialField
                              name={r.name}
                              need={serialNeed(readQty(textOf(r.id)), r.conversion)}
                              value={serialsOf(r)}
                              source={{ kind: "list", options: choices(r) }}
                              onChange={(list) => {
                                setState((s) => (s.error ? { ...s, error: null } : s));
                                setSerials((old) => ({ ...old, [r.id]: list }));
                              }}
                            />
                          )}
                        </div>
                      </div>
                    </td>
                    <td className="num">{angka(r.qty)}</td>
                    <td className="num">{angka(r.left)}</td>
                    <td>
                      <input
                        className="ipos-input ipos-buy-qty"
                        inputMode="decimal"
                        maxLength={14}
                        placeholder="0"
                        autoFocus={i === 0}
                        disabled={Number(r.left) === 0}
                        aria-label={`Jumlah retur baris ${i + 1}`}
                        aria-invalid={bad === r}
                        value={textOf(r.id)}
                        onChange={(e) => change({ [r.id]: e.target.value })}
                      />
                    </td>
                    <td>{r.unit}</td>
                    <td className="num">
                      {skipped(textOf(r.id)) ? 0 : rupiah(q?.lines.find((l) => l.id === r.id)?.goods)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div>
            <button
              type="button"
              className="ipos-btn"
              onClick={() =>
                change(
                  Object.fromEntries(
                    rows.filter((r) => Number(r.left) > 0).map((r) => [r.id, r.left.replace(".", ",")]),
                  ),
                )
              }
            >
              Retur semua
            </button>
          </div>
        </div>
      </section>
      <section className="ipos-card">
        <div className="ipos-card-body ipos-buy-foot">
          <div>
            {refund ? (
              <div className="ipos-form-grid">
                <label className="ipos-field">
                  <span>{t.refund(rupiah(refund))}</span>
                  <select value={method} onChange={(e) => setMethod(e.target.value)}>
                    <option value="CASH">Tunai</option>
                    <option value="TRANSFER" disabled={banks.length === 0}>
                      Transfer bank{banks.length === 0 ? " (belum ada bank)" : ""}
                    </option>
                  </select>
                </label>
                {method === "TRANSFER" && (
                  <>
                    <label className="ipos-field">
                      <span>Bank</span>
                      <select value={bankId} onChange={(e) => setBankId(Number(e.target.value))}>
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
                        value={reference}
                        maxLength={60}
                        autoComplete="off"
                        onChange={(e) => setReference(e.target.value)}
                      />
                    </label>
                  </>
                )}
              </div>
            ) : (
              <p className="ipos-muted">{t.hint}</p>
            )}
            {refund && refundNote && <p className="ipos-muted mt-3">{refundNote}</p>}
          </div>
          <dl className="ipos-buy-total" aria-live="polite">
            <div>
              <dt>Nilai barang</dt>
              <dd>{rupiah(q?.subtotal)}</dd>
            </div>
            <div>
              <dt>Pajak</dt>
              <dd>{rupiah(q?.tax)}</dd>
            </div>
            <div className="ipos-buy-grand">
              <dt>Total retur</dt>
              <dd>{rupiah(q?.total)}</dd>
            </div>
            <div>
              <dt>Memotong {t.debt}</dt>
              <dd>{rupiah(q?.offset)}</dd>
            </div>
            <div>
              <dt>Uang kembali</dt>
              <dd>{rupiah(q?.refund)}</dd>
            </div>
            {Number(q?.pointValue ?? 0) > 0 && (
              <div>
                <dt>Kembali sebagai {q!.pointsBack!.toLocaleString("id-ID")} poin</dt>
                <dd>{rupiah(q!.pointValue)}</dd>
              </div>
            )}
            {(q?.pointsRevoked ?? 0) > 0 && (
              <div>
                <dt>Poin dicabut</dt>
                <dd>{q!.pointsRevoked!.toLocaleString("id-ID")}</dd>
              </div>
            )}
          </dl>
        </div>
      </section>
      {error && (
        <div className="ipos-banner" role="alert">
          <AlertCircle size={17} />
          <span>{error}</span>
        </div>
      )}
      <div className="flex justify-end gap-3">
        <Link href={t.path} className="ipos-btn">
          Batal
        </Link>
        <button type="button" className="ipos-btn ipos-btn-primary" disabled={state.busy} onClick={submit}>
          {state.busy && <LoaderCircle size={16} className="ipos-spin" />} Posting retur
        </button>
      </div>
    </div>
  );
}
