import Link from "next/link";
import { Fact, Info, Serials } from "@/components/list-parts";
import { diskonBaris, rp, tanggal, waktu } from "@/lib/core/format";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ArrowLeft, NotebookPen, Pencil, Printer, Undo2, Wallet } from "lucide-react";
import { ActionForm } from "@/components/action-form";
import { AppShell } from "@/components/app-shell";
import { ItemImage } from "@/components/item-image";
import { Field, inputClass } from "@/components/field";
import { PointFacts } from "@/components/point-facts";
import { Skeleton } from "@/components/skeleton";
import { Prisma } from "@/generated/prisma/client";
import { can, requirePermission } from "@/lib/core/auth";
import { prisma } from "@/lib/core/prisma";
import { customerReceivable, oldReceivable, receivableOf } from "@/lib/sales/receivable";
import { previewSalesDraft } from "@/lib/sales/sales";
import { salesDepositOf } from "@/lib/sales/sales-order";
import { methodText } from "@/lib/pos/shift";
import { DocTotals } from "../../../pembelian/doc-totals";
import { pageId } from "../../../pembelian/editor-data";
import { batalFaktur, hapusFaktur, ubahFaktur } from "../actions";
import { InvoiceBadge } from "../../../pembelian/faktur/parts";
import { purchaseAccountOptions } from "@/lib/purchase/account-options";
import { PostForm } from "../post-form";

type Params = Promise<{ id: string }>;
const angka = (v: Prisma.Decimal) => Number(v).toLocaleString("id-ID", { maximumFractionDigits: 4 });

