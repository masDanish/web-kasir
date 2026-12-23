"use client";

import { useDateLocked, useLimited } from "@/components/limits";
import Link from "next/link";
import { EmptyRow } from "@/components/list-parts";
import { useEffect, useId, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { AlertCircle, LoaderCircle, Trash2 } from "lucide-react";
import { TxImage } from "@/components/view-options";
import { SerialField, serialNeed } from "@/components/serial-field";
import type { StockItem, StockQuote, StockUnit } from "@/lib/stock/stock-catalog";
import type { FormType } from "@/lib/stock/stock-doc";
import { AccountOptions, type AccountOption } from "../keuangan/cash-form";
import { editable, readPrice, readQty, rupiah } from "../pembelian/input";
import { ItemSearch } from "../pembelian/item-search";
import { simpanDokumen } from "./actions";
import { KINDS } from "./kinds";

export type StockLine = {
  itemId: number;
  code: string;
  name: string;
  extra?: string; // merek dan keterangan menurut Pengaturan Umum
  imageVersion: number | null;
  units: StockUnit[];
  baseUnit: string;
  itemUnitId: number;
  qty: string;
  cost: string;
  useSerial: boolean;
  serials: string[]; // boleh dilengkapi sebelum diposting
};
export type StockForm = {
  warehouseId: number;
  toWarehouseId: number;
  counterAccountId: number; // 0 = ikut Setting Perkiraan
  date: string;
  note: string;
  lines: StockLine[];
};
type Row = StockLine & { key: number };
export type Target = { id: number; name: string; branch: string; own: boolean };
const angka = (v: string) => Number(v).toLocaleString("id-ID", { maximumFractionDigits: 4 });

/** Formulir item masuk, item keluar, dan transfer. Nilai dan stok selalu berasal dari server. */
export function StockEditor({
  id,
  type,
  initial,
  warehouses,
  targets = [],
  accounts = [],
  today,
}: {
  id: number | null;
  type: FormType;
  initial: StockForm;
  warehouses: { id: number; name: string }[];
  targets?: Target[]; // transfer: gudang tujuan semua cabang
  accounts?: AccountOption[]; // item masuk dan keluar: pilihan akun lawan
  today: string;
}) {
  const uid = useId(); // halaman lain bisa masih tersimpan di dokumen, jadi id harus unik
  const kind = KINDS[type];
  const router = useRouter();
  const [doc, setDoc] = useState(initial);
  const [rows, setRows] = useState<Row[]>(() => initial.lines.map((l, i) => ({ ...l, key: i })));
  const [quote, setQuote] = useState<{ key: string; data: StockQuote | null; error: string | null }>({
    key: "",
    data: null,
    error: null,
  });
  const [state, setState] = useState<{ busy: boolean; error: string | null }>({ busy: false, error: null });
  const [dirty, setDirty] = useState(false);
  const [focusKey, setFocusKey] = useState<number | null>(null);
  const clientKey = useRef<string | null>(null);
  const nextKey = useRef(initial.lines.length);
  const searchRef = useRef<HTMLInputElement>(null);
  const hideStockCost = useLimited("pokokmasuk");
  const hideTransferCost = useLimited("hargatransfer");
  const incoming = type === "ITEM_IN" && !hideStockCost; // kolom harga pokok; tanpa kolom ini server memakai harga master
  const transfer = type === "TRANSFER" && !hideTransferCost;
  const accountLocked = useLimited("akun");
  const dateLocked = useDateLocked(kind.menu);

  const touch = () => {
    setDirty(true);
    setState((x) => (x.error ? { ...x, error: null } : x));
  };
  const patch = (p: Partial<StockForm>) => {
    touch();
    setDoc((d) => ({ ...d, ...p }));
  };
  const patchRow = (key: number, p: Partial<Row>) => {
    touch();
    setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...p } : r)));
  };
  const add = (item: StockItem) => {
    const unit = item.units.find((u) => u.id === item.defaultUnitId) ?? item.units[0];
    const key = nextKey.current++;
    touch();
    setRows((rs) => [
      ...rs,
      {
        key,
        itemId: item.itemId,
        code: item.code,
        name: item.name,
        extra: item.extra,
        imageVersion: item.imageVersion,
        units: item.units,
        baseUnit: item.baseUnit,
        itemUnitId: unit.id,
        qty: "1",
        cost: editable(unit.cost),
        useSerial: item.useSerial,
        serials: [],
      },
    ]);
    setFocusKey(key);
  };
  const remove = (key: number) => {
    touch();
    setRows((rs) => rs.filter((r) => r.key !== key));
    searchRef.current?.focus();
  };

  useEffect(() => {
    if (focusKey === null) return;
    const el = document.getElementById(`${uid}-qty-${focusKey}`) as HTMLInputElement | null;
    el?.focus();
    el?.select();
  }, [focusKey, uid]);
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const problem = ((): string | null => {
    for (const [i, r] of rows.entries()) {
      if (readQty(r.qty) === null) return `Baris ${i + 1}: jumlah belum benar. Contoh: 1000 atau 1,5`;
      if (incoming && readPrice(r.cost) === null)
        return `Baris ${i + 1}: harga pokok belum benar. Contoh: 12500 atau 12.500`;
    }
    return null;
  })();
  const body =
    problem || rows.length === 0
      ? ""
      : JSON.stringify({
          type,
          warehouseId: doc.warehouseId,
          lines: rows.map((r) => ({ itemUnitId: r.itemUnitId, qty: readQty(r.qty), cost: readPrice(r.cost) })),
        });

  useEffect(() => {
    if (!body) return;
    const ctrl = new AbortController();
    const t = setTimeout(async () => {
      try {
        const res = await fetch("/api/persediaan/hitung", {
          method: "POST",
          body,
          headers: { "Content-Type": "application/json" },
          signal: ctrl.signal,
        });
        const data = (await res.json()) as StockQuote & { message?: string };
        setQuote(
          res.ok
            ? { key: body, data, error: null }
            : { key: body, data: null, error: data.message ?? "Gagal menghitung." },
        );
      } catch (e) {
        if ((e as Error).name !== "AbortError") setQuote({ key: body, data: null, error: "Gagal menghubungi server." });
      }
    }, 250);
    return () => {
      clearTimeout(t);
      ctrl.abort();
    };
  }, [body]);
  const fresh = quote.key === body;
  const q = body && fresh ? quote.data : null;
  const choices = targets.filter((t) => t.id !== doc.warehouseId);
  const target = choices.find((t) => t.id === doc.toWarehouseId);

  const submit = async () => {
    if (state.busy) return;
    const bad =
      type === "TRANSFER" && !target ? "Pilih gudang tujuan." : rows.length === 0 ? "Belum ada barang." : problem;
    if (bad) return setState({ busy: false, error: bad });
    setState({ busy: true, error: null });
    clientKey.current ??= crypto.randomUUID(); // kunci tetap sama bila tombol ditekan lagi setelah koneksi putus
    try {
      const sent = JSON.parse(body) as { lines: object[] };
      const r = await simpanDokumen({
        ...sent,
        lines: sent.lines.map((l, i) => ({ ...l, serials: rows[i].serials })),
        id,
        clientKey: clientKey.current,
        toWarehouseId: target?.id,
        counterAccountId: doc.counterAccountId,
        date: doc.date,
        note: doc.note,
      });
      if (!r.ok) return setState({ busy: false, error: r.message });
      setDirty(false);
      sessionStorage.setItem("ipos_success_toast", r.message);
      window.dispatchEvent(new CustomEvent("ipos:success", { detail: r.message }));
      router.push(`${kind.path}/${r.id}`);
    } catch {
      setState({
        busy: false,
        error: "Koneksi terputus, hasilnya belum pasti. Tekan Simpan lagi: dokumen tidak akan dobel.",
      });
    }
  };
  // Enter di isian baris: jumlah, harga pokok (item masuk), lalu kembali ke pencarian
  const next = (e: React.KeyboardEvent, to: string | null) => {
    if (e.key !== "Enter") return;
    e.preventDefault();
    const el = to ? (document.getElementById(to) as HTMLInputElement | null) : searchRef.current;
    el?.focus();
    el?.select();
  };
  const short = q?.lines.flatMap((l, i) => (l.short ? [rows[i].name] : [])) ?? [];
  const error = state.error ?? problem ?? (body && fresh ? quote.error : null);

  return (
    <div className="flex flex-col gap-5">
      <section className="ipos-card">
        <div className="ipos-card-body">
          <div className="ipos-form-grid">
            <label className="ipos-field">
              <span>{type === "TRANSFER" ? "Dari gudang *" : "Gudang *"}</span>
              <select
                value={doc.warehouseId}
                onChange={(e) => {
                  patch({ warehouseId: Number(e.target.value) });
                  if (type !== "ITEM_IN") setRows((rs) => rs.map((r) => ({ ...r, serials: [] }))); // serial milik gudang yang lama
                }}
              >
                {warehouses.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.name}
                  </option>
                ))}
              </select>
            </label>
            {type === "TRANSFER" && (
              <label className="ipos-field">
                <span>Ke gudang *</span>
                <select value={target?.id ?? ""} onChange={(e) => patch({ toWarehouseId: Number(e.target.value) })}>
                  <option value="" disabled>
                    Pilih gudang tujuan
                  </option>
                  {[...new Set(choices.map((t) => t.branch))].map((b) => (
                    <optgroup key={b} label={b}>
                      {choices
                        .filter((t) => t.branch === b)
                        .map((t) => (
                          <option key={t.id} value={t.id}>
                            {t.name}
                          </option>
                        ))}
                    </optgroup>
                  ))}
                </select>
              </label>
            )}
            <label className="ipos-field">
              <span>Tanggal *</span>
              <input
                type="date"
                value={doc.date}
                max={today}
                required
                readOnly={dateLocked}
                onChange={(e) => patch({ date: e.target.value })}
              />
            </label>
            {type !== "TRANSFER" && !accountLocked && (
              <label className="ipos-field">
                <span>Akun lawan</span>
                <select
                  value={doc.counterAccountId}
                  onChange={(e) => patch({ counterAccountId: Number(e.target.value) })}
                >
                  <option value={0}>Ikut Setting Perkiraan</option>
                  <AccountOptions accounts={accounts} />
                </select>
              </label>
            )}
            <label className="ipos-field">
              <span>Keterangan</span>
              <input
                value={doc.note}
                maxLength={200}
                placeholder={type === "ITEM_OUT" ? "Contoh: kemasan rusak" : undefined}
                onChange={(e) => patch({ note: e.target.value })}
              />
            </label>
          </div>
          {target && !target.own && (
            <p className="ipos-muted mt-3">
              Tujuannya cabang lain. Setelah diposting, barang berstatus dalam perjalanan sampai {target.branch}{" "}
              menerimanya.
            </p>
          )}
        </div>
      </section>

      <section className="ipos-card">
        <div className="ipos-card-body flex flex-col gap-4">
          <ItemSearch<StockItem>
            endpoint={`/api/persediaan/item?gudang=${doc.warehouseId}${type === "ITEM_OUT" ? "&rakitan=1" : ""}&jenis=${type}`}
            inputRef={searchRef}
            onPick={add}
          />
          <div className="ipos-table-wrap ipos-table-scroll">
            <table className="ipos-table ipos-buy-table" aria-label="Barang">
              <thead>
                <tr>
                  <th>Item</th>
                  <th className="text-right">Stok di gudang</th>
                  <th>Jumlah</th>
                  <th>Satuan</th>
                  {incoming && (
                    <>
                      <th>Harga pokok (Rp)</th>
                      <th className="text-right">Nilai (Rp)</th>
                    </>
                  )}
                  {transfer && <th className="text-right">Harga pokok (Rp)</th>}
                  <th>
                    <span className="sr-only">Hapus</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.length === 0 && (
                  <EmptyRow span={7}>Belum ada barang. Pindai barcode atau ketik nama di atas.</EmptyRow>
                )}
                {rows.map((r, i) => {
                  const unit = r.units.find((u) => u.id === r.itemUnitId);
                  const line = q?.lines[i];
                  return (
                    <tr key={r.key}>
                      <td>
                        <div className="ipos-sales-item">
                          <TxImage itemId={r.itemId} version={r.imageVersion} name={r.name} size={44} />
                          <div>
                            {r.name}
                            <small className="ipos-muted block">
                              {r.code}
                              {r.extra && ` · ${r.extra}`}
                            </small>
                            {r.useSerial && (
                              <SerialField
                                name={r.name}
                                need={serialNeed(readQty(r.qty), unit?.conversion)}
                                value={r.serials}
                                source={
                                  type === "ITEM_IN"
                                    ? { kind: "type" }
                                    : { kind: "stock", itemId: r.itemId, warehouseId: doc.warehouseId }
                                }
                                onChange={(serials) => patchRow(r.key, { serials })}
                              />
                            )}
                          </div>
                        </div>
                      </td>
                      <td className="num">
                        {line ? (
                          <span className={line.short ? "ipos-danger-text" : undefined}>
                            {angka(line.stock)} {r.baseUnit}
                          </span>
                        ) : (
                          "…"
                        )}
                      </td>
                      <td>
                        <input
                          id={`${uid}-qty-${r.key}`}
                          className="ipos-input ipos-buy-qty"
                          inputMode="decimal"
                          maxLength={14}
                          aria-label={`Jumlah baris ${i + 1}`}
                          aria-invalid={readQty(r.qty) === null || line?.short}
                          value={r.qty}
                          onChange={(e) => patchRow(r.key, { qty: e.target.value })}
                          onKeyDown={(e) => next(e, incoming ? `${uid}-harga-${r.key}` : null)}
                        />
                      </td>
                      <td>
                        <select
                          className="ipos-input ipos-buy-unit"
                          aria-label={`Satuan baris ${i + 1}`}
                          value={r.itemUnitId}
                          onChange={(e) => {
                            const u = r.units.find((x) => x.id === Number(e.target.value))!;
                            patchRow(r.key, { itemUnitId: u.id, cost: editable(u.cost) });
                          }}
                        >
                          {r.units.map((u) => (
                            <option key={u.id} value={u.id}>
                              {u.name}
                            </option>
                          ))}
                        </select>
                        {unit && Number(unit.conversion) !== 1 && (
                          <small className="ipos-muted block">
                            isi {angka(unit.conversion)} {r.baseUnit}
                          </small>
                        )}
                      </td>
                      {incoming && (
                        <>
                          <td>
                            <input
                              id={`${uid}-harga-${r.key}`}
                              className="ipos-input ipos-buy-price"
                              inputMode="decimal"
                              maxLength={18}
                              aria-label={`Harga pokok baris ${i + 1}`}
                              aria-invalid={readPrice(r.cost) === null}
                              value={r.cost}
                              onChange={(e) => patchRow(r.key, { cost: e.target.value })}
                              onKeyDown={(e) => next(e, null)}
                            />
                          </td>
                          <td className="num">{rupiah(line?.value)}</td>
                        </>
                      )}
                      {transfer && (
                        // seperti kolom Harga di transfer iPOS: harga pokok master satuan ini; nilai yang pindah tetap FIFO
                        <td className="num">{rupiah(unit?.cost)}</td>
                      )}
                      <td>
                        <button
                          type="button"
                          className="ipos-icon-btn ipos-icon-danger"
                          aria-label={`Hapus baris ${i + 1}`}
                          title="Hapus baris"
                          onClick={() => remove(r.key)}
                        >
                          <Trash2 size={14} />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              {rows.length > 0 && (
                <tfoot>
                  <tr>
                    <td colSpan={2}>
                      {/* seperti Sub Total jumlah di iPOS: jumlah semua baris dalam satuan masing-masing */}
                      <b>Jumlah barang</b> {rows.length} baris
                    </td>
                    <td className="num">
                      <b>{angka(String(rows.reduce((t, r) => t + Number(readQty(r.qty) ?? 0), 0)))}</b>
                    </td>
                    <td />
                    {incoming && (
                      <>
                        <td>
                          <b>Total nilai</b>
                        </td>
                        <td className="num">
                          <b>{rupiah(q?.total)}</b>
                        </td>
                      </>
                    )}
                    {transfer && <td />}
                    <td />
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
          {short.length > 0 && (
            <p className="ipos-danger-text">
              Stok tidak cukup: {[...new Set(short)].join(", ")}. Draf boleh disimpan, tetapi tidak bisa diposting.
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
      <div className="flex gap-3 justify-end">
        <Link href={id === null ? kind.path : `${kind.path}/${id}`} className="ipos-btn">
          Batal
        </Link>
        <button type="button" className="ipos-btn ipos-btn-primary" disabled={state.busy} onClick={submit}>
          {state.busy && <LoaderCircle size={16} className="ipos-spin" />} Simpan draf
        </button>
      </div>
    </div>
  );
}
