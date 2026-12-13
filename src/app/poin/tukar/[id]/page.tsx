import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ArrowLeft, NotebookPen } from "lucide-react";
import { ActionForm } from "@/components/action-form";
import { AppShell } from "@/components/app-shell";
import { Field, inputClass } from "@/components/field";
import { ItemImage } from "@/components/item-image";
import { Fact, Info, Serials } from "@/components/list-parts";
import { Skeleton } from "@/components/skeleton";
import { Prisma } from "@/generated/prisma/client";
import { can, requirePermission } from "@/lib/core/auth";
import { rp, waktu } from "@/lib/core/format";
import { prisma } from "@/lib/core/prisma";
import { pageId } from "../../../pembelian/editor-data";
import { angka, StockBadge } from "../../../persediaan/pages";
import { batalTukar } from "../../actions";
import { poin } from "../../text";

type Params = Promise<{ id: string }>;

async function Isi({ params }: { params: Params }) {
  const { user, branch } = await requirePermission("poin.view");
  const id = pageId((await params).id);
  if (id === null) notFound();
  const who = { select: { username: true } };
  const d = await prisma.stockDocument.findFirst({
    where: { id, type: "POINT_REDEEM", branchId: branch.id },
    include: {
      user: who,
      voidedBy: who,
      customer: { select: { id: true, name: true } },
      fromWarehouse: { select: { name: true } },
      points: { where: { reversesId: null } },
      lines: {
        include: {
          item: { select: { code: true, name: true, image: { select: { updatedAt: true } } } },
          itemUnit: { include: { unit: true } },
        },
        orderBy: { id: "asc" },
      },
    },
  });
  if (!d) notFound();
  const allow = (p: string) => can(user.role.permissions, p);
  const moves = await prisma.stockMovement.findMany({
    where: { refType: "POINT_REDEEM", refNo: d.number },
    select: { stockLineId: true, value: true },
  });
  const costOf = (lineId: number) =>
    moves.filter((m) => m.stockLineId === lineId).reduce((s, m) => s.sub(m.value), new Prisma.Decimal(0));
  const journal = allow("jurnal.view")
    ? await prisma.journal.findFirst({
        where: { branchId: branch.id, refType: "POINT_REDEEM", refNo: d.number },
        select: { id: true },
      })
    : null;
  return (
    <div className="flex flex-col gap-5">
      <Link href="/poin/tukar" className="ipos-back-link">
        <ArrowLeft size={15} /> Kembali ke daftar tukar poin
      </Link>
      <section className="ipos-card">
        <div className="ipos-card-title flex flex-wrap items-center gap-3">
          Tukar Poin {d.number} <StockBadge doc={d} />
        </div>
        <div className="ipos-card-body flex flex-col gap-4">
          {d.status === "VOID" && (
            <p className="ipos-error">
              Dibatalkan {d.voidedAt && waktu(d.voidedAt, branch.timezone)} oleh {d.voidedBy?.username ?? "-"}. Alasan:{" "}
              {d.voidReason}
            </p>
          )}
          <Info>
            <Fact label="Pelanggan">
              {d.customer && (
                <Link href={`/poin/${d.customer.id}`} className="ipos-link">
                  {d.customer.name}
                </Link>
              )}
            </Fact>
            <Fact label="Poin dipakai" strong>
              {poin(-d.points.reduce((s, p) => s + p.points, 0))}
            </Fact>
            <Fact label="Waktu">{waktu(d.date, branch.timezone)}</Fact>
            <Fact label="Gudang">{d.fromWarehouse?.name ?? "-"}</Fact>
            <Fact label="Dibuat oleh">{d.user?.username ?? "-"}</Fact>
            {d.note && <Fact label="Keterangan">{d.note}</Fact>}
          </Info>
          <div className="ipos-table-wrap ipos-table-scroll">
            <table className="ipos-table" aria-label="Barang">
              <thead>
                <tr>
                  <th>Item</th>
                  <th className="text-right">Jumlah</th>
                  <th className="text-right">Harga pokok (Rp)</th>
                </tr>
              </thead>
              <tbody>
                {d.lines.map((l) => (
                  <tr key={l.id}>
                    <td>
                      <div className="ipos-sales-item">
                        <ItemImage
                          itemId={l.itemId}
                          version={l.item.image?.updatedAt.getTime() ?? null}
                          name={l.item.name}
                          size={44}
                        />
                        <div>
                          {l.item.name}
                          <small className="ipos-muted block">{l.item.code}</small>
                          <Serials list={l.serialNos} />
                        </div>
                      </div>
                    </td>
                    <td className="num">
                      {angka(l.qty)} {l.itemUnit.unit.name}
                    </td>
                    <td className="num">{rp(costOf(l.id))}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {journal && (
            <div className="ipos-doc-actions">
              <Link href={`/jurnal/${journal.id}`} className="ipos-btn">
                <NotebookPen size={14} /> Lihat jurnal
              </Link>
            </div>
          )}
        </div>
      </section>
      {d.status === "POSTED" && allow("tukarpoin.delete") && (
        <section className="ipos-card max-w-3xl">
          <div className="ipos-card-title">Batalkan penukaran</div>
          <div className="ipos-card-body flex flex-col gap-4">
            <p>Barang kembali ke gudang, jurnal dibalik, dan poin kembali ke saldo pelanggan.</p>
            <ActionForm action={batalTukar} label="Batalkan penukaran">
              <input type="hidden" name="id" value={d.id} />
              <Field label="Alasan pembatalan *">
                <input name="reason" required minLength={3} maxLength={200} autoComplete="off" className={inputClass} />
              </Field>
            </ActionForm>
          </div>
        </section>
      )}
    </div>
  );
}

export default function Page({ params }: { params: Params }) {
  return (
    <AppShell active="/poin/tukar" title="Rincian Tukar Poin">
      <Suspense fallback={<Skeleton />}>
        <Isi params={params} />
      </Suspense>
    </AppShell>
  );
}
