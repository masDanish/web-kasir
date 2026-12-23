import Link from "next/link";
import { ActionForm } from "@/components/action-form";
import { baseUnitOf, type LoadedItem } from "@/lib/catalog/item";
import { prisma } from "@/lib/core/prisma";
import { submit } from "./actions";

type Row = LoadedItem["units"][number];

/** hideCost = batasan role: harga pokok tidak tampil dan tidak bisa diubah. */
export async function UnitForm({
  item,
  editing,
  hideCost,
}: {
  item: LoadedItem;
  editing: Row | null;
  hideCost: boolean;
}) {
  const base = baseUnitOf(item.units);
  const isBase = !!editing && !!base && editing.id === base.id;
  const taken = item.units.map((u) => u.unitId);
  const units = editing
    ? []
    : await prisma.unit.findMany({ where: { active: true, id: { notIn: taken } }, orderBy: { name: "asc" } });
  const back = `/item/${item.id}/satuan`;

  return (
    <section className="ipos-card max-w-3xl">
      <div className="ipos-card-title">
        {editing ? `Ubah satuan ${editing.unit.name}` : "Tambah satuan"} · {item.code} {item.name}
      </div>
      <div className="ipos-card-body">
        <ActionForm action={submit} label={editing ? "Simpan perubahan" : "Simpan satuan"}>
          <div key={editing?.id ?? "baru"} className="flex flex-col gap-4">
            <input type="hidden" name="intent" value="save" />
            <input type="hidden" name="id" value={editing?.id ?? ""} />
            <input type="hidden" name="itemId" value={item.id} />
            <div className="ipos-form-grid">
              <label className="ipos-field">
                Satuan *
                {editing ? (
                  <input value={editing.unit.name} readOnly aria-label="Satuan" />
                ) : (
                  <select name="unitId" defaultValue="">
                    <option value="">(Pilih satuan)</option>
                    {units.map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.name}
                      </option>
                    ))}
                  </select>
                )}
              </label>
              <label className="ipos-field">
                Konversi ke satuan dasar ({base?.unit.name ?? "-"}) *
                {isBase ? (
                  <input value="1 (satuan dasar)" readOnly aria-label="Konversi" />
                ) : (
                  <input
                    name="conversion"
                    type="number"
                    step="any"
                    min={0}
                    defaultValue={editing?.conversion.toString() ?? ""}
                    placeholder="contoh 24"
                  />
                )}
              </label>
              <label className="ipos-field">
                Barcode
                <input name="barcode" defaultValue={editing?.barcode ?? ""} maxLength={40} autoComplete="off" />
              </label>
              {!hideCost && (
                <label className="ipos-field">
                  Harga pokok satuan (Rp)
                  <input
                    name="cost"
                    type="number"
                    step="0.01"
                    min={0}
                    defaultValue={editing?.cost.toString() ?? ""}
                    placeholder="kosong = harga pokok item × konversi"
                  />
                </label>
              )}
              <label className="ipos-field">
                Komisi sales per satuan (Rp)
                <input
                  name="salesCommission"
                  type="number"
                  step="0.01"
                  min={0}
                  defaultValue={editing?.salesCommission.toString() ?? "0"}
                />
              </label>
            </div>
          </div>
        </ActionForm>
        <Link href={back} className="ipos-link mt-3 inline-block">
          Batal, kembali ke daftar satuan
        </Link>
      </div>
    </section>
  );
}
