"use client";

import Link from "next/link";
import { useState } from "react";
import { AlertCircle, LoaderCircle } from "lucide-react";
import { ItemImage } from "@/components/item-image";
import { SerialField } from "@/components/serial-field";
import { useSave } from "../../../keuangan/use-save";
import { simpanTukar } from "../../actions";

export type RewardRow = {
  itemUnitId: number;
  itemId: number;
  code: string;
  name: string;
  unit: string;
  conversion: number;
  imageVersion: number | null;
  points: number;
  useSerial: boolean;
  stock: Record<number, number>; // gudang -> banyaknya satuan ini yang tersedia
};
const num = (v: number) => v.toLocaleString("id-ID");

/** Pilih hadiah dan jumlahnya. Poin, saldo, dan stok dihitung lagi di server saat disimpan. */
export function RedeemForm({
  customerId,
  balance,
  rewards,
  warehouses,
}: {
  customerId: number;
  balance: number;
  rewards: RewardRow[];
  warehouses: { id: number; name: string }[];
}) {
  const save = useSave(simpanTukar, (id) => `/poin/tukar/${id}`);
  const [warehouseId, setWarehouseId] = useState(warehouses[0].id);
  const [qty, setQty] = useState<Record<number, string>>({});
  const [serials, setSerials] = useState<Record<number, string[]>>({});
  const [note, setNote] = useState("");
  /** null = ketikan belum benar */
  const read = (r: RewardRow): number | null => {
    const t = (qty[r.itemUnitId] ?? "").trim();
    return t === "" ? 0 : /^\d{1,5}$/.test(t) ? Number(t) : null;
  };
  const total = rewards.reduce((s, r) => s + (read(r) ?? 0) * r.points, 0);
  const left = balance - total;

  const submit = () => {
    const bad = rewards.find((r) => read(r) === null);
    if (bad) return save.fail(`${bad.name}: jumlah harus bilangan bulat.`);
    const used = rewards.filter((r) => read(r)! > 0);
    if (used.length === 0) return save.fail("Isi jumlah hadiah yang ditukar.");
    if (left < 0) return save.fail(`Poin tidak cukup. Saldo ${num(balance)}, dibutuhkan ${num(total)}.`);
    void save.submit({
      customerId,
      warehouseId,
      note,
      expectedPoints: total,
      lines: used.map((r) => ({
        itemUnitId: r.itemUnitId,
        qty: read(r),
        serials: r.useSerial ? (serials[r.itemUnitId] ?? []) : [],
      })),
    });
  };
  return (
    <>
      <section className="ipos-card">
        <div className="ipos-card-title">Pilih hadiah</div>
        <div className="ipos-card-body flex flex-col gap-4">
          <div className="ipos-form-grid">
            <label className="ipos-field">
              <span>Barang diambil dari gudang *</span>
              <select
                value={warehouseId}
                onChange={(e) => {
                  save.clear();
                  setWarehouseId(Number(e.target.value));
                  setSerials({}); // serial milik gudang yang lama
                }}
              >
                {warehouses.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="ipos-field">
              <span>Catatan</span>
              <input value={note} maxLength={200} autoComplete="off" onChange={(e) => setNote(e.target.value)} />
            </label>
          </div>
          <div className="ipos-table-wrap ipos-table-scroll">
            <table className="ipos-table ipos-buy-table" aria-label="Hadiah">
              <thead>
                <tr>
                  <th>Barang</th>
                  <th className="text-right">Stok</th>
                  <th className="text-right">Poin</th>
                  <th>Jumlah</th>
                  <th className="text-right">Jumlah poin</th>
                </tr>
              </thead>
              <tbody>
                {rewards.map((r) => {
                  const n = read(r);
                  const stock = r.stock[warehouseId] ?? 0;
                  return (
                    <tr key={r.itemUnitId}>
                      <td>
                        <div className="ipos-sales-item">
                          <ItemImage itemId={r.itemId} version={r.imageVersion} name={r.name} size={44} />
                          <div>
                            {r.name}
                            <small className="ipos-muted block">{r.code}</small>
                            {r.useSerial && n !== null && n > 0 && (
                              <SerialField
                                name={r.name}
                                need={n * r.conversion}
                                value={serials[r.itemUnitId] ?? []}
                                source={{ kind: "stock", itemId: r.itemId, warehouseId }}
                                onChange={(list) => {
                                  save.clear();
                                  setSerials((s) => ({ ...s, [r.itemUnitId]: list }));
                                }}
                              />
                            )}
                          </div>
                        </div>
                      </td>
                      <td className="num">
                        <span className={n !== null && n > stock ? "ipos-danger-text" : undefined}>
                          {num(stock)} {r.unit}
                        </span>
                      </td>
                      <td className="num">{num(r.points)}</td>
                      <td>
                        <input
                          className="ipos-input ipos-buy-qty"
                          inputMode="numeric"
                          maxLength={5}
                          placeholder="0"
                          autoComplete="off"
                          aria-label={`Jumlah ${r.name}`}
                          aria-invalid={n === null}
                          value={qty[r.itemUnitId] ?? ""}
                          onChange={(e) => {
                            save.clear();
                            setQty((q) => ({ ...q, [r.itemUnitId]: e.target.value }));
                          }}
                        />
                      </td>
                      <td className="num">{num((n ?? 0) * r.points)}</td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr>
                  <td colSpan={4}>
                    <b>Poin yang dipakai</b>
                  </td>
                  <td className="num">
                    <b>{num(total)}</b>
                  </td>
                </tr>
                <tr>
                  <td colSpan={4}>Sisa saldo</td>
                  <td className="num">
                    <span className={left < 0 ? "ipos-danger-text" : undefined}>{num(left)}</span>
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        </div>
      </section>
      {save.error && (
        <div className="ipos-banner" role="alert">
          <AlertCircle size={17} />
          <span>{save.error}</span>
        </div>
      )}
      <div className="flex justify-end gap-3">
        <Link href="/poin/tukar" className="ipos-btn">
          Batal
        </Link>
        <button type="button" className="ipos-btn ipos-btn-primary" disabled={save.busy} onClick={submit}>
          {save.busy && <LoaderCircle size={16} className="ipos-spin" />} Tukar poin
        </button>
      </div>
    </>
  );
}
