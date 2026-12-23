"use client";

import { Unless, useLimited } from "@/components/limits";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import { AlertCircle, LoaderCircle, Trash2, Truck } from "lucide-react";
import { EmptyRow } from "@/components/list-parts";
import { SerialField, serialNeed } from "@/components/serial-field";
import type { AccountOption } from "@/lib/purchase/account-options";
import type { PurchaseItem, PurchaseUnit } from "@/lib/purchase/purchase-catalog";
import { isDiscount } from "../../../kasir/cart-store";
import { senView, toSen } from "../../../kasir/money";
import { Picker } from "../../../kasir/picker";
import { editable, readPrice, readQty, rupiah } from "../../input";
import { ItemSearch } from "../../item-search";
import { saveReturBebas } from "../actions";
import { OffsetPicker, readCuts, RefundFields, refundPayload, type Bill, type Cuts, type RefundBy } from "../offsets";

type Option = { id: number; name: string };
type Row = {
  key: number;
  itemId: number;
  code: string;
  name: string;
  extra?: string; // merek dan keterangan menurut Pengaturan Umum
  units: PurchaseUnit[];
  itemUnitId: number;
  qty: string;
  price: string;
  discount: string;
  useSerial: boolean;
  serials: string[];
};
type Quote = {
  lines: { net: string }[];
  subtotal: string;
  discount: string;
  tax: string;
  otherCost: string;
  total: string;
  separate: boolean;
};

