"use client";

import { useEffect, useId, useState } from "react";
import { ScanBarcode } from "lucide-react";
import type { PurchaseItem } from "@/lib/purchase-catalog";

const load = async (q: string, signal?: AbortSignal): Promise<PurchaseItem[]> => {
  const res = await fetch(`/api/pembelian/item?q=${encodeURIComponent(q)}`, { signal });
  if (!res.ok) throw new Error(((await res.json().catch(() => ({}))) as { message?: string }).message ?? "Gagal mencari item.");
  return ((await res.json()) as { items: PurchaseItem[] }).items;
};

/** Cari atau pindai item, lalu Enter. Daftar tampil di bawah isian. */
export function ItemSearch({ inputRef, onPick }: { inputRef: React.RefObject<HTMLInputElement | null>; onPick: (item: PurchaseItem) => void }) {
  const listId = useId();
  const [q, setQ] = useState("");
  const [found, setFound] = useState<{ q: string; items: PurchaseItem[] }>({ q: "", items: [] });
  const [cursor, setCursor] = useState(0);
  const [message, setMessage] = useState<string | null>(null);
  const text = q.trim();
  const items = text && found.q === text ? found.items : [];

  useEffect(() => {
    if (!text) return;
    const ctrl = new AbortController();
    const t = setTimeout(() => {
      load(text, ctrl.signal).then((r) => {
        setFound({ q: text, items: r });
        setCursor(0);
        setMessage(r.length === 0 ? `"${text}" tidak ditemukan.` : null);
      }).catch((e: Error) => { if (e.name !== "AbortError") setMessage(e.message); });
    }, 180);
    return () => {
      clearTimeout(t);
      ctrl.abort();
    };
  }, [text]);

  const pick = (item: PurchaseItem | undefined) => {
    if (!item) return;
    if (item.blocked) return setMessage(`${item.code}: ${item.blocked}.`);
    setQ("");
    setMessage(null);
    onPick(item);
  };
  const enter = async () => {
    if (!text) return;
    if (found.q === text) return pick(items[cursor]);
    // scanner lebih cepat daripada daftar: cari langsung, dan hanya pilih bila hasilnya satu
    try {
      const r = await load(text);
      setFound({ q: text, items: r });
      setCursor(0);
      if (r.length === 1) pick(r[0]);
      else if (r.length === 0) setMessage(`"${text}" tidak ditemukan.`);
    } catch (e) {
      setMessage((e as Error).message);
    }
  };
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown" && items.length) setCursor((c) => (c + 1) % items.length);
    else if (e.key === "ArrowUp" && items.length) setCursor((c) => (c - 1 + items.length) % items.length);
    else if (e.key === "Escape" && q) setQ("");
    else if (e.key === "Enter") void enter();
    else return;
    e.preventDefault();
  };

  return (
    <div className="ipos-buy-search">
      <div className="relative">
        <ScanBarcode size={17} className="ipos-search-icon" />
        <input ref={inputRef} value={q} onChange={(e) => { setQ(e.target.value); setMessage(null); }} onKeyDown={onKey} maxLength={100} autoComplete="off"
          placeholder="Tambah barang: pindai barcode, atau ketik kode / nama" className="ipos-input" style={{ paddingLeft: 38 }}
          role="combobox" aria-label="Tambah barang" aria-expanded={items.length > 0} aria-controls={listId} aria-activedescendant={items[cursor] ? `${listId}-${cursor}` : undefined} />
      </div>
      {message && <p className="ipos-danger-text mt-2" role="alert">{message}</p>}
      {items.length > 0 && (
        <ul className="ipos-palette-list ipos-buy-results" id={listId} role="listbox">
          {items.map((it, i) => (
            <li key={it.itemId} id={`${listId}-${i}`} role="option" aria-selected={i === cursor}>
              <button type="button" tabIndex={-1} className="ipos-palette-row ipos-palette-button" data-active={i === cursor} onMouseEnter={() => setCursor(i)} onClick={() => pick(it)}>
                <span style={{ minWidth: 0, flex: 1, textAlign: "left" }}><strong>{it.name}</strong><small>{it.code} · {it.blocked ?? it.units.map((u) => u.name).join(", ")}</small></span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
