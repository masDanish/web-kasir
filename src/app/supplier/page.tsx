import { Skeleton } from "@/components/skeleton";
import Link from "next/link";
import { Suspense } from "react";
import { Wallet } from "lucide-react";
import { ActionForm } from "@/components/action-form";
import { AppShell } from "@/components/app-shell";
import { DataTable } from "@/components/data-table";
import { AddLink } from "@/components/page-intro";
import { EditLink, IconLink, RowActions } from "@/components/row-actions";
import { Field, inputClass } from "@/components/field";
import { StatusBadge } from "@/components/status-badge";
import { can, requirePermission } from "@/lib/core/auth";
import { pageInfo, readParams, type SP } from "@/lib/core/paging";
import { prisma } from "@/lib/core/prisma";
import { submit } from "./actions";

const input = inputClass;

export async function Isi({ searchParams, formOnly = false }: { searchParams: SP; formOnly?: boolean }) {
  const { user } = await requirePermission("supplier.view");
  const perms = user.role.permissions;
  const canCreate = can(perms, "supplier.create");
  const canUpdate = can(perms, "supplier.update");
  const canDelete = can(perms, "supplier.delete");
  const canOpening = can(perms, "saldohutang.create");

  const { q, page, edit } = readParams(await searchParams);
  if (formOnly) await requirePermission(edit ? "supplier.update" : "supplier.create");
  const like = (v: string) => ({ contains: v, mode: "insensitive" as const });
  const where = q
    ? { OR: [{ code: like(q) }, { name: like(q) }, { phone: like(q) }, { city: like(q) }, { contactPerson: like(q) }] }
    : {};

  const total = await prisma.supplier.count({ where });
  const info = await pageInfo(total, page);
  const rows = await prisma.supplier.findMany({
    where,
    orderBy: [{ name: "asc" }, { id: "asc" }],
    skip: info.skip,
    take: info.take,
  });
  const editing = edit && canUpdate ? await prisma.supplier.findUnique({ where: { id: edit } }) : null;
  if (formOnly && edit && !editing)
    return (
      <div className="ipos-card ipos-card-body">
        Data tidak ditemukan atau tidak dapat diubah.{" "}
        <Link href="/supplier" className="ipos-link">
          Kembali ke daftar
        </Link>
      </div>
    );

  return (
    <div className="flex flex-col gap-4">
      {formOnly && (canCreate || editing) && (
        <ActionForm
          action={submit}
          successHref="/supplier"
          label={editing ? "Simpan perubahan" : "Simpan supplier"}
          sticky
          cancelHref="/supplier"
        >
          <div key={`${editing?.id ?? "baru"}-${total}`} className="ipos-form-sections">
            <input type="hidden" name="intent" value="save" />
            <input type="hidden" name="id" value={editing?.id ?? ""} />
            <section className="ipos-card ipos-section">
              <div className="ipos-card-title">Umum</div>
              <div className="ipos-card-body">
                {editing ? <p className="ipos-section-note">Mengubah supplier {editing.code}.</p> : null}
                <div className="grid gap-3 md:grid-cols-3">
                  <Field label="Kode">
                    <input
                      name="code"
                      defaultValue={editing?.code ?? ""}
                      readOnly={!!editing}
                      maxLength={20}
                      placeholder="Kosong = otomatis"
                      className={input}
                    />
                  </Field>
                  <Field label="Nama *">
                    <input name="name" defaultValue={editing?.name ?? ""} maxLength={100} className={input} />
                  </Field>
                  <Field label="Kontak">
                    <input
                      name="contactPerson"
                      defaultValue={editing?.contactPerson ?? ""}
                      maxLength={100}
                      className={input}
                    />
                  </Field>
                </div>
              </div>
            </section>
            <section className="ipos-card ipos-section">
              <div className="ipos-card-title">Kontak dan alamat</div>
              <div className="ipos-card-body">
                <div className="grid gap-3 md:grid-cols-3">
                  <Field label="Telepon">
                    <input name="phone" defaultValue={editing?.phone ?? ""} maxLength={30} className={input} />
                  </Field>
                  <Field label="Email">
                    <input name="email" defaultValue={editing?.email ?? ""} maxLength={100} className={input} />
                  </Field>
                  <Field label="Fax">
                    <input name="fax" defaultValue={editing?.fax ?? ""} maxLength={30} className={input} />
                  </Field>
                  <Field label="Alamat">
                    <textarea
                      name="address"
                      defaultValue={editing?.address ?? ""}
                      maxLength={300}
                      rows={2}
                      className={input}
                    />
                  </Field>
                  <Field label="Kota">
                    <input name="city" defaultValue={editing?.city ?? ""} maxLength={60} className={input} />
                  </Field>
                  <Field label="Provinsi">
                    <input name="province" defaultValue={editing?.province ?? ""} maxLength={60} className={input} />
                  </Field>
                  <Field label="Kode pos">
                    <input
                      name="postalCode"
                      defaultValue={editing?.postalCode ?? ""}
                      maxLength={10}
                      className={input}
                    />
                  </Field>
                  <Field label="Negara">
                    <input name="country" defaultValue={editing?.country ?? ""} maxLength={60} className={input} />
                  </Field>
                </div>
              </div>
            </section>
            <section className="ipos-card ipos-section">
              <div className="ipos-card-title">Pajak dan kredit</div>
              <div className="ipos-card-body">
                <div className="grid gap-3 md:grid-cols-3">
                  <Field label="NPWP">
                    <input name="taxNumber" defaultValue={editing?.taxNumber ?? ""} maxLength={30} className={input} />
                  </Field>
                  <Field label="Jatuh tempo (hari, 0 = ikut Pengaturan Umum)">
                    <input
                      name="creditDays"
                      type="number"
                      min={0}
                      max={3650}
                      defaultValue={editing?.creditDays ?? 0}
                      className={input}
                    />
                  </Field>
                </div>
              </div>
            </section>
            <section className="ipos-card ipos-section">
              <div className="ipos-card-title">Rekening bank</div>
              <div className="ipos-card-body">
                <div className="grid gap-3 md:grid-cols-3">
                  <Field label="Nama bank">
                    <input name="bankName" defaultValue={editing?.bankName ?? ""} maxLength={60} className={input} />
                  </Field>
                  <Field label="No. rekening">
                    <input
                      name="bankAccountNo"
                      defaultValue={editing?.bankAccountNo ?? ""}
                      maxLength={40}
                      className={input}
                    />
                  </Field>
                  <Field label="Atas nama">
                    <input
                      name="bankAccountName"
                      defaultValue={editing?.bankAccountName ?? ""}
                      maxLength={100}
                      className={input}
                    />
                  </Field>
                </div>
              </div>
            </section>
            <section className="ipos-card ipos-section">
              <div className="ipos-card-title">Catatan</div>
              <div className="ipos-card-body">
                <div className="grid gap-3 md:grid-cols-3">
                  <Field label="Keterangan">
                    <textarea
                      name="note"
                      defaultValue={editing?.note ?? ""}
                      maxLength={300}
                      rows={2}
                      className={input}
                    />
                  </Field>
                </div>
              </div>
            </section>
          </div>
        </ActionForm>
      )}

      {!formOnly && (
        <DataTable
          basePath="/supplier"
          excel
          q={q}
          total={total}
          current={info.current}
          pages={info.pages}
          rows={rows}
          action={canCreate ? <AddLink href="/supplier/tambah" label="Tambah Supplier" /> : null}
          columns={[
            { header: "Kode", cell: (r) => r.code },
            { header: "Nama", cell: (r) => r.name },
            { header: "Telepon", cell: (r) => r.phone ?? "-" },
            { header: "Kota", cell: (r) => r.city ?? "-" },
            { header: "Termin", cell: (r) => `${r.creditDays} hari` },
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
                  {canOpening && r.active && (
                    <IconLink href={`/saldo-awal/hutang/baru?pihak=${r.id}`} label="Isi saldo awal hutang">
                      <Wallet size={14} />
                    </IconLink>
                  )}
                  {canUpdate && <EditLink href={`/supplier/${r.id}/edit`} />}
                  {canDelete && (
                    <ActionForm action={submit} label="Hapus" iconOnly itemKind="Supplier" itemName={r.name}>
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
    <AppShell active="/supplier" title="Supplier" description="Daftar pemasok barang.">
      <Suspense fallback={<Skeleton />}>
        <Isi searchParams={searchParams} />
      </Suspense>
    </AppShell>
  );
}
