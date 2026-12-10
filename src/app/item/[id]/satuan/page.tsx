import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ActionForm } from "@/components/action-form";
import { AppShell } from "@/components/app-shell";
import { can, requirePermission } from "@/lib/auth";
import { baseUnitOf, loadItem } from "@/lib/item";
import { submit } from "./actions";

type Raw = string | string[] | undefined;

async function Isi({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ saved?: Raw }> }) {
  const { user } = await requirePermission("item.view");
  const canUpdate = can(user.role.permissions, "item.update");
  const n = Number((await params).id);
  const item = Number.isInteger(n) && n > 0 ? await loadItem(n) : null;
  if (!item) notFound();
  const saved = (await searchParams).saved === "1";
  const base = baseUnitOf(item.units);
  const rows = [...item.units].sort((a, b) => Number(a.conversion.toString()) - Number(b.conversion.toString()));
  const num = (v: { toString(): string }) => String(Number(v.toString()));

  return (
    <div className="flex flex-col gap-4">
      {saved && <p role="status" className="ipos-success">Satuan tersimpan.</p>}
      <section className="ipos-card">
        <div className="ipos-card-title">Satuan dan barcode · {item.code} {item.name}</div>
        <div className="ipos-table-wrap">
          <table className="ipos-table">
            <thead>
              <tr><th>SATUAN</th><th>KONVERSI</th><th>BARCODE</th><th className="num">HARGA POKOK</th><th className="num">KOMISI</th><th>AKSI</th></tr>
            </thead>
            <tbody>
              {rows.map((u) => {
                const isBase = base?.id === u.id;
                return (
                  <tr key={u.id}>
                    <td className="font-semibold">{u.unit.name}{isBase && <span className="ipos-muted"> (dasar)</span>}</td>
                    <td>{isBase ? "1" : `1 ${u.unit.name} = ${num(u.conversion)} ${base?.unit.name ?? ""}`}</td>
                    <td className="font-mono">{u.barcode ?? "-"}</td>
                    <td className="num">{u.cost.toFixed(2)}</td>
                    <td className="num">{u.salesCommission.toFixed(2)}</td>
                    <td>
                      <div className="flex flex-wrap items-center gap-3">
                        {canUpdate && <Link href={`/item/${item.id}/satuan/${u.id}/ubah`} className="underline">Ubah</Link>}
                        {canUpdate && !isBase && (
                          <ActionForm action={submit} label="Hapus">
                            <input type="hidden" name="intent" value="delete" />
                            <input type="hidden" name="id" value={u.id} />
                            <input type="hidden" name="itemId" value={item.id} />
                          </ActionForm>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
      <p className="ipos-muted text-xs">
        Satuan dasar selalu berkonversi 1 dan tidak bisa dihapus. Menjual 2 {rows.find((r) => base?.id !== r.id)?.unit.name ?? "satuan besar"} mengurangi stok sebanyak 2 × konversi dalam satuan dasar.
      </p>
    </div>
  );
}

async function Heading({ params }: { params: Promise<{ id: string }> }) {
  const { user } = await requirePermission("item.view");
  const id = (await params).id;
  const links = (
    <div className="flex gap-2">
      <Link href="/item" className="ipos-btn">Kembali ke daftar</Link>
      {can(user.role.permissions, "item.update") && <Link href={`/item/${id}/satuan/baru`} className="ipos-btn ipos-btn-primary">Tambah satuan</Link>}
    </div>
  );
  return links;
}

export default function Page({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ saved?: Raw }> }) {
  return (
    <AppShell
      active="/item"
      title="Satuan dan Barcode Item"
      description="Satuan konversi (pak, dus, pcs) dengan barcode tiap satuan."
      actions={<Suspense fallback={null}><Heading params={params} /></Suspense>}
    >
      <Suspense fallback={<div className="ipos-card ipos-card-body">Memuat...</div>}>
        <Isi params={params} searchParams={searchParams} />
      </Suspense>
    </AppShell>
  );
}