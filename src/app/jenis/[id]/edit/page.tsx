import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Skeleton } from "@/components/skeleton";
import { SimpleMasterEditor } from "@/components/simple-master-editor";
import { submit } from "../../actions";

async function EditContent({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const numeric = Number(id);
  if (!Number.isSafeInteger(numeric) || numeric < 1) notFound();
  return <SimpleMasterEditor model="category" id={numeric} action={submit} />;
}

export default function Page({ params }: { params: Promise<{ id: string }> }) {
  return (
    <Suspense fallback={<Skeleton />}>
      <EditContent params={params} />
    </Suspense>
  );
}
