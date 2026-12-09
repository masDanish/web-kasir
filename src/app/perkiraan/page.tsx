import { Suspense } from "react";
import { ActionForm } from "@/components/action-form";
import { AppShell } from "@/components/app-shell";
import { ACCOUNT_KEYS } from "@/lib/account-keys";
import { can, requirePermission } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { save } from "./actions";

async function Isi() {
  const { user, branch } = await requirePermission("perkiraan.view");
  const canUpdate = can(user.role.permissions, "perkiraan.update");

  const [mappings, accounts] = await Promise.all([
    prisma.accountMapping.findMany({ where: { branchId: branch.id }, include: { account: true } }),
    prisma.account.findMany({
      where: { isGroup: false, active: true },
      orderBy: { code: "asc" },
      take: 1000,
    }),
  ]);
  const current = new Map(mappings.map((m) => [m.key, m.account]));
  const groups = [...new Set(ACCOUNT_KEYS.map((k) => k.group))];
  const filled = ACCOUNT_KEYS.filter((k) => current.has(k.key)).length;

  const body = (
    <div className="flex flex-col gap-4">
      <datalist id="daftar-akun-detail">
        {accounts.map((a) => (
          <option key={a.id} value={a.code} label={a.name} />
        ))}
      </datalist>
      {groups.map((g) => (
        <section key={g} className="ipos-card ipos-card-body">
          <h2 className="mb-2 font-bold">{g}</h2>
          <table className="w-full border-collapse text-left">
            <tbody>
              {ACCOUNT_KEYS.filter((k) => k.group === g).map((k) => {
                const acc = current.get(k.key);
                return (
                  <tr key={k.key} className="border-b">
                    <td className="p-2">{k.label}</td>
                    <td className="p-2 font-mono text-xs">{k.key}</td>
                    <td className="p-2">
                      <input
                        name={`k_${k.key}`}
                        list="daftar-akun-detail"
                        defaultValue={acc?.code ?? ""}
                        readOnly={!canUpdate}
                        aria-label={`${g} ${k.label}`}
                        placeholder="Kode akun"
                        className="w-40 rounded border p-1"
                      />
                    </td>
                    <td className="p-2">{acc ? acc.name : <span className="opacity-60">belum diatur</span>}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </section>
      ))}
    </div>
  );

  return (
    <div className="flex flex-col gap-3">
      <p>
        Cabang: {branch.name}. Terisi {filled} dari {ACCOUNT_KEYS.length} baris.
      </p>
      {canUpdate ? (
        <ActionForm action={save} label="Simpan pengaturan">
          <div key={mappings.map((m) => `${m.key}:${m.accountId}`).join("|")}>{body}</div>
        </ActionForm>
      ) : (
        body
      )}
    </div>
  );
}

export default function Page() {
  return (
    <AppShell active="/perkiraan" title="Setting Perkiraan" description="Akun yang dipakai transaksi, diatur per cabang.">
      <Suspense fallback={<div className="ipos-card ipos-card-body">Memuat...</div>}>
        <Isi />
      </Suspense>
    </AppShell>
  );
}