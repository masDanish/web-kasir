"use client";

import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Search } from "lucide-react";

/** manual: sales yang komisinya diketik di transaksi */
export type PickRow = { id: number; name: string; info: string; manual?: boolean };

/** Dialog di atas layar kasir. Esc menutup; Tab tetap di dalam dialog. */
export function PosDialog({
  label,
  onClose,
  children,
}: {
  label: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  const boxRef = useRef<HTMLDivElement>(null);
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      onClose();
    }
    if (e.key !== "Tab") return;
    const els = [
      ...(boxRef.current?.querySelectorAll<HTMLElement>("input, select, textarea, button:not([tabindex='-1'])") ?? []),
    ].filter((x) => !x.hasAttribute("disabled"));
    const first = els[0];
    const last = els.at(-1);
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last?.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first?.focus();
    }
  };
  return createPortal(
    <div
      className="ipos-palette-overlay"
      role="presentation"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={boxRef}
        className="ipos-palette"
        role="dialog"
        aria-modal="true"
        aria-label={label}
        onKeyDown={onKeyDown}
      >
        {children}
      </div>
    </div>,
    document.body,
  );
}

/** Pilih satu baris dengan mengetik, panah, dan Enter. */
export function Picker({
  label,
  kind,
  endpoint = "/api/kasir/pilihan",
  exclude = [],
  onPick,
  onClose,
}: {
  label: string;
  kind: "pelanggan" | "sales" | "supplier";
  /** alamat pencarian; tiap modul punya pemeriksaan hak aksesnya sendiri */
  endpoint?: string;
  exclude?: number[];
  onPick: (row: PickRow) => void;
  onClose: () => void;
}) {
  const listId = useId();
  const [q, setQ] = useState("");
  const [found, setFound] = useState<{ q: string | null; rows: PickRow[]; error: boolean }>({
    q: null,
    rows: [],
    error: false,
  });
  const [cursor, setCursor] = useState(0);
  const rows = found.rows.filter((r) => !exclude.includes(r.id));
  const ready = found.q === q;

  useEffect(() => {
    const ctrl = new AbortController();
    const t = setTimeout(
      async () => {
        try {
          const res = await fetch(`${endpoint}?jenis=${kind}&q=${encodeURIComponent(q)}`, { signal: ctrl.signal });
          if (!res.ok) throw new Error(String(res.status));
          setFound({ q, rows: ((await res.json()) as { rows: PickRow[] }).rows, error: false });
          setCursor(0);
        } catch (e) {
          if ((e as Error).name !== "AbortError") setFound({ q, rows: [], error: true });
        }
      },
      q ? 180 : 0,
    );
    return () => {
      clearTimeout(t);
      ctrl.abort();
    };
  }, [q, kind, endpoint]);

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown" && rows.length) setCursor((c) => (c + 1) % rows.length);
    else if (e.key === "ArrowUp" && rows.length) setCursor((c) => (c - 1 + rows.length) % rows.length);
    else if (e.key === "Enter") {
      // hanya bila daftar sudah sesuai ketikan, agar tidak salah pilih
      if (ready && rows[cursor]) onPick(rows[cursor]);
    } else return;
    e.preventDefault();
  };

  return (
    <PosDialog label={label} onClose={onClose}>
      <div className="ipos-palette-input">
        <Search size={18} />
        <input
          autoFocus
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={onKey}
          placeholder={`${label}: ketik kode, nama, atau telepon`}
          maxLength={100}
          role="combobox"
          aria-expanded={rows.length > 0}
          aria-controls={listId}
          aria-activedescendant={rows[cursor] ? `${listId}-${cursor}` : undefined}
          aria-label={label}
        />
        <kbd className="ipos-kbd">Esc</kbd>
      </div>
      {found.error && <p className="ipos-palette-hint">Gagal memuat. Coba ketik lagi.</p>}
      {ready && !found.error && rows.length === 0 && <p className="ipos-palette-hint">Tidak ada yang cocok.</p>}
      <ul className="ipos-palette-list" id={listId} role="listbox">
        {rows.map((r, i) => (
          <li key={r.id} id={`${listId}-${i}`} role="option" aria-selected={i === cursor}>
            <button
              type="button"
              tabIndex={-1}
              className="ipos-palette-row ipos-palette-button"
              data-active={i === cursor}
              onMouseEnter={() => setCursor(i)}
              onClick={() => onPick(r)}
            >
              <span style={{ minWidth: 0, flex: 1, textAlign: "left" }}>
                <strong>{r.name}</strong>
                <small>{r.info}</small>
              </span>
            </button>
          </li>
        ))}
      </ul>
      <div className="ipos-palette-foot">
        <span>↑↓ pilih</span>
        <span>Enter gunakan</span>
      </div>
    </PosDialog>
  );
}
