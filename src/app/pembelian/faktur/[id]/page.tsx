import Link from "next/link";
import { Fact, Info, Serials } from "@/components/list-parts";
import { diskonBaris, rp, tanggal, waktu } from "@/lib/core/format";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ArrowLeft, Barcode, NotebookPen, Pencil, Printer, Undo2, Wallet } from "lucide-react";
import { ActionForm } from "@/components/action-form";
import { AppShell } from "@/components/app-shell";
import { Field, inputClass } from "@/components/field";
import { Skeleton } from "@/components/skeleton";
import { Prisma } from "@/generated/prisma/client";
import { can, requirePermission } from "@/lib/core/auth";
import { prisma } from "@/lib/core/prisma";
import { purchaseAccountOptions } from "@/lib/purchase/account-options";
import { payableOf } from "@/lib/purchase/purchase-invoice";
import { depositOf } from "@/lib/purchase/purchase-order";
import { methodText } from "@/lib/pos/shift";
import { DocTotals } from "../../doc-totals";
import { pageId } from "../../editor-data";
import { batalFaktur, hapusFaktur } from "../actions";
import { InvoiceBadge } from "../parts";
import { PostForm } from "../post-form";

type Params = Promise<{ id: string }>;
const angka = (v: Prisma.Decimal) => Number(v).toLocaleString("id-ID", { maximumFractionDigits: 4 });