async function Isi({ params }: { params: Params }) {
  const { user, branch } = await requirePermission("penjualan.view");
  const id = pageId((await params).id);
  if (id === null) notFound();
  const d = await prisma.document.findFirst({
    where: { id, branchId: branch.id, type: "SALE" },
    include: {
      user: { select: { username: true } },
      updatedBy: { select: { username: true } },
      points: true,
      customer: { select: { name: true, creditLimit: true, maxDebtDays: true } },
      warehouse: { select: { name: true } },
      voidedBy: { select: { username: true } },
      creditApprovedBy: { select: { username: true } },
      source: { include: { lines: { orderBy: { lineNo: "asc" } }, sales: { orderBy: { position: "asc" } } } },
      sales: { include: { salesperson: { select: { name: true } } }, orderBy: { position: "asc" } },
      lines: {
        include: {
          item: { select: { code: true, name: true, image: { select: { updatedAt: true } } } },
          itemUnit: { include: { unit: true } },
        },
        orderBy: { lineNo: "asc" },
      },
      allocations: {
        include: {
          payment: {
            include: {
              bank: { select: { name: true } },
              eMoney: { select: { name: true } },
              user: { select: { username: true } },
              reversedBy: { select: { id: true } },
            },
          },
        },
        orderBy: { paymentId: "asc" },
      },
      derived: {
        where: { type: "SALES_RETURN" },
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
  const due = await receivableOf(prisma, d.id);
  const live = draft ? await previewSalesDraft(prisma, branch.timezone, d, d.source) : null;
  const credit =
    draft && d.customerId !== null && d.customer
      ? {
          limit: d.customer.creditLimit.toFixed(2),
          used: (await customerReceivable(prisma, d.customerId)).toFixed(2),
          old: (await oldReceivable(prisma, d.customerId, d.customer.maxDebtDays, branch.timezone)).toFixed(2),
          maxDays: d.customer.maxDebtDays,
        }
      : null;
  const depositLeft =
    draft && d.source ? Prisma.Decimal.max((await salesDepositOf(prisma, d.source.id)).balance, 0) : null;
  const banks = draft
    ? await prisma.bank.findMany({
        where: { active: true },
        select: { id: true, name: true },
        orderBy: { name: "asc" },
      })
    : [];
  const wallets = draft
    ? await prisma.eMoneyProduct.findMany({
        where: { active: true },
        select: { id: true, name: true },
        orderBy: { name: "asc" },
      })
    : [];
  const cashAccounts = draft ? (await purchaseAccountOptions(branch.id)).cash : [];
  const journal =
    !draft && allow("jurnal.view")
      ? await prisma.journal.findFirst({
          where: { branchId: branch.id, refType: "SALE", refNo: d.number },
          select: { id: true },
        })
      : null;
  const hasReturn = d.offsetsReceived.length > 0 || d.derived.some((r) => r.status === "POSTED");
  const settled = d.allocations.some((a) => a.payment.clientKey && !a.payment.reversedBy);

  return (
    <div className="flex flex-col gap-5">
      <Link href="/penjualan/faktur" className="ipos-back-link">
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
            <Fact label="Pelanggan">{d.customer?.name ?? "Umum"}</Fact>
            <Fact label="Tanggal">{tanggal(d.date, branch.timezone)}</Fact>
            <Fact label="Jatuh tempo">{d.dueDate ? tanggal(d.dueDate, branch.timezone) : "-"}</Fact>
            <Fact label="Gudang">{d.warehouse?.name ?? "-"}</Fact>
            <Fact label="Dibuat oleh">{d.user.username}</Fact>
            {d.updatedBy && <Fact label="Diubah oleh">{d.updatedBy.username}</Fact>}
            {d.source && (
              <Fact label="Pesanan">
                {allow("pesananjual.view") ? (
                  <Link href={`/penjualan/pesanan/${d.source.id}`} className="ipos-link">
                    {d.source.number}
                  </Link>
                ) : (
                  d.source.number
                )}
              </Fact>
            )}
            {d.sales.length > 0 && (
              <Fact label="Sales">
                {d.sales.map((s) => s.salesperson.name + (draft ? "" : ` (komisi ${rp(s.commission)})`)).join(", ")}
              </Fact>
            )}
            {d.creditApprovedBy && (
              <Fact label="Melewati limit kredit, diizinkan oleh">{d.creditApprovedBy.username}</Fact>
            )}
            {d.taxInvoiceNo && <Fact label="Nomor faktur pajak">{d.taxInvoiceNo}</Fact>}
            <PointFacts rows={d.points} side="sale" />
            {!d.storeCost.isZero() && <Fact label="Biaya ditanggung toko (tidak masuk total)">{rp(d.storeCost)}</Fact>}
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
                {d.lines.map((l, i) => (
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
                    <td className="num">{rp(live?.lines[i].price ?? l.price)}</td>
                    <td>{diskonBaris(live ? live.lines[i] : l) ?? "-"}</td>
                    <td className="num">{rp(live?.lines[i].total ?? l.total)}</td>
                  </tr>
                ))}
              </tbody>
              <DocTotals doc={d} span={4} />
            </table>
          </div>
          {live?.problem && (
            <p className="ipos-danger-text" role="alert">
              {live.problem}
            </p>
          )}
          <div className="ipos-doc-actions">
            {draft && (
              <>
                {allow("penjualan.update") && (
                  <Link href={`/penjualan/faktur/${d.id}/ubah`} className="ipos-btn">
                    <Pencil size={14} /> Ubah
                  </Link>
                )}
                {allow("penjualan.delete") && (
                  <div className="ipos-doc-delete">
                    <ActionForm
                      action={hapusFaktur}
                      label="Hapus"
                      itemKind="Draf faktur"
                      itemName={d.number}
                      successHref="/penjualan/faktur"
                    >
                      <input type="hidden" name="id" value={d.id} />
                    </ActionForm>
                  </div>
                )}
              </>
            )}
            {!live?.problem && (
              <Link href={`/penjualan/faktur/${d.id}/cetak`} className="ipos-btn">
                <Printer size={14} /> Cetak
              </Link>
            )}
            {d.status === "POSTED" && allow("returjual.create") && (
              <Link href={`/penjualan/retur/baru?faktur=${d.id}`} className="ipos-btn">
                <Undo2 size={14} /> Retur barang
              </Link>
            )}
            {due.balance.gt(0) && allow("bayarpiutang.create") && (
              <Link href={`/penjualan/pembayaran/baru?faktur=${d.id}`} className="ipos-btn">
                <Wallet size={14} /> Terima pembayaran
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

      {draft && !live?.problem && allow("penjualan.create") && (
        <section className="ipos-card max-w-3xl">
          <div className="ipos-card-title">Posting faktur</div>
          <div className="ipos-card-body">
            <PostForm
              key={`${d.total}-${depositLeft}`}
              id={d.id}
              total={d.total.toFixed(2)}
              depositLeft={depositLeft?.gt(0) ? depositLeft.toFixed(2) : null}
              banks={banks}
              wallets={wallets}
              cashAccounts={cashAccounts}
              credit={credit}
              canOverride={allow("limitkredit.update")}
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
              <Fact label="Diterima">{rp(due.paid)}</Fact>
              <Fact label="Potongan">{rp(due.discount)}</Fact>
              <Fact label="Dipotong retur">{rp(due.returned)}</Fact>
              <Fact label="Sisa piutang" strong>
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
                          {p.clientKey && allow("bayarpiutang.view") ? (
                            <Link href={`/penjualan/pembayaran/${p.id}`} className="ipos-link">
                              {p.number}
                            </Link>
                          ) : (
                            p.number
                          )}
                        </td>
                        <td>{waktu(p.date, branch.timezone)}</td>
                        <td>{p.direction === "IN" ? "Pembayaran" : "Uang kembali"}</td>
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
                <p>Piutangnya dipotong retur lain:</p>
                <ul className="ipos-list">
                  {d.offsetsReceived.map(({ returnDocument: r, amount }) => (
                    <li key={r.id}>
                      {allow("returjual.view") ? (
                        <Link href={`/penjualan/retur/${r.id}`} className="ipos-link">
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
                      {allow("returjual.view") ? (
                        <Link href={`/penjualan/retur/${r.id}`} className="ipos-link">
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

      {d.status === "POSTED" && allow("penjualan.delete") && (
        <section className="ipos-card max-w-3xl">
          <div className="ipos-card-title">Batalkan faktur</div>
          <div className="ipos-card-body flex flex-col gap-4">
            {hasReturn ? (
              <p>Faktur ini sudah punya retur. Batalkan returnya lebih dulu.</p>
            ) : settled ? (
              <p>Faktur ini sudah punya pelunasan. Batalkan pelunasannya lebih dulu.</p>
            ) : (
              <>
                <p>Barang kembali ke gudang, jurnal dibalik, dan DP serta sisa pesanan dikembalikan.</p>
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
                        Pembayaran <b>{rp(due.paid)}</b> sudah dikembalikan ke pelanggan.
                      </span>
                    </label>
                  )}
                </ActionForm>
                {allow("penjualan.create") && (
                  <>
                    <p>
                      <b>Ubah faktur:</b> faktur ini dibatalkan seperti di atas, lalu draf baru bernomor baru berisi
                      data yang sama dibuka untuk diubah dan diposting lagi.
                    </p>
                    <ActionForm action={ubahFaktur} label="Batalkan dan ubah">
                      <input type="hidden" name="id" value={d.id} />
                      <Field label="Alasan perubahan *">
                        <input
                          name="reason"
                          required
                          minLength={3}
                          maxLength={170}
                          autoComplete="off"
                          className={inputClass}
                        />
                      </Field>
                      {due.paid.gt(0) && (
                        <label className="flex items-center gap-2">
                          <input type="checkbox" required />
                          <span>
                            Pembayaran <b>{rp(due.paid)}</b> sudah dikembalikan ke pelanggan.
                          </span>
                        </label>
                      )}
                    </ActionForm>
                  </>
                )}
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
    <AppShell active="/penjualan/faktur" title="Rincian Faktur">
      <Suspense fallback={<Skeleton />}>
        <Isi params={params} />
      </Suspense>
    </AppShell>
  );
}
