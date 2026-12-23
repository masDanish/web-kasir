"use client";

import { Unless } from "@/components/limits";
import { memo, useCallback, useEffect, useId, useRef, useState, useTransition } from "react";
import { EmptyRow } from "@/components/list-parts";
import { Barcode, LoaderCircle, RotateCcw, Trash2 } from "lucide-react";
import { ActionForm } from "@/components/action-form";
import { ItemImage } from "@/components/item-image";
import { SerialDialog } from "@/components/serial-field";
import type { StockItem } from "@/lib/stock/stock-catalog";
import { readQty } from "../../pembelian/input";
import { AccountOptions, type AccountOption } from "../../keuangan/cash-form";
import { ItemSearch } from "../../pembelian/item-search";
import { hitungBarang, postingOpname, tambahBarang, ubahBaris } from "./actions";
import { countStamp, type CountLine } from "./types";

const angka = (v: string) => Number(v).toLocaleString("id-ID", { maximumFractionDigits: 4 });
/** Seperti readQty, tetapi 0 sah: barangnya memang habis. */
const readCount = (t: string) => (/^0+([.,]0{1,4})?$/.test(t.trim()) ? "0" : readQty(t));
const LOST = "Koneksi terputus, perubahan belum tentu tersimpan. Coba lagi.";
/** Barang berseri bisa berselisih nomor walau jumlahnya sama. */
const differs = (l: CountLine) => Number(l.diff) !== 0 || l.missing.length + l.extra.length > 0;
type Filter = "semua" | "belum" | "selisih";
const FILTERS: { value: Filter; label: string; test: (l: CountLine) => boolean }[] = [
  { value: "semua", label: "Semua", test: () => true },
  { value: "belum", label: "Belum dihitung", test: (l) => l.diff === null },
  { value: "selisih", label: "Ada selisih", test: (l) => l.diff !== null && differs(l) },
];

