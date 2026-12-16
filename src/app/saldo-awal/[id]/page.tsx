import Link from "next/link";
import { StatusBadge } from "@/components/status-badge";
import { ArrowLeft, Pencil } from "lucide-react";
import { rp, tanggal } from "@/lib/core/format";
import { EmptyRow, Fact, Info, Serials } from "@/components/list-parts";
import { Skeleton } from "@/components/skeleton";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ActionForm } from "@/components/action-form";
import { AppShell } from "@/components/app-shell";
import { can, requirePermission } from "@/lib/core/auth";
import { STATUS_LABEL } from "@/lib/core/dates";
import { prisma } from "@/lib/core/prisma";
import { SheetImport } from "../../persediaan/sheet-import";
import { submit } from "../actions";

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
    <div className="flex flex-col gap-5">
      <Link href="/saldo-awal" className="ipos-back-link">
        <ArrowLeft size={15} /> Kembali ke daftar saldo awal
      </Link>
      <section className="ipos-card">
        <div className="ipos-card-title flex flex-wrap items-center gap-3">
          {doc.number}{" "}
          <StatusBadge
            active
            tone={doc.status === "POSTED" ? "active" : doc.status === "DRAFT" ? "pending" : "inactive"}
            activeLabel={STATUS_LABEL[doc.status] ?? doc.status}
          />
        </div>
        <div className="ipos-card-body flex flex-col gap-4">
          <Info>
            <Fact label="Tanggal">{tanggal(doc.date, branch.timezone)}</Fact>
            <Fact label="Gudang">{doc.toWarehouse ? `${doc.toWarehouse.code} - ${doc.toWarehouse.name}` : "-"}</Fact>
            {journal && <Fact label="Jurnal">{journal.number}</Fact>}
            {doc.note && <Fact label="Catatan">{doc.note}</Fact>}
          </Info>
          <div className="ipos-doc-actions">
            {draft && canUpdate && (
              <Link href={`/saldo-awal/${doc.id}/ubah`} className="ipos-btn">
                <Pencil size={14} /> Ubah tanggal, gudang, catatan
              </Link>
            )}
            {draft && canUpdate && (
              <ActionForm action={submit} label="Posting">
                <input type="hidden" name="intent" value="post" />
                <input type="hidden" name="id" value={doc.id} />
              </ActionForm>
            )}
            {draft && canDelete && (
              <div className="ipos-doc-delete">
                <ActionForm action={submit} label="Hapus draf">
                  <input type="hidden" name="intent" value="delete" />
                  <input type="hidden" name="id" value={doc.id} />
                </ActionForm>
              </div>
            )}
            {doc.status === "POSTED" && canDelete && (
              <ActionForm action={submit} label="Batalkan (void)">
                <input type="hidden" name="intent" value="void" />
                <input type="hidden" name="id" value={doc.id} />
              </ActionForm>
            )}
          </div>
        </div>
      </section>

      <section className="ipos-card">
        <div className="ipos-card-title">Baris barang</div>
        <div className="ipos-card-body">
          <div className="ipos-table-wrap ipos-table-scroll">
            <table className="ipos-table" aria-label="Baris barang">
              <thead>
                <tr>
                  <th>Kode</th>
                  <th>Nama</th>
                  <th>Satuan</th>
                  <th className="text-right">Jumlah</th>
                  <th className="text-right">Harga pokok / satuan</th>
                  <th className="text-right">Nilai</th>
                  {draft && <th>Aksi</th>}
                </tr>
              </thead>
              <tbody>
                {doc.lines.length === 0 ? (
                  <EmptyRow span={draft ? 7 : 6}>Belum ada baris.</EmptyRow>
                ) : (
                  doc.lines.map((l) => (
                    <tr key={l.id}>
                      <td>{l.item.code}</td>
                      <td>
                        {l.item.name}
                        <Serials list={l.serialNos} />
                      </td>
                      <td>{l.itemUnit.unit.name}</td>
                      <td className="num">{Number(l.qty).toLocaleString("id-ID", { maximumFractionDigits: 4 })}</td>
                      <td className="num">{rp(Number(l.cost))}</td>
                      <td className="num">{rp(Number(l.qty) * Number(l.cost))}</td>
                      {draft && (
                        <td>
                          {canUpdate && (
                            <ActionForm action={submit} label="Hapus" iconOnly itemKind="Baris" itemName={l.item.name}>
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
                  <td className="num">
                    <b>{rp(total)}</b>
                  </td>
                  {draft && <td />}
                </tr>
              </tfoot>
            </table>
          </div>
        </div>
      </section>

      {draft && canUpdate && (
        <section className="ipos-card max-w-3xl">
          <div className="ipos-card-title">Tambah baris</div>
          <div className="ipos-card-body flex flex-col gap-5">
            <SheetImport kind="saldoawal" id={doc.id} />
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
                <label className="ipos-field ipos-field-wide">
                  Nomor seri (hanya item bernomor seri)
                  <textarea
                    name="serials"
                    rows={3}
                    autoComplete="off"
                    placeholder="satu nomor per baris, sebanyak jumlah dalam satuan dasar"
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
      <Suspense fallback={<Skeleton />}>
        <Isi params={params} />
      </Suspense>
    </AppShell>
  );
}
