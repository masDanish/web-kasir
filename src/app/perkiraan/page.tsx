import Link from "next/link";
import { Pencil } from "lucide-react";
import { Suspense } from "react";
import { ActionForm } from "@/components/action-form";
import { AppShell } from "@/components/app-shell";
import { TableCard } from "@/components/data-table";
import { PageIntro } from "@/components/page-intro";
import { Skeleton } from "@/components/skeleton";
import { requirePermission } from "@/lib/core/auth";
import { ACCOUNT_KEYS } from "@/lib/accounting/account-keys";
import { prisma } from "@/lib/core/prisma";
import { save } from "./actions";

export async function Isi({ formOnly = false }: { formOnly?: boolean }) {
  const { user, branch } = await requirePermission("perkiraan.view");
  const canUpdate = user.role.permissions.includes("*") || user.role.permissions.includes("perkiraan.update");
  if (formOnly) await requirePermission("perkiraan.update");
  const [mappings, accounts] = await Promise.all([
    prisma.accountMapping.findMany({ where: { branchId: branch.id }, include: { account: true } }),
    prisma.account.findMany({ where: { isGroup: false, active: true }, orderBy: { code: "asc" }, take: 1000 }),
  ]);
  const current = new Map(mappings.map((m) => [m.key, m.account]));
  const groups = [...new Set(ACCOUNT_KEYS.map((k) => k.group))];
  const filled = ACCOUNT_KEYS.filter((k) => current.has(k.key)).length;
  const summary = (
    <>
      Cabang <strong>{branch.name}</strong>. Terisi {filled} dari {ACCOUNT_KEYS.length} pengaturan.
    </>
  );

  const tables = (editable: boolean) => (
    <div className="flex flex-col gap-5">
      <datalist id="daftar-akun-detail">
        {accounts.map((a) => (
          <option key={a.id} value={a.code} label={a.name} />
        ))}
      </datalist>
      {groups.map((g) => (
        <TableCard
          key={g}
          title={g}
          rows={ACCOUNT_KEYS.filter((k) => k.group === g).map((k, i) => ({ ...k, id: i + 1 }))}
          columns={[
            { header: "Pengaturan", cell: (k) => k.label },
            { header: "Kode", cell: (k) => <span className="font-mono text-xs">{k.key}</span> },
            {
              header: "Akun terpilih",
              cell: (k) => {
                const acc = current.get(k.key);
                if (editable) {
                  return (
                    <input
                      name={`k_${k.key}`}
                      list="daftar-akun-detail"
                      defaultValue={acc?.code ?? ""}
                      aria-label={`${g} ${k.label}`}
                      placeholder="Cari kode akun"
                      className="ipos-input max-w-xs"
                    />
                  );
                }
                return acc ? (
                  <span>
                    <strong>{acc.code}</strong> · {acc.name}
                  </span>
                ) : (
                  <span className="ipos-muted">Belum diatur</span>
                );
              },
            },
          ]}
        />
      ))}
    </div>
  );

  if (formOnly) {
    return (
      <div className="flex flex-col gap-5">
        <PageIntro
          title="Ubah pengaturan perkiraan"
          note={summary}
          action={
            <Link href="/perkiraan" className="ipos-btn">
              Kembali ke daftar
            </Link>
          }
        />
        <ActionForm action={save} successHref="/perkiraan" label="Simpan seluruh pengaturan">
          <div key={mappings.map((m) => `${m.key}:${m.accountId}`).join("|")}>{tables(true)}</div>
        </ActionForm>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-5">
      <PageIntro
        title="Pengaturan akun transaksi"
        note={summary}
        action={
          canUpdate ? (
            <Link href="/perkiraan/edit" className="ipos-btn ipos-btn-primary">
              <Pencil size={15} /> Ubah pengaturan
            </Link>
          ) : null
        }
      />
      {tables(false)}
    </div>
  );
}

export default function Page() {
  return (
    <AppShell
      active="/perkiraan"
      title="Setting Perkiraan"
      description="Akun yang dipakai transaksi, diatur per cabang."
    >
      <Suspense fallback={<Skeleton />}>
        <Isi />
      </Suspense>
    </AppShell>
  );
}
