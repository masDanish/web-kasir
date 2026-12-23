"use client";

import { Unless, useLimited } from "@/components/limits";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import { AlertCircle, LoaderCircle, Trash2, UserRound } from "lucide-react";
import { TxImage } from "@/components/view-options";
import { EmptyRow } from "@/components/list-parts";
import type { PosItem, PosUnit } from "@/lib/pos/pos-catalog";
import { isDiscount } from "../../../kasir/cart-store";
import { senView, toSen } from "../../../kasir/money";
import { Picker } from "../../../kasir/picker";
import type { AccountOption } from "@/lib/purchase/account-options";
import { AccountSelect } from "../../../pembelian/editor";
import { readPrice, readQty, rupiah } from "../../../pembelian/input";
import { ItemSearch } from "../../../pembelian/item-search";
import {
  OffsetPicker,
  readCuts,
  RefundFields,
  refundPayload,
  type Bill,
  type Cuts,
  type RefundBy,
} from "../../../pembelian/retur/offsets";
import { saveReturBebas } from "../actions";

type Option = { id: number; name: string };
type TaxMode = "NONE" | "EXCLUDE" | "INCLUDE";
type Row = {
  key: number;
  itemId: number;
  code: string;
  name: string;
  extra?: string; // merek dan keterangan menurut Pengaturan Umum
  imageVersion: number | null;
  units: PosUnit[];
  itemUnitId: number;
  qty: string;
  price: string; // kosong = harga jual sekarang
  discount: string;
};
type Quote = {
  lines: { price: string; discount: string; net: string }[];
  tax: string;
  discount: string;
  total: string;
};

