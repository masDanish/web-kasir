import { Skeleton } from "@/components/skeleton";
import Link from "next/link";
import { Pencil } from "lucide-react";
import { Suspense } from "react";
import { ActionForm } from "@/components/action-form";
import { AppShell } from "@/components/app-shell";
import { DataTable } from "@/components/data-table";
import { Field, inputClass } from "@/components/field";
import { ACCOUNT_TYPES, ACCOUNT_TYPE_LABEL } from "@/lib/account-types";
import { can, requirePermission } from "@/lib/auth";
import { pageInfo, readParams, type SP } from "@/lib/paging";
import { prisma } from "@/lib/prisma";
import { submit } from "./actions";

export async function Isi({ searchParams, formOnly = false }: { searchParams: SP; formOnly?: boolean }) {
  const { user } = await requirePermission("akun.view");
  const perms = user.role.permissions;
  const canCreate = can(perms, "akun.create");
  const canUpdate = can(perms, "akun.update");
  const canDelete = can(perms, "akun.delete");

  const { q, page, edit } = readParams(await searchParams);
  if (formOnly) await requirePermission(edit ? "daftar-akun.update" : "daftar-akun.create");
  const like = (v: string) => ({ contains: v, mode: "insensitive" as const });
  const where = q ? { OR: [{ code: like(q) }, { name: like(q) }] } : {};

  const total = await prisma.account.count({ where });
  const info = pageInfo(total, page);
  const rows = await prisma.account.findMany({
    where,
    include: { parent: true },
    orderBy: [{ code: "asc" }, { id: "asc" }],
    skip: info.skip,
    take: info.take,
  });
  const editing = edit && canUpdate ? await prisma.account.findUnique({ where: { id: edit } }) : null;
  if (formOnly && edit && !editing) return <div className="ipos-card ipos-card-body">Data tidak ditemukan atau tidak dapat diubah. <Link href="/daftar-akun" className="text-blue-700 underline">Kembali ke daftar</Link></div>;
  const parents = await prisma.account.findMany({
    where: {
      isGroup: true,
      id: { not: editing?.id ?? 0 },
      OR: [{ active: true }, { id: editing?.parentId ?? 0 }],
    },
    orderBy: { code: "asc" },
    take: 500,
  });

  return (
    <div className="flex flex-col gap-4">
      {formOnly && (canCreate || editing) && (
        <section className="ipos-card ipos-card-body">
          <h2 className="mb-2 font-bold">{editing ? `Ubah akun ${editing.code}` : "Tambah akun"}</h2>
          <ActionForm action={submit} successHref="/daftar-akun" label={editing ? "Simpan perubahan" : "Tambah"}>
            <div key={`${editing?.id ?? "baru"}-${total}`} className="grid gap-3 md:grid-cols-3">
              <input type="hidden" name="intent" value="save" />
              <input type="hidden" name="id" value={editing?.id ?? ""} />
              <Field label="Kode *">
                <input name="code" defaultValue={editing?.code ?? ""} readOnly={!!editing}
                  maxLength={20} className={inputClass} />
              </Field>
              <Field label="Nama *">
                <input name="name" defaultValue={editing?.name ?? ""} maxLength={100} className={inputClass} />
              </Field>
              <Field label="Tipe *">
                <select name="type" defaultValue={editing?.type ?? "ASSET"} className={inputClass}>
                  {ACCOUNT_TYPES.map((t) => (
                    <option key={t} value={t}>{ACCOUNT_TYPE_LABEL[t]}</option>
                  ))}
                </select>
              </Field>
              <Field label="Induk (kosong = akun teratas)">
                <select name="parentId" defaultValue={editing?.parentId ?? ""} className={inputClass}>
                  <option value="">(Akun teratas)</option>
                  {parents.map((p) => (
                    <option key={p.id} value={p.id}>{p.code} {p.name}</option>
                  ))}
                </select>
              </Field>
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" name="isGroup" defaultChecked={editing?.isGroup ?? false} />
                Akun induk (punya anak, tidak dijurnal langsung)
              </label>
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" name="isCashBank" defaultChecked={editing?.isCashBank ?? false} />
                Akun kas / bank
              </label>
            </div>
          </ActionForm>
        </section>
      )}

      {!formOnly && (
      <DataTable
        basePath="/daftar-akun"
        q={q}
        total={total}
        current={info.current}
        pages={info.pages}
        rows={rows}
        toolbar={canCreate ? <Link href="/daftar-akun/tambah" className="ipos-btn ipos-btn-primary">+ Tambah data</Link> : null}
        columns={[
          { header: "Kode", cell: (r) => r.code },
          { header: "Nama", cell: (r) => r.name },
          { header: "Tipe", cell: (r) => ACCOUNT_TYPE_LABEL[r.type] },
          { header: "Induk", cell: (r) => (r.parent ? `${r.parent.code} ${r.parent.name}` : "-") },
          { header: "Jenis", cell: (r) => (r.isGroup ? "Induk" : "Detail") },
          { header: "Kas/Bank", cell: (r) => (r.isCashBank ? "Ya" : "-") },
          {
            header: "Status",
            className: "ipos-status-column",
            cell: (r) => (
              <div className="ipos-status-cell ipos-status-inline">
                <span className={`inline-flex items-center rounded-full px-2.5 py-1 text-xs font-semibold ${r.active ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-600"}`}>
                  {r.active ? "Aktif" : "Nonaktif"}
                </span>
                {canUpdate && (
                  <ActionForm action={submit} label={r.active ? "Nonaktifkan" : "Aktifkan"} switchToggle active={r.active}>
                    <input type="hidden" name="intent" value="toggle" />
                    <input type="hidden" name="id" value={r.id} />
                  </ActionForm>
                )}
              </div>
            ),
          },
          {
            header: "Aksi",
            cell: (r) => (
              <div className="flex flex-wrap items-center gap-3">
                {canUpdate && <Link href={`/daftar-akun/${r.id}/edit`} className="ipos-icon-btn ipos-table-action-button" aria-label="Ubah" title="Ubah"><Pencil size={16}/></Link>}
                {canDelete && (
                  <ActionForm action={submit} label="Hapus" iconOnly>
                    <input type="hidden" name="intent" value="delete" />
                    <input type="hidden" name="id" value={r.id} />
                  </ActionForm>
                )}
              </div>
            ),
          },
        ]}
      />
      )}
    </div>
  );
}

export default function Page({ searchParams }: { searchParams: SP }) {
  return (
    <AppShell active="/daftar-akun" title="Daftar Akun Perkiraan" description="Akun bertingkat untuk pencatatan keuangan.">
      <Suspense fallback={<Skeleton />}>
        <Isi searchParams={searchParams} />
      </Suspense>
    </AppShell>
  );
}
