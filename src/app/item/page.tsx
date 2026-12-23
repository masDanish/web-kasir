import { Suspense } from "react";
import { jumlah, rp } from "@/lib/core/format";
import { Barcode, CircleDollarSign, Copy, Image as ImageIcon, Layers, Percent, Ruler, ScrollText } from "lucide-react";
import { ActionForm } from "@/components/action-form";
import { AppShell } from "@/components/app-shell";
import { DataTable } from "@/components/data-table";
import { ItemImage } from "@/components/item-image";
import { AddLink } from "@/components/page-intro";
import { EditLink, IconLink, RowActions } from "@/components/row-actions";
import { Skeleton } from "@/components/skeleton";
import { StatusBadge } from "@/components/status-badge";
import { can, requirePermission } from "@/lib/core/auth";
import { readGeneral } from "@/lib/core/app-settings";
import { baseUnitOf, ITEM_TYPES, TYPE_LABEL } from "@/lib/catalog/item";
import { first, pageInfo, readParams } from "@/lib/core/paging";
import { countItems, ITEM_SORTS, pageItemIds, type ItemSort } from "@/lib/catalog/item-search";
import { limitedBy } from "@/lib/core/limits";
import { prisma } from "@/lib/core/prisma";
import { submit } from "./actions";

type Raw = string | string[] | undefined;
type SP = Promise<{ q?: Raw; page?: Raw; saved?: Raw; tipe?: Raw; gudang?: Raw; urut?: Raw; arah?: Raw; data?: Raw }>;

async function Isi({ searchParams }: { searchParams: SP }) {
  const { user, branch } = await requirePermission("item.view");
  const perms = user.role.permissions;
  const canCreate = can(perms, "item.create");
  const canUpdate = can(perms, "item.update");
  const canDelete = can(perms, "item.delete");
  const canLabel = can(perms, "label.view");

  const sp = await searchParams;
  const { q, page } = readParams(sp);
  const saved = sp.saved === "1";

  const type = ITEM_TYPES.find((t) => t === first(sp.tipe));
  const sort: ItemSort = Object.hasOwn(ITEM_SORTS, first(sp.urut)) ? (first(sp.urut) as ItemSort) : "nama";
  const desc = first(sp.arah) === "turun";
  // stok hanya dari gudang cabang yang sedang dipakai, tanpa gudang transit
  const warehouses = await prisma.warehouse.findMany({
    where: { branchId: branch.id, isTransit: false },
    orderBy: { name: "asc" },
    select: { id: true, name: true },
  });
  const warehouse = warehouses.find((w) => String(w.id) === first(sp.gudang));
  const sellableDefault = (await readGeneral()).sellableList;
  const sellable = sp.data === undefined ? sellableDefault : first(sp.data) === "dijual";
  const params: Record<string, string> = {
    ...(sellable !== sellableDefault && { data: sellable ? "dijual" : "semua" }),
    ...(type && { tipe: type }),
    ...(warehouse && { gudang: String(warehouse.id) }),
    ...(sort !== "nama" && { urut: sort }),
    ...(desc && { arah: "turun" }),
  };

  const total = await countItems(q, type, sellable);
  const info = await pageInfo(total, page);
  const ids = await pageItemIds(q, info.skip, info.take, { type, sort, desc, sellable });
  const found = await prisma.item.findMany({
    where: { id: { in: ids } },
    include: { category: true, units: { include: { unit: true } }, image: { select: { updatedAt: true } } },
  });
  const balances = await prisma.stockBalance.groupBy({
    by: ["itemId"],
    where: { itemId: { in: ids }, warehouseId: { in: warehouse ? [warehouse.id] : warehouses.map((w) => w.id) } },
    _sum: { qty: true },
  });
  const stock = new Map(balances.map((b) => [b.itemId, b._sum.qty]));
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
        excel
        q={q}
        total={total}
        current={info.current}
        pages={info.pages}
        rows={rows}
        params={params}
        filters={
          <>
            <select
              key={`d${sellable}`}
              name="data"
              defaultValue={sellable ? "dijual" : "semua"}
              className="ipos-input"
              aria-label="Data yang ditampilkan"
            >
              <option value="semua">Semua data</option>
              <option value="dijual">Masih dijual</option>
            </select>
            <select
              key={`t${type}`}
              name="tipe"
              defaultValue={type ?? ""}
              className="ipos-input"
              aria-label="Tipe item"
            >
              <option value="">Semua tipe</option>
              {ITEM_TYPES.map((t) => (
                <option key={t} value={t}>
                  {TYPE_LABEL[t]}
                </option>
              ))}
            </select>
            <select
              key={`g${warehouse?.id}`}
              name="gudang"
              defaultValue={warehouse?.id ?? ""}
              className="ipos-input"
              aria-label="Stok di gudang"
            >
              <option value="">Stok semua gudang</option>
              {warehouses.map((w) => (
                <option key={w.id} value={w.id}>
                  Stok {w.name}
                </option>
              ))}
            </select>
            <select key={`u${sort}`} name="urut" defaultValue={sort} className="ipos-input" aria-label="Urut berdasar">
              {Object.entries(ITEM_SORTS).map(([k, label]) => (
                <option key={k} value={k}>
                  Urut {label.toLowerCase()}
                </option>
              ))}
            </select>
            <select
              key={`a${desc}`}
              name="arah"
              defaultValue={desc ? "turun" : "naik"}
              className="ipos-input"
              aria-label="Arah urutan"
            >
              <option value="naik">A ke Z</option>
              <option value="turun">Z ke A</option>
            </select>
          </>
        }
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
          {
            header: "Stok",
            className: "num",
            cell: (r) => (r.type === "GOODS" ? jumlah(stock.get(r.id) ?? 0) : "—"),
          },
          ...(limitedBy(user.role, "pokokitem")
            ? []
            : [{ header: "Harga pokok", className: "num", cell: (r: (typeof rows)[number]) => rp(r.costPrice) }]),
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
                {canCreate && (
                  <IconLink href={`/item/baru?dari=${r.id}`} label="Duplikasi">
                    <Copy size={15} />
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
