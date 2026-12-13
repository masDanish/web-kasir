import { Suspense } from "react";
import { AppShell } from "@/components/app-shell";
import { Skeleton } from "@/components/skeleton";
import { requirePermission } from "@/lib/core/auth";
import { first } from "@/lib/core/paging";
import { prisma } from "@/lib/core/prisma";
import { PRESETS } from "@/lib/label/label";
import { toSize } from "@/lib/label/label-items";
import { simpanUkuran } from "../../actions";
import { SizeForm } from "../size-form";

type SP = Promise<{ dari?: string | string[] }>;

async function Isi({ searchParams }: { searchParams: SP }) {
  await requirePermission("label.create");
  const from = first((await searchParams).dari);
  // c0 = contoh bawaan, u12 = ukuran buatan sendiri; selain itu mulai dari contoh pertama
  const own = /^u\d{1,9}$/.test(from)
    ? await prisma.labelTemplate.findUnique({ where: { id: Number(from.slice(1)) } })
    : null;
  const preset = /^c\d$/.test(from) ? PRESETS[Number(from.slice(1))] : undefined;
  const base = own ? toSize(own) : (preset ?? PRESETS[0]);
  return (
    <SizeForm
      key={from}
      id={null}
      initial={{ ...base, name: own || preset ? `${base.name} (salinan)`.slice(0, 60) : "" }}
      save={simpanUkuran}
    />
  );
}

export default function Page({ searchParams }: { searchParams: SP }) {
  return (
    <AppShell active="/label" title="Ukuran Label Baru">
      <Suspense fallback={<Skeleton />}>
        <Isi searchParams={searchParams} />
      </Suspense>
    </AppShell>
  );
}
