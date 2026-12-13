import { notFound } from "next/navigation";
import { Suspense } from "react";
import { AppShell } from "@/components/app-shell";
import { Skeleton } from "@/components/skeleton";
import { requirePermission } from "@/lib/core/auth";
import { listDisplayTypes } from "@/lib/pos/display-types";
import { prisma } from "@/lib/core/prisma";
import { DisplayForm } from "../../form";

type Params = Promise<{ id: string }>;

async function Isi({ params }: { params: Params }) {
  await requirePermission("kasirset.update");
  const { id } = await params;
  const type = (await listDisplayTypes(prisma)).find((t) => t.id === id);
  if (!type) notFound();
  return <DisplayForm type={type} />;
}

export default function Page({ params }: { params: Params }) {
  return (
    <AppShell active="/kasir/pengaturan" title="Ubah Tipe Layar">
      <Suspense fallback={<Skeleton />}>
        <Isi params={params} />
      </Suspense>
    </AppShell>
  );
}
