"use client";

import { useId, useState } from "react";

type Option = { id: number; name: string };
type Target = "item" | "jenis" | "merek";
type Kind = "persen" | "nominal";

/** Isian satu baris promo: sasaran (item, jenis, atau merek) dan potongan (persen atau Rp). Server memeriksa ulang semuanya. */
export function LineFields({ categories, brands }: { categories: Option[]; brands: Option[] }) {
  const id = useId();
  const [target, setTarget] = useState<Target>("item");
  const [kind, setKind] = useState<Kind>("persen");
  return (
    <div className="ipos-form-grid">
      <label className="ipos-field" htmlFor={`${id}-sasaran`}>
        Berlaku untuk *
        <select id={`${id}-sasaran`} name="target" value={target} onChange={(e) => setTarget(e.target.value as Target)}>
          <option value="item">Satu item</option>
          <option value="jenis">Semua item satu jenis</option>
          <option value="merek">Semua item satu merek</option>
        </select>
      </label>
      {target === "item" && (
        <>
          <label className="ipos-field">
            Kode item atau barcode *
            <input name="itemCode" maxLength={40} autoComplete="off" />
          </label>
          <label className="ipos-field">
            Satuan (kosong = semua satuan)
            <input name="unitName" maxLength={60} autoComplete="off" placeholder="contoh Dus" />
          </label>
        </>
      )}
      {target === "jenis" && (
        <label className="ipos-field">
          Jenis *
          <select name="categoryId" defaultValue="">
            <option value="" disabled>
              Pilih jenis
            </option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
      )}
      {target === "merek" && (
        <label className="ipos-field">
          Merek *
          <select name="brandId" defaultValue="">
            <option value="" disabled>
              Pilih merek
            </option>
            {brands.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>
        </label>
      )}
      <label className="ipos-field">
        Jenis potongan *
        <select name="kind" value={kind} onChange={(e) => setKind(e.target.value as Kind)}>
          <option value="persen">Persen bertingkat</option>
          <option value="nominal">Rp per satuan yang dijual</option>
        </select>
      </label>
      {kind === "persen" ? (
        <label className="ipos-field">
          Diskon bertingkat * (contoh 10+5, maks. 4 tingkat)
          <input name="discount" maxLength={40} autoComplete="off" />
        </label>
      ) : (
        <label className="ipos-field">
          Potongan per satuan (Rp) *
          <input name="amount" type="number" min="0.01" step="0.01" inputMode="decimal" autoComplete="off" />
        </label>
      )}
    </div>
  );
}
