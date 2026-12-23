"use client";

import { useDateLocked, useLimited } from "@/components/limits";
import Link from "next/link";
import { EmptyRow } from "@/components/list-parts";
import { useEffect, useId, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { AlertCircle, AlertTriangle, LoaderCircle, PackagePlus, Plus, Trash2, UserRound, X } from "lucide-react";
import { TxImage } from "@/components/view-options";
import { SerialField, serialNeed } from "@/components/serial-field";
import type { PosItem, PosUnit } from "@/lib/pos/pos-catalog";
import type { AccountOption } from "@/lib/purchase/account-options";
import type { SalesAccounts } from "@/lib/sales/sales";
import { COMMISSION_ERROR, CommissionInput, commissionsOf, type SalesPick } from "../kasir/commission-input";
import { addQty, isDiscount, MAX_SALES } from "../kasir/cart-store";
import { Picker } from "../kasir/picker";
import { AccountSelect, type SaveResult } from "../pembelian/editor";
import { readPrice, readQty, rupiah } from "../pembelian/input";
import { ItemSearch } from "../pembelian/item-search";
import { CustomerPanel, PriceLevels, useCustomerInfo } from "./editor-parts";

/** price dan discount kosong = otomatis dari master harga, grup pelanggan, dan promo. */
export type SalesEditorLine = {
  itemId: number;
  code: string;
  name: string;
  extra?: string; // merek dan keterangan menurut Pengaturan Umum
  imageVersion: number | null;
  units: PosUnit[];
  itemUnitId: number;
  qty: string;
  price: string;
  discount: string;
  discountRp: boolean; // discount berisi potongan Rp per satuan, bukan persen
  sourceLineId: number | null;
  left?: string;
  useSerial: boolean;
  serials: string[]; // hanya faktur; boleh dilengkapi sebelum diposting
};
type Party = { id: number; name: string };
export type SalesEditorDoc = {
  customer: Party | null;
  sales: SalesPick[]; // urutan = posisi 1 sampai 4
  warehouseId: number;
  date: string;
  dueDate?: string; // hanya faktur; kosong = menurut lama kredit pelanggan
  deliveryDate?: string; // hanya pesanan; boleh kosong
  note: string;
  discount: string;
  otherCost: string;
  storeCost?: string; // hanya faktur: ditanggung toko, tidak masuk total
  taxMode: "NONE" | "EXCLUDE" | "INCLUDE";
  taxRate: string;
  accounts?: SalesAccounts; // hanya faktur; kosong = Setting Perkiraan
  lines: SalesEditorLine[];
};
type Row = SalesEditorLine & { key: number };
type Quote = {
  lines: { price: string; discount: string; nominal: boolean; source: string | null; net: string }[];
  subtotal: string;
  discount: string;
  discountText: string | null;
  tax: string;
  otherCost: string;
  rounding: string;
  total: string;
  warnings: string[];
};

const SOURCE: Record<string, string> = {
  PROMO: "promo",
  GROUP_ITEM: "grup pelanggan",
  GROUP: "grup pelanggan",
  ITEM: "item",
};
/** Jumlah yang dikosongkan atau 0: barang tidak ikut dikirim. Hanya untuk faktur dari pesanan. */
const skipped = (qty: string) => /^0*([.,]0*)?$/.test(qty.trim());
const clean = (v: string) => v.replace(/\s/g, "");

/**
 * Formulir pesanan dan faktur penjualan. Harga, diskon otomatis, dan total selalu berasal dari server.
 * order diisi = mengirim barang dari pesanan: pelanggan, barang, satuan, dan harga mengikuti pesanan.
 */
export function SalesEditor({
  id,
  invoice = false,
  order = null,
  basePath,
  initial,
  warehouses,
  today,
  canPrice: mayPrice,
  save,
  history = false,
  buyHistory = false,
  canNewItem = false,
  accountOptions = null,
  salesFromCustomer = false,
}: {
  id: number | null;
  invoice?: boolean; // faktur: pelanggan boleh kosong (umum) dan stok diperiksa
  order?: { id: number; number: string } | null;
  basePath: string;
  initial: SalesEditorDoc;
  warehouses: { id: number; name: string }[];
  today: string;
  canPrice: boolean; // hak hargajual.update; server memeriksanya lagi saat disimpan
  save: (payload: unknown) => Promise<SaveResult>;
  history?: boolean; // boleh melihat history harga jual
  buyHistory?: boolean; // boleh melihat history harga beli
  canNewItem?: boolean; // hak item.create: tombol Item baru
  accountOptions?: { cash: AccountOption[]; other: AccountOption[] } | null; // hanya faktur
  salesFromCustomer?: boolean; // Pengaturan Umum: memilih pelanggan langsung mengisi salesnya
}) {
  const uid = useId(); // halaman lain bisa masih tersimpan di dokumen, jadi id harus unik
  const router = useRouter();
  const [doc, setDoc] = useState(initial);
  const canPrice = !useLimited("harga") && mayPrice;
  const canDiscount = !useLimited("potongan") && mayPrice;
  const accountLocked = useLimited("akun");
  const hidePrices = useLimited("jualcari");
  const dateLocked = useDateLocked(invoice ? "penjualan" : "pesananjual");
  const [rows, setRows] = useState<Row[]>(() => initial.lines.map((l, i) => ({ ...l, key: i })));
  const [picking, setPicking] = useState<"pelanggan" | "sales" | null>(null);
  const [quote, setQuote] = useState<{ key: string; data: Quote | null; error: string | null }>({
    key: "",
    data: null,
    error: null,
  });
  const [state, setState] = useState<{ busy: boolean; error: string | null }>({ busy: false, error: null });
  const [dirty, setDirty] = useState(false);
  const clientKey = useRef<string | null>(null);
  const nextKey = useRef(initial.lines.length);
  const searchRef = useRef<HTMLInputElement>(null);
  const [focus, setFocus] = useState<{ key: number } | null>(null); // objek baru tiap kali, supaya baris yang sama bisa difokuskan lagi

  // isian berubah: pesan kesalahan lama tidak berlaku lagi
  const touch = () => {
    setDirty(true);
    setState((x) => (x.error ? { ...x, error: null } : x));
  };
  const patch = (p: Partial<SalesEditorDoc>) => {
    touch();
    setDoc((d) => ({ ...d, ...p }));
  };
  // jatuh tempo otomatis dihitung lagi bila pelanggan atau tanggal berubah; yang diketik sendiri tetap
  const resetDue = (): Partial<SalesEditorDoc> =>
    doc.dueDate && doc.dueDate === initial.dueDate ? { dueDate: "" } : {};
  const accounts = invoice && accountOptions ? (doc.accounts ?? null) : null;
  const patchAccounts = (p: Partial<SalesAccounts>) => accounts && patch({ accounts: { ...accounts, ...p } });
  const customerInfo = useCustomerInfo(doc.customer?.id ?? null);
  const patchRow = (key: number, p: Partial<Row>) => {
    touch();
    setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...p } : r)));
  };
  const add = (item: PosItem) => {
    touch();
    // digabung ke baris yang sama agar harga per jumlah ikut berlaku; baris dengan harga khusus dibiarkan terpisah
    const same = rows.find((r) => r.itemUnitId === item.unitId && !r.price.trim() && !r.discount.trim());
    const qty = same && readQty(same.qty);
    const serials = invoice && item.serial ? [item.serial] : [];
    if (item.serial && rows.some((r) => r.itemId === item.itemId && r.serials.includes(item.serial!)))
      return setState({ busy: false, error: `Nomor seri ${item.serial} sudah ada di daftar.` });
    if (same && qty) {
      const list = [...same.serials, ...serials];
      // memindai serial mengisi jumlah yang sudah ada dulu, baru menambahnya
      const enough = serials.length > 0 && list.length <= Number(qty);
      patchRow(same.key, { qty: (enough ? qty : addQty(qty, "1")).replace(".", ","), serials: list });
      return setFocus({ key: same.key });
    }
    const key = nextKey.current++;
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
        itemUnitId: item.unitId,
        qty: "1",
        price: "",
        discount: "",
        discountRp: false,
        sourceLineId: null,
        useSerial: item.useSerial,
        serials,
      },
    ]);
    setFocus({ key });
  };
  const remove = (key: number) => {
    touch();
    setRows((rs) => rs.filter((r) => r.key !== key));
    searchRef.current?.focus();
  };
  const setCustomer = (customer: Party | null) => {
    if (customer?.id !== doc.customer?.id && !(canPrice && canDiscount)) {
      // harga khusus disetujui untuk pelanggan lama; tanpa hak, pelanggan baru memakai harga otomatis
      setRows((rs) =>
        rs.map((r) => ({
          ...r,
          ...(!canPrice && { price: "" }),
          ...(!canDiscount && { discount: "", discountRp: false }),
        })),
      );
      patch({ customer, ...(!canDiscount && { discount: "" }), ...resetDue() });
    } else patch({ customer, ...resetDue() });
  };

  // seperti "Pilih Customer langsung tampil Sales" di iPOS: sales milik pelanggan ditambahkan bila belum ada
  const addCustomerSales = async (customerId: number) => {
    const res = await fetch(`/api/penjualan/info?pelanggan=${customerId}`).catch(() => null);
    const info = res?.ok ? ((await res.json()) as { salesperson: SalesPick | null }) : null;
    const s = info?.salesperson;
    if (!s) return;
    setDoc((d) =>
      d.sales.some((x) => x.id === s.id) || d.sales.length >= MAX_SALES ? d : { ...d, sales: [...d.sales, s] },
    );
  };

  // baris baru langsung difokuskan ke jumlahnya
  useEffect(() => {
    if (focus === null) return;
    const el = document.getElementById(`${uid}-qty-${focus.key}`) as HTMLInputElement | null;
    el?.focus();
    el?.select();
  }, [focus, uid]);

  // jangan sampai pesanan panjang hilang karena tab tertutup
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const used = order ? rows.filter((r) => !skipped(r.qty)) : rows;
  const problem = ((): string | null => {
    for (const [i, r] of rows.entries()) {
      if (!used.includes(r)) continue;
      if (readQty(r.qty) === null) return `Baris ${i + 1}: jumlah belum benar. Contoh: 1000 atau 1,5`;
      if (readPrice(r.price) === null) return `Baris ${i + 1}: harga belum benar. Contoh: 12500 atau 12.500`;
      if (r.discountRp ? readPrice(r.discount) === null : !isDiscount(clean(r.discount)))
        return `Baris ${i + 1}: diskon belum benar. Contoh: ${r.discountRp ? "500" : "10+5"}`;
    }
    if (!isDiscount(clean(doc.discount))) return "Diskon nota belum benar. Contoh: 10+5";
    if (readPrice(doc.otherCost) === null) return "Biaya lain belum benar. Contoh: 15000";
    if (readPrice(doc.storeCost ?? "") === null) return "Biaya ditanggung toko belum benar. Contoh: 15000";
    if (doc.taxMode !== "NONE" && !/^\d{1,3}([.,]\d{1,2})?$/.test(doc.taxRate.trim()))
      return "Tarif pajak belum benar. Contoh: 11";
    return null;
  })();
  const pricing =
    problem || used.length === 0
      ? ""
      : JSON.stringify({
          customerId: doc.customer?.id ?? null,
          date: doc.date,
          orderId: order?.id ?? null,
          ...(invoice && { faktur: true, gudang: doc.warehouseId }),
          lines: used.map((r) => ({
            itemUnitId: r.itemUnitId,
            qty: readQty(r.qty),
            price: r.price.trim() ? readPrice(r.price) : null,
            discount: r.discountRp ? "" : r.discount,
            discountPerUnit: r.discountRp && r.discount.trim() ? readPrice(r.discount) : null,
            sourceLineId: r.sourceLineId,
          })),
          discount: doc.discount,
          otherCost: readPrice(doc.otherCost),
          taxMode: doc.taxMode,
          taxRate: doc.taxRate.trim().replace(",", "."),
        });

  useEffect(() => {
    if (!pricing) return;
    const ctrl = new AbortController();
    const t = setTimeout(async () => {
      try {
        const res = await fetch("/api/penjualan/hitung", {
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
    const bad =
      !doc.customer && !invoice
        ? "Pilih pelanggan."
        : used.length === 0
          ? order
            ? "Isi jumlah barang yang dikirim."
            : "Belum ada barang."
          : problem;
    if (bad) return setState({ busy: false, error: bad });
    if (invoice && !commissionsOf(doc.sales)) return setState({ busy: false, error: COMMISSION_ERROR });
    setState({ busy: true, error: null });
    clientKey.current ??= crypto.randomUUID(); // kunci tetap sama bila tombol ditekan lagi setelah koneksi putus
    try {
      const body = JSON.parse(pricing) as { lines: object[] };
      const r = await save({
        ...body,
        lines: body.lines.map((l, i) => ({ ...l, serials: invoice && used[i].useSerial ? used[i].serials : [] })),
        id,
        clientKey: clientKey.current,
        warehouseId: doc.warehouseId,
        sales: doc.sales.map((s) => s.id),
        commissions: invoice ? commissionsOf(doc.sales) : null,
        note: doc.note,
        storeCost: invoice ? readPrice(doc.storeCost ?? "") : null,
        accounts: accounts ?? undefined,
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

  return (
    <div className="flex flex-col gap-5">
      <section className="ipos-card">
        <div className="ipos-card-body flex flex-col gap-4">
          <div className="ipos-form-grid">
            <div className="ipos-field">
              <span id={`${uid}-pelanggan`}>Pelanggan{!invoice && " *"}</span>
              <button
                type="button"
                className="ipos-btn"
                disabled={order !== null}
                aria-labelledby={`${uid}-pelanggan ${uid}-nama`}
                onClick={() => setPicking("pelanggan")}
                autoFocus={!doc.customer && !invoice}
              >
                <UserRound size={15} />{" "}
                <span id={`${uid}-nama`}>
                  {doc.customer?.name ?? (invoice ? "Umum (pilih pelanggan)" : "Pilih pelanggan")}
                </span>
              </button>
              {invoice && !order && doc.customer && (
                <button type="button" className="ipos-link self-start" onClick={() => setCustomer(null)}>
                  Ganti ke pelanggan umum
                </button>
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
              <select
                value={doc.warehouseId}
                onChange={(e) => {
                  patch({ warehouseId: Number(e.target.value) });
                  setRows((rs) => rs.map((r) => ({ ...r, serials: [] }))); // serial milik gudang yang lama
                }}
              >
                {warehouses.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.name}
                  </option>
                ))}
              </select>
            </label>
            {doc.dueDate !== undefined && (
              <label className="ipos-field">
                <span>Jatuh tempo (kosong = menurut lama kredit pelanggan)</span>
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
          <CustomerPanel info={customerInfo} />
          <div className="ipos-sales-team" role="group" aria-label="Sales">
            <span>Sales</span>
            {doc.sales.map((s) => (
              <span key={s.id} className="ipos-sales-chip">
                {s.name}
                {invoice && (
                  <CommissionInput
                    sales={s}
                    onChange={(commission) =>
                      patch({ sales: doc.sales.map((x) => (x.id === s.id ? { ...x, commission } : x)) })
                    }
                  />
                )}
                <button
                  type="button"
                  aria-label={`Hapus sales ${s.name}`}
                  title="Hapus sales"
                  onClick={() => patch({ sales: doc.sales.filter((x) => x.id !== s.id) })}
                >
                  <X size={13} />
                </button>
              </span>
            ))}
            {doc.sales.length < MAX_SALES ? (
              <button type="button" className="ipos-btn" onClick={() => setPicking("sales")}>
                <Plus size={14} /> Tambah sales
              </button>
            ) : (
              <small className="ipos-muted">Maksimal {MAX_SALES} sales.</small>
            )}
          </div>
        </div>
      </section>

      <section className="ipos-card">
        <div className="ipos-card-body flex flex-col gap-4">
          {order ? (
            <p>
              Mengirim barang dari pesanan <b>{order.number}</b>. Ubah jumlah sesuai barang yang dikirim; isi 0 bila
              belum dikirim.
            </p>
          ) : (
            <>
              <ItemSearch<PosItem>
                endpoint={`/api/penjualan/item?gudang=${doc.warehouseId}`}
                inputRef={searchRef}
                onPick={add}
              />
              {canNewItem && (
                <div className="flex flex-wrap gap-2">
                  {/* tab baru, supaya isian ini tidak hilang; item baru langsung bisa dicari */}
                  <a href="/item/baru" target="_blank" rel="noreferrer" className="ipos-btn">
                    <PackagePlus size={14} /> Item baru
                  </a>
                </div>
              )}
            </>
          )}
          <p className="ipos-muted">
            {order
              ? canPrice
                ? "Harga dan diskon yang dikosongkan mengikuti pesanan."
                : "Harga dan diskon mengikuti pesanan."
              : canPrice
                ? "Harga dan diskon yang dikosongkan mengikuti harga master, grup pelanggan, dan promo. Isi diskon 0 bila sengaja tanpa diskon."
                : "Harga dan diskon mengikuti harga master, grup pelanggan, dan promo."}
          </p>
          <div className="ipos-table-wrap ipos-table-scroll">
            <table className="ipos-table ipos-buy-table" aria-label="Barang">
              <thead>
                <tr>
                  <th>Item</th>
                  {order && <th className="text-right">Sisa pesanan</th>}
                  <th>Jumlah</th>
                  <th>Satuan</th>
                  <th>Harga (Rp)</th>
                  <th>Diskon (%)</th>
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
                  const line = used.includes(r) ? q?.lines[used.indexOf(r)] : undefined;
                  const auto = line?.source && SOURCE[line.source];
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
                              {history && (
                                <>
                                  {" "}
                                  ·{" "}
                                  <a
                                    href={`/penjualan/harga?${new URLSearchParams({ item: r.code, ...(doc.customer && { pelanggan: doc.customer.name }) })}`}
                                    target="_blank"
                                    rel="noreferrer"
                                    tabIndex={-1}
                                    className="ipos-link"
                                  >
                                    History harga
                                  </a>
                                </>
                              )}
                              {buyHistory && (
                                <>
                                  {" "}
                                  ·{" "}
                                  <a
                                    href={`/pembelian/harga?${new URLSearchParams({ item: r.code })}`}
                                    target="_blank"
                                    rel="noreferrer"
                                    tabIndex={-1}
                                    className="ipos-link"
                                  >
                                    History beli
                                  </a>
                                </>
                              )}
                            </small>
                            {invoice && r.useSerial && used.includes(r) && (
                              <SerialField
                                name={r.name}
                                need={serialNeed(readQty(r.qty), unit?.conversion)}
                                value={r.serials}
                                source={{ kind: "stock", itemId: r.itemId, warehouseId: doc.warehouseId }}
                                onChange={(serials) => patchRow(r.key, { serials })}
                              />
                            )}
                          </div>
                        </div>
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
                          onKeyDown={(e) => next(e, canPrice ? `${uid}-harga-${r.key}` : null)}
                        />
                      </td>
                      <td>
                        <select
                          className="ipos-input ipos-buy-unit"
                          aria-label={`Satuan baris ${i + 1}`}
                          value={r.itemUnitId}
                          disabled={order !== null}
                          onChange={(e) =>
                            patchRow(r.key, {
                              itemUnitId: Number(e.target.value),
                              price: "",
                              discount: "",
                              discountRp: false,
                            })
                          }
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
                        {unit && !hidePrices && (
                          <small className="block">
                            <PriceLevels unitId={unit.id} unitName={unit.name} />
                          </small>
                        )}
                      </td>
                      <td className={canPrice ? undefined : "num"}>
                        {canPrice ? (
                          <input
                            id={`${uid}-harga-${r.key}`}
                            className="ipos-input ipos-buy-price"
                            inputMode="decimal"
                            maxLength={18}
                            placeholder={line ? rupiah(line.price) : "otomatis"}
                            aria-label={`Harga baris ${i + 1}, kosong berarti otomatis`}
                            aria-invalid={readPrice(r.price) === null}
                            value={r.price}
                            onChange={(e) => patchRow(r.key, { price: e.target.value })}
                            onKeyDown={(e) => next(e, `${uid}-diskon-${r.key}`)}
                          />
                        ) : used.includes(r) ? (
                          rupiah(line?.price)
                        ) : (
                          "-"
                        )}
                      </td>
                      <td>
                        {canDiscount ? (
                          <div className="flex gap-1">
                            <select
                              className="ipos-input"
                              aria-label={`Jenis diskon baris ${i + 1}`}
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
                              placeholder={r.discountRp ? "500" : (!line?.nominal && line?.discount) || "10+5"}
                              aria-label={`Diskon baris ${i + 1}, kosong berarti otomatis`}
                              aria-invalid={r.discountRp && readPrice(r.discount) === null}
                              value={r.discount}
                              onChange={(e) => patchRow(r.key, { discount: e.target.value })}
                              onKeyDown={(e) => next(e, null)}
                            />
                          </div>
                        ) : (
                          line?.discount || "-"
                        )}
                        {auto && (
                          <small className="ipos-muted block">
                            {canDiscount && (line.nominal ? `${line.discount} ` : `${line.discount}% `)}
                            {auto}
                          </small>
                        )}
                      </td>
                      <td className="num">{used.includes(r) ? rupiah(line?.net) : 0}</td>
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
            {canDiscount && (
              <label className="ipos-field">
                <span>Diskon nota (%)</span>
                <input
                  value={doc.discount}
                  maxLength={40}
                  placeholder={(!doc.discount && q?.discountText) || "10+5"}
                  onChange={(e) => patch({ discount: e.target.value })}
                />
              </label>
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
            {invoice && (
              <label className="ipos-field">
                <span>Biaya ditanggung toko (Rp)</span>
                <input
                  value={doc.storeCost ?? ""}
                  inputMode="decimal"
                  maxLength={18}
                  placeholder="0, tidak masuk total"
                  onChange={(e) => patch({ storeCost: e.target.value })}
                />
              </label>
            )}
            <label className="ipos-field">
              <span>Pajak</span>
              <select
                value={doc.taxMode}
                onChange={(e) => patch({ taxMode: e.target.value as SalesEditorDoc["taxMode"] })}
              >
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
                {canPrice && (
                  <AccountSelect
                    label="Akun potongan nota"
                    empty="Bawaan (Setting Perkiraan)"
                    options={accountOptions.other}
                    value={accounts.discountAccountId}
                    onChange={(discountAccountId) => patchAccounts({ discountAccountId })}
                  />
                )}
                {doc.taxMode !== "NONE" && (
                  <AccountSelect
                    label="Akun pajak"
                    empty="Bawaan (Setting Perkiraan)"
                    options={accountOptions.other}
                    value={accounts.taxAccountId}
                    onChange={(taxAccountId) => patchAccounts({ taxAccountId })}
                  />
                )}
                <AccountSelect
                  label="Akun biaya lain dan biaya ditanggung toko"
                  empty="Bawaan (Setting Perkiraan)"
                  options={accountOptions.other}
                  value={accounts.otherCostAccountId}
                  onChange={(otherCostAccountId) => patchAccounts({ otherCostAccountId })}
                />
                <AccountSelect
                  label="Biaya ditanggung toko dibayar dari"
                  empty="Bawaan (Setting Perkiraan)"
                  options={accountOptions.cash}
                  value={accounts.storeCostFromId}
                  onChange={(storeCostFromId) => patchAccounts({ storeCostFromId })}
                />
              </>
            )}
          </div>
          <dl className="ipos-buy-total" aria-live="polite">
            <div>
              <dt>Jumlah barang</dt>
              <dd>
                {used.length} baris,{" "}
                {used
                  .reduce((t, r) => t + Number(readQty(r.qty) ?? 0), 0)
                  .toLocaleString("id-ID", { maximumFractionDigits: 4 })}
              </dd>
            </div>
            <div>
              <dt>Subtotal</dt>
              <dd>{rupiah(q?.subtotal)}</dd>
            </div>
            {Number(q?.discount ?? 0) > 0 && (
              <div>
                <dt>Diskon nota {q?.discountText}%</dt>
                <dd>-{rupiah(q?.discount)}</dd>
              </div>
            )}
            {doc.taxMode !== "NONE" && (
              <div>
                <dt>{doc.taxMode === "INCLUDE" ? "Termasuk pajak" : "Pajak"}</dt>
                <dd>{rupiah(q?.tax)}</dd>
              </div>
            )}
            <div>
              <dt>Biaya lain</dt>
              <dd>{rupiah(q?.otherCost)}</dd>
            </div>
            {Number(q?.rounding ?? 0) > 0 && (
              <div>
                <dt>Pembulatan</dt>
                <dd>{rupiah(q?.rounding)}</dd>
              </div>
            )}
            <div className="ipos-buy-grand">
              <dt>Total</dt>
              <dd>{rupiah(q?.total)}</dd>
            </div>
          </dl>
        </div>
      </section>

      {q && q.warnings.length > 0 && (
        <div className="ipos-pos-warn" role="status">
          <AlertTriangle size={16} />
          <div>
            {q.warnings.map((w) => (
              <div key={w}>{w}</div>
            ))}
          </div>
        </div>
      )}
      {error && (
        <div className="ipos-banner" role="alert">
          <AlertCircle size={17} />
          <span>{error}</span>
        </div>
      )}
      <div className="flex gap-3 justify-end">
        <Link
          href={id === null ? (order ? `/penjualan/pesanan/${order.id}` : basePath) : `${basePath}/${id}`}
          className="ipos-btn"
        >
          Batal
        </Link>
        <button type="button" className="ipos-btn ipos-btn-primary" disabled={state.busy} onClick={submit}>
          {state.busy && <LoaderCircle size={16} className="ipos-spin" />} Simpan draf
        </button>
      </div>

      {picking === "pelanggan" && (
        <Picker
          label="Pilih pelanggan"
          kind="pelanggan"
          replacing={rows.length > 0 ? doc.customer : null}
          endpoint="/api/penjualan/pilihan"
          onClose={() => setPicking(null)}
          onPick={(c) => {
            setCustomer({ id: c.id, name: c.name });
            if (salesFromCustomer) void addCustomerSales(c.id);
            setPicking(null);
            searchRef.current?.focus();
          }}
        />
      )}
      {picking === "sales" && (
        <Picker
          label="Pilih sales"
          kind="sales"
          endpoint="/api/penjualan/pilihan"
          exclude={doc.sales.map((s) => s.id)}
          onClose={() => setPicking(null)}
          onPick={(s) => {
            patch({ sales: [...doc.sales, { id: s.id, name: s.name, manual: s.manual }] });
            setPicking(null);
          }}
        />
      )}
    </div>
  );
}
