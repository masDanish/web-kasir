import Link from "next/link";
import { ActionForm } from "@/components/action-form";
import { ItemImage } from "@/components/item-image";
import { prisma } from "@/lib/prisma";
import { ACCOUNT_FIELDS, baseUnitOf, ITEM_TYPES, TYPE_LABEL, type LoadedItem } from "@/lib/item";
import { submit } from "./actions";

export async function ItemForm({ editing }: { editing: LoadedItem | null }) {
  const current = editing as unknown as Record<string, number | null> | null;
  const accountIds = ACCOUNT_FIELDS.map((f) => current?.[f.field] ?? 0);
  const [units, categories, brands, suppliers, accounts] = await Promise.all([
    prisma.unit.findMany({ where: { active: true }, orderBy: { name: "asc" } }),
    prisma.category.findMany({ where: { OR: [{ active: true }, { id: editing?.categoryId ?? 0 }] }, orderBy: { name: "asc" } }),
    prisma.brand.findMany({ where: { OR: [{ active: true }, { id: editing?.brandId ?? 0 }] }, orderBy: { name: "asc" } }),
    prisma.supplier.findMany({ where: { OR: [{ active: true }, { id: editing?.supplierId ?? 0 }] }, orderBy: { name: "asc" }, take: 500 }),
    prisma.account.findMany({
      where: { isGroup: false, OR: [{ active: true }, { id: { in: accountIds } }] },
      orderBy: { code: "asc" },
      take: 1000,
    }),
  ]);
  const base = editing ? baseUnitOf(editing.units) : null;
  const image = editing ? await prisma.itemImage.findUnique({ where: { itemId: editing.id }, select: { updatedAt: true } }) : null;

  return (
    <section className="ipos-card max-w-5xl">
      <div className="ipos-card-title">{editing ? `Ubah item ${editing.code}` : "Item baru"}</div>
      <div className="ipos-card-body">
        <ActionForm action={submit} label={editing ? "Simpan perubahan" : "Simpan item"}>
          <div key={editing?.id ?? "baru"} className="flex flex-col gap-5">
            <input type="hidden" name="intent" value="save" />
            <input type="hidden" name="id" value={editing?.id ?? ""} />

            <div className="ipos-form-grid">
              <label className="ipos-field">Kode item *
                <input name="code" defaultValue={editing?.code ?? ""} readOnly={!!editing} maxLength={30} />
              </label>
              <label className="ipos-field">Nama item *
                <input name="name" defaultValue={editing?.name ?? ""} maxLength={100} />
              </label>
              <label className="ipos-field">Jenis item *
                <select name="type" defaultValue={editing?.type ?? "GOODS"}>
                  {ITEM_TYPES.map((t) => <option key={t} value={t}>{TYPE_LABEL[t]}</option>)}
                </select>
              </label>
              <label className="ipos-field">Satuan dasar *
                {editing ? (
                  <input value={base?.unit.name ?? "-"} readOnly aria-label="Satuan dasar" />
                ) : (
                  <select name="unitId" defaultValue="">
                    <option value="">(Pilih satuan)</option>
                    {units.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
                  </select>
                )}
              </label>
              <label className="ipos-field">Jenis (kelompok)
                <select name="categoryId" defaultValue={editing?.categoryId ?? ""}>
                  <option value="">(Tidak ada)</option>
                  {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              </label>
              <label className="ipos-field">Merek
                <select name="brandId" defaultValue={editing?.brandId ?? ""}>
                  <option value="">(Tidak ada)</option>
                  {brands.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
                </select>
              </label>
              <label className="ipos-field">Supplier utama
                <select name="supplierId" defaultValue={editing?.supplierId ?? ""}>
                  <option value="">(Tidak ada)</option>
                  {suppliers.map((s) => <option key={s.id} value={s.id}>{s.code} {s.name}</option>)}
                </select>
              </label>
              <label className="ipos-field">Rak
                <input name="rack" defaultValue={editing?.rack ?? ""} maxLength={30} />
              </label>
              <label className="ipos-field">Harga pokok (Rp)
                <input name="costPrice" type="number" step="0.01" min={0} defaultValue={editing?.costPrice.toString() ?? "0"} />
              </label>
              <label className="ipos-field">Stok minimum (barang)
                <input name="minStock" type="number" step="any" min={0} defaultValue={editing?.minStock.toString() ?? "0"} />
              </label>
              <label className="ipos-field md:col-span-2">Keterangan
                <textarea name="description" rows={2} maxLength={500} defaultValue={editing?.description ?? ""} />
              </label>
              <div className="ipos-field md:col-span-2">
                <span>Gambar item (JPEG, PNG, atau WebP, maksimal 300 KB)</span>
                <div className="flex flex-wrap items-center gap-4">
                  {editing && <ItemImage itemId={editing.id} version={image ? image.updatedAt.getTime() : null} name={editing.name} size={64} />}
                  <input name="image" type="file" accept="image/jpeg,image/png,image/webp" />
                </div>
                {editing && <span className="ipos-muted text-xs">{image ? "Pilih file baru untuk mengganti gambar. Untuk menghapus, buka menu Gambar di daftar item." : "Item ini belum bergambar."}</span>}
              </div>
            </div>

            <div className="flex flex-wrap gap-x-6 gap-y-2 text-sm">
              <label className="flex items-center gap-2"><input type="checkbox" name="forSale" defaultChecked={editing?.forSale ?? true} /> Dijual</label>
              <label className="flex items-center gap-2"><input type="checkbox" name="useSerial" defaultChecked={editing?.useSerial ?? false} /> Memakai nomor seri (barang)</label>
              <label className="flex items-center gap-2"><input type="checkbox" name="isConsignment" defaultChecked={editing?.isConsignment ?? false} /> Konsinyasi (barang)</label>
              {editing && <label className="flex items-center gap-2"><input type="checkbox" name="active" defaultChecked={editing.active} /> Item aktif</label>}
            </div>

            <div>
              <h3 className="mb-1 text-sm font-bold">Akun khusus item (opsional)</h3>
              <p className="ipos-muted mb-3 text-xs">Kosongkan untuk memakai Setting Perkiraan cabang. Hanya akun yang sesuai jenis item yang disimpan.</p>
              <div className="ipos-form-grid">
                {ACCOUNT_FIELDS.map((f) => (
                  <label key={f.field} className="ipos-field">{f.label} <span className="ipos-muted">(untuk {f.types.map((t) => TYPE_LABEL[t]).join(", ")})</span>
                    <select name={f.field} defaultValue={current?.[f.field] ?? ""}>
                      <option value="">(Ikut Setting Perkiraan: {f.key})</option>
                      {accounts.map((a) => <option key={a.id} value={a.id}>{a.code} {a.name}</option>)}
                    </select>
                  </label>
                ))}
              </div>
            </div>
          </div>
        </ActionForm>
        <Link href="/item" className="mt-3 inline-block underline">Batal, kembali ke daftar</Link>
      </div>
    </section>
  );
}