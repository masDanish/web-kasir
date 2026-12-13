"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { Search } from "lucide-react";
import { ItemImage } from "@/components/item-image";

type Hit = {
  itemId: number;
  code: string;
  name: string;
  type: string;
  baseUnit: string | null;
  scannedUnit: string | null;
  imageVersion: number | null;
  rank: string;
};

const TYPE: Record<string, string> = {
  GOODS: "Barang",
  SERVICE: "Jasa",
  ASSEMBLY: "Rakitan",
  NON_INVENTORY: "Non Inventory",
};

/** Pintasan Ctrl+K: cari item dari halaman mana pun, lalu buka daftar item yang sudah terfilter. */
export function QuickFind() {
  const router = useRouter();
  const listId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [items, setItems] = useState<Hit[]>([]);
  const [state, setState] = useState<"idle" | "loading" | "error">("idle");
  const [cursor, setCursor] = useState(0);
  const query = q.trim();

  const close = useCallback(() => {
    setOpen(false);
    setQ("");
    setItems([]);
    setState("idle");
    setCursor(0);
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setOpen((v) => !v);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    if (!open) return;
    inputRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") close();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, close]);

  useEffect(() => {
    if (!open || !query) return;
    const ctrl = new AbortController();
    const t = setTimeout(async () => {
      setState("loading");
      try {
        const res = await fetch(`/api/item/cari?q=${encodeURIComponent(query)}`, { signal: ctrl.signal });
        if (!res.ok) throw new Error(String(res.status));
        const data = (await res.json()) as { items: Hit[] };
        setItems(data.items);
        setCursor(0);
        setState("idle");
      } catch (e) {
        if ((e as Error).name !== "AbortError") setState("error");
      }
    }, 250);
    return () => {
      clearTimeout(t);
      ctrl.abort();
    };
  }, [open, query]);

  const choose = (hit: Hit) => {
    close();
    router.push(`/item?q=${encodeURIComponent(hit.code)}`);
  };

  const onInputKey = (event: React.KeyboardEvent) => {
    if (event.key === "ArrowDown" && items.length) {
      event.preventDefault();
      setCursor((c) => (c + 1) % items.length);
    } else if (event.key === "ArrowUp" && items.length) {
      event.preventDefault();
      setCursor((c) => (c - 1 + items.length) % items.length);
    } else if (event.key === "Enter" && items[cursor]) {
      event.preventDefault();
      choose(items[cursor]);
    }
  };

  return (
    <>
      <button
        type="button"
        className="ipos-search-trigger"
        onClick={() => setOpen(true)}
        aria-label="Cari item (Ctrl+K)"
      >
        <Search size={15} />
        <span>Cari item...</span>
        <kbd className="ipos-kbd">Ctrl K</kbd>
      </button>

      {open &&
        createPortal(
          <div
            className="ipos-palette-overlay"
            role="presentation"
            onMouseDown={(e) => {
              if (e.target === e.currentTarget) close();
            }}
          >
            <div className="ipos-palette" role="dialog" aria-modal="true" aria-label="Cari item">
              <div className="ipos-palette-input">
                <Search size={18} />
                <input
                  ref={inputRef}
                  value={q}
                  onChange={(e) => {
                    setQ(e.target.value);
                    setItems([]);
                    setState("idle");
                  }}
                  onKeyDown={onInputKey}
                  placeholder="Kode, nama, atau barcode item"
                  maxLength={100}
                  role="combobox"
                  aria-expanded={items.length > 0}
                  aria-controls={listId}
                  aria-activedescendant={items[cursor] ? `${listId}-${cursor}` : undefined}
                  aria-label="Cari item"
                />
                <kbd className="ipos-kbd">Esc</kbd>
              </div>

              {!query && <p className="ipos-palette-hint">Ketik kode, nama, atau barcode untuk mencari item.</p>}
              {query && state === "loading" && items.length === 0 && (
                <p className="ipos-palette-hint">Mencari item...</p>
              )}
              {state === "error" && <p className="ipos-palette-hint">Pencarian gagal. Coba lagi.</p>}
              {query && state === "idle" && items.length === 0 && (
                <p className="ipos-palette-hint">Tidak ada item yang cocok.</p>
              )}

              {items.length > 0 && (
                <ul className="ipos-palette-list" id={listId} role="listbox">
                  {items.map((it, i) => (
                    <li key={it.itemId} id={`${listId}-${i}`} role="option" aria-selected={i === cursor}>
                      <button
                        type="button"
                        className="ipos-palette-row ipos-palette-button"
                        data-active={i === cursor}
                        onMouseEnter={() => setCursor(i)}
                        onClick={() => choose(it)}
                      >
                        <ItemImage itemId={it.itemId} version={it.imageVersion} name={it.name} size={34} />
                        <span style={{ minWidth: 0, flex: 1, textAlign: "left" }}>
                          <strong>{it.name}</strong>
                          <small>
                            <span className="font-mono">{it.code}</span> · {TYPE[it.type] ?? it.type} ·{" "}
                            {it.scannedUnit ?? it.baseUnit ?? "-"}
                            {it.rank === "barcode" && " · cocok barcode"}
                          </small>
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}

              <div className="ipos-palette-foot">
                <span>↑↓ pilih</span>
                <span>Enter buka di daftar item</span>
              </div>
            </div>
          </div>,
          // di-portal ke body: topbar memakai backdrop-filter sehingga elemen fixed di dalamnya terkurung
          document.body,
        )}
    </>
  );
}
