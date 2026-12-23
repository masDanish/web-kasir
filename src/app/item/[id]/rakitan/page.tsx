import { rp } from "@/lib/core/format";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ActionForm } from "@/components/action-form";
import { AppShell } from "@/components/app-shell";
import { TableCard } from "@/components/data-table";
import { EditLink, RowActions } from "@/components/row-actions";
import { Skeleton } from "@/components/skeleton";
import { Prisma } from "@/generated/prisma/client";
import { can, requirePermission } from "@/lib/core/auth";
import { limitedBy } from "@/lib/core/limits";
import { baseUnitOf, TYPE_LABEL } from "@/lib/catalog/item";
import { loadAssembly } from "@/lib/catalog/item-assembly";
import { submit } from "./actions";

type Raw = string | string[] | undefined;
type P = Promise<{ id: string }>;

async function Isi({ params, searchParams }: { params: P; searchParams: Promise<{ saved?: Raw }> }) {
  const { user } = await requirePermission("item.view");
  const hideCost = limitedBy(user.role, "pokokitem");
  const canUpdate = can(user.role.permissions, "item.update");
  const n = Number((await params).id);
  const item = Number.isInteger(n) && n > 0 ? await loadAssembly(n) : null;
  if (!item) notFound();
  if (item.type !== "ASSEMBLY") {
    return (
      <p className="ipos-error">
        Item {item.code} berjenis {TYPE_LABEL[item.type] ?? item.type}. Komponen hanya untuk item berjenis Rakitan. Ubah
        jenis item lebih dulu bila perlu.
      </p>
    );
  }
  const saved = (await searchParams).saved === "1";
  const total = item.components.reduce(
    (sum, p) => sum.plus(new Prisma.Decimal(p.component.costPrice).mul(new Prisma.Decimal(p.qty))),
    new Prisma.Decimal(0),
  );

  return (
    <div className="flex flex-col gap-4">
      {saved && (
        <p role="status" className="ipos-success">
          Komponen tersimpan.
        </p>
      )}
      <TableCard
        title={`Komponen rakitan · ${item.code} ${item.name}`}
        rows={item.components.map((p) => ({ ...p, id: p.componentId }))}
        empty="Belum ada komponen. Rakitan tanpa komponen belum bisa dijual."
        columns={[
          { header: "Kode", cell: (p) => <span className="font-mono">{p.component.code}</span> },
          { header: "Komponen", cell: (p) => p.component.name },
          { header: "Jenis", cell: (p) => TYPE_LABEL[p.component.type] ?? p.component.type },
          { header: "Jumlah", className: "num", cell: (p) => String(Number(p.qty.toString())) },
          { header: "Satuan dasar", cell: (p) => baseUnitOf(p.component.units)?.unit.name ?? "—" },
          ...(hideCost
            ? []
            : [
                {
                  header: "Harga pokok",
                  className: "num",
                  cell: (p: (typeof item.components)[number]) => rp(p.component.costPrice),
                },
              ]),
          {
            header: "Aksi",
            className: "text-right",
            cell: (p) =>
              canUpdate && (
                <RowActions>
                  <EditLink href={`/item/${item.id}/rakitan/${p.componentId}/ubah`} />
                  <ActionForm action={submit} label="Hapus" iconOnly itemKind="komponen">
                    <input type="hidden" name="intent" value="delete" />
                    <input type="hidden" name="assemblyId" value={item.id} />
                    <input type="hidden" name="componentId" value={p.componentId} />
                  </ActionForm>
                </RowActions>
              ),
          },
        ]}
      />
      <p className="ipos-muted text-xs">
        Perkiraan harga pokok dari harga pokok master komponen: Rp{rp(total)} per rakitan. Harga pokok sebenarnya
        diambil dari lapisan stok komponen saat transaksi. Menjual rakitan mengurangi stok komponennya, bukan stok
        rakitan.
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
        <Link href={`/item/${id}/rakitan/baru`} className="ipos-btn ipos-btn-primary">
          Tambah komponen
        </Link>
      )}
    </div>
  );
}

export default function Page({ params, searchParams }: { params: P; searchParams: Promise<{ saved?: Raw }> }) {
  return (
    <AppShell
      active="/item"
      title="Komponen Rakitan"
      description="Barang penyusun item rakitan beserta jumlahnya."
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
