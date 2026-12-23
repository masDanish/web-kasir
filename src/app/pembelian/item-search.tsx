"use client";

import { useEffect, useId, useState } from "react";
import { ScanBarcode } from "lucide-react";
import { TxImage } from "@/components/view-options";

/** info = keterangan di daftar; imageVersion hanya dikirim layar yang menampilkan gambar; exact = barcode atau kode persis. */
type Found = {
  itemId: number;
  code: string;
  name: string;
  units: { name: string }[];
  blocked: string | null;
  info?: string;
  extra?: string;
  defaultUnitId?: number | null;
  unitId?: number;
  imageVersion?: number | null;
  exact?: boolean;
};

const load = async <T extends Found>(endpoint: string, q: string, signal?: AbortSignal): Promise<T[]> => {
  const res = await fetch(`${endpoint}${endpoint.includes("?") ? "&" : "?"}q=${encodeURIComponent(q)}`, { signal });
  if (!res.ok)
    throw new Error(((await res.json().catch(() => ({}))) as { message?: string }).message ?? "Gagal mencari item.");
  return ((await res.json()) as { items: T[] }).items;
};

/** Cari atau pindai item, lalu Enter. Daftar tampil di bawah isian. */
export function ItemSearch<T extends Found>({
  inputRef,
  onPick,
  endpoint,
}: {
  inputRef: React.RefObject<HTMLInputElement | null>;
  onPick: (item: T) => void;
  endpoint: string;
}) {
  const listId = useId();
  const [q, setQ] = useState("");
  const [found, setFound] = useState<{ q: string; items: T[] }>({ q: "", items: [] });
  const [cursor, setCursor] = useState(0);
  const [message, setMessage] = useState<string | null>(null);
  const text = q.trim();
  const items = text && found.q === text ? found.items : [];

  useEffect(() => {
    if (!text) return;
    const ctrl = new AbortController();
    const t = setTimeout(() => {
      load<T>(endpoint, text, ctrl.signal)
        .then((r) => {
          setFound({ q: text, items: r });
          setCursor(0);
          setMessage(r.length === 0 ? `"${text}" tidak ditemukan.` : null);
        })
        .catch((e: Error) => {
          if (e.name !== "AbortError") setMessage(e.message);
        });
    }, 180);
    return () => {
      clearTimeout(t);
      ctrl.abort();
    };
  }, [text, endpoint]);

  const pick = (item: T | undefined) => {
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
      const r = await load<T>(endpoint, text);
      setFound({ q: text, items: r });
      setCursor(0);
      if (r.length === 1 || r[0]?.exact) pick(r[0]);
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
        <input
          ref={inputRef}
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setMessage(null);
          }}
          onKeyDown={onKey}
          maxLength={100}
          autoComplete="off"
          placeholder="Tambah barang: pindai barcode, atau ketik kode / nama"
          className="ipos-input"
          style={{ paddingLeft: 38 }}
          role="combobox"
          aria-label="Tambah barang"
          aria-expanded={items.length > 0}
          aria-controls={listId}
          aria-activedescendant={items[cursor] ? `${listId}-${cursor}` : undefined}
        />
      </div>
      {message && (
        <p className="ipos-danger-text mt-2" role="alert">
          {message}
        </p>
      )}
      {items.length > 0 && (
        <ul className="ipos-palette-list ipos-buy-results" id={listId} role="listbox">
          {items.map((it, i) => (
            <li
              key={`${it.itemId}-${it.unitId ?? it.defaultUnitId ?? 0}`}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={i === cursor}
            >
              <button
                type="button"
                tabIndex={-1}
                className="ipos-palette-row ipos-palette-button"
                data-active={i === cursor}
                onMouseEnter={() => setCursor(i)}
                onClick={() => pick(it)}
              >
                {it.imageVersion !== undefined && (
                  <TxImage itemId={it.itemId} version={it.imageVersion} name={it.name} />
                )}
                <span style={{ minWidth: 0, flex: 1, textAlign: "left" }}>
                  <strong>{it.name}</strong>
                  <small>
                    {it.code} · {it.blocked ?? it.info ?? it.units.map((u) => u.name).join(", ")}
                    {it.extra && ` · ${it.extra}`}
                  </small>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
