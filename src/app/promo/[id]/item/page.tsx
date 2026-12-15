import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ActionForm } from "@/components/action-form";
import { AppShell } from "@/components/app-shell";
import { TableCard } from "@/components/data-table";
import { RowActions } from "@/components/row-actions";
import { Skeleton } from "@/components/skeleton";
import { can, requirePermission } from "@/lib/core/auth";
import { applyDiscount, parseDiscount, roundMoney } from "@/lib/catalog/pricing";
import { prisma } from "@/lib/core/prisma";
import { submit } from "./actions";

type Raw = string | string[] | undefined;
type P = Promise<{ id: string }>;

function preview(discount: string) {
  try {
    return roundMoney(applyDiscount("100000", parseDiscount(discount))).toFixed(2);
  } catch {
    return "-";
  }
}

async function Isi({ params, searchParams }: { params: P; searchParams: Promise<{ saved?: Raw }> }) {
  const { user } = await requirePermission("promo.view");
  const canUpdate = can(user.role.permissions, "promo.update");
  const n = Number((await params).id);
  const promo =
    Number.isInteger(n) && n > 0
      ? await prisma.promo.findUnique({
          where: { id: n },
          include: {
            items: { include: { item: true, itemUnit: { include: { unit: true } } }, orderBy: { id: "asc" } },
          },
        })
      : null;
  if (!promo) notFound();
  const saved = (await searchParams).saved === "1";

  return (
    <div className="flex flex-col gap-4">
      {saved && (
        <p role="status" className="ipos-success">
          Item ditambahkan ke promo.
        </p>
      )}
      <TableCard
        title={`Item pada promo ${promo.name}`}
        rows={promo.items}
        empty="Belum ada item pada promo ini."
        columns={[
          { header: "Kode", cell: (r) => <span className="font-mono">{r.item?.code ?? "-"}</span> },
          { header: "Item", cell: (r) => r.item?.name ?? "-" },
          { header: "Satuan", cell: (r) => (r.itemUnit ? r.itemUnit.unit.name : "Semua satuan") },
          { header: "Diskon", cell: (r) => <span className="font-mono">{r.discount ?? "-"}</span> },
          { header: "Contoh Rp100.000", className: "num", cell: (r) => (r.discount ? preview(r.discount) : "-") },
          {
            header: "Aksi",
            className: "text-right",
            cell: (r) =>
              canUpdate && (
                <RowActions>
                  <ActionForm
                    action={submit}
                    label="Keluarkan"
                    iconOnly
                    itemKind="item dari promo"
                    confirmMessage="Item ini tidak lagi mendapat diskon dari promo ini."
                  >
                    <input type="hidden" name="intent" value="delete" />
                    <input type="hidden" name="id" value={r.id} />
                    <input type="hidden" name="promoId" value={promo.id} />
                  </ActionForm>
                </RowActions>
              ),
          },
        ]}
      />
      <p className="ipos-muted text-xs">
        Promo yang aktif mengalahkan diskon grup dan diskon item. Bila beberapa promo cocok, prioritas terbesar dipakai.
      </p>
    </div>
  );
}

async function Heading({ params }: { params: P }) {
  const { user } = await requirePermission("promo.view");
  const id = (await params).id;
  return (
    <div className="flex gap-2">
      <Link href="/promo" className="ipos-btn">
        Kembali ke daftar promo
      </Link>
      {can(user.role.permissions, "promo.update") && (
        <Link href={`/promo/${id}/item/baru`} className="ipos-btn ipos-btn-primary">
          Tambah item
        </Link>
      )}
    </div>
  );
}

export default function Page({ params, searchParams }: { params: P; searchParams: Promise<{ saved?: Raw }> }) {
  return (
    <AppShell
      active="/promo"
      title="Item Promo"
      description="Item yang ikut promo beserta diskonnya."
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
