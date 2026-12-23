"use client";

import { useId, useState } from "react";
import { inputClass } from "@/components/field";
import { NUMBER_PIECES, splitPattern } from "@/lib/core/number-pattern";

/** Tujuh potongan format, digit, dan No Terakhir, dengan contoh yang langsung berubah. */
export function NumberFields({
  format,
  lastNo,
  values,
}: {
  format: { pattern: string; digits: number; reset: string };
  lastNo: number;
  values: Record<string, string>; // isi tiap kode hari ini
}) {
  const uid = useId();
  const [pieces, setPieces] = useState(() => splitPattern(format.pattern));
  const [digits, setDigits] = useState(String(format.digits));
  const [last, setLast] = useState(String(lastNo));
  const next = String((Number(last) || 0) + 1).padStart(Math.min(Number(digits) || 0, 10), "0");
  const sample = Object.entries({ ...values, "[CNT]": next }).reduce(
    (s, [k, v]) => s.replaceAll(k, v),
    pieces.join(""),
  );
  return (
    <>
      <datalist id={`${uid}-kode`}>
        {NUMBER_PIECES.map((p) => (
          <option key={p.token} value={p.token} label={p.label} />
        ))}
      </datalist>
      <fieldset className="ipos-field" style={{ gridColumn: "1 / -1" }}>
        <legend>Format</legend>
        <div className="flex flex-wrap gap-2">
          {pieces.map((p, i) => (
            <input
              key={i}
              name="piece"
              list={`${uid}-kode`}
              value={p}
              maxLength={30}
              autoComplete="off"
              className={`${inputClass} font-mono`}
              style={{ width: 116 }}
              aria-label={`Potongan format ${i + 1}`}
              onChange={(e) => setPieces((all) => all.map((x, k) => (k === i ? e.target.value : x)))}
            />
          ))}
        </div>
        <small className="ipos-muted font-normal">
          Isi tiap kotak dengan teks biasa atau kode:{" "}
          {NUMBER_PIECES.map((p) => `${p.token} ${p.label.toLowerCase()}`).join(", ")}.
        </small>
      </fieldset>
      <label className="ipos-field">
        Digit
        <input
          name="digits"
          type="number"
          min={3}
          max={10}
          required
          value={digits}
          onChange={(e) => setDigits(e.target.value)}
        />
      </label>
      <label className="ipos-field">
        No Terakhir
        <input
          name="lastNo"
          type="number"
          min={0}
          max={999999999}
          required
          value={last}
          onChange={(e) => setLast(e.target.value)}
        />
        <input type="hidden" name="seenLastNo" value={lastNo} />
        <small className="ipos-muted font-normal">Tidak boleh di bawah nomor yang sudah dipakai.</small>
      </label>
      <label className="ipos-field">
        Nomor diulang dari awal
        <select name="resetPeriod" defaultValue={format.reset}>
          <option value="MONTHLY">Tiap bulan</option>
          <option value="YEARLY">Tiap tahun</option>
          <option value="NEVER">Tidak diulang</option>
        </select>
      </label>
      <div className="ipos-field">
        <span>Contoh nomor berikutnya</span>
        <output className="font-mono">{sample}</output>
      </div>
    </>
  );
}
