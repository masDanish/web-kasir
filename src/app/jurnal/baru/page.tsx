import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { AppShell } from "@/components/app-shell";
import { Skeleton } from "@/components/skeleton";
import { requirePermission } from "@/lib/core/auth";
import { MAX_ROWS } from "@/lib/accounting/journal-view";
import { localDate } from "@/lib/core/dates";
import { first } from "@/lib/core/paging";
import { prisma } from "@/lib/core/prisma";
import { pageId } from "../../pembelian/editor-data";
import { JournalForm } from "./form";

type SP = Promise<{ dari?: string | string[] }>;
const money = (v: { toFixed: (n: number) => string; isZero: () => boolean }) =>
  v.isZero() ? "" : v.toFixed(2).replace(".", ",");

/** Jurnal baru; `?dari=<id>` = Edit jurnal manual itu (dibalik lalu dicatat ulang). */
async function Isi({ searchParams }: { searchParams: SP }) {
  const { branch } = await requirePermission("jurnal.create");
  const fromId = pageId(first((await searchParams).dari) || undefined);
  const source =
    fromId === null
      ? null
      : await prisma.journal.findFirst({
          where: { id: fromId, branchId: branch.id },
          include: { lines: { orderBy: { id: "asc" } }, reversedBy: { select: { id: true } } },
        });
  if (fromId !== null) {
    await requirePermission("jurnal.delete");
    if (!source) notFound();
    if (source.refType !== "MANUAL" || source.reversedBy)
      return (
        <section className="ipos-card ipos-card-body">
          Jurnal {source.number} {source.refType !== "MANUAL" ? "dibuat dari dokumen" : "sudah dihapus atau diubah"},
          jadi tidak bisa diedit di sini.{" "}
          <Link href={`/jurnal/${source.id}`} className="ipos-link">
            Kembali ke rinciannya
          </Link>
        </section>
      );
  }
  const accounts = await prisma.account.findMany({
    where: { active: true, isGroup: false },
    select: { id: true, code: true, name: true },
    orderBy: { code: "asc" },
  });
  return (
    <JournalForm
      accounts={accounts}
      today={localDate(new Date(), branch.timezone)}
      maxRows={MAX_ROWS}
      revise={source ? { id: source.id, number: source.number } : undefined}
      initial={
        source
          ? {
              date: localDate(source.date, branch.timezone),
              note: source.note ?? "",
              isAdjustment: source.isAdjustment,
              lines: source.lines.map((l) => ({
                accountId: l.accountId,
                debit: money(l.debit),
                credit: money(l.credit),
              })),
            }
          : undefined
      }
    />
  );
}

export default function Page({ searchParams }: { searchParams: SP }) {
  return (
    <AppShell
      active="/jurnal"
      title="Jurnal Tambah / Edit"
      description="Jurnal umum untuk transaksi di luar modul lain."
    >
      <Suspense fallback={<Skeleton />}>
        <Isi searchParams={searchParams} />
      </Suspense>
    </AppShell>
  );
}
