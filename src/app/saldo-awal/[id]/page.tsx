import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ActionForm } from "@/components/action-form";
import { AppShell } from "@/components/app-shell";
import { can, requirePermission } from "@/lib/core/auth";
import { localDate, STATUS_LABEL } from "@/lib/core/dates";
import { prisma } from "@/lib/core/prisma";
import { submit } from "../actions";

const rp = (n: number) => n.toLocaleString("id-ID", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

async function Isi({ params }: { params: Promise<{ id: string }> }) {
  const { user, branch } = await requirePermission("saldoawal.view");
  const perms = user.role.permissions;
  const n = Number((await params).id);
  const doc =
    Number.isInteger(n) && n > 0
      ? await prisma.stockDocument.findFirst({
          where: { id: n, type: "OPENING", branchId: branch.id },
          include: {
            toWarehouse: true,
            lines: { include: { item: true, itemUnit: { include: { unit: true } } }, orderBy: { id: "asc" } },
          },
        })
      : null;
  if (!doc) notFound();

  const journal =
    doc.status === "DRAFT"
      ? null
      : await prisma.journal.findUnique({
          where: { refType_refNo: { refType: "OPENING", refNo: doc.number } },
          select: { number: true },
        });
  const draft = doc.status === "DRAFT";
  const canUpdate = can(perms, "saldoawal.update");
  const canDelete = can(perms, "saldoawal.delete");
  const total = doc.lines.reduce((s, l) => s + Number(l.qty) * Number(l.cost), 0);

  return (
    <div className="flex flex-col gap-4">
      <section className="ipos-card">
        <div className="ipos-card-title">
          {doc.number} · {STATUS_LABEL[doc.status] ?? doc.status}
        </div>
        <div className="ipos-card-body flex flex-col gap-2">
          <div>
            Tanggal: <b>{localDate(doc.date, branch.timezone)}</b>
          </div>
          <div>
            Gudang: <b>{doc.toWarehouse ? `${doc.toWarehouse.code} - ${doc.toWarehouse.name}` : "-"}</b>
          </div>
          {doc.note && <div>Catatan: {doc.note}</div>}
          {journal && (
            <div>
              Jurnal: <b>{journal.number}</b>
            </div>
          )}
          <div className="flex flex-wrap items-center gap-3">
            {draft && canUpdate && (
              <Link href={`/saldo-awal/${doc.id}/ubah`} className="underline">
                Ubah tanggal, gudang, catatan
              </Link>
            )}
            {draft && canUpdate && (
              <ActionForm action={submit} label="Posting">
                <input type="hidden" name="intent" value="post" />
                <input type="hidden" name="id" value={doc.id} />
              </ActionForm>
            )}
            {draft && canDelete && (
              <ActionForm action={submit} label="Hapus draf">
                <input type="hidden" name="intent" value="delete" />
                <input type="hidden" name="id" value={doc.id} />
              </ActionForm>
            )}
            {doc.status === "POSTED" && canDelete && (
              <ActionForm action={submit} label="Batalkan (void)">
                <input type="hidden" name="intent" value="void" />
                <input type="hidden" name="id" value={doc.id} />
              </ActionForm>
            )}
            <Link href="/saldo-awal" className="underline">
              Kembali ke daftar
            </Link>
          </div>
        </div>
      </section>

      <section className="ipos-card">
        <div className="ipos-card-title">Baris barang</div>
        <div className="ipos-card-body flex flex-col gap-3">
          <table className="ipos-table">
            <thead>
              <tr>
                <th>Kode</th>
                <th>Nama</th>
                <th>Satuan</th>
                <th>Jumlah</th>
                <th>Harga pokok / satuan</th>
                <th>Nilai</th>
                {draft && <th>Aksi</th>}
              </tr>
            </thead>
            <tbody>
              {doc.lines.length === 0 ? (
                <tr>
                  <td colSpan={draft ? 7 : 6} className="p-4 text-center">
                    Belum ada baris.
                  </td>
                </tr>
              ) : (
                doc.lines.map((l) => (
                  <tr key={l.id}>
                    <td>{l.item.code}</td>
                    <td>{l.item.name}</td>
                    <td>{l.itemUnit.unit.name}</td>
                    <td>{l.qty.toString()}</td>
                    <td>{rp(Number(l.cost))}</td>
                    <td>{rp(Number(l.qty) * Number(l.cost))}</td>
                    {draft && (
                      <td>
                        {canUpdate && (
                          <ActionForm action={submit} label="Hapus">
                            <input type="hidden" name="intent" value="removeLine" />
                            <input type="hidden" name="id" value={doc.id} />
                            <input type="hidden" name="lineId" value={l.id} />
                          </ActionForm>
                        )}
                      </td>
                    )}
                  </tr>
                ))
              )}
            </tbody>
            <tfoot>
              <tr>
                <td colSpan={5} className="text-right">
                  <b>Total</b>
                </td>
                <td>
                  <b>{rp(total)}</b>
                </td>
                {draft && <td />}
              </tr>
            </tfoot>
          </table>
        </div>
      </section>

      {draft && canUpdate && (
        <section className="ipos-card max-w-3xl">
          <div className="ipos-card-title">Tambah baris</div>
          <div className="ipos-card-body">
            <ActionForm action={submit} label="Tambah baris">
              <div className="ipos-form-grid">
                <input type="hidden" name="intent" value="addLine" />
                <input type="hidden" name="id" value={doc.id} />
                <label className="ipos-field">
                  Kode atau barcode item *
                  <input name="code" autoComplete="off" maxLength={40} />
                </label>
                <label className="ipos-field">
                  Satuan
                  <input
                    name="unit"
                    autoComplete="off"
                    maxLength={40}
                    placeholder="kosong = satuan dasar (abaikan bila memakai barcode)"
                  />
                </label>
                <label className="ipos-field">
                  Jumlah *
                  <input name="qty" type="number" step="any" min={0} />
                </label>
                <label className="ipos-field">
                  Harga pokok per satuan (Rp)
                  <input
                    name="cost"
                    type="number"
                    step="0.01"
                    min={0}
                    placeholder="kosong = harga pokok satuan di data item"
                  />
                </label>
              </div>
            </ActionForm>
          </div>
        </section>
      )}
    </div>
  );
}

export default function Page({ params }: { params: Promise<{ id: string }> }) {
  return (
    <AppShell
      active="/saldo-awal"
      title="Saldo Awal Item"
      description="Dokumen draf bisa diubah; setelah diposting hanya bisa dibatalkan."
    >
      <Suspense fallback={<div className="ipos-card ipos-card-body">Memuat...</div>}>
        <Isi params={params} />
      </Suspense>
    </AppShell>
  );
}
