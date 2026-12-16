import { Skeleton } from "@/components/skeleton";
import Link from "next/link";
import { Suspense } from "react";
import { ActionForm } from "@/components/action-form";
import { AppShell } from "@/components/app-shell";
import { DataTable } from "@/components/data-table";
import { AddLink } from "@/components/page-intro";
import { EditLink, RowActions } from "@/components/row-actions";
import { StatusBadge } from "@/components/status-badge";
import { Field, inputClass } from "@/components/field";
import { can, requirePermission } from "@/lib/core/auth";
import { pageInfo, readParams, type SP } from "@/lib/core/paging";
import { COMMISSION_SYSTEMS, commissionText } from "@/lib/sales/commission";
import { prisma } from "@/lib/core/prisma";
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
  const where = q ? { OR: [{ code: like(q) }, { name: like(q) }, { phone: like(q) }, { city: like(q) }] } : {};
  const total = await prisma.salesperson.count({ where });
  const info = await pageInfo(total, page);
  const rows = await prisma.salesperson.findMany({
    where,
    orderBy: [{ name: "asc" }, { id: "asc" }],
    skip: info.skip,
    take: info.take,
  });
  const editing = edit && canUpdate ? await prisma.salesperson.findUnique({ where: { id: edit } }) : null;
  if (formOnly && edit && !editing)
    return (
      <div className="ipos-card ipos-card-body">
        Data tidak ditemukan atau tidak dapat diubah.{" "}
        <Link href="/sales" className="ipos-link">
          Kembali ke daftar
        </Link>
      </div>
    );

  return (
    <div className="flex flex-col gap-4">
      {formOnly && (canCreate || editing) && (
        <section className="ipos-card ipos-card-body">
          <h2 className="ipos-section-title">{editing ? `Ubah sales ${editing.code}` : "Tambah sales"}</h2>
          <ActionForm action={submit} successHref="/sales" label={editing ? "Simpan perubahan" : "Tambah"}>
            <div key={`${editing?.id ?? "baru"}-${total}`} className="grid gap-3 md:grid-cols-3">
              <input type="hidden" name="intent" value="save" />
              <input type="hidden" name="id" value={editing?.id ?? ""} />
              <Field label="Kode">
                <input
                  name="code"
                  defaultValue={editing?.code ?? ""}
                  readOnly={!!editing}
                  maxLength={20}
                  placeholder="Kosong = otomatis"
                  className={inputClass}
                />
              </Field>
              <Field label="Nama *">
                <input name="name" defaultValue={editing?.name ?? ""} maxLength={100} className={inputClass} />
              </Field>
              <Field label="Kontak">
                <input
                  name="contactPerson"
                  defaultValue={editing?.contactPerson ?? ""}
                  maxLength={100}
                  className={inputClass}
                />
              </Field>
              <Field label="Sistem komisi">
                <select
                  name="commissionSystem"
                  defaultValue={editing?.commissionSystem ?? "NONE"}
                  className={inputClass}
                >
                  {Object.entries(COMMISSION_SYSTEMS).map(([k, label]) => (
                    <option key={k} value={k}>
                      {label}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Nilai komisi">
                <select
                  name="commissionKind"
                  defaultValue={editing?.commissionByAmount ? "nominal" : "persen"}
                  className={inputClass}
                >
                  <option value="persen">Persen</option>
                  <option value="nominal">Nominal (Rp)</option>
                </select>
              </Field>
              <Field label="Komisi persen (%)">
                <input
                  name="commissionRate"
                  type="number"
                  step="0.01"
                  min={0}
                  max={100}
                  defaultValue={editing?.commissionRate.toString() ?? "0"}
                  className={inputClass}
                />
              </Field>
              <Field label="Komisi nominal (Rp)">
                <input
                  name="commissionAmount"
                  type="number"
                  step="0.01"
                  min={0}
                  defaultValue={editing?.commissionAmount.toString() ?? "0"}
                  className={inputClass}
                />
              </Field>
              <p className="ipos-muted text-sm md:col-span-3">
                Perbarang harga jual: persen dari nilai tiap baris setelah diskon baris, atau Rp dikali jumlah barang.
                Total faktur: persen dari total akhir nota, atau Rp per nota. Per item: memakai komisi sales di satuan
                item. Tidak aktif: komisinya diketik di kasir atau faktur. Tiap sales mendapat komisinya penuh, tidak
                dibagi dengan sales lain di nota yang sama.
              </p>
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
                <textarea
                  name="address"
                  defaultValue={editing?.address ?? ""}
                  maxLength={300}
                  rows={2}
                  className={inputClass}
                />
              </Field>
              <Field label="Kota">
                <input name="city" defaultValue={editing?.city ?? ""} maxLength={60} className={inputClass} />
              </Field>
              <Field label="Provinsi">
                <input name="province" defaultValue={editing?.province ?? ""} maxLength={60} className={inputClass} />
              </Field>
              <Field label="Kode pos">
                <input
                  name="postalCode"
                  defaultValue={editing?.postalCode ?? ""}
                  maxLength={10}
                  className={inputClass}
                />
              </Field>
              <Field label="Negara">
                <input name="country" defaultValue={editing?.country ?? ""} maxLength={60} className={inputClass} />
              </Field>
              <Field label="Nama bank">
                <input name="bankName" defaultValue={editing?.bankName ?? ""} maxLength={60} className={inputClass} />
              </Field>
              <Field label="No. rekening">
                <input
                  name="bankAccountNo"
                  defaultValue={editing?.bankAccountNo ?? ""}
                  maxLength={40}
                  className={inputClass}
                />
              </Field>
              <Field label="Atas nama">
                <input
                  name="bankAccountName"
                  defaultValue={editing?.bankAccountName ?? ""}
                  maxLength={100}
                  className={inputClass}
                />
              </Field>
              <Field label="Keterangan">
                <textarea
                  name="note"
                  defaultValue={editing?.note ?? ""}
                  maxLength={300}
                  rows={2}
                  className={inputClass}
                />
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
          action={canCreate ? <AddLink href="/sales/tambah" label="Tambah Sales" /> : null}
          columns={[
            { header: "Kode", cell: (r) => r.code },
            { header: "Nama", cell: (r) => r.name },
            { header: "Telepon", cell: (r) => r.phone ?? "-" },
            { header: "Komisi", cell: (r) => commissionText(r) },
            {
              header: "Status",
              className: "ipos-status-column",
              cell: (r) => (
                <div className="ipos-status-cell">
                  <StatusBadge active={r.active} />
                  {canUpdate && (
                    <ActionForm
                      action={submit}
                      label={r.active ? "Nonaktifkan" : "Aktifkan"}
                      switchToggle
                      active={r.active}
                    >
                      <input type="hidden" name="intent" value="toggle" />
                      <input type="hidden" name="id" value={r.id} />
                    </ActionForm>
                  )}
                </div>
              ),
            },
            {
              header: "Aksi",
              className: "text-right",
              cell: (r) => (
                <RowActions>
                  {canUpdate && <EditLink href={`/sales/${r.id}/edit`} />}
                  {canDelete && (
                    <ActionForm action={submit} label="Hapus" iconOnly itemKind="Sales" itemName={r.name}>
                      <input type="hidden" name="intent" value="delete" />
                      <input type="hidden" name="id" value={r.id} />
                    </ActionForm>
                  )}
                </RowActions>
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
