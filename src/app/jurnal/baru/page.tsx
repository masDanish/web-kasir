import { Suspense } from "react";
import { AppShell } from "@/components/app-shell";
import { Skeleton } from "@/components/skeleton";
import { requirePermission } from "@/lib/auth";
import { MAX_ROWS } from "@/lib/journal-view";
import { localDate } from "@/lib/opening";
import { prisma } from "@/lib/prisma";
import { JournalForm } from "./form";

async function Isi() {
  const { branch } = await requirePermission("jurnal.create");
  const accounts = await prisma.account.findMany({ where: { active: true, isGroup: false }, select: { id: true, code: true, name: true }, orderBy: { code: "asc" } });
  return <JournalForm accounts={accounts} today={localDate(new Date(), branch.timezone)} maxRows={MAX_ROWS} />;
}

export default function Page() {
  return (
    <AppShell active="/jurnal" title="Jurnal Manual Baru" description="Jurnal umum untuk transaksi di luar modul lain.">
      <Suspense fallback={<Skeleton />}><Isi /></Suspense>
    </AppShell>
  );
}
