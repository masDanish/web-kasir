import Link from "next/link";
import { Fact, Info, Serials } from "@/components/list-parts";
import { diskonBaris, rp, waktu } from "@/lib/core/format";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ArrowLeft, Printer, Undo2 } from "lucide-react";
import { ActionForm } from "@/components/action-form";
import { AppShell } from "@/components/app-shell";
import { Field, inputClass } from "@/components/field";
import { PointFacts } from "@/components/point-facts";
import { Skeleton } from "@/components/skeleton";
import { Prisma } from "@/generated/prisma/client";
import { can, requirePermission } from "@/lib/core/auth";
import { prisma } from "@/lib/core/prisma";
import { findOpenShift, METHOD_LABEL } from "@/lib/pos/shift";
import { cancelSale } from "../actions";

type Params = Promise<{ id: string }>;

async function Isi({ params }: { params: Params }) {
  const { user, branch } = await requirePermission("kasir.view");
  const id = Number((await params).id);
  if (!Number.isInteger(id) || id < 1 || id > 2147483647) notFound();
  const canVoid = can(user.role.permissions, "kasir.delete");
  const d = await prisma.document.findFirst({
    where: {
      id,
      branchId: branch.id,
      type: "POS_SALE",
      status: { in: ["POSTED", "VOID"] },
      ...(canVoid ? {} : { userId: user.id }),
    },
    include: {
      user: { select: { username: true } },
      customer: { select: { name: true } },
      voidedBy: { select: { username: true } },
      warehouse: { select: { name: true } },
      sales: { include: { salesperson: { select: { name: true } } }, orderBy: { position: "asc" } },
      lines: {
        include: { item: { select: { code: true, name: true } }, itemUnit: { include: { unit: true } } },
        orderBy: { lineNo: "asc" },
      },
      points: true,
      derived: {
        where: { type: "SALES_RETURN" },
        select: { id: true, number: true, date: true, status: true, total: true },
        orderBy: { id: "asc" },
      },
      allocations: {
        include: { payment: { include: { bank: { select: { name: true } }, eMoney: { select: { name: true } } } } },
        orderBy: { paymentId: "asc" },
      },
    },
  });
  if (!d) notFound();
  const hasReturn = d.derived.some((r) => r.status === "POSTED");
  const payments = d.allocations.map((a) => a.payment);
  const cash = payments
    .filter((p) => p.direction === "IN" && p.method === "CASH")
    .reduce((s, p) => s.add(p.amount), new Prisma.Decimal(0));
  const byPoint = payments
    .filter((p) => p.direction === "IN" && p.method === "POINT")
    .reduce((s, p) => s.add(p.amount), new Prisma.Decimal(0));
  const other = d.total.sub(cash).sub(byPoint);
  const needShift = cash.gt(0) && !(await findOpenShift(prisma, branch.id, user.id));
  const beforeTax = d.taxMode === "EXCLUDE" ? d.total.sub(d.tax) : d.total;

  return (
    <div className="flex flex-col gap-5">
      <Link href="/kasir/nota" className="ipos-back-link">
        <ArrowLeft size={15} /> Kembali ke daftar nota
      </Link>
      <section className="ipos-card">
        <div className="ipos-card-title">Nota {d.number}</div>
        <div className="ipos-card-body flex flex-col gap-4">
          {d.status === "VOID" && (
            <p className="ipos-error" role="status">
              Dibatalkan {d.voidedAt && waktu(d.voidedAt, branch.timezone)} oleh {d.voidedBy?.username ?? "-"}. Alasan:{" "}
              {d.voidReason}
            </p>
          )}
          <Info>
            <Fact label="Waktu">{waktu(d.date, branch.timezone)}</Fact>
            <Fact label="Kasir">{d.user.username}</Fact>
            <Fact label="Pelanggan">{d.customer?.name ?? "Umum"}</Fact>
            <Fact label="Gudang">{d.warehouse?.name ?? "-"}</Fact>
            {d.sales.length > 0 && <Fact label="Sales">{d.sales.map((s) => s.salesperson.name).join(", ")}</Fact>}
            <PointFacts rows={d.points} side="sale" />
            {d.note && <Fact label="Catatan">{d.note}</Fact>}
          </Info>
          <div className="ipos-table-wrap ipos-table-scroll">
            <table className="ipos-table" aria-label="Barang">
              <thead>
                <tr>
                  <th>Item</th>
                  <th className="text-right">Jumlah</th>
                  <th className="text-right">Harga (Rp)</th>
                  <th>Diskon (%)</th>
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
                    <td className="text-right">
                      {Number(l.qty).toLocaleString("id-ID", { maximumFractionDigits: 4 })} {l.itemUnit.unit.name}
                    </td>
                    <td className="text-right">{rp(l.price)}</td>
                    <td>{diskonBaris(l) ?? "-"}</td>
                    <td className="text-right">{rp(l.total)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <td colSpan={4} className="text-right">
                    Subtotal
                  </td>
                  <td className="text-right">{rp(d.subtotal)}</td>
                </tr>
                {d.discount && (
                  <tr>
                    <td colSpan={4} className="text-right">
                      Diskon nota {d.discount}%
                    </td>
                    <td className="text-right">-{rp(d.subtotal.sub(beforeTax.sub(d.rounding)))}</td>
                  </tr>
                )}
                {d.taxMode !== "NONE" && (
                  <tr>
                    <td colSpan={4} className="text-right">
                      {d.taxMode === "INCLUDE" ? "Termasuk pajak" : "Pajak"} {d.taxRate.toString()}%
                    </td>
                    <td className="text-right">{rp(d.tax)}</td>
                  </tr>
                )}
                {!d.rounding.isZero() && (
                  <tr>
                    <td colSpan={4} className="text-right">
                      Pembulatan
                    </td>
                    <td className="text-right">{rp(d.rounding)}</td>
                  </tr>
                )}
                <tr>
                  <td colSpan={4} className="text-right">
                    <b>Total</b>
                  </td>
                  <td className="text-right">
                    <b>{rp(d.total)}</b>
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
          <div className="ipos-table-wrap ipos-table-scroll">
            <table className="ipos-table" aria-label="Pembayaran">
              <thead>
                <tr>
                  <th>Pembayaran</th>
                  <th>Waktu</th>
                  <th>Referensi</th>
                  <th className="text-right">Nilai (Rp)</th>
                </tr>
              </thead>
              <tbody>
                {payments.map((p) => (
                  <tr key={p.id}>
                    <td>
                      {p.direction === "OUT" ? "Dikembalikan: " : ""}
                      {[METHOD_LABEL[p.method], p.bank?.name ?? p.eMoney?.name].filter(Boolean).join(" ")}
                    </td>
                    <td>{waktu(p.date, branch.timezone)}</td>
                    <td>{p.reference ?? "-"}</td>
                    <td className="text-right">
                      {p.direction === "OUT" ? "-" : ""}
                      {rp(p.amount)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {d.derived.length > 0 && (
            <div>
              <p>Retur dari nota ini:</p>
              <ul className="ipos-list">
                {d.derived.map((r) => (
                  <li key={r.id}>
                    {can(user.role.permissions, "returjual.view") ? (
                      <Link href={`/penjualan/retur/${r.id}`} className="ipos-link">
                        {r.number}
                      </Link>
                    ) : (
                      <b>{r.number}</b>
                    )}{" "}
                    · {waktu(r.date, branch.timezone)} · Rp{rp(r.total)}
                    {r.status === "VOID" && " · Dibatalkan"}
                  </li>
                ))}
              </ul>
            </div>
          )}
          <div className="ipos-doc-actions">
            <a href={`/kasir/struk/${d.id}?ulang=1`} target="_blank" rel="noreferrer" className="ipos-btn">
              <Printer size={15} /> Cetak ulang
            </a>
            {d.status === "POSTED" && can(user.role.permissions, "returjual.create") && (
              <Link href={`/penjualan/retur/baru?faktur=${d.id}`} className="ipos-btn">
                <Undo2 size={15} /> Retur barang
              </Link>
            )}
          </div>
        </div>
      </section>

      {d.status === "POSTED" && canVoid && (
        <section className="ipos-card max-w-3xl">
          <div className="ipos-card-title">Batalkan nota</div>
          <div className="ipos-card-body flex flex-col gap-4">
            <p>
              Stok kembali, jurnal dibalik, dan nota ditandai batal. Nota yang dibatalkan tidak bisa diaktifkan lagi.
            </p>
            {hasReturn ? (
              <p>Nota ini sudah punya retur. Batalkan returnya lebih dulu.</p>
            ) : needShift ? (
              <p className="ipos-danger-text">
                Nota ini dibayar tunai {rp(cash)}. Uangnya dikembalikan dari laci Anda, jadi{" "}
                <Link href="/kasir/shift" className="ipos-link">
                  buka shift
                </Link>{" "}
                lebih dulu.
              </p>
            ) : (
              <ActionForm action={cancelSale} label="Batalkan nota">
                <input type="hidden" name="id" value={d.id} />
                <Field label="Alasan pembatalan *">
                  <input
                    name="reason"
                    required
                    minLength={3}
                    maxLength={200}
                    autoComplete="off"
                    className={inputClass}
                  />
                </Field>
                <label className="flex items-center gap-2">
                  <input type="checkbox" required />
                  <span>
                    {cash.gt(0) && (
                      <>
                        Uang tunai <b>{rp(cash)}</b> dikembalikan dari laci shift saya.{" "}
                      </>
                    )}
                    {other.gt(0) && (
                      <>
                        Pembayaran nontunai <b>{rp(other)}</b> saya kembalikan sendiri lewat bank atau penyedianya.{" "}
                      </>
                    )}
                    {byPoint.gt(0) && "Poin yang dipakai kembali ke saldo pelanggan. "}
                    {d.total.isZero() && "Tidak ada uang yang dikembalikan. "}Barang sudah diterima kembali.
                  </span>
                </label>
              </ActionForm>
            )}
          </div>
        </section>
      )}
    </div>
  );
}

export default function Page({ params }: { params: Params }) {
  return (
    <AppShell active="/kasir/nota" title="Rincian Nota">
      <Suspense fallback={<Skeleton />}>
        <Isi params={params} />
      </Suspense>
    </AppShell>
  );
}
