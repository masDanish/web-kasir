import { notFound } from "next/navigation";
import { Suspense } from "react";
import { AppShell } from "@/components/app-shell";
import { Skeleton } from "@/components/skeleton";
import { requirePermission } from "@/lib/core/auth";
import { prisma } from "@/lib/core/prisma";
import { toSize } from "@/lib/label/label-items";
import { pageId } from "../../../../pembelian/editor-data";
import { simpanUkuran } from "../../../actions";
import { SizeForm } from "../../size-form";

type Params = Promise<{ id: string }>;

async function Isi({ params }: { params: Params }) {
  await requirePermission("label.update");
  const id = pageId((await params).id);
  const row = id === null ? null : await prisma.labelTemplate.findUnique({ where: { id } });
  if (!row) notFound();
  return <SizeForm id={row.id} initial={toSize(row)} save={simpanUkuran} />;
}

export default function Page({ params }: { params: Params }) {
  return (
    <AppShell active="/label" title="Ubah Ukuran Label">
      <Suspense fallback={<Skeleton />}>
        <Isi params={params} />
      </Suspense>
    </AppShell>
  );
}
