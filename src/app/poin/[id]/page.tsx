import Link from "next/link";
import { notFound } from "next/navigation";
import { randomUUID } from "node:crypto";
import { Suspense } from "react";
import { ArrowLeft, Gift } from "lucide-react";
import { ActionForm } from "@/components/action-form";
import { AppShell } from "@/components/app-shell";
import { Field, inputClass } from "@/components/field";
import { EmptyRow, Fact, Info } from "@/components/list-parts";
import { Pager } from "@/components/pager";
import { Skeleton } from "@/components/skeleton";
import { can, requirePermission } from "@/lib/core/auth";
import { tanggal, waktu } from "@/lib/core/format";
import { pageInfo, readParams, type SP } from "@/lib/core/paging";
import { prisma } from "@/lib/core/prisma";
import { customerLedger } from "@/lib/points/points";
import { pageId } from "../../pembelian/editor-data";
import { koreksiPoin } from "../actions";
import { poin, POINT_LABEL, signed } from "../text";

type Params = Promise<{ id: string }>;
const PAGES: Record<string, [path: string, menu: string]> = {
  POS_SALE: ["/kasir/nota", "kasir"],
  SALE: ["/penjualan/faktur", "penjualan"],
  SALES_RETURN: ["/penjualan/retur", "returjual"],
};

async function Isi({ params, searchParams }: { params: Params; searchParams: SP }) {
  const { user, branch } = await requirePermission("poin.view");
  const id = pageId((await params).id);
  if (id === null) notFound();
  const c = await prisma.customer.findUnique({
    where: { id },
    select: { code: true, name: true, phone: true, group: { select: { name: true } } },
  });
  if (!c) notFound();
  const allow = (p: string) => can(user.role.permissions, p);
  const { page } = readParams(await searchParams);
  const where = { customerId: id };
  const ledger = await customerLedger(prisma, id);
  const { balance } = ledger;
  const total = await prisma.pointMovement.count({ where });
  const info = await pageInfo(total, page);
  const rows = await prisma.pointMovement.findMany({
    where,
    orderBy: { id: "desc" },
    skip: info.skip,
    take: info.take,
    include: {
      user: { select: { username: true } },
      branch: { select: { name: true } },
      document: { select: { type: true } },
    },
  });
  return (
    <div className="flex flex-col gap-5">
      <Link href="/poin" className="ipos-back-link">
        <ArrowLeft size={15} /> Kembali ke daftar poin
      </Link>
      <section className="ipos-card">
        <div className="ipos-card-title">{c.name}</div>
        <div className="ipos-card-body flex flex-col gap-4">
          <Info>
            <Fact label="Kode">{c.code}</Fact>
            <Fact label="Telepon">{c.phone ?? "-"}</Fact>
            <Fact label="Grup">{c.group?.name ?? "-"}</Fact>
            <Fact label="Saldo poin" strong>
              {balance < 0 ? <span className="ipos-danger-text">{poin(balance)}</span> : poin(balance)}
            </Fact>
            {ledger.expired > 0 && <Fact label="Sudah hangus">{poin(ledger.expired)}</Fact>}
            {ledger.next && (
              <Fact label="Hangus berikutnya">
                {poin(ledger.next.points)} poin sesudah{" "}
                {tanggal(new Date(ledger.next.at.getTime() - 1), branch.timezone)}
              </Fact>
            )}
          </Info>
          {balance < 0 && (
            <p className="ipos-muted">
              Saldo minus karena penjualan yang poinnya sudah dipakai dibatalkan atau diretur. Poin baru bisa ditukar
              lagi setelah saldonya positif.
            </p>
          )}
          <div className="ipos-table-wrap ipos-table-scroll">
            <table className="ipos-table" aria-label="Riwayat poin">
              <thead>
                <tr>
                  <th>Waktu</th>
                  <th>Keterangan</th>
                  <th>Dokumen</th>
                  <th>Cabang</th>
                  <th>Oleh</th>
                  <th className="text-right">Poin</th>
                  <th className="text-right">Saldo</th>
                </tr>
              </thead>
              <tbody>
                {rows.length === 0 && <EmptyRow span={7}>Belum ada poin.</EmptyRow>}
                {rows.map((r) => {
                  const target: [string, string] | undefined = r.stockDocumentId
                    ? ["/poin/tukar", "poin"]
                    : PAGES[r.document?.type ?? ""];
                  const docId = r.stockDocumentId ?? r.documentId;
                  return (
                    <tr key={r.id}>
                      <td>{waktu(r.date, branch.timezone)}</td>
                      <td>
                        {r.reversesId !== null && "Batal: "}
                        {POINT_LABEL[r.type]}
                        {r.document?.type === "SALES_RETURN" && " (retur)"}
                        {r.note && <small className="ipos-muted block">{r.note}</small>}
                      </td>
                      <td>
                        {docId && target && r.branchId === branch.id && allow(`${target[1]}.view`) ? (
                          <Link href={`${target[0]}/${docId}`} className="ipos-link">
                            {r.refNo}
                          </Link>
                        ) : (
                          (r.refNo ?? "-")
                        )}
                      </td>
                      <td>{r.branch.name}</td>
                      <td>{r.user.username}</td>
                      <td className="num">
                        {r.points < 0 ? <span className="ipos-danger-text">{signed(r.points)}</span> : signed(r.points)}
                      </td>
                      <td className="num">{poin(ledger.after.get(r.id) ?? 0)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <Pager current={info.current} pages={info.pages} total={total} link={(p) => `/poin/${id}?page=${p}`} />
          {allow("tukarpoin.create") && balance > 0 && (
            <div className="ipos-doc-actions">
              <Link href={`/poin/tukar/baru?pihak=${id}`} className="ipos-btn">
                <Gift size={14} /> Tukar dengan barang
              </Link>
            </div>
          )}
        </div>
      </section>
      {allow("poin.create") && (
        <section className="ipos-card max-w-3xl">
          <div className="ipos-card-title">Koreksi poin</div>
          <div className="ipos-card-body flex flex-col gap-4">
            <p>Untuk saldo awal atau pembetulan. Setiap koreksi tercatat di riwayat beserta alasannya.</p>
            <ActionForm action={koreksiPoin} label="Simpan koreksi">
              <input type="hidden" name="id" value={id} />
              <input type="hidden" name="clientKey" value={randomUUID()} />
              <div className="ipos-form-grid">
                <Field label="Jenis *">
                  <select name="direction" className={inputClass}>
                    <option value="plus">Tambah</option>
                    <option value="minus">Kurangi</option>
                  </select>
                </Field>
                <Field label="Jumlah poin *">
                  <input
                    name="points"
                    inputMode="numeric"
                    pattern="[0-9]{1,10}"
                    required
                    autoComplete="off"
                    className={inputClass}
                  />
                </Field>
              </div>
              <Field label="Alasan *">
                <input name="note" required minLength={3} maxLength={200} autoComplete="off" className={inputClass} />
              </Field>
            </ActionForm>
          </div>
        </section>
      )}
    </div>
  );
}

export default function Page({ params, searchParams }: { params: Params; searchParams: SP }) {
  return (
    <AppShell active="/poin" title="Riwayat Poin">
      <Suspense fallback={<Skeleton />}>
        <Isi params={params} searchParams={searchParams} />
      </Suspense>
    </AppShell>
  );
}
