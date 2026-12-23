import { Suspense } from "react";
import { AppShell } from "@/components/app-shell";
import { TableCard } from "@/components/data-table";
import { PageIntro } from "@/components/page-intro";
import { Skeleton } from "@/components/skeleton";
import { ActionForm } from "@/components/action-form";
import { EditLink, RowActions } from "@/components/row-actions";
import { resetLastNo } from "./actions";
import { requirePermission } from "@/lib/core/auth";
import { AUTO_CODES, AUTO_KINDS, codeOf, readAutoFormats } from "@/lib/core/auto-code";
import { defaultFormat, lastNumbers, sampleNumber, TYPES } from "@/lib/core/numbering";
import { prisma } from "@/lib/core/prisma";

const RESET_LABEL: Record<string, string> = { MONTHLY: "Bulanan", YEARLY: "Tahunan" };

async function Isi() {
  const { branch, user } = await requirePermission("nomor.view");
  const saved = await prisma.numberFormat.findMany({ where: { branchId: branch.id } });
  const canUpdate = user.role.permissions.includes("*") || user.role.permissions.includes("nomor.update");
  const auto = await readAutoFormats(prisma);
  const formats = TYPES.map(([code, label], i) => ({
    id: i + 1,
    code,
    label,
    f: saved.find((s) => s.code === code) ?? defaultFormat(code),
  }));
  const last = await lastNumbers(
    prisma,
    branch,
    formats.map((r) => ({ code: r.code, reset: r.f.reset })),
  );
  const rows = formats.map((r) => ({ ...r, lastNo: last.get(r.code)! }));

  return (
    <div className="flex flex-col gap-5">
      <PageIntro
        title="Format nomor transaksi"
        note={
          <>
            Berlaku untuk cabang <strong>{branch.name}</strong>.
          </>
        }
      />
      <TableCard
        rows={rows}
        columns={[
          { header: "Jenis transaksi", cell: (r) => r.label },
          { header: "Format", cell: (r) => <span className="font-mono">{r.f.pattern}</span> },
          { header: "Digit", className: "num", cell: (r) => r.f.digits },
          { header: "Diulang", cell: (r) => RESET_LABEL[r.f.reset] ?? "Tidak diulang" },
          { header: "No terakhir", className: "num", cell: (r) => r.lastNo },
          { header: "Contoh berikutnya", cell: (r) => sampleNumber(r.f, branch, r.lastNo + 1) },
          ...(canUpdate
            ? [
                {
                  header: "Aksi",
                  className: "text-right",
                  cell: (r: (typeof rows)[number]) => (
                    <RowActions>
                      <EditLink href={`/nomor/edit?jenis=${r.code}`} label={`Ubah nomor ${r.label}`} />
                      <ActionForm action={resetLastNo} label="Reset No">
                        <input type="hidden" name="code" value={r.code} />
                      </ActionForm>
                    </RowActions>
                  ),
                },
              ]
            : []),
        ]}
      />
      <TableCard
        title="Kode master otomatis"
        note="Dipakai bila kode dikosongkan saat menambah data. Berlaku untuk semua cabang."
        rows={AUTO_KINDS.map((k, i) => ({ id: i + 1, kind: k, label: AUTO_CODES[k].label, f: auto[k] }))}
        columns={[
          { header: "Data", cell: (r) => r.label },
          { header: "Pola kode", cell: (r) => <span className="font-mono">{r.f.pattern}</span> },
          { header: "Jumlah digit", className: "num", cell: (r) => r.f.digits },
          { header: "No terakhir", className: "num", cell: (r) => r.f.lastNo },
          { header: "Kode berikutnya", cell: (r) => codeOf(r.f, r.f.lastNo + 1) },
          ...(canUpdate
            ? [
                {
                  header: "Aksi",
                  className: "text-right",
                  cell: (r: { kind: string; label: string }) => (
                    <RowActions>
                      <EditLink href={`/nomor/edit?jenis=${r.kind}`} label={`Ubah kode ${r.label}`} />
                    </RowActions>
                  ),
                },
              ]
            : []),
        ]}
      />
    </div>
  );
}

export default function Page() {
  return (
    <AppShell
      active="/nomor"
      title="Nomor Transaksi"
      description="Format, digit, dan nomor terakhir tiap jenis transaksi di cabang aktif."
    >
      <Suspense fallback={<Skeleton />}>
        <Isi />
      </Suspense>
    </AppShell>
  );
}
