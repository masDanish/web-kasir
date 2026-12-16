import Link from "next/link";
import { Suspense } from "react";
import { ActionForm } from "@/components/action-form";
import { AppShell } from "@/components/app-shell";
import { DataTable } from "@/components/data-table";
import { Field, inputClass } from "@/components/field";
import { AddLink } from "@/components/page-intro";
import { EditLink, RowActions } from "@/components/row-actions";
import { Skeleton } from "@/components/skeleton";
import { StatusBadge } from "@/components/status-badge";
import { can, requirePermission } from "@/lib/core/auth";
import { branchUsed, TIMEZONES, zoneLabel } from "@/lib/core/branch";
import { pageInfo, readParams, type SP } from "@/lib/core/paging";
import { prisma } from "@/lib/core/prisma";
import { submit } from "./actions";

// Cabang berlaku untuk seluruh usaha, jadi daftarnya tidak dibatasi cabang yang sedang dipilih.
export async function Isi({ searchParams, formOnly = false }: { searchParams: SP; formOnly?: boolean }) {
  const { user, branch } = await requirePermission("cabang.view");
  const perms = user.role.permissions;
  const canCreate = can(perms, "cabang.create");
  const canUpdate = can(perms, "cabang.update");

  const { q, page, edit } = readParams(await searchParams);
  if (formOnly) await requirePermission(edit ? "cabang.update" : "cabang.create");
  const like = (v: string) => ({ contains: v, mode: "insensitive" as const });
  const where = q ? { OR: [{ code: like(q) }, { name: like(q) }] } : {};
  const total = await prisma.branch.count({ where });
  const info = await pageInfo(total, page);
  const rows = await prisma.branch.findMany({
    where,
    orderBy: { id: "asc" },
    skip: info.skip,
    take: info.take,
    include: { _count: { select: { warehouses: { where: { isTransit: false } }, users: true } } },
  });
  const editing = edit && canUpdate ? await prisma.branch.findUnique({ where: { id: edit } }) : null;
  if (formOnly && edit && !editing)
    return (
      <div className="ipos-card ipos-card-body">
        Data tidak ditemukan atau tidak dapat diubah.{" "}
        <Link href="/cabang" className="ipos-link">
          Kembali ke daftar
        </Link>
      </div>
    );
  const sources = formOnly
    ? await prisma.userBranch.findMany({
        where: { userId: user.id },
        orderBy: { branch: { name: "asc" } },
        select: { branchId: true, branch: { select: { name: true } } },
      })
    : [];
  const zoneLocked = editing ? await branchUsed(prisma, editing.id) : false;
  const zones = (
    <Field label="Zona waktu *">
      <select
        name="timezone"
        defaultValue={editing?.timezone ?? branch.timezone}
        disabled={zoneLocked}
        className={inputClass}
      >
        {TIMEZONES.map(([z, label]) => (
          <option key={z} value={z}>
            {label}
          </option>
        ))}
      </select>
    </Field>
  );

  return (
    <div className="flex flex-col gap-4">
      {formOnly && editing && (
        <section className="ipos-card ipos-card-body">
          <h2 className="ipos-section-title">Ubah cabang {editing.code}</h2>
          <ActionForm action={submit} successHref="/cabang" label="Simpan perubahan">
            <div key={editing.id} className="grid gap-3 md:grid-cols-3">
              <input type="hidden" name="intent" value="save" />
              <input type="hidden" name="id" value={editing.id} />
              {/* isian yang dimatikan tidak ikut terkirim, jadi zona lama dikirim lewat isian tersembunyi */}
              {zoneLocked && <input type="hidden" name="timezone" value={editing.timezone} />}
              <Field label="Kode">
                <input value={editing.code} readOnly className={inputClass} />
              </Field>
              <Field label="Nama *">
                <input name="name" defaultValue={editing.name} maxLength={100} className={inputClass} />
              </Field>
              {zones}
            </div>
            {zoneLocked && (
              <p className="ipos-muted text-sm">
                Zona waktu terkunci karena cabang ini sudah punya transaksi. Kode tidak bisa diubah karena dipakai di
                nomor dokumen.
              </p>
            )}
          </ActionForm>
        </section>
      )}
      {formOnly && !edit && canCreate && (
        <section className="ipos-card ipos-card-body">
          <h2 className="ipos-section-title">Tambah cabang</h2>
          <ActionForm action={submit} successHref="/cabang" label="Buat cabang">
            <div key={total} className="grid gap-3 md:grid-cols-3">
              <input type="hidden" name="intent" value="save" />
              <Field label="Kode cabang *">
                <input name="code" maxLength={20} autoComplete="off" className={inputClass} />
              </Field>
              <Field label="Nama cabang *">
                <input name="name" maxLength={100} autoComplete="off" className={inputClass} />
              </Field>
              {zones}
              <Field label="Kode gudang pertama *">
                <input name="warehouseCode" maxLength={20} autoComplete="off" className={inputClass} />
              </Field>
              <Field label="Nama gudang pertama *">
                <input name="warehouseName" maxLength={100} autoComplete="off" className={inputClass} />
              </Field>
              <Field label="Salin setting akuntansi dari">
                <select name="copyFrom" defaultValue={branch.id} className={inputClass}>
                  {sources.map((s) => (
                    <option key={s.branchId} value={s.branchId}>
                      {s.branch.name}
                    </option>
                  ))}
                </select>
              </Field>
            </div>
            <p className="ipos-muted text-sm">
              Setting Perkiraan dan format Nomor Transaksi disalin dari cabang yang dipilih; keduanya bisa diubah
              sesudahnya. Anda dan semua pengguna ber-role Admin langsung bisa membuka cabang baru; pengguna lain diberi
              akses di menu Pengguna. Kode cabang muncul di nomor dokumen dan tidak bisa diubah.
            </p>
          </ActionForm>
        </section>
      )}

      {!formOnly && (
        <DataTable
          basePath="/cabang"
          q={q}
          total={total}
          current={info.current}
          pages={info.pages}
          rows={rows}
          action={canCreate ? <AddLink href="/cabang/tambah" label="Tambah Cabang" /> : null}
          columns={[
            { header: "Kode", cell: (r) => r.code },
            { header: "Nama", cell: (r) => (r.id === branch.id ? `${r.name} (sedang dipakai)` : r.name) },
            { header: "Zona waktu", cell: (r) => zoneLabel(r.timezone) },
            { header: "Gudang", className: "text-right", cell: (r) => r._count.warehouses },
            { header: "Pengguna", className: "text-right", cell: (r) => r._count.users },
            {
              header: "Status",
              className: "ipos-status-column",
              cell: (r) => (
                <div className="ipos-status-cell">
                  <StatusBadge active={r.active} />
                  {canUpdate && r.id !== branch.id && (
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
              cell: (r) => <RowActions>{canUpdate && <EditLink href={`/cabang/${r.id}/edit`} />}</RowActions>,
            },
          ]}
        />
      )}
    </div>
  );
}

export default function Page({ searchParams }: { searchParams: SP }) {
  return (
    <AppShell active="/cabang" title="Cabang" description="Semua cabang usaha. Gudang diatur di tiap cabang.">
      <Suspense fallback={<Skeleton />}>
        <Isi searchParams={searchParams} />
      </Suspense>
    </AppShell>
  );
}
