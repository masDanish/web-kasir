import { Suspense } from "react";
import { ActionForm } from "@/components/action-form";
import { AppShell } from "@/components/app-shell";
import { DataTable } from "@/components/data-table";
import { ItemImage } from "@/components/item-image";
import { AddLink } from "@/components/page-intro";
import { ChipLink, EditLink, RowActions } from "@/components/row-actions";
import { Skeleton } from "@/components/skeleton";
import { StatusBadge } from "@/components/status-badge";
import { can, requirePermission } from "@/lib/core/auth";
import { baseUnitOf, TYPE_LABEL } from "@/lib/catalog/item";
import { pageInfo, readParams } from "@/lib/core/paging";
import { countItems, pageItemIds } from "@/lib/catalog/item-search";
import { prisma } from "@/lib/core/prisma";
import { submit } from "./actions";
import Link from "next/link";

type Raw = string | string[] | undefined;
type SP = Promise<{ q?: Raw; page?: Raw; saved?: Raw }>;

async function Isi({ searchParams }: { searchParams: SP }) {
  const { user } = await requirePermission("item.view");
  const perms = user.role.permissions;
  const canCreate = can(perms, "item.create");
  const canUpdate = can(perms, "item.update");
  const canDelete = can(perms, "item.delete");

  const sp = await searchParams;
  const { q, page } = readParams(sp);
  const saved = sp.saved === "1";

  const total = await countItems(q);
  const info = pageInfo(total, page);
  const ids = await pageItemIds(q, info.skip, info.take);
  const found = await prisma.item.findMany({
    where: { id: { in: ids } },
    include: { category: true, units: { include: { unit: true } }, image: { select: { updatedAt: true } } },
  });
  const rows = found.sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id)); // urutan dari pageItemIds

  return (
    <div className="flex flex-col gap-5">
      {saved && (
        <p role="status" className="ipos-success">
          Item tersimpan.
        </p>
      )}
      <DataTable
        basePath="/item"
        q={q}
        total={total}
        current={info.current}
        pages={info.pages}
        rows={rows}
        action={canCreate ? <AddLink href="/item/baru" label="Tambah Item" /> : null}
        columns={[
          {
            header: "Gambar",
            cell: (r) => (
              <ItemImage itemId={r.id} version={r.image?.updatedAt.getTime() ?? null} name={r.name} size={36} />
            ),
          },
          { header: "Kode", cell: (r) => <span className="font-mono">{r.code}</span> },
          { header: "Nama", cell: (r) => <span className="font-semibold">{r.name}</span> },
          { header: "Jenis item", cell: (r) => TYPE_LABEL[r.type] ?? r.type },
          { header: "Kelompok", cell: (r) => r.category?.name ?? "—" },
          { header: "Satuan dasar", cell: (r) => baseUnitOf(r.units)?.unit.name ?? "—" },
          { header: "Harga pokok", className: "num", cell: (r) => r.costPrice.toFixed(2) },
          {
            header: "Kelola",
            cell: (r) => (
              <div className="flex flex-wrap items-center gap-1.5">
                <ChipLink href={`/item/${r.id}/satuan`}>Satuan</ChipLink>
                <ChipLink href={`/item/${r.id}/harga`}>Harga</ChipLink>
                <ChipLink href={`/item/${r.id}/diskon`}>Diskon</ChipLink>
                <Link href={`/kartu-stok?item=${encodeURIComponent(r.code)}`} className="underline">
                  Kartu stok
                </Link>
                <ChipLink href={`/item/${r.id}/foto`}>Gambar</ChipLink>
                {r.type === "ASSEMBLY" && <ChipLink href={`/item/${r.id}/rakitan`}>Komponen</ChipLink>}
              </div>
            ),
          },
          {
            header: "Status",
            className: "ipos-status-column",
            cell: (r) => (
              <div className="ipos-status-cell">
                <StatusBadge active={r.active} />
                {canUpdate && (
                  <ActionForm
                    action={submit}
                    label={r.active ? "Nonaktifkan" : "Aktifkan"}
                    switchToggle
                    active={r.active}
                  >
                    <input type="hidden" name="intent" value="toggle" />
                    <input type="hidden" name="id" value={r.id} />
                  </ActionForm>
                )}
              </div>
            ),
          },
          {
            header: "Aksi",
            className: "text-right",
            cell: (r) => (
              <RowActions>
                {canUpdate && <EditLink href={`/item/${r.id}/ubah`} label={`Ubah ${r.name}`} />}
                {canDelete && (
                  <ActionForm action={submit} label="Hapus" iconOnly itemKind="Item" itemName={r.name}>
                    <input type="hidden" name="intent" value="delete" />
                    <input type="hidden" name="id" value={r.id} />
                  </ActionForm>
                )}
              </RowActions>
            ),
          },
        ]}
      />
    </div>
  );
}

export default function Page({ searchParams }: { searchParams: SP }) {
  return (
    <AppShell active="/item" title="Daftar Item" description="Barang, jasa, dan non inventory.">
      <Suspense fallback={<Skeleton />}>
        <Isi searchParams={searchParams} />
      </Suspense>
    </AppShell>
  );
}