/** Retur jual tanpa faktur atau nota asal: harganya harga jual sekarang, piutang yang dipotong dipilih sendiri. Total dari server. */
export function FreeSalesReturnForm({
  warehouses,
  banks,
  today,
  canPrice: mayPrice,
  tax,
  accounts,
}: {
  warehouses: Option[];
  banks: Option[];
  today: string;
  canPrice: boolean; // hak hargajual.update; server memeriksanya lagi saat disimpan
  tax: { mode: TaxMode; rate: string };
  accounts: { cash: AccountOption[]; other: AccountOption[] }; // pilihan akun pajak, biaya lain, dan kas
}) {
  const uid = useId();
  const router = useRouter();
  const canPrice = !useLimited("harga") && mayPrice;
  const canDiscount = !useLimited("potongan") && mayPrice;
  const accountLocked = useLimited("akun");
  const [customer, setCustomer] = useState<Option | null>(null);
  const [picking, setPicking] = useState(false);
  const [doc, setDoc] = useState({
    warehouseId: warehouses[0].id,
    note: "",
    discount: "",
    taxMode: tax.mode,
    taxRate: tax.rate,
    otherCost: "",
    otherCostSeparate: false, // dibayar terpisah dari kas, tidak ikut total retur
    otherCostFromId: null as number | null,
    otherCostAccountId: null as number | null, // kosong = akun Biaya lain penjualan di Setting Perkiraan
    taxAccountId: null as number | null,
  });
  const [rows, setRows] = useState<Row[]>([]);
  const [bills, setBills] = useState<{ customerId: number; rows: Bill[] } | null>(null);
  const [tries, setTries] = useState(0); // naik setelah ditolak, supaya sisa piutang dibaca ulang
  const [cuts, setCuts] = useState<Cuts>({});
  const [refundBy, setRefundBy] = useState<RefundBy>({ method: "CASH", bankId: banks[0]?.id ?? 0, reference: "" });
  const [quote, setQuote] = useState<{ key: string; data: Quote | null; error: string | null }>({
    key: "",
    data: null,
    error: null,
  });
  const [state, setState] = useState<{ busy: boolean; error: string | null }>({ busy: false, error: null });
  const clientKey = useRef<string | null>(null);
  const nextKey = useRef(0);
  const searchRef = useRef<HTMLInputElement>(null);

  const touch = () => setState((s) => (s.error ? { ...s, error: null } : s));
  const patch = (p: Partial<typeof doc>) => {
    touch();
    setDoc((d) => ({ ...d, ...p }));
  };
  const patchRow = (key: number, p: Partial<Row>) => {
    touch();
    setRows((all) => all.map((r) => (r.key === key ? { ...r, ...p } : r)));
  };
  const choose = (c: Option | null) => {
    touch();
    setCustomer(c);
    setCuts({});
  };
  const add = (item: PosItem) => {
    if (item.useSerial)
      return setState({
        busy: false,
        error: `${item.name} memakai nomor seri. Retur dari faktur atau notanya.`,
      });
    touch();
    const key = nextKey.current++;
    setRows((all) => [
      ...all,
      {
        key,
        itemId: item.itemId,
        code: item.code,
        name: item.name,
        extra: item.extra,
        imageVersion: item.imageVersion,
        units: item.units,
        itemUnitId: item.unitId,
        qty: "1",
        price: "",
        discount: "",
      },
    ]);
  };

  const customerId = customer?.id;
  useEffect(() => {
    if (!customerId) return;
    const ctrl = new AbortController();
    fetch(`/api/penjualan/tagihan?pelanggan=${customerId}`, { signal: ctrl.signal })
      .then(async (res) => {
        const body = (await res.json()) as { rows: Bill[]; message?: string };
        if (res.ok) setBills({ customerId, rows: body.rows });
        else setState({ busy: false, error: body.message ?? "Gagal memuat piutang pelanggan." });
      })
      .catch((e: Error) => {
        if (e.name !== "AbortError") setState({ busy: false, error: "Gagal memuat piutang pelanggan. Pilih lagi." });
      });
    return () => ctrl.abort();
  }, [customerId, tries]);
  const ready = customerId === undefined ? [] : bills?.customerId === customerId ? bills.rows : null;

  const problem = ((): string | null => {
    for (const [i, r] of rows.entries()) {
      if (readQty(r.qty) === null) return `Baris ${i + 1}: jumlah belum benar. Contoh: 1000 atau 1,5`;
      if (readPrice(r.price) === null) return `Baris ${i + 1}: harga belum benar. Contoh: 12500 atau 12.500`;
      if (!isDiscount(r.discount.replace(/\s/g, ""))) return `Baris ${i + 1}: diskon belum benar. Contoh: 10+5`;
    }
    if (!isDiscount(doc.discount.replace(/\s/g, ""))) return "Diskon nota belum benar. Contoh: 10+5";
    if (readPrice(doc.otherCost) === null) return "Biaya lain belum benar. Contoh: 15000";
    if (doc.otherCostSeparate && Number(readPrice(doc.otherCost) || 0) > 0 && doc.otherCostFromId === null)
      return "Pilih akun kas yang membayar biaya lain.";
    if (doc.taxMode !== "NONE" && !/^\d{1,3}([.,]\d{1,2})?$/.test(doc.taxRate.trim()))
      return "Tarif pajak belum benar. Contoh: 11";
    return null;
  })();
  const body =
    problem || rows.length === 0
      ? ""
      : JSON.stringify({
          customerId: customer?.id ?? null,
          date: today,
          lines: rows.map((r) => ({
            itemUnitId: r.itemUnitId,
            qty: readQty(r.qty),
            price: r.price.trim() ? readPrice(r.price) : null,
            discount: r.discount,
          })),
          discount: doc.discount,
          // biaya yang dibayar terpisah tidak ikut total retur
          otherCost: doc.otherCostSeparate ? "0" : readPrice(doc.otherCost) || "0",
          taxMode: doc.taxMode,
          taxRate: doc.taxRate.trim().replace(",", "."),
        });
  useEffect(() => {
    if (!body) return;
    const ctrl = new AbortController();
    const t = setTimeout(async () => {
      try {
        const res = await fetch("/api/penjualan/hitung", {
          method: "POST",
          body,
          headers: { "Content-Type": "application/json" },
          signal: ctrl.signal,
        });
        const data = (await res.json()) as Quote & { message?: string };
        if (res.ok) setQuote({ key: body, data, error: null });
        else setQuote({ key: body, data: null, error: data.message ?? "Gagal menghitung." });
      } catch (e) {
        if ((e as Error).name !== "AbortError") setQuote({ key: body, data: null, error: "Gagal menghubungi server." });
      }
    }, 250);
    return () => {
      clearTimeout(t);
      ctrl.abort();
    };
  }, [body]);
  const fresh = body !== "" && quote.key === body;
  const q = fresh ? quote.data : null;
  const total = q ? (toSen(q.total) ?? 0) : 0;
  const cut = readCuts(ready ?? [], cuts, total, "piutang");
  const refund = Math.max(total - cut.total, 0);
  const error = state.error ?? problem ?? (fresh ? quote.error : null) ?? (q ? cut.error : null);

  const submit = async () => {
    if (state.busy) return;
    const waiting = !q
      ? "Tunggu sampai nilai retur selesai dihitung."
      : !ready
        ? "Tunggu sampai piutang pelanggan selesai dimuat."
        : null;
    const message =
      rows.length === 0 ? "Belum ada barang." : (problem ?? (fresh ? quote.error : null) ?? waiting ?? cut.error);
    if (message) return setState({ busy: false, error: message });
    setState({ busy: true, error: null });
    clientKey.current ??= crypto.randomUUID(); // tetap sama bila tombol ditekan lagi setelah koneksi putus
    try {
      const r = await saveReturBebas({
        ...(JSON.parse(body) as object),
        clientKey: clientKey.current,
        warehouseId: doc.warehouseId,
        note: doc.note,
        otherCost: readPrice(doc.otherCost) || "0",
        accounts: {
          otherCostSeparate: doc.otherCostSeparate,
          otherCostFromId: doc.otherCostSeparate ? doc.otherCostFromId : null,
          otherCostAccountId: doc.otherCostAccountId,
          taxAccountId: doc.taxMode === "NONE" ? null : doc.taxAccountId,
        },
        offsets: cut.payload,
        refund: refundPayload(refund, refundBy),
      });
      if (!r.ok) {
        setTries((n) => n + 1);
        return setState({ busy: false, error: r.message });
      }
      sessionStorage.setItem("ipos_success_toast", r.message);
      window.dispatchEvent(new CustomEvent("ipos:success", { detail: r.message }));
      router.push(`/penjualan/retur/${r.id}`);
    } catch {
      setState({
        busy: false,
        error: "Koneksi terputus, hasilnya belum pasti. Tekan Posting retur lagi: retur tidak akan dobel.",
      });
    }
  };

  return (
    <div className="flex flex-col gap-5">
      <section className="ipos-card">
        <div className="ipos-card-body">
          <div className="ipos-form-grid">
            <div className="ipos-field">
              <span id={`${uid}-pelanggan`}>Pelanggan</span>
              <button
                type="button"
                className="ipos-btn"
                aria-labelledby={`${uid}-pelanggan ${uid}-nama`}
                autoFocus
                onClick={() => setPicking(true)}
              >
                <UserRound size={15} /> <span id={`${uid}-nama`}>{customer?.name ?? "Umum (pilih pelanggan)"}</span>
              </button>
              {customer && (
                <button type="button" className="ipos-link self-start" onClick={() => choose(null)}>
                  Ganti ke pelanggan umum
                </button>
              )}
            </div>
            <label className="ipos-field">
              <span>Barang masuk ke gudang *</span>
              <select value={doc.warehouseId} onChange={(e) => patch({ warehouseId: Number(e.target.value) })}>
                {warehouses.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="ipos-field">
              <span>Catatan</span>
              <input value={doc.note} maxLength={200} onChange={(e) => patch({ note: e.target.value })} />
            </label>
          </div>
        </div>
      </section>

      <section className="ipos-card">
        <div className="ipos-card-body flex flex-col gap-4">
          <ItemSearch<PosItem>
            endpoint={`/api/penjualan/item?gudang=${doc.warehouseId}`}
            inputRef={searchRef}
            onPick={add}
          />
          <p className="ipos-muted">
            {canPrice
              ? "Harga dan diskon yang dikosongkan mengikuti harga jual hari ini. Isi bila barangnya dulu dijual dengan harga lain."
              : "Harga dan diskon mengikuti harga jual hari ini."}{" "}
            Barang masuk lagi ke stok dengan harga pokok dari data item.
          </p>
          <div className="ipos-table-wrap ipos-table-scroll">
            <table className="ipos-table ipos-buy-table" aria-label="Barang yang diretur">
              <thead>
                <tr>
                  <th>Item</th>
                  <th>Jumlah</th>
                  <th>Satuan</th>
                  <th>Harga (Rp)</th>
                  <th>Diskon (%)</th>
                  <th className="text-right">Jumlah Rp</th>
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
                          </div>
                        </div>
                      </td>
                      <td>
                        <input
                          className="ipos-input ipos-buy-qty"
                          inputMode="decimal"
                          maxLength={14}
                          aria-label={`Jumlah baris ${i + 1}`}
                          aria-invalid={readQty(r.qty) === null}
                          value={r.qty}
                          onChange={(e) => patchRow(r.key, { qty: e.target.value })}
                        />
                      </td>
                      <td>
                        <select
                          className="ipos-input ipos-buy-unit"
                          aria-label={`Satuan baris ${i + 1}`}
                          value={r.itemUnitId}
                          onChange={(e) =>
                            patchRow(r.key, { itemUnitId: Number(e.target.value), price: "", discount: "" })
                          }
                        >
                          {r.units.map((u) => (
                            <option key={u.id} value={u.id}>
                              {u.name}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className={canPrice ? undefined : "num"}>
                        {canPrice ? (
                          <input
                            className="ipos-input ipos-buy-price"
                            inputMode="decimal"
                            maxLength={18}
                            placeholder={line ? rupiah(line.price) : "otomatis"}
                            aria-label={`Harga baris ${i + 1}, kosong berarti harga jual sekarang`}
                            aria-invalid={readPrice(r.price) === null}
                            value={r.price}
                            onChange={(e) => patchRow(r.key, { price: e.target.value })}
                          />
                        ) : (
                          rupiah(line?.price)
                        )}
                      </td>
                      <td>
                        {canDiscount ? (
                          <input
                            className="ipos-input ipos-buy-disc"
                            maxLength={40}
                            placeholder={line?.discount || "10+5"}
                            aria-label={`Diskon baris ${i + 1}, kosong berarti otomatis`}
                            value={r.discount}
                            onChange={(e) => patchRow(r.key, { discount: e.target.value })}
                          />
                        ) : (
                          line?.discount || "-"
                        )}
                      </td>
                      <td className="num">{rupiah(line?.net)}</td>
                      <td>
                        <button
                          type="button"
                          className="ipos-icon-btn ipos-icon-danger"
                          aria-label={`Hapus baris ${i + 1}`}
                          title="Hapus baris"
                          onClick={() => {
                            touch();
                            setRows((all) => all.filter((x) => x.key !== r.key));
                          }}
                        >
                          <Trash2 size={14} />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      {customer && (
        <section className="ipos-card">
          <div className="ipos-card-title">Potong piutang {customer.name}</div>
          <div className="ipos-card-body">
            {ready ? (
              <OffsetPicker
                side="piutang"
                bills={ready}
                cuts={cuts}
                limit={total}
                onChange={(c) => {
                  touch();
                  setCuts(c);
                }}
              />
            ) : (
              <p className="ipos-muted">Memuat...</p>
            )}
          </div>
        </section>
      )}

      <section className="ipos-card">
        <div className="ipos-card-body ipos-buy-foot">
          <div className="flex flex-col gap-4">
            <div className="ipos-form-grid">
              {canDiscount && (
                <label className="ipos-field">
                  <span>Diskon nota (%)</span>
                  <input
                    value={doc.discount}
                    maxLength={40}
                    placeholder="10+5"
                    onChange={(e) => patch({ discount: e.target.value })}
                  />
                </label>
              )}
              <label className="ipos-field">
                <span>Pajak</span>
                <select value={doc.taxMode} onChange={(e) => patch({ taxMode: e.target.value as TaxMode })}>
                  <option value="NONE">Tanpa pajak</option>
                  <option value="EXCLUDE">Ditambahkan ke total</option>
                  <option value="INCLUDE">Sudah termasuk dalam harga</option>
                </select>
              </label>
              {doc.taxMode !== "NONE" && (
                <label className="ipos-field">
                  <span>Tarif pajak (%)</span>
                  <input
                    value={doc.taxRate}
                    inputMode="decimal"
                    maxLength={6}
                    onChange={(e) => patch({ taxRate: e.target.value })}
                  />
                </label>
              )}
              {doc.taxMode !== "NONE" && !accountLocked && (
                <AccountSelect
                  label="Akun pajak"
                  empty="Bawaan (Setting Perkiraan)"
                  options={accounts.other}
                  value={doc.taxAccountId}
                  onChange={(taxAccountId) => patch({ taxAccountId })}
                />
              )}
              <label className="ipos-field">
                <span>Biaya lain (Rp)</span>
                <input
                  value={doc.otherCost}
                  inputMode="decimal"
                  maxLength={18}
                  placeholder="0"
                  onChange={(e) => patch({ otherCost: e.target.value })}
                />
              </label>
              <Unless limit="akun">
                <label className="ipos-field">
                  <span>Biaya lain</span>
                  <select
                    value={doc.otherCostSeparate ? "pisah" : "total"}
                    onChange={(e) => patch({ otherCostSeparate: e.target.value === "pisah" })}
                  >
                    <option value="total">Ditambahkan ke total (diganti ke pelanggan)</option>
                    <option value="pisah">Dibayar terpisah (biaya toko)</option>
                  </select>
                </label>
                {doc.otherCostSeparate && (
                  <AccountSelect
                    label="Dibayar dari kas *"
                    empty="Pilih akun kas"
                    options={accounts.cash}
                    value={doc.otherCostFromId}
                    onChange={(otherCostFromId) => patch({ otherCostFromId })}
                  />
                )}
                <AccountSelect
                  label="Akun biaya lain"
                  empty="Bawaan (Setting Perkiraan)"
                  options={accounts.other}
                  value={doc.otherCostAccountId}
                  onChange={(otherCostAccountId) => patch({ otherCostAccountId })}
                />
              </Unless>
            </div>
            {refund > 0 && (
              <RefundFields
                label={`Kembalikan Rp${senView(refund)} ke pelanggan lewat`}
                banks={banks}
                cashAccounts={accounts.cash}
                value={refundBy}
                onChange={setRefundBy}
              />
            )}
          </div>
          <dl className="ipos-buy-total" aria-live="polite">
            {Number(q?.discount ?? 0) > 0 && (
              <div>
                <dt>Diskon nota</dt>
                <dd>-{rupiah(q?.discount)}</dd>
              </div>
            )}
            <div>
              <dt>Pajak</dt>
              <dd>{rupiah(q?.tax)}</dd>
            </div>
            {Number(readPrice(doc.otherCost) || 0) > 0 && (
              <div>
                <dt>{doc.otherCostSeparate ? "Biaya lain dibayar terpisah" : "Biaya lain"}</dt>
                <dd>{rupiah(readPrice(doc.otherCost) ?? "0")}</dd>
              </div>
            )}
            <div className="ipos-buy-grand">
              <dt>Total retur</dt>
              <dd>{rupiah(q?.total)}</dd>
            </div>
            <div>
              <dt>Memotong piutang</dt>
              <dd>{senView(cut.total)}</dd>
            </div>
            <div>
              <dt>Uang kembali</dt>
              <dd>{senView(refund)}</dd>
            </div>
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
        <Link href="/penjualan/retur" className="ipos-btn">
          Batal
        </Link>
        <button type="button" className="ipos-btn ipos-btn-primary" disabled={state.busy} onClick={submit}>
          {state.busy && <LoaderCircle size={16} className="ipos-spin" />} Posting retur
        </button>
      </div>
      {picking && (
        <Picker
          label="Pilih pelanggan"
          kind="pelanggan"
          replacing={rows.length > 0 ? customer : null}
          endpoint="/api/penjualan/pilihan"
          onClose={() => setPicking(false)}
          onPick={(c) => {
            choose({ id: c.id, name: c.name });
            setPicking(false);
            searchRef.current?.focus();
          }}
        />
      )}
    </div>
  );
}
