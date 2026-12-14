import { Suspense } from "react";
import { ActionForm } from "@/components/action-form";
import { AppShell } from "@/components/app-shell";
import { Skeleton } from "@/components/skeleton";
import { BACKGROUND_KEY, toAppearance } from "@/lib/core/appearance";
import { can, requirePermission } from "@/lib/core/auth";
import { prisma } from "@/lib/core/prisma";
import { saveAppearance } from "./actions";
import { AppearanceFields } from "./fields";

async function Isi() {
  const { user } = await requirePermission("tampilan.view");
  const [row, image] = await Promise.all([
    prisma.setting.findUnique({ where: { key: "tampilan" } }),
    prisma.appImage.findUnique({ where: { key: BACKGROUND_KEY }, select: { updatedAt: true } }),
  ]);
  const value = toAppearance(row?.value);
  const fields = (
    <AppearanceFields key={JSON.stringify([value, image?.updatedAt ?? null])} value={value} hasImage={!!image} />
  );
  return (
    <section className="ipos-card max-w-3xl">
      <div className="ipos-card-title">Berlaku untuk semua pengguna</div>
      <div className="ipos-card-body">
        {can(user.role.permissions, "tampilan.update") ? (
          <ActionForm action={saveAppearance} label="Simpan perubahan">
            {fields}
          </ActionForm>
        ) : (
          <fieldset disabled className="ipos-form">
            {fields}
          </fieldset>
        )}
      </div>
    </section>
  );
}

export default function Page() {
  return (
    <AppShell
      active="/pengaturan/tampilan"
      title="Tema & Background"
      description="Warna tema, mode bawaan, dan background aplikasi."
    >
      <Suspense fallback={<Skeleton />}>
        <Isi />
      </Suspense>
    </AppShell>
  );
}
