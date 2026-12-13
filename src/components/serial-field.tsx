"use client";

import { useEffect, useId, useState } from "react";
import { Barcode, Check, Plus, X } from "lucide-react";
import { PosDialog } from "@/app/kasir/picker";

/** type = barang masuk, nomor diketik atau dipindai. stock = pilih dari gudang. list = pilih dari daftar yang sudah diketahui. */
export type SerialSource =
  { kind: "type" } | { kind: "stock"; itemId: number; warehouseId: number } | { kind: "list"; options: string[] };

/** Jumlah serial yang diperlukan. null bila jumlah barang belum benar atau bukan bilangan bulat dalam satuan dasar. */
export function serialNeed(qty: string | null, conversion: string | undefined): number | null {
  const n = Math.round(Number(qty ?? NaN) * Number(conversion ?? NaN) * 10_000) / 10_000;
  return Number.isInteger(n) ? n : null;
}
const clean = (t: string) => t.trim().toUpperCase();

/** Tombol kecil di baris barang yang membuka isian nomor seri. Pemeriksaan sebenarnya ada di server. */
export function SerialField({
  name,
  need,
  value,
  source,
  onChange,
  disabled,
}: {
  name: string;
  need: number | null;
  value: string[];
  source: SerialSource;
  onChange: (serials: string[]) => void;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const full = need !== null && value.length === need;
  return (
    <>
      <button
        type="button"
        className="ipos-serial-btn"
        data-full={full}
        disabled={disabled}
        aria-label={`Nomor seri ${name}: ${value.length} dari ${need ?? "?"}`}
        onClick={() => setOpen(true)}
      >
        {full ? <Check size={13} /> : <Barcode size={13} />} Nomor seri {value.length}/{need ?? "?"}
      </button>
      {open && (
        <SerialDialog
          name={name}
          need={need}
          value={value}
          source={source}
          onChange={onChange}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
}

export function SerialDialog({
  name,
  need,
  value,
  source,
  onChange,
  onClose,
  onDone,
}: {
  name: string;
  need: number | null; // null = bebas
  value: string[];
  source: SerialSource;
  onChange: (serials: string[]) => void;
  onClose: () => void;
  onDone?: () => void; // opname: menyimpan, sedangkan Esc hanya menutup
}) {
  const listId = useId();
  const [text, setText] = useState("");
  const [found, setFound] = useState<{ q: string; serials: string[] }>({ q: "?", serials: [] });
  const [note, setNote] = useState<string | null>(null);
  const q = clean(text);
  const stock = source.kind === "stock" ? `/api/serial?item=${source.itemId}&gudang=${source.warehouseId}&q=` : null;

  useEffect(() => {
    if (!stock) return;
    const ctrl = new AbortController();
    const t = setTimeout(
      async () => {
        try {
          const res = await fetch(stock + encodeURIComponent(q), { signal: ctrl.signal });
          const body = (await res.json()) as { serials?: string[]; message?: string };
          setFound({ q, serials: body.serials ?? [] });
          if (!res.ok) setNote(body.message ?? "Gagal memuat nomor seri.");
        } catch (e) {
          if ((e as Error).name !== "AbortError") setNote("Gagal menghubungi server.");
        }
      },
      q ? 150 : 0,
    );
    return () => {
      clearTimeout(t);
      ctrl.abort();
    };
  }, [stock, q]);

  const options = (
    source.kind === "list" ? source.options.filter((s) => s.includes(q)) : source.kind === "stock" ? found.serials : []
  ).filter((s) => !value.includes(s));

  const add = (list: string[]) => {
    const fresh = [...new Set(list.map(clean).filter(Boolean))].filter((s) => !value.includes(s));
    if (fresh.length === 0) {
      if (list.some((s) => clean(s))) setNote("Nomor seri itu sudah diisi.");
      setText("");
      return;
    }
    if (need !== null && value.length + fresh.length > need)
      return setNote(`Hanya perlu ${need} nomor seri. Hapus salah satu bila ingin mengganti.`);
    setNote(null);
    setText("");
    onChange([...value, ...fresh]);
  };
  const enter = async () => {
    if (!q) return value.length > 0 && (need === null || value.length === need) ? (onDone ?? onClose)() : undefined;
    if (source.kind === "type") return add([q]);
    // pemindai mengetik lebih cepat daripada daftarnya dimuat, jadi ditanyakan langsung
    let known = source.kind === "list" ? source.options : found.q === q ? found.serials : [];
    if (stock && !known.includes(q)) {
      const res = await fetch(stock + encodeURIComponent(q)).catch(() => null);
      known = res?.ok ? ((await res.json()) as { serials: string[] }).serials : [];
    }
    if (known.includes(q)) add([q]);
    else if (options.length === 1 && found.q === q) add(options);
    else if (!value.includes(q)) setNote(`Nomor seri ${q} tidak ada di daftar ini.`);
    else add([q]);
  };

  return (
    <PosDialog label={`Nomor seri ${name}`} onClose={onClose}>
      <div className="ipos-palette-input">
        <Barcode size={18} />
        <input
          autoFocus
          value={text}
          maxLength={50}
          autoComplete="off"
          aria-label={`Nomor seri ${name}`}
          placeholder={
            source.kind === "type" ? "Pindai atau ketik nomor seri, lalu Enter" : "Pindai atau cari nomor seri"
          }
          onChange={(e) => {
            setNote(null);
            setText(e.target.value);
          }}
          onKeyDown={(e) => {
            if (e.key !== "Enter") return;
            e.preventDefault();
            void enter();
          }}
          onPaste={(e) => {
            // banyak nomor sekaligus, misalnya disalin dari spreadsheet
            const list = e.clipboardData.getData("text").split(/[\s,;]+/);
            if (source.kind !== "type" || list.filter(Boolean).length < 2) return;
            e.preventDefault();
            add(list);
          }}
        />
        <kbd className="ipos-kbd">Esc</kbd>
      </div>
      <div className="ipos-serial-body">
        <p className="ipos-muted">
          {name}: <b>{value.length}</b>
          {need !== null && (
            <>
              {" "}
              dari <b>{need}</b>
            </>
          )}{" "}
          nomor seri{source.kind === "type" && ". Boleh menempel banyak nomor sekaligus."}
        </p>
        {note && (
          <p className="ipos-error" role="alert">
            {note}
          </p>
        )}
        {value.length > 0 && (
          <ul className="ipos-serial-chips" aria-label="Nomor seri terpilih">
            {value.map((s) => (
              <li key={s}>
                {s}
                <button
                  type="button"
                  aria-label={`Hapus nomor seri ${s}`}
                  onClick={() => {
                    setNote(null);
                    onChange(value.filter((x) => x !== s));
                  }}
                >
                  <X size={12} />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      {source.kind !== "type" && (
        <ul className="ipos-palette-list" id={listId} aria-label="Nomor seri yang tersedia">
          {options.map((s) => (
            <li key={s}>
              <button type="button" className="ipos-palette-row ipos-palette-button" onClick={() => add([s])}>
                <Plus size={14} /> <strong>{s}</strong>
              </button>
            </li>
          ))}
          {options.length === 0 && (source.kind === "list" || found.q === q) && (
            <li className="ipos-palette-hint">Tidak ada nomor seri lain yang tersedia.</li>
          )}
        </ul>
      )}
      <div className="ipos-palette-foot items-center">
        <span>Enter tambah</span>
        <button type="button" className="ipos-btn ipos-btn-primary ml-auto" onClick={onDone ?? onClose}>
          {onDone ? "Simpan hitungan" : "Selesai"}
        </button>
      </div>
    </PosDialog>
  );
}
