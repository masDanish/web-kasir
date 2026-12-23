"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { EmptyRow } from "@/components/list-parts";
import Link from "next/link";
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  Barcode,
  Monitor,
  Pause,
  ScanBarcode,
  Trash2,
  UserRound,
  Users,
  X,
} from "lucide-react";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { TxImage, ViewOptionsProvider } from "@/components/view-options";
import type { ViewOptions } from "@/lib/core/view-options";
import { LimitsProvider, useLimited } from "@/components/limits";
import { SerialDialog } from "@/components/serial-field";
import type { PosItem, Quote } from "@/lib/pos/pos-catalog";
import { hold, pay } from "./actions";
import {
  addItem,
  changeUnit,
  emptyCart,
  hasSerial,
  isQty,
  loadCart,
  MAX_SALES,
  saveCart,
  serialNeedOf,
  withSerials,
  type CartRow,
  type CartState,
} from "./cart-store";
import { COMMISSION_ERROR, CommissionInput, commissionsOf } from "./commission-input";
import { HeldDialog, HoldDialog } from "./held";
import { PaidDialog, PayDialog, type Option, type Paid, type PaymentOut } from "./pay-dialog";
import { Picker } from "./picker";
import { openCustomerDisplay, useCustomerDisplay } from "./use-customer-display";

export type PosProps = {
  storageKey: string;
  branchName: string;
  cashier: string;
  shiftSince: string;
  warehouses: { id: number; name: string }[];
  heldCount: number;
  banks: Option[];
  wallets: Option[];
  autoPrint: boolean;
  display: boolean; // layar pelanggan dipakai di cabang ini
  view: ViewOptions;
  limits: string[]; // batasan role; menahan, membuang, dan komisi diperiksa lagi di server
};

const rp = (v: string | null | undefined) =>
  v == null ? "-" : Number(v).toLocaleString("id-ID", { maximumFractionDigits: 2 });
const SOURCE: Record<string, string> = {
  PROMO: "promo",
  GROUP_ITEM: "grup",
  GROUP: "grup",
  ITEM: "item",
};
const clean = (v: string) => v.replace(",", ".").replace(/\s+/g, "");

async function fetchItems(q: string, warehouseId: number, signal?: AbortSignal): Promise<PosItem[]> {
  const res = await fetch(`/api/kasir/cari?gudang=${warehouseId}&q=${encodeURIComponent(q)}`, { signal });
  const data = (await res.json().catch(() => ({}))) as { items?: PosItem[]; message?: string };
  if (!res.ok || !data.items) throw new Error(data.message ?? "Pencarian gagal. Periksa koneksi.");
  return data.items;
}

export function Pos(props: PosProps) {
  return (
    <LimitsProvider value={props.limits}>
      <ViewOptionsProvider value={props.view}>
        <PosScreen {...props} />
      </ViewOptionsProvider>
    </LimitsProvider>
  );
}

