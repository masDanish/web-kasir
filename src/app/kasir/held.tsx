"use client";

import { useEffect, useRef, useState } from "react";
import { Trash2 } from "lucide-react";
import type { HeldRow } from "@/lib/pos/pos-held";
import { useLimited } from "@/components/limits";
import { dropHeld } from "./actions";
import { PosDialog } from "./picker";

/** Tahan keranjang: nama atau nomor meja boleh kosong. */
export function HoldDialog({
  note,
  busy,
  error,
  onHold,
  onClose,
}: {
  note: string;
  busy: boolean;
  error: string | null;
  onHold: (note: string) => void;
  onClose: () => void;
}) {
  const [text, setText] = useState(note);
  return (
    <PosDialog label="Tahan transaksi" onClose={onClose}>
      <form
        className="ipos-pos-form"
        onSubmit={(e) => {
          e.preventDefault();
          if (!busy) onHold(text.trim());
        }}
      >
        <h2>Tahan transaksi</h2>
        <label className="ipos-field">
          <span>Nama atau nomor meja (boleh kosong)</span>
          <input
            autoFocus
            className="ipos-input"
            value={text}
            maxLength={60}
            autoComplete="off"
            onChange={(e) => setText(e.target.value)}
          />
        </label>
        {error && (
          <p className="ipos-danger-text" role="alert">
            {error}
          </p>
        )}
        <div className="flex justify-end gap-3">
          <button type="button" className="ipos-btn" onClick={onClose}>
            Batal
          </button>
          <button type="submit" className="ipos-btn ipos-btn-primary" disabled={busy}>
            {busy ? "Menyimpan..." : "Tahan"}
          </button>
        </div>
      </form>
    </PosDialog>
  );
}

/** Daftar transaksi ditahan. Enter melanjutkan, Delete dua kali menghapus. */
export function HeldDialog({
  onResume,
  onChanged,
  onClose,
}: {
  onResume: (id: number) => Promise<string | null>;
  onChanged: (count: number) => void;
  onClose: () => void;
}) {
  const [rows, setRows] = useState<HeldRow[] | null>(null);
  const [cursor, setCursor] = useState(0);
  const [asking, setAsking] = useState<number | null>(null); // id yang menunggu konfirmasi hapus
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);
  const dropLocked = useLimited("kasirhapus");

  useEffect(() => {
    listRef.current?.focus();
    const ctrl = new AbortController();
    fetch("/api/kasir/tahan", { signal: ctrl.signal })
      .then(async (res) => {
        if (!res.ok) throw new Error();
        setRows(((await res.json()) as { rows: HeldRow[] }).rows);
      })
      .catch((e: Error) => {
        if (e.name !== "AbortError") setError("Gagal memuat transaksi ditahan.");
      });
    return () => ctrl.abort();
  }, []);

  const run = async (fn: () => Promise<string | null>) => {
    setBusy(true);
    try {
      setError(await fn());
    } catch {
      setError("Gagal menghubungi server. Coba lagi.");
    }
    setBusy(false);
  };
  const drop = (id: number) =>
    run(async () => {
      setAsking(null);
      const r = await dropHeld(id);
      if (!r.ok) return r.message;
      const next = (rows ?? []).filter((x) => x.id !== id);
      setRows(next);
      setCursor(0);
      onChanged(next.length);
      return null;
    });

  const onKey = (e: React.KeyboardEvent) => {
    if (!rows?.length || busy || e.target !== listRef.current) return;
    if (e.key === "ArrowDown") setCursor((c) => (c + 1) % rows.length);
    else if (e.key === "ArrowUp") setCursor((c) => (c - 1 + rows.length) % rows.length);
    else if (e.key === "Enter") run(() => onResume(rows[cursor].id));
    else if (e.key === "Delete" && !dropLocked) {
      if (asking === rows[cursor].id) drop(rows[cursor].id);
      else return setAsking(rows[cursor].id);
    } else return;
    e.preventDefault();
    if (e.key.startsWith("Arrow")) setAsking(null);
  };

  return (
    <PosDialog label="Transaksi ditahan" onClose={onClose}>
      <div className="ipos-pos-form">
        <h2>Transaksi ditahan</h2>
        {error && (
          <p className="ipos-danger-text" role="alert">
            {error}
          </p>
        )}
      </div>
      <div
        ref={listRef}
        tabIndex={0}
        className="ipos-palette-list ipos-pos-held"
        aria-label="Daftar transaksi ditahan"
        onKeyDown={onKey}
      >
        {rows === null && !error && <p className="ipos-palette-hint">Memuat...</p>}
        {rows?.length === 0 && <p className="ipos-palette-hint">Tidak ada transaksi ditahan.</p>}
        {rows?.map((r, i) => (
          <div key={r.id} className="ipos-palette-row" data-active={i === cursor} onMouseEnter={() => setCursor(i)}>
            <button
              type="button"
              className="ipos-pos-held-main"
              disabled={busy}
              onClick={() => run(() => onResume(r.id))}
            >
              <strong>{[r.note, r.customer].filter(Boolean).join(" · ") || "Tanpa nama"}</strong>
              <small>
                {new Date(r.date).toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit" })} · {r.items}
              </small>
            </button>
            <b>{Number(r.total).toLocaleString("id-ID", { maximumFractionDigits: 2 })}</b>
            <button
              type="button"
              className={asking === r.id ? "ipos-btn ipos-btn-danger" : "ipos-icon-btn ipos-icon-danger"}
              aria-label={asking === r.id ? "Ya, hapus" : "Hapus"}
              disabled={busy || dropLocked}
              onClick={() => (asking === r.id ? drop(r.id) : setAsking(r.id))}
            >
              {asking === r.id ? "Yakin hapus?" : <Trash2 size={15} />}
            </button>
          </div>
        ))}
      </div>
      <div className="ipos-palette-foot">
        <span>↑↓ pilih</span>
        <span>Enter lanjutkan</span>
        <span>Del dua kali hapus</span>
        <span>Esc tutup</span>
      </div>
    </PosDialog>
  );
}
