import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ActionForm } from "@/components/action-form";
import { AppShell } from "@/components/app-shell";
import { can, requirePermission } from "@/lib/auth";
import { loadItemDiscounts } from "@/lib/item-discount";
import { applyDiscount, parseDiscount, roundMoney } from "@/lib/pricing";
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
      {saved && <p role="status" className="ipos-success">Diskon tersimpan.</p>}

      <section className="ipos-card">
        <div className="ipos-card-title">Diskon bawaan item · {item.code} {item.name}</div>
        <div className="ipos-card-body">
          {canUpdate ? (
            <ActionForm action={submit} label="Simpan diskon item">
              <div key={item.discount ?? ""} className="ipos-form-grid max-w-3xl">
                <input type="hidden" name="intent" value="item" />
                <input type="hidden" name="itemId" value={item.id} />
                <label className="ipos-field">Diskon bertingkat (contoh 10+5+2, kosong = tanpa diskon)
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

      <section className="ipos-card">
        <div className="ipos-card-title">Diskon grup pelanggan untuk item ini</div>
        <div className="ipos-table-wrap">
          <table className="ipos-table">
            <thead>
              <tr><th>GRUP</th><th>MULAI JUMLAH</th><th>DISKON</th><th className="num">CONTOH Rp100.000</th><th>AKSI</th></tr>
            </thead>
            <tbody>
              {item.groupDiscounts.length === 0 ? (
                <tr><td colSpan={5} className="ipos-muted">Belum ada diskon grup.</td></tr>
              ) : item.groupDiscounts.map((d) => (
                <tr key={d.id}>
                  <td className="font-semibold">{d.group.name}</td>
                  <td>{String(Number(d.minQty.toString()))}</td>
                  <td className="font-mono">{d.discount}</td>
                  <td className="num">{preview(d.discount)}</td>
                  <td>
                    {canUpdate && (
                      <div className="flex flex-wrap items-center gap-3">
                        <Link href={`/item/${item.id}/diskon/${d.id}/ubah`} className="underline">Ubah</Link>
                        <ActionForm action={submit} label="Hapus">
                          <input type="hidden" name="intent" value="delete" />
                          <input type="hidden" name="id" value={d.id} />
                          <input type="hidden" name="itemId" value={item.id} />
                        </ActionForm>
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <p className="ipos-muted text-xs">
        Urutan pemakaian (hanya satu sumber yang dipakai, tidak ditumpuk): promo berjadwal → diskon grup untuk item ini → diskon grup pelanggan (menu Grup Pelanggan) → diskon bawaan item.
      </p>
    </div>
  );
}

async function Heading({ params }: { params: P }) {
  const { user } = await requirePermission("item.view");
  const id = (await params).id;
  return (
    <div className="flex gap-2">
      <Link href="/item" className="ipos-btn">Kembali ke daftar</Link>
      {can(user.role.permissions, "item.update") && <Link href={`/item/${id}/diskon/baru`} className="ipos-btn ipos-btn-primary">Tambah diskon grup</Link>}
    </div>
  );
}

export default function Page({ params, searchParams }: { params: P; searchParams: Promise<{ saved?: Raw }> }) {
  return (
    <AppShell
      active="/item"
      title="Diskon Item"
      description="Diskon bertingkat per item dan diskon per grup pelanggan."
      actions={<Suspense fallback={null}><Heading params={params} /></Suspense>}
    >
      <Suspense fallback={<div className="ipos-card ipos-card-body">Memuat...</div>}>
        <Isi params={params} searchParams={searchParams} />
      </Suspense>
    </AppShell>
  );
}