import Link from "next/link";
import { ActionForm } from "@/components/action-form";
import { baseUnitOf } from "@/lib/catalog/item";
import { MAX_LEVEL, MODE_LABEL, type PricedItem } from "@/lib/catalog/item-price";
import { submit } from "./actions";

type Row = PricedItem["units"][number]["prices"][number];

export function PriceForm({ item, editing }: { item: PricedItem; editing: { row: Row; unitRowId: number } | null }) {
  const mode = item.priceMode;
  const base = baseUnitOf(item.units);
  // mode satu harga: hanya satuan dasar yang bisa diisi
  const units = mode === "SINGLE" ? item.units.filter((u) => u.id === base?.id) : item.units;
  const unitName = editing ? (item.units.find((u) => u.id === editing.unitRowId)?.unit.name ?? "-") : "";
  const back = `/item/${item.id}/harga`;
  const r = editing?.row;

  return (
    <section className="ipos-card max-w-3xl">
      <div className="ipos-card-title">
        {editing ? "Ubah harga" : "Tambah harga"} · {item.code} {item.name} · {MODE_LABEL[mode]}
      </div>
      <div className="ipos-card-body">
        <ActionForm action={submit} label={editing ? "Simpan perubahan" : "Simpan harga"}>
          <div key={r?.id ?? "baru"} className="flex flex-col gap-4">
            <input type="hidden" name="intent" value="save" />
            <input type="hidden" name="id" value={r?.id ?? ""} />
            <input type="hidden" name="itemId" value={item.id} />
            <div className="ipos-form-grid">
              <label className="ipos-field">
                Satuan *
                {editing ? (
                  <input value={unitName} readOnly aria-label="Satuan" />
                ) : (
                  <select name="itemUnitId" defaultValue={units.length === 1 ? units[0].id : ""}>
                    <option value="">(Pilih satuan)</option>
                    {units.map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.unit.name}
                      </option>
                    ))}
                  </select>
                )}
              </label>
              {mode === "BY_LEVEL" && (
                <label className="ipos-field">
                  Level pelanggan * (1 sampai {MAX_LEVEL})
                  <input name="level" type="number" min={1} max={MAX_LEVEL} defaultValue={r?.level ?? 1} />
                </label>
              )}
              {mode === "BY_QUANTITY" && (
                <label className="ipos-field">
                  Mulai dari jumlah * (harga berlaku sampai tingkat berikutnya)
                  <input name="minQty" type="number" step="any" min={0} defaultValue={r?.minQty.toString() ?? "1"} />
                </label>
              )}
              <label className="ipos-field">
                Harga jual (Rp)
                <input
                  name="price"
                  type="number"
                  step="0.01"
                  min={0}
                  defaultValue={r?.price.toString() ?? ""}
                  placeholder="atau isi markup di bawah"
                />
              </label>
              <label className="ipos-field">
                Markup dari harga pokok (%)
                <input
                  name="markupPercent"
                  type="number"
                  step="0.01"
                  min={0}
                  defaultValue={r?.markupPercent?.toString() ?? ""}
                  placeholder="dipakai bila harga dikosongkan"
                />
              </label>
            </div>
          </div>
        </ActionForm>
        <Link href={back} className="mt-3 inline-block underline">
          Batal, kembali ke daftar harga
        </Link>
      </div>
    </section>
  );
}
