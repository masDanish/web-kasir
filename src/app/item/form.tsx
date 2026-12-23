import { ActionForm } from "@/components/action-form";
import { ItemImage } from "@/components/item-image";
import { prisma } from "@/lib/core/prisma";
import { ACCOUNT_FIELDS, baseUnitOf, ITEM_TYPES, TAX_KINDS, TYPE_LABEL, type LoadedItem } from "@/lib/catalog/item";
import { submit } from "./actions";

export async function ItemForm({
  editing,
  copy = null,
  hideCost = false,
}: {
  editing: LoadedItem | null;
  copy?: LoadedItem | null;
  hideCost?: boolean; // batasan role: harga pokok tidak tampil dan tidak bisa diubah
}) {
  const source = editing ?? copy; // asal nilai awal isian
  const current = source as unknown as Record<string, number | null> | null;
  const accountIds = ACCOUNT_FIELDS.map((f) => current?.[f.field] ?? 0);
  const [units, categories, brands, suppliers, accounts] = await Promise.all([
    prisma.unit.findMany({ where: { active: true }, orderBy: { name: "asc" } }),
    prisma.category.findMany({
      where: { OR: [{ active: true }, { id: source?.categoryId ?? 0 }] },
      orderBy: { name: "asc" },
    }),
    prisma.brand.findMany({
      where: { OR: [{ active: true }, { id: source?.brandId ?? 0 }] },
      orderBy: { name: "asc" },
    }),
    prisma.supplier.findMany({
      where: { OR: [{ active: true }, { id: source?.supplierId ?? 0 }] },
      orderBy: { name: "asc" },
      take: 500,
    }),
    prisma.account.findMany({
      where: { isGroup: false, OR: [{ active: true }, { id: { in: accountIds } }] },
      orderBy: { code: "asc" },
      take: 1000,
    }),
  ]);
  const base = source ? baseUnitOf(source.units) : null;
  const image = editing
    ? await prisma.itemImage.findUnique({ where: { itemId: editing.id }, select: { updatedAt: true } })
    : null;

  const section = (title: string, note: string | null, body: React.ReactNode) => (
    <section className="ipos-card ipos-section">
      <div className="ipos-card-title">{title}</div>
      <div className="ipos-card-body">
        {note && <p className="ipos-section-note">{note}</p>}
        {body}
      </div>
    </section>
  );

  return (
    <div className="max-w-5xl">
      <ActionForm
        action={submit}
        label={editing ? "Simpan perubahan" : "Simpan item"}
        sticky
        cancelHref="/item"
        cancelLabel="Batal"
      >
        <div key={`${copy ? "salin" : "item"}-${source?.id ?? "baru"}`} className="ipos-form-sections">
          <input type="hidden" name="intent" value="save" />
          <input type="hidden" name="id" value={editing?.id ?? ""} />
          <input type="hidden" name="copyFrom" value={copy?.id ?? ""} />

          {section(
            "Umum",
            editing
              ? `Mengubah item ${editing.code}.`
              : copy
                ? `Menyalin item ${copy.code} ${copy.name}: satuan, harga, diskon, komponen rakitan, dan gambarnya ikut. Isi kode baru; barcode, stok, dan promo tidak ikut.`
                : null,
            <div className="ipos-form-grid">
              <label className="ipos-field">
                Kode item *
                <input name="code" defaultValue={editing?.code ?? ""} readOnly={!!editing} maxLength={30} />
              </label>
              <label className="ipos-field">
                Nama item *
                <input name="name" defaultValue={source?.name ?? ""} maxLength={100} />
              </label>
              <label className="ipos-field">
                Jenis item *
                <select name="type" defaultValue={source?.type ?? "GOODS"}>
                  {ITEM_TYPES.map((t) => (
                    <option key={t} value={t}>
                      {TYPE_LABEL[t]}
                    </option>
                  ))}
                </select>
              </label>
              <label className="ipos-field">
                Jenis (kelompok)
                <select name="categoryId" defaultValue={source?.categoryId ?? ""}>
                  <option value="">(Tidak ada)</option>
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="ipos-field">
                Merek
                <select name="brandId" defaultValue={source?.brandId ?? ""}>
                  <option value="">(Tidak ada)</option>
                  {brands.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="ipos-field">
                Supplier utama
                <select name="supplierId" defaultValue={source?.supplierId ?? ""}>
                  <option value="">(Tidak ada)</option>
                  {suppliers.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.code} {s.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="ipos-field">
                Rak
                <input name="rack" defaultValue={source?.rack ?? ""} maxLength={30} />
              </label>
              <label className="ipos-field md:col-span-2">
                Keterangan
                <textarea name="description" rows={2} maxLength={500} defaultValue={source?.description ?? ""} />
              </label>
            </div>,
          )}

          {section(
            "Satuan, harga, dan stok",
            source ? null : "Satuan lain, harga bertingkat, dan diskon diisi dari daftar item setelah item disimpan.",
            <div className="ipos-form-grid">
              <label className="ipos-field">
                Satuan dasar *
                {source ? (
                  <input value={base?.unit.name ?? "-"} readOnly aria-label="Satuan dasar" />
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
              {!hideCost && (
                <label className="ipos-field">
                  Harga pokok (Rp)
                  <input
                    name="costPrice"
                    type="number"
                    step="0.01"
                    min={0}
                    defaultValue={source?.costPrice.toString() ?? "0"}
                  />
                </label>
              )}
              <label className="ipos-field">
                Stok minimum (barang)
                <input
                  name="minStock"
                  type="number"
                  step="any"
                  min={0}
                  defaultValue={source?.minStock.toString() ?? "0"}
                />
              </label>
              {!editing && (
                <label className="ipos-field">
                  Barcode satuan dasar
                  <input name="barcode" maxLength={40} autoComplete="off" />
                </label>
              )}
              {!source && (
                <>
                  <label className="ipos-field">
                    Harga jual (Rp)
                    <input name="price" type="number" step="0.01" min={0} placeholder="boleh diisi nanti" />
                  </label>
                  {!hideCost && (
                    <label className="ipos-field">
                      Markup (%)
                      <input
                        name="markupPercent"
                        type="number"
                        step="0.01"
                        min={0}
                        placeholder="harga jual kosong = harga pokok + markup"
                      />
                    </label>
                  )}
                  <label className="ipos-field">
                    Komisi sales per satuan (Rp)
                    <input name="salesCommission" type="number" step="0.01" min={0} defaultValue="0" />
                  </label>
                </>
              )}
            </div>,
          )}

          {section(
            "Gambar",
            "JPEG, PNG, atau WebP, maksimal 300 KB.",
            <div className="ipos-field">
              <div className="flex flex-wrap items-center gap-4">
                {editing && (
                  <ItemImage
                    itemId={editing.id}
                    version={image ? image.updatedAt.getTime() : null}
                    name={editing.name}
                    size={64}
                  />
                )}
                <input name="image" type="file" accept="image/jpeg,image/png,image/webp" aria-label="Gambar item" />
              </div>
              {editing && (
                <span className="ipos-muted text-xs">
                  {image
                    ? "Pilih file baru untuk mengganti gambar. Untuk menghapus, buka menu Gambar di daftar item."
                    : "Item ini belum bergambar."}
                </span>
              )}
            </div>,
          )}

          {section(
            "Pengaturan item",
            null,
            <div className="flex flex-wrap gap-x-6 gap-y-2 text-sm">
              <label className="flex items-center gap-2">
                <input type="checkbox" name="forSale" defaultChecked={source?.forSale ?? true} /> Dijual
              </label>
              <label className="flex items-center gap-2">
                <input type="checkbox" name="useSerial" defaultChecked={source?.useSerial ?? false} /> Memakai nomor
                seri (barang)
              </label>
              <label className="flex items-center gap-2">
                <input type="checkbox" name="isConsignment" defaultChecked={source?.isConsignment ?? false} />{" "}
                Konsinyasi (barang)
              </label>
              <label className="flex items-center gap-2">
                <input type="checkbox" name="noPoints" defaultChecked={source?.noPoints ?? false} /> Tidak dapat poin
              </label>
              {editing && (
                <label className="flex items-center gap-2">
                  <input type="checkbox" name="active" defaultChecked={editing.active} /> Item aktif
                </label>
              )}
            </div>,
          )}

          {section(
            "Akun khusus item (opsional)",
            "Kosongkan untuk memakai Setting Perkiraan cabang. Hanya akun yang sesuai jenis item yang disimpan.",
            <div className="ipos-form-grid">
              {ACCOUNT_FIELDS.map((f) => (
                <label key={f.field} className="ipos-field">
                  {f.label} <span className="ipos-muted">(untuk {f.types.map((t) => TYPE_LABEL[t]).join(", ")})</span>
                  <select name={f.field} defaultValue={current?.[f.field] ?? ""}>
                    <option value="">(Ikut Setting Perkiraan: {f.key})</option>
                    {accounts.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.code} {a.name}
                      </option>
                    ))}
                  </select>
                </label>
              ))}
            </div>,
          )}

          {section(
            "Data pendukung pajak (opsional)",
            "Dipakai saat faktur pajak diimpor ke Coretax. Sesuaikan kodenya dengan referensi barang dan jasa dari DJP.",
            <div className="ipos-form-grid">
              <label className="ipos-field">
                Opsi barang/jasa
                <select name="taxKind" defaultValue={source?.taxKind ?? ""}>
                  <option value="">(Belum diisi)</option>
                  {Object.entries(TAX_KINDS).map(([k, label]) => (
                    <option key={k} value={k}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="ipos-field">
                Kode referensi
                <input name="taxCode" defaultValue={source?.taxCode ?? ""} maxLength={20} autoComplete="off" />
              </label>
            </div>,
          )}
        </div>
      </ActionForm>
    </div>
  );
}
