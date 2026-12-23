import { Skeleton } from "@/components/skeleton";
import { Suspense } from "react";
import { AppShell } from "@/components/app-shell";
import { ActionForm } from "@/components/action-form";
import { requirePermission } from "@/lib/core/auth";
import { LOGO_KEY } from "@/lib/core/appearance";
import { prisma } from "@/lib/core/prisma";
import { saveCompany } from "./actions";

const FIELDS = [
  ["name", "Nama perusahaan"],
  ["address", "Alamat"],
  ["address2", "Alamat baris kedua"],
  ["phone", "Telepon"],
  ["fax", "Fax"],
  ["taxNumber", "NPWP"],
  ["nitku", "NITKU (22 angka, kosong = kantor pusat)"],
  ["pkpDate", "Tanggal pengukuhan PKP"],
] as const;
async function Isi() {
  await requirePermission("perusahaan.view");
  const setting = await prisma.setting.findUnique({ where: { key: "company" } });
  const logo = await prisma.appImage.findUnique({ where: { key: LOGO_KEY }, select: { updatedAt: true } });
  const version = logo?.updatedAt.getTime();
  const company = (setting?.value ?? {}) as Record<string, string>;
  return (
    <section className="ipos-card max-w-3xl">
      <div className="ipos-card-title">Informasi perusahaan</div>
      <div className="ipos-card-body">
        <p className="mb-4 text-xs">
          Status:{" "}
          <strong style={{ color: company.activatedAt ? "var(--success)" : "var(--warning)" }}>
            {company.activatedAt ? "Aktif" : "Belum aktif"}
          </strong>
        </p>
        <ActionForm action={saveCompany} label="Simpan perubahan">
          <div key={JSON.stringify([company, version])} className="ipos-form-grid w-full">
            {FIELDS.map(([key, label]) => (
              <label key={key} className="ipos-field">
                {label}
                <input
                  name={key}
                  type={key === "pkpDate" ? "date" : "text"}
                  defaultValue={company[key]}
                  maxLength={200}
                  required={key === "name" || key === "address"}
                />
              </label>
            ))}
            <div className="ipos-field">
              <label className="ipos-field">
                Logo usaha (JPEG, PNG, atau WebP, maksimal 300 KB)
                <input name="logo" type="file" accept="image/jpeg,image/png,image/webp" />
              </label>
              <small className="ipos-muted font-normal">Dicetak di kop laporan. Kosongkan bila tidak diganti.</small>
              {version !== undefined && (
                <div className="flex items-center gap-4">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={`/api/perusahaan/logo?v=${version}`}
                    alt="Logo usaha"
                    className="max-h-16 max-w-40 object-contain"
                  />
                  <label className="ipos-check-line">
                    <input type="checkbox" name="removeLogo" value="1" /> Hapus logo
                  </label>
                </div>
              )}
            </div>
          </div>
        </ActionForm>
      </div>
    </section>
  );
}
export default function Page() {
  return (
    <AppShell
      active="/perusahaan"
      title="Data Perusahaan"
      description="Informasi identitas, kontak, dan pajak perusahaan."
    >
      <Suspense fallback={<Skeleton />}>
        <Isi />
      </Suspense>
    </AppShell>
  );
}
