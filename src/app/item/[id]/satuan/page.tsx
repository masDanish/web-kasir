import { rp } from "@/lib/core/format";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ActionForm } from "@/components/action-form";
import { AppShell } from "@/components/app-shell";
import { TableCard } from "@/components/data-table";
import { EditLink, RowActions } from "@/components/row-actions";
import { Skeleton } from "@/components/skeleton";
import { can, requirePermission } from "@/lib/core/auth";
import { limitedBy } from "@/lib/core/limits";
import { baseUnitOf, loadItem } from "@/lib/catalog/item";
import { submit } from "./actions";

type Raw = string | string[] | undefined;

async function Isi({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ saved?: Raw }>;
}) {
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
      {saved && (
        <p role="status" className="ipos-success">
          Satuan tersimpan.
        </p>
      )}
      <TableCard
        title={`Satuan dan barcode · ${item.code} ${item.name}`}
        rows={rows}
        empty="Belum ada satuan."
        columns={[
          {
            header: "Satuan",
            cell: (u) => (
              <>
                {u.unit.name}
                {base?.id === u.id && <span className="ipos-muted"> (dasar)</span>}
              </>
            ),
          },
          {
            header: "Konversi",
            cell: (u) => (base?.id === u.id ? "1" : `1 ${u.unit.name} = ${num(u.conversion)} ${base?.unit.name ?? ""}`),
          },
          { header: "Barcode", cell: (u) => <span className="font-mono">{u.barcode ?? "—"}</span> },
          ...(limitedBy(user.role, "pokokitem")
            ? []
            : [{ header: "Harga pokok", className: "num", cell: (u: (typeof rows)[number]) => rp(u.cost) }]),
          { header: "Komisi", className: "num", cell: (u) => rp(u.salesCommission) },
          {
            header: "Aksi",
            className: "text-right",
            cell: (u) => (
              <RowActions>
                {canUpdate && <EditLink href={`/item/${item.id}/satuan/${u.id}/ubah`} />}
                {canUpdate && base?.id !== u.id && (
                  <ActionForm action={submit} label="Hapus" iconOnly itemKind="satuan">
                    <input type="hidden" name="intent" value="delete" />
                    <input type="hidden" name="id" value={u.id} />
                    <input type="hidden" name="itemId" value={item.id} />
                  </ActionForm>
                )}
              </RowActions>
            ),
          },
        ]}
      />
      <p className="ipos-muted text-xs">
        Satuan dasar selalu berkonversi 1 dan tidak bisa dihapus. Menjual 2{" "}
        {rows.find((r) => base?.id !== r.id)?.unit.name ?? "satuan besar"} mengurangi stok sebanyak 2 × konversi dalam
        satuan dasar.
      </p>
    </div>
  );
}

async function Heading({ params }: { params: Promise<{ id: string }> }) {
  const { user } = await requirePermission("item.view");
  const id = (await params).id;
  const links = (
    <div className="flex gap-2">
      <Link href="/item" className="ipos-btn">
        Kembali ke daftar
      </Link>
      {can(user.role.permissions, "item.update") && (
        <Link href={`/item/${id}/satuan/baru`} className="ipos-btn ipos-btn-primary">
          Tambah satuan
        </Link>
      )}
    </div>
  );
  return links;
}

export default function Page({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ saved?: Raw }>;
}) {
  return (
    <AppShell
      active="/item"
      title="Satuan dan Barcode Item"
      description="Satuan konversi (pak, dus, pcs) dengan barcode tiap satuan."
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
