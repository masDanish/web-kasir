"use client";

import { Unless } from "@/components/limits";
import { useId, useRef, useState } from "react";
import { LoaderCircle, Save } from "lucide-react";
import { EmptyRow } from "@/components/list-parts";
import { inputClass } from "@/components/field";
import { ItemImage } from "@/components/item-image";
import type { StockItem } from "@/lib/stock/stock-catalog";
import { readQty } from "../../pembelian/input";
import { ItemSearch } from "../../pembelian/item-search";
import { AccountOptions, type AccountOption } from "../../keuangan/cash-form";
import { simpanPindai } from "./actions";

const angka = (v: string | number) => Number(v).toLocaleString("id-ID", { maximumFractionDigits: 4 });
/** Seperti readQty, tetapi 0 sah: barangnya memang habis. */
const readCount = (t: string) => (/^0+([.,]0{1,4})?$/.test(t.trim()) ? "0" : readQty(t));
const newKey = () => crypto.randomUUID();

type Saved = { key: string; code: string; name: string; unit: string; qty: string; diff: string; message: string };

/**
 * Opname pindai seperti "Opname Item: Scan opname dan simpan" di iPOS: pindai barang, lihat stok buku, isi jumlah fisik,
 * lalu Simpan Opname langsung memposting selisihnya. Barang berseri dihitung lewat lembar opname.
 */
