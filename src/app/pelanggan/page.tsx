import { TAX_DOCUMENTS } from "@/lib/sales/tax-party";
import { Skeleton } from "@/components/skeleton";
import { rp } from "@/lib/core/format";
import Link from "next/link";
import { Suspense } from "react";
import { Wallet } from "lucide-react";
import { ActionForm } from "@/components/action-form";
import { AppShell } from "@/components/app-shell";
import { DataTable } from "@/components/data-table";
import { AddLink } from "@/components/page-intro";
import { EditLink, IconLink, RowActions } from "@/components/row-actions";
import { StatusBadge } from "@/components/status-badge";
import { Field, inputClass } from "@/components/field";
import { can, requirePermission } from "@/lib/core/auth";
import { pageInfo, readParams, type SP } from "@/lib/core/paging";
import { prisma } from "@/lib/core/prisma";
import { DISCOUNT_TYPES } from "@/lib/catalog/discount";
import { submit } from "./actions";

export async function Isi({ searchParams, formOnly = false }: { searchParams: SP; formOnly?: boolean }) {
  const { user } = await requirePermission("pelanggan.view");
  const perms = user.role.permissions;
  const canCreate = can(perms, "pelanggan.create");
  const canUpdate = can(perms, "pelanggan.update");
  const canDelete = can(perms, "pelanggan.delete");
  const canOpening = can(perms, "saldopiutang.create");

  const { q, page, edit } = readParams(await searchParams);
  if (formOnly) await requirePermission(edit ? "pelanggan.update" : "pelanggan.create");
  const like = (v: string) => ({ contains: v, mode: "insensitive" as const });
  const where = q ? { OR: [{ code: like(q) }, { name: like(q) }, { phone: like(q) }, { city: like(q) }] } : {};

  const total = await prisma.customer.count({ where });
  const info = await pageInfo(total, page);
  const rows = await prisma.customer.findMany({
    where,
    include: { group: true },
    orderBy: [{ name: "asc" }, { id: "asc" }],
    skip: info.skip,
    take: info.take,
  });
  const editing = edit && canUpdate ? await prisma.customer.findUnique({ where: { id: edit } }) : null;
  if (formOnly && edit && !editing)
    return (
      <div className="ipos-card ipos-card-body">
        Data tidak ditemukan atau tidak dapat diubah.{" "}
        <Link href="/pelanggan" className="ipos-link">
          Kembali ke daftar
        </Link>
      </div>
    );

  const [groups, regions, salesList] = await Promise.all([
    prisma.customerGroup.findMany({
      where: { OR: [{ active: true }, { id: editing?.groupId ?? 0 }] },
      orderBy: { name: "asc" },
    }),
    prisma.region.findMany({
      where: { OR: [{ active: true }, { id: editing?.regionId ?? 0 }] },
      include: { parent: true },
      orderBy: { name: "asc" },
    }),
    prisma.salesperson.findMany({
      where: { OR: [{ active: true }, { id: { in: [editing?.salespersonId ?? 0, editing?.coordinatorId ?? 0] } }] },
      orderBy: { name: "asc" },
    }),
  ]);

  return (
    <div className="flex flex-col gap-4">
      {formOnly && (canCreate || editing) && (
        <ActionForm
          action={submit}
          successHref="/pelanggan"
          label={editing ? "Simpan perubahan" : "Simpan pelanggan"}
          sticky
          cancelHref="/pelanggan"
        >
          <div key={`${editing?.id ?? "baru"}-${total}`} className="ipos-form-sections">
            <input type="hidden" name="intent" value="save" />
            <input type="hidden" name="id" value={editing?.id ?? ""} />
            <section className="ipos-card ipos-section">
              <div className="ipos-card-title">Umum</div>
              <div className="ipos-card-body">
                {editing ? <p className="ipos-section-note">Mengubah pelanggan {editing.code}.</p> : null}
                <div className="grid gap-3 md:grid-cols-3">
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
                  <Field label="Grup pelanggan">
                    <select name="groupId" defaultValue={editing?.groupId ?? ""} className={inputClass}>
                      <option value="">(Tidak ada)</option>
                      {groups.map((g) => (
                        <option key={g.id} value={g.id}>
                          {g.name}
                        </option>
                      ))}
                    </select>
                  </Field>
                  <Field label="Tipe potongan grup">
                    <select
                      name="discountType"
                      defaultValue={editing?.discountType ?? "GROUP_LINE"}
                      className={inputClass}
                    >
                      {Object.entries(DISCOUNT_TYPES).map(([k, label]) => (
                        <option key={k} value={k}>
                          {label}
                        </option>
                      ))}
                    </select>
                  </Field>
                  <Field label="Wilayah">
                    <select name="regionId" defaultValue={editing?.regionId ?? ""} className={inputClass}>
                      <option value="">(Tidak ada)</option>
                      {regions.map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.parent ? `${r.parent.name} / ${r.name}` : r.name}
                        </option>
                      ))}
                    </select>
                  </Field>
                  <Field label="Sales">
                    <select name="salespersonId" defaultValue={editing?.salespersonId ?? ""} className={inputClass}>
                      <option value="">(Tidak ada)</option>
                      {salesList.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name}
                        </option>
                      ))}
                    </select>
                  </Field>
                  <Field label="Sales koordinator">
                    <select name="coordinatorId" defaultValue={editing?.coordinatorId ?? ""} className={inputClass}>
                      <option value="">(Tidak ada)</option>
                      {salesList.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name}
                        </option>
                      ))}
                    </select>
                  </Field>
                  <Field label="Kontak">
                    <input
                      name="contactPerson"
                      defaultValue={editing?.contactPerson ?? ""}
                      maxLength={100}
                      className={inputClass}
                    />
                  </Field>
                </div>
              </div>
            </section>
            <section className="ipos-card ipos-section">
              <div className="ipos-card-title">Kredit dan pajak</div>
              <div className="ipos-card-body">
                <div className="grid gap-3 md:grid-cols-3">
                  <Field label="Batas kredit (Rp, 0 = tanpa limit)">
                    <input
                      name="creditLimit"
                      type="number"
                      step="0.01"
                      min={0}
                      defaultValue={editing?.creditLimit.toString() ?? "0"}
                      className={inputClass}
                    />
                  </Field>
                  <Field label="Limit hari piutang (0 = tanpa limit)">
                    <input
                      name="maxDebtDays"
                      type="number"
                      min={0}
                      max={3650}
                      defaultValue={editing?.maxDebtDays ?? 0}
                      className={inputClass}
                    />
                  </Field>
                  <Field label="Jatuh tempo (hari, 0 = ikut Pengaturan Umum)">
                    <input
                      name="creditDays"
                      type="number"
                      min={0}
                      max={3650}
                      defaultValue={editing?.creditDays ?? 0}
                      className={inputClass}
                    />
                  </Field>
                  <Field label="NPWP">
                    <input
                      name="taxNumber"
                      defaultValue={editing?.taxNumber ?? ""}
                      maxLength={30}
                      className={inputClass}
                    />
                  </Field>
                  <Field label="NIK (16 digit)">
                    <input name="nik" defaultValue={editing?.nik ?? ""} maxLength={16} className={inputClass} />
                  </Field>
                  <Field label="Dokumen di faktur pajak">
                    <select name="taxDocument" defaultValue={editing?.taxDocument ?? "TIN"} className={inputClass}>
                      {Object.entries(TAX_DOCUMENTS).map(([value, d]) => (
                        <option key={value} value={value}>
                          {d.label}
                        </option>
                      ))}
                    </select>
                  </Field>
                  <Field label="Nama di NPWP (kosong = nama pelanggan)">
                    <input
                      name="taxName"
                      defaultValue={editing?.taxName ?? ""}
                      maxLength={150}
                      className={inputClass}
                    />
                  </Field>
                  <Field label="Alamat di NPWP (kosong = alamat pelanggan)">
                    <input
                      name="taxAddress"
                      defaultValue={editing?.taxAddress ?? ""}
                      maxLength={300}
                      className={inputClass}
                    />
                  </Field>
                  <Field label="NITKU (22 angka, kosong = pusat)">
                    <input name="nitku" defaultValue={editing?.nitku ?? ""} maxLength={30} className={inputClass} />
                  </Field>
                  <Field label="Nomor paspor">
                    <input
                      name="passportNo"
                      defaultValue={editing?.passportNo ?? ""}
                      maxLength={30}
                      className={inputClass}
                    />
                  </Field>
                  <Field label="Nomor dokumen lain">
                    <input
                      name="otherDocNo"
                      defaultValue={editing?.otherDocNo ?? ""}
                      maxLength={50}
                      className={inputClass}
                    />
                  </Field>
                  <Field label="Kode negara pajak (3 huruf)">
                    <input
                      name="taxCountry"
                      defaultValue={editing?.taxCountry ?? "IDN"}
                      maxLength={3}
                      className={inputClass}
                    />
                  </Field>
                  <Field label="Tanggal lahir">
                    <input
                      name="birthDate"
                      type="date"
                      defaultValue={editing?.birthDate?.toISOString().slice(0, 10) ?? ""}
                      className={inputClass}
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
                    <input
                      name="province"
                      defaultValue={editing?.province ?? ""}
                      maxLength={60}
                      className={inputClass}
                    />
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
                </div>
              </div>
            </section>
            <section className="ipos-card ipos-section">
              <div className="ipos-card-title">Rekening bank</div>
              <div className="ipos-card-body">
                <div className="grid gap-3 md:grid-cols-3">
                  <Field label="Nama bank">
                    <input
                      name="bankName"
                      defaultValue={editing?.bankName ?? ""}
                      maxLength={60}
                      className={inputClass}
                    />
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
                      className={inputClass}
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
          basePath="/pelanggan"
          excel
          q={q}
          total={total}
          current={info.current}
          pages={info.pages}
          rows={rows}
          action={canCreate ? <AddLink href="/pelanggan/tambah" label="Tambah Pelanggan" /> : null}
          columns={[
            { header: "Kode", cell: (r) => r.code },
            { header: "Nama", cell: (r) => r.name },
            { header: "Grup", cell: (r) => r.group?.name ?? "-" },
            { header: "Telepon", cell: (r) => r.phone ?? "-" },
            { header: "Kota", cell: (r) => r.city ?? "-" },
            {
              header: "Batas kredit (Rp)",
              className: "num",
              cell: (r) => (r.creditLimit.isZero() ? "Tanpa limit" : rp(r.creditLimit)),
            },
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
                    <IconLink href={`/saldo-awal/piutang/baru?pihak=${r.id}`} label="Isi saldo awal piutang">
                      <Wallet size={14} />
                    </IconLink>
                  )}
                  {canUpdate && <EditLink href={`/pelanggan/${r.id}/edit`} />}
                  {canDelete && (
                    <ActionForm action={submit} label="Hapus" iconOnly itemKind="Pelanggan" itemName={r.name}>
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
    <AppShell active="/pelanggan" title="Pelanggan" description="Daftar pelanggan, grup, wilayah, dan batas kredit.">
      <Suspense fallback={<Skeleton />}>
        <Isi searchParams={searchParams} />
      </Suspense>
    </AppShell>
  );
}
