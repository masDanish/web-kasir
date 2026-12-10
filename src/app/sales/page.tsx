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
  const { user } = await requirePermission("sales.view");
  const perms = user.role.permissions;
  const canCreate = can(perms, "sales.create");
  const canUpdate = can(perms, "sales.update");
  const canDelete = can(perms, "sales.delete");

  const { q, page, edit } = readParams(await searchParams);
  if (formOnly) await requirePermission(edit ? "sales.update" : "sales.create");
  const like = (v: string) => ({ contains: v, mode: "insensitive" as const });
  const where = q
    ? { OR: [{ code: like(q) }, { name: like(q) }, { phone: like(q) }, { city: like(q) }] }
    : {};
  const total = await prisma.salesperson.count({ where });
  const info = pageInfo(total, page);
  const rows = await prisma.salesperson.findMany({
    where,
    orderBy: [{ name: "asc" }, { id: "asc" }],
    skip: info.skip,
    take: info.take,
  });
  const editing = edit && canUpdate ? await prisma.salesperson.findUnique({ where: { id: edit } }) : null;
  if (formOnly && edit && !editing) return <div className="ipos-card ipos-card-body">Data tidak ditemukan atau tidak dapat diubah. <Link href="/sales" className="text-blue-700 underline">Kembali ke daftar</Link></div>;

  return (
    <div className="flex flex-col gap-4">
      {formOnly && (canCreate || editing) && (
        <section className="ipos-card ipos-card-body">
          <h2 className="mb-2 font-bold">{editing ? `Ubah sales ${editing.code}` : "Tambah sales"}</h2>
          <ActionForm action={submit} successHref="/sales" label={editing ? "Simpan perubahan" : "Tambah"}>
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
              <Field label="Kontak">
                <input name="contactPerson" defaultValue={editing?.contactPerson ?? ""} maxLength={100} className={inputClass} />
              </Field>
              <Field label="Komisi (%)">
                <input name="commissionRate" type="number" step="0.01" min={0} max={100}
                  defaultValue={editing?.commissionRate.toString() ?? "0"} className={inputClass} />
              </Field>
              <Field label="Komisi nominal (Rp)">
                <input name="commissionAmount" type="number" step="0.01" min={0}
                  defaultValue={editing?.commissionAmount.toString() ?? "0"} className={inputClass} />
              </Field>
              <Field label="Telepon">
                <input name="phone" defaultValue={editing?.phone ?? ""} maxLength={30} className={inputClass} />
              </Field>
              <Field label="Email">
                <input name="email" defaultValue={editing?.email ?? ""} maxLength={100} className={inputClass} />
              </Field>
              <Field label="Fax">
                <input name="fax" defaultValue={editing?.fax ?? ""} maxLength={30} className={inputClass} />
              </Field>
              <Field label="Alamat">
                <textarea name="address" defaultValue={editing?.address ?? ""} maxLength={300} rows={2} className={inputClass} />
              </Field>
              <Field label="Kota">
                <input name="city" defaultValue={editing?.city ?? ""} maxLength={60} className={inputClass} />
              </Field>
              <Field label="Provinsi">
                <input name="province" defaultValue={editing?.province ?? ""} maxLength={60} className={inputClass} />
              </Field>
              <Field label="Kode pos">
                <input name="postalCode" defaultValue={editing?.postalCode ?? ""} maxLength={10} className={inputClass} />
              </Field>
              <Field label="Negara">
                <input name="country" defaultValue={editing?.country ?? ""} maxLength={60} className={inputClass} />
              </Field>
              <Field label="Nama bank">
                <input name="bankName" defaultValue={editing?.bankName ?? ""} maxLength={60} className={inputClass} />
              </Field>
              <Field label="No. rekening">
                <input name="bankAccountNo" defaultValue={editing?.bankAccountNo ?? ""} maxLength={40} className={inputClass} />
              </Field>
              <Field label="Atas nama">
                <input name="bankAccountName" defaultValue={editing?.bankAccountName ?? ""} maxLength={100} className={inputClass} />
              </Field>
              <Field label="Keterangan">
                <textarea name="note" defaultValue={editing?.note ?? ""} maxLength={300} rows={2} className={inputClass} />
              </Field>
            </div>
          </ActionForm>
        </section>
      )}

      {!formOnly && (
      <DataTable
        basePath="/sales"
        q={q}
        total={total}
        current={info.current}
        pages={info.pages}
        rows={rows}
        toolbar={canCreate ? <Link href="/sales/tambah" className="ipos-btn ipos-btn-primary">+ Tambah data</Link> : null}
        columns={[
          { header: "Kode", cell: (r) => r.code },
          { header: "Nama", cell: (r) => r.name },
          { header: "Telepon", cell: (r) => r.phone ?? "-" },
          { header: "Komisi", cell: (r) => `${r.commissionRate.toFixed(2)}% / Rp ${r.commissionAmount.toFixed(2)}` },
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
                {canUpdate && <Link href={`/sales/${r.id}/edit`} className="ipos-icon-btn ipos-table-action-button" aria-label="Ubah" title="Ubah"><Pencil size={16}/></Link>}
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
    <AppShell active="/sales" title="Sales" description="Daftar tenaga penjual dan komisinya.">
      <Suspense fallback={<Skeleton />}>
        <Isi searchParams={searchParams} />
      </Suspense>
    </AppShell>
  );
}