export function ScanOpname({
  warehouses,
  accounts,
}: {
  warehouses: { id: number; name: string }[];
  accounts: AccountOption[];
}) {
  const uid = useId();
  const searchRef = useRef<HTMLInputElement>(null);
  const qtyRef = useRef<HTMLInputElement>(null);
  const [warehouseId, setWarehouseId] = useState(warehouses[0]?.id ?? 0);
  const [accountId, setAccountId] = useState("");
  const [item, setItem] = useState<StockItem | null>(null);
  const [unitId, setUnitId] = useState(0);
  const [book, setBook] = useState<string | null>(null); // stok buku, satuan dasar
  const [qty, setQty] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<Saved[]>([]);
  const key = useRef(newKey());

  const unit = item?.units.find((u) => u.id === unitId);
  const count = readCount(qty);
  const diff = count !== null && book !== null && unit ? Number(count) * Number(unit.conversion) - Number(book) : null;

  async function loadBook(w: number, unitRowId: number) {
    setBook(null);
    const res = await fetch("/api/persediaan/hitung", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ type: "ITEM_OUT", warehouseId: w, lines: [{ itemUnitId: unitRowId, qty: "1" }] }),
    }).catch(() => null);
    const body = res?.ok ? ((await res.json()) as { lines: { stock: string }[] }) : null;
    if (!body) return setError("Stok buku tidak bisa dimuat. Coba pilih barangnya lagi.");
    setBook(body.lines[0].stock);
  }

  function pick(found: StockItem) {
    setError(null);
    if (found.blocked) return setError(`${found.code} ${found.name}: ${found.blocked}.`);
    if (found.useSerial)
      return setError(
        `${found.code} memakai nomor seri. Hitung barang berseri lewat lembar opname supaya nomornya dicatat.`,
      );
    setItem(found);
    setUnitId(found.defaultUnitId);
    setQty("");
    key.current = newKey();
    void loadBook(warehouseId, found.defaultUnitId);
    setTimeout(() => qtyRef.current?.focus(), 0);
  }

  function changeWarehouse(id: number) {
    setWarehouseId(id);
    if (item) void loadBook(id, unitId);
  }

  async function save() {
    if (!item || !unit) return setError("Pindai atau pilih barang dulu.");
    if (count === null) return setError("Jumlah fisik belum benar. Contoh: 12 atau 0.");
    setBusy(true);
    setError(null);
    const res = await simpanPindai({
      clientKey: key.current,
      warehouseId,
      itemUnitId: unit.id,
      qty: count,
      counterAccountId: accountId || null,
    }).catch(() => ({ ok: false as const, message: "Koneksi terputus. Periksa Data Opname sebelum menyimpan lagi." }));
    setBusy(false);
    if (!res.ok) return setError(res.message);
    setSaved((s) => [
      {
        key: key.current,
        code: item.code,
        name: item.name,
        unit: unit.name,
        qty: count,
        diff: res.diff,
        message: res.message,
      },
      ...s,
    ]);
    setItem(null);
    setBook(null);
    setQty("");
    key.current = newKey();
    searchRef.current?.focus();
  }

  return (
    <>
      <section className="ipos-card">
        <div className="ipos-card-body flex flex-col gap-4">
          <div className="ipos-form-grid">
            <label className="ipos-field" htmlFor={`${uid}-gudang`}>
              <span>Gudang</span>
              <select
                id={`${uid}-gudang`}
                className={inputClass}
                value={warehouseId}
                onChange={(e) => changeWarehouse(Number(e.target.value))}
              >
                {warehouses.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.name}
                  </option>
                ))}
              </select>
            </label>
            <Unless limit="akun">
              <label className="ipos-field" htmlFor={`${uid}-akun`}>
                <span>Akun selisih</span>
                <select
                  id={`${uid}-akun`}
                  className={inputClass}
                  value={accountId}
                  onChange={(e) => setAccountId(e.target.value)}
                >
                  <option value="">Setting Perkiraan (selisih opname)</option>
                  <AccountOptions accounts={accounts} />
                </select>
              </label>
            </Unless>
          </div>
          <p className="ipos-muted">Stok dihitung sampai saat disimpan. Tiap Simpan Opname langsung mengubah stok.</p>
          <ItemSearch<StockItem>
            endpoint={`/api/persediaan/item?gudang=${warehouseId}`}
            inputRef={searchRef}
            onPick={pick}
          />
          {item && unit && (
            <div className="flex flex-wrap items-end gap-4">
              <div className="ipos-sales-item">
                <ItemImage itemId={item.itemId} version={item.imageVersion} name={item.name} size={44} />
                <div>
                  {item.name}
                  <small className="ipos-muted block">{item.code}</small>
                </div>
              </div>
              <label className="ipos-field" htmlFor={`${uid}-satuan`}>
                <span>Satuan</span>
                <select
                  id={`${uid}-satuan`}
                  className={inputClass}
                  value={unitId}
                  onChange={(e) => setUnitId(Number(e.target.value))}
                >
                  {item.units.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.name}
                      {Number(u.conversion) !== 1 && ` (isi ${angka(u.conversion)})`}
                    </option>
                  ))}
                </select>
              </label>
              <div className="ipos-field">
                <span>Buku</span>
                <b>{book === null ? "…" : `${angka(book)} ${item.baseUnit}`}</b>
              </div>
              <label className="ipos-field" htmlFor={`${uid}-fisik`}>
                <span>Fisik</span>
                <input
                  id={`${uid}-fisik`}
                  ref={qtyRef}
                  className={`${inputClass} ipos-buy-qty`}
                  inputMode="decimal"
                  maxLength={14}
                  value={qty}
                  aria-invalid={qty !== "" && count === null}
                  onChange={(e) => setQty(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      void save();
                    }
                  }}
                />
              </label>
              <div className="ipos-field">
                <span>Selisih</span>
                <b className={diff !== null && diff < 0 ? "ipos-danger-text" : undefined}>
                  {diff === null ? "-" : `${diff > 0 ? "+" : ""}${angka(diff)} ${item.baseUnit}`}
                </b>
              </div>
              <button type="button" className="ipos-btn ipos-btn-primary" disabled={busy} onClick={() => void save()}>
                {busy ? <LoaderCircle size={14} className="animate-spin" /> : <Save size={14} />} Simpan Opname
              </button>
            </div>
          )}
          {error && (
            <p className="ipos-danger-text" role="alert">
              {error}
            </p>
          )}
        </div>
      </section>
      <section className="ipos-card">
        <div className="ipos-card-title">Tersimpan di layar ini</div>
        <div className="ipos-card-body">
          <div className="ipos-table-wrap ipos-table-scroll">
            <table className="ipos-table" aria-label="Opname tersimpan">
              <thead>
                <tr>
                  <th>Item</th>
                  <th className="text-right">Fisik</th>
                  <th className="text-right">Selisih (satuan dasar)</th>
                  <th>Keterangan</th>
                </tr>
              </thead>
              <tbody aria-live="polite">
                {saved.length === 0 ? (
                  <EmptyRow span={4}>Belum ada barang yang disimpan.</EmptyRow>
                ) : (
                  saved.map((s) => (
                    <tr key={s.key}>
                      <td>
                        {s.name}
                        <small className="ipos-muted block">{s.code}</small>
                      </td>
                      <td className="num">
                        {angka(s.qty)} {s.unit}
                      </td>
                      <td className={`num ${Number(s.diff) < 0 ? "ipos-danger-text" : ""}`}>
                        {Number(s.diff) > 0 ? "+" : ""}
                        {angka(s.diff)}
                      </td>
                      <td>{s.message}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </section>
    </>
  );
}