/** Lembar hitung. Tiap jumlah langsung disimpan ke server, yang mencatat stok sistem saat itu juga. */
export function CountSheet({
  id,
  warehouseId,
  lines,
  accounts,
}: {
  id: number;
  warehouseId: number;
  lines: CountLine[];
  accounts: AccountOption[]; // akun lawan selisih
}) {
  const uid = useId();
  const searchRef = useRef<HTMLInputElement>(null);
  const viaScan = useRef<number | null>(null); // baris yang dibuka dari pencarian; setelah Enter kembali ke pencarian
  const waitItem = useRef<number | null>(null); // item yang difokuskan begitu barisnya tampil
  const [filter, setFilter] = useState<Filter>("semua");
  const [error, setError] = useState<string | null>(null);
  const [unsaved, setUnsaved] = useState<ReadonlySet<number>>(new Set());
  const [, start] = useTransition();

  const onUnsaved = useCallback(
    (lineId: number, yes: boolean) =>
      setUnsaved((s) => {
        if (s.has(lineId) === yes) return s;
        const n = new Set(s);
        if (yes) n.add(lineId);
        else n.delete(lineId);
        return n;
      }),
    [],
  );
  const focusLine = useCallback(
    (lineId: number) => {
      const el = document.getElementById(`${uid}-${lineId}`) as HTMLInputElement | null;
      if (!el) return false;
      el.focus();
      el.select?.(); // barang berseri memakai tombol, bukan isian
      viaScan.current = lineId;
      return true;
    },
    [uid],
  );
  const onNext = useCallback(
    (lineId: number) => {
      const inputs = [...document.querySelectorAll<HTMLInputElement>(`[data-sheet="${uid}"]`)];
      const below = inputs[inputs.findIndex((x) => x.id === `${uid}-${lineId}`) + 1];
      const next = viaScan.current === lineId || !below ? searchRef.current : below;
      viaScan.current = null;
      next?.focus();
      next?.select?.();
    },
    [uid],
  );

  // barang yang baru ditambahkan, atau yang tadinya tersaring, baru punya baris setelah layar digambar ulang
  useEffect(() => {
    const line = waitItem.current === null ? undefined : lines.find((l) => l.itemId === waitItem.current);
    if (line && focusLine(line.id)) waitItem.current = null;
  }, [lines, filter, focusLine]);

  const pick = (item: StockItem) => {
    setError(null);
    const line = lines.find((l) => l.itemId === item.itemId);
    if (line && focusLine(line.id)) return;
    waitItem.current = item.itemId;
    setFilter("semua");
    if (line) return;
    start(async () => {
      let problem: string | null;
      try {
        const r = await tambahBarang(id, item.defaultUnitId);
        problem = r.ok ? null : r.message;
      } catch {
        problem = LOST;
      }
      if (problem === null) return;
      waitItem.current = null;
      start(() => setError(problem));
    });
  };

  const shown = lines.filter(FILTERS.find((f) => f.value === filter)!.test);
  const counted = lines.filter((l) => l.diff !== null);
  const more = counted.filter((l) => Number(l.diff) > 0).length;
  const less = counted.filter((l) => Number(l.diff) < 0).length;
  const changed = counted.filter(differs).length;
  const left = lines.length - counted.length;
  return (
    <>
      <section className="ipos-card">
        <div className="ipos-card-body flex flex-col gap-4">
          <p>
            <b>
              {counted.length} dari {lines.length}
            </b>{" "}
            barang sudah dihitung · selisih lebih: <b>{more}</b> · selisih kurang: <b>{less}</b>
          </p>
          <ItemSearch<StockItem>
            endpoint={`/api/persediaan/item?gudang=${warehouseId}`}
            inputRef={searchRef}
            onPick={pick}
          />
          {error && (
            <p className="ipos-danger-text" role="alert">
              {error}
            </p>
          )}
          <div className="flex flex-wrap gap-2" role="group" aria-label="Saring barang">
            {FILTERS.map((f) => (
              <button
                key={f.value}
                type="button"
                aria-pressed={filter === f.value}
                className={`ipos-btn${filter === f.value ? " ipos-btn-primary" : ""}`}
                onClick={() => setFilter(f.value)}
              >
                {f.label} ({lines.filter(f.test).length})
              </button>
            ))}
          </div>
          <div className="ipos-table-wrap ipos-table-scroll">
            <table className="ipos-table ipos-buy-table" aria-label="Lembar hitung">
              <thead>
                <tr>
                  <th>Item</th>
                  <th>Jumlah fisik</th>
                  <th>Satuan</th>
                  <th className="text-right">Stok sistem</th>
                  <th className="text-right">Selisih</th>
                  <th>
                    <span className="sr-only">Aksi</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {shown.length === 0 && (
                  <EmptyRow span={6}>
                    {lines.length === 0
                      ? "Belum ada barang. Pindai barcode atau ketik nama di atas."
                      : "Tidak ada barang di saringan ini."}
                  </EmptyRow>
                )}
                {shown.map((l) => (
                  <Row
                    key={l.id}
                    docId={id}
                    line={l}
                    inputId={`${uid}-${l.id}`}
                    sheet={uid}
                    onUnsaved={onUnsaved}
                    onNext={onNext}
                  />
                ))}
              </tbody>
            </table>
          </div>
          <p className="ipos-muted">
            Jumlah tersimpan saat Anda menekan Enter atau pindah isian. Stok sistem dicatat pada saat itu, jadi hitung
            barangnya tepat sebelum mengisi.
          </p>
        </div>
      </section>
      <section className="ipos-card max-w-3xl">
        <div className="ipos-card-title">Posting opname</div>
        <div className="ipos-card-body flex flex-col gap-4">
          {counted.length === 0 ? (
            <p>Hitung minimal satu barang dulu.</p>
          ) : unsaved.size > 0 ? (
            <p className="ipos-danger-text">
              {unsaved.size} jumlah belum tersimpan. Posting bisa dilakukan setelah semuanya tersimpan.
            </p>
          ) : (
            <>
              <p>
                {changed} barang dikoreksi sebesar selisihnya.
                {left > 0 && ` ${left} barang yang belum dihitung dikeluarkan dari lembar dan stoknya tidak berubah.`}
              </p>
              <ActionForm action={postingOpname} label="Posting opname">
                <input type="hidden" name="id" value={id} />
                <input type="hidden" name="seen" value={countStamp(lines)} />
                <Unless limit="akun">
                  <label className="ipos-field max-w-md">
                    <span>Akun lawan selisih</span>
                    <select name="counterAccountId" defaultValue="">
                      <option value="">Ikut Setting Perkiraan</option>
                      <AccountOptions accounts={accounts} />
                    </select>
                  </label>
                </Unless>
              </ActionForm>
            </>
          )}
        </div>
      </section>
    </>
  );
}

