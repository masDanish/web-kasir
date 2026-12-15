import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ActionForm } from "@/components/action-form";
import { AppShell } from "@/components/app-shell";
import { TableCard } from "@/components/data-table";
import { RowActions } from "@/components/row-actions";
import { Skeleton } from "@/components/skeleton";
import { Prisma } from "@/generated/prisma/client";
import { can, requirePermission } from "@/lib/core/auth";
import { applyDiscount, parseDiscount, roundMoney } from "@/lib/catalog/pricing";
import { rp } from "@/lib/core/format";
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
            items: {
              include: { item: true, itemUnit: { include: { unit: true } }, category: true, brand: true },
              orderBy: { id: "asc" },
            },
          },
        })
      : null;
  if (!promo) notFound();
  const saved = (await searchParams).saved === "1";
  // potongan nominal yang tidak kurang dari harga membuat harga baris 0: hitung item yang terkena
  const over = new Map<number, number>();
  for (const r of promo.items) {
    if (r.discountAmount === null) continue;
    const price = { some: { price: { lte: r.discountAmount } } };
    const n = await prisma.item.count({
      where: {
        active: true,
        ...(r.itemId !== null
          ? { id: r.itemId }
          : r.brandId !== null
            ? { brandId: r.brandId }
            : { categoryId: r.categoryId }),
        units: { some: r.itemUnitId !== null ? { id: r.itemUnitId, prices: price } : { prices: price } },
      },
    });
    if (n > 0) over.set(r.id, n);
  }

  return (
    <div className="flex flex-col gap-4">
      {saved && (
        <p role="status" className="ipos-success">
          Baris ditambahkan ke promo.
        </p>
      )}
      <TableCard
        title={`Isi promo ${promo.name}`}
        rows={promo.items}
        empty="Promo ini belum berisi item, jenis, atau merek."
        columns={[
          {
            header: "Berlaku untuk",
            cell: (r) =>
              r.item ? (
                <>
                  Item <span className="font-mono">{r.item.code}</span> {r.item.name}
                </>
              ) : r.brand ? (
                `Semua item merek ${r.brand.name}`
              ) : (
                `Semua item jenis ${r.category?.name ?? "-"}`
              ),
          },
          { header: "Satuan", cell: (r) => (r.itemUnit ? r.itemUnit.unit.name : "Semua satuan") },
          {
            header: "Potongan",
            cell: (r) =>
              r.discountAmount !== null ? (
                <>
                  Rp{rp(r.discountAmount)} per satuan
                  {over.has(r.id) && (
                    <small className="ipos-danger-text block">
                      Tidak kurang dari harga {over.get(r.id)} item; harga barisnya menjadi 0.
                    </small>
                  )}
                </>
              ) : (
                <span className="font-mono">{r.discount}%</span>
              ),
          },
          {
            header: "Contoh Rp100.000",
            className: "num",
            cell: (r) =>
              r.discount
                ? preview(r.discount)
                : `${rp(Prisma.Decimal.max(new Prisma.Decimal(100000).sub(r.discountAmount ?? 0), 0))} per satuan`,
          },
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
                    itemKind="baris promo"
                    confirmMessage="Item di baris ini tidak lagi mendapat potongan dari promo ini."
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
        Promo yang aktif mengalahkan diskon grup dan diskon item. Bila beberapa promo cocok, prioritas terbesar dipakai;
        bila prioritasnya sama, yang paling khusus menang: item dan satuan, lalu item, merek, kemudian jenis. Potongan
        Rp dihitung per satuan yang dijual (1 dus = 1).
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
          Tambah baris
        </Link>
      )}
    </div>
  );
}

export default function Page({ params, searchParams }: { params: P; searchParams: Promise<{ saved?: Raw }> }) {
  return (
    <AppShell
      active="/promo"
      title="Isi Promo"
      description="Item, jenis, atau merek yang ikut promo beserta potongannya."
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
