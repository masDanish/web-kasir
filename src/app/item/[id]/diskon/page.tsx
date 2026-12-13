import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ActionForm } from "@/components/action-form";
import { AppShell } from "@/components/app-shell";
import { TableCard } from "@/components/data-table";
import { EditLink, RowActions } from "@/components/row-actions";
import { Skeleton } from "@/components/skeleton";
import { can, requirePermission } from "@/lib/core/auth";
import { loadItemDiscounts } from "@/lib/catalog/item-discount";
import { applyDiscount, parseDiscount, roundMoney } from "@/lib/catalog/pricing";
import { submit } from "./actions";

type Raw = string | string[] | undefined;
type P = Promise<{ id: string }>;

// contoh hasil pada harga Rp100.000; format salah ditampilkan sebagai "-"
function preview(discount: string | null | undefined) {
  try {
    return roundMoney(applyDiscount("100000", parseDiscount(discount))).toFixed(2);
  } catch {
    return "-";
  }
}

async function Isi({ params, searchParams }: { params: P; searchParams: Promise<{ saved?: Raw }> }) {
  const { user } = await requirePermission("item.view");
  const canUpdate = can(user.role.permissions, "item.update");
  const n = Number((await params).id);
  const item = Number.isInteger(n) && n > 0 ? await loadItemDiscounts(n) : null;
  if (!item) notFound();
  const saved = (await searchParams).saved === "1";

  return (
    <div className="flex flex-col gap-4">
      {saved && (
        <p role="status" className="ipos-success">
          Diskon tersimpan.
        </p>
      )}

      <section className="ipos-card">
        <div className="ipos-card-title">
          Diskon bawaan item · {item.code} {item.name}
        </div>
        <div className="ipos-card-body">
          {canUpdate ? (
            <ActionForm action={submit} label="Simpan diskon item">
              <div key={item.discount ?? ""} className="ipos-form-grid max-w-3xl">
                <input type="hidden" name="intent" value="item" />
                <input type="hidden" name="itemId" value={item.id} />
                <label className="ipos-field">
                  Diskon bertingkat (contoh 10+5+2, kosong = tanpa diskon)
                  <input name="discount" defaultValue={item.discount ?? ""} maxLength={40} autoComplete="off" />
                </label>
              </div>
            </ActionForm>
          ) : (
            <p>{item.discount ?? "Tanpa diskon"}</p>
          )}
          <p className="ipos-muted mt-3 text-xs">
            Contoh pada harga Rp100.000: {preview(item.discount)}. Diskon dihitung berurutan, bukan dijumlahkan.
          </p>
        </div>
      </section>

      <TableCard
        title="Diskon grup pelanggan untuk item ini"
        rows={item.groupDiscounts}
        empty="Belum ada diskon grup."
        columns={[
          { header: "Grup", cell: (d) => d.group.name },
          { header: "Mulai jumlah", cell: (d) => String(Number(d.minQty.toString())) },
          { header: "Diskon", cell: (d) => <span className="font-mono">{d.discount}</span> },
          { header: "Contoh Rp100.000", className: "num", cell: (d) => preview(d.discount) },
          {
            header: "Aksi",
            className: "text-right",
            cell: (d) =>
              canUpdate && (
                <RowActions>
                  <EditLink href={`/item/${item.id}/diskon/${d.id}/ubah`} />
                  <ActionForm action={submit} label="Hapus" iconOnly itemKind="diskon">
                    <input type="hidden" name="intent" value="delete" />
                    <input type="hidden" name="id" value={d.id} />
                    <input type="hidden" name="itemId" value={item.id} />
                  </ActionForm>
                </RowActions>
              ),
          },
        ]}
      />

      <p className="ipos-muted text-xs">
        Urutan pemakaian (hanya satu sumber yang dipakai, tidak ditumpuk): promo berjadwal → diskon grup untuk item ini
        → diskon grup pelanggan (menu Grup Pelanggan) → diskon bawaan item.
      </p>
    </div>
  );
}

async function Heading({ params }: { params: P }) {
  const { user } = await requirePermission("item.view");
  const id = (await params).id;
  return (
    <div className="flex gap-2">
      <Link href="/item" className="ipos-btn">
        Kembali ke daftar
      </Link>
      {can(user.role.permissions, "item.update") && (
        <Link href={`/item/${id}/diskon/baru`} className="ipos-btn ipos-btn-primary">
          Tambah diskon grup
        </Link>
      )}
    </div>
  );
}

export default function Page({ params, searchParams }: { params: P; searchParams: Promise<{ saved?: Raw }> }) {
  return (
    <AppShell
      active="/item"
      title="Diskon Item"
      description="Diskon bertingkat per item dan diskon per grup pelanggan."
      actions={
        <Suspense fallback={null}>
          <Heading params={params} />
        </Suspense>
      }
    >
      <Suspense fallback={<Skeleton />}>
        <Isi params={params} searchParams={searchParams} />
      </Suspense>
    </AppShell>
  );
}
