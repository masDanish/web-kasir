import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ActionForm } from "@/components/action-form";
import { AppShell } from "@/components/app-shell";
import { Prisma } from "@/generated/prisma/client";
import { can, requirePermission } from "@/lib/auth";
import { baseUnitOf, TYPE_LABEL } from "@/lib/item";
import { loadAssembly } from "@/lib/item-assembly";
import { submit } from "./actions";

type Raw = string | string[] | undefined;
type P = Promise<{ id: string }>;

async function Isi({ params, searchParams }: { params: P; searchParams: Promise<{ saved?: Raw }> }) {
  const { user } = await requirePermission("item.view");
  const canUpdate = can(user.role.permissions, "item.update");
  const n = Number((await params).id);
  const item = Number.isInteger(n) && n > 0 ? await loadAssembly(n) : null;
  if (!item) notFound();
  if (item.type !== "ASSEMBLY") {
    return <p className="ipos-error">Item {item.code} berjenis {TYPE_LABEL[item.type] ?? item.type}. Komponen hanya untuk item berjenis Rakitan. Ubah jenis item lebih dulu bila perlu.</p>;
  }
  const saved = (await searchParams).saved === "1";
  const total = item.components.reduce(
    (sum, p) => sum.plus(new Prisma.Decimal(p.component.costPrice).mul(new Prisma.Decimal(p.qty))),
    new Prisma.Decimal(0),
  );

  return (
    <div className="flex flex-col gap-4">
      {saved && <p role="status" className="ipos-success">Komponen tersimpan.</p>}
      <section className="ipos-card">
        <div className="ipos-card-title">Komponen rakitan · {item.code} {item.name}</div>
        <div className="ipos-table-wrap">
          <table className="ipos-table">
            <thead>
              <tr><th>KODE</th><th>KOMPONEN</th><th>JENIS</th><th className="num">JUMLAH</th><th>SATUAN DASAR</th><th className="num">HARGA POKOK</th><th>AKSI</th></tr>
            </thead>
            <tbody>
              {item.components.length === 0 ? (
                <tr><td colSpan={7} className="ipos-muted">Belum ada komponen. Rakitan tanpa komponen belum bisa dijual.</td></tr>
              ) : item.components.map((p) => (
                <tr key={p.componentId}>
                  <td className="font-mono">{p.component.code}</td>
                  <td>{p.component.name}</td>
                  <td>{TYPE_LABEL[p.component.type] ?? p.component.type}</td>
                  <td className="num">{String(Number(p.qty.toString()))}</td>
                  <td>{baseUnitOf(p.component.units)?.unit.name ?? "-"}</td>
                  <td className="num">{p.component.costPrice.toFixed(2)}</td>
                  <td>
                    {canUpdate && (
                      <div className="flex flex-wrap items-center gap-3">
                        <Link href={`/item/${item.id}/rakitan/${p.componentId}/ubah`} className="underline">Ubah</Link>
                        <ActionForm action={submit} label="Hapus">
                          <input type="hidden" name="intent" value="delete" />
                          <input type="hidden" name="assemblyId" value={item.id} />
                          <input type="hidden" name="componentId" value={p.componentId} />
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
        Perkiraan harga pokok dari harga pokok master komponen: Rp{total.toFixed(2)} per rakitan. Harga pokok sebenarnya diambil dari lapisan stok komponen saat transaksi.
        Menjual rakitan mengurangi stok komponennya, bukan stok rakitan.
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
      {can(user.role.permissions, "item.update") && <Link href={`/item/${id}/rakitan/baru`} className="ipos-btn ipos-btn-primary">Tambah komponen</Link>}
    </div>
  );
}

export default function Page({ params, searchParams }: { params: P; searchParams: Promise<{ saved?: Raw }> }) {
  return (
    <AppShell
      active="/item"
      title="Komponen Rakitan"
      description="Barang penyusun item rakitan beserta jumlahnya."
      actions={<Suspense fallback={null}><Heading params={params} /></Suspense>}
    >
      <Suspense fallback={<div className="ipos-card ipos-card-body">Memuat...</div>}>
        <Isi params={params} searchParams={searchParams} />
      </Suspense>
    </AppShell>
  );
}