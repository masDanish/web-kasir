import Link from "next/link";
import { Fact, Info } from "@/components/list-parts";
import { diskonBaris, rp, tanggal, waktu } from "@/lib/core/format";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ArrowLeft, Pencil, Printer, Truck } from "lucide-react";
import { ActionForm } from "@/components/action-form";
import { AppShell } from "@/components/app-shell";
import { ItemImage } from "@/components/item-image";
import { Field, inputClass } from "@/components/field";
import { Skeleton } from "@/components/skeleton";
import type { Prisma } from "@/generated/prisma/client";
import { can, requirePermission } from "@/lib/core/auth";
import { prisma } from "@/lib/core/prisma";
import { purchaseAccountOptions } from "@/lib/purchase/account-options";
import { orderState } from "@/lib/purchase/orders";
import { previewSalesDraft } from "@/lib/sales/sales";
import { SALES_ORDER_STATE_LABEL, salesDepositOf } from "@/lib/sales/sales-order";
import { METHOD_LABEL } from "@/lib/pos/shift";
import { DocTotals } from "../../../pembelian/doc-totals";
import { editable } from "../../../pembelian/input";
import { MoneyFields } from "../../../pembelian/money-fields";
import { batalPesanan, dpPesanan, hapusPesanan, postPesanan, tutupPesanan, ubahPesanan } from "../actions";
import { OrderBadge } from "../../../pembelian/pesanan/parts";

type Params = Promise<{ id: string }>;
const angka = (v: Prisma.Decimal) => Number(v).toLocaleString("id-ID", { maximumFractionDigits: 4 });

