import Link from "next/link";
import { ActionForm } from "@/components/action-form";
import type { DiscountItem } from "@/lib/catalog/item-discount";
import { prisma } from "@/lib/core/prisma";
import { submit } from "./actions";

type Row = DiscountItem["groupDiscounts"][number];

export async function GroupDiscountForm({ item, editing }: { item: DiscountItem; editing: Row | null }) {
  const groups = editing
    ? []
    : await prisma.customerGroup.findMany({ where: { active: true }, orderBy: { name: "asc" } });
  const back = `/item/${item.id}/diskon`;

  return (
    <section className="ipos-card max-w-3xl">
      <div className="ipos-card-title">
        {editing ? "Ubah diskon grup" : "Tambah diskon grup"} · {item.code} {item.name}
      </div>
      <div className="ipos-card-body">
        <ActionForm action={submit} label={editing ? "Simpan perubahan" : "Simpan diskon"}>
          <div key={editing?.id ?? "baru"} className="flex flex-col gap-4">
            <input type="hidden" name="intent" value="save" />
            <input type="hidden" name="id" value={editing?.id ?? ""} />
            <input type="hidden" name="itemId" value={item.id} />
            <div className="ipos-form-grid">
              <label className="ipos-field">
                Grup pelanggan *
                {editing ? (
                  <input value={editing.group.name} readOnly aria-label="Grup pelanggan" />
                ) : (
                  <select name="groupId" defaultValue="">
                    <option value="">(Pilih grup)</option>
                    {groups.map((g) => (
                      <option key={g.id} value={g.id}>
                        {g.name}
                      </option>
                    ))}
                  </select>
                )}
              </label>
              <label className="ipos-field">
                Mulai dari jumlah
                <input
                  name="minQty"
                  type="number"
                  step="any"
                  min={0}
                  defaultValue={editing?.minQty.toString() ?? "1"}
                />
              </label>
              <label className="ipos-field">
                Diskon bertingkat * (contoh 10+5+2, maks. 4 tingkat)
                <input name="discount" defaultValue={editing?.discount ?? ""} maxLength={40} autoComplete="off" />
              </label>
            </div>
          </div>
        </ActionForm>
        <Link href={back} className="ipos-link mt-3 inline-block">
          Batal, kembali ke daftar diskon
        </Link>
      </div>
    </section>
  );
}
