import { Suspense } from "react";
import { rp } from "@/lib/core/format";
import { Barcode, CircleDollarSign, Image as ImageIcon, Layers, Percent, Ruler, ScrollText } from "lucide-react";
import { ActionForm } from "@/components/action-form";
import { AppShell } from "@/components/app-shell";
import { DataTable } from "@/components/data-table";
import { ItemImage } from "@/components/item-image";
import { AddLink } from "@/components/page-intro";
import { EditLink, IconLink, RowActions } from "@/components/row-actions";
import { Skeleton } from "@/components/skeleton";
import { StatusBadge } from "@/components/status-badge";
import { can, requirePermission } from "@/lib/core/auth";
import { baseUnitOf, TYPE_LABEL } from "@/lib/catalog/item";
import { pageInfo, readParams } from "@/lib/core/paging";
import { countItems, pageItemIds } from "@/lib/catalog/item-search";
import { prisma } from "@/lib/core/prisma";
import { submit } from "./actions";

type Raw = string | string[] | undefined;
type SP = Promise<{ q?: Raw; page?: Raw; saved?: Raw }>;

async function Isi({ searchParams }: { searchParams: SP }) {
  const { user } = await requirePermission("item.view");
  const perms = user.role.permissions;
  const canCreate = can(perms, "item.create");
  const canUpdate = can(perms, "item.update");
  const canDelete = can(perms, "item.delete");
  const canLabel = can(perms, "label.view");

  const sp = await searchParams;
  const { q, page } = readParams(sp);
  const saved = sp.saved === "1";

  const total = await countItems(q);
  const info = await pageInfo(total, page);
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
            header: "Item",
            cell: (r) => (
              <div className="ipos-sales-item">
                <ItemImage itemId={r.id} version={r.image?.updatedAt.getTime() ?? null} name={r.name} size={36} />
                <div>
                  {r.name}
                  <small className="ipos-muted block">{r.code}</small>
                </div>
              </div>
            ),
          },
          {
            header: "Jenis",
            cell: (r) => (
              <>
                {r.category?.name ?? "—"}
                <small className="ipos-muted block">{TYPE_LABEL[r.type] ?? r.type}</small>
              </>
            ),
          },
          { header: "Satuan", cell: (r) => baseUnitOf(r.units)?.unit.name ?? "—" },
          { header: "Harga pokok", className: "num", cell: (r) => rp(r.costPrice) },
          {
            header: "Kelola",
            cell: (r) => (
              <div className="ipos-item-links">
                <IconLink href={`/item/${r.id}/satuan`} label="Satuan">
                  <Ruler size={15} />
                </IconLink>
                <IconLink href={`/item/${r.id}/harga`} label="Harga">
                  <CircleDollarSign size={15} />
                </IconLink>
                <IconLink href={`/item/${r.id}/diskon`} label="Diskon">
                  <Percent size={15} />
                </IconLink>
                <IconLink href={`/kartu-stok?item=${encodeURIComponent(r.code)}`} label="Kartu stok">
                  <ScrollText size={15} />
                </IconLink>
                <IconLink href={`/item/${r.id}/foto`} label="Gambar">
                  <ImageIcon size={15} />
                </IconLink>
                {canLabel && (
                  <IconLink href={`/label?item=${r.id}`} label="Cetak barcode">
                    <Barcode size={15} />
                  </IconLink>
                )}
                {r.type === "ASSEMBLY" && (
                  <IconLink href={`/item/${r.id}/rakitan`} label="Komponen">
                    <Layers size={15} />
                  </IconLink>
                )}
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