async function Isi({ params }: { params: Params }) {
  const { user, branch } = await requirePermission("pesananjual.view");
  const id = Number((await params).id);
  if (!Number.isInteger(id) || id < 1 || id > 2147483647) notFound();
  const d = await prisma.document.findFirst({
    where: { id, branchId: branch.id, type: "SALES_ORDER" },
    include: {
      user: { select: { username: true } },
      updatedBy: { select: { username: true } },
      customer: { select: { name: true } },
      warehouse: { select: { name: true } },
      voidedBy: { select: { username: true } },
      sales: { include: { salesperson: { select: { name: true } } }, orderBy: { position: "asc" } },
      lines: {
        include: {
          item: { select: { code: true, name: true, image: { select: { updatedAt: true } } } },
          itemUnit: { include: { unit: true } },
        },
        orderBy: { lineNo: "asc" },
      },
      allocations: {
        include: { payment: { include: { bank: { select: { name: true } }, user: { select: { username: true } } } } },
        orderBy: { paymentId: "asc" },
      },
      derived: {
        where: { type: "SALE" },
        select: { id: true, number: true, date: true, status: true, total: true },
        orderBy: { id: "asc" },
      },
    },
  });
  if (!d) notFound();
  const allow = (a: string) => can(user.role.permissions, `pesananjual.${a}`);
  const state = orderState(d);
  const draft = state === "DRAFT" ? await previewSalesDraft(prisma, branch.timezone, d) : null;
  const dp = await salesDepositOf(prisma, d.id);
  const room = d.total.sub(dp.paid.sub(dp.returned));
  const { cash } = await purchaseAccountOptions(branch.id);
  const banks = await prisma.bank.findMany({
    where: { active: true, debitAccountId: { not: null } },
    select: { id: true, name: true },
    orderBy: { name: "asc" },
  });
  const waiting = state === "WAITING" || state === "PARTIAL";
  const sent = d.lines.some((l) => l.fulfilledQty.gt(0));
  const payments = d.allocations.map((a) => a.payment);

  return (
    <div className="flex flex-col gap-5">
      <Link href="/penjualan/pesanan" className="ipos-back-link">
        <ArrowLeft size={15} /> Kembali ke daftar pesanan
      </Link>
      <section className="ipos-card">
        <div className="ipos-card-title flex flex-wrap items-center gap-3">
          Pesanan {d.number} <OrderBadge state={state} labels={SALES_ORDER_STATE_LABEL} />
        </div>
        <div className="ipos-card-body flex flex-col gap-4">
          {d.status === "VOID" && (
            <p className="ipos-error">
              Dibatalkan {d.voidedAt && waktu(d.voidedAt, branch.timezone)} oleh {d.voidedBy?.username ?? "-"}. Alasan:{" "}
              {d.voidReason}
            </p>
          )}
          <Info>
            <Fact label="Pelanggan">{d.customer?.name ?? "-"}</Fact>
            <Fact label="Tanggal">{tanggal(d.date, branch.timezone)}</Fact>
            {d.deliveryDate && <Fact label="Tanggal kirim">{tanggal(d.deliveryDate, branch.timezone)}</Fact>}
            <Fact label="Gudang">{d.warehouse?.name ?? "-"}</Fact>
            <Fact label="Sales">{d.sales.map((s) => s.salesperson.name).join(", ") || "-"}</Fact>
            <Fact label="Dibuat oleh">{d.user.username}</Fact>
            {d.updatedBy && <Fact label="Diubah oleh">{d.updatedBy.username}</Fact>}
            {d.note && <Fact label="Catatan">{d.note}</Fact>}
          </Info>
          <div className="ipos-table-wrap ipos-table-scroll">
            <table className="ipos-table" aria-label="Barang">
              <thead>
                <tr>
                  <th>Item</th>
                  <th className="text-right">Dipesan</th>
                  <th className="text-right">Dikirim</th>
                  <th className="text-right">Sisa</th>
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
                        </div>
                      </div>
                    </td>
                    <td className="num">
                      {angka(l.qty)} {l.itemUnit.unit.name}
                    </td>
                    <td className="num">{angka(l.fulfilledQty)}</td>
                    <td className="num">{angka(l.qty.sub(l.fulfilledQty))}</td>
                    <td className="num">{rp(draft?.lines[i].price ?? l.price)}</td>
                    <td>{diskonBaris(draft ? draft.lines[i] : l) ?? "-"}</td>
                    <td className="num">{rp(draft?.lines[i].total ?? l.total)}</td>
                  </tr>
                ))}
              </tbody>
              <DocTotals doc={d} span={6} />
            </table>
          </div>
          {draft?.problem && (
            <p className="ipos-danger-text" role="alert">
              {draft.problem}
            </p>
          )}
          <div className="ipos-doc-actions">
            <>
              {waiting && can(user.role.permissions, "penjualan.create") && (
                <Link href={`/penjualan/faktur/baru?pesanan=${d.id}`} className="ipos-btn ipos-btn-primary">
                  <Truck size={15} /> Kirim barang
                </Link>
              )}
              <Link href={`/penjualan/pesanan/${d.id}/cetak?jenis=penawaran`} className="ipos-btn">
                <Printer size={15} /> Cetak penawaran
              </Link>
              <Link href={`/penjualan/pesanan/${d.id}/cetak`} className="ipos-btn">
                <Printer size={15} /> Cetak pesanan
              </Link>
            </>
            {state === "DRAFT" && (
              <>
                {allow("update") && (
                  <Link href={`/penjualan/pesanan/${d.id}/ubah`} className="ipos-btn">
                    <Pencil size={14} /> Ubah
                  </Link>
                )}
                {allow("delete") && (
                  <div className="ipos-doc-delete">
                    <ActionForm
                      action={hapusPesanan}
                      label="Hapus"
                      itemKind="Draf pesanan"
                      itemName={d.number}
                      successHref="/penjualan/pesanan"
                    >
                      <input type="hidden" name="id" value={d.id} />
                    </ActionForm>
                  </div>
                )}
                {allow("create") && (
                  <div>
                    <ActionForm action={postPesanan} label="Posting pesanan">
                      <input type="hidden" name="id" value={d.id} />
                    </ActionForm>
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      </section>

      {d.status !== "DRAFT" && (
        <section className="ipos-card">
          <div className="ipos-card-title">Uang muka (DP)</div>
          <div className="ipos-card-body flex flex-col gap-4">
            <Info>
              <Fact label="Diterima">{rp(dp.paid)}</Fact>
              <Fact label="Dipotong di faktur">{rp(dp.used)}</Fact>
              <Fact label="Dikembalikan">{rp(dp.returned)}</Fact>
              <Fact label="Sisa DP" strong>
                {rp(dp.balance)}
              </Fact>
            </Info>
            {payments.length > 0 && (
              <div className="ipos-table-wrap ipos-table-scroll">
                <table className="ipos-table" aria-label="Riwayat DP">
                  <thead>
                    <tr>
                      <th>Nomor</th>
                      <th>Waktu</th>
                      <th>Jenis</th>
                      <th>Cara bayar</th>
                      <th>Referensi</th>
                      <th>Oleh</th>
                      <th className="text-right">Nilai (Rp)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {payments.map((p) => (
                      <tr key={p.id}>
                        <td>{p.number}</td>
                        <td>{waktu(p.date, branch.timezone)}</td>
                        <td>{p.direction === "IN" ? "DP diterima" : "DP kembali"}</td>
                        <td>{[METHOD_LABEL[p.method], p.bank?.name].filter(Boolean).join(" ")}</td>
                        <td>{p.reference ?? "-"}</td>
                        <td>{p.user.username}</td>
                        <td className="num">{rp(p.amount)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {allow("create") && waiting && room.gt(0) && (
              <div className="max-w-3xl">
                <h3 className="mb-3 font-semibold">Terima DP</h3>
                <ActionForm key={`bayar-${dp.paid}-${dp.balance}`} action={dpPesanan} label="Terima DP">
                  <input type="hidden" name="id" value={d.id} />
                  <input type="hidden" name="kind" value="PAY" />
                  <input type="hidden" name="seenBalance" value={dp.balance.toFixed(2)} />
                  <MoneyFields
                    banks={banks}
                    cashAccounts={cash}
                    amount=""
                    amountLabel={`Jumlah (paling banyak ${rp(room)})`}
                  />
                </ActionForm>
              </div>
            )}
            {allow("create") && d.status === "POSTED" && dp.balance.gt(0) && (
              <details className="max-w-3xl">
                <summary className="cursor-pointer font-semibold">Kembalikan DP ke pelanggan</summary>
                <div className="mt-3">
                  <ActionForm
                    key={`kembali-${dp.returned}-${dp.balance}`}
                    action={dpPesanan}
                    label="Catat pengembalian DP"
                  >
                    <input type="hidden" name="id" value={d.id} />
                    <input type="hidden" name="kind" value="RETURN" />
                    <input type="hidden" name="seenBalance" value={dp.balance.toFixed(2)} />
                    <MoneyFields
                      banks={banks}
                      cashAccounts={cash}
                      amount={editable(dp.balance.toFixed(2))}
                      amountLabel={`Jumlah (paling banyak ${rp(dp.balance)})`}
                    />
                  </ActionForm>
                </div>
              </details>
            )}
          </div>
        </section>
      )}

      {d.derived.length > 0 && (
        <section className="ipos-card">
          <div className="ipos-card-title">Faktur dari pesanan ini</div>
          <div className="ipos-card-body">
            <ul className="ipos-list">
              {d.derived.map((f) => (
                <li key={f.id}>
                  {can(user.role.permissions, "penjualan.view") ? (
                    <Link href={`/penjualan/faktur/${f.id}`} className="ipos-link">
                      {f.number}
                    </Link>
                  ) : (
                    <b>{f.number}</b>
                  )}{" "}
                  · {tanggal(f.date, branch.timezone)} · Rp{rp(f.total)} ·{" "}
                  {f.status === "VOID" ? "Dibatalkan" : f.status === "DRAFT" ? "Draf" : "Terposting"}
                </li>
              ))}
            </ul>
          </div>
        </section>
      )}

      {((allow("update") && (waiting || state === "CLOSED")) || (allow("delete") && waiting && !sent)) && (
        <section className="ipos-card max-w-3xl">
          <div className="ipos-card-title">{state === "CLOSED" ? "Buka lagi" : "Hentikan pesanan"}</div>
          <div className="ipos-card-body flex flex-col gap-5">
            {dp.balance.gt(0) && waiting ? (
              <p>
                Masih ada sisa DP {rp(dp.balance)}. Catat pengembaliannya dulu sebelum menutup atau membatalkan pesanan.
              </p>
            ) : (
              <>
                {allow("update") && (
                  <ActionForm action={tutupPesanan} label={state === "CLOSED" ? "Buka lagi pesanan" : "Tutup pesanan"}>
                    <input type="hidden" name="id" value={d.id} />
                    <input type="hidden" name="closed" value={state === "CLOSED" ? "0" : "1"} />
                    <p>
                      {state === "CLOSED"
                        ? "Pesanan bisa dikirim lagi setelah dibuka."
                        : "Tutup bila sisa barang tidak jadi dikirim. Pesanan bisa dibuka lagi."}
                    </p>
                  </ActionForm>
                )}
                {allow("delete") && waiting && !sent && (
                  <ActionForm action={batalPesanan} label="Batalkan pesanan">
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
                    <p>Pesanan yang dibatalkan tidak bisa dipakai lagi.</p>
                  </ActionForm>
                )}
                {allow("delete") && allow("create") && waiting && !sent && (
                  <ActionForm action={ubahPesanan} label="Batalkan dan ubah">
                    <input type="hidden" name="id" value={d.id} />
                    <p>
                      <b>Ubah pesanan:</b> pesanan ini dibatalkan, lalu draf baru bernomor baru berisi data yang sama
                      dibuka untuk diubah dan diposting lagi.
                    </p>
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
                  </ActionForm>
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
    <AppShell active="/penjualan/pesanan" title="Rincian Pesanan">
      <Suspense fallback={<Skeleton />}>
        <Isi params={params} />
      </Suspense>
    </AppShell>
  );
}
