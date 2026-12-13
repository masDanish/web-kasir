"use client";

import { useRef, useState } from "react";
import { ActionForm, type Result } from "@/components/action-form";
import { Field, inputClass } from "@/components/field";
import type { StockItem } from "@/lib/stock/stock-catalog";
import { ItemSearch } from "../../pembelian/item-search";

/** Pilih barang, satuan, dan jumlah poinnya. Barang yang sudah terdaftar diganti poinnya. */
export function RewardForm({ save }: { save: (prev: Result, form: FormData) => Promise<Result> }) {
  const searchRef = useRef<HTMLInputElement>(null);
  const [item, setItem] = useState<StockItem | null>(null);
  return (
    <div className="flex flex-col gap-4">
      <ItemSearch<StockItem> endpoint="/api/poin/item" inputRef={searchRef} onPick={setItem} />
      {item && (
        <ActionForm key={item.itemId} action={save} label="Simpan hadiah">
          <p>
            <b>{item.name}</b> <small className="ipos-muted">{item.code}</small>
          </p>
          <div className="ipos-form-grid">
            <Field label="Satuan *">
              <select name="itemUnitId" defaultValue={item.defaultUnitId} className={inputClass}>
                {item.units.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Poin untuk 1 satuan *">
              <input
                name="points"
                inputMode="numeric"
                pattern="[0-9]{1,10}"
                required
                autoFocus
                autoComplete="off"
                className={inputClass}
              />
            </Field>
          </div>
        </ActionForm>
      )}
    </div>
  );
}
