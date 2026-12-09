import { Suspense } from "react";
import { ActionForm } from "@/components/action-form";
import { requirePermission } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { saveCompany } from "./actions";

const FIELDS = [
  ["name", "Nama perusahaan"],
  ["address", "Alamat"],
  ["phone", "Telepon"],
  ["taxNumber", "NPWP"],
] as const;

async function Isi() {
  await requirePermission("perusahaan.view");
  const setting = await prisma.setting.findUnique({ where: { key: "company" } });
  const company = (setting?.value ?? {}) as Record<string, string>;

  return (
    <>
      <p className="mb-3">
        Status: <strong>{company.activatedAt ? "Aktif" : "Belum aktif"}</strong>
      </p>
      <ActionForm action={saveCompany} label="Simpan">
        <div key={JSON.stringify(company)} className="flex w-full flex-col gap-3">
          {FIELDS.map(([key, label]) => (
            <label key={key} className="flex flex-col gap-1">
              {label}
              <input name={key} defaultValue={company[key]} maxLength={200}
                required={key === "name" || key === "address"} className="rounded border p-2" />
            </label>
          ))}
        </div>
      </ActionForm>
    </>
  );
}

export default function Page() {
  return (
    <main className="w-full max-w-lg p-6">
      <h1 className="mb-4 text-2xl font-bold">Data perusahaan</h1>
      <Suspense fallback={<p>Memuat...</p>}><Isi /></Suspense>
    </main>
  );
}