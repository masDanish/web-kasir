import Link from "next/link";
import { Fact, Info, Serials } from "@/components/list-parts";
import { rp, waktu } from "@/lib/core/format";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ArrowLeft, NotebookPen, Printer } from "lucide-react";
import { ActionForm } from "@/components/action-form";
import { AppShell } from "@/components/app-shell";
import { Field, inputClass } from "@/components/field";
import { Skeleton } from "@/components/skeleton";
import { StatusBadge } from "@/components/status-badge";
import { Prisma } from "@/generated/prisma/client";
import { can, requirePermission } from "@/lib/core/auth";
import { prisma } from "@/lib/core/prisma";
import { METHOD_LABEL } from "@/lib/pos/shift";
import { DocTotals } from "../../doc-totals";
import { pageId } from "../../editor-data";
import { batalRetur } from "../actions";

type Params = Promise<{ id: string }>;

async function Isi({ params }: { params: Params }) {
  const { user, branch } = await requirePermission("returbeli.view");
  const id = pageId((await params).id);
  if (id === null) notFound();
  const d = await prisma.document.findFirst({
    where: { id, branchId: branch.id, type: "PURCHASE_RETURN" },
    include: {
      user: { select: { username: true } },
      otherCostFrom: { select: { code: true, name: true } },
      otherCostAccount: { select: { code: true, name: true } },
      taxAccount: { select: { code: true, name: true } },
      supplier: { select: { name: true } },
      warehouse: { select: { name: true } },
      voidedBy: { select: { username: true } },
      source: { select: { id: true, number: true } },
      lines: {
        include: { item: { select: { code: true, name: true } }, itemUnit: { include: { unit: true } } },
        orderBy: { lineNo: "asc" },
      },
      allocations: {
        include: { payment: { include: { bank: { select: { name: true } } } } },
        orderBy: { paymentId: "asc" },
      },
      offsetsAsReturn: {
        select: { amount: true, targetDocument: { select: { id: true, number: true, externalNo: true } } },
        orderBy: { targetDocumentId: "asc" },
      },
    },
  });
  if (!d) notFound();
  const allow = (p: string) => can(user.role.permissions, p);
  const offset = d.offsetsAsReturn.reduce((s, o) => s.add(o.amount), new Prisma.Decimal(0));
  const refund = d.total.sub(offset);
  const journal = allow("jurnal.view")
    ? await prisma.journal.findFirst({
        where: { branchId: branch.id, refType: "PURCHASE_RETURN", refNo: d.number },
        select: { id: true },
      })
    : null;
  return (
    <div className="flex flex-col gap-5">
      <Link href="/pembelian/retur" className="ipos-back-link">
        <ArrowLeft size={15} /> Kembali ke daftar retur
      </Link>
      <section className="ipos-card">
        <div className="ipos-card-title flex flex-wrap items-center gap-3">
          Retur {d.number}{" "}
          <StatusBadge active={d.status === "POSTED"} activeLabel="Terposting" inactiveLabel="Dibatalkan" />
        </div>
        <div className="ipos-card-body flex flex-col gap-4">
          {d.status === "VOID" && (
            <p className="ipos-error">
              Dibatalkan {d.voidedAt && waktu(d.voidedAt, branch.timezone)} oleh {d.voidedBy?.username ?? "-"}. Alasan:{" "}
              {d.voidReason}
            </p>
          )}
          <Info>
            <Fact label="Supplier">{d.supplier?.name ?? "-"}</Fact>
            <Fact label="Waktu">{waktu(d.date, branch.timezone)}</Fact>
            <Fact label="Gudang">{d.warehouse?.name ?? "-"}</Fact>
            <Fact label="Dibuat oleh">{d.user.username}</Fact>
            {!d.source && <Fact label="Faktur">Tanpa faktur</Fact>}
            {d.taxAccount && <Fact label="Akun pajak">{`${d.taxAccount.code} ${d.taxAccount.name}`}</Fact>}
            {d.otherCostFrom && (
              <Fact label="Biaya lain dibayar dari">{`${d.otherCostFrom.code} ${d.otherCostFrom.name}`}</Fact>
            )}
            {d.otherCostAccount && (
              <Fact label="Akun biaya lain">{`${d.otherCostAccount.code} ${d.otherCostAccount.name}`}</Fact>
            )}
            {d.source && (
              <Fact label="Faktur">
                {allow("pembelian.view") ? (
                  <Link href={`/pembelian/faktur/${d.source.id}`} className="ipos-link">
                    {d.source.number}
                  </Link>
                ) : (
                  d.source.number
                )}
              </Fact>
            )}
            {d.note && <Fact label="Catatan">{d.note}</Fact>}
          </Info>
          <div className="ipos-table-wrap ipos-table-scroll">
            <table className="ipos-table" aria-label="Barang">
              <thead>
                <tr>
                  <th>Item</th>
                  <th className="text-right">Jumlah</th>
                  <th className="text-right">Nilai per satuan (Rp)</th>
                  <th className="text-right">Jumlah Rp</th>
                </tr>
              </thead>
              <tbody>
                {d.lines.map((l) => (
                  <tr key={l.id}>
                    <td>
                      {l.item.name} <small className="ipos-muted">{l.item.code}</small>
                      <Serials list={l.serialNos} />
                    </td>
                    <td className="num">
                      {Number(l.qty).toLocaleString("id-ID", { maximumFractionDigits: 4 })} {l.itemUnit.unit.name}
                    </td>
                    <td className="num">{rp(l.price)}</td>
                    <td className="num">{rp(l.total)}</td>
                  </tr>
                ))}
              </tbody>
              <DocTotals doc={d} span={3} />
            </table>
          </div>
          <Info>
            <Fact label="Memotong hutang">{rp(offset)}</Fact>
            <Fact label="Uang kembali dari supplier">{rp(refund)}</Fact>
          </Info>
          {d.offsetsAsReturn.length > 0 && (
            <ul className="ipos-list">
              {d.offsetsAsReturn.map(({ targetDocument: x, amount }) => (
                <li key={x.id}>
                  Hutang {x.externalNo ? `${x.externalNo} (saldo awal ${x.number})` : x.number} dipotong Rp{rp(amount)}
                </li>
              ))}
            </ul>
          )}
          {d.allocations.length > 0 && (
            <ul className="ipos-list">
              {d.allocations.map(({ payment: p, amount }) => (
                <li key={p.id}>
                  {p.number} · {waktu(p.date, branch.timezone)} ·{" "}
                  {p.direction === "IN" ? "Diterima dari supplier" : "Dibayar lagi ke supplier"} ·{" "}
                  {[METHOD_LABEL[p.method], p.bank?.name, p.reference].filter(Boolean).join(" ")} · Rp{rp(amount)}
                </li>
              ))}
            </ul>
          )}
          <div className="ipos-doc-actions">
            <Link href={`/pembelian/retur/${d.id}/cetak`} className="ipos-btn">
              <Printer size={14} /> Cetak
            </Link>
            {journal && (
              <Link href={`/jurnal/${journal.id}`} className="ipos-btn">
                <NotebookPen size={14} /> Lihat jurnal
              </Link>
            )}
          </div>
        </div>
      </section>
      {d.status === "POSTED" && allow("returbeli.delete") && (
        <section className="ipos-card max-w-3xl">
          <div className="ipos-card-title">Batalkan retur</div>
          <div className="ipos-card-body flex flex-col gap-4">
            <p>Barang kembali ke gudang, jurnal dibalik, dan hutang yang dipotong muncul lagi.</p>
            <ActionForm action={batalRetur} label="Batalkan retur">
              <input type="hidden" name="id" value={d.id} />
              <Field label="Alasan pembatalan *">
                <input name="reason" required minLength={3} maxLength={200} autoComplete="off" className={inputClass} />
              </Field>
              {refund.gt(0) && (
                <label className="flex items-center gap-2">
                  <input type="checkbox" required />
                  <span>
                    Uang <b>{rp(refund)}</b> sudah diserahkan lagi ke supplier.
                  </span>
                </label>
              )}
            </ActionForm>
          </div>
        </section>
      )}
    </div>
  );
}

export default function Page({ params }: { params: Params }) {
  return (
    <AppShell active="/pembelian/retur" title="Rincian Retur">
      <Suspense fallback={<Skeleton />}>
        <Isi params={params} />
      </Suspense>
    </AppShell>
  );
}
