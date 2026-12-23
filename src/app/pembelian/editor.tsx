"use client";

import { useDateLocked, useLimited } from "@/components/limits";
import Link from "next/link";
import { EmptyRow } from "@/components/list-parts";
import { useEffect, useId, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { AlertCircle, BellRing, LoaderCircle, PackagePlus, Trash2, Truck } from "lucide-react";
import type { AccountOption } from "@/lib/purchase/account-options";
import { SerialField, serialNeed } from "@/components/serial-field";
import type { PurchaseItem, PurchaseUnit } from "@/lib/purchase/purchase-catalog";
import { isDiscount } from "../kasir/cart-store";
import { Picker } from "../kasir/picker";
import { editable, readPrice, readQty, rupiah } from "./input";
import { ItemSearch } from "./item-search";
import { LowStockDialog } from "./low-stock-dialog";
import { PriceDialog } from "./price-dialog";

export type EditorLine = {
  itemId: number;
  code: string;
  name: string;
  extra?: string; // merek dan keterangan menurut Pengaturan Umum
  units: PurchaseUnit[];
  itemUnitId: number;
  qty: string;
  price: string;
  discount: string; // persen bertingkat, atau Rp per satuan bila discountRp
  discountRp?: boolean; // potongan Rp per satuan seperti Detail Item di iPOS
  sourceLineId: number | null;
  left?: string;
  useSerial: boolean;
  serials: string[]; // hanya faktur; boleh dilengkapi sebelum diposting
};
export type EditorDoc = {
  supplier: { id: number; name: string } | null;
  warehouseId: number;
  date: string;
  dueDate?: string; // hanya faktur; kosong = menurut lama kredit supplier
  deliveryDate?: string; // hanya pesanan; boleh kosong
  note: string;
  discount: string;
  otherCost: string;
  taxMode: "NONE" | "EXCLUDE" | "INCLUDE";
  taxRate: string;
  accounts?: DocAccountsForm; // hanya faktur: tombol akun kecil di iPOS
  lines: EditorLine[];
};
export type DocAccountsForm = {
  otherCostSeparate: boolean; // biaya lain dibayar terpisah, tidak ditambahkan ke total
  otherCostFromId: number | null; // kas yang membayar biaya terpisah
  otherCostAccountId: number | null; // kosong = biaya masuk harga pokok
  taxAccountId: number | null; // kosong = Setting Perkiraan
};
export type SupplierInfo = { address: string; city: string; phone: string; contact: string; note: string };
export type SaveResult = { ok: true; id: number; message: string } | { ok: false; message: string };
type Row = EditorLine & { key: number };
type Quote = {
  lines: { net: string }[];
  subtotal: string;
  discount: string;
  tax: string;
  otherCost: string;
  total: string;
  separate: boolean;
};

/** Jumlah yang dikosongkan atau 0: barang tidak ikut diterima. Hanya untuk faktur dari pesanan. */
const skipped = (qty: string) => /^0*([.,]0*)?$/.test(qty.trim());

/**
 * Formulir pesanan dan faktur pembelian. Total selalu berasal dari server.
 * order diisi = menerima barang dari pesanan: supplier, barang, dan satuan mengikuti pesanan.
 */
export function PurchaseEditor({
  id,
  order = null,
  basePath,
  initial,
  warehouses,
  today,
  save,
  history = false,
  canPrice = false,
  canNewItem = false,
  accountOptions = null,
}: {
  id: number | null;
  order?: { id: number; number: string } | null;
  basePath: string;
  initial: EditorDoc;
  warehouses: { id: number; name: string }[];
  today: string;
  save: (payload: unknown) => Promise<SaveResult>;
  history?: boolean; // boleh melihat history harga beli
  canPrice?: boolean; // boleh mengubah harga jual (hak ubah item)
  canNewItem?: boolean; // boleh membuat item baru dari formulir (hak tambah item)
  accountOptions?: { cash: AccountOption[]; other: AccountOption[] } | null; // hanya faktur
}) {
  const uid = useId(); // halaman lain bisa masih tersimpan di dokumen, jadi id harus unik
  const router = useRouter();
  const [doc, setDoc] = useState(initial);
  const dateLocked = useDateLocked(initial.dueDate === undefined ? "pesananbeli" : "pembelian");
  const discountLocked = useLimited("potongan");
  const accountLocked = useLimited("akun");
  const hidePrices = useLimited(initial.dueDate === undefined ? "pokokpesanan" : "pokokbeli"); // tanpa usulan harga
  const sellLocked = useLimited("jualbeli");
  const [rows, setRows] = useState<Row[]>(() => initial.lines.map((l, i) => ({ ...l, key: i })));
  const [picking, setPicking] = useState(false);
  const [filling, setFilling] = useState(false); // dialog stok minimum
  const [pricingItem, setPricingItem] = useState<{ id: number; name: string } | null>(null);
  const [quote, setQuote] = useState<{ key: string; data: Quote | null; error: string | null }>({
    key: "",
    data: null,
    error: null,
  });
  const [state, setState] = useState<{ busy: boolean; error: string | null }>({ busy: false, error: null });
  const [dirty, setDirty] = useState(false);
  const [supplierInfo, setSupplierInfo] = useState<{ id: number; info: SupplierInfo | null } | null>(null);
  const clientKey = useRef<string | null>(null);
  const invoice = initial.dueDate !== undefined;
  const nextKey = useRef(initial.lines.length);
  const searchRef = useRef<HTMLInputElement>(null);
  const [focusKey, setFocusKey] = useState<number | null>(null);

  // isian berubah: pesan kesalahan lama tidak berlaku lagi
  const touch = () => {
    setDirty(true);
    setState((x) => (x.error ? { ...x, error: null } : x));
  };
  const patch = (p: Partial<EditorDoc>) => {
    touch();
    setDoc((d) => ({ ...d, ...p }));
  };
  const accounts = doc.accounts;
  const patchAccounts = (p: Partial<DocAccountsForm>) => accounts && patch({ accounts: { ...accounts, ...p } });
  // jatuh tempo otomatis dihitung lagi bila supplier atau tanggal berubah; yang diketik sendiri tetap
  const resetDue = (): Partial<EditorDoc> => (doc.dueDate && doc.dueDate === initial.dueDate ? { dueDate: "" } : {});
  const patchRow = (key: number, p: Partial<Row>) => {
    touch();
    setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...p } : r)));
  };
  const rowOf = (item: PurchaseItem, qty: string): Row => {
    const unit = item.units.find((u) => u.id === item.defaultUnitId) ?? item.units[0];
    return {
      key: nextKey.current++,
      itemId: item.itemId,
      code: item.code,
      name: item.name,
      units: item.units,
      itemUnitId: unit.id,
      qty,
      price: editable(unit.price),
      discount: "",
      discountRp: false,
      sourceLineId: null,
      useSerial: item.useSerial,
      serials: [],
    };
  };
  const add = (item: PurchaseItem) => {
    const row = rowOf(item, "1");
    touch();
    setRows((rs) => [...rs, row]);
    setFocusKey(row.key);
  };
  const fill = (list: { item: PurchaseItem; qty: string }[]) => {
    const more = list.map((x) => rowOf(x.item, String(Number(x.qty)).replace(".", ",")));
    touch();
    setRows((rs) => [...rs, ...more]);
    setFilling(false);
  };
  const remove = (key: number) => {
    touch();
    setRows((rs) => rs.filter((r) => r.key !== key));
    searchRef.current?.focus();
  };

  // baris baru langsung difokuskan ke jumlahnya
  useEffect(() => {
    if (focusKey === null) return;
    const el = document.getElementById(`${uid}-qty-${focusKey}`) as HTMLInputElement | null;
    el?.focus();
    el?.select();
  }, [focusKey, uid]);

  // jangan sampai pesanan panjang hilang karena tab tertutup
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  // keterangan supplier seperti panel di iPOS: alamat, kota, telepon, kontak
  const supplierId = doc.supplier?.id ?? null;
  useEffect(() => {
    if (supplierId === null) return;
    const ctrl = new AbortController();
    fetch(`/api/pembelian/supplier?id=${supplierId}`, { signal: ctrl.signal })
      .then((r) => (r.ok ? (r.json() as Promise<{ info: SupplierInfo | null }>) : { info: null }))
      .then((b) => setSupplierInfo({ id: supplierId, info: b.info }))
      .catch(() => {});
    return () => ctrl.abort();
  }, [supplierId]);
  const info = supplierInfo && supplierInfo.id === supplierId ? supplierInfo.info : null;

  const used = order ? rows.filter((r) => !skipped(r.qty)) : rows;
  const problem = ((): string | null => {
    for (const [i, r] of rows.entries()) {
      if (!used.includes(r)) continue;
      if (readQty(r.qty) === null) return `Baris ${i + 1}: jumlah belum benar. Contoh: 1000 atau 1,5`;
      if (hidePrices && r.price.trim() === "") return `Baris ${i + 1}: isi harga belinya.`;
      if (readPrice(r.price) === null) return `Baris ${i + 1}: harga belum benar. Contoh: 12500 atau 12.500`;
      if (r.discountRp) {
        if (r.discount.trim() !== "" && readPrice(r.discount) === null)
          return `Baris ${i + 1}: potongan Rp belum benar. Contoh: 500`;
      } else if (!isDiscount(r.discount.replace(/\s/g, ""))) return `Baris ${i + 1}: diskon belum benar. Contoh: 10+5`;
    }
    if (!isDiscount(doc.discount.replace(/\s/g, ""))) return "Diskon nota belum benar. Contoh: 10+5";
    if (readPrice(doc.otherCost) === null) return "Biaya lain belum benar. Contoh: 15000";
    if (doc.taxMode !== "NONE" && !/^\d{1,3}([.,]\d{1,2})?$/.test(doc.taxRate.trim()))
      return "Tarif pajak belum benar. Contoh: 11";
    if (accounts?.otherCostSeparate && accounts.otherCostFromId === null)
      return "Pilih akun kas yang membayar biaya lain.";
    return null;
  })();
  const pricing =
    problem || used.length === 0
      ? ""
      : JSON.stringify({
          lines: used.map((r) => ({
            itemUnitId: r.itemUnitId,
            qty: readQty(r.qty),
            price: readPrice(r.price),
            ...(r.discountRp
              ? { discount: "", discountPerUnit: r.discount.trim() === "" ? null : readPrice(r.discount) }
              : { discount: r.discount, discountPerUnit: null }),
            sourceLineId: r.sourceLineId,
          })),
          discount: doc.discount,
          otherCost: readPrice(doc.otherCost),
          taxMode: doc.taxMode,
          taxRate: doc.taxRate.trim().replace(",", "."),
          ...(accounts && {
            accounts: { ...accounts, otherCostFromId: accounts.otherCostSeparate ? accounts.otherCostFromId : null },
          }),
        });

  useEffect(() => {
    if (!pricing) return;
    const ctrl = new AbortController();
    const t = setTimeout(async () => {
      try {
        const res = await fetch("/api/pembelian/hitung", {
          method: "POST",
          body: pricing,
          headers: { "Content-Type": "application/json" },
          signal: ctrl.signal,
        });
        const body = (await res.json()) as Quote & { message?: string };
        setQuote(
          res.ok
            ? { key: pricing, data: body, error: null }
            : { key: pricing, data: null, error: body.message ?? "Gagal menghitung." },
        );
      } catch (e) {
        if ((e as Error).name !== "AbortError")
          setQuote({ key: pricing, data: null, error: "Gagal menghubungi server." });
      }
    }, 250);
    return () => {
      clearTimeout(t);
      ctrl.abort();
    };
  }, [pricing]);
  const fresh = quote.key === pricing;
  const q = pricing && fresh ? quote.data : null;

  const submit = async () => {
    if (state.busy) return;
    const bad = !doc.supplier
      ? "Pilih supplier."
      : used.length === 0
        ? order
          ? "Isi jumlah barang yang diterima."
          : "Belum ada barang."
        : problem;
    if (bad) return setState({ busy: false, error: bad });
    setState({ busy: true, error: null });
    clientKey.current ??= crypto.randomUUID(); // kunci tetap sama bila tombol ditekan lagi setelah koneksi putus
    try {
      const body = JSON.parse(pricing) as { lines: object[] };
      const r = await save({
        ...body,
        // pesanan belum memegang barangnya, jadi nomor serinya baru diisi di faktur
        lines: body.lines.map((l, i) => ({ ...l, serials: invoice && used[i].useSerial ? used[i].serials : [] })),
        id,
        clientKey: clientKey.current,
        supplierId: doc.supplier!.id,
        warehouseId: doc.warehouseId,
        date: doc.date,
        note: doc.note,
        orderId: order?.id ?? null,
        dueDate: doc.dueDate || null,
        deliveryDate: doc.deliveryDate || null,
      });
      if (!r.ok) return setState({ busy: false, error: r.message });
      setDirty(false);
      sessionStorage.setItem("ipos_success_toast", r.message);
      window.dispatchEvent(new CustomEvent("ipos:success", { detail: r.message }));
      router.push(`${basePath}/${r.id}`);
    } catch {
      setState({
        busy: false,
        error: "Koneksi terputus, hasilnya belum pasti. Tekan Simpan lagi: dokumen tidak akan dobel.",
      });
    }
  };
  // Enter di isian baris: jumlah, harga, diskon, lalu kembali ke pencarian
  const next = (e: React.KeyboardEvent, target: string | null) => {
    if (e.key !== "Enter") return;
    e.preventDefault();
    const el = target ? (document.getElementById(target) as HTMLInputElement | null) : searchRef.current;
    el?.focus();
    el?.select();
  };
  const error = state.error ?? problem ?? (pricing && fresh ? quote.error : null);
  // jumlah semua baris dalam satuan masing-masing, seperti Sub Total jumlah di iPOS
  const totalQty = used.reduce((t, r) => t + Number(readQty(r.qty) ?? 0), 0);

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
                disabled={order !== null}
                aria-labelledby={`${uid}-supplier ${uid}-nama`}
                onClick={() => setPicking(true)}
                autoFocus={!doc.supplier}
              >
                <Truck size={15} />{" "}
                <span id={`${uid}-nama`} data-supplier>
                  {doc.supplier?.name ?? "Pilih supplier"}
                </span>
              </button>
              {info && (
                <small className="ipos-muted" data-supplier-info>
                  {[
                    info.address,
                    info.city,
                    info.phone && `Telp ${info.phone}`,
                    info.contact && `Kontak ${info.contact}`,
                    info.note,
                  ]
                    .filter(Boolean)
                    .join(" | ") || "Tanpa keterangan"}
                </small>
              )}
            </div>
            <label className="ipos-field">
              <span>Tanggal *</span>
              <input
                type="date"
                value={doc.date}
                max={today}
                required
                readOnly={dateLocked}
                onChange={(e) => patch({ date: e.target.value, ...resetDue() })}
              />
            </label>
            <label className="ipos-field">
              <span>Gudang *</span>
              <select value={doc.warehouseId} onChange={(e) => patch({ warehouseId: Number(e.target.value) })}>
                {warehouses.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.name}
                  </option>
                ))}
              </select>
            </label>
            {doc.dueDate !== undefined && (
              <label className="ipos-field">
                <span>Jatuh tempo (kosong = menurut lama kredit supplier)</span>
                <input
                  type="date"
                  value={doc.dueDate}
                  min={doc.date}
                  onChange={(e) => patch({ dueDate: e.target.value })}
                />
              </label>
            )}
            {doc.deliveryDate !== undefined && (
              <label className="ipos-field">
                <span>Tanggal kirim (boleh kosong)</span>
                <input
                  type="date"
                  value={doc.deliveryDate}
                  min={doc.date}
                  onChange={(e) => patch({ deliveryDate: e.target.value })}
                />
              </label>
            )}
            <label className="ipos-field">
              <span>Catatan</span>
              <input value={doc.note} maxLength={200} onChange={(e) => patch({ note: e.target.value })} />
            </label>
          </div>
        </div>
      </section>

      <section className="ipos-card">
        <div className="ipos-card-body flex flex-col gap-4">
          {order ? (
            <p>
              Menerima barang dari pesanan <b>{order.number}</b>. Ubah jumlah sesuai barang yang datang; isi 0 bila
              barang belum datang.
            </p>
          ) : (
            <>
              <ItemSearch<PurchaseItem>
                endpoint={`/api/pembelian/item${invoice ? "" : "?untuk=pesanan"}`}
                inputRef={searchRef}
                onPick={add}
              />
              {(!invoice || canNewItem) && (
                <div className="flex flex-wrap gap-2">
                  {!invoice && (
                    <button type="button" className="ipos-btn" onClick={() => setFilling(true)}>
                      <BellRing size={14} /> Isi dari stok minimum
                    </button>
                  )}
                  {canNewItem && (
                    // tab baru, supaya isian faktur ini tidak hilang; item baru langsung bisa dicari
                    <a href="/item/baru" target="_blank" rel="noreferrer" className="ipos-btn">
                      <PackagePlus size={14} /> Item baru
                    </a>
                  )}
                </div>
              )}
            </>
          )}
          <div className="ipos-table-wrap ipos-table-scroll">
            <table className="ipos-table ipos-buy-table" aria-label="Barang">
              <thead>
                <tr>
                  <th>Item</th>
                  {order && <th className="text-right">Sisa pesanan</th>}
                  <th>Jumlah</th>
                  <th>Satuan</th>
                  <th>Harga (Rp)</th>
                  <th>Diskon</th>
                  <th className="text-right">Jumlah Rp</th>
                  {!order && (
                    <th>
                      <span className="sr-only">Hapus</span>
                    </th>
                  )}
                </tr>
              </thead>
              <tbody>
                {rows.length === 0 && (
                  <EmptyRow span={7}>Belum ada barang. Pindai barcode atau ketik nama di atas.</EmptyRow>
                )}
                {rows.map((r, i) => {
                  const unit = r.units.find((u) => u.id === r.itemUnitId);
                  return (
                    <tr key={r.key}>
                      <td>
                        {r.name}
                        <small className="ipos-muted block">
                          {r.code}
                          {r.extra && ` · ${r.extra}`}
                          {history && (
                            <>
                              {" "}
                              ·{" "}
                              <a
                                href={`/pembelian/harga?${new URLSearchParams({ item: r.code, ...(doc.supplier && { supplier: doc.supplier.name }) })}`}
                                target="_blank"
                                rel="noreferrer"
                                tabIndex={-1}
                                className="ipos-link"
                              >
                                History harga
                              </a>
                            </>
                          )}
                          {invoice && canPrice && !sellLocked && (
                            <>
                              {" "}
                              ·{" "}
                              <button
                                type="button"
                                tabIndex={-1}
                                className="ipos-link"
                                onClick={() => setPricingItem({ id: r.itemId, name: r.name })}
                              >
                                Ubah harga jual
                              </button>
                            </>
                          )}
                        </small>
                        {invoice && r.useSerial && used.includes(r) && (
                          <SerialField
                            name={r.name}
                            need={serialNeed(readQty(r.qty), unit?.conversion)}
                            value={r.serials}
                            source={{ kind: "type" }}
                            onChange={(serials) => patchRow(r.key, { serials })}
                          />
                        )}
                      </td>
                      {order && (
                        <td className="num">{Number(r.left).toLocaleString("id-ID", { maximumFractionDigits: 4 })}</td>
                      )}
                      <td>
                        <input
                          id={`${uid}-qty-${r.key}`}
                          className="ipos-input ipos-buy-qty"
                          inputMode="decimal"
                          maxLength={14}
                          aria-label={`Jumlah baris ${i + 1}`}
                          aria-invalid={readQty(r.qty) === null && used.includes(r)}
                          value={r.qty}
                          onChange={(e) => patchRow(r.key, { qty: e.target.value })}
                          onKeyDown={(e) => next(e, `${uid}-harga-${r.key}`)}
                        />
                      </td>
                      <td>
                        <select
                          className="ipos-input ipos-buy-unit"
                          aria-label={`Satuan baris ${i + 1}`}
                          value={r.itemUnitId}
                          disabled={order !== null}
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
                        {unit && Number(unit.conversion) !== 1 && (
                          <small className="ipos-muted block">
                            isi {Number(unit.conversion).toLocaleString("id-ID")}
                          </small>
                        )}
                      </td>
                      <td>
                        <input
                          id={`${uid}-harga-${r.key}`}
                          className="ipos-input ipos-buy-price"
                          inputMode="decimal"
                          maxLength={18}
                          aria-label={`Harga baris ${i + 1}`}
                          aria-invalid={readPrice(r.price) === null}
                          value={r.price}
                          onChange={(e) => patchRow(r.key, { price: e.target.value })}
                          onKeyDown={(e) => next(e, `${uid}-diskon-${r.key}`)}
                        />
                      </td>
                      <td>
                        <div className="flex gap-1">
                          <select
                            className="ipos-input"
                            aria-label={`Jenis diskon baris ${i + 1}`}
                            disabled={discountLocked}
                            value={r.discountRp ? "rp" : "persen"}
                            onChange={(e) => patchRow(r.key, { discountRp: e.target.value === "rp", discount: "" })}
                          >
                            <option value="persen">%</option>
                            <option value="rp">Rp/sat</option>
                          </select>
                          <input
                            id={`${uid}-diskon-${r.key}`}
                            className="ipos-input ipos-buy-disc"
                            maxLength={40}
                            inputMode={r.discountRp ? "decimal" : undefined}
                            placeholder={r.discountRp ? "500" : "10+5"}
                            aria-label={`Diskon baris ${i + 1}`}
                            readOnly={discountLocked}
                            value={r.discount}
                            onChange={(e) => patchRow(r.key, { discount: e.target.value })}
                            onKeyDown={(e) => next(e, null)}
                          />
                        </div>
                      </td>
                      <td className="num">{used.includes(r) ? rupiah(q?.lines[used.indexOf(r)]?.net) : 0}</td>
                      {!order && (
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
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      <section className="ipos-card">
        <div className="ipos-card-body ipos-buy-foot">
          <div className="ipos-form-grid">
            <label className="ipos-field">
              <span>Diskon nota (%)</span>
              <input
                value={doc.discount}
                readOnly={discountLocked}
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
            <label className="ipos-field">
              <span>Pajak</span>
              <select value={doc.taxMode} onChange={(e) => patch({ taxMode: e.target.value as EditorDoc["taxMode"] })}>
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
            {accounts && accountOptions && !accountLocked && (
              <>
                {doc.taxMode !== "NONE" && (
                  <AccountSelect
                    label="Akun pajak"
                    empty="Bawaan (Setting Perkiraan)"
                    options={accountOptions.other}
                    value={accounts.taxAccountId}
                    onChange={(taxAccountId) => patchAccounts({ taxAccountId })}
                  />
                )}
                <label className="ipos-field">
                  <span>Biaya lain</span>
                  <select
                    value={accounts.otherCostSeparate ? "pisah" : "total"}
                    onChange={(e) => patchAccounts({ otherCostSeparate: e.target.value === "pisah" })}
                  >
                    <option value="total">Ditambahkan ke total (ikut hutang)</option>
                    <option value="pisah">Dibayar terpisah (tidak ikut total)</option>
                  </select>
                </label>
                {accounts.otherCostSeparate && (
                  <AccountSelect
                    label="Dibayar dari kas *"
                    empty="Pilih akun kas"
                    options={accountOptions.cash}
                    value={accounts.otherCostFromId}
                    onChange={(otherCostFromId) => patchAccounts({ otherCostFromId })}
                  />
                )}
                <AccountSelect
                  label="Akun biaya lain"
                  empty="Masuk harga pokok barang"
                  options={accountOptions.other}
                  value={accounts.otherCostAccountId}
                  onChange={(otherCostAccountId) => patchAccounts({ otherCostAccountId })}
                />
              </>
            )}
          </div>
          <dl className="ipos-buy-total" aria-live="polite">
            <div>
              <dt>Jumlah barang</dt>
              <dd>
                {used.length} baris, {totalQty.toLocaleString("id-ID", { maximumFractionDigits: 4 })}
              </dd>
            </div>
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
            {doc.taxMode !== "NONE" && (
              <div>
                <dt>{doc.taxMode === "INCLUDE" ? "Termasuk pajak" : "Pajak"}</dt>
                <dd>{rupiah(q?.tax)}</dd>
              </div>
            )}
            {!q?.separate && (
              <div>
                <dt>Biaya lain</dt>
                <dd>{rupiah(q?.otherCost)}</dd>
              </div>
            )}
            <div className="ipos-buy-grand">
              <dt>Total</dt>
              <dd>{rupiah(q?.total)}</dd>
            </div>
            {q?.separate && (
              <div>
                <dt>Biaya lain dibayar terpisah</dt>
                <dd>{rupiah(q.otherCost)}</dd>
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
      <div className="flex gap-3 justify-end">
        <Link
          href={id === null ? (order ? `/pembelian/pesanan/${order.id}` : basePath) : `${basePath}/${id}`}
          className="ipos-btn"
        >
          Batal
        </Link>
        <button type="button" className="ipos-btn ipos-btn-primary" disabled={state.busy} onClick={submit}>
          {state.busy && <LoaderCircle size={16} className="ipos-spin" />} Simpan draf
        </button>
      </div>

      {filling && (
        <LowStockDialog
          warehouseId={doc.warehouseId}
          supplier={doc.supplier}
          taken={rows.map((r) => r.itemId)}
          onPick={fill}
          onClose={() => setFilling(false)}
        />
      )}
      {pricingItem && <PriceDialog item={pricingItem} onClose={() => setPricingItem(null)} />}
      {picking && (
        <Picker
          label="Pilih supplier"
          kind="supplier"
          endpoint="/api/pembelian/supplier"
          onClose={() => setPicking(false)}
          onPick={(s) => {
            patch({ supplier: { id: s.id, name: s.name }, ...resetDue() });
            setPicking(false);
            searchRef.current?.focus();
          }}
        />
      )}
    </div>
  );
}

/** Pilihan akun kecil di kaki formulir; kosong = bawaan. Dipakai juga formulir penjualan. */
export function AccountSelect({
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
