import { notFound } from "next/navigation";
import { Suspense } from "react";
import { AppShell } from "@/components/app-shell";
import { DocPrint, paperOf, PrintNote, PrintSign, printedText } from "@/components/doc-print";
import { Skeleton } from "@/components/skeleton";
import { journalLabel } from "@/lib/accounting/journal-view";
import { requirePermission } from "@/lib/core/auth";
import { rp, tanggal } from "@/lib/core/format";
import { prisma } from "@/lib/core/prisma";
import { readCompany } from "@/lib/pos/receipt";
import { pageId } from "../../../pembelian/editor-data";

type Params = Promise<{ id: string }>;
type Search = Promise<{ kertas?: string | string[] }>;

/** Bukti jurnal (tombol Cetak di formulir jurnal iPOS). Hak cetak = hak lihat Daftar Jurnal. */
async function Isi({ params, searchParams }: { params: Params; searchParams: Search }) {
  const { user, branch } = await requirePermission("jurnal.view");
  const id = pageId((await params).id);
  if (id === null) notFound();
  const paper = paperOf((await searchParams).kertas);
  const j = await prisma.journal.findFirst({
    where: { id, branchId: branch.id },
    include: {
      lines: { include: { account: { select: { code: true, name: true } } }, orderBy: { id: "asc" } },
      user: { select: { username: true } },
      reversedBy: { select: { number: true } },
    },
  });
  if (!j) notFound();
  const backHref = `/jurnal/${j.id}`;
  const sum = (k: "debit" | "credit") => j.lines.reduce((s, l) => s.add(l[k]), j.lines[0]?.[k].mul(0) ?? null);
  const [debit, credit] = [sum("debit"), sum("credit")];
  return (
    <DocPrint
      company={await readCompany(prisma, branch)}
      title="Bukti Jurnal"
      stamp={j.reversedBy ? "BATAL" : null}
      paper={paper}
      paperHref={(p) => `${backHref}/cetak${p === "a4" ? "" : `?kertas=${p}`}`}
      backHref={backHref}
      printedBy={printedText(user.username, branch.timezone)}
      facts={[
        ["No Transaksi", j.number],
        ["Tanggal", tanggal(j.date, branch.timezone)],
        ["Cabang", branch.name],
        ["Jenis", j.isAdjustment ? "Penyesuaian" : journalLabel(j.refType)],
        ...(j.refNo ? ([["Referensi", j.refNo]] as [string, string][]) : []),
        ...(j.reversedBy ? ([["Dibalik oleh", j.reversedBy.number]] as [string, string][]) : []),
      ]}
    >
      <table className="report-table" aria-label="Baris jurnal">
        <thead>
          <tr>
            <th style={{ width: 32 }}>No</th>
            <th>Kode Akun</th>
            <th>Nama Akun</th>
            <th className="num">Debet (Rp)</th>
            <th className="num">Kredit (Rp)</th>
          </tr>
        </thead>
        <tbody>
          {j.lines.map((l, i) => (
            <tr key={l.id}>
              <td>{i + 1}</td>
              <td>{l.account.code}</td>
              <td>{l.account.name}</td>
              <td className="num">{l.debit.isZero() ? "" : rp(l.debit)}</td>
              <td className="num">{l.credit.isZero() ? "" : rp(l.credit)}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <td colSpan={3} style={{ textAlign: "right" }}>
              <b>Total</b>
            </td>
            <td className="num">
              <b>{debit ? rp(debit) : ""}</b>
            </td>
            <td className="num">
              <b>{credit ? rp(credit) : ""}</b>
            </td>
          </tr>
        </tfoot>
      </table>
      <PrintNote note={j.note} />
      <PrintSign
        cols={[
          { title: "Dibuat oleh", name: j.user?.username ?? null },
          { title: "Diperiksa oleh" },
          { title: "Disetujui oleh" },
        ]}
      />
    </DocPrint>
  );
}

export default function Page({ params, searchParams }: { params: Params; searchParams: Search }) {
  return (
    <AppShell active="/jurnal">
      <Suspense fallback={<Skeleton />}>
        <Isi params={params} searchParams={searchParams} />
      </Suspense>
    </AppShell>
  );
}
