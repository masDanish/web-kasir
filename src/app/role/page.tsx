import { Skeleton } from "@/components/skeleton";
import Link from "next/link";
import { Fragment, Suspense } from "react";
import { AppShell } from "@/components/app-shell";
import { ActionForm } from "@/components/action-form";
import { DataTable } from "@/components/data-table";
import { AddLink } from "@/components/page-intro";
import { EditLink, RowActions } from "@/components/row-actions";
import { requirePermission } from "@/lib/core/auth";
import { NAVIGATION } from "@/components/navigation";
import { ACTIONS, MENUS } from "@/lib/core/permissions";
import { prisma } from "@/lib/core/prisma";
import { saveRole } from "./actions";

const ACTION_LABEL: Record<string, string> = { view: "Lihat", create: "Tambah", update: "Ubah", delete: "Hapus" };
/** Hak tanpa menu sendiri. */
const EXTRA_LABEL: Record<string, string> = {
  hargajual: "Ubah harga dan diskon saat menjual",
  limitkredit: "Izinkan melewati limit kredit",
  terimatransfer: "Terima kiriman antar cabang",
  tukarpoin: "Tukar poin dengan barang",
};
/** Modul dikelompokkan seperti menu samping; namanya nama menunya. */
const MODULES = (() => {
  const left = new Set(MENUS);
  const groups = NAVIGATION.map((g) => ({
    title: g.title,
    rows: g.links.flatMap((l) => {
      const key = l.permission?.split(".")[0];
      return key && left.delete(key) ? [{ key, label: l.label }] : [];
    }),
  })).filter((g) => g.rows.length > 0);
  return [...groups, { title: "Hak khusus", rows: [...left].map((key) => ({ key, label: EXTRA_LABEL[key] ?? key })) }];
})();

export async function Isi({ formOnly = false, roleId }: { formOnly?: boolean; roleId?: string }) {
  const { user: actor } = await requirePermission("role.view");
  if (formOnly) await requirePermission(roleId ? "role.update" : "role.create");
  const roles = await prisma.role.findMany({ orderBy: { name: "asc" } });
  const editing = roleId ? roles.find((r) => r.id === Number(roleId)) : undefined;
  if (roleId && (!editing || editing.permissions.includes("*") || editing.id === actor.roleId))
    return <div className="ipos-card ipos-card-body">Role tidak ditemukan atau tidak dapat diubah.</div>;
  const accounts = formOnly
    ? await prisma.account.findMany({
        where: { isGroup: false },
        orderBy: { code: "asc" },
        select: { id: true, code: true, name: true },
      })
    : [];
  const own = actor.role.ledgerAccounts;
  const fields = (r?: (typeof roles)[number]) => (
    <div className="w-full space-y-4">
      <input type="hidden" name="id" value={r?.id ?? 0} />
      <label className="ipos-field">
        Nama role
        <input name="name" defaultValue={r?.name} placeholder="Nama role" required />
      </label>
      <div className="ipos-table-wrap">
        <table className="ipos-table">
          <thead>
            <tr>
              <th>Modul</th>
              {ACTIONS.map((a) => (
                <th key={a} className="text-center">
                  {ACTION_LABEL[a]}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {MODULES.map((g) => (
              <Fragment key={g.title}>
                <tr>
                  <th colSpan={ACTIONS.length + 1}>{g.title}</th>
                </tr>
                {g.rows.map((m) => (
                  <tr key={m.key}>
                    <td className="font-semibold">{m.label}</td>
                    {ACTIONS.map((a) => (
                      <td key={a} className="text-center">
                        <input
                          type="checkbox"
                          name="permission"
                          value={`${m.key}.${a}`}
                          aria-label={`${m.label}: ${ACTION_LABEL[a]}`}
                          defaultChecked={r?.permissions.includes(`${m.key}.${a}`)}
                        />
                      </td>
                    ))}
                  </tr>
                ))}
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>
      <fieldset className="flex flex-col gap-3">
        <legend className="ipos-section-title">Akun yang boleh dibuka di Buku Besar</legend>
        <p className="ipos-muted">
          Tanpa centang berarti semua akun. Hanya membatasi Laporan Buku Besar, bukan jurnal atau laporan lain.
        </p>
        <div className="grid max-h-64 gap-2 overflow-y-auto md:grid-cols-2">
          {accounts
            .filter((a) => own.length === 0 || own.includes(a.id))
            .map((a) => (
              <label key={a.id} className="flex items-center gap-2">
                <input
                  type="checkbox"
                  name="ledgerAccount"
                  value={a.id}
                  defaultChecked={r?.ledgerAccounts.includes(a.id)}
                />
                {a.code} {a.name}
              </label>
            ))}
        </div>
      </fieldset>
      {r && (
        <label className="ipos-check ipos-check-danger">
          <input type="checkbox" name="remove" /> Hapus role ini
        </label>
      )}
    </div>
  );
  if (formOnly)
    return (
      <section className="ipos-card ipos-card-body">
        <ActionForm action={saveRole} successHref="/role" label={editing ? "Simpan perubahan" : "Tambah role"}>
          {fields(editing)}
        </ActionForm>
        <Link href="/role" className="ipos-btn mt-4">
          Kembali ke daftar
        </Link>
      </section>
    );
  const rows = roles.filter((r) => !r.permissions.includes("*"));
  return (
    <DataTable
      basePath="/role"
      q=""
      total={rows.length}
      current={1}
      pages={1}
      rows={rows}
      searchable={false}
      printable={false}
      paginated={false}
      action={<AddLink href="/role/tambah" label="Tambah Role" />}
      columns={[
        { header: "Nama role", cell: (r) => r.name },
        { header: "Jumlah izin", cell: (r) => `${r.permissions.length} izin` },
        {
          header: "Aksi",
          className: "text-right",
          cell: (r) => (
            <RowActions>
              <EditLink href={`/role/${r.id}/edit`} label="Atur hak akses" />
            </RowActions>
          ),
        },
      ]}
    />
  );
}
export default function Page() {
  return (
    <AppShell
      active="/role"
      title="Role & Hak Akses"
      description="Tentukan izin lihat, tambah, ubah, dan hapus per modul."
    >
      <Suspense fallback={<Skeleton />}>
        <Isi />
      </Suspense>
    </AppShell>
  );
}
