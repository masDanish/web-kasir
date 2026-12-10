import { Skeleton } from "@/components/skeleton";
import Link from "next/link";
import { Pencil } from "lucide-react";
import { Suspense } from "react";
import { ActionForm } from "@/components/action-form";
import { AppShell } from "@/components/app-shell";
import { DataTable } from "@/components/data-table";
import { Field, inputClass } from "@/components/field";
import { can, requirePermission } from "@/lib/auth";
import { pageInfo, readParams, type SP } from "@/lib/paging";
import { prisma } from "@/lib/prisma";
import { submit } from "./actions";

export async function Isi({ searchParams, formOnly = false }: { searchParams: SP; formOnly?: boolean }) {
  const { user } = await requirePermission("grup.view");
  const perms = user.role.permissions;
  const canCreate = can(perms, "grup.create");
  const canUpdate = can(perms, "grup.update");
  const canDelete = can(perms, "grup.delete");

  const { q, page, edit } = readParams(await searchParams);
  if (formOnly) await requirePermission(edit ? "grup.update" : "grup.create");
  const where = q ? { name: { contains: q, mode: "insensitive" as const } } : {};
  const total = await prisma.customerGroup.count({ where });
  const info = pageInfo(total, page);
  const rows = await prisma.customerGroup.findMany({
    where,
    include: { _count: { select: { customers: true } } },
    orderBy: [{ name: "asc" }, { id: "asc" }],
    skip: info.skip,
    take: info.take,
  });
  const editing = edit && canUpdate ? await prisma.customerGroup.findUnique({ where: { id: edit } }) : null;
  if (formOnly && edit && !editing) return <div className="ipos-card ipos-card-body">Data tidak ditemukan atau tidak dapat diubah. <Link href="/grup" className="text-blue-700 underline">Kembali ke daftar</Link></div>;

  return (
    <div className="flex flex-col gap-4">
      {formOnly && (canCreate || editing) && (
        <section className="ipos-card ipos-card-body">
          <h2 className="mb-2 font-bold">{editing ? "Ubah grup pelanggan" : "Tambah grup pelanggan"}</h2>
          <ActionForm action={submit} successHref="/grup" label={editing ? "Simpan perubahan" : "Tambah"}>
            <div key={`${editing?.id ?? "baru"}-${total}`} className="flex flex-wrap gap-3">
              <input type="hidden" name="intent" value="save" />
              <input type="hidden" name="id" value={editing?.id ?? ""} />
              <Field label="Nama *">
                <input name="name" defaultValue={editing?.name ?? ""} maxLength={60} className={inputClass} />
              </Field>
              <Field label="Level harga">
                <input name="priceLevel" type="number" min={1} max={10}
                  defaultValue={editing?.priceLevel ?? 1} className={`${inputClass} w-28`} />
              </Field>
              <Field label="Diskon (contoh 10+5+2)">
                <input name="discount" defaultValue={editing?.discount ?? ""} maxLength={40} className={inputClass} />
              </Field>
            </div>
          </ActionForm>
        </section>
      )}

      {!formOnly && (
      <DataTable
        basePath="/grup"
        q={q}
        total={total}
        current={info.current}
        pages={info.pages}
        rows={rows}
        toolbar={canCreate ? <Link href="/grup/tambah" className="ipos-btn ipos-btn-primary">+ Tambah data</Link> : null}
        columns={[
          { header: "Nama", cell: (r) => r.name },
          { header: "Level harga", cell: (r) => r.priceLevel },
          { header: "Diskon", cell: (r) => r.discount ?? "-" },
          { header: "Pelanggan", cell: (r) => r._count.customers },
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
                {canUpdate && <Link href={`/grup/${r.id}/edit`} className="ipos-icon-btn ipos-table-action-button" aria-label="Ubah" title="Ubah"><Pencil size={16}/></Link>}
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
    <AppShell active="/grup" title="Grup Pelanggan" description="Pengelompokan pelanggan dengan level harga dan diskon.">
      <Suspense fallback={<Skeleton />}>
        <Isi searchParams={searchParams} />
      </Suspense>
    </AppShell>
  );
}
