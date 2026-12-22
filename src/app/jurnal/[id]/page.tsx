import Link from "next/link";
import { ArrowLeft, Pencil, Printer } from "lucide-react";
import { rp, tanggal } from "@/lib/core/format";
import { Fact, Info } from "@/components/list-parts";
import { Skeleton } from "@/components/skeleton";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ActionForm } from "@/components/action-form";
import { AppShell } from "@/components/app-shell";
import { can, requirePermission } from "@/lib/core/auth";
import { journalLabel } from "@/lib/accounting/journal-view";
import { prisma } from "@/lib/core/prisma";
import { balikJurnal } from "../actions";

async function Isi({ params }: { params: Promise<{ id: string }> }) {
  const { user, branch } = await requirePermission("jurnal.view");
  const n = Number((await params).id);
  const j =
    Number.isInteger(n) && n > 0
      ? await prisma.journal.findFirst({
          where: { id: n, branchId: branch.id },
          include: {
            lines: { include: { account: true }, orderBy: { id: "asc" } },
            user: { select: { username: true } },
            reverses: { select: { id: true, number: true } },
            reversedBy: { select: { id: true, number: true } },
          },
        })
      : null;
  if (!j) notFound();

  const debit = j.lines.reduce((s, l) => s + Number(l.debit), 0);
  const credit = j.lines.reduce((s, l) => s + Number(l.credit), 0);
  const allow = (x: string) => can(user.role.permissions, x);
  const canReverse = j.refType === "MANUAL" && !j.reversedBy && allow("jurnal.delete");
  const canEdit = canReverse && allow("jurnal.create");

  return (
    <div className="flex flex-col gap-5">
      <Link href="/jurnal" className="ipos-back-link">
        <ArrowLeft size={15} /> Kembali ke daftar jurnal
      </Link>
      <section className="ipos-card">
        <div className="ipos-card-title">{j.number}</div>
        <div className="ipos-card-body flex flex-col gap-4">
          <Info>
            <Fact label="Jenis">{journalLabel(j.refType)}</Fact>
            <Fact label="Tanggal">{tanggal(j.date, branch.timezone)}</Fact>
            <Fact label="Referensi">{j.refNo ?? "-"}</Fact>
            {j.user && <Fact label="Dibuat oleh">{j.user.username}</Fact>}
            {j.reverses && (
              <Fact label="Membalik jurnal">
                <Link className="ipos-link" href={`/jurnal/${j.reverses.id}`}>
                  {j.reverses.number}
                </Link>
              </Fact>
            )}
            {j.reversedBy && (
              <Fact label="Sudah dibalik oleh">
                <Link className="ipos-link" href={`/jurnal/${j.reversedBy.id}`}>
                  {j.reversedBy.number}
                </Link>
              </Fact>
            )}
            {j.isAdjustment && <Fact label="Penyesuaian">Ya</Fact>}
            {j.note && <Fact label="Keterangan">{j.note}</Fact>}
          </Info>
          <div className="ipos-doc-actions">
            {canEdit && (
              <Link href={`/jurnal/baru?dari=${j.id}`} className="ipos-btn ipos-btn-primary">
                <Pencil size={14} /> Edit
              </Link>
            )}
            <Link href={`/jurnal/${j.id}/cetak`} className="ipos-btn">
              <Printer size={14} /> Cetak
            </Link>
            {canReverse && (
              <ActionForm
                action={balikJurnal}
                label="Hapus"
                itemKind="Jurnal"
                itemName={j.number}
                confirmMessage="Jurnal manual dihapus dengan jurnal pembalik bertanggal hari ini; keduanya tetap terlihat di Daftar Jurnal."
              >
                <input type="hidden" name="id" value={j.id} />
              </ActionForm>
            )}
          </div>
          {j.refType !== "MANUAL" && !j.reverses && (
            <p className="ipos-muted">
              Jurnal ini dibuat dari dokumen; untuk membatalkannya, batalkan (void) dokumen asalnya.
            </p>
          )}
        </div>
      </section>
      <section className="ipos-card">
        <div className="ipos-card-title">Baris jurnal</div>
        <div className="ipos-card-body flex flex-col gap-4">
          <div className="ipos-table-wrap ipos-table-scroll">
            <table className="ipos-table" aria-label="Baris jurnal">
              <thead>
                <tr>
                  <th>Kode Acc</th>
                  <th>Nama Acc</th>
                  <th className="text-right">Debet (Rp)</th>
                  <th className="text-right">Kredit (Rp)</th>
                </tr>
              </thead>
              <tbody>
                {j.lines.map((l) => (
                  <tr key={l.id}>
                    <td>{l.account.code}</td>
                    <td>{l.account.name}</td>
                    <td className="num">{Number(l.debit) ? rp(Number(l.debit)) : ""}</td>
                    <td className="num">{Number(l.credit) ? rp(Number(l.credit)) : ""}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <td colSpan={2}>
                    <b>Total</b>
                  </td>
                  <td className="num">
                    <b>{rp(debit)}</b>
                  </td>
                  <td className="num">
                    <b>{rp(credit)}</b>
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
          <p className={debit === credit ? "ipos-success" : "ipos-error"}>
            {debit === credit ? "Seimbang." : "TIDAK SEIMBANG. Laporkan ke admin."}
          </p>
        </div>
      </section>
    </div>
  );
}

export default function Page({ params }: { params: Promise<{ id: string }> }) {
  return (
    <AppShell active="/jurnal" title="Rincian Jurnal">
      <Suspense fallback={<Skeleton />}>
        <Isi params={params} />
      </Suspense>
    </AppShell>
  );
}
