import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ActionForm } from "@/components/action-form";
import { AppShell } from "@/components/app-shell";
import { can, requirePermission } from "@/lib/core/auth";
import { journalLabel } from "@/lib/accounting/journal-view";
import { localDate } from "@/lib/core/dates";
import { prisma } from "@/lib/core/prisma";
import { balikJurnal } from "../actions";

const rp = (n: number) => n.toLocaleString("id-ID", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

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
  const canReverse = j.refType === "MANUAL" && !j.reversedBy && can(user.role.permissions, "jurnal.delete");

  return (
    <div className="flex flex-col gap-4">
      <section className="ipos-card">
        <div className="ipos-card-title">
          {j.number} · {journalLabel(j.refType)}
        </div>
        <div className="ipos-card-body flex flex-col gap-2">
          <div>
            Tanggal: <b>{localDate(j.date, branch.timezone)}</b>
          </div>
          <div>
            Referensi: <b>{j.refNo ?? "-"}</b>
          </div>
          {j.user && (
            <div>
              Dibuat oleh: <b>{j.user.username}</b>
            </div>
          )}
          {j.note && <div>Keterangan: {j.note}</div>}
          {j.reverses && (
            <div>
              Membalik jurnal:{" "}
              <Link className="underline" href={`/jurnal/${j.reverses.id}`}>
                {j.reverses.number}
              </Link>
            </div>
          )}
          {j.reversedBy && (
            <div>
              Sudah dibalik oleh:{" "}
              <Link className="underline" href={`/jurnal/${j.reversedBy.id}`}>
                {j.reversedBy.number}
              </Link>
            </div>
          )}
          <div className="flex flex-wrap items-center gap-3">
            {canReverse && (
              <ActionForm action={balikJurnal} label="Buat jurnal pembalik">
                <input type="hidden" name="id" value={j.id} />
              </ActionForm>
            )}
            <Link href="/jurnal" className="underline">
              Kembali ke daftar
            </Link>
          </div>
          {j.refType !== "MANUAL" && !j.reverses && (
            <p>Jurnal ini dibuat dari dokumen; untuk membatalkannya, batalkan (void) dokumen asalnya.</p>
          )}
        </div>
      </section>
      <section className="ipos-card">
        <div className="ipos-card-title">Baris jurnal</div>
        <div className="ipos-card-body">
          <table className="ipos-table">
            <thead>
              <tr>
                <th>Kode akun</th>
                <th>Nama akun</th>
                <th>Debit (Rp)</th>
                <th>Kredit (Rp)</th>
              </tr>
            </thead>
            <tbody>
              {j.lines.map((l) => (
                <tr key={l.id}>
                  <td>{l.account.code}</td>
                  <td>{l.account.name}</td>
                  <td>{Number(l.debit) ? rp(Number(l.debit)) : ""}</td>
                  <td>{Number(l.credit) ? rp(Number(l.credit)) : ""}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <td colSpan={2}>
                  <b>Total</b>
                </td>
                <td>
                  <b>{rp(debit)}</b>
                </td>
                <td>
                  <b>{rp(credit)}</b>
                </td>
              </tr>
            </tfoot>
          </table>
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
    <AppShell active="/jurnal" title="Detail Jurnal">
      <Suspense fallback={<div className="ipos-card ipos-card-body">Memuat...</div>}>
        <Isi params={params} />
      </Suspense>
    </AppShell>
  );
}
