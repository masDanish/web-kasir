"use client";

import { useEffect, useState } from "react";
import { LoaderCircle, Search } from "lucide-react";
import type { PurchaseItem } from "@/lib/purchase/purchase-catalog";
import { PosDialog } from "../kasir/picker";

type Row = { item: PurchaseItem; stock: string; minimum: string; unit: string; supplier: string | null };
const angka = (v: string) => Number(v).toLocaleString("id-ID", { maximumFractionDigits: 4 });

/** Pilih barang yang stoknya sudah di bawah atau tepat di stok minimum. Seperti di iPOS, jumlah usulannya = stok minimum. */
export function LowStockDialog({
  warehouseId,
  supplier,
  taken,
  onPick,
  onClose,
}: {
  warehouseId: number;
  supplier: { id: number; name: string } | null;
  taken: number[]; // item yang sudah ada di pesanan
  onPick: (rows: { item: PurchaseItem; qty: string }[]) => void;
  onClose: () => void;
}) {
  const [q, setQ] = useState("");
  const [only, setOnly] = useState(false);
  const [found, setFound] = useState<{ rows: Row[]; more: boolean; error: string | null } | null>(null);
  const [chosen, setChosen] = useState<Set<number>>(new Set());

  useEffect(() => {
    const ctrl = new AbortController();
    const t = setTimeout(async () => {
      const p = new URLSearchParams({
        gudang: String(warehouseId),
        q,
        ...(only && supplier && { supplier: String(supplier.id) }),
      });
      try {
        const res = await fetch(`/api/pembelian/stok-minimum?${p}`, { signal: ctrl.signal });
        const body = (await res.json()) as { rows: Row[]; more: boolean; message?: string };
        setFound(res.ok ? { ...body, error: null } : { rows: [], more: false, error: body.message ?? "Gagal memuat." });
      } catch (e) {
        if ((e as Error).name !== "AbortError") setFound({ rows: [], more: false, error: "Gagal menghubungi server." });
      }
    }, 250);
    return () => {
      clearTimeout(t);
      ctrl.abort();
    };
  }, [q, only, supplier, warehouseId]);

  const rows = (found?.rows ?? []).filter((r) => !taken.includes(r.item.itemId));
  const picked = rows.filter((r) => chosen.has(r.item.itemId));
  const toggle = (id: number) =>
    setChosen((old) => {
      const next = new Set(old);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  return (
    <PosDialog label="Isi dari stok minimum" onClose={onClose}>
      <div className="ipos-palette-input">
        <Search size={18} />
        <input
          autoFocus
          value={q}
          maxLength={100}
          placeholder="Kode atau nama barang"
          aria-label="Cari barang"
          onChange={(e) => setQ(e.target.value)}
        />
      </div>
      <div className="flex flex-col gap-3 p-4">
        <div className="flex flex-wrap items-center gap-4">
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={rows.length > 0 && picked.length === rows.length}
              onChange={(e) => setChosen(new Set(e.target.checked ? rows.map((r) => r.item.itemId) : []))}
            />
            Pilih semua
          </label>
          {supplier && (
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={only} onChange={(e) => setOnly(e.target.checked)} /> Hanya barang{" "}
              {supplier.name}
            </label>
          )}
        </div>
        <div className="ipos-table-wrap ipos-table-scroll" style={{ maxHeight: "45vh", overflowY: "auto" }}>
          <table className="ipos-table" style={{ minWidth: 0 }} aria-label="Barang di stok minimum">
            <thead>
              <tr>
                <th>Pilih</th>
                <th>Item</th>
                <th className="text-right">Stok</th>
                <th className="text-right">Minimum</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.item.itemId}>
                  <td>
                    <input
                      type="checkbox"
                      aria-label={`Pilih ${r.item.name}`}
                      checked={chosen.has(r.item.itemId)}
                      onChange={() => toggle(r.item.itemId)}
                    />
                  </td>
                  <td>
                    {r.item.name}{" "}
                    <small className="ipos-muted block">
                      {r.item.code}
                      {r.supplier && ` · ${r.supplier}`}
                    </small>
                  </td>
                  <td className="num">{angka(r.stock)}</td>
                  <td className="num">
                    {angka(r.minimum)} {r.unit}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {found === null ? (
            <p className="ipos-muted p-3">
              <LoaderCircle size={14} className="ipos-spin" /> Memuat...
            </p>
          ) : (
            rows.length === 0 && (
              <p className="ipos-muted p-3">{found.error ?? "Tidak ada barang yang perlu dipesan di gudang ini."}</p>
            )
          )}
        </div>
        {found?.more && <p className="ipos-muted">Hanya 200 barang pertama. Persempit pencariannya.</p>}
        <div className="flex justify-end gap-3">
          <button type="button" className="ipos-btn" onClick={onClose}>
            Tutup
          </button>
          <button
            type="button"
            className="ipos-btn ipos-btn-primary"
            disabled={picked.length === 0}
            onClick={() => onPick(picked.map((r) => ({ item: r.item, qty: r.minimum })))}
          >
            Masukkan {picked.length || ""} barang
          </button>
        </div>
      </div>
    </PosDialog>
  );
}