async function Isi({ params }: { params: Params }) {
  const { user, branch } = await requirePermission("pembelian.view");
  const id = pageId((await params).id);
  if (id === null) notFound();
  const d = await prisma.document.findFirst({
    where: { id, branchId: branch.id, type: "PURCHASE" },
    include: {
      user: { select: { username: true } },
      updatedBy: { select: { username: true } },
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
        include: {
          payment: {
            include: {
              bank: { select: { name: true } },
              user: { select: { username: true } },
              reversedBy: { select: { id: true } },
            },
          },
        },
        orderBy: { paymentId: "asc" },
      },
      derived: {
        where: { type: "PURCHASE_RETURN" },
        select: { id: true, number: true, date: true, status: true, total: true },
        orderBy: { id: "asc" },
      },
      offsetsReceived: {
        where: { returnDocument: { status: "POSTED", OR: [{ sourceId: null }, { sourceId: { not: id } }] } },
        select: { amount: true, returnDocument: { select: { id: true, number: true, date: true } } },
      },
    },
  });
  if (!d) notFound();
  const allow = (p: string) => can(user.role.permissions, p);
  const draft = d.status === "DRAFT";
  const due = await payableOf(prisma, d.id);
  const depositLeft = draft && d.source ? Prisma.Decimal.max((await depositOf(prisma, d.source.id)).balance, 0) : null;
  const banks = draft
    ? await prisma.bank.findMany({
        where: { active: true, debitAccountId: { not: null } },
        select: { id: true, name: true },
        orderBy: { name: "asc" },
      })
    : [];
  const cashAccounts = draft ? (await purchaseAccountOptions(branch.id)).cash : [];
  const journal =
    !draft && allow("jurnal.view")
      ? await prisma.journal.findFirst({
          where: { branchId: branch.id, refType: "PURCHASE", refNo: d.number },
          select: { id: true },
        })
      : null;
  const returnable = d.status === "POSTED" && allow("returbeli.create");
  const hasReturn = d.offsetsReceived.length > 0 || d.derived.some((r) => r.status === "POSTED");
  const settled = d.allocations.some((a) => a.payment.clientKey && !a.payment.reversedBy);

  return (
    <div className="flex flex-col gap-5">
      <Link href="/pembelian/faktur" className="ipos-back-link">
        <ArrowLeft size={15} /> Kembali ke daftar faktur
      </Link>
      <section className="ipos-card">
        <div className="ipos-card-title flex flex-wrap items-center gap-3">
          Faktur {d.number} <InvoiceBadge status={d.status} balance={due.balance} />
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
            <Fact label="Tanggal">{tanggal(d.date, branch.timezone)}</Fact>
            <Fact label="Jatuh tempo">{d.dueDate ? tanggal(d.dueDate, branch.timezone) : "-"}</Fact>
            <Fact label="Gudang">{d.warehouse?.name ?? "-"}</Fact>
            <Fact label="Dibuat oleh">{d.user.username}</Fact>
            {d.updatedBy && <Fact label="Diubah oleh">{d.updatedBy.username}</Fact>}
            {d.taxAccount && <Fact label="Akun pajak">{`${d.taxAccount.code} ${d.taxAccount.name}`}</Fact>}
            {d.otherCostFrom && (
              <Fact label="Biaya lain dibayar dari">{`${d.otherCostFrom.code} ${d.otherCostFrom.name}`}</Fact>
            )}
            {d.otherCostAccount && (
              <Fact label="Akun biaya lain">{`${d.otherCostAccount.code} ${d.otherCostAccount.name}`}</Fact>
            )}
            {d.source && (
              <Fact label="Pesanan">
                {allow("pesananbeli.view") ? (
                  <Link href={`/pembelian/pesanan/${d.source.id}`} className="ipos-link">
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
                  <th className="text-right">Harga (Rp)</th>
                  <th>Diskon</th>
                  {!draft && <th className="text-right">HPP (Rp)</th>}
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
                      {angka(l.qty)} {l.itemUnit.unit.name}
                    </td>
                    <td className="num">{rp(l.price)}</td>
                    <td>{diskonBaris(l) ?? "-"}</td>
                    {!draft && <td className="num">{rp(l.cost)}</td>}
                    <td className="num">{rp(l.total)}</td>
                  </tr>
                ))}
              </tbody>
              <DocTotals doc={d} span={draft ? 4 : 5} />
            </table>
          </div>
          <div className="ipos-doc-actions">
            <Link href={`/pembelian/faktur/${d.id}/cetak`} className="ipos-btn">
              <Printer size={14} /> Cetak
            </Link>
            {d.status === "POSTED" && allow("label.view") && (
              <Link href={`/label?faktur=${d.id}`} className="ipos-btn">
                <Barcode size={14} /> Cetak barcode
              </Link>
            )}
            {draft && (
              <>
                {allow("pembelian.update") && (
                  <Link href={`/pembelian/faktur/${d.id}/ubah`} className="ipos-btn">
                    <Pencil size={14} /> Ubah
                  </Link>
                )}
                {allow("pembelian.delete") && (
                  <div className="ipos-doc-delete">
                    <ActionForm
                      action={hapusFaktur}
                      label="Hapus"
                      itemKind="Draf faktur"
                      itemName={d.number}
                      successHref="/pembelian/faktur"
                    >
                      <input type="hidden" name="id" value={d.id} />
                    </ActionForm>
                  </div>
                )}
              </>
            )}
            {returnable && (
              <Link href={`/pembelian/retur/baru?faktur=${d.id}`} className="ipos-btn">
                <Undo2 size={14} /> Retur barang
              </Link>
            )}
            {due.balance.gt(0) && allow("bayarhutang.create") && (
              <Link href={`/pembelian/pembayaran/baru?faktur=${d.id}`} className="ipos-btn">
                <Wallet size={14} /> Bayar hutang
              </Link>
            )}
            {journal && (
              <Link href={`/jurnal/${journal.id}`} className="ipos-btn">
                <NotebookPen size={14} /> Lihat jurnal
              </Link>
            )}
          </div>
        </div>
      </section>

      {draft && allow("pembelian.create") && (
        <section className="ipos-card max-w-3xl">
          <div className="ipos-card-title">Posting faktur</div>
          <div className="ipos-card-body">
            <PostForm
              key={`${d.total}-${depositLeft}`}
              id={d.id}
              total={d.total.toFixed(2)}
              depositLeft={depositLeft?.gt(0) ? depositLeft.toFixed(2) : null}
              banks={banks}
              cashAccounts={cashAccounts}
            />
          </div>
        </section>
      )}

      {!draft && (
        <section className="ipos-card">
          <div className="ipos-card-title">Tagihan</div>
          <div className="ipos-card-body flex flex-col gap-4">
            <Info>
              <Fact label="Total">{rp(due.total)}</Fact>
              <Fact label="Dipotong DP">{rp(due.deposit)}</Fact>
              <Fact label="Dibayar">{rp(due.paid)}</Fact>
              <Fact label="Potongan">{rp(due.discount)}</Fact>
              <Fact label="Dipotong retur">{rp(due.returned)}</Fact>
              <Fact label="Sisa hutang" strong>
                {rp(due.balance)}
              </Fact>
            </Info>
            {d.allocations.length > 0 && (
              <div className="ipos-table-wrap ipos-table-scroll">
                <table className="ipos-table" aria-label="Pembayaran">
                  <thead>
                    <tr>
                      <th>Nomor</th>
                      <th>Waktu</th>
                      <th>Jenis</th>
                      <th>Cara bayar</th>
                      <th>Referensi</th>
                      <th>Oleh</th>
                      <th className="text-right">Nilai (Rp)</th>
                      <th className="text-right">Potongan (Rp)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {d.allocations.map(({ payment: p, amount, discount }) => (
                      <tr key={p.id}>
                        <td>
                          {p.clientKey && allow("bayarhutang.view") ? (
                            <Link href={`/pembelian/pembayaran/${p.id}`} className="ipos-link">
                              {p.number}
                            </Link>
                          ) : (
                            p.number
                          )}
                        </td>
                        <td>{waktu(p.date, branch.timezone)}</td>
                        <td>{p.direction === "OUT" ? "Bayar" : "Uang kembali"}</td>
                        <td>{methodText(p)}</td>
                        <td>{p.reference ?? "-"}</td>
                        <td>{p.user.username}</td>
                        <td className="num">{rp(amount)}</td>
                        <td className="num">{rp(discount)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {d.offsetsReceived.length > 0 && (
              <div>
                <p>Hutangnya dipotong retur lain:</p>
                <ul className="ipos-list">
                  {d.offsetsReceived.map(({ returnDocument: r, amount }) => (
                    <li key={r.id}>
                      {allow("returbeli.view") ? (
                        <Link href={`/pembelian/retur/${r.id}`} className="ipos-link">
                          {r.number}
                        </Link>
                      ) : (
                        <b>{r.number}</b>
                      )}{" "}
                      · {tanggal(r.date, branch.timezone)} · Rp{rp(amount)}
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {d.derived.length > 0 && (
              <div>
                <p>Retur dari faktur ini:</p>
                <ul className="ipos-list">
                  {d.derived.map((r) => (
                    <li key={r.id}>
                      {allow("returbeli.view") ? (
                        <Link href={`/pembelian/retur/${r.id}`} className="ipos-link">
                          {r.number}
                        </Link>
                      ) : (
                        <b>{r.number}</b>
                      )}{" "}
                      · {tanggal(r.date, branch.timezone)} · Rp{rp(r.total)}
                      {r.status === "VOID" && " · Dibatalkan"}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        </section>
      )}

      {d.status === "POSTED" && allow("pembelian.delete") && (
        <section className="ipos-card max-w-3xl">
          <div className="ipos-card-title">Batalkan faktur</div>
          <div className="ipos-card-body flex flex-col gap-4">
            {hasReturn ? (
              <p>Faktur ini sudah punya retur. Batalkan returnya lebih dulu.</p>
            ) : settled ? (
              <p>Faktur ini sudah punya pelunasan. Batalkan pelunasannya lebih dulu.</p>
            ) : (
              <>
                <p>
                  Stok ditarik lagi, jurnal dibalik, dan DP serta sisa pesanan dikembalikan. Ditolak bila barangnya
                  sudah terpakai.
                </p>
                <ActionForm action={batalFaktur} label="Batalkan faktur">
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
                  {due.paid.gt(0) && (
                    <label className="flex items-center gap-2">
                      <input type="checkbox" required />
                      <span>
                        Pembayaran <b>{rp(due.paid)}</b> sudah diterima kembali dari supplier.
                      </span>
                    </label>
                  )}
                </ActionForm>
              </>
            )}
          </div>
        </section>
      )}
    </div>
  );
}

export default function Page({ params }: { params: Params }) {
  return (
    <AppShell active="/pembelian/faktur" title="Rincian Faktur">
      <Suspense fallback={<Skeleton />}>
        <Isi params={params} />
      </Suspense>
    </AppShell>
  );
}
