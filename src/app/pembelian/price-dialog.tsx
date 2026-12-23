"use client";

import { useEffect, useState } from "react";
import { ActionForm, type Result } from "@/components/action-form";
import { PosDialog } from "../kasir/picker";
import { submit } from "../item/harga-massal/actions";
import { rupiah } from "./input";

type Row = { key: string; unit: string; label: string; cost: string | null; price: string };

/** Ubah harga jual satu item tanpa meninggalkan faktur. Harganya langsung tersimpan di master, terpisah dari fakturnya. */
export function PriceDialog({ item, onClose }: { item: { id: number; name: string }; onClose: () => void }) {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    const ctrl = new AbortController();
    fetch(`/api/item/harga-jual?item=${item.id}`, { signal: ctrl.signal })
      .then(async (res) => {
        const body = (await res.json()) as { rows: Row[]; message?: string };
        if (res.ok) setRows(body.rows);
        else setError(body.message ?? "Gagal memuat harga.");
      })
      .catch((e: Error) => e.name !== "AbortError" && setError("Gagal menghubungi server."));
    return () => ctrl.abort();
  }, [item.id]);
  const save = async (prev: Result, form: FormData) => {
    const r = await submit(prev, form);
    if (r.ok) onClose();
    return r;
  };
  return (
    <PosDialog label={`Ubah harga jual ${item.name}`} onClose={onClose}>
      <div className="flex flex-col gap-4 p-5">
        <b>Harga jual {item.name}</b>
        {error && <p className="ipos-danger-text">{error}</p>}
        {!rows && !error && <p className="ipos-muted">Memuat...</p>}
        {rows && (
          <ActionForm action={save} label="Simpan harga jual">
            <div className="ipos-table-wrap ipos-table-scroll">
              <table className="ipos-table" style={{ minWidth: 0 }} aria-label="Harga jual">
                <thead>
                  <tr>
                    <th>Satuan</th>
                    <th>Berlaku untuk</th>
                    <th className="text-right">Harga pokok</th>
                    <th className="text-right">Harga jual (Rp)</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r, i) => (
                    <tr key={r.key}>
                      <td>{r.unit}</td>
                      <td>{r.label}</td>
                      <td className="num">{r.cost === null ? "-" : rupiah(r.cost)}</td>
                      <td className="num">
                        <input type="hidden" name={`o:${r.key}`} value={r.price} />
                        <input
                          name={`p:${r.key}`}
                          type="number"
                          step="0.01"
                          min={0}
                          defaultValue={r.price}
                          autoFocus={i === 0}
                          className="ipos-input w-36 text-right"
                          aria-label={`Harga jual ${r.unit} ${r.label}`}
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </ActionForm>
        )}
        <button type="button" className="ipos-btn self-end" onClick={onClose}>
          Tutup
        </button>
      </div>
    </PosDialog>
  );
}
