import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ActionForm } from "@/components/action-form";
import { AppShell } from "@/components/app-shell";
import { can, requirePermission } from "@/lib/auth";
import { applyDiscount, parseDiscount, roundMoney } from "@/lib/pricing";
import { prisma } from "@/lib/prisma";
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
  const promo = Number.isInteger(n) && n > 0
    ? await prisma.promo.findUnique({
        where: { id: n },
        include: { items: { include: { item: true, itemUnit: { include: { unit: true } } }, orderBy: { id: "asc" } } },
      })
    : null;
  if (!promo) notFound();
  const saved = (await searchParams).saved === "1";

  return (
    <div className="flex flex-col gap-4">
      {saved && <p role="status" className="ipos-success">Item ditambahkan ke promo.</p>}
      <section className="ipos-card">
        <div className="ipos-card-title">Item pada promo {promo.name}</div>
        <div className="ipos-table-wrap">
          <table className="ipos-table">
            <thead><tr><th>KODE</th><th>ITEM</th><th>SATUAN</th><th>DISKON</th><th className="num">CONTOH Rp100.000</th><th>AKSI</th></tr></thead>
            <tbody>
              {promo.items.length === 0 ? (
                <tr><td colSpan={6} className="ipos-muted">Belum ada item pada promo ini.</td></tr>
              ) : promo.items.map((r) => (
                <tr key={r.id}>
                  <td className="font-mono">{r.item.code}</td>
                  <td>{r.item.name}</td>
                  <td>{r.itemUnit ? r.itemUnit.unit.name : "Semua satuan"}</td>
                  <td className="font-mono">{r.discount}</td>
                  <td className="num">{preview(r.discount)}</td>
                  <td>
                    {canUpdate && (
                      <ActionForm action={submit} label="Keluarkan">
                        <input type="hidden" name="intent" value="delete" />
                        <input type="hidden" name="id" value={r.id} />
                        <input type="hidden" name="promoId" value={promo.id} />
                      </ActionForm>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      <p className="ipos-muted text-xs">Promo yang aktif mengalahkan diskon grup dan diskon item. Bila beberapa promo cocok, prioritas terbesar dipakai.</p>
    </div>
  );
}

async function Heading({ params }: { params: P }) {
  const { user } = await requirePermission("promo.view");
  const id = (await params).id;
  return (
    <div className="flex gap-2">
      <Link href="/promo" className="ipos-btn">Kembali ke daftar promo</Link>
      {can(user.role.permissions, "promo.update") && <Link href={`/promo/${id}/item/baru`} className="ipos-btn ipos-btn-primary">Tambah item</Link>}
    </div>
  );
}

export default function Page({ params, searchParams }: { params: P; searchParams: Promise<{ saved?: Raw }> }) {
  return (
    <AppShell
      active="/promo"
      title="Item Promo"
      description="Item yang ikut promo beserta diskonnya."
      actions={<Suspense fallback={null}><Heading params={params} /></Suspense>}
    >
      <Suspense fallback={<div className="ipos-card ipos-card-body">Memuat...</div>}>
        <Isi params={params} searchParams={searchParams} />
      </Suspense>
    </AppShell>
  );
}