import Link from "next/link";
import { Suspense } from "react";
import { ActionForm } from "@/components/action-form";
import { AppShell } from "@/components/app-shell";
import { DataTable } from "@/components/data-table";
import { ItemImage } from "@/components/item-image";
import { can, requirePermission } from "@/lib/auth";
import { baseUnitOf, TYPE_LABEL } from "@/lib/item";
import { pageInfo, readParams } from "@/lib/paging";
import { prisma } from "@/lib/prisma";
import { submit } from "./actions";

type Raw = string | string[] | undefined;
type SP = Promise<{ q?: Raw; page?: Raw; saved?: Raw }>;

async function Isi({ searchParams }: { searchParams: SP }) {
  const { user } = await requirePermission("item.view");
  const perms = user.role.permissions;
  const canUpdate = can(perms, "item.update");
  const canDelete = can(perms, "item.delete");

  const sp = await searchParams;
  const { q, page } = readParams(sp);
  const saved = sp.saved === "1";
  const like = (v: string) => ({ contains: v, mode: "insensitive" as const });
  const where = q
    ? { OR: [{ code: like(q) }, { name: like(q) }, { units: { some: { barcode: like(q) } } }] }
    : {};

  const total = await prisma.item.count({ where });
  const info = pageInfo(total, page);
  const rows = await prisma.item.findMany({
    where,
    include: { category: true, units: { include: { unit: true } }, image: { select: { updatedAt: true } } },
    orderBy: [{ name: "asc" }, { id: "asc" }],
    skip: info.skip,
    take: info.take,
  });

  return (
    <div className="flex flex-col gap-4">
      {saved && <p role="status" className="ipos-success">Item tersimpan.</p>}
      <DataTable
        basePath="/item"
        q={q}
        total={total}
        current={info.current}
        pages={info.pages}
        rows={rows}
        columns={[
          { header: "Gambar", cell: (r) => <ItemImage itemId={r.id} version={r.image?.updatedAt.getTime() ?? null} name={r.name} size={36} /> },
          { header: "Kode", cell: (r) => r.code },
          { header: "Nama", cell: (r) => (r.active ? r.name : `${r.name} (nonaktif)`) },
          { header: "Jenis item", cell: (r) => TYPE_LABEL[r.type] ?? r.type },
          { header: "Kelompok", cell: (r) => r.category?.name ?? "-" },
          { header: "Satuan dasar", cell: (r) => baseUnitOf(r.units)?.unit.name ?? "-" },
          { header: "Harga pokok", cell: (r) => r.costPrice.toFixed(2) },
          {
            header: "Aksi",
            cell: (r) => (
              <div className="flex flex-wrap items-center gap-3">
                {canUpdate && <Link href={`/item/${r.id}/ubah`} className="underline">Ubah</Link>}
                <Link href={`/item/${r.id}/satuan`} className="underline">Satuan</Link>
                <Link href={`/item/${r.id}/harga`} className="underline">Harga</Link>
                <Link href={`/item/${r.id}/diskon`} className="underline">Diskon</Link>
                <Link href={`/item/${r.id}/foto`} className="underline">Gambar</Link>
                {r.type === "ASSEMBLY" && <Link href={`/item/${r.id}/rakitan`} className="underline">Komponen</Link>}
                {canUpdate && (
                  <ActionForm action={submit} label={r.active ? "Nonaktifkan" : "Aktifkan"}>
                    <input type="hidden" name="intent" value="toggle" />
                    <input type="hidden" name="id" value={r.id} />
                  </ActionForm>
                )}
                {canDelete && (
                  <ActionForm action={submit} label="Hapus">
                    <input type="hidden" name="intent" value="delete" />
                    <input type="hidden" name="id" value={r.id} />
                  </ActionForm>
                )}
              </div>
            ),
          },
        ]}
      />
    </div>
  );
}

async function NewButton() {
  const { user } = await requirePermission("item.view");
  if (!can(user.role.permissions, "item.create")) return null;
  return <Link href="/item/baru" className="ipos-btn ipos-btn-primary">Item baru</Link>;
}

export default function Page({ searchParams }: { searchParams: SP }) {
  return (
    <AppShell
      active="/item"
      title="Daftar Item"
      description="Barang, jasa, dan non inventory. Cari berdasarkan kode, nama, atau barcode."
      actions={<Suspense fallback={null}><NewButton /></Suspense>}
    >
      <Suspense fallback={<div className="ipos-card ipos-card-body">Memuat...</div>}>
        <Isi searchParams={searchParams} />
      </Suspense>
    </AppShell>
  );
}