function PosScreen({
  storageKey,
  branchName,
  cashier,
  shiftSince,
  warehouses,
  heldCount,
  banks,
  wallets,
  autoPrint,
  display,
}: PosProps) {
  const dropLocked = useLimited("kasirhapus");
  const qtyLocked = useLimited("kasirjumlah");
  const holdLocked = useLimited("kasirpending");
  const exitLocked = useLimited("kasirtutup");
  const [cart, setCart] = useState<CartState>(() =>
    loadCart(
      storageKey,
      warehouses.map((w) => w.id),
    ),
  );
  const [activeId, setActiveId] = useState<number | null>(null); // itemUnitId baris aktif
  const [q, setQ] = useState("");
  const [found, setFound] = useState<{ key: string; items: PosItem[] }>({ key: "", items: [] });
  const [cursor, setCursor] = useState(-1); // -1 = belum memilih dengan panah
  const [message, setMessage] = useState<string | null>(null);
  const [answer, setAnswer] = useState<{ key: string; quote: Quote | null; error: string | null }>({
    key: "",
    quote: null,
    error: null,
  });
  const [dialog, setDialog] = useState<
    "clear" | "customer" | "sales" | "hold" | "held" | "pay" | "paid" | "serial" | null
  >(null);
  const [held, setHeld] = useState(heldCount);
  const [paying, setPaying] = useState<{ busy: boolean; error: string | null }>({ busy: false, error: null });
  const [paid, setPaid] = useState<Paid | null>(null);
  const [tick, setTick] = useState(0); // naik = muat ulang stok dan harga
  const [holding, setHolding] = useState<{ busy: boolean; error: string | null }>({ busy: false, error: null });

  const searchRef = useRef<HTMLInputElement>(null);
  const qtyRef = useRef<HTMLInputElement>(null);
  const lookups = useRef<Promise<void>>(Promise.resolve()); // scan diproses satu per satu sesuai urutan
  const toSearch = useCallback(() => searchRef.current?.focus(), []);

  const { rows, warehouseId } = cart;
  const activeRow = rows.findIndex((r) => r.itemUnitId === activeId);
  const at = activeRow >= 0 ? activeRow : Math.max(rows.length - 1, 0);
  const setActive = (i: number) => setActiveId(rows[i]?.itemUnitId ?? null);
  const setRows = (next: CartRow[]) => setCart((c) => ({ ...c, rows: next }));
  const patch = (i: number, p: Partial<CartRow>) =>
    setCart((c) => ({ ...c, rows: c.rows.map((r, x) => (x === i ? { ...r, ...p } : r)) }));

  useEffect(() => saveCart(storageKey, cart), [storageKey, cart]);

  // ---------- pencarian ----------
  const query = q.replace(/^\d+([.,]\d+)?\*/, "").trim();
  const searchKey = `${warehouseId}|${query}`;
  useEffect(() => {
    const ctrl = new AbortController();
    const t = setTimeout(
      async () => {
        try {
          const items = await fetchItems(query, warehouseId, ctrl.signal);
          setFound({ key: `${warehouseId}|${query}`, items });
        } catch (e) {
          if ((e as Error).name !== "AbortError") setMessage((e as Error).message);
        }
      },
      query ? 180 : 0,
    );
    return () => {
      clearTimeout(t);
      ctrl.abort();
    };
  }, [query, warehouseId, tick]);

  const rowsRef = useRef(rows); // pemindaian beruntun perlu isi keranjang terbaru, bukan isi saat tombol ditekan
  useEffect(() => {
    rowsRef.current = rows;
  }, [rows]);
  const add = useCallback((item: PosItem, qty: string) => {
    setMessage(null);
    if (item.blocked) return setMessage(`${item.name}: ${item.blocked}.`);
    if (item.serial && hasSerial(rowsRef.current, item.itemId, item.serial))
      return setMessage(`Nomor seri ${item.serial} sudah ada di keranjang.`);
    if (!item.units.find((u) => u.id === item.unitId)?.price) {
      setMessage(`Harga jual ${item.name} belum diatur.`);
      return;
    }
    setCart((c) => ({ ...c, rows: addItem(c.rows, item, qty) }));
    setActiveId(item.unitId);
    if (item.useSerial && !item.serial) setDialog("serial"); // barang dipindai lewat barcode: serialnya langsung ditanyakan
  }, []);

  const lookup = async (text: string, word: string, qty: string) => {
    try {
      const hits = await fetchItems(word, warehouseId);
      if (hits.length === 0) setMessage(`"${word}" tidak ditemukan.`);
      else if (hits[0].exact || hits.length === 1) add(hits[0], qty);
      else if (searchRef.current?.value === "") {
        // lebih dari satu hasil: kembalikan teks dan biarkan kasir memilih
        setQ(text);
        setFound({ key: `${warehouseId}|${word}`, items: hits });
        setCursor(0);
      } else setMessage(`"${word}" cocok dengan beberapa item, cari lagi dan pilih salah satu.`);
    } catch (err) {
      setMessage((err as Error).message);
    }
  };

  const onSearchKey = (e: React.KeyboardEvent<HTMLInputElement>) => {
    const items = found.key === searchKey ? found.items : [];
    if (e.key === "ArrowDown" && items.length) {
      e.preventDefault();
      setCursor((c) => (c + 1) % items.length);
    } else if (e.key === "ArrowUp" && items.length) {
      e.preventDefault();
      setCursor((c) => (c <= 0 ? items.length : c) - 1);
    } else if (e.key === "Escape") {
      setQ("");
      setCursor(-1);
      setMessage(null);
    } else if (e.key === "Enter") {
      e.preventDefault();
      const text = q;
      const times = /^(\d+(?:[.,]\d+)?)\*/.exec(text); // "3*kode" = 3 buah
      const qty = times ? clean(times[1]) : "1";
      if (qtyLocked && qty !== "1") return setMessage("Role Anda tidak boleh mengganti jumlah barang.");
      if (!isQty(qty)) return setMessage("Jumlah sebelum tanda * tidak valid.");
      if (cursor >= 0 && items[cursor]) {
        add(items[cursor], qty);
        setQ("");
        setCursor(-1);
        return;
      }
      if (!query) return;
      // kosongkan langsung agar scan berikutnya tidak menempel pada kode ini
      setQ("");
      setCursor(-1);
      lookups.current = lookups.current.then(() => lookup(text, query, qty));
    }
  };

  // ---------- hitungan dari server ----------
  const badQty = rows.some((r) => !isQty(r.qty));
  const request =
    rows.length === 0 || badQty
      ? ""
      : JSON.stringify({
          customerId: cart.customer?.id ?? null,
          warehouseId,
          lines: rows.map((r) => ({ itemUnitId: r.itemUnitId, qty: r.qty })),
        });
  useEffect(() => {
    if (!request) return;
    const ctrl = new AbortController();
    const t = setTimeout(async () => {
      try {
        const res = await fetch("/api/kasir/hitung", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: request,
          signal: ctrl.signal,
        });
        const data = (await res.json().catch(() => ({}))) as Quote & { message?: string };
        setAnswer(
          res.ok
            ? { key: request, quote: data, error: null }
            : { key: request, quote: null, error: data.message ?? "Gagal menghitung keranjang." },
        );
      } catch (e) {
        if ((e as Error).name !== "AbortError")
          setAnswer({ key: request, quote: null, error: "Gagal menghitung keranjang. Periksa koneksi." });
      }
    }, 120);
    return () => {
      clearTimeout(t);
      ctrl.abort();
    };
  }, [request, tick]);
  const fresh = request !== "" && answer.key === request;
  const quote = fresh ? answer.quote : null;
  const problem = badQty ? "Ada jumlah yang belum benar." : fresh ? answer.error : null;

  // ---------- layar pelanggan ----------
  useCustomerDisplay(
    storageKey,
    dialog === "paid" && paid
      ? { kind: "paid", total: paid.total, change: paid.change }
      : rows.length === 0
        ? { kind: "idle" }
        : !quote
          ? null
          : dialog === "pay"
            ? { kind: "pay", total: quote.total }
            : {
                kind: "cart",
                active: at,
                total: quote.total,
                lines: rows.map((r, i) => ({
                  name: r.name,
                  qty: r.qty,
                  unit: r.units.find((u) => u.id === r.itemUnitId)?.name ?? "",
                  price: quote.lines[i].price,
                  net: quote.lines[i].net,
                })),
              },
  );

  // ---------- aksi keranjang ----------
  const remove = (i: number) => {
    if (dropLocked) return setMessage("Role Anda tidak boleh menghapus barang dari keranjang.");
    setRows(rows.filter((_, x) => x !== i));
    setActiveId((rows[i + 1] ?? rows[i - 1])?.itemUnitId ?? null);
    toSearch();
  };
  const unit = (i: number, id: number) => {
    setRows(changeUnit(rows, i, id));
    setActiveId(id);
  };
  const clear = () => {
    setCart(emptyCart(warehouseId));
    setActiveId(null);
    setDialog(null);
    setMessage(null);
    toSearch();
  };
  const close = () => {
    setDialog(null);
    toSearch();
  };

  // ---------- bayar ----------
  const askPay = () => {
    if (!quote)
      return setMessage(
        problem ?? (rows.length === 0 ? "Keranjang masih kosong." : "Total sedang dihitung, coba lagi."),
      );
    const short = rows.findIndex((r) => r.useSerial && r.serials?.length !== serialNeedOf(r));
    if (short >= 0) {
      setActive(short);
      setMessage(`${rows[short].name}: nomor seri belum lengkap.`);
      return setDialog("serial");
    }
    if (!commissionsOf(cart.sales)) return setMessage(COMMISSION_ERROR);
    setPaying({ busy: false, error: null });
    setDialog("pay");
  };
  /** Nomor seri tidak mempengaruhi harga, jadi baru ikut dikirim saat membayar atau menahan. */
  const payload = () => {
    const body = JSON.parse(request) as { lines: object[] };
    return { ...body, lines: body.lines.map((l, i) => ({ ...l, serials: rows[i].serials ?? [] })) };
  };
  const doPay = async (payments: PaymentOut[]) => {
    if (!quote) return;
    setPaying({ busy: true, error: null });
    try {
      const r = await pay({
        ...payload(),
        clientKey: cart.clientKey,
        sales: cart.sales.map((s) => s.id),
        commissions: commissionsOf(cart.sales),
        note: cart.note,
        payments,
        expectedTotal: quote.total,
      });
      setTick((t) => t + 1);
      if (!r.ok) return setPaying({ busy: false, error: r.message });
      setCart(emptyCart(warehouseId));
      setActiveId(null);
      setMessage(null);
      setPaid(r);
      setDialog("paid");
      const res = await fetch("/api/kasir/tahan").catch(() => null); // nota tadi bisa berasal dari daftar ditahan
      if (res?.ok) setHeld(((await res.json()) as { rows: unknown[] }).rows.length);
    } catch {
      // jawaban bisa hilang walau nota sudah tersimpan; kunci transaksi yang sama membuat ulangannya aman
      setPaying({
        busy: false,
        error: "Koneksi terputus, hasilnya belum pasti. Tekan Bayar lagi: transaksi tidak akan tercatat dua kali.",
      });
    }
  };

  // ---------- tahan dan lanjutkan ----------
  const askHold = () => {
    if (!request) return setMessage(problem ?? "Keranjang masih kosong.");
    if (!commissionsOf(cart.sales)) return setMessage(COMMISSION_ERROR);
    setHolding({ busy: false, error: null });
    setDialog("hold");
  };
  const doHold = async (note: string) => {
    setHolding({ busy: true, error: null });
    try {
      const r = await hold({
        ...payload(),
        clientKey: cart.clientKey,
        sales: cart.sales.map((s) => s.id),
        commissions: commissionsOf(cart.sales),
        note,
      });
      if (!r.ok) return setHolding({ busy: false, error: r.message });
      clear();
      window.dispatchEvent(new CustomEvent("ipos:success", { detail: "Transaksi ditahan." }));
      const res = await fetch("/api/kasir/tahan");
      if (res.ok) setHeld(((await res.json()) as { rows: unknown[] }).rows.length);
    } catch {
      setHolding({ busy: false, error: "Gagal menghubungi server. Keranjang masih ada, coba lagi." });
    }
  };
  const resume = async (id: number): Promise<string | null> => {
    if (rows.length > 0) return "Keranjang masih berisi. Tahan atau kosongkan dulu sebelum melanjutkan yang lain.";
    const res = await fetch(`/api/kasir/tahan?id=${id}`);
    const data = (await res.json().catch(() => ({}))) as { cart?: CartState; message?: string };
    if (!res.ok || !data.cart) return data.message ?? "Gagal memuat transaksi.";
    setCart(data.cart);
    setActiveId(null);
    close();
    return null;
  };

  // ---------- pintasan keyboard ----------
  const onKey = (e: KeyboardEvent) => {
    if (dialog) return;
    const row = rows[at];
    const focus = (el: HTMLInputElement | null) => {
      el?.focus();
      el?.select();
    };
    const ctrl = e.ctrlKey && !e.shiftKey && !e.altKey;
    if (e.key === "F2") toSearch();
    else if (e.key === "F10") askPay();
    else if (e.key === "F3") setDialog("customer");
    else if (e.key === "F7") {
      if (cart.sales.length < MAX_SALES) setDialog("sales");
      else setMessage(`Maksimal ${MAX_SALES} sales per nota.`);
    } else if (ctrl && e.key.toLowerCase() === "s" && !holdLocked) askHold();
    else if (ctrl && e.key.toLowerCase() === "o") setDialog("held");
    else if (e.key === "F4" && row) focus(qtyRef.current);
    else if (e.key === "F6" && row && row.units.length > 1)
      unit(at, row.units[(row.units.findIndex((u) => u.id === row.itemUnitId) + 1) % row.units.length].id);
    else if (e.key === "F8" && row?.useSerial) setDialog("serial");
    else if (e.key === "PageDown" && rows.length) setActive((at + 1) % rows.length);
    else if (e.key === "PageUp" && rows.length) setActive((at - 1 + rows.length) % rows.length);
    else if (e.key === "Delete" && e.ctrlKey && e.shiftKey && rows.length && !dropLocked) setDialog("clear");
    else if (e.key === "Delete" && e.ctrlKey && !e.shiftKey && row) remove(at);
    else if (!["F2", "F4", "F6"].includes(e.key)) return;
    e.preventDefault();
  };
  const keyRef = useRef(onKey);
  useEffect(() => {
    keyRef.current = onKey;
  });
  useEffect(() => {
    const handler = (e: KeyboardEvent) => keyRef.current(e);
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, []);
  useEffect(() => {
    document.getElementById(`pos-baris-${at}`)?.scrollIntoView({ block: "nearest" });
  }, [at, rows.length, answer]); // answer: peringatan stok bisa mempersempit tabel
  useEffect(() => {
    if (cursor >= 0) document.getElementById(`pos-item-${cursor}`)?.scrollIntoView({ block: "nearest" });
  }, [cursor]);

  const enterBack = (e: React.KeyboardEvent) => {
    if (e.key === "Enter" || e.key === "Escape") {
      e.preventDefault();
      toSearch();
    }
  };
  const shown = rows[at];

  return (
    <div className="ipos-pos">
      <header className="ipos-pos-top">
        {!exitLocked && (
          <Link href="/" className="ipos-btn">
            <ArrowLeft size={15} /> Keluar kasir
          </Link>
        )}
        <strong>Kasir</strong>
        <span className="ipos-muted">
          {branchName} · {cashier} · shift sejak {shiftSince}
        </span>
        <span className="ipos-pos-spacer" />
        {warehouses.length > 1 && (
          <label className="ipos-pos-gudang">
            Gudang
            <select
              className="ipos-input"
              value={warehouseId}
              onChange={(e) =>
                // serial milik gudang yang lama tidak berlaku di gudang baru
                setCart((c) => ({
                  ...c,
                  warehouseId: Number(e.target.value),
                  rows: c.rows.map((r) => ({ ...r, serials: [] })),
                }))
              }
            >
              {warehouses.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.name}
                </option>
              ))}
            </select>
          </label>
        )}
        {display && (
          <button
            type="button"
            className="ipos-btn"
            onClick={() => {
              if (!openCustomerDisplay())
                setMessage("Jendela layar pelanggan diblokir browser. Izinkan pop-up untuk situs ini.");
            }}
          >
            <Monitor size={15} /> Layar pelanggan
          </button>
        )}
        <button type="button" className="ipos-btn" onClick={() => setDialog("held")}>
          <Pause size={15} /> Ditahan ({held})
        </button>
        <Link href="/kasir/shift" className="ipos-btn">
          Shift dan kas laci
        </Link>
      </header>

      <main className="ipos-pos-body">
        <section className="ipos-pos-left" aria-label="Pilih item">
          <div className="ipos-pos-search">
            <ScanBarcode size={20} aria-hidden />
            <input
              ref={searchRef}
              autoFocus
              value={q}
              onChange={(e) => {
                setQ(e.target.value);
                setCursor(-1);
              }}
              onKeyDown={onSearchKey}
              placeholder="Scan barcode, atau ketik kode / nama. 3*kode = 3 buah"
              maxLength={100}
              autoComplete="off"
              spellCheck={false}
              aria-label="Scan atau cari item"
              aria-controls="pos-hasil"
            />
            <kbd className="ipos-kbd">F2</kbd>
          </div>
          {message && (
            <div className="ipos-banner" role="alert">
              <AlertCircle size={17} />
              <span>{message}</span>
              <button
                type="button"
                aria-label="Tutup pesan"
                onClick={() => {
                  setMessage(null);
                  toSearch();
                }}
              >
                <X size={16} />
              </button>
            </div>
          )}
          <div className="ipos-pos-grid" id="pos-hasil">
            {found.items.map((it, i) => {
              const u = it.units.find((x) => x.id === it.unitId);
              return (
                <button
                  type="button"
                  key={`${it.itemId}-${it.unitId}`}
                  id={`pos-item-${i}`}
                  className="ipos-pos-item"
                  data-active={i === cursor}
                  tabIndex={-1}
                  onClick={() => {
                    add(it, "1");
                    toSearch();
                  }}
                >
                  <TxImage itemId={it.itemId} version={it.imageVersion} name={it.name} size={84} />
                  <strong>{it.name}</strong>
                  <small>
                    {it.code}
                    {it.stock !== null && (
                      <>
                        {" "}
                        · stok{" "}
                        <span className={Number(it.stock) <= 0 ? "ipos-danger-text" : ""}>
                          {Number(it.stock).toLocaleString("id-ID", { maximumFractionDigits: 4 })}
                        </span>
                      </>
                    )}
                  </small>
                  <b>{u?.price ? `${rp(u.price)} / ${u.name}` : "Harga belum diatur"}</b>
                </button>
              );
            })}
            {found.key === searchKey && found.items.length === 0 && (
              <p className="ipos-muted">{query ? "Tidak ada item yang cocok." : "Belum ada item yang bisa dijual."}</p>
            )}
          </div>
        </section>

        <section className="ipos-pos-right" aria-label="Keranjang">
          <div className="ipos-pos-people">
            <button type="button" className="ipos-btn" onClick={() => setDialog("customer")}>
              <UserRound size={15} /> {cart.customer ? cart.customer.name : "Pelanggan umum"}{" "}
              <kbd className="ipos-kbd">F3</kbd>
            </button>
            {cart.customer && (
              <button
                type="button"
                className="ipos-icon-btn"
                aria-label="Hapus pelanggan"
                onClick={() => {
                  setCart((c) => ({ ...c, customer: null }));
                  toSearch();
                }}
              >
                <X size={15} />
              </button>
            )}
            {cart.sales.map((s, i) => (
              <span key={s.id} className="ipos-pos-chip">
                {i + 1}. {s.name}
                <CommissionInput
                  sales={s}
                  onChange={(commission) =>
                    setCart((c) => ({ ...c, sales: c.sales.map((x) => (x.id === s.id ? { ...x, commission } : x)) }))
                  }
                />
                <button
                  type="button"
                  aria-label={`Hapus sales ${s.name}`}
                  onClick={() => {
                    setCart((c) => ({ ...c, sales: c.sales.filter((x) => x.id !== s.id) }));
                    toSearch();
                  }}
                >
                  <X size={13} />
                </button>
              </span>
            ))}
            {cart.sales.length < MAX_SALES && (
              <button type="button" className="ipos-btn" onClick={() => setDialog("sales")}>
                <Users size={15} /> Tambah sales <kbd className="ipos-kbd">F7</kbd>
              </button>
            )}
            {cart.note && <span className="ipos-pos-chip">{cart.note}</span>}
          </div>
          {shown && (
            <div className="ipos-pos-now">
              <TxImage itemId={shown.itemId} version={shown.imageVersion} name={shown.name} size={72} />
              <div>
                <strong>{shown.name}</strong>
                <span>
                  {shown.qty} {shown.units.find((u) => u.id === shown.itemUnitId)?.name} × {rp(quote?.lines[at]?.price)}{" "}
                  = <b>{rp(quote?.lines[at]?.net)}</b>
                </span>
              </div>
            </div>
          )}
          <div className="ipos-pos-cart">
            <table className="ipos-table" aria-label="Isi keranjang">
              <thead>
                <tr>
                  <th>Item</th>
                  <th>Jumlah</th>
                  <th>Satuan</th>
                  <th className="text-right">Harga</th>
                  <th>Diskon</th>
                  <th className="text-right">Jumlah Rp</th>
                  <th>
                    <span className="sr-only">Hapus</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.length === 0 && (
                  <EmptyRow span={7}>
                    <div className="ipos-empty">
                      <ScanBarcode size={28} />
                      <strong>Keranjang kosong</strong>
                      <span className="ipos-empty-note">Scan atau pilih item untuk mulai.</span>
                    </div>
                  </EmptyRow>
                )}
                {rows.map((r, i) => {
                  const l = quote?.lines[i];
                  return (
                    <tr
                      key={r.itemUnitId}
                      id={`pos-baris-${i}`}
                      data-active={i === at}
                      onMouseDown={() => setActive(i)}
                    >
                      <td>
                        <strong>{r.name}</strong>
                        <small>
                          {r.code}
                          {r.extra && ` · ${r.extra}`}
                          {l?.short && <span className="ipos-pos-short"> · stok kurang</span>}
                        </small>
                        {r.useSerial && (
                          <button
                            type="button"
                            className="ipos-serial-btn"
                            data-full={r.serials?.length === serialNeedOf(r)}
                            aria-label={`Nomor seri ${r.name}`}
                            onClick={() => {
                              setActive(i);
                              setDialog("serial");
                            }}
                          >
                            <Barcode size={13} /> Nomor seri {r.serials?.length ?? 0}/{serialNeedOf(r) ?? "?"}
                          </button>
                        )}
                      </td>
                      <td>
                        <input
                          ref={i === at ? qtyRef : undefined}
                          className="ipos-input ipos-pos-qty"
                          readOnly={qtyLocked}
                          inputMode="decimal"
                          value={r.qty}
                          maxLength={14}
                          aria-label={`Jumlah ${r.name}`}
                          aria-invalid={!isQty(r.qty)}
                          onFocus={() => setActive(i)}
                          onChange={(e) => patch(i, { qty: clean(e.target.value) })}
                          onKeyDown={enterBack}
                        />
                      </td>
                      <td>
                        {r.units.length > 1 ? (
                          <select
                            className="ipos-input ipos-pos-unit"
                            aria-label={`Satuan ${r.name}`}
                            value={r.itemUnitId}
                            onChange={(e) => unit(i, Number(e.target.value))}
                          >
                            {r.units.map((u) => (
                              <option key={u.id} value={u.id}>
                                {u.name}
                              </option>
                            ))}
                          </select>
                        ) : (
                          r.units[0]?.name
                        )}
                      </td>
                      <td className="text-right">{rp(l?.price)}</td>
                      <td>
                        {l?.discount || "-"}
                        {l?.source && (
                          <small>
                            {l.nominal ? "" : "% "}
                            {SOURCE[l.source]}
                          </small>
                        )}
                      </td>
                      <td className="text-right">
                        <b>{rp(l?.net)}</b>
                      </td>
                      <td>
                        {!dropLocked && (
                          <button
                            type="button"
                            className="ipos-icon-btn ipos-icon-danger"
                            aria-label={`Hapus ${r.name}`}
                            tabIndex={-1}
                            onClick={() => remove(i)}
                          >
                            <Trash2 size={15} />
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="ipos-pos-foot">
            {problem && (
              <p className="ipos-danger-text" role="alert">
                {problem}
              </p>
            )}
            {quote && quote.warnings.length > 0 && (
              <div className="ipos-pos-warn" role="status">
                <AlertTriangle size={16} />
                <div>
                  {quote.warnings.map((w) => (
                    <p key={w}>{w}</p>
                  ))}
                </div>
              </div>
            )}
            <dl>
              <dt>Subtotal ({rows.length} baris)</dt>
              <dd>{rp(quote?.subtotal ?? (rows.length ? null : "0"))}</dd>
              {quote && Number(quote.discount) > 0 && (
                <>
                  <dt>Diskon nota {quote.discountText}%</dt>
                  <dd>-{rp(quote.discount)}</dd>
                </>
              )}
              {quote && Number(quote.tax) > 0 && (
                <>
                  <dt>
                    {quote.taxMode === "INCLUDE" ? "Termasuk pajak" : "Pajak"} {rp(quote.taxRate)}%
                  </dt>
                  <dd>{rp(quote.tax)}</dd>
                </>
              )}
              {quote && Number(quote.rounding) > 0 && (
                <>
                  <dt>Pembulatan</dt>
                  <dd>{rp(quote.rounding)}</dd>
                </>
              )}
            </dl>
            <div className="ipos-pos-total" aria-live="polite">
              <span>Total</span>
              <strong>{rows.length === 0 ? "0" : quote ? rp(quote.total) : "..."}</strong>
            </div>
            <div className="flex flex-wrap gap-3">
              <button
                type="button"
                className="ipos-btn"
                disabled={rows.length === 0 || dropLocked}
                onClick={() => setDialog("clear")}
              >
                <Trash2 size={15} /> Kosongkan
              </button>
              <button type="button" className="ipos-btn" disabled={!request || holdLocked} onClick={askHold}>
                <Pause size={15} /> Tahan
              </button>
              <button
                type="button"
                className="ipos-btn ipos-btn-primary ipos-pos-paybtn"
                disabled={!quote}
                onClick={askPay}
              >
                Bayar (F10)
              </button>
            </div>
          </div>
        </section>
      </main>

      <footer className="ipos-pos-keys">
        <span>
          <kbd className="ipos-kbd">↑↓</kbd> pilih hasil
        </span>
        <span>
          <kbd className="ipos-kbd">PgUp/PgDn</kbd> pindah baris
        </span>
        <span>
          <kbd className="ipos-kbd">F4</kbd> jumlah
        </span>
        <span>
          <kbd className="ipos-kbd">F6</kbd> satuan
        </span>
        <span>
          <kbd className="ipos-kbd">F8</kbd> nomor seri
        </span>
        <span>
          <kbd className="ipos-kbd">F10</kbd> bayar
        </span>
        <span>
          <kbd className="ipos-kbd">Ctrl+S</kbd> tahan
        </span>
        <span>
          <kbd className="ipos-kbd">Ctrl+O</kbd> daftar ditahan
        </span>
        <span>
          <kbd className="ipos-kbd">Ctrl+Del</kbd> hapus baris
        </span>
        <span>
          <kbd className="ipos-kbd">Ctrl+Shift+Del</kbd> kosongkan
        </span>
      </footer>

      {dialog === "clear" && (
        <ConfirmDialog
          title="Kosongkan keranjang?"
          message="Semua baris di keranjang ini akan dihapus. Transaksi yang sudah ditahan tidak ikut terhapus."
          confirmLabel="Kosongkan"
          onConfirm={clear}
          onCancel={close}
        />
      )}
      {dialog === "customer" && (
        <Picker
          label="Pilih pelanggan"
          kind="pelanggan"
          replacing={rows.length > 0 ? cart.customer : null}
          onClose={close}
          onPick={(c) => {
            setCart((x) => ({ ...x, customer: { id: c.id, name: c.name, info: c.info } }));
            close();
          }}
        />
      )}
      {dialog === "sales" && (
        <Picker
          label={`Pilih sales ke-${cart.sales.length + 1}`}
          kind="sales"
          exclude={cart.sales.map((s) => s.id)}
          onClose={close}
          onPick={(p) => {
            setCart((x) =>
              x.sales.length >= MAX_SALES
                ? x
                : { ...x, sales: [...x.sales, { id: p.id, name: p.name, manual: p.manual }] },
            );
            close();
          }}
        />
      )}
      {dialog === "serial" && shown?.useSerial && (
        <SerialDialog
          name={shown.name}
          need={
            Number(shown.units.find((u) => u.id === shown.itemUnitId)?.conversion ?? 1) === 1
              ? null
              : serialNeedOf(shown)
          }
          value={shown.serials ?? []}
          source={{ kind: "stock", itemId: shown.itemId, warehouseId }}
          onChange={(list) =>
            setCart((c) => ({ ...c, rows: c.rows.map((r, x) => (x === at ? withSerials(r, list) : r)) }))
          }
          onClose={close}
        />
      )}
      {dialog === "pay" && quote && (
        <PayDialog
          total={quote.total}
          customer={cart.customer}
          banks={banks}
          wallets={wallets}
          busy={paying.busy}
          error={paying.error}
          onPay={doPay}
          onClose={close}
        />
      )}
      {dialog === "paid" && paid && <PaidDialog paid={paid} autoPrint={autoPrint} onClose={close} />}
      {dialog === "hold" && (
        <HoldDialog note={cart.note} busy={holding.busy} error={holding.error} onHold={doHold} onClose={close} />
      )}
      {dialog === "held" && <HeldDialog onResume={resume} onChanged={setHeld} onClose={close} />}
    </div>
  );
}
