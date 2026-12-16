import { Skeleton } from "@/components/skeleton";
import { Suspense } from "react";
import { AppShell } from "@/components/app-shell";
import { ActionForm } from "@/components/action-form";
import { requirePermission } from "@/lib/core/auth";
import { prisma } from "@/lib/core/prisma";
import { saveCompany } from "./actions";

const FIELDS = [
  ["name", "Nama perusahaan"],
  ["address", "Alamat"],
  ["phone", "Telepon"],
  ["fax", "Fax"],
  ["taxNumber", "NPWP"],
  ["nitku", "NITKU (22 angka, kosong = kantor pusat)"],
  ["pkpDate", "Tanggal pengukuhan PKP"],
] as const;
async function Isi() {
  await requirePermission("perusahaan.view");
  const setting = await prisma.setting.findUnique({ where: { key: "company" } });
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
          <div key={JSON.stringify(company)} className="ipos-form-grid w-full">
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