/** Nomor seri yang hilang dan yang lebih di satu baris opname. */
export function SerialNotes({ missing, extra }: { missing: string[]; extra: string[] }) {
  return (
    <>
      {missing.length > 0 && (
        <small className="ipos-serials ipos-danger-text">Tidak ditemukan: {missing.join(", ")}</small>
      )}
      {extra.length > 0 && <small className="ipos-serials">Tidak tercatat: {extra.join(", ")}</small>}
    </>
  );
}

// Tiap baris menyimpan ketikannya sendiri, supaya mengetik di lembar 500 barang tetap ringan.
const Row = memo(function Row({
  docId,
  line,
  inputId,
  sheet,
  onUnsaved,
  onNext,
}: {
  docId: number;
  line: CountLine;
  inputId: string;
  sheet: string;
  onUnsaved: (lineId: number, yes: boolean) => void;
  onNext: (lineId: number) => void;
}) {
  const [edit, setEdit] = useState<{ text: string; unitId: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [serials, setSerials] = useState<string[] | null>(null); // null = belum diubah sejak tersimpan
  const [asking, setAsking] = useState(false);
  const [busy, start] = useTransition();
  const sent = useRef<string | null>(null); // isian yang sedang dikirim, supaya Enter lalu pindah isian tidak menyimpan dua kali
  const text = edit?.text ?? (line.diff === null ? "" : line.qty.replace(".", ","));
  const unitId = edit?.unitId ?? line.itemUnitId;
  const dirty = line.useSerial ? serials !== null : edit !== null && edit.text.trim() !== "";
  const invalid = dirty && readCount(text) === null;

  useEffect(() => {
    onUnsaved(line.id, dirty);
    return () => onUnsaved(line.id, false);
  }, [dirty, line.id, onUnsaved]);

  const run = (
    call: () => Promise<{ ok: boolean; message: string }>,
    key: string,
    typed: { text: string; unitId: number } | null,
  ) => {
    if (sent.current === key) return;
    sent.current = key;
    setError(null);
    start(async () => {
      let problem: string | null;
      try {
        const r = await call();
        problem = r.ok ? null : r.message;
      } catch {
        problem = LOST;
      }
      if (sent.current === key) sent.current = null;
      // ketikan dilepas bersama data baru dari server, jadi angka lama tidak sempat muncul lagi; ketikan yang lebih baru tetap dipertahankan
      start(() => {
        setError(problem);
        if (problem === null)
          setEdit((e) => (e && typed && (e.text !== typed.text || e.unitId !== typed.unitId) ? e : null));
      });
    });
  };
  const save = (t: string, unit: number) => {
    const qty = readCount(t);
    if (qty !== null) run(() => hitungBarang(docId, line.id, qty, unit), `${t}|${unit}`, { text: t, unitId: unit });
  };
  const saveSerials = () => {
    const list = serials ?? line.serials;
    setAsking(false);
    run(
      async () => {
        const r = await hitungBarang(docId, line.id, String(list.length), line.itemUnitId, list);
        if (r.ok) setSerials(null);
        return r;
      },
      `seri|${list.join()}`,
      null,
    );
    onNext(line.id);
  };
  const change = (what: "reset" | "remove") => run(() => ubahBaris(docId, line.id, what), what, null);
  const diff = line.diff === null ? null : Number(line.diff);
  const unit = line.units.find((u) => u.id === unitId);
  return (
    <tr aria-busy={busy}>
      <td>
        <div className="ipos-sales-item">
          <ItemImage itemId={line.itemId} version={line.imageVersion} name={line.name} size={44} />
          <div>
            {line.name}
            <small className="ipos-muted block">{line.code}</small>
            <SerialNotes missing={line.missing} extra={line.extra} />
          </div>
        </div>
      </td>
      <td>
        {line.useSerial ? (
          <button
            type="button"
            id={inputId}
            data-sheet={sheet}
            className="ipos-btn"
            aria-label={`Nomor seri fisik ${line.name}`}
            onClick={() => setAsking(true)}
          >
            <Barcode size={14} />{" "}
            {line.diff === null && serials === null
              ? "Isi nomor seri"
              : `${(serials ?? line.serials).length} nomor seri`}
          </button>
        ) : (
          <input
            id={inputId}
            data-sheet={sheet}
            className="ipos-input ipos-buy-qty"
            inputMode="decimal"
            maxLength={14}
            autoComplete="off"
            placeholder="-"
            aria-label={`Jumlah fisik ${line.name}`}
            aria-invalid={invalid || error !== null}
            value={text}
            onChange={(e) => {
              setError(null);
              setEdit({ text: e.target.value, unitId });
            }}
            onBlur={() => {
              if (dirty) save(text, unitId);
              else if (edit) setEdit(null);
            }}
            onKeyDown={(e) => {
              if (e.key !== "Enter") return;
              e.preventDefault();
              if (invalid) return;
              if (text.trim() !== "") save(text, unitId); // Enter tanpa mengubah angka berarti dihitung ulang sekarang
              onNext(line.id);
            }}
          />
        )}
        {serials !== null && !asking && !busy && (
          <small className="ipos-danger-text mt-2 block">Belum tersimpan. Buka lagi, lalu tekan Simpan hitungan.</small>
        )}
        {asking && (
          <SerialDialog
            name={line.name}
            need={null}
            value={serials ?? line.serials}
            source={{ kind: "type" }}
            onChange={(list) => {
              setError(null);
              setSerials(list);
            }}
            onClose={() => setAsking(false)}
            onDone={saveSerials}
          />
        )}
        {invalid && <small className="ipos-danger-text mt-2 block">Contoh: 0, 12, atau 1,5</small>}
        {error && (
          <small className="ipos-danger-text mt-2 block" role="alert">
            {error}
          </small>
        )}
      </td>
      <td>
        <select
          className="ipos-input ipos-buy-unit"
          aria-label={`Satuan ${line.name}`}
          value={unitId}
          disabled={line.useSerial}
          onChange={(e) => {
            const u = Number(e.target.value);
            setEdit({ text, unitId: u });
            save(text, u);
          }}
        >
          {line.units.map((u) => (
            <option key={u.id} value={u.id}>
              {u.name}
            </option>
          ))}
        </select>
        {unit && Number(unit.conversion) !== 1 && (
          <small className="ipos-muted block">
            isi {angka(unit.conversion)} {line.baseUnit}
          </small>
        )}
      </td>
      <td className="num">{line.systemQty === null ? "-" : `${angka(line.systemQty)} ${line.baseUnit}`}</td>
      <td className="num">
        {diff === null ? (
          <span className="ipos-muted">belum dihitung</span>
        ) : diff === 0 ? (
          "cocok"
        ) : (
          <b className={diff < 0 ? "ipos-danger-text" : undefined}>
            {diff > 0 && "+"}
            {angka(line.diff!)} {line.baseUnit}
          </b>
        )}
      </td>
      <td>
        <div className="flex items-center justify-end gap-2">
          {busy && <LoaderCircle size={16} className="ipos-spin" aria-label="Menyimpan" />}
          {diff !== null && (
            <button
              type="button"
              className="ipos-icon-btn"
              disabled={busy}
              aria-label={`Kosongkan hitungan ${line.name}`}
              title="Kosongkan hitungan"
              onClick={() => change("reset")}
            >
              <RotateCcw size={14} />
            </button>
          )}
          <button
            type="button"
            className="ipos-icon-btn ipos-icon-danger"
            disabled={busy}
            aria-label={`Keluarkan ${line.name} dari lembar`}
            title="Keluarkan dari lembar"
            onClick={() => change("remove")}
          >
            <Trash2 size={14} />
          </button>
        </div>
      </td>
    </tr>
  );
});