/** Retur tanpa faktur asal: harga usulannya harga beli terakhir, hutang yang dipotong dipilih sendiri. Total dari server. */
export function FreeReturnForm({
  warehouses,
  banks,
  accounts,
  tax,
  today,
}: {
  warehouses: Option[];
  banks: Option[];
  accounts: { cash: AccountOption[]; other: AccountOption[] };
  tax: { taxMode: string; taxRate: string }; // pajak bawaan pembelian dari Pengaturan Umum
  today: string;
}) {
  const uid = useId();
  const router = useRouter();
  const discountLocked = useLimited("potongan");
  const accountLocked = useLimited("akun");
  const hidePrices = useLimited("pokokbeli"); // tanpa usulan harga
  const [supplier, setSupplier] = useState<Option | null>(null);
  const [picking, setPicking] = useState(false);
  const [doc, setDoc] = useState({
    warehouseId: warehouses[0].id,
    note: "",
    ...tax,
    discount: "",
    otherCost: "",
    // seperti iPOS: biaya lain ditambah ke total (diganti supplier) atau dibayar terpisah dari kas kita
    otherCostSeparate: false,
    otherCostFromId: null as number | null,
    otherCostAccountId: null as number | null, // kosong = akun Biaya lain retur beli di Setting Perkiraan
    taxAccountId: null as number | null,
  });
  const [rows, setRows] = useState<Row[]>([]);
  const [bills, setBills] = useState<{ supplierId: number; rows: Bill[] } | null>(null);
  const [tries, setTries] = useState(0); // naik setelah ditolak, supaya sisa hutang dibaca ulang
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
  const add = (item: PurchaseItem) => {
    const unit = item.units.find((u) => u.id === item.defaultUnitId) ?? item.units[0];
    const key = nextKey.current++;
    touch();
    setRows((all) => [
      ...all,
      {
        key,
        itemId: item.itemId,
        code: item.code,
        name: item.name,
        extra: item.extra,
        units: item.units,
        itemUnitId: unit.id,
        qty: "1",
        price: editable(unit.price),
        discount: "",
        useSerial: item.useSerial,
        serials: [],
      },
    ]);
  };

  const supplierId = supplier?.id;
  useEffect(() => {
    if (!supplierId) return;
    const ctrl = new AbortController();
    fetch(`/api/pembelian/tagihan?supplier=${supplierId}`, { signal: ctrl.signal })
      .then(async (res) => {
        const body = (await res.json()) as { rows: Bill[]; message?: string };
        if (res.ok) setBills({ supplierId, rows: body.rows });
        else setState({ busy: false, error: body.message ?? "Gagal memuat hutang supplier." });
      })
      .catch((e: Error) => {
        if (e.name !== "AbortError") setState({ busy: false, error: "Gagal memuat hutang supplier. Pilih lagi." });
      });
    return () => ctrl.abort();
  }, [supplierId, tries]);
  const ready = supplierId !== undefined && bills?.supplierId === supplierId ? bills.rows : null;

  const problem = ((): string | null => {
    for (const [i, r] of rows.entries()) {
      if (readQty(r.qty) === null) return `Baris ${i + 1}: jumlah belum benar. Contoh: 1000 atau 1,5`;
      if (hidePrices && r.price.trim() === "") return `Baris ${i + 1}: isi harganya.`;
      if (readPrice(r.price) === null) return `Baris ${i + 1}: harga belum benar. Contoh: 12500 atau 12.500`;
      if (!isDiscount(r.discount.replace(/\s/g, ""))) return `Baris ${i + 1}: diskon belum benar. Contoh: 10+5`;
    }
    if (!isDiscount(doc.discount.replace(/\s/g, ""))) return "Diskon nota belum benar. Contoh: 10+5";
    if (readPrice(doc.otherCost) === null) return "Biaya lain belum benar. Contoh: 15000";
    if (doc.taxMode !== "NONE" && !/^\d{1,3}([.,]\d{1,2})?$/.test(doc.taxRate.trim()))
      return "Tarif pajak belum benar. Contoh: 11";
    if (doc.otherCostSeparate && doc.otherCostFromId === null) return "Pilih akun kas yang membayar biaya lain.";
    return null;
  })();
  const body =
    problem || rows.length === 0
      ? ""
      : JSON.stringify({
          lines: rows.map((r) => ({
            itemUnitId: r.itemUnitId,
            qty: readQty(r.qty),
            price: readPrice(r.price),
            discount: r.discount,
          })),
          discount: doc.discount,
          otherCost: readPrice(doc.otherCost),
          taxMode: doc.taxMode,
          taxRate: doc.taxRate.trim().replace(",", "."),
          accounts: {
            otherCostSeparate: doc.otherCostSeparate,
            otherCostFromId: doc.otherCostSeparate ? doc.otherCostFromId : null,
            otherCostAccountId: doc.otherCostAccountId,
            taxAccountId: doc.taxAccountId,
          },
        });
  useEffect(() => {
    if (!body) return;
    const ctrl = new AbortController();
    const t = setTimeout(async () => {
      try {
        const res = await fetch("/api/pembelian/hitung", {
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
  const cut = readCuts(ready ?? [], cuts, total);
  const refund = Math.max(total - cut.total, 0);
  const error = state.error ?? problem ?? (fresh ? quote.error : null) ?? (q ? cut.error : null);

  const submit = async () => {
    if (state.busy) return;
    const waiting = !q
      ? "Tunggu sampai nilai retur selesai dihitung."
      : !ready
        ? "Tunggu sampai hutang supplier selesai dimuat."
        : null;
    const message = !supplier
      ? "Pilih supplier."
      : rows.length === 0
        ? "Belum ada barang."
        : (problem ?? (fresh ? quote.error : null) ?? waiting ?? cut.error);
    if (message || !supplier) return setState({ busy: false, error: message });
    setState({ busy: true, error: null });
    clientKey.current ??= crypto.randomUUID(); // tetap sama bila tombol ditekan lagi setelah koneksi putus
    const pricing = JSON.parse(body) as { lines: object[] };
    try {
      const r = await saveReturBebas({
        ...pricing,
        lines: pricing.lines.map((l, i) => ({ ...l, serials: rows[i].useSerial ? rows[i].serials : [] })),
        clientKey: clientKey.current,
        supplierId: supplier.id,
        warehouseId: doc.warehouseId,
        date: today,
        note: doc.note,
        offsets: cut.payload,
        refund: refundPayload(refund, refundBy),
      });
      if (!r.ok) {
        setTries((n) => n + 1);
        return setState({ busy: false, error: r.message });
      }
      sessionStorage.setItem("ipos_success_toast", r.message);
      window.dispatchEvent(new CustomEvent("ipos:success", { detail: r.message }));
      router.push(`/pembelian/retur/${r.id}`);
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
              <span id={`${uid}-supplier`}>Supplier *</span>
              <button
                type="button"
                className="ipos-btn"
                aria-labelledby={`${uid}-supplier ${uid}-nama`}
                autoFocus
                onClick={() => setPicking(true)}
              >
                <Truck size={15} /> <span id={`${uid}-nama`}>{supplier?.name ?? "Pilih supplier"}</span>
              </button>
            </div>
            <label className="ipos-field">
              <span>Barang diambil dari gudang *</span>
              <select
                value={doc.warehouseId}
                onChange={(e) => {
                  patch({ warehouseId: Number(e.target.value) });
                  // nomor seri dipilih dari gudang lama, jadi tidak berlaku lagi
                  setRows((all) => all.map((r) => ({ ...r, serials: [] })));
                }}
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
              <input value={doc.note} maxLength={200} onChange={(e) => patch({ note: e.target.value })} />
            </label>
          </div>
        </div>
      </section>

      <section className="ipos-card">
        <div className="ipos-card-body flex flex-col gap-4">
          <ItemSearch<PurchaseItem> endpoint="/api/pembelian/item" inputRef={searchRef} onPick={add} />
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
                {rows.map((r, i) => (
                  <tr key={r.key}>
                    <td>
                      {r.name}
                      <small className="ipos-muted block">
                        {r.code}
                        {r.extra && ` · ${r.extra}`}
                      </small>
                      {r.useSerial && (
                        <SerialField
                          name={r.name}
                          need={serialNeed(readQty(r.qty), r.units.find((u) => u.id === r.itemUnitId)?.conversion)}
                          value={r.serials}
                          source={{ kind: "stock", itemId: r.itemId, warehouseId: doc.warehouseId }}
                          onChange={(serials) => patchRow(r.key, { serials })}
                        />
                      )}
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
                        onChange={(e) => {
                          const u = r.units.find((x) => x.id === Number(e.target.value))!;
                          patchRow(r.key, { itemUnitId: u.id, price: editable(u.price) });
                        }}
                      >
                        {r.units.map((u) => (
                          <option key={u.id} value={u.id}>
                            {u.name}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td>
                      <input
                        className="ipos-input ipos-buy-price"
                        inputMode="decimal"
                        maxLength={18}
                        aria-label={`Harga baris ${i + 1}`}
                        aria-invalid={readPrice(r.price) === null}
                        value={r.price}
                        onChange={(e) => patchRow(r.key, { price: e.target.value })}
                      />
                    </td>
                    <td>
                      <input
                        className="ipos-input ipos-buy-disc"
                        readOnly={discountLocked}
                        maxLength={40}
                        placeholder="10+5"
                        aria-label={`Diskon baris ${i + 1}`}
                        value={r.discount}
                        onChange={(e) => patchRow(r.key, { discount: e.target.value })}
                      />
                    </td>
                    <td className="num">{rupiah(q?.lines[i]?.net)}</td>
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
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      {supplier && (
        <section className="ipos-card">
          <div className="ipos-card-title">Potong hutang {supplier.name}</div>
          <div className="ipos-card-body">
            {ready ? (
              <OffsetPicker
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
              <label className="ipos-field">
                <span>Diskon nota (%)</span>
                <input
                  readOnly={discountLocked}
                  value={doc.discount}
                  maxLength={40}
                  placeholder="10+5"
                  onChange={(e) => patch({ discount: e.target.value })}
                />
              </label>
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
                    <option value="total">Ditambahkan ke total (diganti supplier)</option>
                    <option value="pisah">Dibayar terpisah (biaya toko)</option>
                  </select>
                </label>
                {doc.otherCostSeparate && (
                  <AccountPick
                    label="Dibayar dari kas *"
                    empty="Pilih akun kas"
                    options={accounts.cash}
                    value={doc.otherCostFromId}
                    onChange={(otherCostFromId) => patch({ otherCostFromId })}
                  />
                )}
                <AccountPick
                  label="Akun biaya lain"
                  empty="Bawaan (Setting Perkiraan)"
                  options={accounts.other}
                  value={doc.otherCostAccountId}
                  onChange={(otherCostAccountId) => patch({ otherCostAccountId })}
                />
              </Unless>
              <label className="ipos-field">
                <span>Pajak</span>
                <select value={doc.taxMode} onChange={(e) => patch({ taxMode: e.target.value })}>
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
                <AccountPick
                  label="Akun pajak"
                  empty="Bawaan (Setting Perkiraan)"
                  options={accounts.other}
                  value={doc.taxAccountId}
                  onChange={(taxAccountId) => patch({ taxAccountId })}
                />
              )}
            </div>
            {refund > 0 && (
              <RefundFields
                label={`Supplier mengembalikan Rp${senView(refund)} lewat`}
                banks={banks}
                cashAccounts={accounts.cash}
                value={refundBy}
                onChange={setRefundBy}
              />
            )}
          </div>
          <dl className="ipos-buy-total" aria-live="polite">
            <div>
              <dt>Subtotal</dt>
              <dd>{rupiah(q?.subtotal)}</dd>
            </div>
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
            {Number(q?.otherCost ?? 0) > 0 && (
              <div>
                <dt>{q?.separate ? "Biaya lain dibayar terpisah" : "Biaya lain"}</dt>
                <dd>{rupiah(q?.otherCost)}</dd>
              </div>
            )}
            <div className="ipos-buy-grand">
              <dt>Total retur</dt>
              <dd>{rupiah(q?.total)}</dd>
            </div>
            <div>
              <dt>Memotong hutang</dt>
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
        <Link href="/pembelian/retur" className="ipos-btn">
          Batal
        </Link>
        <button type="button" className="ipos-btn ipos-btn-primary" disabled={state.busy} onClick={submit}>
          {state.busy && <LoaderCircle size={16} className="ipos-spin" />} Posting retur
        </button>
      </div>
      {picking && (
        <Picker
          label="Pilih supplier"
          kind="supplier"
          endpoint="/api/pembelian/supplier"
          onClose={() => setPicking(false)}
          onPick={(s) => {
            touch();
            setSupplier({ id: s.id, name: s.name });
            setCuts({});
            setPicking(false);
            searchRef.current?.focus();
          }}
        />
      )}
    </div>
  );
}

/** Pilihan akun kecil; kosong = bawaan. */
function AccountPick({
  label,
  empty,
  options,
  value,
  onChange,
}: {
  label: string;
  empty: string;
  options: AccountOption[];
  value: number | null;
  onChange: (id: number | null) => void;
}) {
  return (
    <label className="ipos-field">
      <span>{label}</span>
      <select value={value ?? ""} onChange={(e) => onChange(e.target.value ? Number(e.target.value) : null)}>
        <option value="">{empty}</option>
        {options.map((a) => (
          <option key={a.id} value={a.id}>
            {a.name}
          </option>
        ))}
      </select>
    </label>
  );
}
