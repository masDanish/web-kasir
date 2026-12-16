import { Suspense } from "react";
import { AppShell } from "@/components/app-shell";
import { TableCard } from "@/components/data-table";
import { PageIntro } from "@/components/page-intro";
import { Skeleton } from "@/components/skeleton";
import Link from "next/link";
import { Pencil } from "lucide-react";
import { requirePermission } from "@/lib/core/auth";
import { AUTO_CODES, AUTO_KINDS, codeOf, readAutoFormats } from "@/lib/core/auto-code";
import { defaultFormat, TYPES } from "@/lib/core/numbering";
import { prisma } from "@/lib/core/prisma";

const RESET_LABEL: Record<string, string> = { MONTHLY: "Bulanan", YEARLY: "Tahunan" };

async function Isi() {
  const { branch, user } = await requirePermission("nomor.view");
  const saved = await prisma.numberFormat.findMany({ where: { branchId: branch.id } });
  const canUpdate = user.role.permissions.includes("*") || user.role.permissions.includes("nomor.update");
  const auto = await readAutoFormats(prisma);
  const rows = TYPES.map(([code, label], i) => ({
    id: i + 1,
    label,
    f: saved.find((s) => s.code === code) ?? defaultFormat(code),
  }));

  return (
    <div className="flex flex-col gap-5">
      <PageIntro
        title="Format nomor transaksi"
        note={
          <>
            Berlaku untuk cabang <strong>{branch.name}</strong>.
          </>
        }
        action={
          canUpdate ? (
            <Link href="/nomor/edit" className="ipos-btn ipos-btn-primary">
              <Pencil size={15} /> Ubah format
            </Link>
          ) : null
        }
      />
      <TableCard
        rows={rows}
        columns={[
          { header: "Jenis transaksi", cell: (r) => r.label },
          { header: "Pola nomor", cell: (r) => <span className="font-mono">{r.f.pattern}</span> },
          { header: "Jumlah digit", className: "num", cell: (r) => r.f.digits },
          { header: "Reset nomor", cell: (r) => RESET_LABEL[r.f.reset] ?? "Tidak diulang" },
        ]}
      />
      <TableCard
        title="Kode master otomatis"
        note="Dipakai bila kode dikosongkan saat menambah data. Berlaku untuk semua cabang."
        rows={AUTO_KINDS.map((k, i) => ({ id: i + 1, label: AUTO_CODES[k].label, f: auto[k] }))}
        columns={[
          { header: "Data", cell: (r) => r.label },
          { header: "Pola kode", cell: (r) => <span className="font-mono">{r.f.pattern}</span> },
          { header: "Jumlah digit", className: "num", cell: (r) => r.f.digits },
          { header: "Kode berikutnya", cell: (r) => codeOf(r.f, r.f.lastNo + 1) },
        ]}
      />
    </div>
  );
}

export default function Page() {
  return (
    <AppShell active="/nomor" title="Nomor Transaksi" description="Atur format penomoran dokumen untuk cabang aktif.">
      <Suspense fallback={<Skeleton />}>
        <Isi />
      </Suspense>
    </AppShell>
  );
}
